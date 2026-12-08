import { Inject, Injectable, Optional } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { requirePermission } from '../../../shared/authorization/actor';
import { MemoryThrottleStore, ThrottleStore } from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import {
  AppConfig,
  OPENROUTER_HTTP_REFERER,
  OPENROUTER_X_TITLE,
  isNvidiaNimUrl,
  isOpenRouterUrl,
  isSafeOutboundHttpsUrl,
  isUnsupportedChatTemplateKwargsError,
} from '../../../shared/config/app-config';
import { Database } from '../../../shared/database/database';
import type { SqlClient, Transaction } from '../../../shared/database/database';
import { AppError, checkVersion } from '../../../shared/errors/app-error';
import { Idempotency } from '../../../shared/idempotency/idempotency';
import { appendAudit } from '../../audit/audit.public';
import type { AiExecutionMode, AiProviderName } from '../ai.dto';
import type { AudioMode } from '../ai-practice.dto';
import type {
  AiApiKeySource,
  AiAudioProvider,
  AiConsentDefault,
  AiReasoningEffort,
  AiSettingsDefaultsView,
  AiSettingsView,
  ResetAiSettingsInput,
  TestAiSettingsInput,
  TestAiSettingsView,
  UpdateAiSettingsInput,
} from '../ai-settings.dto';
import type { AiFastRoutingConfig } from '../domain/token-router.policy';
import {
  decryptSecret,
  deriveAiSettingsKey,
  encryptSecret,
  maskApiKey,
} from '../domain/secret-box';
import {
  AI_DNS_LOOKUP,
  AI_FETCH_IMPL,
  OutboundDestinationError,
  safeOutboundFetch,
} from '../infrastructure/ai-fetch';
import type { DnsLookupLike, FetchLike } from '../infrastructure/ai-fetch';
import { AiSettingsRepository } from '../infrastructure/ai-settings.repository';
import type { AiRuntimeSettingsRow } from '../infrastructure/ai-settings.repository';

const CACHE_TTL_MS = 5_000;
const AI_SETTINGS_LOCK = 741902399;
const TEST_RATE_LIMIT = 10;
const TEST_RATE_WINDOW_MS = 60_000;
const TEST_MAX_TIMEOUT_MS = 20_000;

export interface AiAudioChannelConfig {
  provider: AiAudioProvider;
  apiUrl: string | null;
  model: string | null;
  ttsModel: string | null;
  apiKey: string | null;
}

export interface AiFastChannelConfig {
  apiUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  stream: boolean;
}

interface AiExtendedSettingsColumns {
  fallback_model?: string | null;
  reasoning_effort?: AiReasoningEffort | null;
  audio_provider?: AiAudioProvider | null;
  audio_api_url?: string | null;
  audio_model?: string | null;
  audio_tts_model?: string | null;
  audio_api_key_encrypted?: string | null;
}

type AiRuntimeSettingsRowWithSplit = AiRuntimeSettingsRow & AiExtendedSettingsColumns;

export interface ResolvedAiConfig {
  ai_enabled: boolean;
  execution_mode: AiExecutionMode;
  provider: AiProviderName;
  api_url: string | null;
  api_key: string | null;
  api_key_source: AiApiKeySource;
  api_key_hint: string | null;
  api_key_unreadable: boolean;
  model: string;
  fast_model?: string | null;
  fallback_model: string | null;
  reasoning_effort: AiReasoningEffort;
  reasoning_effort_configured?: boolean;
  daily_user_limit: number;
  learner_daily_limit: number;
  max_input_chars: number;
  max_audio_bytes: number;
  audio_mode: AudioMode;
  audio_provider: AiAudioProvider;
  audio_provider_explicit?: boolean;
  audio_api_url: string | null;
  audio_model?: string | null;
  audio_tts_model: string | null;
  audio_api_key: string | null;
  audio_api_key_source: AiApiKeySource;
  audio_api_key_hint: string | null;
  audio_api_key_unreadable: boolean;
  fallbackModel: string | null;
  reasoningEffort: AiReasoningEffort;
  audioChannel: AiAudioChannelConfig;
  fastChannel?: AiFastChannelConfig | null;
  fastRouting?: AiFastRoutingConfig;
  consent_default: AiConsentDefault;
  tts_model: string | null;
  tts_voice: string | null;
  tts_api_url: string | null;
  timeout_ms: number;
  has_overrides: boolean;
  version: number;
  updated_at: string | null;
  updated_by_name: string | null;
}

export type AiRuntimeEffectiveConfig = ResolvedAiConfig;

