import { z } from 'zod';
import { instant } from '../../bootstrap/input';
import { isSafeOutboundHttpsUrl } from '../../shared/config/app-config';
import { AI_EXECUTION_MODES, AI_PROVIDERS_LIST } from './ai.dto';
import { AUDIO_MODES } from './ai-practice.dto';

export const AI_CONSENT_DEFAULTS = ['allowed', 'required'] as const;
export type AiConsentDefault = (typeof AI_CONSENT_DEFAULTS)[number];

export const AI_API_KEY_SOURCES = ['database', 'env', 'none'] as const;
export type AiApiKeySource = (typeof AI_API_KEY_SOURCES)[number];

export const AI_REASONING_EFFORTS = ['minimal', 'low', 'medium', 'high'] as const;
export type AiReasoningEffort = (typeof AI_REASONING_EFFORTS)[number];

export const AI_AUDIO_PROVIDERS = ['disabled', 'openai_compatible', 'gemini_rest'] as const;
export type AiAudioProvider = (typeof AI_AUDIO_PROVIDERS)[number];

const apiKeyInputSchema = z
  .string()
  .trim()
  .min(8)
  .max(512)
  .refine((value) => !value.startsWith('REPLACE_'), 'Replace example key');

const nullableHttpsUrlInput = z
  .string()
  .max(500)
  .nullable()
  .transform((value) => {
    if (value === null) return null;
    const trimmed = value.trim();
    return trimmed === '' ? null : trimmed;
  })
  .refine(
    (value) => value === null || isSafeOutboundHttpsUrl(value),
    'Safe public HTTPS URL without credentials required',
  );

const nullableTrimmedTextInput = (max: number) =>
  z
    .string()
    .max(max)
    .nullable()
    .transform((value) => {
      if (value === null) return null;
      const trimmed = value.trim();
      return trimmed === '' ? null : trimmed;
    });

export const aiSettingsDefaultsOutput = z
  .object({
    ai_enabled: z.boolean(),
    execution_mode: z.enum(AI_EXECUTION_MODES),
    provider: z.enum(AI_PROVIDERS_LIST),
    api_url: z.string().nullable(),
    model: z.string(),
    fallback_model: z.string().nullable(),
    reasoning_effort: z.enum(AI_REASONING_EFFORTS),
    daily_user_limit: z.number().int(),
    learner_daily_limit: z.number().int(),
    max_input_chars: z.number().int(),
    max_audio_bytes: z.number().int(),
    audio_mode: z.enum(AUDIO_MODES),
    audio_provider: z.enum(AI_AUDIO_PROVIDERS),
    audio_api_url: z.string().nullable(),
    audio_model: z.string().nullable(),
    audio_tts_model: z.string().nullable(),
    consent_default: z.enum(AI_CONSENT_DEFAULTS),
    tts_model: z.string().nullable(),
    tts_voice: z.string().nullable(),
    tts_api_url: z.string().nullable(),
    timeout_ms: z.number().int(),
  })
  .strict();
export type AiSettingsDefaultsView = z.infer<typeof aiSettingsDefaultsOutput>;

export const aiSettingsOutput = z
  .object({
    ai_enabled: z.boolean(),
    execution_mode: z.enum(AI_EXECUTION_MODES),
    provider: z.enum(AI_PROVIDERS_LIST),
    api_url: z.string().nullable(),
    model: z.string(),
    fallback_model: z.string().nullable(),
    reasoning_effort: z.enum(AI_REASONING_EFFORTS),
    daily_user_limit: z.number().int(),
    learner_daily_limit: z.number().int(),
    max_input_chars: z.number().int(),
    max_audio_bytes: z.number().int(),
    audio_mode: z.enum(AUDIO_MODES),
    audio_provider: z.enum(AI_AUDIO_PROVIDERS),
    audio_api_url: z.string().nullable(),
    audio_model: z.string().nullable(),
    audio_tts_model: z.string().nullable(),
    audio_api_key_configured: z.boolean(),
    audio_api_key_source: z.enum(AI_API_KEY_SOURCES),
    audio_api_key_hint: z.string().nullable(),
    audio_api_key_unreadable: z.boolean(),
    consent_default: z.enum(AI_CONSENT_DEFAULTS),
    tts_model: z.string().nullable(),
    tts_voice: z.string().nullable(),
    tts_api_url: z.string().nullable(),
    timeout_ms: z.number().int(),
    has_overrides: z.boolean(),
    api_key_configured: z.boolean(),
    api_key_source: z.enum(AI_API_KEY_SOURCES),
    api_key_hint: z.string().nullable(),
    api_key_unreadable: z.boolean(),
    version: z.number().int().nonnegative(),
    updated_at: instant.nullable(),
    updated_by_name: z.string().nullable(),
    defaults: aiSettingsDefaultsOutput,
  })
  .strict();
