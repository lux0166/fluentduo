import { z } from 'zod';
import { id, instant, pageInput, text } from '../../bootstrap/input';
import { SKILLS } from '../learning/learning.public';
import { knowledgeGraphAiSnapshotSchema } from './knowledge-graph.dto';

export const AI_TASK_KINDS = [
  'assignment_suggestion',
  'plan_adaptation_suggestion',
  'writing_review',
] as const;
export type AiTaskKind = (typeof AI_TASK_KINDS)[number];

export const WRITING_TASK_TYPES = [
  'general_writing',
  'ielts_writing_task1',
  'ielts_writing_task2',
] as const;
export type WritingTaskType = (typeof WRITING_TASK_TYPES)[number];

export const AI_JOB_STATUSES = [
  'queued',
  'running',
  'succeeded',
  'failed',
  'stale',
  'cancelled',
] as const;
export type AiJobStatus = (typeof AI_JOB_STATUSES)[number];

export const AI_DECISIONS = ['accepted', 'accepted_with_edits', 'rejected'] as const;
export type AiDecisionKind = (typeof AI_DECISIONS)[number];

export const AI_EXECUTION_MODES = ['fixture', 'live', 'disabled'] as const;
export type AiExecutionMode = (typeof AI_EXECUTION_MODES)[number];

export const AI_PROVIDERS_LIST = [
  'deterministic_fixture',
  'openai_compatible',
  'gemini_rest',
] as const;
export type AiProviderName = (typeof AI_PROVIDERS_LIST)[number];

const skillSchema = z.enum(SKILLS);
const writingTaskTypeSchema = z.enum(WRITING_TASK_TYPES);
const rubricVersionSchema = z.string().trim().min(1).max(64);
const attainmentSchema = z.enum(['needs_practice', 'with_support', 'independent']);
const requiredAttainmentSchema = z.enum(['with_support', 'independent']);
const stageStatusSchema = z.enum(['not_started', 'in_progress', 'completed']);
const scoreValueSchema = z.number().min(0).max(100).multipleOf(0.01);

export const createAssignmentSuggestionJobInput = z
  .object({
    enrollment_id: id,
    task_kind: z.literal('assignment_suggestion'),
    lesson_id: id.optional(),
    focus_skill: skillSchema.optional(),
    writing_task_type: writingTaskTypeSchema.optional(),
    rubric_version: rubricVersionSchema.optional(),
    teacher_guidance: z.string().trim().max(1000).optional(),
  })
  .strict();

export const createPlanAdaptationJobInput = z
  .object({
    enrollment_id: id,
    task_kind: z.literal('plan_adaptation_suggestion'),
    plan_id: id.optional(),
    rubric_version: rubricVersionSchema.optional(),
    teacher_guidance: z.string().trim().max(1000).optional(),
  })
  .strict();

export const createWritingReviewJobInput = z
  .object({
    enrollment_id: id.optional(),
    task_kind: z.literal('writing_review'),
    assignment_id: id,
    submission_id: id.optional(),
    rubric_version: rubricVersionSchema.optional(),
    writing_task_type: writingTaskTypeSchema.optional(),
    chart_context: z.string().trim().max(4000).optional(),
    teacher_guidance: z.string().trim().max(1000).optional(),
  })
  .strict();

export const createAiJobInput = z.discriminatedUnion('task_kind', [
  createAssignmentSuggestionJobInput,
  createPlanAdaptationJobInput,
  createWritingReviewJobInput,
]);
export type CreateAiJobInput = z.infer<typeof createAiJobInput>;

export const listAiJobsQuery = pageInput
  .extend({
    enrollment_id: id.optional(),
    assignment_id: id.optional(),
    task_kind: z.enum(AI_TASK_KINDS).optional(),
    status: z.enum(AI_JOB_STATUSES).optional(),
    role: z.enum(['admin', 'teacher', 'student']).optional(),
  })
  .strict();
export type ListAiJobsQuery = z.infer<typeof listAiJobsQuery>;

export const goalRequirementSchema = z
  .object({
    min_evidence_count: z.number().int().min(1).max(100),
    required_attainment: requiredAttainmentSchema,
  })
  .strict();

export const assignmentDecisionEditsSchema = z
  .object({
    title: text(250),
    instructions: text(10000),
    due_at: instant,
    lesson_id: id.nullable().optional(),
    linked_goal_item_ids: z.array(id).max(50).default([]),
  })
  .strict();

export const planDecisionItemEditSchema = z
  .object({
    source_item_id: id.nullable().default(null),
    skill: skillSchema,
    objective: text(2000),
    target_score: scoreValueSchema.nullable().default(null),
    target_date: z.iso.date().nullable().default(null),
    goal_requirement: goalRequirementSchema.nullable().optional(),
  })
  .strict();

