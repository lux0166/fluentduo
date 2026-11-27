import { Inject, Injectable } from '@nestjs/common';
import { requireAnyPermission, requireRole } from '../../../shared/authorization/actor';
import type { Actor, Role } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { AppError, required } from '../../../shared/errors/app-error';
import { enrollmentFor } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { compareMeasurements, validateScores } from '../domain/learning-policy';
import { AssessmentsRepository } from '../infrastructure/assessments.repository';
import { ReassessmentRepository } from '../infrastructure/reassessment.repository';
import type { CheckpointRow } from '../infrastructure/reassessment.repository';
import { RubricsRepository } from '../infrastructure/rubrics.repository';
import type { CheckpointInput } from '../presentation/learning-cycles.contract';

@Injectable()
export class ReassessmentService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(AssessmentsRepository) private readonly assessments: AssessmentsRepository,
    @Inject(ReassessmentRepository) private readonly repo: ReassessmentRepository,
    @Inject(RubricsRepository)
    private readonly rubrics: RubricsRepository = new RubricsRepository(),
  ) {}
  private today() {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(
      this.clock.now(),
    );
  }
  private async project(sql: SqlClient, rows: CheckpointRow[]) {
    if (!rows.length) return [];
    const ids = [
      ...new Set(
        rows.flatMap((row) => [
          row.baseline_assessment_id,
          ...(row.completed_assessment_id ? [row.completed_assessment_id] : []),
        ]),
      ),
    ];
    const resolved = await this.repo.resolved(sql, ids);
    const rubricMap = await this.rubrics.findMany(
      sql,
      rows.map((row) => row.rubric_version),
    );
    const scores = await this.assessments.scoresFor(
      sql,
      resolved.map((row) => row.id),
    );
    return rows.map((row) => {
      const {
        total_completed,
        plan_revision,
        plan_goal,
        plan_total,
        plan_completed,
        sort_time,
        ...data
      } = row as CheckpointRow & { sort_time: Date };
      void sort_time;
      const baseline = resolved.find((item) => item.root === row.baseline_assessment_id),
        latest = resolved.find((item) => item.root === row.completed_assessment_id);
      const rubric = required(rubricMap.get(row.rubric_version));
      return {
        ...data,
        rubric,
        completed_since: Math.max(0, total_completed - row.baseline_completed_count),
        remaining_lessons:
          row.completed_lessons === null
            ? null
            : Math.max(0, row.completed_lessons - (total_completed - row.baseline_completed_count)),
        plan_progress:
          row.plan_id && plan_revision && plan_goal !== null
            ? {
                plan_id: row.plan_id,
                revision: plan_revision,
                goal: plan_goal,
                total: plan_total,
                completed: plan_completed,
              }
            : null,
        comparison:
          baseline && latest
            ? {
                ...compareMeasurements(
                  [baseline, latest].map((item) => ({
                    id: item.id,
                    assessed_at: item.assessed_at,
                    scores: scores.get(item.id) ?? [],
                  })),
                  rubric.aggregation_rule,
                ),
                rubric,
              }
            : null,
      };
    });
  }
  async list(actor: Actor, enrollmentId: string, limit: number, cursor?: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, enrollmentId),
        scope = `reassessment:${actor.id}:${enrollmentId}`,
        before = this.pages.read(cursor, scope);
      const page = this.pages.page(
        await this.repo.list(tx, actor, enrollmentId, this.today(), limit + 1, before),
        limit,
        scope,
      );
      return {
        ...page,
        items: await this.project(tx, page.items),
        measurement_options: await this.repo.options(tx, enrollmentId),
        can_manage:
          actor.roles.includes('teacher') &&
          actor.id === enrollment.mentor_id &&
          actor.id !== enrollment.student_id &&
          enrollment.status !== 'closed',
      };
    });
  }
  async due(
    actor: Actor,
    limit: number,
    cursor?: string,
    role?: Role,
    status: 'due' | 'upcoming' | 'all' = 'due',
  ) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      if (role) {
        requireRole(actor, role);
        if (role === 'admin') {
          requireAnyPermission(actor, 'academics.view', 'academics.manage');
        }
        actor = { ...actor, roles: [role] };
      }
      const scope = `due-reassessment:${actor.id}:${actor.roles.join(',')}:${status}`,
        before = this.pages.read(cursor, scope);
      const page = this.pages.page(
        await this.repo.list(
          tx,
          actor,
          null,
          this.today(),
          limit + 1,
          before,
          status === 'all' ? undefined : status,
        ),
        limit,
        scope,
      );
      return { ...page, items: await this.project(tx, page.items) };
    });
  }
  private async one(sql: SqlClient, id: string) {
    return required(
      (await this.project(sql, [required(await this.repo.get(sql, id, this.today()))]))[0],
    );
  }
  create(actor: Actor, enrollmentId: string, input: CheckpointInput, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /enrollments/${enrollmentId}/reassessment-checkpoints`,
      key,
      input,
      async (tx) => {
        const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
        if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
        const base = required(await this.assessments.find(tx, input.baseline_assessment_id));
        if (base.enrollment_id !== enrollmentId) throw new AppError(404, 'NOT_FOUND');
        if (base.status !== 'published' || base.supersedes_id)
          throw new AppError(409, 'INVALID_REASSESSMENT_BASELINE');
        const [effective] = await this.repo.resolved(tx, [base.id]);
        validateScores(await this.assessments.scores(tx, required(effective).id), true);
        if (input.due_date !== null && input.due_date < this.today())
          throw new AppError(422, 'INVALID_CHECKPOINT_DATE');
        const id = await this.repo.create(tx, enrollmentId, actor.id, input, this.clock.now());
        await appendAudit(tx, actor, 'reassessment.created', 'assessment', base.id, {});
        return { status: 201, body: await this.one(tx, id) };
      },
      async (tx) => {
        await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
      },
    );
  }
  complete(actor: Actor, id: string, assessmentId: string, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /reassessment-checkpoints/${id}/completions`,
      key,
      { assessment_id: assessmentId },
      async (tx) => {
        const prior = required(await this.repo.get(tx, id, this.today()));
        const enrollment = await enrollmentFor(tx, actor, prior.enrollment_id, 'mentor', true);
        if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
        const checkpoint = required(await this.repo.get(tx, id, this.today()));
        if (!['upcoming', 'due'].includes(checkpoint.status))
          throw new AppError(409, 'CHECKPOINT_ALREADY_ENDED');
        const result = required(await this.assessments.find(tx, assessmentId));
        if (result.enrollment_id !== checkpoint.enrollment_id) throw new AppError(404, 'NOT_FOUND');
        if (
          result.status !== 'published' ||
          result.supersedes_id ||
          result.rubric_version !== checkpoint.rubric_version ||
          result.assessed_at <= checkpoint.baseline_assessed_at ||
          result.assessed_at < new Date(checkpoint.created_at)
        )
          throw new AppError(409, 'INVALID_REASSESSMENT_RESULT');
        if (await this.repo.usedOutcome(tx, assessmentId))
          throw new AppError(409, 'ASSESSMENT_ALREADY_LINKED');
        const [effective] = await this.repo.resolved(tx, [result.id]);
        validateScores(await this.assessments.scores(tx, required(effective).id), true);
        await this.repo.complete(tx, id, assessmentId, actor.id, this.clock.now());
        await appendAudit(tx, actor, 'reassessment.completed', 'assessment', assessmentId, {});
        return { status: 200, body: await this.one(tx, id) };
      },
      async (tx) => {
        const row = required(await this.repo.get(tx, id, this.today()));
        await enrollmentFor(tx, actor, row.enrollment_id, 'mentor', true);
      },
    );
  }
  cancel(actor: Actor, id: string, reason: string, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /reassessment-checkpoints/${id}/cancellations`,
      key,
      { reason },
      async (tx) => {
        const prior = required(await this.repo.get(tx, id, this.today()));
        const enrollment = await enrollmentFor(tx, actor, prior.enrollment_id, 'mentor', true);
        if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
        const row = required(await this.repo.get(tx, id, this.today()));
        if (!['upcoming', 'due'].includes(row.status))
          throw new AppError(409, 'CHECKPOINT_ALREADY_ENDED');
        await this.repo.cancel(tx, id, actor.id, reason, this.clock.now());
        await appendAudit(
          tx,
          actor,
          'reassessment.cancelled',
          'assessment',
          row.baseline_assessment_id,
          { reason },
        );
        return { status: 200, body: await this.one(tx, id) };
      },
      async (tx) => {
        const row = required(await this.repo.get(tx, id, this.today()));
        await enrollmentFor(tx, actor, row.enrollment_id, 'mentor', true);
      },
    );
  }
}