export type AiSettingsView = z.infer<typeof aiSettingsOutput>;

export const updateAiSettingsInput = z
  .object({
    version: z.number().int().min(0).max(2147483647),
    ai_enabled: z.boolean(),
    execution_mode: z.enum(AI_EXECUTION_MODES),
    provider: z.enum(AI_PROVIDERS_LIST),
    api_url: nullableHttpsUrlInput,
    api_key: apiKeyInputSchema.optional(),
    clear_api_key: z.boolean().optional(),
    model: z.string().trim().min(1).max(120),
    fallback_model: nullableTrimmedTextInput(120).optional(),
    reasoning_effort: z.enum(AI_REASONING_EFFORTS).optional(),
    daily_user_limit: z.number().int().min(1).max(1000),
    learner_daily_limit: z.number().int().min(1).max(500),
    max_input_chars: z.number().int().min(500).max(50000),
    max_audio_bytes: z.number().int().min(102400).max(20971520),
    audio_mode: z.enum(AUDIO_MODES),
    audio_provider: z.enum(AI_AUDIO_PROVIDERS).optional(),
    audio_api_url: nullableHttpsUrlInput.optional(),
    audio_model: nullableTrimmedTextInput(120).optional(),
    audio_tts_model: nullableTrimmedTextInput(120).optional(),
    audio_api_key: apiKeyInputSchema.optional(),
    clear_audio_api_key: z.boolean().optional(),
    consent_default: z.enum(AI_CONSENT_DEFAULTS),
    tts_model: nullableTrimmedTextInput(120),
    tts_voice: nullableTrimmedTextInput(60),
    tts_api_url: nullableHttpsUrlInput,
    timeout_ms: z.number().int().min(1000).max(120000),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.api_key !== undefined && value.clear_api_key === true) {
      ctx.addIssue({
        code: 'custom',
        path: ['clear_api_key'],
        message: 'Cannot set api_key and clear_api_key at the same time',
      });
    }
    if (value.audio_api_key !== undefined && value.clear_audio_api_key === true) {
      ctx.addIssue({
        code: 'custom',
        path: ['clear_audio_api_key'],
        message: 'Cannot set audio_api_key and clear_audio_api_key at the same time',
      });
    }
  });
export type UpdateAiSettingsInput = z.infer<typeof updateAiSettingsInput>;

export const resetAiSettingsInput = z
  .object({
    version: z.number().int().min(0).max(2147483647),
  })
  .strict();
export type ResetAiSettingsInput = z.infer<typeof resetAiSettingsInput>;

export const testAiSettingsInput = z
  .object({
    execution_mode: z.enum(AI_EXECUTION_MODES).optional(),
    provider: z.enum(AI_PROVIDERS_LIST).optional(),
    api_url: nullableHttpsUrlInput.optional(),
    api_key: apiKeyInputSchema.optional(),
    model: z.string().trim().min(1).max(120).optional(),
    reasoning_effort: z.enum(AI_REASONING_EFFORTS).optional(),
    timeout_ms: z.number().int().min(1000).max(120000).optional(),
  })
  .strict();
export type TestAiSettingsInput = z.infer<typeof testAiSettingsInput>;

export const testAiSettingsOutput = z
  .object({
    ok: z.boolean(),
    provider: z.enum(AI_PROVIDERS_LIST),
    model: z.string(),
    latency_ms: z.number().int().nonnegative(),
    message: z.string(),
    error_code: z.string().nullable(),
  })
  .strict();
export type TestAiSettingsView = z.infer<typeof testAiSettingsOutput>;