export const planDecisionEditsSchema = z
  .object({
    goal: text(5000),
    items: z.array(planDecisionItemEditSchema).min(1).max(100),
  })
  .strict();

export const writingReviewDecisionEditsSchema = z
  .object({
    score: scoreValueSchema,
    feedback: text(5000),
  })
  .strict();

export const decideAiJobInput = z
  .object({
    decision: z.enum(AI_DECISIONS),
    reason: z.string().trim().max(2000).default(''),
    due_at: instant.optional(),
    assignment_edits: assignmentDecisionEditsSchema.optional(),
    plan_edits: planDecisionEditsSchema.optional(),
    writing_review_edits: writingReviewDecisionEditsSchema.optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.decision === 'rejected' && value.reason.trim().length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['reason'],
        message: 'Reason is required when rejecting an AI proposal',
      });
    }
    const editCount =
      Number(Boolean(value.assignment_edits)) +
      Number(Boolean(value.plan_edits)) +
      Number(Boolean(value.writing_review_edits));
    if (value.decision === 'accepted_with_edits' && editCount !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['decision'],
        message: 'Exactly one edits object is required for accepted_with_edits',
      });
    }
    if (value.decision === 'rejected' && editCount > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['decision'],
        message: 'Edits cannot be provided when rejecting',
      });
    }
  });
export type DecideAiJobInput = z.infer<typeof decideAiJobInput>;

export const aiJobUsageOutput = z
  .object({
    input_tokens: z.number().int().nonnegative(),
    output_tokens: z.number().int().nonnegative(),
    latency_ms: z.number().int().nonnegative(),
  })
  .strict();

export const aiCriterionScoreOutput = z
  .object({
    criterion_code: z.string(),
    title: z.string(),
    score: z.number().min(0).max(100),
    rationale: z.string(),
    evidence_quote: z.string(),
  })
  .strict();

export const aiWritingReviewOutput = z
  .object({
    task_kind: z.literal('writing_review'),
    rubric_version: z.string(),
    writing_task_type: writingTaskTypeSchema,
    scale_min: z.number(),
    scale_max: z.number(),
    step: z.number(),
    unit_label: z.string(),
    band_score: z.number().min(0).max(9).nullable(),
    assignment_score_percent: z.number().min(0).max(100),
    suggested_score: z.number().min(0).max(100),
    scale_note: z.string(),
    criterion_scores: z.array(aiCriterionScoreOutput),
    strengths: z.array(z.string()).min(1).max(10),
    improvements: z.array(z.string()).min(1).max(10),
    suggested_feedback: z.string(),
    usage: aiJobUsageOutput,
  })
  .strict();

export const aiAssignmentSuggestionOutput = z
  .object({
    task_kind: z.literal('assignment_suggestion'),
    title: z.string().min(1).max(250),
    instructions: z.string().min(1).max(10000),
    skill: skillSchema,
    writing_task_type: writingTaskTypeSchema.nullable(),
    suggested_due_days: z.number().int().min(1).max(90),
    linked_goal_item_ids: z.array(id),
    rationale: z.string(),
    usage: aiJobUsageOutput,
  })
  .strict();

export const aiPlanAdaptationItemOutput = z
  .object({
    source_item_id: id.nullable(),
    skill: skillSchema,
    objective: z.string().min(1).max(2000),
    target_score: z.number().min(0).max(100).nullable(),
    target_date: z.iso.date().nullable(),
    goal_requirement: goalRequirementSchema.nullable(),
    change_reason: z.string(),
  })
  .strict();

export const aiPlanAdaptationSuggestionOutput = z
  .object({
    task_kind: z.literal('plan_adaptation_suggestion'),
    base_plan_id: id,
    goal: z.string().min(1).max(5000),
    summary_rationale: z.string(),
    items: z.array(aiPlanAdaptationItemOutput).min(1).max(100),
    usage: aiJobUsageOutput,
  })
  .strict();

export const aiJobOutputPayload = z.discriminatedUnion('task_kind', [
  aiWritingReviewOutput,
  aiAssignmentSuggestionOutput,
  aiPlanAdaptationSuggestionOutput,
]);
export type AiWritingReviewOutput = z.infer<typeof aiWritingReviewOutput>;
export type AiAssignmentSuggestionOutput = z.infer<typeof aiAssignmentSuggestionOutput>;
export type AiPlanAdaptationSuggestionOutput = z.infer<typeof aiPlanAdaptationSuggestionOutput>;
export type AiJobOutputPayload = z.infer<typeof aiJobOutputPayload>;

