import { z } from 'zod';
import { id, text, version, instant } from '../../../bootstrap/input';
import { SKILLS } from '../domain/learning-policy';
import { planItem } from '../presentation/learning-input';
export const criterionInput = z
  .object({
    version,
    criteria: z
      .array(
        z
          .object({
            competency_code: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/),
            skill: z.enum(SKILLS),
            label: text(1000),
          })
          .strict(),
      )
      .min(1)
      .max(20),
  })
  .strict()
  .refine((v) => new Set(v.criteria.map((c) => c.competency_code)).size === v.criteria.length);
export const observationInput = z
  .object({
    criterion_id: id,
    source_kind: z.enum(['submission', 'assessment']),
    source_id: id,
    source_version: version,
    outcome: z.enum(['needs_practice', 'with_support', 'independent']),
    reason: text(2000),
    supersedes_id: id.optional(),
  })
  .strict();
export const decisionInput = z
  .object({
    version,
    decision: z.enum(['approve', 'reject']),
    reason: text(2000),
    due_at: instant.optional(),
  })
  .strict();
export const confirmationInput = z
  .object({ observation_ids: z.array(id).length(2), reason: text(2000) })
  .strict()
  .refine((v) => new Set(v.observation_ids).size === 2);
export const emptyInput = z.object({}).strict();
export const observationOutput = z
  .object({
    id,
    outcome: z.enum(['needs_practice', 'with_support', 'independent']),
    reason: z.string(),
    source_kind: z.enum(['submission', 'assessment']),
    source_id: id,
    source_version: version,
    valid: z.boolean(),
    created_at: instant,
  })
  .strict();
export const criterionOutput = z
  .object({
    id,
    competency_code: z.string(),
    skill: z.enum(SKILLS),
    label: z.string(),
    state: z.enum(['not_observed', 'needs_practice', 'with_support', 'independent']),
    observations: z.array(observationOutput),
    achieved: z.boolean(),
    ready_for_review: z.boolean(),
    decision_state: z.enum(['none', 'confirmed', 'stale']),
  })
  .strict();
export const evidenceReference = z
  .object({
    kind: z.enum(['observation', 'practice_attempt', 'plan']),
    id,
    source_id: id.optional(),
    source_version: version.optional(),
    outcome: z.string().max(50).optional(),
  })
  .strict();
export const recommendationOutput = z
  .object({
    id,
    kind: z.enum(['task', 'plan']),
    status: z.enum(['pending', 'approved', 'rejected']),
    criterion_id: id.nullable(),
    content_id: id.nullable(),
    reason_code: z.string(),
    evidence_snapshot: z.array(evidenceReference).max(100),
    proposed_items: z.array(planItem).max(20),
    version,
    assignment_id: id.nullable(),
    draft_plan_id: id.nullable(),
    created_at: instant,
  })
  .strict();
export const workspaceOutput = z
  .object({
    enrollment_id: id,
    plan: z
      .object({ id, version, goal: z.string(), status: z.enum(['draft', 'published', 'retired']) })
      .strict()
      .nullable(),
    criteria: z.array(criterionOutput),
    recommendations: z.array(recommendationOutput),
    policy_version: z.literal('learning-v1'),
    observation_history_limit: z.literal(20),
  })
  .strict();
export const criteriaOutput = z
  .object({
    version,
    criteria: z.array(
      z
        .object({ id, competency_code: z.string(), skill: z.enum(SKILLS), label: z.string() })
        .strict(),
    ),
  })
  .strict();
export const recommendationList = z
  .object({
    items: z.array(recommendationOutput),
    reason_code: z.enum(['no_matching_content', 'not_configured']).nullable(),
  })
  .strict();
export const resultId = z.object({ id }).strict();
export const decisionOutput = z
  .object({
    id,
    status: z.enum(['approved', 'rejected']),
    assignment_id: id.nullable(),
    draft_plan_id: id.nullable(),
    version,
  })
  .strict();
export type CriterionInput = z.infer<typeof criterionInput>;
export type ObservationInput = z.infer<typeof observationInput>;
export type DecisionInput = z.infer<typeof decisionInput>;
export type ConfirmationInput = z.infer<typeof confirmationInput>;
