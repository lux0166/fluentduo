import { publicPlacement, invitedPlacement, livePlacementCanary } from './placement-canary';
import { z } from 'zod';

const studentIds = z
  .string()
  .default('')
  .transform((value) =>
    value
      .split(',')
      .map((id) => id.trim())
      .filter(Boolean),
  )
  .pipe(z.array(z.uuid()));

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

export function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname
    .replace(/^\[|\]$/g, '')
    .trim()
    .toLowerCase();
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '::1' ||
    host === '::' ||
    host === '0.0.0.0'
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }
  if (
    /^(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]|ff[0-9a-f]{2}):/i.test(host) ||
    host.startsWith('::ffff:')
  ) {
    const mapped = host.startsWith('::ffff:') ? host.slice(7) : '';
    if (!mapped) return true;
    const mappedV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(mapped);
    if (mappedV4) return isPrivateOrLocalHostname(mapped);
    const mappedHex = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(mapped);
    if (mappedHex) {
      const hi = parseInt(mappedHex[1] ?? '0', 16);
      const lo = parseInt(mappedHex[2] ?? '0', 16);
      return isPrivateOrLocalHostname(
        `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`,
      );
    }
    return true;
  }
  return false;
}

export function isSafeOutboundHttpsUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    if (isPrivateOrLocalHostname(parsed.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

export const OPENROUTER_HTTP_REFERER = 'https://www.fluentduo.tech';
export const OPENROUTER_X_TITLE = 'FluentDuo';

export function isOpenRouterUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === 'openrouter.ai' || host.endsWith('.openrouter.ai');
  } catch {
    return false;
  }
}

export function isNvidiaNimUrl(value: string | null | undefined): boolean {
  if (!value) return false;
  try {
    const host = new URL(value).hostname.toLowerCase();
    return host === 'integrate.api.nvidia.com' || host.endsWith('.api.nvidia.com');
  } catch {
    return false;
  }
}

export function isUnsupportedChatTemplateKwargsError(errorText: string): boolean {
  return /chat_template_kwargs|enable_thinking|extra_body|unknown.*param/i.test(errorText);
}

export const SANDBOX_WEBHOOK_FALLBACK_SECRET = 'fluentduo-sandbox-webhook-secret';
export const SANDBOX_CLASSROOM_WEBHOOK_SECRET = 'fluentduo-sandbox-classroom-webhook-secret';
export const SANDBOX_BILLING_BANK_BIN = '970422';
export const SANDBOX_BILLING_BANK_ACCOUNT = '0000123456789';
export const SANDBOX_BILLING_BANK_ACCOUNT_NAME = 'FLUENTDUO EDUCATION';

const r2EnvShape = {
  R2_STORAGE_MODE: z.enum(['disabled', 'local', 'r2']).default('disabled'),
  R2_ENDPOINT: emptyToUndefined(
    z
      .url()
      .refine(isSafeOutboundHttpsUrl, 'Safe public HTTPS URL without credentials required')
      .optional(),
  ),
  R2_BUCKET: emptyToUndefined(z.string().trim().min(1).max(128).optional()),
  R2_ACCESS_KEY_ID: emptyToUndefined(
    z
      .string()
      .trim()
      .min(1)
      .max(256)
      .refine((value) => !value.startsWith('REPLACE_'), 'Replace example access key id')
      .optional(),
  ),
  R2_SECRET_ACCESS_KEY: emptyToUndefined(
    z
      .string()
      .trim()
      .min(1)
      .max(512)
      .refine((value) => !value.startsWith('REPLACE_'), 'Replace example secret access key')
      .optional(),
  ),
  R2_REGION: z.string().trim().min(1).max(64).default('auto'),
  R2_KEY_PREFIX: z
    .string()
    .trim()
    .max(128)
    .regex(/^[a-z0-9._/-]*$/i, 'R2_KEY_PREFIX may only contain safe path characters')
    .default('fluentduo'),
  R2_LOCAL_DIR: emptyToUndefined(z.string().trim().min(1).max(500).optional()),
  R2_MAX_UPLOAD_BYTES: z.coerce
    .number()
    .int()
    .min(1024)
    .max(50 * 1024 * 1024)
    .default(10 * 1024 * 1024),
  R2_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
};
const r2EnvSchema = z.object(r2EnvShape);
export type R2StorageEnv = z.infer<typeof r2EnvSchema>;

