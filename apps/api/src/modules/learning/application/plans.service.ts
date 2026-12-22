import { PlacementRecommendationService } from '../../first-conversation/placement-recommendation.service';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import type { SqlClient } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { enrollmentFor } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { deliverNotification } from '../../notifications/notifications.public';
import { PlansRepository } from '../infrastructure/plans.repository';
import {
  CURRENT_RUBRIC,
  canReadLearningDrafts,
  planStatusForStudent,
} from '../domain/learning-policy';
import { validateTargetScore } from '../domain/rubrics';
import type { PlanInput, PlanEdit } from '../presentation/learning-input';
import type { AdaptationInput } from '../presentation/stage-progress.contract';
import { AssessmentsRepository } from '../infrastructure/assessments.repository';
import { RubricsRepository } from '../infrastructure/rubrics.repository';
import { StageProgressRepository } from '../infrastructure/stage-progress.repository';
import { buildAdaptedItems } from '../domain/adaptive-plan-policy';
import type { TargetScoreScale } from '../domain/adaptive-plan-policy';
import { buildStarterPlanDraft } from '../domain/starter-plan-policy';
import { KanbanService } from './kanban.service';

@Injectable()
export class PlansService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(PlansRepository) private readonly repo: PlansRepository,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(StageProgressRepository) private readonly stages: StageProgressRepository,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(AssessmentsRepository)
    private readonly assessments: AssessmentsRepository = new AssessmentsRepository(),
    @Inject(RubricsRepository)
    private readonly rubrics: RubricsRepository = new RubricsRepository(),
    @Optional()
    @Inject(KanbanService)
    private readonly kanban?: KanbanService,
    @Optional()
    @Inject(PlacementRecommendationService)
    private readonly placement?: PlacementRecommendationService,
  ) {}
  private async activeScale(sql: SqlClient, enrollmentId: string): Promise<TargetScoreScale> {
    const version =
      (await this.assessments.latestActiveRubricVersion(sql, enrollmentId)) ?? CURRENT_RUBRIC;
    const rubric = await this.rubrics.find(sql, version);
    return rubric ?? { scale_min: 0, scale_max: 100, step: 0.01 };
  }
  private async projection(sql: SqlClient, id: string) {
    return { ...required(await this.repo.find(sql, id)), items: await this.repo.items(sql, id) };
  }
  async list(actor: Actor, enrollmentId: string, status?: string, limit = 20, cursor?: string) {
    const enrollment = await enrollmentFor(this.db, actor, enrollmentId);
    const publicOnly = !canReadLearningDrafts(actor, enrollment.mentor_id);
    const selected = publicOnly ? planStatusForStudent(status) : (status ?? null);
    if (selected !== null && !['draft', 'published', 'retired'].includes(selected))
      throw new AppError(422, 'INVALID_PLAN_STATUS_FILTER');
    const scope = `plans:${actor.id}:${enrollmentId}:${selected ?? ''}:${publicOnly}`;
    const after = this.pages.read(cursor, scope);
    const rows = await this.repo.list(
      this.db,
      enrollmentId,
      selected,
      publicOnly,
      limit + 1,
      after?.id,
    );
    const page = this.pages.page(rows, limit, scope);
    const items = await this.repo.itemsFor(
      this.db,
      page.items.map((row) => row.id),
    );
    return {
      ...page,
      items: page.items.map((row) => ({ ...row, items: items.get(row.id) ?? [] })),
    };
  }
  async create(actor: Actor, enrollmentId: string, input: PlanInput) {
    return this.db.transaction(async (tx) => {
      const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
      if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
      const scale = await this.activeScale(tx, enrollmentId);
      for (const item of input.items) validateTargetScore(item.target_score, scale);
      const current = await this.repo.latest(tx, enrollmentId);
      if ((current?.id ?? null) !== input.base_plan_id) throw new AppError(409, 'VERSION_CONFLICT');
      checkVersion(current?.version ?? 0, input.base_version);
      const id = await this.repo.create(
        tx,
        enrollmentId,
        actor.id,
        (current?.revision ?? 0) + 1,
        input.goal,
      );
      await this.repo.replaceItems(tx, id, input.items);
      await this.placement?.stampPlan(tx, enrollment.student_id, enrollmentId, id);
      await appendAudit(tx, actor, 'learning_plan.created', 'learning_plan', id, {
        version: 1,
        revision: (current?.revision ?? 0) + 1,
      });
      return this.projection(tx, id);
    });
  }
  async edit(actor: Actor, id: string, input: PlanEdit) {
    return this.db.transaction(async (tx) => {
      const prior = required(await this.repo.find(tx, id));
      const enrollment = await enrollmentFor(tx, actor, prior.enrollment_id, 'mentor', true);
      if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
      const scale = await this.activeScale(tx, prior.enrollment_id);
      for (const item of input.items) validateTargetScore(item.target_score, scale);
      const current = required(await this.repo.find(tx, id, true));
      checkVersion(current.version, input.version);
      if (current.status !== 'draft') throw new AppError(409, 'IMMUTABLE_PUBLISHED');
      await this.repo.replaceItems(tx, id, input.items);
      await this.repo.edit(tx, id, actor.id, input.goal);
      await this.placement?.stampPlan(tx, enrollment.student_id, prior.enrollment_id, id);
      await appendAudit(tx, actor, 'learning_plan.updated', 'learning_plan', id, {
        previous_version: current.version,
        version: current.version + 1,
        revision: current.revision,
      });
      return this.projection(tx, id);
    });
  }
  async adapt(actor: Actor, id: string, input: AdaptationInput, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /learning-plans/${id}/adaptations`,
      key,
      input,
      async (tx) => {
        const prior = required(await this.repo.find(tx, id));
        const enrollment = await enrollmentFor(tx, actor, prior.enrollment_id, 'mentor', true);
        if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
        const current = required(await this.repo.find(tx, id, true));
        const latest = required(await this.repo.latest(tx, current.enrollment_id));
        if (input.base_plan_id !== id || latest.id !== id)
          throw new AppError(409, 'VERSION_CONFLICT');
        checkVersion(current.version, input.base_version);
        if (current.status !== 'published') throw new AppError(409, 'PLAN_NOT_CURRENT');
        const completed = new Set(
          (await this.stages.list(tx, id))
            .filter((row) => row.status === 'completed')
            .map((row) => row.item_id),
        );
        const now = this.clock.now();
        const scale = await this.activeScale(tx, current.enrollment_id);
        const adapted = buildAdaptedItems(
          await this.repo.items(tx, id),
          completed,
          input,
          now,
          scale,
        );
        const draftId = await this.repo.create(
          tx,
          current.enrollment_id,
          actor.id,
          current.revision + 1,
          current.goal,
        );
        await this.repo.replaceItems(tx, draftId, adapted.items);
        await this.placement?.stampPlan(tx, enrollment.student_id, current.enrollment_id, draftId);
        await this.repo.recordAdaptation(tx, {
          planId: draftId,
          sourcePlanId: id,
          mode: input.mode,
          shiftDays: adapted.shiftDays,
          focusSkill: adapted.focusSkill,
          reason: input.reason,
          createdBy: actor.id,
          createdAt: now,
        });
        await appendAudit(tx, actor, 'learning_plan.adapted', 'learning_plan', draftId, {
          source_plan_id: id,
          mode: input.mode,
          shift_days: adapted.shiftDays,
          ...(adapted.focusSkill ? { focus_skill: adapted.focusSkill } : {}),
          reason: input.reason,
          version: 1,
          revision: current.revision + 1,
        });
        return { status: 201, body: await this.projection(tx, draftId) };
      },
      async (tx) => {
        const prior = required(await this.repo.find(tx, id));
        await enrollmentFor(tx, actor, prior.enrollment_id, 'mentor', true);
      },
    );
  }
  async publish(actor: Actor, id: string, input: { version: number }, key: unknown) {
    return this.idem.execute(
      actor,
      `POST /learning-plans/${id}/publications`,
      key,
      input,
      async (tx) => {
        const prior = required(await this.repo.find(tx, id));
        const enrollment = await enrollmentFor(tx, actor, prior.enrollment_id, 'mentor', true);
        if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
        const current = required(await this.repo.find(tx, id, true));
        checkVersion(current.version, input.version);
        if (current.status !== 'draft') throw new AppError(409, 'INVALID_STATE');
        await this.placement?.authorizePublication(
          tx,
          enrollment.student_id,
          current.enrollment_id,
          'learning_plans',
          id,
        );
        const [published] = await this.repo.list(tx, current.enrollment_id, 'published', false, 1);
        if (published && published.revision > current.revision)
          throw new AppError(409, 'VERSION_CONFLICT');
        const retired = await this.repo.publish(
          tx,
          id,
          current.enrollment_id,
          actor.id,
          this.clock.now(),
        );
        for (const previous of retired)
          await appendAudit(tx, actor, 'learning_plan.retired', 'learning_plan', previous.id, {
            previous_version: previous.version - 1,
            version: previous.version,
            revision: previous.revision,
          });
        await appendAudit(tx, actor, 'learning_plan.published', 'learning_plan', id, {
          previous_version: current.version,
          version: current.version + 1,
          revision: current.revision,
        });
        await deliverNotification(tx, {
          userId: enrollment.student_id,
          dedupeKey: `plan:${id}:published:${enrollment.student_id}`,
          title: 'Lộ trình học mới đã được công bố',
          body: 'Giáo viên vừa công bố lộ trình học tập mới cho bạn.',
          actionUrl: `/student/lo-trinh?ho-so=${current.enrollment_id}`,
          entityType: 'enrollment',
          entityId: current.enrollment_id,
          now: this.clock.now(),
        });
        await this.kanban?.syncEnrollmentRoadmap(tx, current.enrollment_id);
        return { status: 200, body: await this.projection(tx, id) };
      },
      async (tx) => {
        const prior = required(await this.repo.find(tx, id));
        await enrollmentFor(tx, actor, prior.enrollment_id, 'mentor', true);
      },
    );
  }
  async createStarterDraft(actor: Actor, enrollmentId: string) {
    return this.db.transaction(async (tx) => {
      const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'mentor', true);
      if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
      const baseline = (
        await tx.query<{ id: string; rubric_version: string; comment: string }>(
          `SELECT a.id, a.rubric_version, a.comment
           FROM assessment_details a
           WHERE a.enrollment_id = $1
             AND a.status = 'published'
             AND NOT EXISTS (
               SELECT 1 FROM assessment_details r WHERE r.supersedes_id = a.id AND r.status = 'published'
             )
           ORDER BY a.assessed_at DESC, a.id DESC
           LIMIT 1`,
          [enrollmentId],
        )
      ).rows[0];
      if (!baseline) throw new AppError(409, 'ASSESSMENT_REQUIRED');
      const rubric = (await this.rubrics.find(tx, baseline.rubric_version)) ?? {
        scale_min: 0,
        scale_max: 100,
        step: 1,
      };
      const scores = await this.assessments.scores(tx, baseline.id);
      const draft = buildStarterPlanDraft({
        rubricVersion: baseline.rubric_version,
        scaleMin: rubric.scale_min,
        scaleMax: rubric.scale_max,
        step: rubric.step,
        scores,
        comment: baseline.comment,
        now: this.clock.now(),
      });
      const current = await this.repo.latest(tx, enrollmentId);
      const revision = (current?.revision ?? 0) + 1;
      const planId = await this.repo.create(tx, enrollmentId, actor.id, revision, draft.goal);
      await this.repo.replaceItems(tx, planId, draft.items);
      await this.placement?.stampPlan(tx, enrollment.student_id, enrollmentId, planId);
      await appendAudit(tx, actor, 'learning_plan.starter_draft_created', 'learning_plan', planId, {
        assessment_id: baseline.id,
        revision,
      });
      return this.projection(tx, planId);
    });
  }
}
