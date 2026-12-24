import { z } from 'zod';
import {
  ragAbstainCodeSchema,
  ragArmSchema,
  ragCriterionSchema,
  ragEvidenceKindSchema,
  ragTaskIdSchema,
} from './contracts';

const uuid = z.uuid();
const sha256Hex = z.string().regex(/^[a-f0-9]{64}$/);

export const assessmentRagCitationViewSchema = z.strictObject({
  chunk_id: uuid,
  source_id: uuid,
  source_key: z.string(),
  version: z.int().positive(),
  kind: z.enum(['rule', 'example']),
  body: z.string(),
});

export const assessmentRagCriterionViewSchema = z.strictObject({
  task_id: ragTaskIdSchema,
  criterion: ragCriterionSchema,
  score: z.int().min(0).max(100).nullable(),
  evidence_kind: ragEvidenceKindSchema,
  quotes: z.array(z.string()),
  guidance: z.array(assessmentRagCitationViewSchema),
  reason: z.string(),
  abstain_code: ragAbstainCodeSchema.nullable(),
  needs_review: z.boolean(),
});

export const assessmentRagSlotViewSchema = z.strictObject({
  slot: z.enum(['A', 'B']),
  actual_model: z.string(),
  ratings: z.array(assessmentRagCriterionViewSchema),
});

export const assessmentRagFeedbackViewSchema = z.strictObject({
  feedback_id: uuid,
  task_id: ragTaskIdSchema,
  criterion: ragCriterionSchema,
  teacher_score: z.int().min(0).max(100),
  error_tag: z.string(),
  rationale: z.string(),
  revision: z.int().positive(),
  state: z.enum(['recorded', 'blocked', 'superseded', 'revoked']),
  updated_at: z.string().datetime(),
});

export const assessmentRagViewOutput = z.strictObject({
  run_id: uuid.nullable(),
  status: z.enum([
    'none',
    'queued',
    'running',
    'complete',
    'partial',
    'stale',
    'cancelled',
    'failed',
  ]),
  arm: ragArmSchema.nullable(),
  snapshot_id: uuid.nullable(),
  manifest_hash: sha256Hex.nullable(),
  prompt_version: z.string().nullable(),
  comparison_key: z.string().nullable(),
  evidence_version: z.int().min(0),
  decision_confirmed: z.boolean(),
  can_submit_feedback: z.boolean(),
  slots: z.array(assessmentRagSlotViewSchema),
  feedback: z.array(assessmentRagFeedbackViewSchema),
});

export const assessmentFeedbackInput = z.strictObject({
  evidence_version: z.int().min(0),
  comparison_key: z.string().trim().min(1).max(128),
  task_id: ragTaskIdSchema,
  criterion: ragCriterionSchema,
  teacher_score: z.int().min(0).max(100),
  error_tag: z.string().trim().min(1).max(64),
  rationale: z.string().trim().min(3).max(1000),
  expected_revision: z.int().min(0),
  reuse_permission_version: z.int().min(0).nullable().optional(),
  sanitized_example: z.string().trim().min(5).max(2000).optional(),
  rationale_public: z.string().trim().min(3).max(1000).optional(),
  rule_source_id: uuid.optional(),
});
export type AssessmentFeedbackInput = z.infer<typeof assessmentFeedbackInput>;

export const assessmentFeedbackOutput = z.strictObject({
  feedback_id: uuid,
  revision: z.int().positive(),
  state: z.enum(['recorded', 'blocked', 'superseded', 'revoked']),
  example_review_id: uuid.nullable(),
  example_verdict: z.enum(['pending', 'approved', 'rejected', 'blocked']).nullable(),
});
export type AssessmentFeedbackOutput = z.infer<typeof assessmentFeedbackOutput>;

export const reviewExampleInput = z.strictObject({
  expected_revision: z.int().positive(),
  verdict: z.enum(['approved', 'rejected']),
  reason_code: z.string().trim().min(1).max(64),
  sanitized_example: z.string().trim().min(5).max(2000),
  rationale_public: z.string().trim().min(3).max(1000).optional(),
  rule_id: uuid,
});
export type ReviewExampleInput = z.infer<typeof reviewExampleInput>;

export const reviewExampleOutput = z.strictObject({
  review_id: uuid,
  verdict: z.enum(['approved', 'rejected']),
  revision: z.int().positive(),
  published_source_id: uuid.nullable(),
});
export type ReviewExampleOutput = z.infer<typeof reviewExampleOutput>;

export const activateSnapshotInput = z.strictObject({
  expected_parent_id: uuid.nullable(),
  manifest_hash: sha256Hex,
});
export type ActivateSnapshotInput = z.infer<typeof activateSnapshotInput>;

export const activateSnapshotOutput = z.strictObject({
  snapshot_id: uuid,
  retired_snapshot_id: uuid.nullable(),
  manifest_hash: sha256Hex,
  status: z.literal('active'),
});
export type ActivateSnapshotOutput = z.infer<typeof activateSnapshotOutput>;

export const revokeSourceInput = z.strictObject({
  reason_code: z.string().trim().min(1).max(128),
});
export type RevokeSourceInput = z.infer<typeof revokeSourceInput>;

export const revokeSourceOutput = z.strictObject({
  source_id: uuid,
  already_revoked: z.boolean(),
  invalidated_runs: z.int().min(0),
});
export type RevokeSourceOutput = z.infer<typeof revokeSourceOutput>;
