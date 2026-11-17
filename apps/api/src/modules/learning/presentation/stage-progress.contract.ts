import { z } from 'zod';
import { id, instant, text, version } from '../../../bootstrap/input';
import { goalRequirementOutput } from './rubric.contract';
export const stageStatus = z.enum(['not_started', 'in_progress', 'completed']);
export const stageProgressInput = z
  .object({
    status: stageStatus,
    reason: text(2000),
    version: z.number().int().min(0).max(2147483647),
  })
  .strict();
export const stageProgressOutput = z
  .object({
    item_id: id,
    status: stageStatus,
    reason: z.string(),
    updated_by: id.nullable(),
    updated_at: instant.nullable(),
    version: z.number().int().min(0),
  })
  .strict();
export const stageSummaryOutput = z
  .object({
    plan_id: id,
    as_of_date: z.iso.date(),
    timezone: z.literal('Asia/Ho_Chi_Minh'),
    items: z.array(
      stageProgressOutput
        .extend({
          sequence_no: z.number().int().positive(),
          objective: z.string(),
          target_date: z.iso.date().nullable(),
          overdue: z.boolean(),
          goal_requirement: goalRequirementOutput.nullable(),
          qualifying_evidence_count: z.number().int().nonnegative(),
        })
        .strict(),
    ),
    summary: z
      .object({
        total: z.number().int().nonnegative(),
        completed: z.number().int().nonnegative(),
        in_progress: z.number().int().nonnegative(),
        not_started: z.number().int().nonnegative(),
        overdue: z.number().int().nonnegative(),
        completion_percent: z.number().min(0).max(100),
      })
      .strict(),
    recommendation: z.enum(['review_pace', 'continue_plan', 'review_goals']),
  })
  .strict();
export const adaptationInput = z
  .object({
    base_plan_id: id,
    base_version: version,
    shift_days: z.number().int().min(1).max(365),
    reason: text(2000),
  })
  .strict();
export type StageProgressInput = z.infer<typeof stageProgressInput>;
export type AdaptationInput = z.infer<typeof adaptationInput>;
