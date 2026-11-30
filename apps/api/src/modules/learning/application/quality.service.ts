import { Inject, Injectable } from '@nestjs/common';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  requirePermission,
  requireRole,
} from '../../../shared/authorization/actor';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { AppError, required } from '../../../shared/errors/app-error';
import { lessonFor } from '../../scheduling/scheduling.public';
import { appendAudit } from '../../audit/audit.public';
import { sendLowQualityAlerts } from '../../notifications/notifications.public';
import { QualityRepository } from '../infrastructure/quality.repository';
import type { FeedbackInput, QualityQuery } from '../presentation/quality.contract';
const DAY_MS = 24 * 60 * 60 * 1000;
const FEEDBACK_WINDOW_DAYS = 30;
const FEEDBACK_WINDOW_MS = FEEDBACK_WINDOW_DAYS * DAY_MS;
const MAX_REPORT_WINDOW_DAYS = 90;
const MINIMUM_FEEDBACK_COUNT = 3;
@Injectable()
export class QualityService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(QualityRepository) private readonly repo: QualityRepository,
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
      if (!(await this.repo.teacherExists(tx, lesson.teacher_id, 'FOR SHARE')))
        throw new AppError(404, 'NOT_FOUND');
      const now = this.clock.now();
      if (
        now.getTime() < lesson.ended_at.getTime() ||
        now.getTime() - lesson.ended_at.getTime() > FEEDBACK_WINDOW_MS
      )
        throw new AppError(409, 'FEEDBACK_WINDOW_CLOSED');
      if (await this.repo.feedback(tx, lessonId))
        throw new AppError(409, 'FEEDBACK_ALREADY_SUBMITTED');
      const feedback = required(
        await this.repo.create(
          tx,
          lessonId,
          input.satisfaction,
          input.content_fit,
          input.comment,
          now,
        ),
      );
      if (input.content_fit <= 2 || input.satisfaction <= 2) {
        await sendLowQualityAlerts(
          tx,
          lesson,
          { satisfaction: input.satisfaction, contentFit: input.content_fit },
          now,
        );
      }
      await appendAudit(tx, actor, 'lesson.feedback_submitted', 'lesson', lessonId, {});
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
    const { completed, no_show, cancelled, pending_overdue, feedback_count } = totals;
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
      completion_rate: resolved ? completed / resolved : null,
      feedback_count: showFeedbackCount ? feedback_count : null,
      feedback_rate: showFeedbackCount && completed ? feedback_count / completed : null,
      average_satisfaction: insufficient ? null : totals.average_satisfaction,
      average_content_fit: insufficient ? null : totals.average_content_fit,
      insufficient_data: insufficient,
    };
  }
}
