import { z } from 'zod';
import { id, instant, pageInput } from '../../bootstrap/input';
import { ONBOARDING_STATUSES } from '../academics/onboarding.policy';
import { ERROR_CATEGORIES, SKILLS } from '../learning/learning.public';
import {
  rubricCriterionOutput,
  rubricMetadataOutput,
} from '../learning/presentation/rubric.contract';
import {
  AI_EXECUTION_MODES,
  AI_PROVIDERS_LIST,
  WRITING_TASK_TYPES,
  aiJobUsageOutput,
} from './ai.dto';

export const PRACTICE_SKILLS = ['reading', 'writing'] as const;
export type PracticeSkill = (typeof PRACTICE_SKILLS)[number];

export const ALL_PRACTICE_SKILLS = SKILLS;
export type AllPracticeSkill = (typeof ALL_PRACTICE_SKILLS)[number];

export const PRACTICE_MODES = [
  'diagnostic_warmup',
  'error_drill',
  'skill_practice',
  'goal_rehearsal',
] as const;
export type PracticeMode = (typeof PRACTICE_MODES)[number];

export const DIFFICULTY_BANDS = ['foundation', 'core', 'stretch'] as const;
export type DifficultyBand = (typeof DIFFICULTY_BANDS)[number];

export const PRACTICE_SESSION_STATUSES = [
  'queued',
  'ready',
  'in_progress',
  'completed',
  'failed',
  'expired',
] as const;
export type PracticeSessionStatus = (typeof PRACTICE_SESSION_STATUSES)[number];

export const PRACTICE_ATTEMPT_STATUSES = ['queued', 'running', 'succeeded', 'failed'] as const;
export type PracticeAttemptStatus = (typeof PRACTICE_ATTEMPT_STATUSES)[number];

export const PRACTICE_GRADING_MODES = [
  'deterministic',
  'ai_rubric',
  'ai_partial_rubric',
  'failed',
] as const;
export type PracticeGradingMode = (typeof PRACTICE_GRADING_MODES)[number];

export const PRACTICE_ACCESS_STATES = ['diagnostic_warmup', 'full', 'closed'] as const;
export type PracticeAccess = (typeof PRACTICE_ACCESS_STATES)[number];

export const AUDIO_MODES = ['browser_only', 'provider_audio'] as const;
export type AudioMode = (typeof AUDIO_MODES)[number];

export const PRACTICE_ERROR_CATEGORIES = [
  ...ERROR_CATEGORIES,
  'comprehension',
  'coherence',
] as const;
export type PracticeErrorCategory = (typeof PRACTICE_ERROR_CATEGORIES)[number];

export const practiceRecommendationsQuery = z
  .object({
    enrollment_id: id,
  })
  .strict();
export type PracticeRecommendationsQuery = z.infer<typeof practiceRecommendationsQuery>;

export const practiceWeakestSkillOutput = z
  .object({
    skill: z.enum(ALL_PRACTICE_SKILLS),
    normalized_score: z.number().min(0).max(100).nullable(),
    latest_score: z.number().min(0).max(100).nullable(),
    scale_max: z.number().positive().nullable(),
    unit_label: z.string().nullable(),
    rationale: z.string(),
  })
  .strict();
export type PracticeWeakestSkill = z.infer<typeof practiceWeakestSkillOutput>;

export const practiceRecommendationItemOutput = z
  .object({
    recommendation_id: z.string(),
    skill: z.enum(PRACTICE_SKILLS),
    mode: z.enum(PRACTICE_MODES),
    difficulty_band: z.enum(DIFFICULTY_BANDS),
    topic_title: z.string(),
    rationale: z.string(),
    focus_goal_id: id.nullable(),
    source_lesson_error_id: id.nullable(),
    source_takeaway_id: id.nullable(),
    writing_task_type: z.enum(WRITING_TASK_TYPES).nullable(),
    runnable: z.boolean(),
    availability_status: z.enum(['ready', 'ai_disabled', 'enrollment_closed']),
  })
  .strict();
export type PracticeRecommendationItem = z.infer<typeof practiceRecommendationItemOutput>;

