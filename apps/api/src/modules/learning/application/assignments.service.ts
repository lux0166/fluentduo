import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requireRole } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import type { SqlClient } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { enrollmentFor } from '../../academics/academics.public';
import { lessonFor, lessonInEnrollment } from '../../scheduling/scheduling.public';
import { appendAudit } from '../../audit/audit.public';
import { AssignmentsRepository } from '../infrastructure/assignments.repository';
import type { Assignment } from '../infrastructure/assignments.repository';
import { SubmissionCyclesRepository } from '../infrastructure/submission-cycles.repository';
import { assertSubmissionEditable } from '../domain/learning-policy';
import type { AssignmentInput, SubmissionInput, ReviewInput } from '../presentation/learning-input';

@Injectable()
export class AssignmentsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AssignmentsRepository) private readonly repo: AssignmentsRepository,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(SubmissionCyclesRepository) private readonly cycles: SubmissionCyclesRepository,
  ) {}
  private async authorizeRead(sql: SqlClient, actor: Actor, assignment: Assignment) {
    if (assignment.teacher_id === actor.id && actor.roles.includes('teacher')) return;
    await enrollmentFor(sql, actor, assignment.enrollment_id);
  }
  private async authorizeReview(sql: SqlClient, actor: Actor, assignment: Assignment) {
    requireRole(actor, 'teacher');
    if (assignment.teacher_id !== actor.id)
      await enrollmentFor(sql, actor, assignment.enrollment_id, 'mentor');
  }
  async create(actor: Actor, input: AssignmentInput) {
    return this.db.transaction(async (tx) => {
      requireRole(actor, 'teacher');
      if (input.lesson_id) {
        try {
          const lesson = await lessonFor(tx, actor, input.lesson_id, 'teach');
          if (lesson.enrollment_id !== input.enrollment_id)
            throw new AppError(422, 'LESSON_ENROLLMENT_MISMATCH');
        } catch (error) {
          if (!(error instanceof AppError) || error.code !== 'NOT_FOUND') throw error;
          await enrollmentFor(tx, actor, input.enrollment_id, 'mentor');
          await lessonInEnrollment(tx, input.enrollment_id, input.lesson_id);
        }
      } else await enrollmentFor(tx, actor, input.enrollment_id, 'mentor');
      const now = this.clock.now();
      if (new Date(input.due_at).getTime() <= now.getTime())
        throw new AppError(422, 'INVALID_DEADLINE');
      const focusSkill =
        input.focus_skill !== undefined
          ? input.focus_skill
          : input.lesson_id
            ? await this.repo.derivedLessonSkill(tx, input.lesson_id)
            : null;
      const id = await this.repo.create(tx, { ...input, focus_skill: focusSkill }, actor.id, now);
      await appendAudit(tx, actor, 'assignment.created', 'assignment', id, { version: 1 });
      return required(await this.repo.find(tx, id, false, this.clock.now()));
    });
  }
  async list(actor: Actor, enrollmentId: string, limit: number, cursor?: string) {
    let teacherId: string | null = null;
    try {
      await enrollmentFor(this.db, actor, enrollmentId);
    } catch (error) {
      if (
        !(error instanceof AppError) ||
        error.code !== 'NOT_FOUND' ||
        !actor.roles.includes('teacher') ||
        !(await this.repo.hasOwned(this.db, enrollmentId, actor.id))
      )
        throw error;
      teacherId = actor.id;
    }
    const scope = `assignments:${enrollmentId}:${teacherId ?? 'all'}`;
    const after = this.pagination.read(cursor, scope);
    return this.pagination.page(
      await this.repo.list(
        this.db,
        enrollmentId,
        limit + 1,
        after?.created_at ?? null,
        after?.id ?? null,
        teacherId,
        this.clock.now(),
      ),
      limit,
      scope,
    );
  }
  async get(actor: Actor, id: string) {
    const row = required(await this.repo.find(this.db, id, false, this.clock.now()));
    await this.authorizeRead(this.db, actor, row);
    return row;
  }
  async submission(actor: Actor, assignmentId: string) {
    const assignment = required(await this.repo.find(this.db, assignmentId));
    await this.authorizeRead(this.db, actor, assignment);
    return required(await this.repo.submission(this.db, assignmentId));
  }
  async submit(actor: Actor, id: string, input: SubmissionInput) {
    return this.db.transaction(async (tx) => {
      requireRole(actor, 'student');
      const assignment = required(await this.repo.find(tx, id, true));
      const enrollment = await enrollmentFor(tx, actor, assignment.enrollment_id);
      if (enrollment.student_id !== actor.id) throw new AppError(404, 'NOT_FOUND');
      const current = await this.repo.submission(tx, id, true);
      const revision = Boolean(current?.reviewed_at && current.revision_request_id);
      if (revision && current?.revision_due_at && current.revision_due_at <= this.clock.now()) {
        checkVersion(current.version, input.version);
        throw new AppError(409, 'REVISION_DEADLINE_PASSED');
      }
      assertSubmissionEditable(
        current?.version ?? null,
        input.version,
        revision ? null : (current?.reviewed_at ?? null),
        revision ? required(current?.revision_due_at) : assignment.due_at,
        this.clock.now(),
      );
      await this.repo.submit(
        tx,
        id,
        input.answer_text,
        input.answer_url,
        this.clock.now(),
        current,
        revision,
      );
      const result = required(await this.repo.submission(tx, id));
      if (revision && current?.revision_request_id) {
        const attempt = required(await this.cycles.latestAttempt(tx, result.id));
        await this.cycles.fulfill(tx, current.revision_request_id, attempt.id);
      }
      await appendAudit(tx, actor, 'submission.updated', 'submission', result.id, {
        previous_version: current?.version ?? 0,
        version: result.version,
      });
      return { status: current ? 200 : 201, body: result };
    });
  }
  async review(actor: Actor, id: string, input: ReviewInput) {
    return this.db.transaction(async (tx) => {
      const prior = required(await this.repo.submissionById(tx, id));
      const assignment = required(await this.repo.find(tx, prior.assignment_id, true));
      await this.authorizeReview(tx, actor, assignment);
      const current = required(await this.repo.submission(tx, assignment.id, true));
      checkVersion(current.version, input.version);
      await this.repo.review(tx, id, actor.id, input.score, input.feedback, this.clock.now());
      await appendAudit(tx, actor, 'submission.reviewed', 'submission', id, {
        previous_version: current.version,
        version: current.version + 1,
        previous_score: current.score,
        new_score: input.score,
      });
      return required(await this.repo.submission(tx, assignment.id));
    });
  }
}
