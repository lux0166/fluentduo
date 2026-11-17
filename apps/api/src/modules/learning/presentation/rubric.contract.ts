import { z } from 'zod';
import { id } from '../../../bootstrap/input';
import { SKILLS } from '../domain/learning-policy';

export const rubricProgram = z.enum(['legacy_internal', 'general_communication', 'ielts_academic']);
export const rubricAggregationRule = z.enum(['direct_skill', 'mean_integer', 'mean_half_band']);
export const rubricReviewStatus = z.enum(['legacy', 'pending_specialist_review', 'approved']);
export const requiredAttainment = z.enum(['with_support', 'independent']);

export const rubricQuery = z
  .object({
    include_inactive: z
      .enum(['true', 'false'])
      .optional()
      .transform((value) => value === 'true'),
  })
  .strict();

export const rubricCriterionOutput = z
  .object({
    id,
    rubric_version: z.string(),
    skill: z.enum(SKILLS),
    task_code: z.string(),
    criterion_code: z.string(),
    title: z.string(),
    description: z.string(),
    display_order: z.number().int().positive(),
    weight: z.number().positive().max(1),
  })
  .strict();

export const rubricMetadataOutput = z
  .object({
    version: z.string(),
    program: rubricProgram,
    title: z.string(),
    scale_min: z.number().min(0).max(100),
    scale_max: z.number().min(0).max(100),
    step: z.number().positive().max(100),
    unit_label: z.string(),
    aggregation_rule: rubricAggregationRule,
    review_status: rubricReviewStatus,
  })
  .strict();

export const rubricOutput = rubricMetadataOutput
  .extend({
    source_reference: z.string(),
    active: z.boolean(),
    criteria: z.array(rubricCriterionOutput),
  })
  .strict();

export const rubricsListOutput = z
  .object({
    items: z.array(rubricOutput),
  })
  .strict();

export const criterionScoreOutput = z
  .object({
    criterion_id: id,
    skill: z.enum(SKILLS),
    task_code: z.string(),
    criterion_code: z.string(),
    title: z.string(),
    score: z.number().min(0).max(100),
    rationale: z.string(),
  })
  .strict();

export const goalRequirementOutput = z
  .object({
    min_evidence_count: z.number().int().min(1).max(100),
    required_attainment: requiredAttainment,
  })
  .strict();