export const practiceRecommendationsOutput = z
  .object({
    enrollment_id: id,
    ai_enabled: z.boolean(),
    execution_mode: z.enum(AI_EXECUTION_MODES),
    audio_mode: z.enum(AUDIO_MODES),
    onboarding_status: z.enum(ONBOARDING_STATUSES),
    practice_access: z.enum(PRACTICE_ACCESS_STATES),
    resolved_rubric: rubricMetadataOutput,
    weakest_skills: z.array(practiceWeakestSkillOutput),
    due_review_count: z.number().int().nonnegative(),
    daily_limit: z.number().int().positive(),
    daily_used: z.number().int().nonnegative(),
    recommendations: z.array(practiceRecommendationItemOutput),
  })
  .strict();
export type PracticeRecommendationsView = z.infer<typeof practiceRecommendationsOutput>;

export const createPracticeSessionInput = z
  .object({
    enrollment_id: id,
    skill: z.enum(PRACTICE_SKILLS),
    mode: z.enum(PRACTICE_MODES),
    difficulty_band: z.enum(DIFFICULTY_BANDS).optional(),
    writing_task_type: z.enum(WRITING_TASK_TYPES).optional(),
    focus_goal_id: id.optional(),
    source_lesson_error_id: id.optional(),
    source_takeaway_id: id.optional(),
    topic_hint: z.string().trim().min(1).max(200).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.skill !== 'writing' && value.writing_task_type !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['writing_task_type'],
        message: 'writing_task_type is only valid for writing practice sessions',
      });
    }
    if (
      value.mode === 'diagnostic_warmup' &&
      (value.focus_goal_id !== undefined ||
        value.source_lesson_error_id !== undefined ||
        value.source_takeaway_id !== undefined)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['mode'],
        message: 'diagnostic_warmup cannot link personalized goals or lesson errors',
      });
    }
  });
export type CreatePracticeSessionInput = z.infer<typeof createPracticeSessionInput>;

export const listPracticeSessionsQuery = pageInput
  .extend({
    enrollment_id: id.optional(),
    skill: z.enum(ALL_PRACTICE_SKILLS).optional(),
    status: z.enum(PRACTICE_SESSION_STATUSES).optional(),
  })
  .strict();
export type ListPracticeSessionsQuery = z.infer<typeof listPracticeSessionsQuery>;

export const readingQuestionOptionSchema = z
  .object({
    key: z.enum(['A', 'B', 'C', 'D']),
    text: z.string().min(1).max(500),
  })
  .strict();

export const readingQuestionStoredSchema = z
  .object({
    question_id: z.string().min(1).max(64),
    prompt: z.string().min(1).max(1000),
    options: z.array(readingQuestionOptionSchema).length(4),
    correct_option: z.enum(['A', 'B', 'C', 'D']),
    explanation: z.string().min(1).max(1500),
  })
  .strict();

export const readingQuestionPublicSchema = z
  .object({
    question_id: z.string().min(1).max(64),
    prompt: z.string().min(1).max(1000),
    options: z.array(readingQuestionOptionSchema).length(4),
    correct_option: z.enum(['A', 'B', 'C', 'D']).optional(),
    explanation: z.string().min(1).max(1500).optional(),
  })
  .strict();

export const readingPromptStoredSchema = z
  .object({
    skill: z.literal('reading'),
    topic_title: z.string().min(1).max(200),
    difficulty_band: z.enum(DIFFICULTY_BANDS),
    instructions: z.string().min(1).max(1000),
    passage_title: z.string().min(1).max(200),
    passage_text: z.string().min(40).max(8000),
    questions: z.array(readingQuestionStoredSchema).min(4).max(5),
    usage: aiJobUsageOutput.optional(),
  })
  .strict();
export type ReadingPromptStored = z.infer<typeof readingPromptStoredSchema>;

export const readingPromptPublicOutput = z
  .object({
    skill: z.literal('reading'),
    topic_title: z.string(),
    difficulty_band: z.enum(DIFFICULTY_BANDS),
    instructions: z.string(),
    passage_title: z.string(),
    passage_text: z.string(),
    questions: z.array(readingQuestionPublicSchema),
  })
  .strict();
export type ReadingPromptPublic = z.infer<typeof readingPromptPublicOutput>;

