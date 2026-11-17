import { Inject, Injectable } from '@nestjs/common';
import { DatabaseError } from 'pg';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { enrollmentFor } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { PlansRepository } from '../infrastructure/plans.repository';
import { StageProgressRepository } from '../infrastructure/stage-progress.repository';
import { summarizeStages } from '../domain/stage-progress';
import { canReadLearningDrafts } from '../domain/learning-policy';
import type { StageProgressInput } from '../presentation/stage-progress.contract';
@Injectable()
export class StageProgressService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(PlansRepository) private readonly plans: PlansRepository,
    @Inject(StageProgressRepository) private readonly stages: StageProgressRepository,
  ) {}
  async get(actor: Actor, planId: string) {
    return this.db.transaction(async (tx) => {
      const plan = required(await this.plans.find(tx, planId));
      const enrollment = await enrollmentFor(tx, actor, plan.enrollment_id, 'read', true);
      const staff = canReadLearningDrafts(actor, enrollment.mentor_id);
      if (!staff && (plan.status === 'draft' || plan.published_at === null))
        throw new AppError(404, 'NOT_FOUND');
      return {
        plan_id: planId,
        ...summarizeStages(await this.stages.list(tx, planId), this.clock.now()),
      };
    });
  }
  async put(actor: Actor, planId: string, itemId: string, input: StageProgressInput) {
    return this.db.transaction(async (tx) => {
      const prior = required(await this.plans.find(tx, planId));
      await enrollmentFor(tx, actor, prior.enrollment_id, 'mentor', true);
      const plan = required(await this.plans.find(tx, planId, true));
      if (plan.status !== 'published') throw new AppError(409, 'PLAN_NOT_CURRENT');
      const row = required(
        (await this.stages.list(tx, planId)).find((item) => item.item_id === itemId),
      );
      checkVersion(row.version, input.version);
      let updatedRow;
      try {
        updatedRow = await this.stages.put(
          tx,
          itemId,
          input.status,
          input.reason,
          actor.id,
          this.clock.now(),
        );
      } catch (error) {
        if (
          error instanceof DatabaseError &&
          error.code === '23514' &&
          error.message.includes('Goal completion requires')
        ) {
          throw new AppError(409, 'GOAL_EVIDENCE_REQUIRED');
        }
        throw error;
      }
      const updated = required(updatedRow);
      await appendAudit(
        tx,
        actor,
        'learning_plan.stage_progress_updated',
        'learning_plan',
        planId,
        {
          item_id: itemId,
          previous_version: row.version,
          version: updated.version,
          previous_status: row.status,
          status: updated.status,
          reason: input.reason,
        },
      );
      return updated;
    });
  }
}
