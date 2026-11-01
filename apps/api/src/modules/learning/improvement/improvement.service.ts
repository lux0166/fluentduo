import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { SqlClient, Transaction } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { Pagination } from '../../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { enrollmentFor } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { PathRepository } from '../path/path.repository';
import type { Observation, PublishedContent } from '../path/path.repository';
import { observationOutput } from '../path/path.contract';
import { lockEvidence } from '../path/path-access';
import { AssignmentsRepository } from '../infrastructure/assignments.repository';
import { PlansRepository } from '../infrastructure/plans.repository';
import { ImprovementRepository } from './improvement.repository';
import type { ImprovementRow } from './improvement.repository';
import { lockContentExposure } from './content-exposure';
import { hasImproved, IMPROVEMENT_POLICY, normalizedPrompt } from './improvement.policy';
import { improvementOutput, reassessmentCandidate } from './improvement.contract';
import type {
  StartImprovement,
  ReleaseReassessment,
  ConcludeImprovement,
  CancelImprovement,
} from './improvement.contract';

@Injectable()
export class ImprovementService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(ImprovementRepository) private readonly repo: ImprovementRepository,
    @Inject(PathRepository) private readonly path: PathRepository,
    @Inject(AssignmentsRepository) private readonly assignments: AssignmentsRepository,
    @Inject(PlansRepository) private readonly plans: PlansRepository,
  ) {}
  private async observation(tx: SqlClient, id: string, lock = false): Promise<Observation> {
    let row = required((await this.path.observationsByIds(tx, [id]))[0]);
    if (lock) {
      await lockEvidence(tx, row.source_kind, row.source_id);
      row = required((await this.path.observationsByIds(tx, [id]))[0]);
    }
    return row;
  }
  private async authorize(tx: SqlClient, actor: Actor, id: string, mutate = false) {
    const prior = required(await this.repo.find(tx, id));
    const enrollment = await enrollmentFor(
      tx,
      actor,
      prior.enrollment_id,
      mutate ? 'mentor' : 'read',
      true,
    );
    if (mutate) await lockContentExposure(tx, enrollment.student_id);
    return required(await this.repo.find(tx, id, mutate));
  }
  private assertOpen(row: ImprovementRow, version: number, requireCurrent = true) {
    checkVersion(row.version, version);
    if (row.result) throw new AppError(409, 'IMPROVEMENT_ALREADY_CLOSED');
    if (requireCurrent && row.plan_status !== 'published')
      throw new AppError(409, 'PLAN_NOT_CURRENT');
  }
  private async validBaseline(tx: Transaction, row: ImprovementRow) {
    const baseline = await this.observation(tx, row.baseline_observation_id, true);
    if (!baseline.valid) throw new AppError(409, 'STALE_IMPROVEMENT_EVIDENCE');
    return baseline;
  }
  private async present(tx: SqlClient, rows: ImprovementRow[]) {
    if (!rows.length) return [];
    const observations = await this.path.observationsByIds(
      tx,
      rows.flatMap((r) => [
        r.baseline_observation_id,
        ...(r.after_observation_id ? [r.after_observation_id] : []),
      ]),
    );
    const tasks = await this.repo.tasks(
      tx,
      rows.map((r) => r.id),
    );
    // One batch for release snapshots, not one query per cycle.
    const snapshots = (
      await tx.query<{ cycle_id: string; practice_version: number }>(
        `SELECT cycle_id,practice_version FROM learning_improvement_tasks WHERE cycle_id=ANY($1::uuid[]) AND phase='reassessment'`,
        [rows.map((r) => r.id)],
      )
    ).rows;
    const publicObservation = (o: Observation) => observationOutput.strip().parse(o);
    return rows.map((row) => {
      const baseline = required(observations.find((o) => o.id === row.baseline_observation_id));
      const after = observations.find((o) => o.id === row.after_observation_id);
      const owned = tasks.filter((t) => t.cycle_id === row.id);
      const practice = owned.find((t) => t.phase === 'practice');
      const released = snapshots.find((s) => s.cycle_id === row.id);
      const stale: z.infer<typeof improvementOutput>['stale_reasons'] = [];
      if (!baseline.valid) stale.push('baseline_changed');
      if (row.plan_status !== 'published') stale.push('plan_not_current');
      if (released && practice?.submission_version !== released.practice_version)
        stale.push('practice_changed');
      if (after && !after.valid) stale.push('reassessment_changed');
      return improvementOutput.parse({
        id: row.id,
        enrollment_id: row.enrollment_id,
        plan_id: row.plan_id,
        criterion_id: row.criterion_id,
        criterion_label: row.criterion_label,
        competency_code: row.competency_code,
        reason: row.reason,
        created_at: row.created_at,
        version: row.version,
        policy_version: IMPROVEMENT_POLICY,
        status: row.result
          ? row.result === 'cancelled'
            ? 'cancelled'
            : 'concluded'
          : owned.some((t) => t.phase === 'reassessment')
            ? 'reassessing'
            : 'practicing',
        baseline: publicObservation(baseline),
        tasks: owned.map((t) => ({
          phase: t.phase,
          assignment_id: t.assignment_id,
          content_id: t.content_id,
          title: t.title,
          due_at: t.due_at.toISOString(),
          submission_id: t.submission_id,
          submission_version: t.submission_version,
          reviewed: t.reviewed,
        })),
        closure: row.result
          ? {
              result: row.result,
              reason: row.closure_reason,
              mentor_id: row.mentor_id,
              created_at: row.closure_at?.toISOString(),
              after: after ? publicObservation(after) : null,
            }
          : null,
        stale_reasons: stale,
      });
    });
  }
  private async output(tx: SqlClient, id: string) {
    return required((await this.present(tx, [required(await this.repo.find(tx, id))]))[0]);
  }
  async get(actor: Actor, id: string) {
    return this.db.transaction(async (tx) => {
      const row = await this.authorize(tx, actor, id);
      return required((await this.present(tx, [row]))[0]);
    });
  }
  async list(
    actor: Actor,
    enrollmentId: string,
    input: { limit: number; cursor?: string | undefined },
  ) {
    return this.db.transaction(async (tx) => {
      await enrollmentFor(tx, actor, enrollmentId, 'read', true);
      const scope = `improvement:${actor.id}:${enrollmentId}`;
      const page = this.pages.page(
        await this.repo.list(
          tx,
          enrollmentId,
          input.limit + 1,
          this.pages.read(input.cursor, scope),
        ),
        input.limit,
        scope,
      );
      return { ...page, items: await this.present(tx, page.items) };
    });
  }
  private deadline(dueAt: string) {
    if (new Date(dueAt) <= this.clock.now()) throw new AppError(422, 'FUTURE_DEADLINE_REQUIRED');
  }
  private contentApplicable(content: PublishedContent, code: string, level: string) {
    if (
      content.status !== 'published' ||
      content.competency_code !== code ||
      content.support_level !== level
    )
      throw new AppError(409, 'CONTENT_NOT_APPLICABLE');
  }
  private async assign(
    tx: Transaction,
    actor: Actor,
    row: { id: string; enrollment_id: string; criterion_id: string },
    content: PublishedContent,
    phase: 'practice' | 'reassessment',
    dueAt: string,
    practiceVersion: number | null,
  ) {
    const options = z.array(z.string()).min(2).max(6).parse(content.options);
    const assignmentId = await this.assignments.create(
      tx,
      {
        enrollment_id: row.enrollment_id,
        title: content.title,
        instructions: `${content.prompt}\n${options.map((o, i) => `${i + 1}. ${o}`).join('\n')}`,
        due_at: dueAt,
      },
      actor.id,
      this.clock.now(),
    );
    await tx.query('INSERT INTO assignment_criteria(assignment_id,criterion_id) VALUES($1,$2)', [
      assignmentId,
      row.criterion_id,
    ]);
    await tx.query(
      `INSERT INTO learning_improvement_tasks(cycle_id,phase,assignment_id,content_id,practice_version) VALUES($1,$2,$3,$4,$5)`,
      [row.id, phase, assignmentId, content.id, practiceVersion],
    );
    await appendAudit(tx, actor, 'assignment.created', 'assignment', assignmentId, { version: 1 });
  }
  start(actor: Actor, enrollmentId: string, input: StartImprovement, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /enrollments/${enrollmentId}/improvement-cycles`,
      key,
      input,
      async (tx) => {
        const e = await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
        await lockContentExposure(tx, e.student_id);
        const before = await this.observation(tx, input.baseline_observation_id);
        const criterion = required(await this.path.criterion(tx, before.criterion_id));
        const plan = required(await this.plans.find(tx, criterion.plan_id));
        if (plan.enrollment_id !== enrollmentId) throw new AppError(404, 'NOT_FOUND');
        if (plan.status !== 'published') throw new AppError(409, 'PLAN_NOT_CURRENT');
        const baseline = await this.observation(tx, before.id, true);
        if (!baseline.valid || baseline.outcome === 'independent')
          throw new AppError(409, 'INVALID_IMPROVEMENT_BASELINE');
        if (await this.repo.hasOpen(tx, criterion.id))
          throw new AppError(409, 'IMPROVEMENT_ALREADY_OPEN');
        this.deadline(input.due_at);
        const content = required(await this.path.content(tx, input.practice_content_id));
        this.contentApplicable(content, criterion.competency_code, 'guided');
        const id = randomUUID();
        await tx.query(
          `INSERT INTO learning_improvement_cycles(id,baseline_observation_id,reason,created_by,created_at) VALUES($1,$2,$3,$4,$5)`,
          [id, baseline.id, input.reason, actor.id, this.clock.now()],
        );
        await this.assign(
          tx,
          actor,
          { id, enrollment_id: enrollmentId, criterion_id: criterion.id },
          content,
          'practice',
          input.due_at,
          null,
        );
        await appendAudit(
          tx,
          actor,
          'learning_plan.improvement_started',
          'learning_plan',
          plan.id,
          { cycle_id: id, reason: input.reason, version: 1 },
        );
        return { status: 201, body: await this.output(tx, id) };
      },
      async (tx) => {
        await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
      },
    );
  }
  private async training(tx: Transaction, row: ImprovementRow) {
    await this.repo.lockTasks(tx, row.id);
    const trained = await this.repo.practiceEvidence(tx, row.id);
    if (!trained) throw new AppError(409, 'PRACTICE_REVIEW_REQUIRED');
    const release = await this.repo.releaseSnapshot(tx, row.id);
    if (release && release.practice_version !== trained.source_version)
      throw new AppError(409, 'STALE_IMPROVEMENT_EVIDENCE');
    return trained;
  }
  private async unseen(tx: SqlClient, studentId: string, prompt: string) {
    const normalized = normalizedPrompt(prompt);
    return !(await this.repo.exposure(tx, studentId)).some((text) =>
      normalizedPrompt(text).includes(normalized),
    );
  }
  async candidates(
    actor: Actor,
    id: string,
    input: { limit: number; cursor?: string | undefined },
  ) {
    return this.db.transaction(async (tx) => {
      const row = await this.authorize(tx, actor, id, true);
      this.assertOpen(row, row.version);
      await this.validBaseline(tx, row);
      await this.training(tx, row);
      if ((await this.repo.tasks(tx, [id])).some((t) => t.phase === 'reassessment'))
        throw new AppError(409, 'REASSESSMENT_ALREADY_RELEASED');
      const scope = `reassessment-candidates:${actor.id}:${id}:${row.version}`;
      const exposure = (await this.repo.exposure(tx, row.student_id)).map(normalizedPrompt);
      const rows = (
        await this.repo.candidates(tx, row.competency_code, this.pages.read(input.cursor, scope))
      ).filter((c) => !exposure.some((text) => text.includes(normalizedPrompt(c.prompt))));
      const page = this.pages.page(rows, input.limit, scope);
      return {
        ...page,
        items: page.items.map((c) => reassessmentCandidate.strip().parse(c)),
      };
    });
  }
  release(actor: Actor, id: string, input: ReleaseReassessment, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /improvement-cycles/${id}/reassessments`,
      key,
      input,
      async (tx) => {
        const row = await this.authorize(tx, actor, id, true);
        this.assertOpen(row, input.version);
        await this.validBaseline(tx, row);
        const trained = await this.training(tx, row);
        if ((await this.repo.tasks(tx, [id])).some((t) => t.phase === 'reassessment'))
          throw new AppError(409, 'REASSESSMENT_ALREADY_RELEASED');
        this.deadline(input.due_at);
        const content = required(await this.path.content(tx, input.content_id));
        this.contentApplicable(content, row.competency_code, 'independent');
        if (!(await this.unseen(tx, row.student_id, content.prompt)))
          throw new AppError(409, 'REASSESSMENT_CONTENT_ALREADY_SEEN');
        await this.assign(
          tx,
          actor,
          row,
          content,
          'reassessment',
          input.due_at,
          trained.source_version,
        );
        await this.repo.advance(tx, id);
        await appendAudit(
          tx,
          actor,
          'learning_plan.reassessment_released',
          'learning_plan',
          row.plan_id,
          { cycle_id: id, version: row.version + 1 },
        );
        return { status: 201, body: await this.output(tx, id) };
      },
      async (tx) => {
        await this.authorize(tx, actor, id, true);
      },
    );
  }
  conclude(actor: Actor, id: string, input: ConcludeImprovement, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /improvement-cycles/${id}/conclusions`,
      key,
      input,
      async (tx) => {
        const row = await this.authorize(tx, actor, id, true);
        this.assertOpen(row, input.version);
        const before = await this.validBaseline(tx, row);
        await this.training(tx, row);
        const task = (await this.repo.tasks(tx, [id])).find((t) => t.phase === 'reassessment');
        if (!task?.reviewed) throw new AppError(409, 'REASSESSMENT_REVIEW_REQUIRED');
        const after = await this.observation(tx, input.after_observation_id, true);
        if (
          !after.valid ||
          after.criterion_id !== row.criterion_id ||
          after.source_kind !== 'submission' ||
          after.source_id !== task.submission_id ||
          after.source_version !== task.submission_version ||
          before.source_id === after.source_id
        )
          throw new AppError(409, 'INVALID_REASSESSMENT_EVIDENCE');
        if ((input.result === 'improved') !== hasImproved(before.outcome, after.outcome))
          throw new AppError(422, 'CONCLUSION_OUTCOME_MISMATCH');
        await this.repo.close(
          tx,
          id,
          after.id,
          input.result,
          input.reason,
          actor.id,
          this.clock.now(),
        );
        await appendAudit(
          tx,
          actor,
          'learning_plan.improvement_concluded',
          'learning_plan',
          row.plan_id,
          { cycle_id: id, reason: input.reason, version: row.version + 1 },
        );
        return { status: 201, body: await this.output(tx, id) };
      },
      async (tx) => {
        await this.authorize(tx, actor, id, true);
      },
    );
  }
  cancel(actor: Actor, id: string, input: CancelImprovement, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /improvement-cycles/${id}/cancellations`,
      key,
      input,
      async (tx) => {
        const row = await this.authorize(tx, actor, id, true);
        this.assertOpen(row, input.version, false);
        await this.repo.close(tx, id, null, 'cancelled', input.reason, actor.id, this.clock.now());
        await appendAudit(
          tx,
          actor,
          'learning_plan.improvement_cancelled',
          'learning_plan',
          row.plan_id,
          { cycle_id: id, reason: input.reason, version: row.version + 1 },
        );
        return { status: 201, body: await this.output(tx, id) };
      },
      async (tx) => {
        await this.authorize(tx, actor, id, true);
      },
    );
  }
}
