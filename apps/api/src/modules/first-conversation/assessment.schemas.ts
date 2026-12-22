import { z } from 'zod';
import { id, version } from '../../bootstrap/input';
import {
  AI_PLACEMENT_V1_BLUEPRINT_ID,
  AI_PLACEMENT_V2_BLUEPRINT_ID,
  aiEvaluationResultSchema,
  aiExamViewSchema,
  aiFlaggedSchema,
  aiResponsesSchema,
  aiWritingDraftsSchema,
  aiWritingDraftsViewSchema,
} from './ai-assessment.types';

export const quickCheckBlueprintIds = [
  'quick-check-v1',
  'quick-check-v2',
  'quick-check-v3',
  'quick-check-v4',
  'quick-check-v5',
  'quick-check-v6',
] as const;
export const quickCheckBlueprint = z.enum(quickCheckBlueprintIds);
export type QuickCheckBlueprint = z.infer<typeof quickCheckBlueprint>;

export const assessmentBlueprintIds = [
  ...quickCheckBlueprintIds,
  'deep-placement-v1',
  AI_PLACEMENT_V1_BLUEPRINT_ID,
  AI_PLACEMENT_V2_BLUEPRINT_ID,
] as const;
export const assessmentBlueprint = z.enum(assessmentBlueprintIds);
export type AssessmentBlueprint = z.infer<typeof assessmentBlueprint>;

const option = z.enum(['a', 'b', 'c']);
const allAnswers = z.strictObject({
  purpose: option,
  category: option,
  time: option,
  preparation: option,
});
export const listeningAnswers = allAnswers.partial();
export const listeningQuestionIds = allAnswers.keyof();
const listeningIds = listeningQuestionIds;

const deepQuestionIdPattern = /^[a-z0-9_-]{2,40}$/;
export const deepOptionKey = z.enum(['a', 'b', 'c', 'd']);
export const deepQuestionId = z.string().regex(deepQuestionIdPattern);
export const deepResponses = z.record(z.string(), deepOptionKey).refine(
  (value) => {
    const keys = Object.keys(value);
    return keys.length <= 40 && keys.every((key) => deepQuestionIdPattern.test(key));
  },
  { message: 'Invalid deep assessment responses' },
);
export const deepFlagged = z.array(deepQuestionId).max(40);
export const deepElapsedSeconds = z.number().int().min(0).max(7200);

export const assessmentInput = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('start'),
    mode: z.enum(['ai_unique', 'deep', 'quick']).optional(),
  }),
  z.strictObject({ action: z.literal('save_listening'), version, answers: listeningAnswers }),
  z.strictObject({ action: z.literal('submit_listening'), version, answers: allAnswers }),
  z.strictObject({
    action: z.literal('save_responses'),
    version,
    responses: deepResponses,
    flagged: deepFlagged.optional(),
  }),
  z.strictObject({
    action: z.literal('submit_assessment'),
    version,
    responses: deepResponses,
    elapsed_seconds: deepElapsedSeconds.optional(),
  }),
  z.strictObject({
    action: z.literal('save_ai_draft'),
    version,
    responses: aiResponsesSchema,
    writing_draft: z.string().max(4000).optional(),
    writing_drafts: aiWritingDraftsSchema.optional(),
    flagged: aiFlaggedSchema.optional(),
  }),
  z.strictObject({
    action: z.literal('submit_ai_assessment'),
    version,
    responses: aiResponsesSchema,
    writing_draft: z.string().max(4000).optional(),
    writing_drafts: aiWritingDraftsSchema.optional(),
    elapsed_seconds: deepElapsedSeconds.optional(),
  }),
  z.strictObject({
    action: z.literal('retry_ai_grading'),
    version,
  }),
  z.strictObject({
    action: z.literal('set_consent'),
    version,
    allowed: z.literal(true),
    mode: z.enum(['live', 'fixture']),
  }),
  z.strictObject({ action: z.literal('revoke_consent') }),
]);

export const assessmentAudioQuery = z.strictObject({
  version: z.coerce.number().int().min(1).max(2147483647),
});

export const assessmentReadQuery = z.strictObject({
  enrollment_id: id.optional(),
});

export const listeningResult = z.strictObject({
  gist: z.number().int().min(0).max(2),
  details: z.number().int().min(0).max(2),
});

export const speakingCriterion = z.enum(['task', 'organization', 'intelligibility']);
const signal = z.enum(['observed', 'needs_practice', 'insufficient']);
export const speakingResult = z.strictObject({
  source: z.enum(['ai', 'fixture']),
  rubric_version: z.literal('quick-speaking-v1'),
  criteria: z.strictObject({ task: signal, organization: signal, intelligibility: signal }),
});
export const assessmentMode = z.enum([
  'context',
  'listening',
  'listening_speaking',
  'deep_diagnostic',
  'deep_diagnostic_speaking',
  'ai_placement',
  'ai_placement_speaking',
]);
export const speakingStatus = z.enum([
  'not_started',
  'queued',
  'grading',
  'scored',
  'insufficient',
  'failed',
]);

const deepPartNumberSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
  z.literal(6),
  z.literal(7),
]);
const deepSkillSchema = z.enum(['listening', 'reading']);
const deepCefrLevelSchema = z.enum(['A1', 'A2', 'B1', 'B2', 'C1']);

const deepPartDiagnosticSchema = z.strictObject({
  part: deepPartNumberSchema,
  skill: deepSkillSchema,
  label: z.string(),
  correct: z.number().int().min(0),
  total: z.number().int().min(0),
  percent: z.number().int().min(0).max(100),
});

