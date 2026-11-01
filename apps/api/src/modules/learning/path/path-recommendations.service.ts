import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { Actor } from '../../../shared/authorization/actor';
import type { Transaction } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { enrollmentFor } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { PlansRepository } from '../infrastructure/plans.repository';
import { AssignmentsRepository } from '../infrastructure/assignments.repository';
import { planItem } from '../presentation/learning-input';
import { PathRepository } from './path.repository';
import { LearningPathService } from './path.service';
import { fingerprint, LEARNING_POLICY } from './path-policy';
import { LEARNING_ERROR_SOURCE_VALID_SQL } from './path-access';
import { publicRecommendation } from './path-presenter';
import { evidenceReference } from './path.contract';
import type { DecisionInput } from './path.contract';
import { lockContentExposure } from '../improvement/content-exposure';

@Injectable()
export class PathRecommendationsService {
  constructor(
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(PlansRepository) private readonly plans: PlansRepository,
    @Inject(PathRepository) private readonly repo: PathRepository,
    @Inject(AssignmentsRepository) private readonly assignments: AssignmentsRepository,
    @Inject(LearningPathService) private readonly path: LearningPathService,
  ) {}
  private async context(tx: Transaction, planId: string) {
    const plan = required(await this.plans.find(tx, planId));
    const definitions = await this.repo.criteria(tx, planId);
    const codes = definitions.map((c) => c.competency_code);
    const practiceSources = (
      await tx.query<{
        submission_id: string | null;
        lesson_id: string | null;
        content_id: string;
      }>(
        `SELECT DISTINCT e.submission_id,e.lesson_id,c.id AS content_id FROM learning_error_details e
       JOIN practice_items i ON i.error_id=e.id JOIN learning_content c ON c.id=i.content_id
       WHERE e.enrollment_id=$1 AND e.status='active' AND c.status='published' AND e.competency_code=ANY($2::text[])`,
        [plan.enrollment_id, codes],
      )
    ).rows;
    await this.path.lockSources(tx, planId, practiceSources);
    await tx.query(
      'SELECT id FROM learning_content WHERE id=ANY($1::uuid[]) ORDER BY id FOR SHARE',
      [[...new Set(practiceSources.map((source) => source.content_id))]],
    );
    const profile = await this.path.profileSnapshot(tx, planId);
    const attempts = (
      await tx.query<{ id: string; correct: boolean; competency_code: string }>(
        `SELECT DISTINCT ON(e.competency_code) a.id,a.correct,e.competency_code FROM practice_reviews r JOIN practice_attempts a ON a.id=r.last_attempt_id JOIN practice_items i ON i.id=r.item_id JOIN learning_error_details e ON e.id=i.error_id JOIN learning_content c ON c.id=i.content_id WHERE e.enrollment_id=$1 AND e.status='active' AND c.status='published' AND ${LEARNING_ERROR_SOURCE_VALID_SQL} AND e.competency_code=ANY($2::text[]) ORDER BY e.competency_code,a.created_at DESC,a.id DESC`,
        [plan.enrollment_id, codes],
      )
    ).rows;
    const contents = await this.repo.contents(tx, codes);
    const snapshot = z.array(evidenceReference).parse([
      { kind: 'plan', id: plan.id, source_version: plan.version },
      ...profile.flatMap((c) =>
        c.observations
          .filter((o) => o.valid)
          .slice(0, 2)
          .map((o) => ({
            kind: 'observation',
            id: o.id,
            source_id: o.source_id,
            source_version: o.source_version,
            outcome: o.outcome,
          })),
      ),
      ...attempts.map((a) => ({
        kind: 'practice_attempt',
        id: a.id,
        outcome: a.correct ? 'correct' : 'incorrect',
      })),
    ]);
    return {
      plan,
      profile,
      contents,
      attempts,
      snapshot,
      hash: fingerprint({
        plan: { id: plan.id, version: plan.version, status: plan.status },
        profile,
        attempts,
        policy: LEARNING_POLICY,
      }),
    };
  }
  private async authorize(tx: Transaction, actor: Actor, planId: string) {
    const p = required(await this.plans.find(tx, planId));
    await enrollmentFor(tx, actor, p.enrollment_id, 'mentor', true);
    return p;
  }
  async recommend(actor: Actor, enrollmentId: string, kind: 'task' | 'plan', key: unknown) {
    return this.idem.execute(
      actor,
      `POST /enrollments/${enrollmentId}/${kind}-recommendations`,
      key,
      {},
      async (tx) => {
        await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
        const plan = (await this.plans.list(tx, enrollmentId, 'published', false))[0];
        if (!plan) throw new AppError(409, 'NO_PUBLISHED_PLAN');
        const latest = required(await this.plans.latest(tx, enrollmentId));
        if (latest.id !== plan.id) throw new AppError(409, 'NEWER_DRAFT_EXISTS');
        const ctx = await this.context(tx, plan.id);
        if (!ctx.profile.length) {
          if (kind === 'plan') throw new AppError(409, 'CRITERIA_NOT_CONFIGURED');
          return { status: 200, body: { items: [], reason_code: 'not_configured' } };
        }
        if (kind === 'plan') {
          if (!ctx.profile.some((c) => c.state !== 'not_observed'))
            throw new AppError(409, 'INSUFFICIENT_EVIDENCE');
          const definitions = await this.repo.criteria(tx, plan.id),
            original = await this.plans.items(tx, plan.id);
          const proposed = ctx.profile
            .filter((c) => !c.achieved)
            .map((c) => {
              const definition = required(definitions.find((d) => d.id === c.id));
              const attempt = ctx.attempts.find((a) => a.competency_code === c.competency_code);
              const source = original.find((i) => i.skill === definition.skill);
              const mode =
                c.state === 'not_observed'
                  ? 'Chẩn đoán'
                  : c.state === 'independent' || attempt?.correct
                    ? 'Kiểm tra độc lập'
                    : 'Luyện có hướng dẫn';
              return planItem.parse({
                skill: definition.skill,
                objective: `${mode}: ${c.label}`,
                target_score: source?.target_score ?? null,
                target_date: source?.target_date ?? null,
              });
            });
          if (!proposed.length) throw new AppError(409, 'ALL_CRITERIA_ACHIEVED');
          const id = randomUUID();
          await this.insertCandidate(
            tx,
            id,
            plan.id,
            kind,
            null,
            null,
            ctx.hash,
            'evidence_based_plan',
            ctx.snapshot,
            proposed,
          );
          return {
            status: 201,
            body: publicRecommendation(required(await this.repo.recommendation(tx, id))),
          };
        }
        const items = [];
        for (const criterion of ctx.profile) {
          if (criterion.achieved) continue;
          const attempt = ctx.attempts.find((a) => a.competency_code === criterion.competency_code);
          const support =
            criterion.state === 'not_observed'
              ? 'diagnostic'
              : criterion.state === 'independent' || attempt?.correct
                ? 'independent'
                : 'guided';
          const content = ctx.contents.find(
            (c) => c.competency_code === criterion.competency_code && c.support_level === support,
          );
          if (!content) continue;
          const hash = fingerprint({
            plan: { id: plan.id, version: plan.version, status: plan.status },
            criterion,
            attempt: attempt ?? null,
            content,
            policy: LEARNING_POLICY,
          });
          const id = randomUUID();
          await this.insertCandidate(
            tx,
            id,
            plan.id,
            'task',
            criterion.id,
            content.id,
            hash,
            criterion.state === 'not_observed'
              ? 'needs_diagnosis'
              : attempt?.correct
                ? 'practice_ready_for_reassessment'
                : criterion.state === 'independent'
                  ? 'verify_independently'
                  : 'competency_gap',
            ctx.snapshot,
            [],
          );
          items.push(publicRecommendation(required(await this.repo.recommendation(tx, id))));
        }
        return {
          status: 200,
          body: { items, reason_code: items.length ? null : 'no_matching_content' },
        };
      },
      async (tx) => {
        await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
      },
    );
  }
  private async insertCandidate(
    tx: Transaction,
    id: string,
    planId: string,
    kind: string,
    criterion: string | null,
    content: string | null,
    hash: string,
    reason: string,
    snapshot: unknown,
    proposed: unknown,
  ) {
    await tx.query(
      `INSERT INTO learning_recommendations(id,base_plan_id,kind,criterion_id,content_id,fingerprint,reason_code,policy_version,created_at,evidence_snapshot,proposed_items) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        id,
        planId,
        kind,
        criterion,
        content,
        hash,
        reason,
        LEARNING_POLICY,
        this.clock.now(),
        JSON.stringify(snapshot),
        JSON.stringify(proposed),
      ],
    );
  }
  async decide(actor: Actor, id: string, input: DecisionInput, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /learning-recommendations/${id}/decisions`,
      key,
      input,
      async (tx) => {
        const ref = required(await this.repo.recommendation(tx, id));
        const plan = await this.authorize(tx, actor, ref.base_plan_id);
        const enrollment = await enrollmentFor(tx, actor, plan.enrollment_id, 'mentor', true);
        await lockContentExposure(tx, enrollment.student_id);
        const row = required(await this.repo.recommendation(tx, id, true));
        checkVersion(row.version, input.version);
        if (row.status !== 'pending') throw new AppError(409, 'RECOMMENDATION_ALREADY_DECIDED');
        let assignmentId: string | null = null,
          draftId: string | null = null;
        if (input.decision === 'approve') {
          const latest = required(await this.plans.latest(tx, plan.enrollment_id));
          const ctx = await this.context(tx, plan.id);
          const selectedContent =
            row.kind === 'task'
              ? required(await this.repo.content(tx, required(row.content_id)))
              : null;
          const criterion = ctx.profile.find((c) => c.id === row.criterion_id);
          const attempt = ctx.attempts.find(
            (a) => a.competency_code === criterion?.competency_code,
          );
          const currentHash =
            row.kind === 'plan'
              ? ctx.hash
              : fingerprint({
                  plan: { id: plan.id, version: plan.version, status: plan.status },
                  criterion,
                  attempt: attempt ?? null,
                  content: selectedContent,
                  policy: LEARNING_POLICY,
                });
          if (
            plan.status !== 'published' ||
            latest.id !== plan.id ||
            row.fingerprint !== currentHash
          )
            throw new AppError(409, 'STALE_RECOMMENDATION');
          if (row.kind === 'task') {
            if (!input.due_at || new Date(input.due_at) <= this.clock.now())
              throw new AppError(422, 'FUTURE_DEADLINE_REQUIRED');
            const content = required(await this.repo.content(tx, required(row.content_id)));
            if (content.status !== 'published') throw new AppError(409, 'CONTENT_NOT_AVAILABLE');
            const options = z.array(z.string()).min(2).max(6).parse(content.options);
            assignmentId = await this.assignments.create(
              tx,
              {
                enrollment_id: plan.enrollment_id,
                title: content.title,
                instructions: `${content.prompt}\n${options.map((option, index) => `${index + 1}. ${option}`).join('\n')}`,
                due_at: input.due_at,
              },
              actor.id,
              this.clock.now(),
            );
            await tx.query(
              'INSERT INTO assignment_criteria(assignment_id,criterion_id) VALUES($1,$2)',
              [assignmentId, row.criterion_id],
            );
          } else {
            const pending = ctx.profile.filter((c) => !c.achieved);
            if (!pending.length) throw new AppError(409, 'ALL_CRITERIA_ACHIEVED');
            draftId = await this.plans.create(
              tx,
              plan.enrollment_id,
              actor.id,
              plan.revision + 1,
              plan.goal,
            );
            const proposed = z.array(planItem).min(1).max(20).parse(row.proposed_items);
            await this.plans.replaceItems(tx, draftId, proposed);
            for (const c of pending)
              await tx.query(
                'INSERT INTO learning_criteria(id,plan_id,competency_code,label) VALUES($1,$2,$3,$4)',
                [randomUUID(), draftId, c.competency_code, c.label],
              );
          }
        }
        const status = input.decision === 'approve' ? 'approved' : 'rejected';
        await tx.query(
          `UPDATE learning_recommendations SET status=$2,decision_reason=$3,decided_by=$4,decided_at=$5,assignment_id=$6,draft_plan_id=$7,version=version+1 WHERE id=$1`,
          [id, status, input.reason, actor.id, this.clock.now(), assignmentId, draftId],
        );
        await appendAudit(
          tx,
          actor,
          'learning_plan.recommendation_decided',
          'learning_plan',
          plan.id,
          { reason: input.reason },
        );
        return {
          status: 200,
          body: {
            id,
            status,
            assignment_id: assignmentId,
            draft_plan_id: draftId,
            version: row.version + 1,
          },
        };
      },
      async (tx) => {
        const row = required(await this.repo.recommendation(tx, id));
        await this.authorize(tx, actor, row.base_plan_id);
      },
    );
  }
}
