import { z } from 'zod';
import { httpsPublicUrl, id, instant, pageInput, text, version } from '../../bootstrap/input';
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
import { COACH_ENTITY_TYPES, coachToolResultOutputSchema } from './domain/coach-tools.policy';

export const PRACTICE_SKILLS = ['listening', 'speaking', 'reading', 'writing'] as const;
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

export const COACH_ROUTE_CONTEXTS = [
  'dashboard',
  'schedule',
  'roadmap',
  'assignments',
  'competency',
  'review',
  'practice',
  'other',
] as const;
export type CoachRouteContext = (typeof COACH_ROUTE_CONTEXTS)[number];

export const SPEAKING_PART_KINDS = [
  'part1_interview',
  'part2_cue_card',
  'part3_discussion',
  'roleplay_scenario',
] as const;
export type SpeakingPartKind = (typeof SPEAKING_PART_KINDS)[number];

export const SPEAKING_INPUT_MODALITIES = [
  'speech_recognition',
  'typed_fallback',
  'audio_upload',
] as const;
export type SpeakingInputModality = (typeof SPEAKING_INPUT_MODALITIES)[number];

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

export const ALLOWED_AUDIO_MIMES = [
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
] as const;
export type AllowedAudioMime = (typeof ALLOWED_AUDIO_MIMES)[number];

export const PRACTICE_ERROR_CATEGORIES = [
  ...ERROR_CATEGORIES,
  'comprehension',
  'coherence',
] as const;
export type PracticeErrorCategory = (typeof PRACTICE_ERROR_CATEGORIES)[number];

export const REVIEW_CARD_SOURCE_TYPES = [
  'lesson_error',
  'lesson_takeaway',
  'ai_practice_error',
  'learner_saved',
  'teacher_pushed',
  'exam_error',
  'homework_error',
] as const;
export type ReviewCardSourceType = (typeof REVIEW_CARD_SOURCE_TYPES)[number];

export const REVIEW_CARD_STATUSES = ['active', 'mastered', 'archived'] as const;
export type ReviewCardStatus = (typeof REVIEW_CARD_STATUSES)[number];

export const REVIEW_CARD_RATINGS = ['again', 'hard', 'good', 'easy'] as const;
export type ReviewCardRating = (typeof REVIEW_CARD_RATINGS)[number];

export const FSRS_STATES = ['new', 'learning', 'review', 'relearning'] as const;
export type FsrsStateView = (typeof FSRS_STATES)[number];

export const REVIEW_CARD_SORTS = ['due_asc', 'recent'] as const;
export type ReviewCardSort = (typeof REVIEW_CARD_SORTS)[number];

export const REVIEW_CARD_RECALL_MODES = ['flip', 'cloze', 'typed'] as const;
export type ReviewCardRecallMode = (typeof REVIEW_CARD_RECALL_MODES)[number];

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
    speaking_part_kind: z.enum(SPEAKING_PART_KINDS).nullable().optional(),
    runnable: z.boolean(),
    availability_status: z.enum(['ready', 'ai_disabled', 'consent_required', 'enrollment_closed']),
  })
  .strict();
export type PracticeRecommendationItem = z.infer<typeof practiceRecommendationItemOutput>;

export const CANONICAL_AUDIO_MIMES = [
  'audio/wav',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
] as const;

