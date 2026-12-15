import { z } from 'zod';
import { id, instant, pageInput } from '../../bootstrap/input';
import { AI_PROVIDERS_LIST } from './ai.dto';
import { DIFFICULTY_BANDS } from './ai-practice.dto';

export const CONVERSATION_SCENARIOS = [
  'weakness_focus',
  'daily_life',
  'workplace',
  'ielts_speaking',
  'free_talk',
] as const;
export type ConversationScenarioKind = (typeof CONVERSATION_SCENARIOS)[number];

export const CONVERSATION_STATUSES = ['active', 'completed', 'abandoned'] as const;
export type ConversationStatus = (typeof CONVERSATION_STATUSES)[number];

export const CONVERSATION_INPUT_MODALITIES = [
  'voice_audio',
  'speech_recognition',
  'typed',
] as const;
export type ConversationInputModality = (typeof CONVERSATION_INPUT_MODALITIES)[number];

export const CONVERSATION_SPEAKERS = ['assistant', 'student'] as const;
export type ConversationSpeaker = (typeof CONVERSATION_SPEAKERS)[number];

export const CONVERSATION_ERROR_CATEGORIES = [
  'pronunciation',
  'grammar',
  'vocabulary',
  'fluency',
  'coherence',
] as const;
export type ConversationErrorCategory = (typeof CONVERSATION_ERROR_CATEGORIES)[number];

export const CONVERSATION_CEFR_SPEEDS = ['A2', 'B1', 'B2', 'C1'] as const;
export type ConversationCefrSpeed = (typeof CONVERSATION_CEFR_SPEEDS)[number];

export const createConversationInput = z
  .object({
    enrollment_id: id,
    scenario_kind: z.enum(CONVERSATION_SCENARIOS).default('weakness_focus'),
    difficulty_band: z.enum(DIFFICULTY_BANDS).default('core'),
    topic_hint: z.string().trim().max(200).optional(),
    cefr_speed: z.enum(CONVERSATION_CEFR_SPEEDS).optional(),
    role_description: z
      .string()
      .trim()
      .max(240)
      .transform((value) => (value === '' ? undefined : value))
      .optional(),
  })
  .strict();
export type CreateConversationInput = z.infer<typeof createConversationInput>;

export const listConversationsQuery = pageInput
  .extend({
    enrollment_id: id,
    status: z.enum(CONVERSATION_STATUSES).optional(),
  })
  .strict();
export type ListConversationsQuery = z.infer<typeof listConversationsQuery>;

export const sendConversationTurnInput = z
  .object({
    content_text: z.string().trim().min(1).max(2000),
    input_modality: z.enum(['speech_recognition', 'typed']).default('typed'),
  })
  .strict();
export type SendConversationTurnInput = z.infer<typeof sendConversationTurnInput>;

export const microCorrectionSchema = z
  .object({
    has_error: z.boolean(),
    category: z.enum(CONVERSATION_ERROR_CATEGORIES).nullable(),
    natural_version: z.string().nullable(),
    short_tip_vi: z.string().nullable(),
  })
  .strict();
export type MicroCorrectionPayload = z.infer<typeof microCorrectionSchema>;

export const conversationDebriefErrorSchema = z
  .object({
    category: z.enum(CONVERSATION_ERROR_CATEGORIES),
    learner_expression: z.string(),
    corrected_expression: z.string(),
    explanation: z.string(),
  })
  .strict();

export const conversationSummarySchema = z
  .object({
    estimated_score: z.number().min(0).max(100),
    scale_max: z.number().positive(),
    unit_label: z.string(),
    cefr_level: z.string(),
    overall_comment_vi: z.string(),
    strengths: z.array(z.string()),
    errors: z.array(conversationDebriefErrorSchema),
    takeaways: z.array(z.string()),
    next_focus_vi: z.string(),
    created_review_cards_count: z.number().int().min(0),
  })
  .strict();
export type ConversationSummaryPayload = z.infer<typeof conversationSummarySchema>;

export const conversationTurnOutput = z
  .object({
    id,
    conversation_id: id,
    turn_number: z.number().int().min(1),
    speaker: z.enum(CONVERSATION_SPEAKERS),
    content_text: z.string(),
    input_modality: z.enum(CONVERSATION_INPUT_MODALITIES).nullable(),
    micro_correction: microCorrectionSchema.nullable(),
    vietnamese_hint: z.string().nullable(),
    suggested_replies: z.array(z.string()),
    created_at: instant,
  })
  .strict();
export type ConversationTurnView = z.infer<typeof conversationTurnOutput>;

export const conversationViewOutput = z
  .object({
    id,
    enrollment_id: id,
    student_id: id,
    scenario_kind: z.enum(CONVERSATION_SCENARIOS),
    topic_title: z.string(),
    persona_name: z.string(),
    difficulty_band: z.enum(DIFFICULTY_BANDS),
    cefr_speed: z.enum(CONVERSATION_CEFR_SPEEDS).nullable().optional(),
    role_description: z.string().nullable().optional(),
    shared_with_teacher_at: instant.nullable().optional(),
    error_count: z.number().int().min(0).optional(),
    duration_seconds: z.number().int().min(0).optional(),
    target_phrases: z.array(z.string()),
    status: z.enum(CONVERSATION_STATUSES),
    turn_count: z.number().int().min(0),
    student_turn_count: z.number().int().min(0),
    max_student_turns: z.number().int().positive(),
    summary_payload: conversationSummarySchema.nullable(),
    provider_name: z.enum(AI_PROVIDERS_LIST),
    model_name: z.string(),
    version: z.number().int().positive(),
    created_at: instant,
    completed_at: instant.nullable(),
    turns: z.array(conversationTurnOutput),
  })
  .strict();
export type ConversationView = z.infer<typeof conversationViewOutput>;

export const conversationListOutput = z
  .object({
    items: z.array(conversationViewOutput),
    next_cursor: z.string().nullable(),
  })
  .strict();
export type ConversationListView = z.infer<typeof conversationListOutput>;

export const shareConversationWithTeacherOutput = conversationViewOutput
  .extend({
    synced_review_cards_count: z.number().int().min(0),
    already_shared: z.boolean(),
  })
  .strict();
export type ShareConversationWithTeacherView = z.infer<typeof shareConversationWithTeacherOutput>;

export const conversationAudioOutput = z
  .object({
    conversation_id: id,
    turn_id: id,
    mime_type: z.literal('audio/wav'),
    duration_seconds: z.number().nonnegative(),
    audio_base64: z.string().min(1),
  })
  .strict();
export type ConversationAudioView = z.infer<typeof conversationAudioOutput>;