export function appConfigToResolved(config: AppConfig): ResolvedAiConfig {
  const env = config.env;
  const envKey = env.AI_API_KEY ?? null;
  const fallbackModel = env.AI_FALLBACK_MODEL ?? null;
  const reasoningEffort: AiReasoningEffort = env.AI_REASONING_EFFORT ?? 'low';
  const audioProvider: AiAudioProvider = env.AI_AUDIO_PROVIDER ?? 'disabled';
  const audioApiUrl = env.AI_AUDIO_API_URL ?? null;
  const audioModel = env.AI_AUDIO_MODEL ?? null;
  const audioTtsModel = env.AI_AUDIO_TTS_MODEL ?? null;
  const audioKey = env.AI_AUDIO_API_KEY ?? null;
  const fastChannel: AiFastChannelConfig | null =
    env.AI_FAST_API_URL && env.AI_FAST_API_KEY && env.AI_FAST_MODEL
      ? {
          apiUrl: env.AI_FAST_API_URL,
          apiKey: env.AI_FAST_API_KEY,
          model: env.AI_FAST_MODEL,
          timeoutMs: env.AI_FAST_TIMEOUT_MS ?? env.AI_TIMEOUT_MS,
          stream: env.AI_FAST_STREAM,
        }
      : null;
  return {
    ai_enabled: env.AI_ENABLED,
    execution_mode: env.AI_EXECUTION_MODE,
    provider: env.AI_PROVIDER,
    api_url: env.AI_API_URL ?? null,
    api_key: envKey,
    api_key_source: envKey ? 'env' : 'none',
    api_key_hint: envKey ? maskApiKey(envKey) : null,
    api_key_unreadable: false,
    model: env.AI_MODEL,
    ...(env.AI_FAST_MODEL ? { fast_model: env.AI_FAST_MODEL } : {}),
    fallback_model: fallbackModel,
    reasoning_effort: reasoningEffort,
    reasoning_effort_configured: env.AI_REASONING_EFFORT !== undefined,
    daily_user_limit: env.AI_DAILY_USER_LIMIT,
    learner_daily_limit: env.AI_LEARNER_DAILY_LIMIT,
    max_input_chars: env.AI_MAX_INPUT_CHARS,
    max_audio_bytes: env.AI_MAX_AUDIO_BYTES,
    audio_mode: env.AI_AUDIO_MODE,
    audio_provider: audioProvider,
    audio_provider_explicit: env.AI_AUDIO_PROVIDER !== undefined,
    audio_api_url: audioApiUrl,
    ...(audioModel ? { audio_model: audioModel } : {}),
    audio_tts_model: audioTtsModel,
    audio_api_key: audioKey,
    audio_api_key_source: audioKey ? 'env' : 'none',
    audio_api_key_hint: audioKey ? maskApiKey(audioKey) : null,
    audio_api_key_unreadable: false,
    fallbackModel,
    reasoningEffort,
    audioChannel: {
      provider: audioProvider,
      apiUrl: audioApiUrl,
      model: audioModel,
      ttsModel: audioTtsModel,
      apiKey: audioKey,
    },
    fastChannel,
    fastRouting: {
      maxInputTokens: env.AI_FAST_MAX_INPUT_TOKENS,
      maxOutputTokens: env.AI_FAST_MAX_OUTPUT_TOKENS,
      circuitCooldownMs: env.AI_FAST_CIRCUIT_COOLDOWN_MS,
    },
    consent_default: env.AI_CONSENT_DEFAULT,
    tts_model: env.AI_TTS_MODEL ?? null,
    tts_voice: env.AI_TTS_VOICE ?? null,
    tts_api_url: env.AI_TTS_API_URL ?? null,
    timeout_ms: env.AI_TIMEOUT_MS,
    has_overrides: false,
    version: 0,
    updated_at: null,
    updated_by_name: null,
  };
}

function defaultEndpointForProvider(provider: AiProviderName | AiAudioProvider): string {
  if (provider === 'gemini_rest') return 'https://generativelanguage.googleapis.com';
  if (provider === 'openai_compatible') return 'https://api.openai.com/v1/chat/completions';
  return '';
}

function normalizeEndpointForComparison(
  provider: AiProviderName | AiAudioProvider,
  rawUrl: string | null,
): string {
  const candidate = rawUrl ?? defaultEndpointForProvider(provider);
  if (!candidate) return '';
  return new URL(candidate).href;
}

function audioDestinationsDiffer(
  left: { audio_provider: AiAudioProvider; audio_api_url: string | null },
  right: { audio_provider: AiAudioProvider; audio_api_url: string | null },
): boolean {
  return (
    left.audio_provider !== right.audio_provider ||
    normalizeEndpointForComparison(left.audio_provider, left.audio_api_url) !==
      normalizeEndpointForComparison(right.audio_provider, right.audio_api_url)
  );
}

function isUndefinedColumnError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && Reflect.get(error, 'code') === '42703';
}

function isLikelyReasoningModel(model: string): boolean {
  return /\b(flint|o1|o3|o4|r1|qwq|reasoner|reasoning|thinking)\b|deepseek[-_/]r1|flint/i.test(
    model,
  );
}

function normalizeTtsEndpointForComparison(
  provider: AiProviderName,
  apiUrl: string | null,
  ttsApiUrl: string | null,
): string {
  if (ttsApiUrl) {
    return new URL(ttsApiUrl).href;
  }
  if (provider === 'openai_compatible') {
    return apiUrl
      ? new URL('/v1/audio/speech', new URL(apiUrl).origin).href
      : 'https://api.openai.com/v1/audio/speech';
  }
  if (provider === 'gemini_rest') {
    return normalizeEndpointForComparison('gemini_rest', apiUrl);
  }
  return '';
}

function destinationsDiffer(
  left: { provider: AiProviderName; api_url: string | null; tts_api_url: string | null },
  right: { provider: AiProviderName; api_url: string | null; tts_api_url: string | null },
): boolean {
  return (
    left.provider !== right.provider ||
    normalizeEndpointForComparison(left.provider, left.api_url) !==
      normalizeEndpointForComparison(right.provider, right.api_url) ||
    normalizeTtsEndpointForComparison(left.provider, left.api_url, left.tts_api_url) !==
      normalizeTtsEndpointForComparison(right.provider, right.api_url, right.tts_api_url)
  );
}

function isAbortOrTimeoutError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return error.name === 'TimeoutError' || error.name === 'AbortError';
}

function isRedirectError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const message = error.message.toLowerCase();
  const cause = Reflect.get(error, 'cause');
  const causeMessage = cause instanceof Error ? cause.message.toLowerCase() : '';
  return message.includes('redirect') || causeMessage.includes('redirect');
}

function rowHasOverrides(row: AiRuntimeSettingsRowWithSplit | null): boolean {
  if (!row) return false;
  return (
    row.ai_enabled !== null ||
    row.execution_mode !== null ||
    row.provider !== null ||
    row.api_url !== null ||
    row.api_key_ciphertext !== null ||
    row.model !== null ||
    (row.fallback_model !== undefined && row.fallback_model !== null) ||
    (row.reasoning_effort !== undefined &&
      row.reasoning_effort !== null &&
      row.reasoning_effort !== 'low') ||
    row.daily_user_limit !== null ||
    row.learner_daily_limit !== null ||
    row.max_input_chars !== null ||
    row.max_audio_bytes !== null ||
    row.audio_mode !== null ||
    (row.audio_provider !== undefined &&
      row.audio_provider !== null &&
      row.audio_provider !== 'disabled') ||
    (row.audio_api_url !== undefined && row.audio_api_url !== null) ||
    (row.audio_model !== undefined && row.audio_model !== null) ||
    (row.audio_tts_model !== undefined && row.audio_tts_model !== null) ||
    (row.audio_api_key_encrypted !== undefined && row.audio_api_key_encrypted !== null) ||
    row.consent_default !== null ||
    row.tts_model !== null ||
    row.tts_voice !== null ||
    row.tts_api_url !== null ||
    row.timeout_ms !== null
  );
}

