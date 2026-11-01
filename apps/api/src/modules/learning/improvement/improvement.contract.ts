import { z } from 'zod';
import { id, instant, pageInput, text, version } from '../../../bootstrap/input';
import { pageOf } from '../../../bootstrap/output-schemas';
import { observationOutput } from '../path/path.contract';
import { IMPROVEMENT_POLICY } from './improvement.policy';

export const startImprovement = z
  .object({
    baseline_observation_id: id,
    practice_content_id: id,
    due_at: instant,
    reason: text(2000),
  })
  .strict();
export const releaseReassessment = z.object({ version, content_id: id, due_at: instant }).strict();
export const concludeImprovement = z
  .object({
    version,
    after_observation_id: id,
    result: z.enum(['improved', 'not_improved']),
    reason: text(2000),
  })
  .strict();
export const cancelImprovement = z.object({ version, reason: text(2000) }).strict();
export const improvementQuery = pageInput;
export const improvementTask = z
  .object({
    phase: z.enum(['practice', 'reassessment']),
    assignment_id: id,
    content_id: id,
    title: z.string(),
    due_at: instant,
    submission_id: id.nullable(),
    submission_version: version.nullable(),
    reviewed: z.boolean(),
  })
  .strict();
export const improvementOutput = z
  .object({
    id,
    enrollment_id: id,
    plan_id: id,
    criterion_id: id,
    criterion_label: z.string(),
    competency_code: z.string(),
    reason: z.string(),
    created_at: instant,
    version,
    policy_version: z.literal(IMPROVEMENT_POLICY),
    status: z.enum(['practicing', 'reassessing', 'concluded', 'cancelled']),
    baseline: observationOutput,
    tasks: z.array(improvementTask).max(2),
    closure: z
      .object({
        result: z.enum(['improved', 'not_improved', 'cancelled']),
        reason: z.string(),
        created_at: instant,
        mentor_id: id,
        after: observationOutput.nullable(),
      })
      .strict()
      .nullable(),
    stale_reasons: z.array(
      z.enum(['baseline_changed', 'plan_not_current', 'practice_changed', 'reassessment_changed']),
    ),
  })
  .strict();
export const improvementPage = pageOf(improvementOutput);
export const reassessmentCandidate = z
  .object({
    id,
    title: z.string(),
    prompt: z.string(),
    options: z.array(z.string()),
    estimated_minutes: z.number().int().positive(),
    version,
  })
  .strict();
export const reassessmentCandidates = pageOf(reassessmentCandidate);
export type StartImprovement = z.infer<typeof startImprovement>;
export type ReleaseReassessment = z.infer<typeof releaseReassessment>;
export type ConcludeImprovement = z.infer<typeof concludeImprovement>;
export type CancelImprovement = z.infer<typeof cancelImprovement>;