export const sanitizedRubricCriterionSchema = z
  .object({
    criterion_code: z.string(),
    title: z.string(),
    description: z.string(),
    scale_min: z.number(),
    scale_max: z.number(),
    step: z.number(),
  })
  .strict();

export const sanitizedPlanItemSchema = z
  .object({
    item_id: id,
    skill: skillSchema,
    objective: z.string(),
    target_score: z.number().nullable(),
    target_date: z.iso.date().nullable(),
    stage_status: stageStatusSchema,
    goal_requirement: goalRequirementSchema.nullable(),
  })
  .strict();

export const sanitizedEvidenceExcerptSchema = z
  .object({
    item_id: id,
    attainment: attainmentSchema,
    source_kind: z.enum(['lesson', 'submission', 'assessment']),
    source_excerpt: z.string(),
    comment: z.string(),
  })
  .strict();

export const sanitizedAiContextSchema = z
  .object({
    schema_version: z.literal(1),
    task_kind: z.enum(AI_TASK_KINDS),
    enrollment_id: id,
    scope_label: z.string(),
    program: z.enum(['legacy_internal', 'general_communication', 'ielts_academic']),
    rubric_version: z.string(),
    rubric_meta: z
      .object({
        title: z.string(),
        scale_min: z.number(),
        scale_max: z.number(),
        step: z.number(),
        unit_label: z.string(),
        aggregation_rule: z.enum(['direct_skill', 'mean_integer', 'mean_half_band']),
      })
      .strict(),
    rubric_criteria: z.array(sanitizedRubricCriterionSchema),
    student_target_description: z.string(),
    plan_snapshot: z
      .object({
        plan_id: id,
        revision: z.number().int().positive(),
        version: z.number().int().positive(),
        goal: z.string(),
        items: z.array(sanitizedPlanItemSchema),
      })
      .strict()
      .nullable(),
    goal_evidence_excerpts: z.array(sanitizedEvidenceExcerptSchema),
    assignment: z
      .object({
        id,
        title: z.string(),
        instructions: z.string(),
        writing_task_type: writingTaskTypeSchema.nullable(),
        chart_context: z.string().nullable(),
      })
      .strict()
      .nullable(),
    submission: z
      .object({
        id,
        version: z.number().int().positive(),
        attempt_no: z.number().int().positive(),
        answer_text: z.string(),
        answer_truncated: z.boolean(),
        original_char_count: z.number().int().nonnegative(),
        mentor_id: id,
      })
      .strict()
      .nullable(),
    focus_skill: skillSchema.nullable(),
    teacher_guidance: z.string().nullable(),
    knowledge_graph_snapshot: knowledgeGraphAiSnapshotSchema.nullable().optional(),
    source_snapshot: z
      .object({
        mentor_id: id,
        plan_id: id.nullable(),
        plan_version: z.number().int().positive().nullable(),
        plan_status: z.enum(['draft', 'published', 'retired']).nullable(),
        submission_id: id.nullable(),
        submission_version: z.number().int().positive().nullable(),
        submission_reviewed: z.boolean().nullable(),
        consent_version: z.number().int().nonnegative().optional(),
      })
      .strict(),
  })
  .strict();
export type SanitizedAiContext = z.infer<typeof sanitizedAiContextSchema>;

export const aiAppliedPayloadOutput = z
  .object({
    title: z.string().optional(),
    instructions: z.string().optional(),
    due_at: instant.optional(),
    lesson_id: id.nullable().optional(),
    linked_goal_item_ids: z.array(id).optional(),
    goal: z.string().optional(),
    revision: z.number().int().positive().optional(),
    items: z
      .array(
        z
          .object({
            source_item_id: id.nullable(),
            skill: skillSchema,
            objective: z.string(),
            target_score: z.number().nullable(),
            target_date: z.iso.date().nullable(),
            goal_requirement: goalRequirementSchema.nullable().optional(),
          })
          .strict(),
      )
      .optional(),
    score: z.number().min(0).max(100).optional(),
    feedback: z.string().optional(),
    band_score: z.number().min(0).max(9).nullable().optional(),
    rubric_version: z.string().optional(),
  })
  .strict();
export type AiAppliedPayload = z.infer<typeof aiAppliedPayloadOutput>;

export const aiDecisionOutput = z
  .object({
    id,
    job_id: id,
    decided_by: id,
    decision: z.enum(AI_DECISIONS),
    target_entity_type: z.string().nullable(),
    target_entity_id: id.nullable(),
    applied_payload: aiAppliedPayloadOutput.nullable(),
    reason: z.string(),
    created_at: instant,
  })
  .strict();
