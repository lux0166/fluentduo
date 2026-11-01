import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requireRole } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { Clock } from '../../../shared/clock/clock';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { enrollmentFor } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { ContentRepository } from './content.repository';
import { PracticeRepository } from './practice.repository';
import type { PracticeItem } from './practice.repository';
import { sourceCheck, lockEvidence } from './path-access';
import { nextReview, selectToday } from './practice.policy';
import type { ErrorInput } from './practice.contract';
import { lockContentExposure } from '../improvement/content-exposure';
@Injectable()
export class PracticeService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(PracticeRepository) private readonly repo: PracticeRepository,
    @Inject(ContentRepository) private readonly content: ContentRepository,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Pagination) private readonly pagination: Pagination,
  ) {}
  async errors(
    actor: Actor,
    enrollmentId: string,
    input: { limit: number; cursor?: string | undefined },
  ) {
    return this.db.transaction(async (tx) => {
      await enrollmentFor(tx, actor, enrollmentId, 'read', true);
      const scope = `learning-errors:${actor.id}:${enrollmentId}`;
      return this.pagination.page(
        await this.repo.listErrors(
          tx,
          enrollmentId,
          input.limit + 1,
          this.pagination.read(input.cursor, scope),
        ),
        input.limit,
        scope,
      );
    });
  }
  createError(actor: Actor, enrollmentId: string, input: ErrorInput, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /enrollments/${enrollmentId}/learning-errors`,
      key,
      input,
      async (tx) => {
        const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
        await lockContentExposure(tx, enrollment.student_id);
        await lockEvidence(tx, input.source_kind, input.source_id);
        if (
          !(await sourceCheck(
            tx,
            enrollmentId,
            input.source_kind,
            input.source_id,
            input.source_version,
          ))
        )
          throw new AppError(409, 'STALE_LEARNING_SOURCE');
        const content = required(await this.content.find(tx, input.content_id, true));
        if (content.status !== 'published' || content.competency_code !== input.competency_code)
          throw new AppError(409, 'CONTENT_NOT_APPLICABLE');
        const created = await this.repo.createError(tx, actor.id, input, this.clock.now());
        await appendAudit(tx, actor, 'learning_error.created', 'learning_error', created.id, {
          source_version: input.source_version,
        });
        return { status: 201, body: created };
      },
      async (tx) => {
        await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
      },
    );
  }
  async archive(actor: Actor, id: string, input: { version: number; status: 'archived' }) {
    return this.db.transaction(async (tx) => {
      const prior = required(await this.repo.error(tx, id));
      await enrollmentFor(tx, actor, prior.enrollment_id, 'mentor', true);
      const current = required(await this.repo.error(tx, id, true));
      checkVersion(current.version, input.version);
      if (current.status !== 'active') throw new AppError(409, 'INVALID_STATE');
      await this.repo.archive(tx, id);
      await appendAudit(tx, actor, 'learning_error.archived', 'learning_error', id, {
        version: current.version + 1,
      });
      return { id, status: 'archived' as const, version: current.version + 1 };
    });
  }
  private sourceValid(sql: SqlClient, row: PracticeItem) {
    return sourceCheck(
      sql,
      row.enrollment_id,
      row.submission_id ? 'submission' : 'lesson',
      row.submission_id ?? required(row.lesson_id),
      row.source_version,
    );
  }
  async item(actor: Actor, id: string) {
    return this.db.transaction(async (tx) => {
      const prior = required(await this.repo.item(tx, id));
      await enrollmentFor(tx, actor, prior.enrollment_id, 'read', true);
      const row = required(await this.repo.item(tx, id));
      return {
        id: row.id,
        prompt: row.prompt,
        options: row.options,
        title: row.title,
        estimated_minutes: row.estimated_minutes,
        source_valid: await this.sourceValid(tx, row),
        latest_attempt: await this.repo.latestAttempt(tx, id),
        next_due_at: row.next_due_at,
      };
    });
  }
  private async writableItem(sql: SqlClient, actor: Actor, id: string) {
    requireRole(actor, 'student');
    const prior = required(await this.repo.item(sql, id));
    const enrollment = await enrollmentFor(sql, actor, prior.enrollment_id, 'read', true);
    if (actor.id !== enrollment.student_id) throw new AppError(404, 'NOT_FOUND');
    await lockEvidence(
      sql,
      prior.submission_id ? 'submission' : 'lesson',
      prior.submission_id ?? required(prior.lesson_id),
    );
    const row = required(await this.repo.item(sql, id, true));
    const content = required(await this.content.find(sql, row.content_id, true));
    if (row.error_status !== 'active' || content.status !== 'published')
      throw new AppError(409, 'PRACTICE_UNAVAILABLE');
    if (!(await this.sourceValid(sql, row))) throw new AppError(409, 'STALE_LEARNING_SOURCE');
    return row;
  }
  attempt(actor: Actor, id: string, input: { answer_index: number }, key: unknown) {
    requireRole(actor, 'student');
    return this.idem.execute(
      actor,
      `POST /practice-items/${id}/attempts`,
      key,
      input,
      async (tx) => {
        const row = await this.writableItem(tx, actor, id);
        if (input.answer_index >= row.options.length)
          throw new AppError(422, 'INVALID_ANSWER_OPTION');
        const correct = input.answer_index === row.correct_index,
          now = this.clock.now();
        const review = nextReview(
          now,
          row.stage,
          row.last_attempt_id !== null,
          correct,
          row.next_due_at,
        );
        const attemptId = await this.repo.attempt(
          tx,
          id,
          input.answer_index,
          correct,
          review.stage,
          review.next_due_at,
          now,
        );
        await appendAudit(tx, actor, 'practice_attempt.graded', 'practice_attempt', attemptId, {
          correct,
          policy_version: 'review-v1',
        });
        return {
          status: 201,
          body: { id: attemptId, correct, explanation: row.explanation, ...review },
        };
      },
      async (tx) => {
        await this.writableItem(tx, actor, id);
      },
    );
  }
  async today(actor: Actor, enrollmentId: string, budgetMinutes: number) {
    return this.db.transaction(async (tx) => {
      await enrollmentFor(tx, actor, enrollmentId, 'read', true);
      const now = this.clock.now();
      return selectToday(
        await this.repo.due(tx, enrollmentId, now),
        budgetMinutes,
        await this.repo.goalAssignments(tx, enrollmentId, now),
      );
    });
  }
}
