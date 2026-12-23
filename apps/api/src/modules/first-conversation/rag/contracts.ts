import { z } from 'zod';
import { models, rubric } from '../dual-writing.policy';

export const RAG_PROMPT_VERSION = 'assessment-rag-v1' as const;
export const RAG_DEFAULT_RUBRIC_VERSION = rubric;
export const RAG_MODELS = models;

export const RAG_TASK_IDS = ['task1', 'task2'] as const;
export type RagTaskId = (typeof RAG_TASK_IDS)[number];

export const RAG_CRITERIA = [
  'task_achievement',
  'coherence',
  'lexical_resource',
  'grammar_accuracy',
] as const;
export type RagCriterion = (typeof RAG_CRITERIA)[number];

export const RAG_TASK_TYPES = ['email_confirmation', 'workplace_proposal'] as const;
export type RagTaskType = (typeof RAG_TASK_TYPES)[number];

export const RAG_ARMS = ['M3', 'M4a', 'M4b'] as const;
export type RagArm = (typeof RAG_ARMS)[number];

export const RAG_SOURCE_KINDS = ['rule', 'example'] as const;
export type RagSourceKind = (typeof RAG_SOURCE_KINDS)[number];

export const RAG_SOURCE_STATUSES = ['draft', 'approved', 'active', 'revoked', 'expired'] as const;
export type RagSourceStatus = (typeof RAG_SOURCE_STATUSES)[number];

export const RAG_ABSTAIN_CODES = [
  'insufficient_source',
  'conflicting_rules',
  'invalid_citation',
  'model_abstain',
  'schema_invalid',
  'model_mismatch',
  'budget_exceeded',
  'provider_error',
] as const;
export type RagAbstainCode = (typeof RAG_ABSTAIN_CODES)[number];

export const RAG_EVIDENCE_KINDS = ['cited', 'missing_requirement', 'abstain'] as const;
export type RagEvidenceKind = (typeof RAG_EVIDENCE_KINDS)[number];

export const ragTaskIdSchema = z.enum(RAG_TASK_IDS);
export const ragCriterionSchema = z.enum(RAG_CRITERIA);
export const ragTaskTypeSchema = z.enum(RAG_TASK_TYPES);
export const ragArmSchema = z.enum(RAG_ARMS);
export const ragAbstainCodeSchema = z.enum(RAG_ABSTAIN_CODES);
export const ragEvidenceKindSchema = z.enum(RAG_EVIDENCE_KINDS);

// Strict client-safe query contract: never accepts scope, auth, or exclusion sets.
export const retrievalQuerySchema = z.strictObject({
  task_id: ragTaskIdSchema,
  task_type: ragTaskTypeSchema,
  requirement_tags: z.array(z.string().trim().min(1).max(64)).min(1).max(12),
  criterion: ragCriterionSchema,
  rubric_version: z.string().trim().min(1).max(64),
  locale: z.enum(['en', 'vi']),
  snapshot_id: z.uuid(),
  prompt_text: z.string().trim().max(1000).optional(),
});
export type RagRetrievalQuery = z.infer<typeof retrievalQuerySchema>;

export const retrievalAuthContextSchema = z.strictObject({
  scope_id: z.string().trim().min(1).max(64),
  now: z.string().datetime(),
  excluded_source_ids: z.array(z.string().min(1)).default([]),
  excluded_student_ids: z.array(z.string().min(1)).default([]),
  excluded_attempt_ids: z.array(z.string().min(1)).default([]),
  excluded_prompt_families: z.array(z.string().min(1)).default([]),
});
export type RagRetrievalAuthContext = z.infer<typeof retrievalAuthContextSchema>;

export const retrievalLimitsSchema = z.strictObject({
  topKCandidates: z.int().min(1).max(10).default(3),
  maxRulesPerPair: z.int().min(1).max(2).default(1),
  maxExamplesPerPair: z.int().min(0).max(2).default(1),
  maxPromptTokensPerModel: z.int().min(100).max(8000).default(1600),
  includeExamples: z.boolean().default(false),
});
export type RagRetrievalLimits = z.infer<typeof retrievalLimitsSchema>;

export const DEFAULT_RETRIEVAL_LIMITS: RagRetrievalLimits = {
  topKCandidates: 3,
  maxRulesPerPair: 1,
  maxExamplesPerPair: 1,
  maxPromptTokensPerModel: 1600,
  includeExamples: false,
};

export const ragSourceChunkSchema = z.strictObject({
  source_id: z.uuid(),
  source_key: z.string().trim().min(1).max(100),
  version: z.int().positive(),
  kind: z.enum(RAG_SOURCE_KINDS),
  chunk_id: z.uuid(),
  ordinal: z.int().positive(),
  scope_id: z.string().trim().min(1).max(64),
  rubric_version: z.string().trim().min(1).max(64),
  task_type: ragTaskTypeSchema,
  criterion: ragCriterionSchema,
  locale: z.enum(['en', 'vi']),
  requirement_tags: z.array(z.string().trim().min(1).max(64)),
  band: z.string().trim().min(1).max(32),
  body: z.string().trim().min(1).max(4000),
  offsets: z.strictObject({
    start: z.int().min(0),
    end: z.int().min(0),
  }),
  status: z.enum(RAG_SOURCE_STATUSES),
  allow_external: z.boolean(),
  expires_at: z.string().datetime().nullable(),
  revoked_at: z.string().datetime().nullable(),
  approved_at: z.string().datetime().nullable(),
  priority: z.int().default(0),
  prompt_injection_flagged: z.boolean().default(false),
  conflict_group: z.string().trim().min(1).max(64).optional(),
  origin_student_id: z.string().min(1).optional(),
  origin_attempt_id: z.string().min(1).optional(),
  prompt_family: z.string().min(1).optional(),
  is_holdout: z.boolean().default(false),
});
export type RagSourceChunk = z.infer<typeof ragSourceChunkSchema>;

export const rawRagRatingSchema = z.strictObject({
  task_id: ragTaskIdSchema,
  criterion: ragCriterionSchema,
  score: z.int().min(0).max(100).nullable(),
  sentence_ids: z.array(z.int().positive()).max(8),
  chunk_ids: z.array(z.uuid()).max(4),
  evidence_kind: ragEvidenceKindSchema,
  full_text_checked: z.boolean(),
  reason: z.string().trim().min(1).max(800),
  sufficient_evidence: z.boolean(),
  abstain_code: ragAbstainCodeSchema.nullable(),
});
export type RawRagRating = z.infer<typeof rawRagRatingSchema>;

export const validatedRagRatingSchema = rawRagRatingSchema.extend({
  quotes: z.array(
    z.strictObject({
      sentence_id: z.int().positive(),
      text: z.string().min(1),
    }),
  ),
  citations: z.array(
    z.strictObject({
      chunk_id: z.uuid(),
      source_id: z.uuid(),
      source_key: z.string().min(1),
      version: z.int().positive(),
      kind: z.enum(RAG_SOURCE_KINDS),
    }),
  ),
});
export type ValidatedRagRating = z.infer<typeof validatedRagRatingSchema>;
