import { z } from 'zod';
import { id, instant, text, version } from '../../../bootstrap/input';
import { ADAPTATION_MODES } from '../domain/adaptive-plan-policy';
import { goalRequirementOutput } from './rubric.contract';
export const stageStatus = z.enum(['not_started', 'in_progress', 'completed']);
export const adaptationMode = z.enum(ADAPTATION_MODES);
const score = z.number().min(0).max(100).multipleOf(0.01);
const boost = z.number().min(0).max(20).multipleOf(0.01);
const remedialStepInput = z
  .object({
    objective: text(2000),
    target_score: score.nullable().default(null),
    target_date: z.iso.date().nullable().default(null),
  })
  .strict();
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
export const learningPaceStatus = z.enum(['fast', 'on_track', 'slow', 'insufficient_data']);
export const learningPaceOutput = z
  .object({
    on_time_completed: z.number().int().nonnegative(),
    late_completed: z.number().int().nonnegative(),
    status: learningPaceStatus,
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
    prior_completed_count: z.number().int().nonnegative(),
    suggested_mode: adaptationMode.nullable(),
    learning_pace: learningPaceOutput.optional(),
  })
  .strict();
export const adaptationInput = z
  .object({
    mode: adaptationMode.default('pace_delay'),
    base_plan_id: id,
    base_version: version,
    reason: text(2000),
    shift_days: z.number().int().min(0).max(365).optional(),
    anchor_missing_dates_from: z.iso.date().nullable().optional(),
    split_item_id: id.optional(),
    remedial_steps: z.array(remedialStepInput).min(2).max(3).optional(),
    advance_days: z.number().int().min(1).max(180).optional(),
    target_score_boost: boost.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.mode === 'pace_delay') {
      if (value.shift_days === undefined || value.shift_days < 1 || value.shift_days > 365)
        ctx.addIssue({
          code: 'custom',
          message: 'shift_days must be between 1 and 365',
          path: ['shift_days'],
        });
      for (const forbidden of [
        'split_item_id',
        'remedial_steps',
        'advance_days',
        'target_score_boost',
      ] as const)
        if (value[forbidden] !== undefined)
          ctx.addIssue({
            code: 'custom',
            message: 'Unsupported field for pace_delay',
            path: [forbidden],
          });
    } else if (value.mode === 'skill_gap') {
      if (value.split_item_id === undefined)
        ctx.addIssue({
          code: 'custom',
          message: 'split_item_id is required',
          path: ['split_item_id'],
        });
      if (value.remedial_steps === undefined)
        ctx.addIssue({
          code: 'custom',
          message: 'remedial_steps is required',
          path: ['remedial_steps'],
        });
      if (value.shift_days !== undefined && value.shift_days > 180)
        ctx.addIssue({
          code: 'custom',
          message: 'shift_days must be between 0 and 180',
          path: ['shift_days'],
        });
      for (const forbidden of [
        'anchor_missing_dates_from',
        'advance_days',
        'target_score_boost',
      ] as const)
        if (value[forbidden] !== undefined)
          ctx.addIssue({
            code: 'custom',
            message: 'Unsupported field for skill_gap',
            path: [forbidden],
          });
    } else {
      if (value.advance_days === undefined)
        ctx.addIssue({
          code: 'custom',
          message: 'advance_days is required',
          path: ['advance_days'],
        });
      for (const forbidden of [
        'shift_days',
        'anchor_missing_dates_from',
        'split_item_id',
        'remedial_steps',
      ] as const)
        if (value[forbidden] !== undefined)
          ctx.addIssue({
            code: 'custom',
            message: 'Unsupported field for accelerated',
            path: [forbidden],
          });
    }
  });
export type StageProgressInput = z.infer<typeof stageProgressInput>;
export type AdaptationInput = z.infer<typeof adaptationInput>;