@Injectable()
export class AiSettingsService implements OnModuleInit, OnModuleDestroy {
  private cachedConfig: ResolvedAiConfig | null = null;
  private cacheExpiresAt = 0;
  private cacheGeneration = 0;
  private inflightRefresh: Promise<ResolvedAiConfig> | null = null;
  private warmTimer: ReturnType<typeof setTimeout> | undefined;
  private shuttingDown = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(AiSettingsRepository) private readonly repo: AiSettingsRepository,
    @Optional()
    @Inject(ThrottleStore)
    private readonly throttleStore: ThrottleStore = new MemoryThrottleStore(),
    @Optional() @Inject(AI_FETCH_IMPL) private readonly fetchFn?: FetchLike,
    @Optional() @Inject(AI_DNS_LOOKUP) private readonly dnsLookup?: DnsLookupLike,
  ) {}

  onModuleInit(): void {
    this.warmTimer = setTimeout(() => {
      this.warmTimer = undefined;
      if (!this.shuttingDown) {
        void this.getEffective(true).catch(() => undefined);
      }
    }, 50);
    this.warmTimer.unref();
  }

  onModuleDestroy(): void {
    this.shuttingDown = true;
    if (this.warmTimer) {
      clearTimeout(this.warmTimer);
      this.warmTimer = undefined;
    }
  }

  getEffectiveSync(): ResolvedAiConfig {
    return this.cachedConfig ?? appConfigToResolved(this.config);
  }

  refreshConfig(): Promise<ResolvedAiConfig> {
    return this.getEffective();
  }

  private async readExtendedRow(sql: SqlClient): Promise<AiExtendedSettingsColumns | null> {
    try {
      const res = await sql.query<AiExtendedSettingsColumns>(
        `SELECT fallback_model, reasoning_effort, audio_provider, audio_api_url,
                audio_model, audio_tts_model, audio_api_key_encrypted
         FROM ai_runtime_settings
         WHERE id = 1`,
      );
      return res.rows[0] ?? null;
    } catch (error) {
      if (isUndefinedColumnError(error)) {
        return null;
      }
      throw error;
    }
  }

  private async writeExtendedRow(
    tx: SqlClient,
    values: {
      fallback_model: string | null;
      reasoning_effort: AiReasoningEffort;
      audio_provider: AiAudioProvider;
      audio_api_url: string | null;
      audio_model: string | null;
      audio_tts_model: string | null;
      audio_api_key_encrypted: string | null;
    },
    hasExplicitSplitInput: boolean,
  ): Promise<void> {
    try {
      await tx.query(
        `UPDATE ai_runtime_settings
         SET fallback_model = $1,
             reasoning_effort = $2,
             audio_provider = $3,
             audio_api_url = $4,
             audio_model = $5,
             audio_tts_model = $6,
             audio_api_key_encrypted = $7
         WHERE id = 1`,
        [
          values.fallback_model,
          values.reasoning_effort,
          values.audio_provider,
          values.audio_api_url,
          values.audio_model,
          values.audio_tts_model,
          values.audio_api_key_encrypted,
        ],
      );
    } catch (error) {
      if (!hasExplicitSplitInput && isUndefinedColumnError(error)) {
        return;
      }
      throw error;
    }
  }

  private async resetExtendedRow(tx: SqlClient): Promise<void> {
    try {
      await tx.query(
        `UPDATE ai_runtime_settings
         SET fallback_model = NULL,
             reasoning_effort = 'low',
             audio_provider = 'disabled',
             audio_api_url = NULL,
             audio_model = NULL,
             audio_tts_model = NULL,
             audio_api_key_encrypted = NULL
         WHERE id = 1`,
      );
    } catch (error) {
      if (isUndefinedColumnError(error)) {
        return;
      }
      throw error;
    }
  }

  private async loadRowWithSplit(
    sql: SqlClient,
    lock?: 'share' | 'update',
  ): Promise<AiRuntimeSettingsRowWithSplit | null> {
    const row = await this.repo.findRow(sql, lock);
    if (!row) return null;
    const extended = await this.readExtendedRow(sql);
    return extended ? { ...row, ...extended } : row;
  }

  async resolveConsentDefault(sql: SqlClient): Promise<AiConsentDefault> {
    const row = await this.repo.findRow(sql);
    return row?.consent_default ?? this.config.env.AI_CONSENT_DEFAULT;
  }

  async withLockedSettings<T>(use: (tx: Transaction, settings: ResolvedAiConfig) => Promise<T>) {
    return this.db.transaction(async (tx) => {
      // The shared lock also covers the singleton's first write, when there is no row to lock.
      await tx.query('SELECT pg_advisory_xact_lock_shared($1)', [AI_SETTINGS_LOCK]);
      const row = await this.loadRowWithSplit(tx, 'share');
      return use(tx, this.resolveFromRow(row));
    });
  }

  async getEffective(forceRefresh = false): Promise<ResolvedAiConfig> {
    if (!forceRefresh && this.cachedConfig && Date.now() < this.cacheExpiresAt) {
      return this.cachedConfig;
    }
    if (!forceRefresh && this.inflightRefresh) {
      return this.inflightRefresh;
    }

    const generation = ++this.cacheGeneration;
    const task = (async (): Promise<ResolvedAiConfig> => {
      const row = await this.loadRowWithSplit(this.db);
      const resolved = this.resolveFromRow(row);
      if (this.cacheGeneration === generation) {
        this.cachedConfig = resolved;
        this.cacheExpiresAt = Date.now() + CACHE_TTL_MS;
        return resolved;
      }
      return this.cachedConfig ?? resolved;
    })();

    this.inflightRefresh = task;
    try {
      return await task;
    } finally {
      if (this.inflightRefresh === task) {
        this.inflightRefresh = null;
      }
    }
  }

  private resolveFromRow(row: AiRuntimeSettingsRowWithSplit | null): ResolvedAiConfig {
    const base = appConfigToResolved(this.config);
    if (!row) return base;

    const effectiveProvider = row.provider ?? base.provider;
    const effectiveApiUrl = row.api_url ?? base.api_url;
    const effectiveTtsApiUrl = row.tts_api_url ?? base.tts_api_url;
    let envDestinationsMatch = false;
    try {
      envDestinationsMatch = !destinationsDiffer(base, {
        provider: effectiveProvider,
        api_url: effectiveApiUrl,
        tts_api_url: effectiveTtsApiUrl,
      });
    } catch {
      envDestinationsMatch = false;
    }

    const envKey = this.config.env.AI_API_KEY ?? null;
    let apiKey: string | null = envDestinationsMatch ? envKey : null;
    let apiKeySource: AiApiKeySource = apiKey ? 'env' : 'none';
    let apiKeyHint: string | null = apiKey ? maskApiKey(apiKey) : null;
    let apiKeyUnreadable = false;

    if (row.api_key_ciphertext) {
      try {
        const derivedKey = deriveAiSettingsKey(this.config.env);
        const decrypted = decryptSecret(row.api_key_ciphertext, derivedKey);
        apiKey = decrypted;
        apiKeySource = 'database';
        apiKeyHint = row.api_key_hint ?? maskApiKey(decrypted);
        apiKeyUnreadable = false;
      } catch {
        apiKeyUnreadable = true;
        if (envDestinationsMatch && envKey) {
          apiKey = envKey;
          apiKeySource = 'env';
          apiKeyHint = maskApiKey(envKey);
        } else {
          apiKey = null;
          apiKeySource = 'none';
          apiKeyHint = null;
        }
      }
    }

    const effectiveFallbackModel =
      row.fallback_model !== undefined ? row.fallback_model : base.fallback_model;
    const effectiveReasoningEffort: AiReasoningEffort =
      row.reasoning_effort ?? base.reasoning_effort;
    const reasoningEffortConfigured =
      Boolean(base.reasoning_effort_configured) ||
      (row.reasoning_effort !== undefined &&
        row.reasoning_effort !== null &&
        row.reasoning_effort !== 'low');

    const effectiveAudioProvider: AiAudioProvider = row.audio_provider ?? base.audio_provider;
    const audioProviderExplicit =
      Boolean(base.audio_provider_explicit) ||
      (row.audio_provider !== undefined && row.audio_provider !== null);
    const effectiveAudioApiUrl =
      row.audio_api_url !== undefined
        ? (row.audio_api_url ?? base.audio_api_url)
        : base.audio_api_url;
    const effectiveAudioModel =
      row.audio_model !== undefined
        ? (row.audio_model ?? base.audio_model ?? null)
        : (base.audio_model ?? null);
    const effectiveAudioTtsModel =
      row.audio_tts_model !== undefined
        ? (row.audio_tts_model ?? base.audio_tts_model)
        : base.audio_tts_model;

    let audioEnvDestinationsMatch = false;
    try {
      audioEnvDestinationsMatch = !audioDestinationsDiffer(
        { audio_provider: base.audio_provider, audio_api_url: base.audio_api_url },
        { audio_provider: effectiveAudioProvider, audio_api_url: effectiveAudioApiUrl },
      );
    } catch {
      audioEnvDestinationsMatch = false;
    }

    const envAudioKey = this.config.env.AI_AUDIO_API_KEY ?? null;
    let audioApiKey: string | null = audioEnvDestinationsMatch ? envAudioKey : null;
    let audioApiKeySource: AiApiKeySource = audioApiKey ? 'env' : 'none';
    let audioApiKeyHint: string | null = audioApiKey ? maskApiKey(audioApiKey) : null;
    let audioApiKeyUnreadable = false;

    if (row.audio_api_key_encrypted) {
      try {
        const derivedKey = deriveAiSettingsKey(this.config.env);
        const decrypted = decryptSecret(row.audio_api_key_encrypted, derivedKey);
        audioApiKey = decrypted;
        audioApiKeySource = 'database';
        audioApiKeyHint = maskApiKey(decrypted);
        audioApiKeyUnreadable = false;
      } catch {
        audioApiKeyUnreadable = true;
        if (audioEnvDestinationsMatch && envAudioKey) {
          audioApiKey = envAudioKey;
          audioApiKeySource = 'env';
          audioApiKeyHint = maskApiKey(envAudioKey);
        } else {
          audioApiKey = null;
          audioApiKeySource = 'none';
          audioApiKeyHint = null;
        }
      }
    }

    return {
      ai_enabled: row.ai_enabled ?? base.ai_enabled,
      execution_mode: row.execution_mode ?? base.execution_mode,
      provider: effectiveProvider,
      api_url: effectiveApiUrl,
      api_key: apiKey,
      api_key_source: apiKeySource,
      api_key_hint: apiKeyHint,
      api_key_unreadable: apiKeyUnreadable,
      model: row.model ?? base.model,
      fast_model: envDestinationsMatch ? (base.fast_model ?? null) : null,
      fallback_model: effectiveFallbackModel,
      reasoning_effort: effectiveReasoningEffort,
      reasoning_effort_configured: reasoningEffortConfigured,
      daily_user_limit: row.daily_user_limit ?? base.daily_user_limit,
      learner_daily_limit: row.learner_daily_limit ?? base.learner_daily_limit,
      max_input_chars: row.max_input_chars ?? base.max_input_chars,
      max_audio_bytes: row.max_audio_bytes ?? base.max_audio_bytes,
      audio_mode: row.audio_mode ?? base.audio_mode,
      audio_provider: effectiveAudioProvider,
      audio_provider_explicit: audioProviderExplicit,
      audio_api_url: effectiveAudioApiUrl,
      audio_model: effectiveAudioModel,
      audio_tts_model: effectiveAudioTtsModel,
      audio_api_key: audioApiKey,
      audio_api_key_source: audioApiKeySource,
      audio_api_key_hint: audioApiKeyHint,
      audio_api_key_unreadable: audioApiKeyUnreadable,
      fallbackModel: effectiveFallbackModel,
      reasoningEffort: effectiveReasoningEffort,
      audioChannel: {
        provider: effectiveAudioProvider,
        apiUrl: effectiveAudioApiUrl,
        model: effectiveAudioModel,
        ttsModel: effectiveAudioTtsModel,
        apiKey: audioApiKey,
      },
      fastChannel: base.fastChannel ?? null,
      ...(base.fastRouting ? { fastRouting: base.fastRouting } : {}),
      consent_default: row.consent_default ?? base.consent_default,
      tts_model: row.tts_model ?? base.tts_model,
      tts_voice: row.tts_voice ?? base.tts_voice,
      tts_api_url: row.tts_api_url ?? base.tts_api_url,
      timeout_ms: row.timeout_ms ?? base.timeout_ms,
      has_overrides: rowHasOverrides(row),
      version: row.version,
      updated_at: row.updated_at,
      updated_by_name: row.updated_by_name,
    };
  }

  private envDefaultsView(): AiSettingsDefaultsView {
    const env = this.config.env;
    return {
      ai_enabled: env.AI_ENABLED,
      execution_mode: env.AI_EXECUTION_MODE,
      provider: env.AI_PROVIDER,
      api_url: env.AI_API_URL ?? null,
      model: env.AI_MODEL,
      fallback_model: env.AI_FALLBACK_MODEL ?? null,
      reasoning_effort: env.AI_REASONING_EFFORT ?? 'low',
      daily_user_limit: env.AI_DAILY_USER_LIMIT,
      learner_daily_limit: env.AI_LEARNER_DAILY_LIMIT,
      max_input_chars: env.AI_MAX_INPUT_CHARS,
      max_audio_bytes: env.AI_MAX_AUDIO_BYTES,
      audio_mode: env.AI_AUDIO_MODE,
      audio_provider: env.AI_AUDIO_PROVIDER ?? 'disabled',
      audio_api_url: env.AI_AUDIO_API_URL ?? null,
      audio_model: env.AI_AUDIO_MODEL ?? null,
      audio_tts_model: env.AI_AUDIO_TTS_MODEL ?? null,
      consent_default: env.AI_CONSENT_DEFAULT,
      tts_model: env.AI_TTS_MODEL ?? null,
      tts_voice: env.AI_TTS_VOICE ?? null,
      tts_api_url: env.AI_TTS_API_URL ?? null,
      timeout_ms: env.AI_TIMEOUT_MS,
    };
  }

  private toAdminView(resolved: ResolvedAiConfig): AiSettingsView {
    return {
      ai_enabled: resolved.ai_enabled,
      execution_mode: resolved.execution_mode,
      provider: resolved.provider,
      api_url: resolved.api_url,
      model: resolved.model,
      fallback_model: resolved.fallback_model,
      reasoning_effort: resolved.reasoning_effort,
      daily_user_limit: resolved.daily_user_limit,
      learner_daily_limit: resolved.learner_daily_limit,
      max_input_chars: resolved.max_input_chars,
      max_audio_bytes: resolved.max_audio_bytes,
      audio_mode: resolved.audio_mode,
      audio_provider: resolved.audio_provider,
      audio_api_url: resolved.audio_api_url,
      audio_model: resolved.audio_model ?? null,
      audio_tts_model: resolved.audio_tts_model,
      audio_api_key_configured: resolved.audio_api_key !== null,
      audio_api_key_source: resolved.audio_api_key_source,
      audio_api_key_hint: resolved.audio_api_key_hint,
      audio_api_key_unreadable: resolved.audio_api_key_unreadable,
      consent_default: resolved.consent_default,
      tts_model: resolved.tts_model,
      tts_voice: resolved.tts_voice,
      tts_api_url: resolved.tts_api_url,
      timeout_ms: resolved.timeout_ms,
      has_overrides: resolved.has_overrides,
      api_key_configured: resolved.api_key !== null,
      api_key_source: resolved.api_key_source,
      api_key_hint: resolved.api_key_hint,
      api_key_unreadable: resolved.api_key_unreadable,
      version: resolved.version,
      updated_at: resolved.updated_at,
      updated_by_name: resolved.updated_by_name,
      defaults: this.envDefaultsView(),
    };
  }

  private cacheResolved(resolved: ResolvedAiConfig): void {
    this.cacheGeneration += 1;
    this.cachedConfig = resolved;
    this.cacheExpiresAt = Date.now() + CACHE_TTL_MS;
  }

  async getAdminView(actor: Actor): Promise<AiSettingsView> {
    requirePermission(actor, 'ai.settings.manage');
    const resolved = await this.getEffective(true);
    return this.toAdminView(resolved);
  }

  async updateSettings(
    actor: Actor,
    input: UpdateAiSettingsInput,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: AiSettingsView }> {
    requirePermission(actor, 'ai.settings.manage');

    let latestResolved: ResolvedAiConfig | null = null;
    const result = await this.idem.execute(
      actor,
      'PUT /admin/ai-settings',
      idempotencyKey,
      input,
      async (tx) => {
        if (this.config.env.NODE_ENV === 'production' && input.execution_mode === 'fixture') {
          throw new AppError(
            400,
            'INVALID_AI_CONFIGURATION',
            'Fixture execution mode cannot be enabled in production',
          );
        }
        if (input.api_url !== null && !isSafeOutboundHttpsUrl(input.api_url)) {
          throw new AppError(
            400,
            'INVALID_AI_ENDPOINT',
            'AI API URL must be a safe public HTTPS URL without credentials',
          );
        }
        if (input.tts_api_url !== null && !isSafeOutboundHttpsUrl(input.tts_api_url)) {
          throw new AppError(
            400,
            'INVALID_AI_ENDPOINT',
            'AI TTS API URL must be a safe public HTTPS URL without credentials',
          );
        }
        if (
          input.audio_api_url !== undefined &&
          input.audio_api_url !== null &&
          !isSafeOutboundHttpsUrl(input.audio_api_url)
        ) {
          throw new AppError(
            400,
            'INVALID_AI_ENDPOINT',
            'AI Audio API URL must be a safe public HTTPS URL without credentials',
          );
        }

        await tx.query('SELECT pg_advisory_xact_lock($1)', [AI_SETTINGS_LOCK]);
        const existing = await this.loadRowWithSplit(tx, 'update');
        const currentVersion = existing ? existing.version : 0;
        checkVersion(currentVersion, input.version);

        const previousEffective = this.resolveFromRow(existing);
        const envDefaults = appConfigToResolved(this.config);
        const nextDest = {
          provider: input.provider,
          api_url: input.api_url ?? envDefaults.api_url,
          tts_api_url: input.tts_api_url ?? envDefaults.tts_api_url,
        };
        const hasReadableExistingDbKey =
          Boolean(existing?.api_key_ciphertext) && !previousEffective.api_key_unreadable;
        const reusesDbKey =
          hasReadableExistingDbKey && input.api_key === undefined && input.clear_api_key !== true;
        const reusesEnvKey =
          Boolean(this.config.env.AI_API_KEY) &&
          input.api_key === undefined &&
          (!existing?.api_key_ciphertext || input.clear_api_key === true);
        if (
          input.provider !== 'deterministic_fixture' &&
          ((reusesDbKey && destinationsDiffer(previousEffective, nextDest)) ||
            (reusesEnvKey && destinationsDiffer(envDefaults, nextDest)))
        ) {
          throw new AppError(
            400,
            'API_KEY_REQUIRED_FOR_URL_CHANGE',
            'An explicit api_key or clear_api_key=true (when no env key is set) is required when changing provider, api_url, or tts_api_url',
          );
        }

        const nextFallbackModel =
          input.fallback_model !== undefined
            ? input.fallback_model
            : (existing?.fallback_model ?? envDefaults.fallback_model);
        const nextReasoningEffort: AiReasoningEffort =
          input.reasoning_effort ?? existing?.reasoning_effort ?? envDefaults.reasoning_effort;
        const nextAudioProvider: AiAudioProvider =
          input.audio_provider ?? existing?.audio_provider ?? envDefaults.audio_provider;
        const nextAudioApiUrl =
          input.audio_api_url !== undefined
            ? input.audio_api_url
            : (existing?.audio_api_url ?? null);
        const nextAudioModel =
          input.audio_model !== undefined ? input.audio_model : (existing?.audio_model ?? null);
        const nextAudioTtsModel =
          input.audio_tts_model !== undefined
            ? input.audio_tts_model
            : (existing?.audio_tts_model ?? null);

        if (nextAudioProvider !== 'disabled' && isOpenRouterUrl(nextAudioApiUrl)) {
          throw new AppError(
            400,
            'INVALID_AI_CONFIGURATION',
            'OpenRouter text-only endpoint cannot be configured as the audio provider',
          );
        }

        const nextAudioDest = {
          audio_provider: nextAudioProvider,
          audio_api_url: nextAudioApiUrl ?? envDefaults.audio_api_url,
        };
        const hasReadableExistingAudioDbKey =
          Boolean(existing?.audio_api_key_encrypted) && !previousEffective.audio_api_key_unreadable;
        const reusesAudioDbKey =
          hasReadableExistingAudioDbKey &&
          input.audio_api_key === undefined &&
          input.clear_audio_api_key !== true;
        const reusesAudioEnvKey =
          Boolean(this.config.env.AI_AUDIO_API_KEY) &&
          input.audio_api_key === undefined &&
          (!existing?.audio_api_key_encrypted || input.clear_audio_api_key === true);
        if (
          nextAudioProvider !== 'disabled' &&
          ((reusesAudioDbKey &&
            audioDestinationsDiffer(
              {
                audio_provider: previousEffective.audio_provider,
                audio_api_url: previousEffective.audio_api_url,
              },
              nextAudioDest,
            )) ||
            (reusesAudioEnvKey &&
              audioDestinationsDiffer(
                {
                  audio_provider: envDefaults.audio_provider,
                  audio_api_url: envDefaults.audio_api_url,
                },
                nextAudioDest,
              )))
        ) {
          throw new AppError(
            400,
            'API_KEY_REQUIRED_FOR_URL_CHANGE',
            'An explicit audio_api_key or clear_audio_api_key=true is required when changing audio_provider or audio_api_url',
          );
        }

        let nextCiphertext = existing?.api_key_ciphertext ?? null;
        let nextHint = existing?.api_key_hint ?? null;
        let keyAction: 'updated' | 'cleared' | 'unchanged' = 'unchanged';

        if (input.clear_api_key === true) {
          nextCiphertext = null;
          nextHint = null;
          keyAction = 'cleared';
        } else if (input.api_key !== undefined) {
          const encryptionKey = deriveAiSettingsKey(this.config.env);
          nextCiphertext = encryptSecret(input.api_key, encryptionKey);
          nextHint = maskApiKey(input.api_key);
          keyAction = 'updated';
        }

        let nextAudioCiphertext = existing?.audio_api_key_encrypted ?? null;
        let audioKeyAction: 'updated' | 'cleared' | 'unchanged' = 'unchanged';
        if (input.clear_audio_api_key === true) {
          nextAudioCiphertext = null;
          audioKeyAction = 'cleared';
        } else if (input.audio_api_key !== undefined) {
          const encryptionKey = deriveAiSettingsKey(this.config.env);
          nextAudioCiphertext = encryptSecret(input.audio_api_key, encryptionKey);
          audioKeyAction = 'updated';
        }

        let hasEffectiveKey =
          Boolean(this.config.env.AI_API_KEY) && !destinationsDiffer(envDefaults, nextDest);
        if (input.api_key !== undefined) {
          hasEffectiveKey = true;
        } else if (nextCiphertext) {
          try {
            decryptSecret(nextCiphertext, deriveAiSettingsKey(this.config.env));
            hasEffectiveKey = true;
          } catch {
            hasEffectiveKey =
              Boolean(this.config.env.AI_API_KEY) && !destinationsDiffer(envDefaults, nextDest);
          }
        }

        if (input.ai_enabled && input.execution_mode === 'live') {
          if (input.provider === 'deterministic_fixture') {
            throw new AppError(
              400,
              'INVALID_AI_CONFIGURATION',
              'Live execution mode cannot use deterministic_fixture provider',
            );
          }
          if (!hasEffectiveKey) {
            throw new AppError(
              400,
              'AI_API_KEY_REQUIRED',
              'An API key is required when live execution mode is enabled',
            );
          }
        }

        const now = this.clock.now();
        const saved = await this.repo.upsertRow(tx, {
          ai_enabled: input.ai_enabled,
          execution_mode: input.execution_mode,
          provider: input.provider,
          api_url: input.api_url,
          api_key_ciphertext: nextCiphertext,
          api_key_hint: nextHint,
          model: input.model,
          daily_user_limit: input.daily_user_limit,
          learner_daily_limit: input.learner_daily_limit,
          max_input_chars: input.max_input_chars,
          max_audio_bytes: input.max_audio_bytes,
          audio_mode: input.audio_mode,
          consent_default: input.consent_default,
          tts_model: input.tts_model,
          tts_voice: input.tts_voice,
          tts_api_url: input.tts_api_url,
          timeout_ms: input.timeout_ms,
          updated_by: actor.id,
          updated_at: now,
        });

        const hasExplicitSplitInput =
          input.fallback_model !== undefined ||
          input.reasoning_effort !== undefined ||
          input.audio_provider !== undefined ||
          input.audio_api_url !== undefined ||
          input.audio_model !== undefined ||
          input.audio_tts_model !== undefined ||
          input.audio_api_key !== undefined ||
          input.clear_audio_api_key === true;

        const nextExtended = {
          fallback_model: nextFallbackModel,
          reasoning_effort: nextReasoningEffort,
          audio_provider: nextAudioProvider,
          audio_api_url: nextAudioApiUrl,
          audio_model: nextAudioModel,
          audio_tts_model: nextAudioTtsModel,
          audio_api_key_encrypted: nextAudioCiphertext,
        };
        await this.writeExtendedRow(tx, nextExtended, hasExplicitSplitInput);

        await appendAudit(tx, actor, 'ai.settings.updated', 'ai_settings', null, {
          ai_enabled: input.ai_enabled,
          execution_mode: input.execution_mode,
          provider: input.provider,
          model: input.model,
          fallback_model: nextFallbackModel,
          reasoning_effort: nextReasoningEffort,
          audio_mode: input.audio_mode,
          audio_provider: nextAudioProvider,
          consent_default: input.consent_default,
          api_key_action: keyAction,
          audio_api_key_action: audioKeyAction,
          previous_version: currentVersion,
          version: saved.version,
        });

        const resolved = this.resolveFromRow({ ...saved, ...nextExtended });
        latestResolved = resolved;
        return { status: 200, body: this.toAdminView(resolved) };
      },
      () => {
        requirePermission(actor, 'ai.settings.manage');
      },
    );

    if (latestResolved) {
      this.cacheResolved(latestResolved);
    }

    return {
      status: result.status,
      body: result.body as AiSettingsView,
    };
  }

  async resetSettings(
    actor: Actor,
    input: ResetAiSettingsInput,
    idempotencyKey: unknown,
  ): Promise<{ status: number; body: AiSettingsView }> {
    requirePermission(actor, 'ai.settings.manage');

    let latestResolved: ResolvedAiConfig | null = null;
    const result = await this.idem.execute(
      actor,
      'POST /admin/ai-settings/reset',
      idempotencyKey,
      input,
      async (tx) => {
        await tx.query('SELECT pg_advisory_xact_lock($1)', [AI_SETTINGS_LOCK]);
        const existing = await this.repo.findRow(tx, 'update');
        const currentVersion = existing ? existing.version : 0;
        checkVersion(currentVersion, input.version);

        const now = this.clock.now();
        const saved = await this.repo.resetRow(tx, actor.id, now);
        await this.resetExtendedRow(tx);

        await appendAudit(tx, actor, 'ai.settings.reset', 'ai_settings', null, {
          previous_version: currentVersion,
          version: saved.version,
        });

        const resolved = this.resolveFromRow({
          ...saved,
          fallback_model: null,
          reasoning_effort: 'low',
          audio_provider: 'disabled',
          audio_api_url: null,
          audio_model: null,
          audio_tts_model: null,
          audio_api_key_encrypted: null,
        });
        latestResolved = resolved;
        return { status: 200, body: this.toAdminView(resolved) };
      },
      () => {
        requirePermission(actor, 'ai.settings.manage');
      },
    );

    if (latestResolved) {
      this.cacheResolved(latestResolved);
    }

    return {
      status: result.status,
      body: result.body as AiSettingsView,
    };
  }

  private async recordTestAudit(actor: Actor, result: TestAiSettingsView): Promise<void> {
    await appendAudit(this.db, actor, 'ai.settings.tested', 'ai_settings', null, {
      provider: result.provider,
      model: result.model,
      ok: result.ok,
      latency_ms: result.latency_ms,
      error_code: result.error_code,
    });
  }

  async testConnection(actor: Actor, input: TestAiSettingsInput): Promise<TestAiSettingsView> {
    requirePermission(actor, 'ai.settings.manage');
    await this.throttleStore.hit(
      `ai-settings-test:${actor.id}`,
      TEST_RATE_LIMIT,
      TEST_RATE_WINDOW_MS,
      this.clock.now().getTime(),
    );

    const effective = await this.getEffective();
    const executionMode = input.execution_mode ?? effective.execution_mode;
    const provider = input.provider ?? effective.provider;
    const model = input.model ?? effective.model;
    const probeApiUrl = input.api_url !== undefined ? input.api_url : effective.api_url;
    const probeTargetUrl = probeApiUrl ?? defaultEndpointForProvider(provider);
    const isOpenRouterTarget = provider === 'openai_compatible' && isOpenRouterUrl(probeTargetUrl);
    const isReasoningProbe =
      isOpenRouterTarget || isLikelyReasoningModel(model) || input.reasoning_effort !== undefined;
    const defaultProbeTimeoutMs = isReasoningProbe
      ? Math.max(effective.timeout_ms, TEST_MAX_TIMEOUT_MS)
      : effective.timeout_ms;
    const timeoutMs = Math.min(input.timeout_ms ?? defaultProbeTimeoutMs, TEST_MAX_TIMEOUT_MS);

    if (executionMode === 'disabled') {
      const result: TestAiSettingsView = {
        ok: false,
        provider,
        model,
        latency_ms: 0,
        message: 'Chế độ thực thi AI đang ở trạng thái tắt (disabled).',
        error_code: 'AI_DISABLED',
      };
      await this.recordTestAudit(actor, result);
      return result;
    }

    if (provider === 'deterministic_fixture') {
      const result: TestAiSettingsView =
        executionMode === 'live'
          ? {
              ok: false,
              provider,
              model,
              latency_ms: 0,
              message: 'Chế độ live không thể sử dụng deterministic_fixture.',
              error_code: 'INVALID_AI_CONFIGURATION',
            }
          : {
              ok: true,
              provider,
              model,
              latency_ms: 0,
              message: 'Chế độ giả lập nội bộ (deterministic fixture) hoạt động bình thường.',
              error_code: null,
            };
      await this.recordTestAudit(actor, result);
      return result;
    }

    if (
      input.api_url !== undefined &&
      input.api_url !== null &&
      !isSafeOutboundHttpsUrl(input.api_url)
    ) {
      throw new AppError(
        400,
        'INVALID_AI_ENDPOINT',
        'AI API URL must be a safe public HTTPS URL without credentials',
      );
    }

    const nextApiUrl = input.api_url !== undefined ? input.api_url : effective.api_url;
    const targetUrl = nextApiUrl ?? defaultEndpointForProvider(provider);
    if (!isSafeOutboundHttpsUrl(targetUrl)) {
      throw new AppError(
        400,
        'INVALID_AI_ENDPOINT',
        'AI API URL must be a safe public HTTPS URL without credentials',
      );
    }

    const endpointChanged =
      provider !== effective.provider ||
      normalizeEndpointForComparison(provider, nextApiUrl) !==
        normalizeEndpointForComparison(effective.provider, effective.api_url);
    if (effective.api_key && endpointChanged && !input.api_key) {
      throw new AppError(
        400,
        'API_KEY_REQUIRED_FOR_URL_CHANGE',
        'An explicit api_key is required when testing a different provider or api_url',
      );
    }

    const apiKey = input.api_key ?? effective.api_key;
    if (!apiKey) {
      const result: TestAiSettingsView = {
        ok: false,
        provider,
        model,
        latency_ms: 0,
        message: 'Thiếu API key để kiểm tra kết nối trực tiếp.',
        error_code: 'MISSING_API_KEY',
      };
      await this.recordTestAudit(actor, result);
      return result;
    }

    const fetchImpl = this.fetchFn ?? fetch;
    const startedAt = Date.now();
    let testResult: TestAiSettingsView;

    try {
      let response: Response;
      if (provider === 'gemini_rest') {
        const base = new URL(targetUrl);
        const endpoint = new URL(
          `/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          base.origin,
        );
        response = await safeOutboundFetch(
          endpoint.href,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': apiKey,
            },
            body: JSON.stringify({
              contents: [{ role: 'user', parts: [{ text: 'Reply with OK.' }] }],
              generationConfig: {
                maxOutputTokens: 8,
                temperature: 0,
              },
            }),
          },
          { fetchFn: fetchImpl, dnsLookup: this.dnsLookup, timeoutMs },
        );
      } else {
        const endpoint = new URL(targetUrl);
        const isOpenRouter = isOpenRouterUrl(endpoint.href);
        const disableNvidiaThinking =
          isNvidiaNimUrl(endpoint.href) &&
          input.reasoning_effort !== 'medium' &&
          input.reasoning_effort !== 'high';
        const useReasoningSettings =
          isOpenRouter || isLikelyReasoningModel(model) || input.reasoning_effort !== undefined;
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(isOpenRouter
            ? {
                'HTTP-Referer': OPENROUTER_HTTP_REFERER,
                'X-Title': OPENROUTER_X_TITLE,
              }
            : {}),
        };
        const body: Record<string, unknown> = {
          model,
          max_tokens: useReasoningSettings ? 128 : 8,
          temperature: 0,
          messages: [{ role: 'user', content: 'Reply with OK.' }],
          ...(isOpenRouter || input.reasoning_effort !== undefined
            ? { reasoning: { effort: input.reasoning_effort ?? 'low' } }
            : {}),
          ...(disableNvidiaThinking ? { chat_template_kwargs: { enable_thinking: false } } : {}),
        };
        response = await safeOutboundFetch(
          endpoint.href,
          {
            method: 'POST',
            headers,
            body: JSON.stringify(body),
          },
          { fetchFn: fetchImpl, dnsLookup: this.dnsLookup, timeoutMs },
        );
        if (disableNvidiaThinking && (response.status === 400 || response.status === 422)) {
          const errorSnippet = await response
            .text()
            .then((text) => text.slice(0, 1024))
            .catch(() => '');
          if (isUnsupportedChatTemplateKwargsError(errorSnippet)) {
            const retryBody = { ...body };
            delete retryBody.chat_template_kwargs;
            response = await safeOutboundFetch(
              endpoint.href,
              {
                method: 'POST',
                headers,
                body: JSON.stringify(retryBody),
              },
              { fetchFn: fetchImpl, dnsLookup: this.dnsLookup, timeoutMs },
            );
          }
        }
      }

      const latencyMs = Math.max(0, Date.now() - startedAt);
      await response.body?.cancel().catch(() => undefined);

      if (response.ok) {
        testResult = {
          ok: true,
          provider,
          model,
          latency_ms: latencyMs,
          message: 'Kết nối nhà cung cấp AI thành công.',
          error_code: null,
        };
      } else {
        testResult = {
          ok: false,
          provider,
          model,
          latency_ms: latencyMs,
          message: `Nhà cung cấp AI phản hồi mã lỗi HTTP ${response.status}.`,
          error_code: `HTTP_${response.status}`,
        };
      }
    } catch (error) {
      if (
        error instanceof OutboundDestinationError &&
        (error.code === 'invalid_endpoint' || error.code === 'dns_lookup_failed')
      ) {
        throw new AppError(400, 'INVALID_AI_ENDPOINT', error.message);
      }
      const latencyMs = Math.max(0, Date.now() - startedAt);
      if (
        (error instanceof OutboundDestinationError && error.code === 'dns_timeout') ||
        isAbortOrTimeoutError(error)
      ) {
        testResult = {
          ok: false,
          provider,
          model,
          latency_ms: latencyMs,
          message: 'Kết nối tới nhà cung cấp AI quá thời gian chờ.',
          error_code: 'AI_PROVIDER_TIMEOUT',
        };
      } else if (isRedirectError(error)) {
        testResult = {
          ok: false,
          provider,
          model,
          latency_ms: latencyMs,
          message: 'Chuyển hướng HTTP không được phép khi kết nối nhà cung cấp AI.',
          error_code: 'AI_REDIRECT_REJECTED',
        };
      } else {
        testResult = {
          ok: false,
          provider,
          model,
          latency_ms: latencyMs,
          message: 'Không thể thiết lập kết nối mạng tới nhà cung cấp AI.',
          error_code: 'AI_PROVIDER_ERROR',
        };
      }
    }

    await this.recordTestAudit(actor, testResult);
    return testResult;
  }
}
