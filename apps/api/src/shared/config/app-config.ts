import { z } from 'zod';

const booleanEnv = (fallback: 'true' | 'false') =>
  z
    .enum(['true', 'false'])
    .default(fallback)
    .transform((value) => value === 'true');

const emptyToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    schema,
  );

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(0).max(65535).default(3000),
    APP_HOST: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
    APP_ORIGIN: z
      .url()
      .refine((value) => new URL(value).protocol === 'https:', 'HTTPS origin required'),
    DATABASE_URL: z.string().startsWith('postgresql://'),
    CSRF_SECRET: z
      .string()
      .min(32)
      .refine((value) => !value.startsWith('REPLACE_'), 'Replace example secret'),
    MEETING_HOSTS: z.string().default('meet.google.com,zoom.us'),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(30).default(10),
    SESSION_HOURS: z.coerce.number().int().min(1).max(24).default(12),
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(2).default(0),

    BILLING_WEBHOOK_PROVIDER: z.enum(['vietqr_sepay', 'vietqr_sandbox']).default('vietqr_sandbox'),
    BILLING_BANK_BIN: z
      .string()
      .regex(/^\d{6}$/)
      .default('970422'),
    BILLING_BANK_ACCOUNT: z
      .string()
      .regex(/^[A-Z0-9]{6,24}$/)
      .default('0000123456789'),
    BILLING_BANK_ACCOUNT_NAME: z.string().trim().min(1).max(120).default('FLUENTDUO EDUCATION'),
    BILLING_WEBHOOK_SECRET: emptyToUndefined(
      z
        .string()
        .min(16)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example secret')
        .optional(),
    ),
    BILLING_ORDER_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),

    AI_ENABLED: booleanEnv('true'),
    AI_EXECUTION_MODE: z.enum(['fixture', 'live', 'disabled']).default('fixture'),
    AI_PROVIDER: z
      .enum(['deterministic_fixture', 'openai_compatible', 'gemini_rest'])
      .default('deterministic_fixture'),
    AI_API_URL: emptyToUndefined(
      z
        .url()
        .refine((value) => new URL(value).protocol === 'https:', 'HTTPS URL required')
        .optional(),
    ),
    AI_API_KEY: emptyToUndefined(
      z
        .string()
        .min(8)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example key')
        .optional(),
    ),
    AI_MODEL: z.string().trim().min(1).max(120).default('fluentduo-fixture-v1'),
    AI_DAILY_USER_LIMIT: z.coerce.number().int().min(1).max(1000).default(30),
    AI_LEARNER_DAILY_LIMIT: z.coerce.number().int().min(1).max(500).default(25),
    AI_MAX_INPUT_CHARS: z.coerce.number().int().min(500).max(50000).default(12000),
    AI_MAX_AUDIO_BYTES: z.coerce.number().int().min(102400).max(20971520).default(5242880),
    AI_AUDIO_MODE: z.enum(['browser_only', 'provider_audio']).default('browser_only'),
    AI_CONSENT_DEFAULT: z.enum(['allowed', 'required']).default('allowed'),
    AI_TTS_MODEL: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
    AI_TTS_VOICE: emptyToUndefined(z.string().trim().min(1).max(60).optional()),
    AI_TTS_API_URL: emptyToUndefined(
      z
        .url()
        .refine((value) => new URL(value).protocol === 'https:', 'HTTPS URL required')
        .optional(),
    ),
    AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(8000),
  })
  .superRefine((data, ctx) => {
    if (
      data.BILLING_WEBHOOK_PROVIDER === 'vietqr_sepay' &&
      (!data.BILLING_WEBHOOK_SECRET || data.BILLING_WEBHOOK_SECRET.trim().length < 16)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['BILLING_WEBHOOK_SECRET'],
        message: 'BILLING_WEBHOOK_SECRET is required when BILLING_WEBHOOK_PROVIDER=vietqr_sepay',
      });
    }
    if (
      data.AI_ENABLED &&
      data.AI_EXECUTION_MODE === 'live' &&
      data.AI_PROVIDER !== 'deterministic_fixture' &&
      !data.AI_API_KEY
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_API_KEY'],
        message: 'AI_API_KEY is required when AI_EXECUTION_MODE=live',
      });
    }
  });

export class AppConfig {
  readonly env: z.infer<typeof envSchema>;
  constructor(input: NodeJS.ProcessEnv = process.env) {
    const result = envSchema.safeParse(input);
    if (!result.success) {
      throw new Error(
        `Invalid configuration keys: ${result.error.issues.map((i) => i.path.join('.')).join(', ')}`,
      );
    }
    if (new URL(result.data.APP_ORIGIN).origin !== result.data.APP_ORIGIN) {
      throw new Error('APP_ORIGIN must be an origin without path/trailing slash');
    }
    if (
      result.data.NODE_ENV === 'production' &&
      (input.TRUST_PROXY_HOPS === undefined || input.TRUST_PROXY_HOPS.trim() === '')
    ) {
      throw new Error('TRUST_PROXY_HOPS must be set explicitly in production');
    }
    this.env = result.data;
  }
}