const deepCefrDiagnosticSchema = z.strictObject({
  band: z.enum(['A1_A2', 'B1', 'B2', 'C1']),
  correct: z.number().int().min(0),
  total: z.number().int().min(0),
  percent: z.number().int().min(0).max(100),
});

export const deepDiagnosticResultSchema = z.strictObject({
  bank_version: z.literal('deep-v1'),
  total_correct: z.number().int().min(0),
  total_questions: z.number().int().min(0),
  total_percent: z.number().int().min(0).max(100),
  listening_correct: z.number().int().min(0),
  listening_total: z.number().int().min(0),
  reading_correct: z.number().int().min(0),
  reading_total: z.number().int().min(0),
  indicative_band: deepCefrLevelSchema,
  evidence_disclaimer: z.literal('preliminary_pending_teacher_confirmation'),
  elapsed_seconds: z.number().int().min(0).max(7200),
  part_breakdown: z.array(deepPartDiagnosticSchema),
  cefr_breakdown: z.array(deepCefrDiagnosticSchema),
  strengths: z.array(deepPartNumberSchema),
  priority_gaps: z.array(deepPartNumberSchema),
});

const deepPassageBlockSchema = z.strictObject({
  label: z.string(),
  heading: z.string().optional(),
  body: z.string(),
});

const deepPartMetaViewSchema = z.strictObject({
  part: deepPartNumberSchema,
  skill: deepSkillSchema,
  title: z.string(),
  instruction: z.string(),
  question_count: z.number().int().min(0),
});

const deepGroupViewSchema = z.strictObject({
  group_id: z.string(),
  part: deepPartNumberSchema,
  skill: deepSkillSchema,
  title: z.string(),
  audio_path: z.string().optional(),
  image_path: z.string().optional(),
  image_alt: z.string().optional(),
  passages: z.array(deepPassageBlockSchema).optional(),
  transcript_en: z.string().optional(),
  translation_vi: z.string().optional(),
});

const deepQuestionOptionViewSchema = z.strictObject({
  key: deepOptionKey,
  text: z.string(),
});

const deepQuestionReviewViewSchema = z.strictObject({
  user_answer: deepOptionKey.nullable(),
  correct_answer: deepOptionKey,
  is_correct: z.boolean(),
  explanation_vi: z.string(),
  spoken_prompt_en: z.string().optional(),
});

const deepQuestionViewSchema = z.strictObject({
  id: z.string(),
  order_index: z.number().int().min(1),
  part: deepPartNumberSchema,
  skill: deepSkillSchema,
  group_id: z.string(),
  cefr: deepCefrLevelSchema,
  prompt: z.string(),
  audio_only_options: z.boolean(),
  options: z.array(deepQuestionOptionViewSchema),
  review: deepQuestionReviewViewSchema.optional(),
});

export const deepExamViewSchema = z.strictObject({
  bank_version: z.literal('deep-v1'),
  recommended_minutes: z.number().int().min(1),
  total_questions: z.number().int().min(1),
  parts: z.array(deepPartMetaViewSchema),
  groups: z.array(deepGroupViewSchema),
  questions: z.array(deepQuestionViewSchema),
});

export const legacyListeningSchema = z.strictObject({
  audio_path: z.string(),
  questions: z.array(
    z.strictObject({
      id: listeningIds,
      title: z.string(),
      options: z.strictObject({ a: z.string(), b: z.string(), c: z.string() }),
    }),
  ),
});

const assessmentSession = z.strictObject({
  version,
  evidence_revision: z.number().int().nonnegative(),
  listening_answers: listeningAnswers,
  listening_result: listeningResult.nullable(),
  responses: z.record(z.string(), deepOptionKey),
  flagged_questions: z.array(z.string()),
  diagnostic_result: deepDiagnosticResultSchema.nullable(),
  writing_draft: z.string(),
  writing_drafts: aiWritingDraftsViewSchema,
  ai_evaluation: aiEvaluationResultSchema.nullable(),
  started_at: z.string().nullable(),
  submitted_at: z.string().nullable(),
  consent: z.boolean(),
  consent_matches_mode: z.boolean(),
  speaking_status: speakingStatus,
  speaking_result: speakingResult.nullable(),
  can_upload: z.boolean(),
});

export const assessmentOutput = z.strictObject({
  mode: z.enum(['ai_unique', 'deep', 'legacy_quick']),
  onboarding_step: z.enum(['portrait', 'proposal', 'completed']),
  onboarding_version: version,
  blueprint: assessmentBlueprint,
  ai_assessment_available: z.boolean(),
  attempt_id: z.uuid().optional(),
  exam_source: z.enum(['ai', 'bank']).optional(),
  form_version: z.string().optional(),
  grading_state: z.enum(['pending', 'running', 'retryable', 'scored', 'not_applicable']).optional(),
  writing_state: z.enum(['not_attempted', 'insufficient', 'pending_ai_retry', 'scored']).optional(),
  speaking_mode: z.enum(['live', 'fixture', 'unavailable']),
  listening: legacyListeningSchema.nullable(),
  deep_exam: deepExamViewSchema.nullable(),
  ai_exam: aiExamViewSchema.nullable(),
  speaking_prompt: z.string(),
  session: assessmentSession.nullable(),
});

export type AssessmentInput = z.infer<typeof assessmentInput>;
export type AssessmentOutput = z.infer<typeof assessmentOutput>;
export type LegacyListening = z.infer<typeof legacyListeningSchema>;
export type ListeningAnswers = z.infer<typeof listeningAnswers>;
export type ListeningResult = z.infer<typeof listeningResult>;
export type SpeakingResult = z.infer<typeof speakingResult>;
export type SpeakingStatus = z.infer<typeof speakingStatus>;
export type AssessmentMode = z.infer<typeof assessmentMode>;
