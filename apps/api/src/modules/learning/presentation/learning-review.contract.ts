import { z } from 'zod';
import { id, instant, version } from '../../../bootstrap/input';
import { progressOutput } from '../../../bootstrap/output-schemas';
import { stageSummaryOutput } from './stage-progress.contract';
import {
  ATTENTION_RESOURCE_LIMIT,
  LEARNING_ATTENTION_CODES,
  LEARNING_REVIEW_POLICY,
} from '../domain/learning-review';

const count = z.number().int().nonnegative();
export const learningReviewOutput = z
  .object({
    enrollment_id: id,
    as_of: instant,
    policy_version: z.literal(LEARNING_REVIEW_POLICY),
    plan: z.object({ id, goal: z.string(), revision: version, version }).strict().nullable(),
    progress: progressOutput,
    stages: stageSummaryOutput.nullable(),
    criteria_summary: z
      .object({
        total: count,
        not_observed: count,
        needs_practice: count,
        with_support: count,
        independent: count,
        confirmed: count,
        ready_for_review: count,
        stale: count,
      })
      .strict(),
    workload: z
      .object({ overdue_assignments: count, awaiting_review: count, due_reviews: count })
      .strict(),
    attention: z.array(
      z
        .object({
          code: z.enum(LEARNING_ATTENTION_CODES),
          count: z.number().int().positive(),
          resource_ids: z.array(id).max(ATTENTION_RESOURCE_LIMIT),
        })
        .strict(),
    ),
  })
  .strict();