export const writingPromptStoredSchema = z
  .object({
    skill: z.literal('writing'),
    topic_title: z.string().min(1).max(200),
    difficulty_band: z.enum(DIFFICULTY_BANDS),
    writing_task_type: z.enum(WRITING_TASK_TYPES),
    prompt_title: z.string().min(1).max(200),
    prompt_text: z.string().min(20).max(4000),
    chart_notes: z.string().max(4000).nullable(),
    checklist_hints: z.array(z.string().min(1).max(400)).min(2).max(6),
    target_word_range: z
      .object({
        min: z.number().int().min(30).max(500),
        max: z.number().int().min(40).max(800),
      })
      .strict(),
    usage: aiJobUsageOutput.optional(),
  })
  .strict();
export type WritingPromptStored = z.infer<typeof writingPromptStoredSchema>;

export const writingPromptPublicOutput = z
  .object({
    skill: z.literal('writing'),
    topic_title: z.string(),
    difficulty_band: z.enum(DIFFICULTY_BANDS),
    writing_task_type: z.enum(WRITING_TASK_TYPES),
    prompt_title: z.string(),
    prompt_text: z.string(),
    chart_notes: z.string().nullable(),
    checklist_hints: z.array(z.string()),
    target_word_range: z
      .object({
        min: z.number().int(),
        max: z.number().int(),
      })
      .strict(),
  })
  .strict();
export type WritingPromptPublic = z.infer<typeof writingPromptPublicOutput>;

export const practicePromptPublicOutput = z.discriminatedUnion('skill', [
  readingPromptPublicOutput,
  writingPromptPublicOutput,
]);
export type PracticePromptPublic = z.infer<typeof practicePromptPublicOutput>;

export const readingAnswerInput = z
  .object({
    question_id: z.string().trim().min(1).max(64),
    selected_option: z.enum(['A', 'B', 'C', 'D']),
  })
  .strict();

export const createPracticeAttemptInput = z
  .object({
    answers: z.array(readingAnswerInput).min(1).max(20).optional(),
    essay_text: z.string().trim().min(1).max(50000).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const hasAnswers = value.answers !== undefined;
    const hasEssay = value.essay_text !== undefined;
    if (hasAnswers === hasEssay) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message: 'Provide either answers (for reading) or essay_text (for writing)',
      });
    }
    if (value.answers) {
      const seen = new Set<string>();
      for (let i = 0; i < value.answers.length; i++) {
        const qid = value.answers[i]?.question_id;
        if (qid && seen.has(qid)) {
          ctx.addIssue({
            code: 'custom',
            path: ['answers', i, 'question_id'],
            message: 'Duplicate question_id in answers',
          });
        }
        if (qid) seen.add(qid);
      }
    }
  });
export type CreatePracticeAttemptInput = z.infer<typeof createPracticeAttemptInput>;

export const readingSubmissionPayloadOutput = z
  .object({
    answers: z.array(readingAnswerInput),
  })
  .strict();

export const writingSubmissionPayloadOutput = z
  .object({
    essay_text: z.string(),
    original_char_count: z.number().int().nonnegative(),
    truncated: z.boolean(),
  })
  .strict();

export const practiceSubmissionPayloadOutput = z.union([
  readingSubmissionPayloadOutput,
  writingSubmissionPayloadOutput,
]);
export type PracticeSubmissionPayload = z.infer<typeof practiceSubmissionPayloadOutput>;

export const readingQuestionResultOutput = z
  .object({
    question_id: z.string(),
    selected_option: z.enum(['A', 'B', 'C', 'D']),
    is_correct: z.boolean(),
    explanation: z.string(),
    correct_option: z.enum(['A', 'B', 'C', 'D']).nullable(),
  })
  .strict();

export const readingFeedbackPayloadOutput = z
  .object({
    kind: z.literal('reading_feedback'),
    correct_count: z.number().int().nonnegative(),
    total_questions: z.number().int().positive(),
    score_percent: z.number().min(0).max(100),
    rubric_score: z.number().min(0).max(100),
    unit_label: z.string(),
    scale_min: z.number(),
    scale_max: z.number(),
    question_results: z.array(readingQuestionResultOutput),
    summary: z.string(),
    delta_from_previous: z.number().nullable(),
  })
  .strict();
export type ReadingFeedbackPayload = z.infer<typeof readingFeedbackPayloadOutput>;

export const practiceWritingCriterionScoreOutput = z
  .object({
    criterion_code: z.string(),
    title: z.string(),
    score: z.number().min(0).max(100),
    rationale: z.string(),
    evidence_quote: z.string(),
  })
  .strict();

