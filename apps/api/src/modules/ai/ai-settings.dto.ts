import { z } from 'zod';
import { instant } from '../../bootstrap/input';
import { isSafeOutboundHttpsUrl } from '../../shared/config/app-config';
import { AI_EXECUTION_MODES, AI_PROVIDERS_LIST } from './ai.dto';
import { AUDIO_MODES } from './ai-practice.dto';

export const AI_CONSENT_DEFAULTS = ['allowed', 'required'] as const;
export type AiConsentDefault = (typeof AI_CONSENT_DEFAULTS)[number];

export const AI_API_KEY_SOURCES = ['database', 'env', 'none'] as const;
export type AiApiKeySource = (typeof AI_API_KEY_SOURCES)[number];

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
    daily_user_limit: z.number().int(),
    learner_daily_limit: z.number().int(),
    max_input_chars: z.number().int(),
    max_audio_bytes: z.number().int(),
    audio_mode: z.enum(AUDIO_MODES),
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
    daily_user_limit: z.number().int(),
    learner_daily_limit: z.number().int(),
    max_input_chars: z.number().int(),
    max_audio_bytes: z.number().int(),
    audio_mode: z.enum(AUDIO_MODES),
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
    daily_user_limit: z.number().int().min(1).max(1000),
    learner_daily_limit: z.number().int().min(1).max(500),
    max_input_chars: z.number().int().min(500).max(50000),
    max_audio_bytes: z.number().int().min(102400).max(20971520),
    audio_mode: z.enum(AUDIO_MODES),
    consent_default: z.enum(AI_CONSENT_DEFAULTS),
    tts_model: nullableTrimmedTextInput(120),
    tts_voice: nullableTrimmedTextInput(60),
    tts_api_url: nullableHttpsUrlInput,
    timeout_ms: z.number().int().min(1000).max(60000),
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
    timeout_ms: z.number().int().min(1000).max(60000).optional(),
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
