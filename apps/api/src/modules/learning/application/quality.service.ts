import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  requirePermission,
  requireRole,
} from '../../../shared/authorization/actor';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { Clock } from '../../../shared/clock/clock';
import { AppError, required } from '../../../shared/errors/app-error';
import { applyContentFitCalibration } from '../../academics/academics.public';
import { lessonFor } from '../../scheduling/scheduling.public';
import { appendAudit } from '../../audit/audit.public';
import { sendLowQualityAlerts } from '../../notifications/notifications.public';
import { QualityRepository } from '../infrastructure/quality.repository';
import type {
  FeedbackInput,
  PublicTeacherReviewsQuery,
  QualityFeedbackInboxQuery,
  QualityOverviewQuery,
  QualityQuery,
} from '../presentation/quality.contract';
const DAY_MS = 24 * 60 * 60 * 1000;
const FEEDBACK_WINDOW_DAYS = 30;
const FEEDBACK_WINDOW_MS = FEEDBACK_WINDOW_DAYS * DAY_MS;
const MAX_REPORT_WINDOW_DAYS = 90;
const MINIMUM_FEEDBACK_COUNT = 3;
const PULSE_MIN_FEEDBACK_COUNT = 5;
const PULSE_MIN_DISTINCT_STUDENTS = 3;

export function anonymizeReviewerName(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  if (!first) return 'Học viên';
  if (parts.length === 1) {
    const initial = [...first][0]?.toUpperCase() ?? 'H';
    return `${initial}.`;
  }
  const givenName = parts[parts.length - 1] ?? first;
  const familyInitial = [...first][0]?.toUpperCase() ?? '';
  return familyInitial ? `${givenName} ${familyInitial}.` : givenName;
}

/** Teacher completion rate excluding learner-initiated cancellations. */
export function computeTeacherCompletionRate(counts: {
  completed: number;
  no_show: number;
  cancelled: number;
  student_cancelled: number;
}): number | null {
  const nonStudentCancelled = Math.max(0, counts.cancelled - counts.student_cancelled);
  const denom = counts.completed + counts.no_show + nonStudentCancelled;
  return denom > 0 ? counts.completed / denom : null;
}