export type AiDecisionView = z.infer<typeof aiDecisionOutput>;

export const aiJobOutput = z
  .object({
    id,
    enrollment_id: id,
    requested_by: id,
    task_kind: z.enum(AI_TASK_KINDS),
    context_hash: z.string(),
    status: z.enum(AI_JOB_STATUSES),
    provider: z.string(),
    model: z.string(),
    input_payload: sanitizedAiContextSchema,
    output_payload: aiJobOutputPayload.nullable(),
    error_code: z.string().nullable(),
    error_message: z.string().nullable(),
    attempt_count: z.number().int().nonnegative(),
    started_at: instant.nullable(),
    finished_at: instant.nullable(),
    version: z.number().int().positive(),
    created_at: instant,
    updated_at: instant,
    decision: aiDecisionOutput.nullable(),
    student_display_name: z.string().optional(),
    course_title_snapshot: z.string().optional(),
  })
  .strict();
export type AiJobView = z.infer<typeof aiJobOutput>;

export const aiJobListOutput = z
  .object({
    items: z.array(aiJobOutput),
    next_cursor: z.string().nullable(),
    ai_enabled: z.boolean(),
    execution_mode: z.enum(AI_EXECUTION_MODES),
    provider: z.enum(AI_PROVIDERS_LIST),
    model: z.string(),
    daily_limit: z.number().int().positive(),
    used_today: z.number().int().nonnegative(),
  })
  .strict();
export type AiJobListView = z.infer<typeof aiJobListOutput>;

export const aiCreatedAssignmentOutput = z
  .object({
    submission_state: z.enum([
      'not_submitted',
      'submitted',
      'reviewed',
      'revision_requested',
      'revision_expired',
    ]),
    action_due_at: instant,
    id,
    enrollment_id: id,
    lesson_id: id.nullable(),
    teacher_id: id,
    focus_skill: skillSchema.nullable(),
    title: z.string(),
    instructions: z.string(),
    due_at: instant,
    version: z.number().int().positive(),
    created_at: instant,
  })
  .strict();

export const aiCreatedPlanOutput = z
  .object({
    id,
    enrollment_id: id,
    author_id: id,
    revision: z.number().int().positive(),
    goal: z.string(),
    status: z.enum(['draft', 'published', 'retired']),
    version: z.number().int().positive(),
    published_at: instant.nullable(),
    created_at: instant,
    items: z.array(
      z
        .object({
          id,
          sequence_no: z.number().int().positive(),
          skill: skillSchema,
          objective: z.string(),
          source_item_id: id.nullable(),
          target_score: z.number().min(0).max(100).nullable(),
          target_date: z.iso.date().nullable(),
          goal_requirement: goalRequirementSchema.nullable().optional(),
        })
        .strict(),
    ),
  })
  .strict();

export const aiReviewedSubmissionOutput = z
  .object({
    id,
    assignment_id: id,
    student_id: id,
    answer_text: z.string(),
    answer_url: z.url().nullable(),
    submitted_at: instant,
    attempt_no: z.number().int().positive(),
    revision_request_id: id.nullable(),
    revision_instructions: z.string().nullable(),
    revision_due_at: instant.nullable(),
    reviewer_id: id.nullable(),
    reviewed_at: instant.nullable(),
    score: z.number().min(0).max(100).nullable(),
    feedback: z.string().nullable(),
    version: z.number().int().positive(),
  })
  .strict();

export const aiDecisionResultOutput = z
  .object({
    job: aiJobOutput,
    decision: aiDecisionOutput,
    target_entity_type: z.string().nullable(),
    target_entity_id: id.nullable(),
    created_assignment: aiCreatedAssignmentOutput.nullable(),
    created_plan: aiCreatedPlanOutput.nullable(),
    reviewed_submission: aiReviewedSubmissionOutput.nullable(),
  })
  .strict();
export type AiDecisionResultView = z.infer<typeof aiDecisionResultOutput>;

export const aiConsentInput = z
  .object({
    allowed: z.boolean(),
    version: z.number().int().min(0).max(2147483647),
  })
  .strict();
export type AiConsentInput = z.infer<typeof aiConsentInput>;

export const aiConsentOutput = z
  .object({
    enrollment_id: id,
    allowed: z.boolean(),
    explicitly_set: z.boolean(),
    can_update: z.boolean().optional(),
    version: z.number().int().nonnegative(),
    default_policy: z.enum(['allowed', 'required']),
    ai_enabled: z.boolean(),
    updated_at: instant.nullable(),
  })
  .strict();
export type AiConsentView = z.infer<typeof aiConsentOutput>;
