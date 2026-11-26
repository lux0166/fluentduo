import { Inject, Injectable } from '@nestjs/common';
import { isAdminWithAnyPermission } from '../../../shared/authorization/actor';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { AppError, required } from '../../../shared/errors/app-error';
import { TeachingContextRepository } from '../infrastructure/teaching-context.repository';
import { PlansRepository } from '../infrastructure/plans.repository';
import { AssessmentsRepository } from '../infrastructure/assessments.repository';
import { StageProgressRepository } from '../infrastructure/stage-progress.repository';
import { summarizeStages } from '../domain/stage-progress';

@Injectable()
export class TeachingContextService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(TeachingContextRepository) private readonly context: TeachingContextRepository,
    @Inject(PlansRepository) private readonly plans: PlansRepository,
    @Inject(AssessmentsRepository) private readonly assessments: AssessmentsRepository,
    @Inject(StageProgressRepository) private readonly stages: StageProgressRepository,
  ) {}
  async get(actor: Actor, enrollmentId: string) {
    const canAdminRead = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    if (!canAdminRead && !actor.roles.includes('teacher')) throw new AppError(403, 'FORBIDDEN');
    return this.db.transaction(async (tx) => {
      // Authorize and project from one snapshot, including concurrent handovers,
      // cancellations and grading. No educational write is performed here.
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const profile = required(
        await this.context.authorizedProfile(tx, enrollmentId, actor.id, canAdminRead),
      );
      const [plan] = await this.plans.list(tx, enrollmentId, 'published', true, 1);
      const assessmentId = await this.context.latestAssessmentId(tx, enrollmentId);
      const assessment = assessmentId
        ? required(await this.assessments.find(tx, assessmentId))
        : null;
      const now = this.clock.now();
      return {
        ...profile,
        current_plan: plan
          ? {
              plan: { ...plan, items: await this.plans.items(tx, plan.id) },
              progress: {
                plan_id: plan.id,
                ...summarizeStages(
                  await this.stages.list(tx, plan.id),
                  now,
                  await this.stages.summaryContext(tx, enrollmentId, plan.id, plan.revision),
                ),
              },
            }
          : null,
        latest_assessment: assessment
          ? { ...assessment, scores: await this.assessments.scores(tx, assessment.id) }
          : null,
        recent_lessons: await this.context.recentLessons(tx, enrollmentId),
        recent_practice_summary: await this.context.recentPracticeSummary(
          tx,
          enrollmentId,
          now.toISOString(),
        ),
      };
    });
  }
}