function validateR2StorageEnv(data: R2StorageEnv, ctx: z.RefinementCtx): void {
  if (data.R2_STORAGE_MODE === 'local' && !data.R2_LOCAL_DIR) {
    ctx.addIssue({
      code: 'custom',
      path: ['R2_LOCAL_DIR'],
      message: 'R2_LOCAL_DIR is required when R2_STORAGE_MODE=local',
    });
  }
  if (data.R2_STORAGE_MODE === 'r2') {
    for (const key of [
      'R2_ENDPOINT',
      'R2_BUCKET',
      'R2_ACCESS_KEY_ID',
      'R2_SECRET_ACCESS_KEY',
    ] as const) {
      if (!data[key]) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: 'Cloudflare R2 credentials and bucket are required when R2_STORAGE_MODE=r2',
        });
      }
    }
  }
}

export function parseR2StorageEnv(input: NodeJS.ProcessEnv): R2StorageEnv {
  const result = r2EnvSchema.superRefine(validateR2StorageEnv).safeParse(input);
  if (!result.success) {
    throw new Error(
      `Invalid configuration keys: ${result.error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    );
  }
  return result.data;
}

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

    BILLING_COLLECTION_ENABLED: emptyToUndefined(booleanEnv('true')),
    BILLING_WEBHOOK_PROVIDER: z.enum(['vietqr_sepay', 'vietqr_sandbox']).default('vietqr_sandbox'),
    BILLING_BANK_BIN: emptyToUndefined(
      z
        .string()
        .trim()
        .regex(/^\d{6}$/)
        .optional(),
    ),
    BILLING_BANK_ACCOUNT: emptyToUndefined(
      z
        .string()
        .trim()
        .regex(/^[A-Z0-9]{6,24}$/)
        .optional(),
    ),
    BILLING_BANK_ACCOUNT_NAME: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
    BILLING_WEBHOOK_SECRET: emptyToUndefined(
      z
        .string()
        .min(16)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example secret')
        .optional(),
    ),
    BILLING_ORDER_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
    BILLING_WORKER_INTERVAL_MS: z.coerce.number().int().min(0).max(3600000).default(60000),
    REFERRAL_REWARD_VND: z.coerce.number().int().min(1000).max(50000000).default(100000),
    REFERRAL_MIN_ORDER_VND: z.coerce.number().int().min(0).max(500000000).default(200000),
    REFERRAL_VALID_DAYS: z.coerce.number().int().min(1).max(3650).default(90),
    VNPAY_TMN_CODE: emptyToUndefined(z.string().trim().min(1).max(64).optional()),
    VNPAY_HASH_SECRET: emptyToUndefined(z.string().trim().min(16).optional()),
    VNPAY_RETURN_URL: emptyToUndefined(z.url().optional()),
    MOMO_PARTNER_CODE: emptyToUndefined(z.string().trim().min(1).max(64).optional()),
    MOMO_ACCESS_KEY: emptyToUndefined(z.string().trim().min(1).max(128).optional()),
    MOMO_SECRET_KEY: emptyToUndefined(z.string().trim().min(16).optional()),
    MOMO_REDIRECT_URL: emptyToUndefined(z.url().optional()),
    STRIPE_SECRET_KEY: emptyToUndefined(z.string().trim().min(1).max(256).optional()),
    STRIPE_WEBHOOK_SECRET: emptyToUndefined(z.string().trim().min(16).optional()),
    STRIPE_SUCCESS_URL: emptyToUndefined(z.url().optional()),

    FIRST_CONVERSATION_ENABLED: booleanEnv('false'),
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: booleanEnv('false'),
    PLACEMENT_PUBLIC_ENABLED: booleanEnv('false'),
    PLACEMENT_QWEN_FALLBACK_ENABLED: booleanEnv('false'),
    PLACEMENT_INVITED_ENABLED: booleanEnv('false'),
    PLACEMENT_TEACHER_IDS: studentIds,
    PLACEMENT_PILOT_ENABLED: booleanEnv('false'),
    PLACEMENT_CANARY_TEACHER_ID: emptyToUndefined(z.uuid().optional()),
    PLACEMENT_ISOLATED_QA: booleanEnv('false'),
    PLACEMENT_BANK_SHA256: emptyToUndefined(
      z
        .string()
        .regex(/^[a-f0-9]{64}$/)
        .optional(),
    ),
    PLACEMENT_WORKER_ENABLED: booleanEnv('false'),
    PLACEMENT_EVIDENCE_ENABLED: booleanEnv('false'),
    PLACEMENT_RATERS_LIVE: booleanEnv('false'),
    PLACEMENT_DUAL_WRITING_ENABLED: booleanEnv('false'),
    PLACEMENT_WRITING_LIVE: booleanEnv('false'),
    PLACEMENT_WRITING_MODEL: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
    PLACEMENT_RATER_A_URL: emptyToUndefined(
      z.url().refine(isSafeOutboundHttpsUrl, 'Safe public HTTPS URL required').optional(),
    ),
    PLACEMENT_RATER_A_MODEL: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
    PLACEMENT_RATER_A_KEY: emptyToUndefined(z.string().min(8).optional()),
    PLACEMENT_RATER_B_URL: emptyToUndefined(
      z.url().refine(isSafeOutboundHttpsUrl, 'Safe public HTTPS URL required').optional(),
    ),
    PLACEMENT_RATER_B_MODEL: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
    PLACEMENT_RATER_B_KEY: emptyToUndefined(z.string().min(8).optional()),
    PLACEMENT_STUDENT_IDS: studentIds,
    PLACEMENT_CHALLENGE_STUDENT_IDS: studentIds,
    ASSESSMENT_RAG_MODE: z
      .enum(['off', 'replay', 'qa_shadow', 'teacher_preview', 'live'])
      .default('off'),
    ASSESSMENT_RAG_EXAMPLES: booleanEnv('false'),
    ASSESSMENT_RAG_SCOPE_ID: z.string().trim().min(1).max(64).default('qa'),
    ASSESSMENT_RAG_SOURCE_VERSION: emptyToUndefined(z.string().trim().min(1).max(64).optional()),
    ASSESSMENT_RAG_MODEL_A: emptyToUndefined(z.string().trim().min(1).max(128).optional()),
    ASSESSMENT_RAG_MODEL_B: emptyToUndefined(z.string().trim().min(1).max(128).optional()),
    ASSESSMENT_RAG_QA_TEACHER_IDS: studentIds,
    ASSESSMENT_RAG_QA_STUDENT_IDS: studentIds,
    ASSESSMENT_RAG_REVIEWER_IDS: studentIds,
    ASSESSMENT_RAG_RETRIEVAL_TIMEOUT_MS: z.coerce.number().int().min(50).max(5000).default(300),
    ASSESSMENT_RAG_RUN_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(60000),
    ASSESSMENT_RAG_MAX_RUNS_PER_BATCH: z.coerce.number().int().min(1).max(500).default(20),
    ASSESSMENT_RAG_MAX_TOKENS_PER_BATCH: z.coerce
      .number()
      .int()
      .min(1000)
      .max(2000000)
      .default(100000),
    FIRST_PURCHASE_COURSE_ID: emptyToUndefined(z.uuid().optional()),
    SIGNUP_EMAIL_TRANSPORT: z.enum(['disabled', 'resend', 'local']).default('disabled'),
    SIGNUP_EMAIL_FROM: emptyToUndefined(z.email().max(254).optional()),
    SIGNUP_EMAIL_API_KEY: emptyToUndefined(z.string().trim().min(8).optional()),
    SIGNUP_EMAIL_LOCAL_DIR: emptyToUndefined(z.string().trim().min(1).optional()),
    AI_ENABLED: booleanEnv('true'),
    AI_EXECUTION_MODE: z.enum(['fixture', 'live', 'disabled']).default('fixture'),
    AI_PROVIDER: z
      .enum(['deterministic_fixture', 'openai_compatible', 'gemini_rest'])
      .default('deterministic_fixture'),
    AI_API_URL: emptyToUndefined(
      z
        .url()
        .refine(isSafeOutboundHttpsUrl, 'Safe public HTTPS URL without credentials required')
        .optional(),
    ),
    AI_API_KEY: emptyToUndefined(
      z
        .string()
        .min(8)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example key')
        .optional(),
    ),
    AI_PLACEMENT_NIM_MODEL: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
    AI_MODEL: z.string().trim().min(1).max(120).default('fluentduo-fixture-v1'),
    AI_FAST_MODEL: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
    AI_FAST_API_URL: emptyToUndefined(
      z
        .url()
        .refine(isSafeOutboundHttpsUrl, 'Safe public HTTPS URL without credentials required')
        .optional(),
    ),
    AI_FAST_API_KEY: emptyToUndefined(
      z
        .string()
        .min(8)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example key')
        .optional(),
    ),
    AI_FAST_TIMEOUT_MS: emptyToUndefined(z.coerce.number().int().min(1000).max(120000).optional()),
    AI_FAST_STREAM: booleanEnv('true'),
    AI_FAST_MAX_INPUT_TOKENS: z.coerce.number().int().min(100).max(32000).default(900),
    AI_FAST_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(64).max(16000).default(450),
    AI_FAST_CIRCUIT_COOLDOWN_MS: z.coerce.number().int().min(5000).max(600000).default(120000),
    AI_FALLBACK_MODEL: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
    AI_REASONING_EFFORT: emptyToUndefined(z.enum(['minimal', 'low', 'medium', 'high']).optional()),
    AI_DAILY_USER_LIMIT: z.coerce.number().int().min(1).max(1000).default(30),
    AI_LEARNER_DAILY_LIMIT: z.coerce.number().int().min(1).max(500).default(25),
    AI_MAX_INPUT_CHARS: z.coerce.number().int().min(500).max(50000).default(12000),
    AI_MAX_AUDIO_BYTES: z.coerce.number().int().min(102400).max(20971520).default(5242880),
    AI_AUDIO_MODE: z.enum(['browser_only', 'provider_audio']).default('browser_only'),
    AI_AUDIO_PROVIDER: emptyToUndefined(
      z.enum(['disabled', 'openai_compatible', 'gemini_rest']).optional(),
    ),
    AI_AUDIO_API_URL: emptyToUndefined(
      z
        .url()
        .refine(isSafeOutboundHttpsUrl, 'Safe public HTTPS URL without credentials required')
        .optional(),
    ),
    AI_AUDIO_MODEL: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
    AI_AUDIO_TTS_MODEL: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
    AI_AUDIO_API_KEY: emptyToUndefined(
      z
        .string()
        .min(8)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example key')
        .optional(),
    ),
    AI_CONSENT_DEFAULT: z.enum(['allowed', 'required']).default('allowed'),
    AI_TTS_MODEL: emptyToUndefined(z.string().trim().min(1).max(120).optional()),
    AI_TTS_VOICE: emptyToUndefined(z.string().trim().min(1).max(60).optional()),
    AI_TTS_API_URL: emptyToUndefined(
      z
        .url()
        .refine(isSafeOutboundHttpsUrl, 'Safe public HTTPS URL without credentials required')
        .optional(),
    ),
    AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(8000),
    AI_SETTINGS_ENCRYPTION_KEY: emptyToUndefined(
      z
        .string()
        .min(32)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example key')
        .optional(),
    ),
    MEETING_LINK_PROVIDER: z
      .enum(['manual', 'google_calendar', 'google_meet_sandbox'])
      .default('manual'),
    GOOGLE_CALENDAR_CLIENT_ID: emptyToUndefined(
      z
        .string()
        .trim()
        .min(1)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example client id')
        .optional(),
    ),
    GOOGLE_CALENDAR_CLIENT_SECRET: emptyToUndefined(
      z
        .string()
        .trim()
        .min(1)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example client secret')
        .optional(),
    ),
    GOOGLE_CALENDAR_REFRESH_TOKEN: emptyToUndefined(
      z
        .string()
        .trim()
        .min(1)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example refresh token')
        .optional(),
    ),
    GOOGLE_CALENDAR_ID: z.string().trim().min(1).max(255).default('primary'),
    GOOGLE_CALENDAR_TIMEOUT_MS: z.coerce.number().int().min(1000).max(30000).default(8000),
    GOOGLE_OAUTH_CLIENT_ID: emptyToUndefined(
      z
        .string()
        .trim()
        .min(1)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example OAuth client id')
        .optional(),
    ),
    GOOGLE_OAUTH_CLIENT_SECRET: emptyToUndefined(
      z
        .string()
        .trim()
        .min(1)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example OAuth client secret')
        .optional(),
    ),
    GOOGLE_OAUTH_REDIRECT_URI: emptyToUndefined(z.url().optional()),
    GOOGLE_CALENDAR_SYNC_INTERVAL_MS: z.coerce.number().int().min(0).max(3600000).default(300000),
    CLASSROOM_PROVIDER: z.enum(['webrtc_p2p', 'livekit', 'daily']).default('webrtc_p2p'),
    CLASSROOM_EXECUTION_MODE: z.enum(['fixture', 'live', 'webrtc_p2p']).default('webrtc_p2p'),
    CLASSROOM_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(7200).default(3600),
    CLASSROOM_STUN_URLS: emptyToUndefined(z.string().trim().min(5).max(2048).optional()),
    CLASSROOM_TURN_URLS: emptyToUndefined(z.string().trim().min(5).max(2048).optional()),
    CLASSROOM_TURN_USERNAME: emptyToUndefined(z.string().trim().min(1).max(256).optional()),
    CLASSROOM_TURN_CREDENTIAL: emptyToUndefined(
      z
        .string()
        .trim()
        .min(1)
        .max(512)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example TURN credential')
        .optional(),
    ),
    CLASSROOM_TURN_SECRET: emptyToUndefined(
      z
        .string()
        .trim()
        .min(16)
        .max(512)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example TURN secret')
        .optional(),
    ),
    CLASSROOM_WEBHOOK_SECRET: emptyToUndefined(
      z
        .string()
        .trim()
        .min(16)
        .max(512)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example webhook secret')
        .optional(),
    ),
    LIVEKIT_URL: emptyToUndefined(z.url().optional()),
    LIVEKIT_API_KEY: emptyToUndefined(
      z
        .string()
        .trim()
        .min(1)
        .max(256)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example LiveKit API key')
        .optional(),
    ),
    LIVEKIT_API_SECRET: emptyToUndefined(
      z
        .string()
        .trim()
        .min(16)
        .max(512)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example LiveKit API secret')
        .optional(),
    ),
    DAILY_DOMAIN: emptyToUndefined(z.string().trim().min(1).max(255).optional()),
    DAILY_API_KEY: emptyToUndefined(
      z
        .string()
        .trim()
        .min(16)
        .max(512)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example Daily API key')
        .optional(),
    ),
    DAILY_WEBHOOK_SECRET: emptyToUndefined(
      z
        .string()
        .trim()
        .min(16)
        .max(512)
        .refine((value) => !value.startsWith('REPLACE_'), 'Replace example Daily webhook secret')
        .optional(),
    ),
    ...r2EnvShape,
    VAPID_PUBLIC_KEY: emptyToUndefined(z.string().trim().min(16).max(512).optional()),
    VAPID_PRIVATE_KEY: emptyToUndefined(z.string().trim().min(16).max(512).optional()),
    VAPID_SUBJECT: emptyToUndefined(z.string().trim().min(3).max(255).optional()),
    GOOGLE_OAUTH_MODE: z.enum(['fixture', 'live', 'disabled']).default('fixture'),
    AUTH_REQUIRE_ADMIN_MFA: booleanEnv('false'),
  })
  .superRefine((data, ctx) => {
    if (data.SIGNUP_EMAIL_TRANSPORT === 'resend') {
      for (const key of ['SIGNUP_EMAIL_FROM', 'SIGNUP_EMAIL_API_KEY'] as const) {
        if (!data[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'Email transport configuration required',
          });
      }
    }
    if (
      data.SIGNUP_EMAIL_TRANSPORT === 'local' &&
      (data.NODE_ENV === 'production' ||
        data.APP_HOST !== '127.0.0.1' ||
        !/^https:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(data.APP_ORIGIN) ||
        !data.SIGNUP_EMAIL_LOCAL_DIR)
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['SIGNUP_EMAIL_TRANSPORT'],
        message: 'Local mail requires a loopback development app and an inbox directory',
      });
    }
    if (data.NODE_ENV === 'production') {
      if (data.BILLING_WEBHOOK_PROVIDER === 'vietqr_sandbox') {
        ctx.addIssue({
          code: 'custom',
          path: ['BILLING_WEBHOOK_PROVIDER'],
          message: 'BILLING_WEBHOOK_PROVIDER cannot be vietqr_sandbox in production',
        });
      }
      if (
        !data.BILLING_WEBHOOK_SECRET ||
        data.BILLING_WEBHOOK_SECRET.trim().length < 32 ||
        data.BILLING_WEBHOOK_SECRET === SANDBOX_WEBHOOK_FALLBACK_SECRET
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['BILLING_WEBHOOK_SECRET'],
          message:
            'BILLING_WEBHOOK_SECRET (at least 32 non-sandbox characters) is required in production',
        });
      }
      if (data.BILLING_BANK_ACCOUNT === SANDBOX_BILLING_BANK_ACCOUNT) {
        ctx.addIssue({
          code: 'custom',
          path: ['BILLING_BANK_ACCOUNT'],
          message: 'BILLING_BANK_ACCOUNT cannot use the sandbox placeholder account in production',
        });
      }
      if (data.AI_EXECUTION_MODE === 'fixture') {
        ctx.addIssue({
          code: 'custom',
          path: ['AI_EXECUTION_MODE'],
          message: 'AI_EXECUTION_MODE cannot be fixture in production',
        });
      }
    }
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
    if (data.AI_FAST_API_URL && !data.AI_FAST_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_FAST_API_KEY'],
        message: 'AI_FAST_API_KEY is required when AI_FAST_API_URL is set',
      });
    }
    if (data.AI_FAST_API_URL && !data.AI_FAST_MODEL) {
      ctx.addIssue({
        code: 'custom',
        path: ['AI_FAST_MODEL'],
        message: 'AI_FAST_MODEL is required when AI_FAST_API_URL is set',
      });
    }
    if (data.NODE_ENV === 'production' && data.MEETING_LINK_PROVIDER === 'google_meet_sandbox') {
      ctx.addIssue({
        code: 'custom',
        path: ['MEETING_LINK_PROVIDER'],
        message: 'MEETING_LINK_PROVIDER cannot be google_meet_sandbox in production',
      });
    }
    if (data.MEETING_LINK_PROVIDER === 'google_calendar') {
      for (const key of [
        'GOOGLE_CALENDAR_CLIENT_ID',
        'GOOGLE_CALENDAR_CLIENT_SECRET',
        'GOOGLE_CALENDAR_REFRESH_TOKEN',
      ] as const) {
        if (!data[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message:
              'Google Calendar OAuth configuration required when MEETING_LINK_PROVIDER=google_calendar',
          });
        }
      }
    }
    if (data.MEETING_LINK_PROVIDER !== 'manual') {
      const hosts = data.MEETING_HOSTS.split(',')
        .map((v) => v.trim().toLowerCase())
        .filter(Boolean);
      if (!hosts.includes('meet.google.com')) {
        ctx.addIssue({
          code: 'custom',
          path: ['MEETING_HOSTS'],
          message:
            'MEETING_HOSTS must include meet.google.com when automatic Meet provisioning is enabled',
        });
      }
    }
    if (data.NODE_ENV === 'production' && data.R2_STORAGE_MODE === 'local') {
      ctx.addIssue({
        code: 'custom',
        path: ['R2_STORAGE_MODE'],
        message: 'R2_STORAGE_MODE cannot be local in production',
      });
    }
    validateR2StorageEnv(data, ctx);
    if (data.CLASSROOM_STUN_URLS) {
      const stunUrls = data.CLASSROOM_STUN_URLS.split(',')
        .map((value) => value.trim())
        .filter(Boolean);
      if (stunUrls.length === 0 || stunUrls.some((url) => !/^stuns?:(?!\/\/)[^\s]+$/i.test(url))) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLASSROOM_STUN_URLS'],
          message:
            'CLASSROOM_STUN_URLS must contain comma-separated stun:host[:port] or stuns:host[:port] URLs without //',
        });
      }
    }
    if (data.CLASSROOM_TURN_URLS) {
      const turnUrls = data.CLASSROOM_TURN_URLS.split(',')
        .map((value) => value.trim())
        .filter(Boolean);
      if (turnUrls.length === 0 || turnUrls.some((url) => !/^turns?:(?!\/\/)[^\s]+$/i.test(url))) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLASSROOM_TURN_URLS'],
          message:
            'CLASSROOM_TURN_URLS must contain comma-separated turn:host[:port] or turns:host[:port] URLs without //',
        });
      }
      const hasStaticTurnCreds = Boolean(
        data.CLASSROOM_TURN_USERNAME && data.CLASSROOM_TURN_CREDENTIAL,
      );
      if (!data.CLASSROOM_TURN_SECRET && !hasStaticTurnCreds) {
        ctx.addIssue({
          code: 'custom',
          path: ['CLASSROOM_TURN_CREDENTIAL'],
          message:
            'CLASSROOM_TURN_URLS requires either CLASSROOM_TURN_SECRET or both CLASSROOM_TURN_USERNAME and CLASSROOM_TURN_CREDENTIAL',
        });
      }
    }
    if (data.NODE_ENV === 'production' && data.CLASSROOM_EXECUTION_MODE === 'fixture') {
      ctx.addIssue({
        code: 'custom',
        path: ['CLASSROOM_EXECUTION_MODE'],
        message: 'CLASSROOM_EXECUTION_MODE cannot be fixture in production',
      });
    }
    if (data.CLASSROOM_EXECUTION_MODE === 'live') {
      if (data.CLASSROOM_PROVIDER === 'livekit') {
        for (const key of ['LIVEKIT_URL', 'LIVEKIT_API_KEY', 'LIVEKIT_API_SECRET'] as const) {
          if (!data[key]) {
            ctx.addIssue({
              code: 'custom',
              path: [key],
              message: 'LiveKit configuration required when CLASSROOM_EXECUTION_MODE=live',
            });
          }
        }
      }
      if (data.CLASSROOM_PROVIDER === 'daily') {
        for (const key of ['DAILY_DOMAIN', 'DAILY_API_KEY'] as const) {
          if (!data[key]) {
            ctx.addIssue({
              code: 'custom',
              path: [key],
              message: 'Daily configuration required when CLASSROOM_EXECUTION_MODE=live',
            });
          }
        }
      }
    }
    if (data.NODE_ENV === 'production' && data.GOOGLE_OAUTH_MODE === 'fixture') {
      ctx.addIssue({
        code: 'custom',
        path: ['GOOGLE_OAUTH_MODE'],
        message: 'GOOGLE_OAUTH_MODE cannot be fixture in production',
      });
    }
    if (data.GOOGLE_OAUTH_MODE === 'live') {
      for (const key of ['GOOGLE_OAUTH_CLIENT_ID', 'GOOGLE_OAUTH_CLIENT_SECRET'] as const) {
        if (!data[key]) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'Google OAuth client credentials required when GOOGLE_OAUTH_MODE=live',
          });
        }
      }
    }
  });

export class AppConfig {
  readonly env: z.infer<typeof envSchema>;
  constructor(input: NodeJS.ProcessEnv = process.env) {
    const rawAiMode =
      typeof input.AI_EXECUTION_MODE === 'string' && input.AI_EXECUTION_MODE.trim() === ''
        ? undefined
        : input.AI_EXECUTION_MODE;
    const rawGoogleOAuthMode =
      typeof input.GOOGLE_OAUTH_MODE === 'string' && input.GOOGLE_OAUTH_MODE.trim() === ''
        ? undefined
        : input.GOOGLE_OAUTH_MODE;
    const rawClassroomMode =
      typeof input.CLASSROOM_EXECUTION_MODE === 'string' &&
      input.CLASSROOM_EXECUTION_MODE.trim() === ''
        ? undefined
        : input.CLASSROOM_EXECUTION_MODE;
    const rawClassroomProvider =
      typeof input.CLASSROOM_PROVIDER === 'string' && input.CLASSROOM_PROVIDER.trim() === ''
        ? undefined
        : input.CLASSROOM_PROVIDER;
    const hasLiveKitCreds = Boolean(
      input.LIVEKIT_URL?.trim() &&
      input.LIVEKIT_API_KEY?.trim() &&
      input.LIVEKIT_API_SECRET?.trim(),
    );
    const hasDailyCreds = Boolean(input.DAILY_DOMAIN?.trim() && input.DAILY_API_KEY?.trim());

    let classroomDefaults: Partial<NodeJS.ProcessEnv> = {};
    if (input.NODE_ENV === 'production') {
      if (rawClassroomMode === undefined) {
        if (hasLiveKitCreds && rawClassroomProvider !== 'daily') {
          classroomDefaults = {
            CLASSROOM_EXECUTION_MODE: 'live',
            ...(rawClassroomProvider === undefined ? { CLASSROOM_PROVIDER: 'livekit' } : {}),
          };
        } else if (hasDailyCreds && rawClassroomProvider !== 'livekit') {
          classroomDefaults = {
            CLASSROOM_EXECUTION_MODE: 'live',
            ...(rawClassroomProvider === undefined ? { CLASSROOM_PROVIDER: 'daily' } : {}),
          };
        } else {
          classroomDefaults = {
            CLASSROOM_EXECUTION_MODE: 'webrtc_p2p',
            ...(rawClassroomProvider === undefined ? { CLASSROOM_PROVIDER: 'webrtc_p2p' } : {}),
          };
        }
      } else if (rawClassroomMode === 'webrtc_p2p' && rawClassroomProvider === undefined) {
        classroomDefaults = { CLASSROOM_PROVIDER: 'webrtc_p2p' };
      }
    } else if (rawClassroomMode === undefined) {
      if (rawClassroomProvider === 'livekit' || rawClassroomProvider === 'daily') {
        classroomDefaults = { CLASSROOM_EXECUTION_MODE: 'fixture' };
      } else {
        classroomDefaults = {
          CLASSROOM_EXECUTION_MODE: 'webrtc_p2p',
          ...(rawClassroomProvider === undefined ? { CLASSROOM_PROVIDER: 'webrtc_p2p' } : {}),
        };
      }
    } else if (rawClassroomMode === 'fixture' && rawClassroomProvider === undefined) {
      classroomDefaults = { CLASSROOM_PROVIDER: 'livekit' };
    }

    const nonProdBillingBankDefaults: Partial<NodeJS.ProcessEnv> =
      input.NODE_ENV === 'production'
        ? {}
        : {
            ...(!input.BILLING_BANK_BIN?.trim()
              ? { BILLING_BANK_BIN: SANDBOX_BILLING_BANK_BIN }
              : {}),
            ...(!input.BILLING_BANK_ACCOUNT?.trim()
              ? { BILLING_BANK_ACCOUNT: SANDBOX_BILLING_BANK_ACCOUNT }
              : {}),
            ...(!input.BILLING_BANK_ACCOUNT_NAME?.trim()
              ? { BILLING_BANK_ACCOUNT_NAME: SANDBOX_BILLING_BANK_ACCOUNT_NAME }
              : {}),
          };

    const normalizedInput: NodeJS.ProcessEnv =
      input.NODE_ENV === 'production'
        ? {
            ...input,
            ...(rawAiMode === undefined ? { AI_EXECUTION_MODE: 'disabled' } : {}),
            ...(rawGoogleOAuthMode === undefined ? { GOOGLE_OAUTH_MODE: 'disabled' } : {}),
            ...classroomDefaults,
          }
        : {
            ...input,
            ...nonProdBillingBankDefaults,
            ...classroomDefaults,
          };
    const result = envSchema.safeParse(normalizedInput);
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
    if (result.data.PLACEMENT_CANARY_TEACHER_ID && !livePlacementCanary(result.data))
      throw new Error('Invalid placement canary configuration');
    if (result.data.PLACEMENT_INVITED_ENABLED && !invitedPlacement(result.data))
      throw new Error('Invalid invited placement configuration');
    if (result.data.PLACEMENT_PUBLIC_ENABLED && !publicPlacement(result.data))
      throw new Error('Invalid public placement configuration');
    if (
      result.data.NODE_ENV === 'production' &&
      (result.data.ASSESSMENT_RAG_MODE === 'qa_shadow' ||
        result.data.ASSESSMENT_RAG_MODE === 'teacher_preview') &&
      (!result.data.ASSESSMENT_RAG_QA_STUDENT_IDS.length ||
        !result.data.ASSESSMENT_RAG_QA_TEACHER_IDS.length)
    )
      throw new Error('Assessment RAG QA modes require explicit student and teacher allowlists');
    this.env = result.data;
  }
}
