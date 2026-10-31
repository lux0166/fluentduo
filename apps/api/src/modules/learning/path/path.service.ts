import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { SqlClient, Transaction } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { enrollmentFor } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { PlansRepository } from '../infrastructure/plans.repository';
import { PathRepository } from './path.repository';
import { fingerprint, LEARNING_POLICY, readyObservations } from './path-policy';
import { sourceCheck, lockEvidence } from './path-access';
import { publicRecommendation } from './path-presenter';
import type { CriterionInput, ObservationInput, ConfirmationInput } from './path.contract';

@Injectable()
export class LearningPathService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(PlansRepository) private readonly plans: PlansRepository,
    @Inject(PathRepository) private readonly repo: PathRepository,
  ) {}
  async profileSnapshot(sql: SqlClient, planId: string) {
    const criteria = await this.repo.criteria(sql, planId),
      observations = await this.repo.observations(sql, planId),
      decisions = await this.repo.decisions(sql, planId);
    return criteria.map((c) => {
      const rows = observations.filter((o) => o.criterion_id === c.id),
        valid = rows.filter((o) => o.valid);
      const decision = decisions.find((d) => d.criterion_id === c.id);
      const confirmed = decision?.fingerprint === fingerprint({ criterion: c, observations: rows });
      return {
        id: c.id,
        competency_code: c.competency_code,
        skill: c.skill,
        label: c.label,
        state: valid[0]?.outcome ?? ('not_observed' as const),
        observations: rows.map((o) => ({
          id: o.id,
          outcome: o.outcome,
          reason: o.reason,
          source_kind: o.source_kind,
          source_id: o.source_id,
          source_version: o.source_version,
          valid: o.valid,
          created_at: o.created_at,
        })),
        achieved: confirmed,
        ready_for_review: !confirmed && readyObservations(rows),
        decision_state: !decision
          ? ('none' as const)
          : confirmed
            ? ('confirmed' as const)
            : ('stale' as const),
      };
    });
  }
  async workspace(actor: Actor, enrollmentId: string, selected?: string) {
    return this.db.transaction(async (tx) => {
      const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'read', true);
      const staff =
        actor.roles.includes('admin') ||
        (actor.roles.includes('teacher') && enrollment.mentor_id === actor.id);
      const plan = selected
        ? required(await this.plans.find(tx, selected))
        : staff
          ? await this.plans.latest(tx, enrollmentId)
          : (await this.plans.list(tx, enrollmentId, 'published', true))[0];
      if (
        plan &&
        (plan.enrollment_id !== enrollmentId ||
          (!staff && (plan.status === 'draft' || !plan.published_at)))
      )
        throw new AppError(404, 'NOT_FOUND');
      const recs = plan ? await this.repo.recommendations(tx, plan.id, staff) : [];
      return {
        enrollment_id: enrollmentId,
        plan: plan
          ? { id: plan.id, version: plan.version, goal: plan.goal, status: plan.status }
          : null,
        criteria: plan ? await this.profileSnapshot(tx, plan.id) : [],
        recommendations: recs.map(publicRecommendation),
        policy_version: LEARNING_POLICY,
        observation_history_limit: 20 as const,
      };
    });
  }
  async getCriteria(actor: Actor, planId: string) {
    return this.db.transaction(async (tx) => {
      const ref = required(await this.plans.find(tx, planId));
      const enrollment = await enrollmentFor(tx, actor, ref.enrollment_id, 'read', true);
      const p = required(await this.plans.find(tx, planId));
      const staff =
        actor.roles.includes('admin') ||
        (actor.roles.includes('teacher') && enrollment.mentor_id === actor.id);
      if (!staff && (p.status === 'draft' || !p.published_at)) throw new AppError(404, 'NOT_FOUND');
      return {
        version: p.version,
        criteria: (await this.repo.criteria(tx, planId)).map(
          ({ id, competency_code, skill, label }) => ({
            id,
            competency_code,
            skill,
            label,
          }),
        ),
      };
    });
  }
  async setCriteria(actor: Actor, planId: string, input: CriterionInput) {
    return this.db.transaction(async (tx) => {
      const ref = required(await this.plans.find(tx, planId));
      await enrollmentFor(tx, actor, ref.enrollment_id, 'mentor', true);
      const p = required(await this.plans.find(tx, planId, true));
      checkVersion(p.version, input.version);
      if (p.status !== 'draft') throw new AppError(409, 'IMMUTABLE_PUBLISHED');
      await tx.query('DELETE FROM learning_criteria WHERE plan_id=$1', [planId]);
      for (const c of input.criteria) {
        await tx.query(
          'INSERT INTO learning_competencies(code,skill,label) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
          [c.competency_code, c.skill, c.label.slice(0, 250)],
        );
        const existing = required(
          (
            await tx.query<{ skill: string }>(
              'SELECT skill FROM learning_competencies WHERE code=$1',
              [c.competency_code],
            )
          ).rows[0],
        );
        if (existing.skill !== c.skill) throw new AppError(409, 'COMPETENCY_DEFINITION_CONFLICT');
        await tx.query(
          'INSERT INTO learning_criteria(id,plan_id,competency_code,label) VALUES($1,$2,$3,$4)',
          [randomUUID(), planId, c.competency_code, c.label],
        );
      }
      await tx.query('UPDATE learning_plans SET version=version+1 WHERE id=$1', [planId]);
      await appendAudit(tx, actor, 'learning_plan.criteria_updated', 'learning_plan', planId, {
        version: p.version + 1,
      });
      return {
        version: p.version + 1,
        criteria: (await this.repo.criteria(tx, planId)).map(
          ({ id, competency_code, skill, label }) => ({
            id,
            competency_code,
            skill,
            label,
          }),
        ),
      };
    });
  }
  async observe(actor: Actor, enrollmentId: string, input: ObservationInput) {
    return this.db.transaction(async (tx) => {
      await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
      const c = required(await this.repo.criterion(tx, input.criterion_id));
      const p = required(await this.plans.find(tx, c.plan_id));
      if (p.enrollment_id !== enrollmentId) throw new AppError(404, 'NOT_FOUND');
      if (p.status !== 'published') throw new AppError(409, 'PLAN_NOT_CURRENT');
      // Lock source base row before checking its version; assignment/review cannot race an observation.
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
        throw new AppError(409, 'INVALID_EVIDENCE_SOURCE');
      if (input.supersedes_id) {
        const previous = required(
          (
            await tx.query<{ criterion_id: string }>(
              'SELECT criterion_id FROM criterion_observations WHERE id=$1',
              [input.supersedes_id],
            )
          ).rows[0],
        );
        if (previous.criterion_id !== c.id) throw new AppError(404, 'NOT_FOUND');
        if (
          (
            await tx.query('SELECT id FROM criterion_observations WHERE supersedes_id=$1', [
              input.supersedes_id,
            ])
          ).rowCount
        )
          throw new AppError(409, 'OBSERVATION_ALREADY_CORRECTED');
      }
      if (input.source_kind === 'submission')
        await tx.query(
          `INSERT INTO assignment_criteria(assignment_id,criterion_id) SELECT assignment_id,$2 FROM submissions WHERE id=$1 ON CONFLICT DO NOTHING`,
          [input.source_id, c.id],
        );
      const id = randomUUID();
      await tx.query(
        `INSERT INTO criterion_observations(id,criterion_id,submission_id,assessment_id,source_version,outcome,reason,assessor_id,created_at,supersedes_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          id,
          c.id,
          input.source_kind === 'submission' ? input.source_id : null,
          input.source_kind === 'assessment' ? input.source_id : null,
          input.source_version,
          input.outcome,
          input.reason,
          actor.id,
          this.clock.now(),
          input.supersedes_id ?? null,
        ],
      );
      await appendAudit(tx, actor, 'learning_plan.observed', 'learning_plan', p.id, {
        reason: input.reason,
      });
      return { id };
    });
  }
  async lockSources(
    tx: Transaction,
    planId: string,
    practiceSources: readonly { submission_id: string | null; lesson_id: string | null }[] = [],
  ) {
    const sources = await this.repo.observations(tx, planId);
    // Lock all assignment parents first, then submission rows in stable order.
    const subs = [
      ...new Set([
        ...sources.filter((o) => o.source_kind === 'submission').map((o) => o.source_id),
        ...practiceSources.flatMap((s) => (s.submission_id ? [s.submission_id] : [])),
      ]),
    ].sort();
    if (subs.length) {
      const parents = (
        await tx.query<{ assignment_id: string }>(
          'SELECT DISTINCT assignment_id FROM submissions WHERE id=ANY($1::uuid[]) ORDER BY assignment_id',
          [subs],
        )
      ).rows;
      for (const parent of parents)
        await tx.query('SELECT id FROM assignments WHERE id=$1 FOR SHARE', [parent.assignment_id]);
      for (const sourceId of subs)
        await tx.query('SELECT id FROM submissions WHERE id=$1 FOR SHARE', [sourceId]);
    }
    for (const lessonId of [
      ...new Set(practiceSources.flatMap((s) => (s.lesson_id ? [s.lesson_id] : []))),
    ].sort())
      await lockEvidence(tx, 'lesson', lessonId);
    for (const sourceId of [
      ...new Set(sources.filter((o) => o.source_kind === 'assessment').map((o) => o.source_id)),
    ].sort())
      await lockEvidence(tx, 'assessment', sourceId);
  }
  private async authorize(tx: Transaction, actor: Actor, planId: string) {
    const plan = required(await this.plans.find(tx, planId));
    await enrollmentFor(tx, actor, plan.enrollment_id, 'mentor', true);
    return plan;
  }
  async confirm(actor: Actor, id: string, input: ConfirmationInput, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /learning-criteria/${id}/confirmations`,
      key,
      input,
      async (tx) => {
        const criterion = required(await this.repo.criterion(tx, id));
        const plan = await this.authorize(tx, actor, criterion.plan_id);
        if (plan.status !== 'published') throw new AppError(409, 'PLAN_NOT_CURRENT');
        await this.lockSources(tx, plan.id);
        const observations = (await this.repo.observations(tx, plan.id)).filter(
          (o) => o.criterion_id === id,
        );
        const latest = observations.filter((o) => o.valid).slice(0, 2);
        if (
          !readyObservations(observations) ||
          !latest.every((o) => input.observation_ids.includes(o.id))
        )
          throw new AppError(409, 'INSUFFICIENT_INDEPENDENT_EVIDENCE');
        const decisionId = randomUUID();
        await tx.query(
          'INSERT INTO criterion_decisions(id,criterion_id,fingerprint,reason,mentor_id,created_at) VALUES($1,$2,$3,$4,$5,$6)',
          [
            decisionId,
            id,
            fingerprint({ criterion, observations }),
            input.reason,
            actor.id,
            this.clock.now(),
          ],
        );
        for (const observationId of input.observation_ids)
          await tx.query(
            'INSERT INTO criterion_decision_evidence(decision_id,observation_id) VALUES($1,$2)',
            [decisionId, observationId],
          );
        await appendAudit(
          tx,
          actor,
          'learning_plan.criterion_confirmed',
          'learning_plan',
          plan.id,
          { reason: input.reason },
        );
        return { status: 201, body: { id: decisionId } };
      },
      async (tx) => {
        const c = required(await this.repo.criterion(tx, id));
        await this.authorize(tx, actor, c.plan_id);
      },
    );
  }
}
