import { Inject, Injectable, Optional } from '@nestjs/common';
import { requireRole } from '../../../shared/authorization/actor';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { Pagination } from '../../../shared/database/pagination';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { enrollmentFor } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import {
  deliverNotificationAndEmail,
  formatLessonTimeForTimezone,
  recipientTimezone,
} from '../../notifications/notifications.public';
import { AssignmentsRepository } from '../infrastructure/assignments.repository';
import { SubmissionCyclesRepository } from '../infrastructure/submission-cycles.repository';
import type { RevisionInput } from '../presentation/learning-cycles.contract';
import {
  AssignmentContentStore,
  stripAssignmentStorageMeta,
  stripReviewStorageMeta,
} from './assignment-content.store';

@Injectable()
export class SubmissionCyclesService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(AssignmentsRepository) private readonly assignments: AssignmentsRepository,
    @Inject(SubmissionCyclesRepository) private readonly cycles: SubmissionCyclesRepository,
    @Optional()
    @Inject(AssignmentContentStore)
    private readonly contentStore?: AssignmentContentStore,
  ) {}
  private async assignment(sql: SqlClient, actor: Actor, id: string, write = false) {
    const prior = required(await this.assignments.find(sql, id));
    let enrollmentStatus: string | undefined;
    let studentId: string | undefined;
    if (write) {
      requireRole(actor, 'teacher');
      const enr = required(
        (
          await sql.query<{ status: string; student_id: string }>(
            'SELECT status,student_id FROM enrollments WHERE id=$1 FOR UPDATE',
            [prior.enrollment_id],
          )
        ).rows[0],
      );
      enrollmentStatus = enr.status;
      studentId = enr.student_id;
    }
    const owns = actor.roles.includes('teacher') && prior.teacher_id === actor.id;
    if (!owns || studentId === actor.id)
      await enrollmentFor(sql, actor, prior.enrollment_id, write ? 'mentor' : 'read');
    if (write && enrollmentStatus === 'closed') throw new AppError(409, 'INVALID_STATE');
    return write ? required(await this.assignments.find(sql, id, true)) : prior;
  }
  async attempts(actor: Actor, assignmentId: string, limit: number, cursor?: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const assignment = await this.assignment(tx, actor, assignmentId);
      const can_review =
        actor.roles.includes('teacher') &&
        ((assignment.teacher_id === actor.id &&
          (
            await tx.query('SELECT id FROM enrollments WHERE id=$1 AND student_id<>$2', [
              assignment.enrollment_id,
              actor.id,
            ])
          ).rowCount === 1) ||
          (
            await tx.query(
              'SELECT id FROM enrollments WHERE id=$1 AND mentor_id=$2 AND student_id<>$2',
              [assignment.enrollment_id, actor.id],
            )
          ).rowCount === 1);
      const submission = await this.assignments.submission(tx, assignmentId);
      const scope = `attempts:${actor.id}:${assignmentId}`,
        before = this.pages.read(cursor, scope);
      if (!submission) return { items: [], next_cursor: null, can_review };
      const page = this.pages.page(
        await this.cycles.attempts(tx, submission.id, limit + 1, before?.id),
        limit,
        scope,
      );
      const ids = page.items.map((row) => row.id),
        reviews = await this.cycles.latestReviews(tx, ids),
        requests = await this.cycles.latestRevisions(tx, ids, this.clock.now());
      const items = await Promise.all(
        page.items.map(async (row) => {
          const hydratedAttempt = this.contentStore
            ? await this.contentStore.hydrateAttempt(row)
            : stripAssignmentStorageMeta(row);
          const review = reviews.find((item) => item.attempt_id === row.id);
          if (!review)
            return {
              ...hydratedAttempt,
              review_count: 0,
              latest_review: null,
              latest_revision: requests.find((item) => item.attempt_id === row.id) ?? null,
            };
          const hydratedReview = this.contentStore
            ? await this.contentStore.hydrateReview(review)
            : stripReviewStorageMeta(review);
          const { review_count, ...latest_review } = hydratedReview;
          return {
            ...hydratedAttempt,
            review_count: review_count ?? 0,
            latest_review,
            latest_revision: requests.find((item) => item.attempt_id === row.id) ?? null,
          };
        }),
      );
      return {
        ...page,
        can_review,
        items,
      };
    });
  }
  async reviews(actor: Actor, attemptId: string, limit: number, cursor?: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const attempt = required(await this.cycles.attempt(tx, attemptId)),
        submission = required(await this.assignments.submissionById(tx, attempt.submission_id));
      await this.assignment(tx, actor, submission.assignment_id);
      const scope = `attempt-reviews:${actor.id}:${attemptId}`,
        before = this.pages.read(cursor, scope);
      const page = this.pages.page(
        await this.cycles.reviews(tx, attemptId, limit + 1, before?.id),
        limit,
        scope,
      );
      return {
        ...page,
        items: await Promise.all(
          page.items.map((review) =>
            this.contentStore
              ? this.contentStore.hydrateReview(review)
              : Promise.resolve(stripReviewStorageMeta(review)),
          ),
        ),
      };
    });
  }
  async revisions(actor: Actor, submissionId: string, limit: number, cursor?: string) {
    const submission = required(await this.assignments.submissionById(this.db, submissionId));
    await this.assignment(this.db, actor, submission.assignment_id);
    const scope = `revision-requests:${actor.id}:${submissionId}`,
      before = this.pages.read(cursor, scope);
    return this.pages.page(
      await this.cycles.revisions(this.db, submissionId, this.clock.now(), limit + 1, before?.id),
      limit,
      scope,
    );
  }
  request(actor: Actor, submissionId: string, input: RevisionInput, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /submissions/${submissionId}/revision-requests`,
      key,
      input,
      async (tx) => {
        const prior = required(await this.assignments.submissionById(tx, submissionId));
        const assignment = await this.assignment(tx, actor, prior.assignment_id, true);
        const current = required(await this.assignments.submission(tx, prior.assignment_id, true));
        checkVersion(current.version, input.version);
        if (!current.reviewed_at) throw new AppError(409, 'REVISION_REQUIRES_REVIEW');
        const now = this.clock.now(),
          due = new Date(input.due_at);
        if (due <= now) throw new AppError(422, 'INVALID_REVISION_DEADLINE');
        const attempt = required(await this.cycles.latestAttempt(tx, submissionId)),
          [pending] = await this.cycles.latestRevisions(tx, [attempt.id], now);
        if (pending?.status === 'open') throw new AppError(409, 'REVISION_ALREADY_OPEN');
        const [review] = await this.cycles.latestReviews(tx, [attempt.id]);
        const id = await this.cycles.createRevision(
          tx,
          submissionId,
          required(review).id,
          actor.id,
          input.instructions,
          due,
          now,
        );
        await appendAudit(
          tx,
          actor,
          'submission.revision_requested',
          'submission',
          submissionId,
          {},
        );
        const target = (
          await tx.query<{ student_id: string }>('SELECT student_id FROM enrollments WHERE id=$1', [
            assignment.enrollment_id,
          ])
        ).rows[0];
        if (target) {
          const studentTz = await recipientTimezone(tx, target.student_id, 'student');
          const formattedDue = formatLessonTimeForTimezone(due, studentTz);
          await deliverNotificationAndEmail(tx, {
            userId: target.student_id,
            lessonId: assignment.lesson_id ?? null,
            dedupeKey: `revision:${id}:requested:${target.student_id}`,
            title: 'Giáo viên yêu cầu sửa bài tập',
            body: `Giáo viên đã yêu cầu bạn chỉnh sửa và nộp lại bài "${assignment.title}" trước ${formattedDue}. Hãy xem hướng dẫn chi tiết.`,
            templateKey: 'submission.revision_requested',
            category: 'learning',
            actionUrl: `/student/bai-tap/${assignment.id}?ho-so=${assignment.enrollment_id}`,
            entityType: 'assignment',
            entityId: assignment.id,
            payload: {
              assignment_id: assignment.id,
              submission_id: submissionId,
              revision_request_id: id,
              revision_due_at: due.toISOString(),
            },
            now,
          });
        }
        return { status: 201, body: required(await this.cycles.revision(tx, id, now)) };
      },
      async (tx) => {
        const prior = required(await this.assignments.submissionById(tx, submissionId));
        await this.assignment(tx, actor, prior.assignment_id, true);
      },
    );
  }
  cancel(actor: Actor, id: string, reason: string, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /submission-revision-requests/${id}/cancellations`,
      key,
      { reason },
      async (tx) => {
        const request = required(await this.cycles.revision(tx, id, this.clock.now())),
          submission = required(await this.assignments.submissionById(tx, request.submission_id));
        await this.assignment(tx, actor, submission.assignment_id, true);
        const current = required(await this.cycles.revision(tx, id, this.clock.now()));
        if (!['open', 'expired'].includes(current.status)) throw new AppError(409, 'INVALID_STATE');
        await this.cycles.cancel(tx, id, actor.id, reason, this.clock.now());
        await appendAudit(tx, actor, 'submission.revision_cancelled', 'submission', submission.id, {
          reason,
        });
        return {
          status: 200,
          body: required(await this.cycles.revision(tx, id, this.clock.now())),
        };
      },
      async (tx) => {
        const request = required(await this.cycles.revision(tx, id, this.clock.now())),
          submission = required(await this.assignments.submissionById(tx, request.submission_id));
        await this.assignment(tx, actor, submission.assignment_id, true);
      },
    );
  }
}