export const practiceWritingErrorOutput = z
  .object({
    category: z.enum(PRACTICE_ERROR_CATEGORIES),
    quote: z.string().min(1).max(500),
    correction: z.string().min(1).max(500),
    explanation: z.string().min(1).max(1000),
  })
  .strict();

export const writingFeedbackPayloadOutput = z
  .object({
    kind: z.literal('writing_feedback'),
    rubric_version: z.string(),
    writing_task_type: z.enum(WRITING_TASK_TYPES),
    overall_score: z.number().min(0).max(100),
    score_percent: z.number().min(0).max(100),
    unit_label: z.string(),
    scale_min: z.number(),
    scale_max: z.number(),
    criterion_scores: z.array(practiceWritingCriterionScoreOutput),
    strengths: z.array(z.string().min(1).max(600)).min(1).max(8),
    errors: z.array(practiceWritingErrorOutput).max(12),
    next_steps: z.array(z.string().min(1).max(600)).min(1).max(8),
    overall_comment: z.string().min(1).max(2000),
    previous_score: z.number().nullable(),
    delta_from_previous: z.number().nullable(),
    usage: aiJobUsageOutput,
  })
  .strict();
export type WritingFeedbackPayload = z.infer<typeof writingFeedbackPayloadOutput>;

export const practiceFeedbackPayloadOutput = z.discriminatedUnion('kind', [
  readingFeedbackPayloadOutput,
  writingFeedbackPayloadOutput,
]);
export type PracticeFeedbackPayload = z.infer<typeof practiceFeedbackPayloadOutput>;

export const practiceAttemptOutput = z
  .object({
    id,
    session_id: id,
    attempt_number: z.number().int().min(1).max(3),
    submission_payload: practiceSubmissionPayloadOutput,
    transcript_text: z.string().nullable(),
    ai_feedback_payload: practiceFeedbackPayloadOutput.nullable(),
    rubric_version: z.string().nullable(),
    criteria_evaluated: z.array(z.string()).nullable(),
    criteria_omitted: z.array(z.string()).nullable(),
    overall_band_estimate: z.number().nullable(),
    grading_mode: z.enum(PRACTICE_GRADING_MODES),
    status: z.enum(PRACTICE_ATTEMPT_STATUSES),
    provider_name: z.string().nullable(),
    model_name: z.string().nullable(),
    error_code: z.string().nullable(),
    created_at: instant,
    completed_at: instant.nullable(),
  })
  .strict();
export type PracticeAttemptView = z.infer<typeof practiceAttemptOutput>;

export const practiceSessionOutput = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    skill: z.enum(ALL_PRACTICE_SKILLS),
    mode: z.enum(PRACTICE_MODES),
    rubric_version: z.string(),
    resolved_rubric: rubricMetadataOutput,
    rubric_criteria: z.array(rubricCriterionOutput),
    topic_title: z.string(),
    focus_goal_id: id.nullable(),
    source_lesson_error_id: id.nullable(),
    source_takeaway_id: id.nullable(),
    difficulty_band: z.enum(DIFFICULTY_BANDS),
    prompt_payload: practicePromptPublicOutput.nullable(),
    status: z.enum(PRACTICE_SESSION_STATUSES),
    provider_name: z.enum(AI_PROVIDERS_LIST),
    model_name: z.string(),
    prompt_version: z.string(),
    source_context_hash: z.string(),
    error_code: z.string().nullable(),
    version: z.number().int().min(1),
    created_at: instant,
    expires_at: instant.nullable(),
    attempts: z.array(practiceAttemptOutput),
  })
  .strict();
export type PracticeSessionView = z.infer<typeof practiceSessionOutput>;

export const practiceSessionListOutput = z
  .object({
    items: z.array(practiceSessionOutput),
    next_cursor: z.string().nullable(),
  })
  .strict();
export type PracticeSessionListView = z.infer<typeof practiceSessionListOutput>;

export const practiceAttemptSubmitOutput = z
  .object({
    session: practiceSessionOutput,
    attempt: practiceAttemptOutput,
  })
  .strict();
export type PracticeAttemptSubmitView = z.infer<typeof practiceAttemptSubmitOutput>;