export const practiceRecommendationsOutput = z
  .object({
    enrollment_id: id,
    ai_enabled: z.boolean(),
    ai_consent_allowed: z.boolean(),
    ai_consent_version: z.number().int().nonnegative(),
    execution_mode: z.enum(AI_EXECUTION_MODES),
    audio_mode: z.enum(AUDIO_MODES),
    supported_audio_mimes: z.array(z.enum(CANONICAL_AUDIO_MIMES)),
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
    speaking_part_kind: z.enum(SPEAKING_PART_KINDS).optional(),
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
    if (value.skill !== 'speaking' && value.speaking_part_kind !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['speaking_part_kind'],
        message: 'speaking_part_kind is only valid for speaking practice sessions',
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

export const listeningSegmentSchema = z
  .object({
    speaker_label: z.string().min(1).max(80),
    text: z.string().min(1).max(1500),
  })
  .strict();
export type ListeningSegment = z.infer<typeof listeningSegmentSchema>;

export const listeningPromptStoredSchema = z
  .object({
    skill: z.literal('listening'),
    topic_title: z.string().min(1).max(200),
    difficulty_band: z.enum(DIFFICULTY_BANDS),
    instructions: z.string().min(1).max(1000),
    scenario_title: z.string().min(1).max(200),
    context_preview: z.string().min(10).max(1200),
    audio_script: z.string().min(40).max(8000),
    segments: z.array(listeningSegmentSchema).min(2).max(12),
    questions: z.array(readingQuestionStoredSchema).min(4).max(5),
    usage: aiJobUsageOutput.optional(),
  })
  .strict();
export type ListeningPromptStored = z.infer<typeof listeningPromptStoredSchema>;

export const listeningPromptPublicOutput = z
  .object({
    skill: z.literal('listening'),
    topic_title: z.string(),
    difficulty_band: z.enum(DIFFICULTY_BANDS),
    instructions: z.string(),
    scenario_title: z.string(),
    context_preview: z.string(),
    segments: z.array(listeningSegmentSchema),
    segment_count: z.number().int().nonnegative().optional(),
    speaker_labels: z.array(z.string()).optional(),
    audio_script: z.string().optional(),
    questions: z.array(readingQuestionPublicSchema),
  })
  .strict();
export type ListeningPromptPublic = z.infer<typeof listeningPromptPublicOutput>;

export const speakingPromptStoredSchema = z
  .object({
    skill: z.literal('speaking'),
    topic_title: z.string().min(1).max(200),
    difficulty_band: z.enum(DIFFICULTY_BANDS),
    part_kind: z.enum(SPEAKING_PART_KINDS),
    prompt_title: z.string().min(1).max(200),
    prompt_text: z.string().min(20).max(3000),
    cue_points: z.array(z.string().min(1).max(400)).min(2).max(6),
    follow_up_questions: z.array(z.string().min(1).max(400)).min(2).max(5),
    prep_seconds: z.number().int().min(15).max(120),
    speaking_seconds: z.number().int().min(30).max(180),
    model_outline: z.array(z.string().min(1).max(500)).min(2).max(6),
    usage: aiJobUsageOutput.optional(),
  })
  .strict();
export type SpeakingPromptStored = z.infer<typeof speakingPromptStoredSchema>;

export const speakingPromptPublicOutput = z
  .object({
    skill: z.literal('speaking'),
    topic_title: z.string(),
    difficulty_band: z.enum(DIFFICULTY_BANDS),
    part_kind: z.enum(SPEAKING_PART_KINDS),
    prompt_title: z.string(),
    prompt_text: z.string(),
    cue_points: z.array(z.string()),
    follow_up_questions: z.array(z.string()),
    prep_seconds: z.number().int(),
    speaking_seconds: z.number().int(),
    model_outline: z.array(z.string()),
  })
  .strict();
export type SpeakingPromptPublic = z.infer<typeof speakingPromptPublicOutput>;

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
  listeningPromptPublicOutput,
  speakingPromptPublicOutput,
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
    transcript_text: z.string().trim().min(1).max(50000).optional(),
    input_modality: z.enum(['speech_recognition', 'typed_fallback']).optional(),
    duration_seconds: z.number().int().min(1).max(180).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    const providedCount =
      (value.answers !== undefined ? 1 : 0) +
      (value.essay_text !== undefined ? 1 : 0) +
      (value.transcript_text !== undefined ? 1 : 0);
    if (providedCount !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: [],
        message:
          'Provide exactly one of answers (reading/listening), essay_text (writing), or transcript_text (speaking)',
      });
    }
    if (
      value.transcript_text === undefined &&
      (value.input_modality !== undefined || value.duration_seconds !== undefined)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['input_modality'],
        message: 'input_modality and duration_seconds are only valid with transcript_text',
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

export const speakingSubmissionPayloadOutput = z
  .object({
    transcript_text: z.string().nullable(),
    input_modality: z.enum(SPEAKING_INPUT_MODALITIES),
    duration_seconds: z.number().int().min(1).max(180).nullable(),
    audio_mime_type: z.string().nullable().optional(),
    audio_byte_length: z.number().int().nonnegative().nullable().optional(),
    original_char_count: z.number().int().nonnegative(),
    truncated: z.boolean(),
  })
  .strict();

export const practiceSubmissionPayloadOutput = z.union([
  readingSubmissionPayloadOutput,
  writingSubmissionPayloadOutput,
  speakingSubmissionPayloadOutput,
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

export const listeningFeedbackPayloadOutput = z
  .object({
    kind: z.literal('listening_feedback'),
    correct_count: z.number().int().nonnegative(),
    total_questions: z.number().int().positive(),
    score_percent: z.number().min(0).max(100),
    rubric_score: z.number().min(0).max(100),
    unit_label: z.string(),
    scale_min: z.number(),
    scale_max: z.number(),
    audio_script: z.string().nullable(),
    question_results: z.array(readingQuestionResultOutput),
    summary: z.string(),
    delta_from_previous: z.number().nullable(),
  })
  .strict();
export type ListeningFeedbackPayload = z.infer<typeof listeningFeedbackPayloadOutput>;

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

export const speakingFeedbackPayloadOutput = z
  .object({
    kind: z.literal('speaking_feedback'),
    rubric_version: z.string(),
    part_kind: z.enum(SPEAKING_PART_KINDS),
    grading_mode: z.enum(['ai_partial_rubric', 'ai_rubric']),
    input_modality: z.enum(SPEAKING_INPUT_MODALITIES),
    pronunciation_evaluated: z.boolean(),
    pronunciation_disclaimer: z.string().nullable(),
    transcribed_text: z.string().nullable().optional(),
    criteria_evaluated: z.array(z.string()),
    criteria_omitted: z.array(z.string()),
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
export type SpeakingFeedbackPayload = z.infer<typeof speakingFeedbackPayloadOutput>;

export const practiceFeedbackPayloadOutput = z.discriminatedUnion('kind', [
  listeningFeedbackPayloadOutput,
  speakingFeedbackPayloadOutput,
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

export const listReviewCardsQuery = pageInput
  .extend({
    enrollment_id: id,
    status: z.enum(REVIEW_CARD_STATUSES).optional(),
    skill: z.enum(ALL_PRACTICE_SKILLS).optional(),
    source_type: z.enum(REVIEW_CARD_SOURCE_TYPES).optional(),
    learning_plan_item_id: id.optional(),
    deck_name: z.string().trim().min(1).max(80).optional(),
    q: z.string().trim().min(1).max(120).optional(),
    due_only: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    sort: z.enum(REVIEW_CARD_SORTS).optional(),
  })
  .strict();
export type ListReviewCardsQuery = z.infer<typeof listReviewCardsQuery>;

export const reviewCardIntervalPreviewOutput = z
  .object({
    interval_days: z.number().int().nonnegative(),
    interval_minutes: z.number().int().positive(),
    due_at: instant,
    next_state: z.enum(FSRS_STATES),
  })
  .strict();
export type ReviewCardIntervalPreviewView = z.infer<typeof reviewCardIntervalPreviewOutput>;

export const reviewCardIntervalPreviewsOutput = z
  .object({
    again: reviewCardIntervalPreviewOutput,
    hard: reviewCardIntervalPreviewOutput,
    good: reviewCardIntervalPreviewOutput,
    easy: reviewCardIntervalPreviewOutput,
  })
  .strict();
export type ReviewCardIntervalPreviewsView = z.infer<typeof reviewCardIntervalPreviewsOutput>;

export const reviewCardOutput = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    source_type: z.enum(REVIEW_CARD_SOURCE_TYPES),
    source_id: id,
    skill: z.enum(ALL_PRACTICE_SKILLS),
    category: z.enum(PRACTICE_ERROR_CATEGORIES),
    prompt_front: z.string(),
    answer_back: z.string(),
    example_sentence: z.string().nullable(),
    learning_plan_item_id: id.nullable(),
    deck_name: z.string().nullable().optional(),
    leitner_box: z.number().int().min(1).max(5),
    due_at: instant,
    last_reviewed_at: instant.nullable(),
    repetitions: z.number().int().nonnegative(),
    lapses: z.number().int().nonnegative(),
    status: z.enum(REVIEW_CARD_STATUSES),
    is_due: z.boolean(),
    fsrs_state: z.enum(FSRS_STATES),
    fsrs_stability: z.number().nonnegative(),
    fsrs_difficulty: z.number().min(0).max(10),
    fsrs_retrievability: z.number().min(0).max(1),
    interval_previews: reviewCardIntervalPreviewsOutput,
    version,
    created_at: instant,
    updated_at: instant,
  })
  .strict();
export type ReviewCardView = z.infer<typeof reviewCardOutput>;

export const reviewCardBoxCountsOutput = z
  .object({
    box_1: z.number().int().nonnegative(),
    box_2: z.number().int().nonnegative(),
    box_3: z.number().int().nonnegative(),
    box_4: z.number().int().nonnegative(),
    box_5: z.number().int().nonnegative(),
  })
  .strict();
export type ReviewCardBoxCounts = z.infer<typeof reviewCardBoxCountsOutput>;

export const reviewCardFsrsCountsOutput = z
  .object({
    new_count: z.number().int().nonnegative(),
    learning_count: z.number().int().nonnegative(),
    review_count: z.number().int().nonnegative(),
    relearning_count: z.number().int().nonnegative(),
  })
  .strict();
export type ReviewCardFsrsCounts = z.infer<typeof reviewCardFsrsCountsOutput>;

export const reviewCardSummaryOutput = z
  .object({
    due_count: z.number().int().nonnegative(),
    active_count: z.number().int().nonnegative(),
    mastered_count: z.number().int().nonnegative(),
    archived_count: z.number().int().nonnegative(),
    long_term_mastered_count: z.number().int().nonnegative().optional(),
    learning_count: z.number().int().nonnegative().optional(),
    box_counts: reviewCardBoxCountsOutput,
    fsrs_counts: reviewCardFsrsCountsOutput,
  })
  .strict();
export type ReviewCardSummaryView = z.infer<typeof reviewCardSummaryOutput>;

export const reviewCardListOutput = z
  .object({
    items: z.array(reviewCardOutput),
    next_cursor: z.string().nullable(),
    summary: reviewCardSummaryOutput,
  })
  .strict();
export type ReviewCardListView = z.infer<typeof reviewCardListOutput>;

const optionalDeckNameInput = z
  .string()
  .trim()
  .max(80)
  .transform((value) => (value === '' ? null : value))
  .nullable()
  .optional();

export const createReviewCardInput = z
  .object({
    enrollment_id: id,
    skill: z.enum(PRACTICE_SKILLS),
    category: z.enum(PRACTICE_ERROR_CATEGORIES),
    prompt_front: z.string().trim().min(1).max(500),
    answer_back: z.string().trim().min(1).max(1000),
    example_sentence: z
      .string()
      .trim()
      .max(500)
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    learning_plan_item_id: id.nullable().optional(),
    deck_name: optionalDeckNameInput,
  })
  .strict();
export type CreateReviewCardInput = z.infer<typeof createReviewCardInput>;

export const patchReviewCardInput = z
  .object({
    prompt_front: z.string().trim().min(1).max(500).optional(),
    answer_back: z.string().trim().min(1).max(1000).optional(),
    example_sentence: z
      .string()
      .trim()
      .max(500)
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    skill: z.enum(PRACTICE_SKILLS).optional(),
    category: z.enum(PRACTICE_ERROR_CATEGORIES).optional(),
    learning_plan_item_id: id.nullable().optional(),
    deck_name: optionalDeckNameInput,
    status: z.enum(['active', 'archived']).optional(),
    version,
  })
  .strict()
  .refine(
    (v) =>
      v.prompt_front !== undefined ||
      v.answer_back !== undefined ||
      v.example_sentence !== undefined ||
      v.skill !== undefined ||
      v.category !== undefined ||
      v.learning_plan_item_id !== undefined ||
      v.deck_name !== undefined ||
      v.status !== undefined,
  );
export type PatchReviewCardInput = z.infer<typeof patchReviewCardInput>;

export const reviewCardMutationOutput = z
  .object({
    card: reviewCardOutput,
    summary: reviewCardSummaryOutput,
  })
  .strict();
export type ReviewCardMutationView = z.infer<typeof reviewCardMutationOutput>;

export const reviewCardDecisionInput = z
  .object({
    rating: z.enum(REVIEW_CARD_RATINGS),
    recall_mode: z.enum(REVIEW_CARD_RECALL_MODES).optional(),
  })
  .strict();
export type ReviewCardDecisionInput = z.infer<typeof reviewCardDecisionInput>;

export const reviewCardDecisionOutput = z
  .object({
    card: reviewCardOutput,
    previous_box: z.number().int().min(1).max(5),
    next_box: z.number().int().min(1).max(5),
    interval_days: z.number().int().nonnegative(),
    interval_minutes: z.number().int().positive(),
    fsrs_state: z.enum(FSRS_STATES),
    fsrs_stability: z.number().nonnegative(),
    fsrs_difficulty: z.number().min(0).max(10),
    summary: reviewCardSummaryOutput,
  })
  .strict();
export type ReviewCardDecisionView = z.infer<typeof reviewCardDecisionOutput>;

export const listeningAudioSynthesisOutput = z
  .object({
    session_id: id,
    mime_type: z.literal('audio/wav'),
    audio_base64: z.string(),
    byte_length: z.number().int().positive(),
    duration_seconds: z.number().int().positive(),
    segments_count: z.number().int().positive(),
    provider_name: z.enum(AI_PROVIDERS_LIST),
  })
  .strict();
export type ListeningAudioSynthesisView = z.infer<typeof listeningAudioSynthesisOutput>;

export const studySummaryQuery = z
  .object({
    enrollment_id: id,
  })
  .strict();
export type StudySummaryQuery = z.infer<typeof studySummaryQuery>;

export const ROADMAP_PHASES = [
  'awaiting_diagnostic',
  'awaiting_plan',
  'active_plan',
  'reassessment_due',
  'plan_completed',
  'paused',
  'closed',
] as const;

export const DAILY_STEP_KINDS = [
  'diagnostic_onboarding',
  'reassessment_checkpoint',
  'homework_due',
  'lesson_prep',
  'review_cards',
  'ai_practice',
] as const;

export const studyStreakOutput = z
  .object({
    current_streak_days: z.number().int().nonnegative(),
    longest_streak_days: z.number().int().nonnegative(),
    studied_today: z.boolean(),
    last_activity_date: z.string().nullable(),
  })
  .strict();

export const weeklyStudyDayOutput = z
  .object({
    date: z.string(),
    is_today: z.boolean(),
    is_future: z.boolean(),
    active: z.boolean(),
    activity_count: z.number().int().nonnegative(),
  })
  .strict();

export const activityHeatmapDayOutput = z
  .object({
    date: z.string(),
    activity_count: z.number().int().nonnegative(),
  })
  .strict();

export const weeklyStudyGoalOutput = z
  .object({
    week_start_date: z.string(),
    week_end_date: z.string(),
    target_days: z.number().int().min(1).max(7),
    active_days: z.number().int().nonnegative(),
    remaining_days: z.number().int().nonnegative(),
    goal_met: z.boolean(),
    days: z.array(weeklyStudyDayOutput),
  })
  .strict();

export const roadmapFocusGoalOutput = z
  .object({
    id,
    sequence_no: z.number().int().positive(),
    skill: z.enum(ALL_PRACTICE_SKILLS),
    objective: z.string(),
    status: z.enum(['not_started', 'in_progress', 'completed']),
    overdue: z.boolean(),
    target_date: z.string().nullable(),
  })
  .strict();

export const roadmapFocusSummaryOutput = z
  .object({
    phase: z.enum(ROADMAP_PHASES),
    plan_id: id.nullable(),
    plan_revision: z.number().int().positive().nullable(),
    plan_goal: z.string().nullable(),
    completion_percent: z.number().min(0).max(100),
    completed_goals: z.number().int().nonnegative(),
    total_goals: z.number().int().nonnegative(),
    overdue_goals: z.number().int().nonnegative(),
    focus_goal: roadmapFocusGoalOutput.nullable(),
    goals: z.array(roadmapFocusGoalOutput).optional(),
    reassessment_due: z.boolean(),
  })
  .strict();

export const dailyStudyStepOutput = z
  .object({
    step_id: z.string(),
    kind: z.enum(DAILY_STEP_KINDS),
    title: z.string(),
    detail: z.string(),
    estimated_minutes: z.number().int().nonnegative(),
    status: z.enum(['pending', 'completed']),
    action_href: z.string(),
    blocked_reason: z.string().nullable(),
  })
  .strict();

export const dailyStudyPlanOutput = z
  .object({
    estimated_total_minutes: z.number().int().nonnegative(),
    completed_steps: z.number().int().nonnegative(),
    total_steps: z.number().int().nonnegative(),
    steps: z.array(dailyStudyStepOutput),
  })
  .strict();

export const studySummaryVocabDeckOutput = z
  .object({
    due_count: z.number().int().nonnegative(),
    active_count: z.number().int().nonnegative(),
    mastered_count: z.number().int().nonnegative(),
    learner_saved_count: z.number().int().nonnegative(),
    reviewed_today_count: z.number().int().nonnegative(),
    long_term_mastered_count: z.number().int().nonnegative().optional(),
    learning_count: z.number().int().nonnegative().optional(),
  })
  .strict();

export const studySummaryDailyActivity14dItemOutput = z
  .object({
    date: z.string(),
    lesson_1v1: z.number().int().nonnegative(),
    homework: z.number().int().nonnegative(),
    vocab: z.number().int().nonnegative(),
    ai_practice: z.number().int().nonnegative(),
    exam: z.number().int().nonnegative(),
    total: z.number().int().nonnegative(),
  })
  .strict();
export type StudySummaryDailyActivity14dItem = z.infer<
  typeof studySummaryDailyActivity14dItemOutput
>;

export const IN_PROGRESS_ITEM_KINDS = ['exam', 'ai_practice'] as const;
export type InProgressItemKind = (typeof IN_PROGRESS_ITEM_KINDS)[number];

export const studySummaryInProgressItemOutput = z
  .object({
    kind: z.enum(IN_PROGRESS_ITEM_KINDS),
    id,
    title: z.string(),
    subtitle: z.string(),
    href: z.string(),
    started_at: instant,
  })
  .strict();
export type StudySummaryInProgressItem = z.infer<typeof studySummaryInProgressItemOutput>;

export const skillProgressPointOutput = z
  .object({
    date: z.string(),
    score: z.number(),
    normalized_score: z.number().min(0).max(100),
    rubric_version: z.string(),
    unit_label: z.string(),
  })
  .strict();

export const practiceSkillProgressItemOutput = z
  .object({
    skill: z.enum(PRACTICE_SKILLS),
    baseline_score: z.number().nullable(),
    baseline_normalized: z.number().min(0).max(100).nullable(),
    latest_practice_score: z.number().nullable(),
    previous_practice_score: z.number().nullable(),
    delta: z.number().nullable(),
    scale_max: z.number().positive().nullable(),
    unit_label: z.string().nullable(),
    completed_attempts_count: z.number().int().nonnegative(),
    points: z.array(skillProgressPointOutput),
  })
  .strict();

export const studySummaryOutput = z
  .object({
    enrollment_id: id,
    as_of_date: z.string(),
    timezone: z.literal('Asia/Ho_Chi_Minh'),
    streak: studyStreakOutput,
    weekly_goal: weeklyStudyGoalOutput,
    roadmap: roadmapFocusSummaryOutput,
    daily_plan: dailyStudyPlanOutput,
    vocab_deck: studySummaryVocabDeckOutput,
    skill_progress: z.array(practiceSkillProgressItemOutput),
    activity_heatmap: z.array(activityHeatmapDayOutput).optional(),
    daily_activity_14d: z.array(studySummaryDailyActivity14dItemOutput).optional(),
    in_progress_items: z.array(studySummaryInProgressItemOutput).optional(),
    total_study_minutes: z.number().int().nonnegative().optional(),
    total_lessons_completed: z.number().int().nonnegative().optional(),
    all_time_active_days: z.number().int().nonnegative().optional(),
  })
  .strict();
export type StudySummaryView = z.infer<typeof studySummaryOutput>;

export const DICTIONARY_SOURCES = ['lexicon', 'ai_live', 'fallback'] as const;
export type DictionarySource = (typeof DICTIONARY_SOURCES)[number];

export const dictionaryLookupQuery = z
  .object({
    word: z.string().trim().min(1).max(80),
  })
  .strict();
export type DictionaryLookupQuery = z.infer<typeof dictionaryLookupQuery>;

export const dictionaryAudioHintOutput = z
  .object({
    us: z.string(),
    uk: z.string(),
  })
  .strict();
export type DictionaryAudioHint = z.infer<typeof dictionaryAudioHintOutput>;

export const dictionaryMeaningOutput = z
  .object({
    pos: z.string(),
    definition_vi: z.string(),
    example_en: z.string(),
    example_vi: z.string(),
  })
  .strict();
export type DictionaryMeaning = z.infer<typeof dictionaryMeaningOutput>;

export const dictionaryCollocationOutput = z
  .object({
    phrase: z.string(),
    meaning_vi: z.string(),
  })
  .strict();
export type DictionaryCollocation = z.infer<typeof dictionaryCollocationOutput>;

export const dictionaryConfusablePairOutput = z
  .object({
    other_word: z.string(),
    distinction_vi: z.string(),
  })
  .strict();
export type DictionaryConfusablePair = z.infer<typeof dictionaryConfusablePairOutput>;

export const dictionaryLookupOutput = z
  .object({
    word: z.string(),
    normalized: z.string(),
    ipa: z.string(),
    audio_hint: dictionaryAudioHintOutput,
    pos: z.string(),
    primary_meaning_vi: z.string(),
    meanings: z.array(dictionaryMeaningOutput).min(1),
    collocations: z.array(dictionaryCollocationOutput),
    word_family: z.array(z.string()),
    vietnamese_pitfall: z.string().nullable(),
    confusable_pair: dictionaryConfusablePairOutput.nullable(),
    source: z.enum(DICTIONARY_SOURCES),
  })
  .strict();
export type DictionaryLookupView = z.infer<typeof dictionaryLookupOutput>;

export const dictionaryBatchLookupInput = z
  .object({
    words: z.array(z.string().trim().min(1).max(80)).min(1).max(24),
  })
  .strict();
export type DictionaryBatchLookupInput = z.infer<typeof dictionaryBatchLookupInput>;

export const dictionaryBatchLookupOutput = z
  .object({
    items: z.record(z.string(), dictionaryLookupOutput),
  })
  .strict();
export type DictionaryBatchLookupView = z.infer<typeof dictionaryBatchLookupOutput>;

export const translateSelectionInput = z
  .object({
    text: z.string().trim().min(2).max(500),
    context_sentence: z.string().trim().max(600).optional(),
  })
  .strict();
export type TranslateSelectionInput = z.infer<typeof translateSelectionInput>;

export const translateSelectionKeyPhraseOutput = z
  .object({
    phrase: z.string(),
    meaning_vi: z.string(),
  })
  .strict();
export type TranslateSelectionKeyPhrase = z.infer<typeof translateSelectionKeyPhraseOutput>;

export const translateSelectionOutput = z
  .object({
    source_text: z.string(),
    translated_vi: z.string().min(1),
    key_phrases: z.array(translateSelectionKeyPhraseOutput),
    grammar_note_vi: z.string().nullable(),
    source: z.enum(['ai_live', 'fallback']),
  })
  .strict();
export type TranslateSelectionView = z.infer<typeof translateSelectionOutput>;

export const PHRASE_MODULE_GROUPS = [
  'collocations',
  'phrasal_verbs',
  'verb_patterns',
  'sentence_starters',
] as const;
export type PhraseModuleGroup = (typeof PHRASE_MODULE_GROUPS)[number];

export const STUDIO_CEFR_LEVELS = ['A2', 'B1', 'B2', 'C1'] as const;
export type StudioCefrLevel = (typeof STUDIO_CEFR_LEVELS)[number];

export const phraseContrastPairOutput = z
  .object({
    wrong_en: z.string(),
    right_en: z.string(),
    note_vi: z.string(),
  })
  .strict();
export type PhraseContrastPair = z.infer<typeof phraseContrastPairOutput>;

export const phraseItemOutput = z
  .object({
    id: z.string(),
    phrase_en: z.string(),
    meaning_vi: z.string(),
    ipa: z.string().nullable(),
    example_en: z.string(),
    example_vi: z.string(),
    vietnamese_trap_vi: z.string().nullable(),
  })
  .strict();
export type PhraseItem = z.infer<typeof phraseItemOutput>;

export const phrasePracticeQuestionOutput = z
  .object({
    id: z.string(),
    prompt_vi: z.string(),
    sentence_with_blank: z.string(),
    options: z.array(z.string()).min(2).max(4),
    correct_option: z.string(),
    explanation_vi: z.string(),
  })
  .strict();
export type PhrasePracticeQuestion = z.infer<typeof phrasePracticeQuestionOutput>;

export const phraseUsePromptOutput = z
  .object({
    prompt_vi: z.string(),
    target_phrases: z.array(z.string()).min(1),
    model_sentences: z.array(z.string()).min(1),
  })
  .strict();
export type PhraseUsePrompt = z.infer<typeof phraseUsePromptOutput>;

export const phraseLearnerSentenceSchema = z
  .object({
    phrase_en: z.string().trim().min(1).max(120),
    sentence_en: z.string().trim().min(3).max(400),
  })
  .strict();
export type PhraseLearnerSentence = z.infer<typeof phraseLearnerSentenceSchema>;

export const listPhraseModulesQuery = z
  .object({
    enrollment_id: id,
    group: z.enum(PHRASE_MODULE_GROUPS).optional(),
  })
  .strict();
export type ListPhraseModulesQuery = z.infer<typeof listPhraseModulesQuery>;

export const phraseModuleItemOutput = z
  .object({
    module_key: z.string(),
    group: z.enum(PHRASE_MODULE_GROUPS),
    group_label_vi: z.string(),
    title_vi: z.string(),
    subtitle_vi: z.string(),
    cefr_level: z.enum(STUDIO_CEFR_LEVELS),
    estimated_minutes: z.number().int().positive(),
    contrast_pair: phraseContrastPairOutput,
    rules_vi: z.array(z.string()).min(1),
    phrases: z.array(phraseItemOutput).min(5).max(8),
    practice_questions: z.array(phrasePracticeQuestionOutput).length(3),
    use_prompt: phraseUsePromptOutput,
    completed_steps: z.array(z.number().int().min(1).max(4)),
    practice_score_pct: z.number().int().min(0).max(100).nullable(),
    learner_sentences: z.array(phraseLearnerSentenceSchema),
    assigned_by_teacher_id: id.nullable(),
    assigned_at: instant.nullable(),
    assigned_note: z.string().nullable(),
    completed_at: instant.nullable(),
    updated_at: instant.nullable(),
  })
  .strict();
export type PhraseModuleItemView = z.infer<typeof phraseModuleItemOutput>;

export const phraseModuleGroupSummaryOutput = z
  .object({
    key: z.enum(PHRASE_MODULE_GROUPS),
    label_vi: z.string(),
    description_vi: z.string(),
    contrast_pair: phraseContrastPairOutput,
    completed_count: z.number().int().nonnegative(),
    total_count: z.number().int().positive(),
  })
  .strict();

export const phraseModulesListOutput = z
  .object({
    enrollment_id: id,
    groups: z.array(phraseModuleGroupSummaryOutput),
    items: z.array(phraseModuleItemOutput),
  })
  .strict();
export type PhraseModulesListView = z.infer<typeof phraseModulesListOutput>;

export const updatePhraseModuleProgressInput = z
  .object({
    enrollment_id: id,
    completed_steps: z.array(z.number().int().min(1).max(4)).max(4).optional(),
    practice_score_pct: z.number().int().min(0).max(100).nullable().optional(),
    learner_sentences: z.array(phraseLearnerSentenceSchema).max(10).optional(),
    mark_completed: z.boolean().optional(),
  })
  .strict();
export type UpdatePhraseModuleProgressInput = z.infer<typeof updatePhraseModuleProgressInput>;

export const assignPhraseModuleInput = z
  .object({
    enrollment_id: id,
    note: z
      .string()
      .trim()
      .max(500)
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
  })
  .strict();
export type AssignPhraseModuleInput = z.infer<typeof assignPhraseModuleInput>;

export const VIDEO_DRILL_MODES = [
  'dictation',
  'shadowing',
  'sentence_builder',
  'comprehension',
] as const;
export type VideoDrillMode = (typeof VIDEO_DRILL_MODES)[number];

export const videoDrillSegmentSchema = z
  .object({
    start_sec: z.number().min(0).max(3600),
    end_sec: z.number().min(0.5).max(3600),
    text_en: z.string().trim().min(2).max(500),
    text_vi: z.string().trim().min(2).max(500),
    focus_words: z.array(z.string().trim().min(1).max(60)).min(1).max(8),
  })
  .strict()
  .refine((v) => v.end_sec > v.start_sec, {
    path: ['end_sec'],
    message: 'end_sec must be greater than start_sec',
  });
export type VideoDrillSegment = z.infer<typeof videoDrillSegmentSchema>;

export const videoDrillQuestionSchema = z
  .object({
    id: z.string().trim().min(1).max(64),
    prompt_en: z.string().trim().min(4).max(400),
    prompt_vi: z.string().trim().min(4).max(400),
    options: z.array(z.string().trim().min(1).max(200)).min(2).max(4),
    correct_index: z.number().int().min(0).max(3),
    explanation_vi: z.string().trim().min(4).max(500),
  })
  .strict()
  .refine((v) => v.correct_index < v.options.length, {
    path: ['correct_index'],
    message: 'correct_index out of range',
  });
export type VideoDrillQuestion = z.infer<typeof videoDrillQuestionSchema>;

export const videoDrillModeProgressOutput = z
  .object({
    mode: z.enum(VIDEO_DRILL_MODES),
    completed_segments: z.number().int().nonnegative(),
    total_segments: z.number().int().positive(),
    best_score_pct: z.number().int().min(0).max(100).nullable(),
    last_segment_index: z.number().int().nonnegative(),
    attempts_count: z.number().int().nonnegative(),
    completed_at: instant.nullable(),
    updated_at: instant.nullable(),
  })
  .strict();
export type VideoDrillModeProgressView = z.infer<typeof videoDrillModeProgressOutput>;

export const videoDrillItemOutput = z
  .object({
    video_key: z.string(),
    title: z.string(),
    title_vi: z.string(),
    cefr_level: z.enum(STUDIO_CEFR_LEVELS),
    topic: z.string(),
    duration_seconds: z.number().int().positive(),
    speaker_accent: z.enum(['US', 'UK']),
    source_url: z.string().nullable(),
    is_teacher_assigned: z.boolean(),
    assigned_by_teacher_id: id.nullable(),
    lesson_id: id.nullable(),
    teacher_note: z.string().nullable(),
    segments: z.array(videoDrillSegmentSchema).min(1),
    questions: z.array(videoDrillQuestionSchema),
    progress_by_mode: z
      .object({
        dictation: videoDrillModeProgressOutput,
        shadowing: videoDrillModeProgressOutput,
        sentence_builder: videoDrillModeProgressOutput,
        comprehension: videoDrillModeProgressOutput,
      })
      .strict(),
  })
  .strict();
export type VideoDrillItemView = z.infer<typeof videoDrillItemOutput>;

export const listVideoDrillsQuery = z
  .object({
    enrollment_id: id,
    cefr_level: z.enum(STUDIO_CEFR_LEVELS).optional(),
  })
  .strict();
export type ListVideoDrillsQuery = z.infer<typeof listVideoDrillsQuery>;

export const videoDrillsListOutput = z
  .object({
    enrollment_id: id,
    items: z.array(videoDrillItemOutput),
  })
  .strict();
export type VideoDrillsListView = z.infer<typeof videoDrillsListOutput>;

export const updateVideoDrillProgressInput = z
  .object({
    enrollment_id: id,
    mode: z.enum(VIDEO_DRILL_MODES),
    completed_segments: z.number().int().min(0).max(200),
    total_segments: z.number().int().min(1).max(200).optional(),
    score_pct: z.number().int().min(0).max(100).nullable().optional(),
    last_segment_index: z.number().int().min(0).max(200).optional(),
  })
  .strict();
export type UpdateVideoDrillProgressInput = z.infer<typeof updateVideoDrillProgressInput>;

export const assignVideoDrillInput = z
  .object({
    enrollment_id: id,
    lesson_id: id.nullable().optional(),
    video_key: z
      .string()
      .trim()
      .min(2)
      .max(120)
      .regex(/^[a-zA-Z0-9_-]+$/)
      .optional(),
    title: z.string().trim().min(2).max(200),
    cefr_level: z.enum(STUDIO_CEFR_LEVELS),
    topic: z.string().trim().max(120).optional(),
    duration_seconds: z.number().int().min(10).max(1800).optional(),
    source_url: z
      .union([httpsPublicUrl, z.literal('')])
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    teacher_note: z
      .string()
      .trim()
      .max(500)
      .transform((value) => (value === '' ? null : value))
      .nullable()
      .optional(),
    segments: z.array(videoDrillSegmentSchema).min(1).max(40),
    questions: z.array(videoDrillQuestionSchema).max(10).default([]),
  })
  .strict();
export type AssignVideoDrillInput = z.infer<typeof assignVideoDrillInput>;

export const SENTENCE_DRILL_SOURCE_KINDS = [
  'lesson_error',
  'review_card',
  'goal',
  'starter',
] as const;
export type SentenceDrillSourceKind = (typeof SENTENCE_DRILL_SOURCE_KINDS)[number];

export const sentenceDrillsQuery = z
  .object({
    enrollment_id: id,
    limit: z.coerce.number().int().min(1).max(12).default(6),
  })
  .strict();
export type SentenceDrillsQuery = z.infer<typeof sentenceDrillsQuery>;

export const sentenceDrillItemOutput = z
  .object({
    id: z.string(),
    english: z.string(),
    vietnamese: z.string(),
    tokens: z.array(z.string()).min(3),
    focus_tag: z.string(),
    source_kind: z.enum(SENTENCE_DRILL_SOURCE_KINDS),
    source_label: z.string(),
    hint: z.string(),
  })
  .strict();
export type SentenceDrillItemView = z.infer<typeof sentenceDrillItemOutput>;

export const sentenceDrillsOutput = z
  .object({
    enrollment_id: id,
    items: z.array(sentenceDrillItemOutput),
  })
  .strict();
export type SentenceDrillsView = z.infer<typeof sentenceDrillsOutput>;

export const STUDY_ACTIVITY_KINDS = [
  'lesson',
  'assignment',
  'ai_practice',
  'review_log',
  'exam',
  'ai_conversation',
  'pce_evaluation',
  'assessment',
  'learning_plan',
  'goal_evidence',
] as const;
export type StudyActivityKind = (typeof STUDY_ACTIVITY_KINDS)[number];

const CALENDAR_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isRealCalendarDate(day: string): boolean {
  if (!CALENDAR_DATE_REGEX.test(day) || day.startsWith('0000')) return false;
  const parsed = Date.parse(`${day}T00:00:00Z`);
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === day;
}

export const studyActivitiesQuery = z
  .object({
    enrollment_id: id,
    date: z.string().regex(CALENDAR_DATE_REGEX).optional(),
    from: instant.optional(),
    to: instant.optional(),
    kind: z.enum(STUDY_ACTIVITY_KINDS).optional(),
    include_milestones: z
      .enum(['true', 'false'])
      .transform((value) => value === 'true')
      .optional(),
    limit: z.coerce.number().int().min(1).max(100).default(50),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.date && (value.from !== undefined || value.to !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['date'],
        message: 'date cannot be combined with from or to',
      });
    }
    if (value.date && !isRealCalendarDate(value.date)) {
      ctx.addIssue({
        code: 'custom',
        path: ['date'],
        message: 'date must be a valid calendar date (YYYY-MM-DD)',
      });
    }
    if ((value.from !== undefined) !== (value.to !== undefined)) {
      ctx.addIssue({
        code: 'custom',
        path: ['from'],
        message: 'Provide both from and to when filtering by range',
      });
    }
    if (value.from !== undefined && value.to !== undefined) {
      const fromMs = Date.parse(value.from);
      const toMs = Date.parse(value.to);
      if (!(toMs > fromMs)) {
        ctx.addIssue({
          code: 'custom',
          path: ['to'],
          message: 'to must be after from',
        });
      } else if (toMs - fromMs > 91 * 86_400_000) {
        ctx.addIssue({
          code: 'custom',
          path: ['to'],
          message: 'Date range cannot exceed 90 days',
        });
      }
    }
  });
export type StudyActivitiesQuery = z.infer<typeof studyActivitiesQuery>;

export const studyActivityCountsByKindOutput = z
  .object({
    lesson: z.number().int().nonnegative(),
    assignment: z.number().int().nonnegative(),
    ai_practice: z.number().int().nonnegative(),
    review_log: z.number().int().nonnegative(),
    exam: z.number().int().nonnegative(),
    ai_conversation: z.number().int().nonnegative(),
    pce_evaluation: z.number().int().nonnegative(),
    assessment: z.number().int().nonnegative(),
    learning_plan: z.number().int().nonnegative(),
    goal_evidence: z.number().int().nonnegative(),
  })
  .strict();
export type StudyActivityCountsByKind = z.infer<typeof studyActivityCountsByKindOutput>;

export const studyActivityItemOutput = z
  .object({
    id,
    kind: z.enum(STUDY_ACTIVITY_KINDS),
    entity_id: id,
    occurred_at: instant,
    title: z.string(),
    skill: z.enum(ALL_PRACTICE_SKILLS).nullable(),
    result_label: z.string().nullable(),
    score: z.number().nullable(),
    score_max: z.number().nullable(),
    unit_label: z.string().nullable(),
    status: z.string().nullable(),
  })
  .strict();
export type StudyActivityItemView = z.infer<typeof studyActivityItemOutput>;

export const studyActivitiesOutput = z
  .object({
    enrollment_id: id,
    date: z.string().nullable(),
    from: instant,
    to: instant,
    total_count: z.number().int().nonnegative(),
    counts_by_kind: studyActivityCountsByKindOutput,
    items: z.array(studyActivityItemOutput),
  })
  .strict();
export type StudyActivitiesView = z.infer<typeof studyActivitiesOutput>;

export const pushLessonVocabCardInput = z
  .object({
    prompt_front: text(500),
    answer_back: text(1000),
    example_sentence: z.string().trim().max(500).nullable().optional(),
    skill: z.enum(ALL_PRACTICE_SKILLS),
    category: z.enum(PRACTICE_ERROR_CATEGORIES),
    learning_plan_item_id: id.nullable().optional(),
  })
  .strict();
export type PushLessonVocabCardInput = z.infer<typeof pushLessonVocabCardInput>;

export const pushLessonVocabBatchInput = z
  .object({
    cards: z.array(pushLessonVocabCardInput).min(1).max(10),
  })
  .strict();
export type PushLessonVocabBatchInput = z.infer<typeof pushLessonVocabBatchInput>;

export const teacherVocabCardOutput = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    source_type: z.literal('teacher_pushed'),
    source_lesson_id: id,
    created_by: id,
    skill: z.enum(ALL_PRACTICE_SKILLS),
    category: z.enum(PRACTICE_ERROR_CATEGORIES),
    prompt_front: z.string(),
    answer_back: z.string(),
    example_sentence: z.string().nullable(),
    learning_plan_item_id: id.nullable(),
    leitner_box: z.number().int().min(1).max(5),
    due_at: instant,
    status: z.enum(REVIEW_CARD_STATUSES),
    version,
    created_at: instant,
  })
  .strict();
export type TeacherVocabCardView = z.infer<typeof teacherVocabCardOutput>;

export const lessonVocabListOutput = z
  .object({
    items: z.array(teacherVocabCardOutput),
  })
  .strict();
export type LessonVocabListView = z.infer<typeof lessonVocabListOutput>;

export const pushLessonVocabBatchOutput = z
  .object({
    created_count: z.number().int().nonnegative(),
    skipped_duplicate_count: z.number().int().nonnegative(),
    items: z.array(teacherVocabCardOutput),
  })
  .strict();
export type PushLessonVocabBatchView = z.infer<typeof pushLessonVocabBatchOutput>;

export const coachAskInput = z
  .object({
    enrollment_id: id,
    question: text(500),
    route_context: z.enum(COACH_ROUTE_CONTEXTS).default('other'),
    thread_id: id.optional(),
    entity_type: z.enum(COACH_ENTITY_TYPES).optional(),
    entity_id: id.optional(),
  })
  .strict();
export type CoachAskInput = z.infer<typeof coachAskInput>;

export const coachActionCardOutput = z
  .object({
    title: z.string(),
    badge: z.string(),
    detail: z.string(),
    primary_label: z.string(),
    primary_to: z.string(),
    secondary_label: z.string().nullable(),
    secondary_to: z.string().nullable(),
  })
  .strict();

export const coachAskOutput = z
  .object({
    id: z.string(),
    thread_id: id.optional(),
    question: z.string(),
    thought_summary: z.string(),
    answer: z.string(),
    provider_name: z.enum(AI_PROVIDERS_LIST),
    model_name: z.string(),
    action_card: coachActionCardOutput.nullable(),
    tool_results: z.array(coachToolResultOutputSchema).optional(),
  })
  .strict();
export type CoachAskView = z.infer<typeof coachAskOutput>;

export const coachThreadsQuery = z
  .object({
    enrollment_id: id,
  })
  .strict();
export type CoachThreadsQuery = z.infer<typeof coachThreadsQuery>;

export const createCoachThreadInput = z
  .object({
    enrollment_id: id,
    title: z.string().trim().max(120).optional(),
    route_context: z.enum(COACH_ROUTE_CONTEXTS).default('other'),
    entity_type: z.enum(COACH_ENTITY_TYPES).optional(),
    entity_id: id.optional(),
  })
  .strict();
export type CreateCoachThreadInput = z.infer<typeof createCoachThreadInput>;

export const coachThreadOutput = z
  .object({
    id,
    enrollment_id: id,
    title: z.string(),
    route_context: z.enum(COACH_ROUTE_CONTEXTS),
    entity_type: z.enum(COACH_ENTITY_TYPES).nullable(),
    entity_id: id.nullable(),
    message_count: z.number().int().nonnegative(),
    last_message_at: instant,
    created_at: instant,
  })
  .strict();
export type CoachThreadView = z.infer<typeof coachThreadOutput>;

export const coachThreadListOutput = z
  .object({
    items: z.array(coachThreadOutput),
  })
  .strict();

export const coachMessageOutput = z
  .object({
    id,
    thread_id: id,
    role: z.enum(['user', 'assistant']),
    content: z.string(),
    thought_summary: z.string().nullable(),
    action_card: coachActionCardOutput.nullable(),
    tool_results: z.array(coachToolResultOutputSchema).nullable(),
    provider_name: z.enum(AI_PROVIDERS_LIST).nullable(),
    model_name: z.string().nullable(),
    created_at: instant,
  })
  .strict();
export type CoachMessageView = z.infer<typeof coachMessageOutput>;

export const coachMessageListOutput = z
  .object({
    thread: coachThreadOutput,
    items: z.array(coachMessageOutput),
  })
  .strict();