@Injectable()
export class QualityService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(QualityRepository) private readonly repo: QualityRepository,
    @Optional() @Inject(Pagination) private readonly pages?: Pagination,
  ) {}
  async getFeedback(actor: Actor, lessonId: string) {
    const canAdminRead = isAdminWithAnyPermission(
      actor,
      'academics.view',
      'academics.manage',
      'scheduling.view',
      'scheduling.manage',
      'quality.view',
    );
    if (!canAdminRead && !actor.roles.includes('student')) throw new AppError(403, 'FORBIDDEN');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, lessonId, 'read', false);
      if (!canAdminRead && actor.id !== lesson.student_id) throw new AppError(404, 'NOT_FOUND');
      return required(await this.repo.feedback(tx, lessonId));
    });
  }
  async submit(actor: Actor, lessonId: string, input: FeedbackInput) {
    requireRole(actor, 'student');
    return this.db.transaction(async (tx) => {
      const lesson = await lessonFor(tx, actor, lessonId, 'read', true);
      if (actor.id !== lesson.student_id) throw new AppError(404, 'NOT_FOUND');
      if (lesson.status !== 'completed' || lesson.ended_at === null)
        throw new AppError(409, 'LESSON_NOT_COMPLETED');
      if (lesson.student_id === lesson.teacher_id)
        throw new AppError(409, 'SELF_FEEDBACK_NOT_ALLOWED');
      if (!(await this.repo.teacherExists(tx, lesson.teacher_id, 'FOR NO KEY UPDATE')))
        throw new AppError(404, 'NOT_FOUND');
      const now = this.clock.now();
      if (
        now.getTime() < lesson.ended_at.getTime() ||
        now.getTime() - lesson.ended_at.getTime() > FEEDBACK_WINDOW_MS
      )
        throw new AppError(409, 'FEEDBACK_WINDOW_CLOSED');
      if (await this.repo.feedback(tx, lessonId))
        throw new AppError(409, 'FEEDBACK_ALREADY_SUBMITTED');
      const isPublic =
        input.is_public !== undefined ? input.is_public : input.comment.trim().length > 0;
      const feedback = required(
        await this.repo.create(
          tx,
          lessonId,
          input.satisfaction,
          input.content_fit,
          input.comment,
          now,
          isPublic,
        ),
      );
      await this.repo.syncTeacherRating(tx, lesson.teacher_id);
      await applyContentFitCalibration(tx, {
        enrollmentId: lesson.enrollment_id,
        lessonId,
        contentFit: input.content_fit,
        now,
      });
      if (input.content_fit <= 2 || input.satisfaction <= 2) {
        await sendLowQualityAlerts(
          tx,
          lesson,
          { satisfaction: input.satisfaction, contentFit: input.content_fit },
          now,
        );
      }
      await appendAudit(tx, actor, 'lesson.feedback_submitted', 'lesson', lessonId, {
        is_public: isPublic,
      });
      return feedback;
    });
  }
  async report(actor: Actor, input: QualityQuery) {
    if (input.role) {
      requireRole(actor, input.role);
      if (input.role === 'admin') {
        requirePermission(actor, 'quality.view');
      }
      actor = { ...actor, roles: [input.role] };
    }
    const admin = isAdminWithPermission(actor, 'quality.view');
    if (!admin && !actor.roles.includes('teacher')) throw new AppError(403, 'FORBIDDEN');
    if (!admin && actor.id !== input.teacher_id) throw new AppError(404, 'NOT_FOUND');
    const from = new Date(input.from).getTime(),
      to = new Date(input.to).getTime();
    if (to <= from || to - from > MAX_REPORT_WINDOW_DAYS * DAY_MS)
      throw new AppError(422, 'INVALID_REPORT_WINDOW');
    const now = this.clock.now();
    const fromIso = new Date(from).toISOString();
    const toIso = new Date(to).toISOString();
    const cutoff = admin ? now : new Date(to + FEEDBACK_WINDOW_MS);
    if (!admin) {
      const nextMonth = new Date(from);
      if (nextMonth.getUTCDate() !== 1 || from % DAY_MS !== 0)
        throw new AppError(422, 'INVALID_REPORT_WINDOW');
      nextMonth.setUTCMonth(nextMonth.getUTCMonth() + 1);
      if (nextMonth.getTime() !== to) throw new AppError(422, 'INVALID_REPORT_WINDOW');
      if (now <= cutoff) throw new AppError(409, 'REPORT_NOT_FINAL');
    }
    const totals = await this.db.transaction(async (tx) => {
      // Drain feedback submissions that took their timestamp before the cutoff.
      if (
        !(await this.repo.teacherExists(
          tx,
          input.teacher_id,
          admin ? undefined : 'FOR NO KEY UPDATE',
        ))
      )
        throw new AppError(404, 'NOT_FOUND');
      return required(
        await this.repo.totals(
          tx,
          input.teacher_id,
          admin ? input.from : fromIso,
          admin ? input.to : toIso,
          now,
          cutoff,
        ),
      );
    });
    const { completed, no_show, cancelled, student_cancelled, pending_overdue, feedback_count } =
      totals;
    const resolved = completed + no_show + cancelled;
    const insufficient =
      (admin ? feedback_count : totals.feedback_students) < MINIMUM_FEEDBACK_COUNT;
    const showFeedbackCount = admin || !insufficient;
    return {
      teacher_id: input.teacher_id,
      from: fromIso,
      to: toIso,
      as_of: now,
      minimum_feedback_count: MINIMUM_FEEDBACK_COUNT,
      lessons: { completed, no_show, cancelled, pending_overdue },
      student_cancelled,
      completion_rate: resolved ? completed / resolved : null,
      teacher_completion_rate: computeTeacherCompletionRate({
        completed,
        no_show,
        cancelled,
        student_cancelled,
      }),
      feedback_count: showFeedbackCount ? feedback_count : null,
      feedback_rate: showFeedbackCount && completed ? feedback_count / completed : null,
      average_satisfaction: insufficient ? null : totals.average_satisfaction,
      average_content_fit: insufficient ? null : totals.average_content_fit,
      insufficient_data: insufficient,
    };
  }
  async overview(actor: Actor, input: QualityOverviewQuery) {
    requirePermission(actor, 'quality.view');
    const from = new Date(input.from).getTime();
    const to = new Date(input.to).getTime();
    if (to <= from || to - from > MAX_REPORT_WINDOW_DAYS * DAY_MS) {
      throw new AppError(422, 'INVALID_REPORT_WINDOW');
    }
    const now = this.clock.now();
    const fromIso = new Date(from).toISOString();
    const toIso = new Date(to).toISOString();
    const rows = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      return this.repo.overview(tx, fromIso, toIso, now);
    });
    return {
      from: fromIso,
      to: toIso,
      as_of: now,
      minimum_feedback_count: MINIMUM_FEEDBACK_COUNT,
      items: rows.map((row) => {
        const resolved = row.completed + row.no_show + row.cancelled;
        const insufficient = row.feedback_count < MINIMUM_FEEDBACK_COUNT;
        return {
          teacher_id: row.teacher_id,
          display_name: row.display_name,
          completed: row.completed,
          no_show: row.no_show,
          cancelled: row.cancelled,
          student_cancelled: row.student_cancelled,
          pending_overdue: row.pending_overdue,
          completion_rate: resolved ? row.completed / resolved : null,
          teacher_completion_rate: computeTeacherCompletionRate(row),
          feedback_count: row.feedback_count,
          feedback_rate: row.completed ? row.feedback_count / row.completed : null,
          average_satisfaction: insufficient ? null : row.average_satisfaction,
          average_content_fit: insufficient ? null : row.average_content_fit,
          insufficient_data: insufficient,
        };
      }),
    };
  }
  async feedbackInbox(actor: Actor, input: QualityFeedbackInboxQuery) {
    requirePermission(actor, 'quality.view');
    if (!this.pages) throw new Error('Pagination provider is required');
    const scope = `quality-feedback:${input.teacher_id ?? ''}:${input.max_rating ?? ''}:${input.from ?? ''}:${input.to ?? ''}`;
    const cursor = this.pages.read(input.cursor, scope);
    const rows = await this.repo.feedbackInbox(this.db, {
      teacherId: input.teacher_id,
      maxRating: input.max_rating,
      from: input.from,
      to: input.to,
      cursorCreatedAt: cursor?.created_at ?? null,
      cursorId: cursor?.id ?? null,
      limit: input.limit + 1,
    });
    const page = this.pages.page(rows, input.limit, scope);
    return {
      ...page,
      items: page.items.map((item) => ({
        lesson_id: item.lesson_id,
        teacher_id: item.teacher_id,
        teacher_name: item.teacher_name,
        student_id: item.student_id,
        student_name: item.student_name,
        satisfaction: item.satisfaction,
        content_fit: item.content_fit,
        comment: item.comment,
        created_at: item.created_at,
      })),
    };
  }
  async qualityPulse(actor: Actor) {
    requireRole(actor, 'teacher');
    const now = this.clock.now();
    const from = new Date(now.getTime() - FEEDBACK_WINDOW_MS);
    const fromIso = from.toISOString();
    const toIso = now.toISOString();

    const totals = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      if (!(await this.repo.teacherExists(tx, actor.id))) {
        throw new AppError(404, 'NOT_FOUND');
      }
      return required(await this.repo.totals(tx, actor.id, fromIso, toIso, now, now));
    });

    const {
      completed,
      no_show,
      cancelled,
      student_cancelled,
      pending_overdue,
      feedback_count,
      feedback_students,
    } = totals;
    const resolved = completed + no_show + cancelled;
    const insufficient =
      feedback_count < PULSE_MIN_FEEDBACK_COUNT || feedback_students < PULSE_MIN_DISTINCT_STUDENTS;

    return {
      teacher_id: actor.id,
      window_days: 30 as const,
      from: fromIso,
      to: toIso,
      as_of: now.toISOString(),
      minimum_feedback_count: 5 as const,
      minimum_distinct_students: 3 as const,
      lessons: { completed, no_show, cancelled, pending_overdue },
      completion_rate: resolved ? completed / resolved : null,
      teacher_completion_rate: computeTeacherCompletionRate({
        completed,
        no_show,
        cancelled,
        student_cancelled,
      }),
      feedback_count: insufficient ? null : feedback_count,
      feedback_rate: !insufficient && completed ? feedback_count / completed : null,
      average_satisfaction: insufficient ? null : totals.average_satisfaction,
      average_content_fit: insufficient ? null : totals.average_content_fit,
      insufficient_data: insufficient,
    };
  }

  async publicTeacherReviews(teacherId: string, input: PublicTeacherReviewsQuery) {
    if (!this.pages) throw new Error('Pagination provider is required');
    const pages = this.pages;
    const scope = `public-teacher-reviews:${teacherId}`;
    const cursor = pages.read(input.cursor, scope);
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const teacher = await this.repo.findPublicTeacherRating(tx, teacherId);
      if (!teacher) throw new AppError(404, 'NOT_FOUND');
      const rows = await this.repo.listPublicReviews(tx, {
        teacherId,
        cursorCreatedAt: cursor?.created_at ?? null,
        cursorId: cursor?.id ?? null,
        limit: input.limit + 1,
      });
      const page = pages.page(rows, input.limit, scope);
      return {
        teacher_id: teacher.user_id,
        avg_rating: teacher.avg_rating,
        review_count: teacher.review_count,
        items: page.items.map((item) => ({
          id: item.id,
          reviewer_name: anonymizeReviewerName(item.student_name),
          satisfaction: item.satisfaction,
          content_fit: item.content_fit,
          comment: item.comment,
          created_at: item.created_at,
        })),
        next_cursor: page.next_cursor,
      };
    });
  }
}
