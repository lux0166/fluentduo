import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import { Clock } from '../../../shared/clock/clock';
import { enrollmentFor } from '../../academics/academics.public';
import { ProgressService } from './progress.service';
import { CURRENT_RUBRIC } from '../domain/learning-policy';
import {
  learningAttention,
  summarizeCriteria,
  LEARNING_REVIEW_POLICY,
} from '../domain/learning-review';
import { summarizeStages } from '../domain/stage-progress';
import { PlansRepository } from '../infrastructure/plans.repository';
import { StageProgressRepository } from '../infrastructure/stage-progress.repository';
import { LearningReviewRepository } from '../infrastructure/learning-review.repository';
import { LearningPathService } from '../path/path.service';
import { PracticeRepository } from '../path/practice.repository';

@Injectable()
export class LearningReviewService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(ProgressService) private readonly progress: ProgressService,
    @Inject(PlansRepository) private readonly plans: PlansRepository,
    @Inject(StageProgressRepository) private readonly stages: StageProgressRepository,
    @Inject(LearningPathService) private readonly path: LearningPathService,
    @Inject(PracticeRepository) private readonly practice: PracticeRepository,
    @Inject(LearningReviewRepository) private readonly repo: LearningReviewRepository,
  ) {}
  async get(actor: Actor, enrollmentId: string) {
    return this.db.transaction(async (tx) => {
      await enrollmentFor(tx, actor, enrollmentId, 'read', true);
      const now = this.clock.now();
      const plan = (await this.plans.list(tx, enrollmentId, 'published', true))[0] ?? null;
      const progress = await this.progress.snapshot(tx, enrollmentId, CURRENT_RUBRIC);
      const stages = plan
        ? { plan_id: plan.id, ...summarizeStages(await this.stages.list(tx, plan.id), now) }
        : null;
      const criteria = plan ? await this.path.profileSnapshot(tx, plan.id) : [];
      const due = await this.practice.due(tx, enrollmentId, now);
      const workload = await this.repo.workload(tx, enrollmentId, now);
      return {
        enrollment_id: enrollmentId,
        as_of: now,
        policy_version: LEARNING_REVIEW_POLICY,
        plan: plan
          ? { id: plan.id, goal: plan.goal, revision: plan.revision, version: plan.version }
          : null,
        progress,
        stages,
        criteria_summary: summarizeCriteria(criteria),
        workload: {
          overdue_assignments: workload.overdue_assignments.count,
          awaiting_review: workload.awaiting_review.count,
          due_reviews: due.length,
        },
        attention: learningAttention({
          planPublished: plan !== null,
          baselineAvailable: progress.baseline !== null,
          comparisonAvailable: progress.comparison_available,
          criteria,
          stages: stages?.items ?? [],
          overdueAssignments: workload.overdue_assignments,
          dueReviews: { count: due.length, resource_ids: due.map((item) => item.item_id) },
          awaitingReview: workload.awaiting_review,
          skills: progress.skills,
        }),
      };
    });
  }
}
