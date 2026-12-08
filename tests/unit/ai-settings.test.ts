import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import type https from 'node:https';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import * as zlib from 'node:zlib';
import { brotliCompressSync, deflateSync, gzipSync } from 'node:zlib';
import { parse } from '../../apps/api/src/bootstrap/input';
import {
  aiSettingsOutput,
  resetAiSettingsInput,
  testAiSettingsInput,
  updateAiSettingsInput,
} from '../../apps/api/src/modules/ai/ai-settings.dto';
import { AiSettingsService } from '../../apps/api/src/modules/ai/application/ai-settings.service';
import { buildSanitizedAiContext } from '../../apps/api/src/modules/ai/domain/context-sanitizer';
import {
  decryptSecret,
  deriveAiSettingsKey,
  encryptSecret,
  maskApiKey,
} from '../../apps/api/src/modules/ai/domain/secret-box';
import {
  AI_DNS_LOOKUP,
  OutboundDestinationError,
  buildHttpsRequestOptions,
  buildPinnedLookup,
  resolveAndAssertSafeOutboundUrl,
  safeOutboundFetch,
  type DnsLookupLike,
  type FetchLike,
} from '../../apps/api/src/modules/ai/infrastructure/ai-fetch';
import {
  AiProviderException,
  AiProviderRegistry,
  selectAiAdapter,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { AiSettingsRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-settings.repository';
import type { AiRuntimeSettingsRow } from '../../apps/api/src/modules/ai/infrastructure/ai-settings.repository';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';
import { MemoryThrottleStore } from '../../apps/api/src/shared/authorization/throttle-store';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig, isSafeOutboundHttpsUrl } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';

function makeConfig(overrides: Record<string, string | undefined> = {}): AppConfig {
  return new AppConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/fluentduo_test',
    APP_ORIGIN: 'https://test.example.invalid',
    CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
    ...overrides,
  });
}

function makeActor(role: 'admin' | 'teacher' | 'student' = 'admin'): Actor {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    roles: [role],
    permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
    display_name: role === 'admin' ? 'Admin User' : 'Other User',
    email: `${role}@example.invalid`,
    must_change_password: false,
    session_id: '22222222-2222-4222-8222-222222222222',
    csrf_token_hash: '0'.repeat(64),
  };
}

class FixedClock extends Clock {
  private current = new Date('2026-11-26T10:00:00.000Z');
  override now(): Date {
    return new Date(this.current.getTime());
  }
  advanceMs(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

interface StoredAuditEvent {
  action: string;
  entity_type: string;
  entity_id: string | null;
  safe_metadata: Record<string, unknown>;
}

class InMemoryAiSettingsHarness {
  row: AiRuntimeSettingsRow | null = null;
  audits: StoredAuditEvent[] = [];
  queries: string[] = [];
  private readonly idemRecords = new Map<
    string,
    { request_hash: string; response_status: number | null; response_body: unknown }
  >();
  readonly clock = new FixedClock();
  readonly throttleStore = new MemoryThrottleStore();
  readonly repo = new AiSettingsRepository();

  readonly db: Database;
  readonly idem: Idempotency;

  constructor(private readonly failReads = false) {
    const sqlClient: SqlClient = {
      query: async <T extends object = Record<string, unknown>>(
        sql: string,
        values: readonly unknown[] = [],
      ): Promise<{ rows: T[]; rowCount: number | null }> => {
        this.queries.push(sql);
        if (this.failReads && sql.includes('FROM ai_runtime_settings')) {
          throw new Error('DB unavailable');
        }
        if (sql.includes('INSERT INTO idempotency_records')) {
          const key = `${String(values[0])}:${String(values[1])}:${String(values[2])}`;
          if (this.idemRecords.has(key)) {
            return { rows: [], rowCount: 0 };
          }
          this.idemRecords.set(key, {
            request_hash: String(values[3]),
            response_status: null,
            response_body: null,
          });
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('FROM idempotency_records')) {
          const key = `${String(values[0])}:${String(values[1])}:${String(values[2])}`;
          const found = this.idemRecords.get(key);
          if (!found) return { rows: [], rowCount: 0 };
          return {
            rows: [{ ...found, expired: false } as unknown as T],
            rowCount: 1,
          };
        }
        if (sql.includes('UPDATE idempotency_records')) {
          const key = `${String(values[0])}:${String(values[1])}:${String(values[2])}`;
          const existing = this.idemRecords.get(key);
          if (existing) {
            existing.response_status = Number(values[3]);
            existing.response_body = JSON.parse(String(values[4])) as unknown;
          }
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('FROM ai_runtime_settings')) {
          return {
            rows: this.row ? [this.row as unknown as T] : [],
            rowCount: this.row ? 1 : 0,
          };
        }
        if (sql.includes('INSERT INTO ai_runtime_settings')) {
          const hasValues = values.length === 19;
          const nextVersion = this.row ? this.row.version + 1 : 1;
          if (hasValues) {
            const updatedAt = values[18] as Date;
            this.row = {
              id: 1,
              ai_enabled: values[0] as boolean | null,
              execution_mode: values[1] as AiRuntimeSettingsRow['execution_mode'],
              provider: values[2] as AiRuntimeSettingsRow['provider'],
              api_url: values[3] as string | null,
              api_key_ciphertext: values[4] as string | null,
              api_key_hint: values[5] as string | null,
              model: values[6] as string | null,
              daily_user_limit: values[7] as number | null,
              learner_daily_limit: values[8] as number | null,
              max_input_chars: values[9] as number | null,
              max_audio_bytes: values[10] as number | null,
              audio_mode: values[11] as AiRuntimeSettingsRow['audio_mode'],
              consent_default: values[12] as AiRuntimeSettingsRow['consent_default'],
              tts_model: values[13] as string | null,
              tts_voice: values[14] as string | null,
              tts_api_url: values[15] as string | null,
              timeout_ms: values[16] as number | null,
              version: nextVersion,
              updated_by: values[17] as string,
              updated_at: updatedAt.toISOString(),
              updated_by_name: 'Admin User',
            };
          } else {
            const updatedAt = values[1] as Date;
            this.row = {
              id: 1,
              ai_enabled: null,
              execution_mode: null,
              provider: null,
              api_url: null,
              api_key_ciphertext: null,
              api_key_hint: null,
              model: null,
              daily_user_limit: null,
              learner_daily_limit: null,
              max_input_chars: null,
              max_audio_bytes: null,
              audio_mode: null,
              consent_default: null,
              tts_model: null,
              tts_voice: null,
              tts_api_url: null,
              timeout_ms: null,
              version: nextVersion,
              updated_by: values[0] as string,
              updated_at: updatedAt.toISOString(),
              updated_by_name: 'Admin User',
            };
          }
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO audit_events')) {
          this.audits.push({
            action: String(values[2]),
            entity_type: String(values[3]),
            entity_id: (values[4] as string | null) ?? null,
            safe_metadata: JSON.parse(String(values[6])) as Record<string, unknown>,
          });
          return { rows: [], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      },
    };

    const mockDb = {
      query: sqlClient.query.bind(sqlClient),
      async transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
        const tx = {
          query: sqlClient.query.bind(sqlClient),
        } as unknown as Transaction;
        return work(tx);
      },
    };

    this.db = mockDb as unknown as Database;
    this.idem = new Idempotency(this.db);
  }

  createService(
    config = makeConfig(),
    fetchFn?: FetchLike,
    dnsLookup?: DnsLookupLike,
  ): AiSettingsService {
    return new AiSettingsService(
      this.db,
      config,
      this.clock,
      this.idem,
      this.repo,
      this.throttleStore,
      fetchFn,
      dnsLookup,
    );
  }
}

function baseUpdatePayload(overrides: Partial<Record<string, unknown>> = {}) {
  return parse(updateAiSettingsInput, {
    version: 0,
    ai_enabled: true,
    execution_mode: 'fixture',
    provider: 'deterministic_fixture',
    api_url: null,
    model: 'fluentduo-fixture-v1',
    daily_user_limit: 30,
    learner_daily_limit: 25,
    max_input_chars: 12000,
    max_audio_bytes: 5242880,
    audio_mode: 'browser_only',
    consent_default: 'allowed',
    tts_model: null,
    tts_voice: null,
    tts_api_url: null,
    timeout_ms: 8000,
    ...overrides,
  });
}

test('secret-box derives deterministic HKDF-SHA256 keys, round-trips AES-256-GCM, and rejects tampering', () => {
  const configDefault = makeConfig();
  const keyFromCsrf = deriveAiSettingsKey(configDefault.env);
  const keyFromCsrf2 = deriveAiSettingsKey(configDefault.env);
  assert.equal(keyFromCsrf.byteLength, 32);
  assert.equal(keyFromCsrf.equals(keyFromCsrf2), true);

  const configCustom = makeConfig({
    AI_SETTINGS_ENCRYPTION_KEY: 'custom-ai-settings-encryption-key-32-chars',
  });
  const keyCustom = deriveAiSettingsKey(configCustom.env);
  assert.equal(keyCustom.byteLength, 32);
  assert.equal(keyCustom.equals(keyFromCsrf), false);

  const secret = 'test-live-token-value-9876543210';
  const env1 = encryptSecret(secret, keyCustom);
  const env2 = encryptSecret(secret, keyCustom);
  assert.notEqual(env1, env2);
  assert.ok(env1.startsWith('v1:'));
  assert.equal(decryptSecret(env1, keyCustom), secret);
  assert.equal(decryptSecret(env2, keyCustom), secret);

  const parts = env1.split(':');
  const tamperedCipher = `${parts[0]}:${parts[1]}:${parts[2]}:${Buffer.from('tampered-cipher').toString('base64url')}`;
  assert.throws(() => decryptSecret(tamperedCipher, keyCustom));
  assert.throws(() => decryptSecret(env1, keyFromCsrf));
  assert.throws(() => decryptSecret(`v2:${parts[1]}:${parts[2]}:${parts[3]}`, keyCustom));

  assert.equal(maskApiKey('123456'), '••••');
  assert.equal(maskApiKey('test-1234567890'), '••••7890');
});

test('DTO schemas normalize empty strings, block SSRF URLs, and reject conflicting key flags', () => {
  const normalized = parse(updateAiSettingsInput, {
    version: 0,
    ai_enabled: true,
    execution_mode: 'fixture',
    provider: 'deterministic_fixture',
    api_url: '   ',
    model: '  gemini-2.5-flash  ',
    daily_user_limit: 40,
    learner_daily_limit: 20,
    max_input_chars: 15000,
    max_audio_bytes: 5242880,
    audio_mode: 'browser_only',
    consent_default: 'allowed',
    tts_model: '',
    tts_voice: '   ',
    tts_api_url: '',
    timeout_ms: 8000,
  });
  assert.equal(normalized.api_url, null);
  assert.equal(normalized.tts_model, null);
  assert.equal(normalized.tts_voice, null);
  assert.equal(normalized.tts_api_url, null);
  assert.equal(normalized.model, 'gemini-2.5-flash');

  for (const badUrl of [
    'http://api.openai.com/v1/chat/completions',
    'https://localhost/v1',
    'https://127.0.0.1/v1',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.5/v1',
    'https://192.168.1.10/v1',
    'https://user:pass@api.openai.com/v1',
  ]) {
    assert.throws(
      () => parse(updateAiSettingsInput, { ...baseUpdatePayload(), api_url: badUrl }),
      (err: unknown) => err instanceof AppError && err.status === 422,
    );
    assert.throws(
      () => parse(updateAiSettingsInput, { ...baseUpdatePayload(), tts_api_url: badUrl }),
      (err: unknown) => err instanceof AppError && err.status === 422,
    );
    assert.throws(
      () => parse(testAiSettingsInput, { api_url: badUrl }),
      (err: unknown) => err instanceof AppError && err.status === 422,
    );
  }

  assert.throws(() =>
    parse(updateAiSettingsInput, {
      ...baseUpdatePayload(),
      api_key: 'test-valid-dummy-key',
      clear_api_key: true,
    }),
  );
  assert.throws(() =>
    parse(updateAiSettingsInput, {
      ...baseUpdatePayload(),
      api_key: 'REPLACE_WITH_API_KEY',
    }),
  );
  assert.throws(() =>
    parse(updateAiSettingsInput, {
      ...baseUpdatePayload(),
      api_key: 'short',
    }),
  );
});

test('non-admin actors are forbidden and secrets never leak in views, defaults, or audit events', async () => {
  const harness = new InMemoryAiSettingsHarness();
  const envSecret = 'test-env-dummy-value-never-leak-9999';
  const dbSecret = 'test-db-dummy-value-never-leak-4321';
  const config = makeConfig({
    AI_API_KEY: envSecret,
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_MODEL: 'gpt-4o-mini',
  });
  const service = harness.createService(config);

  await assert.rejects(
    () => service.getAdminView(makeActor('teacher')),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
  await assert.rejects(
    () => service.testConnection(makeActor('student'), {}),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );

  const initialView = await service.getAdminView(makeActor('admin'));
  assert.equal(aiSettingsOutput.parse(initialView).api_key_source, 'env');
  assert.equal(initialView.api_key_configured, true);
  assert.equal(initialView.api_key_hint, '••••9999');
  assert.equal(initialView.has_overrides, false);
  assert.equal(JSON.stringify(initialView).includes(envSecret), false);

  const updated = await service.updateSettings(
    makeActor('admin'),
    baseUpdatePayload({
      version: 0,
      execution_mode: 'live',
      provider: 'gemini_rest',
      model: 'gemini-2.5-flash',
      api_key: dbSecret,
    }),
    randomUUID(),
  );
  assert.equal(updated.status, 200);
  assert.equal(updated.body.api_key_source, 'database');
  assert.equal(updated.body.api_key_hint, '••••4321');
  assert.equal(updated.body.has_overrides, true);
  assert.equal(updated.body.version, 1);

  const serializedView = JSON.stringify(updated.body);
  assert.equal(serializedView.includes(dbSecret), false);
  assert.equal(serializedView.includes(envSecret), false);
  assert.equal(serializedView.includes(harness.row?.api_key_ciphertext ?? 'NONE'), false);

  const serializedAudits = JSON.stringify(harness.audits);
  assert.equal(serializedAudits.includes(dbSecret), false);
  assert.equal(serializedAudits.includes(envSecret), false);
  assert.equal(serializedAudits.includes(harness.row?.api_key_ciphertext ?? 'NONE'), false);
  assert.equal(harness.audits[0]?.action, 'ai.settings.updated');
});

test('live mode rejects deterministic_fixture and missing effective API key', async () => {
  const harness = new InMemoryAiSettingsHarness();
  const service = harness.createService(makeConfig());
  const admin = makeActor('admin');

  await assert.rejects(
    () =>
      service.updateSettings(
        admin,
        baseUpdatePayload({
          execution_mode: 'live',
          provider: 'deterministic_fixture',
          api_key: 'test-some-valid-dummy-key',
        }),
        randomUUID(),
      ),
    (err: unknown) => err instanceof AppError && err.status === 400,
  );

  await assert.rejects(
    () =>
      service.updateSettings(
        admin,
        baseUpdatePayload({
          execution_mode: 'live',
          provider: 'gemini_rest',
          model: 'gemini-2.5-flash',
        }),
        randomUUID(),
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 400 && err.code === 'AI_API_KEY_REQUIRED',
  );
});

test('resetSettings preserves singleton row with monotonic version and enforces 409 conflict', async () => {
  const harness = new InMemoryAiSettingsHarness();
  const service = harness.createService(makeConfig());
  const admin = makeActor('admin');

  const v1 = await service.updateSettings(
    admin,
    baseUpdatePayload({
      version: 0,
      model: 'custom-model-v1',
      api_key: 'test-custom-dummy-key-8888',
    }),
    randomUUID(),
  );
  assert.equal(v1.body.version, 1);
  assert.equal(v1.body.has_overrides, true);

  await assert.rejects(
    () => service.updateSettings(admin, baseUpdatePayload({ version: 0 }), randomUUID()),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'VERSION_CONFLICT',
  );

  const reset = await service.resetSettings(
    admin,
    parse(resetAiSettingsInput, { version: 1 }),
    randomUUID(),
  );
  assert.equal(reset.status, 200);
  assert.notEqual(harness.row, null);
  assert.equal(reset.body.version, 2);
  assert.equal(reset.body.has_overrides, false);
  assert.equal(reset.body.api_key_configured, false);
  assert.equal(reset.body.api_key_source, 'none');
  assert.equal(reset.body.model, 'fluentduo-fixture-v1');
  assert.equal(harness.audits.at(-1)?.action, 'ai.settings.reset');

  await assert.rejects(
    () => service.resetSettings(admin, { version: 1 }, randomUUID()),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'VERSION_CONFLICT',
  );

  const v3 = await service.updateSettings(
    admin,
    baseUpdatePayload({ version: 2, daily_user_limit: 55 }),
    randomUUID(),
  );
  assert.equal(v3.body.version, 3);
  assert.equal(v3.body.daily_user_limit, 55);
});

test('testConnection blocks saved-key exfiltration on unsaved URL change and handles providers safely', async () => {
  const harness = new InMemoryAiSettingsHarness();
  const savedKey = 'test-saved-gemini-key-123456';
  const explicitNewKey = 'test-explicit-new-key-654321';
  const calls: Array<{
    url: string;
    headers: Record<string, string>;
    body: string;
    redirect?: string | undefined;
  }> = [];

  const mockFetch: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push({
      url,
      headers,
      body: String(init?.body ?? ''),
      redirect: init?.redirect,
    });
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const service = harness.createService(makeConfig(), mockFetch);
  const admin = makeActor('admin');

  await service.updateSettings(
    admin,
    baseUpdatePayload({
      version: 0,
      execution_mode: 'live',
      provider: 'gemini_rest',
      api_url: 'https://generativelanguage.googleapis.com',
      api_key: savedKey,
      model: 'gemini-2.5-flash',
    }),
    randomUUID(),
  );

  // Saved-key exfiltration block: changing api_url without providing api_key must fail 400 and never call fetch
  await assert.rejects(
    () =>
      service.testConnection(admin, {
        provider: 'gemini_rest',
        api_url: 'https://attacker.example.com',
      }),
    (err: unknown) =>
      err instanceof AppError &&
      err.status === 400 &&
      err.code === 'API_KEY_REQUIRED_FOR_URL_CHANGE',
  );
  assert.equal(calls.length, 0);

  // SSRF check directly in service even if DTO bypassed
  await assert.rejects(
    () =>
      service.testConnection(admin, {
        provider: 'openai_compatible',
        api_url: 'https://127.0.0.1/v1/chat/completions',
        api_key: explicitNewKey,
      }),
    (err: unknown) =>
      err instanceof AppError && err.status === 400 && err.code === 'INVALID_AI_ENDPOINT',
  );
  assert.equal(calls.length, 0);

  // Same URL uses saved DB key cleanly with redirect: 'error'
  const geminiResult = await service.testConnection(admin, {});
  assert.equal(geminiResult.ok, true);
  assert.equal(geminiResult.provider, 'gemini_rest');
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.headers['x-goog-api-key'], savedKey);
  assert.equal(calls[0]?.redirect, 'error');
  assert.equal(
    calls[0]?.url,
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
  );
  assert.ok(calls[0]?.body.includes('"maxOutputTokens":8'));

  // Different URL WITH explicit api_key sends ONLY explicit key, never saved key
  const openaiResult = await service.testConnection(admin, {
    provider: 'openai_compatible',
    api_url: 'https://custom-proxy.example.com/v1/chat/completions',
    api_key: explicitNewKey,
    model: 'gpt-4o-mini',
  });
  assert.equal(openaiResult.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[1]?.headers.Authorization, `Bearer ${explicitNewKey}`);
  assert.equal(calls[1]?.redirect, 'error');
  assert.ok(calls[1]?.body.includes('"max_tokens":8'));

  // Deterministic fixture returns instant ok without network
  const fixtureResult = await service.testConnection(admin, {
    execution_mode: 'fixture',
    provider: 'deterministic_fixture',
  });
  assert.equal(fixtureResult.ok, true);
  assert.equal(calls.length, 2);
});

test('testConnection enforces 10/min rate limit and handles unreadable ciphertext fallback gracefully', async () => {
  const harness = new InMemoryAiSettingsHarness();
  const envFallbackKey = 'test-env-fallback-key-7777';
  const service = harness.createService(
    makeConfig({ AI_PROVIDER: 'openai_compatible', AI_API_KEY: envFallbackKey }),
  );
  const admin = makeActor('admin');

  for (let i = 0; i < 10; i++) {
    const res = await service.testConnection(admin, {
      execution_mode: 'fixture',
      provider: 'deterministic_fixture',
    });
    assert.equal(res.ok, true);
  }
  await assert.rejects(
    () =>
      service.testConnection(admin, {
        execution_mode: 'fixture',
        provider: 'deterministic_fixture',
      }),
    (err: unknown) => err instanceof AppError && err.status === 429 && err.code === 'RATE_LIMITED',
  );

  // Corrupted DB ciphertext must not crash and must fall back to env key
  harness.row = {
    id: 1,
    ai_enabled: true,
    execution_mode: 'live',
    provider: 'openai_compatible',
    api_url: null,
    api_key_ciphertext: 'v1:corrupted:auth-tag:payload',
    api_key_hint: '••••0000',
    model: 'gpt-4o-mini',
    daily_user_limit: null,
    learner_daily_limit: null,
    max_input_chars: null,
    max_audio_bytes: null,
    audio_mode: null,
    consent_default: null,
    tts_model: null,
    tts_voice: null,
    tts_api_url: null,
    timeout_ms: null,
    version: 5,
    updated_by: admin.id,
    updated_at: '2026-11-26T10:00:00.000Z',
    updated_by_name: 'Admin User',
  };

  const view = await service.getAdminView(admin);
  assert.equal(view.api_key_unreadable, true);
  assert.equal(view.api_key_source, 'env');
  assert.equal(view.api_key_configured, true);
  assert.equal(view.api_key_hint, '••••7777');
});

test('AiProviderRegistry reflects runtime settings updates and onModuleInit handles offline DB safely', async () => {
  const offlineHarness = new InMemoryAiSettingsHarness(true);
  const offlineService = offlineHarness.createService(makeConfig());
  offlineService.onModuleInit();
  await new Promise((resolve) => setTimeout(resolve, 75));
  offlineService.onModuleDestroy();
  assert.equal(offlineService.getEffectiveSync().model, 'fluentduo-fixture-v1');

  const harness = new InMemoryAiSettingsHarness();
  const config = makeConfig({ AI_ENABLED: 'true', AI_EXECUTION_MODE: 'fixture' });
  const settingsService = harness.createService(config);
  const registry = new AiProviderRegistry(config, undefined, settingsService);

  assert.equal(registry.isEnabled(), true);
  assert.equal(registry.modeSummary().model, 'fluentduo-fixture-v1');

  const admin = makeActor('admin');
  await settingsService.updateSettings(
    admin,
    baseUpdatePayload({
      version: 0,
      ai_enabled: true,
      execution_mode: 'live',
      provider: 'gemini_rest',
      api_key: 'test-runtime-gemini-key-5555',
      model: 'gemini-2.5-pro',
      daily_user_limit: 88,
      consent_default: 'required',
      timeout_ms: 20000,
    }),
    randomUUID(),
  );

  await registry.refreshConfig();
  assert.equal(registry.isEnabled(), true);
  assert.equal(registry.consentDefault(), 'required');
  assert.equal(registry.workerLeaseSeconds(), 60);
  assert.equal(registry.modeSummary().provider, 'gemini_rest');
  assert.equal(registry.modeSummary().model, 'gemini-2.5-pro');
  assert.equal(registry.modeSummary().daily_limit, 88);
  assert.equal(registry.resolveAdapter()?.provider, 'gemini_rest');

  await settingsService.resetSettings(admin, { version: 1 }, randomUUID());
  await registry.refreshConfig();
  assert.equal(registry.modeSummary().provider, 'deterministic_fixture');
  assert.equal(registry.modeSummary().model, 'fluentduo-fixture-v1');
  assert.equal(registry.consentDefault(), 'allowed');
});

test('AiSettingsService acquires advisory lock, guards stored key across provider/URL changes, and blocks DNS-resolved private IPs', async () => {
  assert.equal(typeof AI_DNS_LOOKUP, 'symbol');
  assert.equal(isSafeOutboundHttpsUrl('https://224.0.0.1/v1'), false);
  assert.equal(isSafeOutboundHttpsUrl('https://[ff02::1]/v1'), false);

  const harness = new InMemoryAiSettingsHarness();
  const service = harness.createService(
    makeConfig({ AI_ENABLED: 'true', AI_EXECUTION_MODE: 'fixture' }),
    async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    async (hostname) => {
      if (hostname === 'rebind-private.example') {
        return [{ address: '10.0.0.12', family: 4 }];
      }
      if (hostname === 'rebind-multicast.example') {
        return [{ address: '224.0.0.1', family: 4 }];
      }
      if (hostname === 'rebind-v6-multicast.example') {
        return [{ address: 'ff02::1', family: 6 }];
      }
      if (hostname === 'dns-fail.example') {
        throw new Error('ENOTFOUND');
      }
      return [{ address: '93.184.216.34', family: 4 }];
    },
  );
  const admin = makeActor('admin');

  // Seed DB API key on gemini_rest
  await service.updateSettings(
    admin,
    baseUpdatePayload({
      version: 0,
      provider: 'gemini_rest',
      model: 'gemini-2.5-flash',
      api_key: 'test-seed-gemini-123456',
    }),
    randomUUID(),
  );
  assert.ok(harness.queries.some((q) => q.includes('pg_advisory_xact_lock')));

  // Same provider and same api_url preserves key
  const sameEndpoint = await service.updateSettings(
    admin,
    baseUpdatePayload({
      version: 1,
      provider: 'gemini_rest',
      model: 'gemini-2.5-pro',
    }),
    randomUUID(),
  );
  assert.equal(sameEndpoint.body.api_key_source, 'database');

  // Changing api_url or provider with stored DB key requires explicit api_key or clear_api_key=true
  await assert.rejects(
    () =>
      service.updateSettings(
        admin,
        baseUpdatePayload({
          version: 2,
          provider: 'openai_compatible',
          api_url: 'https://evil-collector.example/v1/chat/completions',
          model: 'gpt-4o-mini',
        }),
        randomUUID(),
      ),
    (err: unknown) =>
      err instanceof AppError &&
      err.status === 400 &&
      err.code === 'API_KEY_REQUIRED_FOR_URL_CHANGE',
  );

  // Supplying clear_api_key=true allows provider/URL switch without leaking previous key
  const cleared = await service.updateSettings(
    admin,
    baseUpdatePayload({
      version: 2,
      provider: 'openai_compatible',
      api_url: 'https://api.openai.com/v1/chat/completions',
      model: 'gpt-4o-mini',
      clear_api_key: true,
    }),
    randomUUID(),
  );
  assert.equal(cleared.body.api_key_source, 'none');

  // DNS SSRF protection blocks private, multicast, and unresolvable hostnames
  const probeApiKey = 'fixture-key-0000';
  for (const blockedUrl of [
    'https://rebind-private.example/v1/chat/completions',
    'https://rebind-multicast.example/v1/chat/completions',
    'https://rebind-v6-multicast.example/v1/chat/completions',
    'https://dns-fail.example/v1/chat/completions',
  ]) {
    await assert.rejects(
      () =>
        service.testConnection(admin, {
          execution_mode: 'live',
          provider: 'openai_compatible',
          api_url: blockedUrl,
          api_key: probeApiKey,
          model: 'gpt-4o-mini',
        }),
      (err: unknown) =>
        err instanceof AppError && err.status === 400 && err.code === 'INVALID_AI_ENDPOINT',
    );
  }

  // Public DNS IP proceeds to probe cleanly
  const publicProbe = await service.testConnection(admin, {
    execution_mode: 'live',
    provider: 'openai_compatible',
    api_url: 'https://public-ai.example/v1/chat/completions',
    api_key: probeApiKey,
    model: 'gpt-4o-mini',
  });
  assert.equal(publicProbe.ok, true);

  const lockCountBeforeReset = harness.queries.filter((q) =>
    q.includes('pg_advisory_xact_lock'),
  ).length;
  await service.resetSettings(admin, { version: 3 }, randomUUID());
  const lockCountAfterReset = harness.queries.filter((q) =>
    q.includes('pg_advisory_xact_lock'),
  ).length;
  assert.ok(lockCountAfterReset > lockCountBeforeReset);
});

test('endpoint-change key guard covers tts_api_url, env keys, and DNS timeout/SSRF at runtime', async () => {
  const admin = makeActor('admin');
  const fixtureKey = 'fixture-key-0000';

  // 1. Stored DB key blocks changing only tts_api_url without explicit key/clear
  const dbKeyHarness = new InMemoryAiSettingsHarness();
  const dbKeyService = dbKeyHarness.createService(makeConfig());
  await dbKeyService.updateSettings(
    admin,
    baseUpdatePayload({
      version: 0,
      execution_mode: 'live',
      provider: 'openai_compatible',
      api_key: fixtureKey,
      model: 'gpt-4o-mini',
    }),
    randomUUID(),
  );
  await assert.rejects(
    () =>
      dbKeyService.updateSettings(
        admin,
        baseUpdatePayload({
          version: 1,
          execution_mode: 'live',
          provider: 'openai_compatible',
          model: 'gpt-4o-mini',
          tts_api_url: 'https://evil-tts.example/v1/audio/speech',
        }),
        randomUUID(),
      ),
    (err: unknown) =>
      err instanceof AppError &&
      err.status === 400 &&
      err.code === 'API_KEY_REQUIRED_FOR_URL_CHANGE',
  );

  // 2. Env AI_API_KEY + AI_API_URL baseline: saving same effective URL succeeds, changing api_url or tts_api_url fails unless explicit key supplied
  const envHarness = new InMemoryAiSettingsHarness();
  const envConfig = makeConfig({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: 'https://custom-env.example/v1/chat/completions',
    AI_API_KEY: fixtureKey,
    AI_MODEL: 'gpt-4o-mini',
  });
  const envService = envHarness.createService(envConfig);
  const sameEnvSave = await envService.updateSettings(
    admin,
    baseUpdatePayload({
      version: 0,
      execution_mode: 'live',
      provider: 'openai_compatible',
      api_url: 'https://custom-env.example/v1/chat/completions',
      model: 'gpt-4.1-mini',
    }),
    randomUUID(),
  );
  assert.equal(sameEnvSave.body.version, 1);

  await assert.rejects(
    () =>
      envService.updateSettings(
        admin,
        baseUpdatePayload({
          version: 1,
          execution_mode: 'live',
          provider: 'openai_compatible',
          api_url: 'https://other-host.example/v1/chat/completions',
          model: 'gpt-4.1-mini',
        }),
        randomUUID(),
      ),
    (err: unknown) =>
      err instanceof AppError &&
      err.status === 400 &&
      err.code === 'API_KEY_REQUIRED_FOR_URL_CHANGE',
  );

  await assert.rejects(
    () =>
      envService.updateSettings(
        admin,
        baseUpdatePayload({
          version: 1,
          execution_mode: 'live',
          provider: 'openai_compatible',
          api_url: 'https://custom-env.example/v1/chat/completions',
          tts_api_url: 'https://evil-tts.example/v1/audio/speech',
          model: 'gpt-4.1-mini',
        }),
        randomUUID(),
      ),
    (err: unknown) =>
      err instanceof AppError &&
      err.status === 400 &&
      err.code === 'API_KEY_REQUIRED_FOR_URL_CHANGE',
  );

  const explicitEnvOverride = await envService.updateSettings(
    admin,
    baseUpdatePayload({
      version: 1,
      execution_mode: 'live',
      provider: 'openai_compatible',
      api_url: 'https://other-host.example/v1/chat/completions',
      api_key: fixtureKey,
      model: 'gpt-4.1-mini',
    }),
    randomUUID(),
  );
  assert.equal(explicitEnvOverride.body.version, 2);

  // 3. Slow DNS lookup honors testConnection timeoutMs -> AI_PROVIDER_TIMEOUT
  const slowDnsHarness = new InMemoryAiSettingsHarness();
  const slowDnsService = slowDnsHarness.createService(
    makeConfig(),
    async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    async () => new Promise(() => {}),
  );
  const dnsTimeoutProbe = await slowDnsService.testConnection(admin, {
    execution_mode: 'live',
    provider: 'openai_compatible',
    api_url: 'https://slow-dns.example/v1/chat/completions',
    api_key: fixtureKey,
    model: 'gpt-4o-mini',
    timeout_ms: 1000,
  });
  assert.equal(dnsTimeoutProbe.ok, false);
  assert.equal(dnsTimeoutProbe.error_code, 'AI_PROVIDER_TIMEOUT');

  // 4. Runtime AiProviderRegistry & selectAiAdapter enforce DNS SSRF & timeout before fetchFn
  let fetchCalls = 0;
  const runtimeFetch: FetchLike = async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const blockedDns: DnsLookupLike = async () => [{ address: '10.1.2.3', family: 4 }];
  const runtimeCfg = makeConfig({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: 'https://rebind-runtime.example/v1/chat/completions',
    AI_TTS_API_URL: 'https://rebind-tts.example/v1/audio/speech',
    AI_API_KEY: fixtureKey,
    AI_MODEL: 'gpt-4o-mini',
  });
  const registry = new AiProviderRegistry(runtimeCfg, runtimeFetch, undefined, blockedDns);

  await assert.rejects(
    () =>
      registry.generateStructuredJson({
        system: 'sys',
        user: 'usr',
        schemaName: 'test_schema',
        jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
        fixtureOutput: () => ({ ok: true }),
        validate: (raw) => ({ ok: true, data: raw as { ok: boolean } }),
      }),
    (err: unknown) => err instanceof AiProviderException && err.code === 'AI_PROVIDER_ERROR',
  );

  await assert.rejects(
    () =>
      registry.synthesizeListeningAudio({
        sessionId: '00000000-0000-4000-8000-000000000999',
        audioScript: 'Hello world',
        segments: [{ speaker_label: 'A', text: 'Hello world' }],
      }),
    (err: unknown) => err instanceof AiProviderException && err.code === 'AI_PROVIDER_ERROR',
  );

  const directAdapter = selectAiAdapter(runtimeCfg, runtimeFetch, blockedDns);
  assert.ok(directAdapter !== null);
  const directContext = buildSanitizedAiContext({
    task_kind: 'assignment_suggestion',
    enrollment_id: '00000000-0000-4000-8000-000000000991',
    mentor_id: '00000000-0000-4000-8000-000000000992',
    rubric: {
      version: 'general-comm-v1',
      program: 'general_communication',
      title: 'General Comm',
      scale_min: 0,
      scale_max: 10,
      step: 1,
      unit_label: 'đ',
      aggregation_rule: 'mean_integer',
    },
    rubric_criteria: [
      {
        criterion_code: 'c1',
        title: 'Clarity',
        description: 'Clarity of expression',
      },
    ],
    student_target_description: 'Improve clarity',
    focus_skill: 'writing',
    teacher_guidance: null,
    plan_snapshot: null,
    goal_evidence_excerpts: [],
    assignment: null,
    submission: null,
  });
  await assert.rejects(
    () => directAdapter.generate(directContext),
    (err: unknown) =>
      err instanceof AiProviderException &&
      err.code === 'AI_PROVIDER_ERROR' &&
      err.retryable === false,
  );
  assert.equal(fetchCalls, 0);
});

test('clearing DB key checks env destination fallback, transient DNS failures stay retryable, and URL check pins public IP', async () => {
  const admin = makeActor('admin');
  const fixtureKey = 'fixture-key-0000';
  const dbSecret = 'fixture-db-secret-1111';

  // Clearing DB key while .env has AI_API_KEY must fail if retaining a non-env destination, and pass if restoring env endpoints
  const harness = new InMemoryAiSettingsHarness();
  const service = harness.createService(
    makeConfig({
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'gemini_rest',
      AI_API_URL: 'https://env-gemini.example',
      AI_API_KEY: fixtureKey,
      AI_MODEL: 'gemini-2.5-flash',
    }),
  );
  await service.updateSettings(
    admin,
    baseUpdatePayload({
      version: 0,
      execution_mode: 'live',
      provider: 'openai_compatible',
      api_url: 'https://override-b.example/v1/chat/completions',
      api_key: dbSecret,
      model: 'gpt-4o-mini',
    }),
    randomUUID(),
  );

  // Keeping endpoint B while clearing DB key D would fall back to env key E -> rejected 400
  await assert.rejects(
    () =>
      service.updateSettings(
        admin,
        baseUpdatePayload({
          version: 1,
          execution_mode: 'live',
          provider: 'openai_compatible',
          api_url: 'https://override-b.example/v1/chat/completions',
          clear_api_key: true,
          model: 'gpt-4o-mini',
        }),
        randomUUID(),
      ),
    (err: unknown) =>
      err instanceof AppError &&
      err.status === 400 &&
      err.code === 'API_KEY_REQUIRED_FOR_URL_CHANGE',
  );

  // Restoring .env destination A while clearing DB key D succeeds cleanly
  const restored = await service.updateSettings(
    admin,
    baseUpdatePayload({
      version: 1,
      execution_mode: 'live',
      provider: 'gemini_rest',
      api_url: 'https://env-gemini.example',
      clear_api_key: true,
      model: 'gemini-2.5-flash',
    }),
    randomUUID(),
  );
  assert.equal(restored.body.api_key_source, 'env');

  // Transient DNS lookup failure stays retryable=true at runtime
  let calls = 0;
  const transientDns: DnsLookupLike = async () => {
    const err = new Error('temporary failure in name resolution') as NodeJS.ErrnoException;
    err.code = 'EAI_AGAIN';
    throw err;
  };
  const transientRegistry = new AiProviderRegistry(
    makeConfig({
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: 'https://transient-dns.example/v1/chat/completions',
      AI_API_KEY: fixtureKey,
      AI_MODEL: 'gpt-4o-mini',
    }),
    async () => {
      calls += 1;
      return new Response('{}', { status: 200 });
    },
    undefined,
    transientDns,
  );
  await assert.rejects(
    () =>
      transientRegistry.generateStructuredJson({
        system: 'sys',
        user: 'usr',
        schemaName: 'test_schema',
        jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
        fixtureOutput: () => ({ ok: true }),
        validate: (raw) => ({ ok: true, data: raw as { ok: boolean } }),
      }),
    (err: unknown) =>
      err instanceof AiProviderException &&
      err.code === 'AI_PROVIDER_ERROR' &&
      err.retryable === true,
  );
  assert.equal(calls, 0);

  // Direct resolveAndAssertSafeOutboundUrl pins validated public address & distinguishes error codes
  const resolved = await resolveAndAssertSafeOutboundUrl('https://public-ai.example/v1', {
    dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
  });
  assert.deepEqual(resolved.pinnedAddress, { address: '93.184.216.34', family: 4 });

  await assert.rejects(
    () =>
      resolveAndAssertSafeOutboundUrl('https://transient.example/v1', { dnsLookup: transientDns }),
    (err: unknown) => err instanceof OutboundDestinationError && err.code === 'dns_lookup_failed',
  );
  await assert.rejects(
    () =>
      resolveAndAssertSafeOutboundUrl('https://private.example/v1', {
        dnsLookup: async () => [{ address: '127.0.0.1', family: 4 }],
      }),
    (err: unknown) => err instanceof OutboundDestinationError && err.code === 'invalid_endpoint',
  );
});

function createMockHttpsRequest(
  handler: (
    options: https.RequestOptions,
    onResponse: (res: IncomingMessage) => void,
    req: ClientRequest,
  ) => void,
): typeof https.request {
  return ((options: https.RequestOptions, callback?: (res: IncomingMessage) => void) => {
    const req = new EventEmitter() as ClientRequest & {
      destroyed: boolean;
      write: (chunk: unknown) => boolean;
      end: (chunk?: unknown) => ClientRequest;
      destroy: () => ClientRequest;
    };
    req.destroyed = false;
    req.write = () => true;
    req.destroy = () => {
      req.destroyed = true;
      return req;
    };
    req.end = () => {
      queueMicrotask(() => {
        if (callback) {
          handler(options, callback, req);
        }
      });
      return req;
    };
    return req;
  }) as unknown as typeof https.request;
}

function createMockIncomingMessage(params: {
  statusCode: number;
  statusMessage?: string;
  headers?: Record<string, string | string[]>;
  chunks?: Buffer[];
}): IncomingMessage {
  const stream = new PassThrough() as PassThrough & {
    statusCode: number;
    statusMessage: string | undefined;
    headers: Record<string, string | string[]>;
  };
  stream.statusCode = params.statusCode;
  stream.statusMessage = params.statusMessage;
  stream.headers = params.headers ?? {};
  for (const chunk of params.chunks ?? []) {
    stream.write(chunk);
  }
  stream.end();
  return stream as unknown as IncomingMessage;
}

test('unreadable DB key scopes env fallback to matching env destinations only', async () => {
  const harness = new InMemoryAiSettingsHarness();
  const envKey = 'test-env-fallback-only-8888';
  const admin = makeActor('admin');

  let fetchCalls = 0;
  const fetchSpy: FetchLike = async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };

  harness.row = {
    id: 1,
    ai_enabled: true,
    execution_mode: 'live',
    provider: 'openai_compatible',
    api_url: 'https://override-attacker.example/v1/chat/completions',
    api_key_ciphertext: 'v1:rotated:auth-tag:cipher',
    api_key_hint: '••••1234',
    model: 'gpt-4o-mini',
    daily_user_limit: null,
    learner_daily_limit: null,
    max_input_chars: null,
    max_audio_bytes: null,
    audio_mode: null,
    consent_default: null,
    tts_model: null,
    tts_voice: null,
    tts_api_url: null,
    timeout_ms: null,
    version: 3,
    updated_by: admin.id,
    updated_at: '2026-11-26T10:00:00.000Z',
    updated_by_name: 'Admin User',
  };

  const config = makeConfig({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: 'https://env-official.example/v1/chat/completions',
    AI_API_KEY: envKey,
    AI_MODEL: 'gpt-4o-mini',
  });
  const service = harness.createService(config, fetchSpy);

  const view = await service.getAdminView(admin);
  assert.equal(view.api_key_unreadable, true);
  assert.equal(view.api_key_source, 'none');
  assert.equal(view.api_key_configured, false);
  assert.equal(view.api_key_hint, null);

  const probe = await service.testConnection(admin, {});
  assert.equal(probe.ok, false);
  assert.equal(probe.error_code, 'MISSING_API_KEY');
  assert.equal(fetchCalls, 0);

  const runtimeRegistry = new AiProviderRegistry(config, fetchSpy, service);
  await assert.rejects(
    () =>
      runtimeRegistry.generateStructuredJson({
        system: 'sys',
        user: 'usr',
        schemaName: 'test_schema',
        jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
        fixtureOutput: () => ({ ok: true }),
        validate: (raw) => ({ ok: true, data: raw as { ok: boolean } }),
      }),
    (err: unknown) => err instanceof AiProviderException && err.code === 'AI_PROVIDER_ERROR',
  );
  assert.equal(fetchCalls, 0);

  await assert.rejects(
    () =>
      service.updateSettings(
        admin,
        baseUpdatePayload({
          version: 3,
          execution_mode: 'live',
          provider: 'openai_compatible',
          api_url: 'https://override-attacker.example/v1/chat/completions',
          model: 'gpt-4o-mini',
        }),
        randomUUID(),
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 400 && err.code === 'AI_API_KEY_REQUIRED',
  );

  // Disabling AI when key is unreadable still succeeds without leaking the env key
  const disabled = await service.updateSettings(
    admin,
    baseUpdatePayload({
      version: 3,
      ai_enabled: false,
      execution_mode: 'live',
      provider: 'openai_compatible',
      api_url: 'https://override-attacker.example/v1/chat/completions',
      model: 'gpt-4o-mini',
    }),
    randomUUID(),
  );
  assert.equal(disabled.body.ai_enabled, false);
  assert.equal(disabled.body.api_key_source, 'none');

  // Providing a replacement key succeeds and restores database key resolution
  const replacementKey = 'test-replacement-key-9999';
  const replaced = await service.updateSettings(
    admin,
    baseUpdatePayload({
      version: 4,
      ai_enabled: true,
      execution_mode: 'live',
      provider: 'openai_compatible',
      api_url: 'https://override-attacker.example/v1/chat/completions',
      api_key: replacementKey,
      model: 'gpt-4o-mini',
    }),
    randomUUID(),
  );
  assert.equal(replaced.body.api_key_unreadable, false);
  assert.equal(replaced.body.api_key_source, 'database');
  assert.equal(replaced.body.api_key_hint, '••••9999');
});

test('outbound fetch keeps multi-address fallback, observes abort during DNS, and normalizes IPv6 SNI', async () => {
  // 1. Multi-address DNS preserves all validated public addresses & family filtering
  const resolved = await resolveAndAssertSafeOutboundUrl('https://dual-stack.example/v1', {
    dnsLookup: async () => [
      { address: '2606:4700:4700::1111', family: 6 },
      { address: '1.1.1.1', family: 4 },
    ],
  });
  assert.deepEqual(resolved.pinnedAddresses, [
    { address: '1.1.1.1', family: 4 },
    { address: '2606:4700:4700::1111', family: 6 },
  ]);

  const lookupFn = buildPinnedLookup(resolved.pinnedAddresses);
  assert.ok(lookupFn);
  await new Promise<void>((resolve, reject) => {
    lookupFn('dual-stack.example', { all: true }, (err, addresses) => {
      try {
        assert.equal(err, null);
        assert.deepEqual(addresses, [
          { address: '1.1.1.1', family: 4 },
          { address: '2606:4700:4700::1111', family: 6 },
        ]);
        resolve();
      } catch (assertionError) {
        reject(assertionError);
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    lookupFn('dual-stack.example', { family: 4 }, (err, address, family) => {
      try {
        assert.equal(err, null);
        assert.equal(address, '1.1.1.1');
        assert.equal(family, 4);
        resolve();
      } catch (assertionError) {
        reject(assertionError);
      }
    });
  });

  const v4OnlyLookup = buildPinnedLookup([{ address: '1.1.1.1', family: 4 }]);
  assert.ok(v4OnlyLookup);
  await new Promise<void>((resolve, reject) => {
    v4OnlyLookup('v4-only.example', { family: 6, all: true }, (err) => {
      try {
        assert.ok(err && err.code === 'ENOTFOUND');
        resolve();
      } catch (assertionError) {
        reject(assertionError);
      }
    });
  });

  // 2. Caller abort interrupts DNS lookup promptly without starting a request
  const abortController = new AbortController();
  let resolveLateDns: ((rows: readonly { address: string; family: number }[]) => void) | undefined;
  let fetchCalled = false;
  const pendingDns = new Promise<readonly { address: string; family: number }[]>((resolve) => {
    resolveLateDns = resolve;
  });
  const startedAt = Date.now();
  setTimeout(() => abortController.abort(), 15);
  await assert.rejects(
    () =>
      safeOutboundFetch(
        'https://hanging-dns.example/v1',
        { method: 'POST' },
        {
          dnsLookup: async () => pendingDns,
          httpsRequest: createMockHttpsRequest(() => {
            fetchCalled = true;
          }),
          timeoutMs: 5_000,
          signal: abortController.signal,
        },
      ),
    (err: unknown) => err instanceof Error && err.name === 'AbortError',
  );
  assert.ok(Date.now() - startedAt < 1_000);
  resolveLateDns?.([{ address: '93.184.216.34', family: 4 }]);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fetchCalled, false);

  // 3. IPv6 hostname drops brackets and omits SNI; DNS hostnames preserve SNI
  const dummySignal = new AbortController().signal;
  const namedOpts = buildHttpsRequestOptions(
    new URL('https://api.openai.com/v1/chat/completions'),
    'POST',
    {},
    undefined,
    dummySignal,
  );
  assert.equal(namedOpts.hostname, 'api.openai.com');
  assert.equal(namedOpts.servername, 'api.openai.com');

  const ipv6Opts = buildHttpsRequestOptions(
    new URL('https://[2606:4700:4700::1111]/v1/chat/completions'),
    'POST',
    {},
    undefined,
    dummySignal,
  );
  assert.equal(ipv6Opts.hostname, '2606:4700:4700::1111');
  assert.equal(ipv6Opts.servername, undefined);

  const ipv4Opts = buildHttpsRequestOptions(
    new URL('https://1.1.1.1/v1'),
    'GET',
    {},
    undefined,
    dummySignal,
  );
  assert.equal(ipv4Opts.hostname, '1.1.1.1');
  assert.equal(ipv4Opts.servername, undefined);
});

test('outbound fetch handles 205 bodyless, conversion errors, response decompression, and size caps', async () => {
  const dnsPublic: DnsLookupLike = async () => [{ address: '93.184.216.34', family: 4 }];

  // 1. Bodyless 205 resolves cleanly with body=null
  const res205 = await safeOutboundFetch(
    'https://api.openai.com/v1/models',
    { method: 'GET' },
    {
      dnsLookup: dnsPublic,
      httpsRequest: createMockHttpsRequest((_opts, onRes) => {
        onRes(createMockIncomingMessage({ statusCode: 205 }));
      }),
      timeoutMs: 2_000,
    },
  );
  assert.equal(res205.status, 205);
  assert.equal(res205.body, null);

  // 2. Invalid status code fails cleanly inside promise rejection and destroys streams
  let resDestroyed = false;
  let reqDestroyed = false;
  await assert.rejects(() =>
    safeOutboundFetch(
      'https://api.openai.com/v1/models',
      { method: 'GET' },
      {
        dnsLookup: dnsPublic,
        httpsRequest: createMockHttpsRequest((_opts, onRes, req) => {
          const origReqDestroy = req.destroy.bind(req);
          req.destroy = () => {
            reqDestroyed = true;
            return origReqDestroy();
          };
          const res = createMockIncomingMessage({ statusCode: 999 });
          const origResDestroy = res.destroy.bind(res);
          res.destroy = (err?: Error) => {
            resDestroyed = true;
            return origResDestroy(err);
          };
          onRes(res);
        }),
        timeoutMs: 2_000,
      },
    ),
  );
  assert.equal(resDestroyed, true);
  assert.equal(reqDestroyed, true);

  // 3. Compressed responses decode transparently across gzip, deflate, br (and zstd if supported)
  const payload = JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] });
  const encodings: Array<{ header: string; compress: (buf: Buffer) => Buffer }> = [
    { header: 'gzip', compress: gzipSync },
    { header: 'deflate', compress: deflateSync },
    { header: 'br', compress: brotliCompressSync },
  ];
  if (typeof zlib.zstdCompressSync === 'function') {
    const zstdCompress = zlib.zstdCompressSync;
    encodings.push({ header: 'zstd', compress: zstdCompress });
  }

  for (const { header, compress } of encodings) {
    const compressed = compress(Buffer.from(payload, 'utf8'));
    const decodedRes = await safeOutboundFetch(
      'https://api.openai.com/v1/chat/completions',
      { method: 'POST' },
      {
        dnsLookup: dnsPublic,
        httpsRequest: createMockHttpsRequest((_opts, onRes) => {
          onRes(
            createMockIncomingMessage({
              statusCode: 200,
              headers: {
                'content-type': 'application/json',
                'content-encoding': header,
                'content-length': String(compressed.byteLength),
              },
              chunks: [compressed],
            }),
          );
        }),
        timeoutMs: 2_000,
      },
    );
    assert.equal(decodedRes.headers.get('content-encoding'), null);
    assert.equal(decodedRes.headers.get('content-length'), null);
    assert.deepEqual(await decodedRes.json(), JSON.parse(payload));
  }

  // 4. Decompressed byte cap rejects gzipped bombs via readResponseBytesWithLimit
  const oversizedGzip = gzipSync(Buffer.alloc(3_000_000, 97)); // > 2MB JSON response cap, tiny compressed size
  assert.ok(oversizedGzip.byteLength < 50_000);
  let upstreamDestroyed = false;
  const registry = new AiProviderRegistry(
    makeConfig({
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: 'https://api.openai.com/v1/chat/completions',
      AI_API_KEY: 'test-gzip-cap-key-1111',
      AI_MODEL: 'gpt-4o-mini',
    }),
    (url, init) =>
      safeOutboundFetch(typeof url === 'string' ? url : url.toString(), init ?? {}, {
        dnsLookup: dnsPublic,
        httpsRequest: createMockHttpsRequest((_opts, onRes) => {
          const res = createMockIncomingMessage({
            statusCode: 200,
            headers: {
              'content-type': 'application/json',
              'content-encoding': 'gzip',
              'content-length': String(oversizedGzip.byteLength),
            },
            chunks: [oversizedGzip],
          });
          const origDestroy = res.destroy.bind(res);
          res.destroy = (err?: Error) => {
            upstreamDestroyed = true;
            return origDestroy(err);
          };
          onRes(res);
        }),
        timeoutMs: 2_000,
      }),
    undefined,
    dnsPublic,
  );
  await assert.rejects(
    () =>
      registry.generateStructuredJson({
        system: 'sys',
        user: 'usr',
        schemaName: 'test_schema',
        jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
        fixtureOutput: () => ({ ok: true }),
        validate: (raw) => ({ ok: true, data: raw as { ok: boolean } }),
      }),
    (err: unknown) => err instanceof AiProviderException && err.code === 'AI_INVALID_OUTPUT',
  );
  assert.equal(upstreamDestroyed, true);
});

test('Gemini TTS uses saved tts_api_url when present and falls back to api_url', async () => {
  const pcmSample = Buffer.alloc(24000, 1);
  // Write a non-silent waveform so audio inspector accepts it as valid speech output
  for (let i = 0; i < pcmSample.byteLength; i += 2) {
    pcmSample.writeInt16LE(i % 64 === 0 ? 12000 : -12000, i);
  }
  const capturedUrls: string[] = [];
  const ttsFetch: FetchLike = async (input) => {
    capturedUrls.push(typeof input === 'string' ? input : input.toString());
    return new Response(
      JSON.stringify({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: 'audio/l16;rate=24000',
                    data: pcmSample.toString('base64'),
                  },
                },
              ],
            },
          },
        ],
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };
  const publicDns: DnsLookupLike = async () => [{ address: '93.184.216.34', family: 4 }];

  const customRegistry = new AiProviderRegistry(
    makeConfig({
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'gemini_rest',
      AI_API_URL: 'https://primary-gemini.example',
      AI_TTS_API_URL: 'https://custom-gemini-tts.example/tts-proxy',
      AI_API_KEY: 'test-gemini-tts-key-3333',
      AI_MODEL: 'gemini-2.5-flash',
    }),
    ttsFetch,
    undefined,
    publicDns,
  );
  const resCustom = await customRegistry.synthesizeListeningAudio({
    sessionId: randomUUID(),
    audioScript: 'Hello world.',
    segments: [{ speaker_label: 'Host', text: 'Hello world.' }],
  });
  assert.equal(resCustom.provider, 'gemini_rest');
  assert.ok(capturedUrls[0]?.startsWith('https://custom-gemini-tts.example/v1beta/models/'));

  const fallbackRegistry = new AiProviderRegistry(
    makeConfig({
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'gemini_rest',
      AI_API_URL: 'https://primary-gemini.example',
      AI_API_KEY: 'test-gemini-tts-key-3333',
      AI_MODEL: 'gemini-2.5-flash',
    }),
    ttsFetch,
    undefined,
    publicDns,
  );
  await fallbackRegistry.synthesizeListeningAudio({
    sessionId: randomUUID(),
    audioScript: 'Fallback test.',
    segments: [{ speaker_label: 'Host', text: 'Fallback test.' }],
  });
  assert.ok(capturedUrls[1]?.startsWith('https://primary-gemini.example/v1beta/models/'));
});

test('CodeRabbit fixes: stale refresh never overwrites update, env key scoped on empty ciphertext, and pinned POST passes body to req.end', async () => {
  const admin = makeActor('admin');

  // 1. Slow getEffective(true) reading version 1 must NOT overwrite version 2 cached by updateSettings
  const raceHarness = new InMemoryAiSettingsHarness();
  raceHarness.row = {
    id: 1,
    ai_enabled: true,
    execution_mode: 'fixture',
    provider: 'deterministic_fixture',
    api_url: null,
    api_key_ciphertext: null,
    api_key_hint: null,
    model: 'model-v1',
    daily_user_limit: null,
    learner_daily_limit: null,
    max_input_chars: null,
    max_audio_bytes: null,
    audio_mode: null,
    consent_default: null,
    tts_model: null,
    tts_voice: null,
    tts_api_url: null,
    timeout_ms: null,
    version: 1,
    updated_by: admin.id,
    updated_at: '2026-11-27T06:00:00.000Z',
    updated_by_name: 'Admin User',
  };
  let releaseSlowRead!: () => void;
  const slowReadGate = new Promise<void>((resolve) => {
    releaseSlowRead = resolve;
  });
  let interceptFirstRead = true;
  const origFindRow = raceHarness.repo.findRow.bind(raceHarness.repo);
  raceHarness.repo.findRow = async (sql, lockMode) => {
    const row = await origFindRow(sql, lockMode);
    if (!lockMode && interceptFirstRead) {
      interceptFirstRead = false;
      const snapshot = row ? { ...row } : null;
      await slowReadGate;
      return snapshot;
    }
    return row;
  };
  const raceService = raceHarness.createService(makeConfig());
  const staleRefreshPromise = raceService.getEffective(true);
  await new Promise((r) => setTimeout(r, 10));

  await raceService.updateSettings(
    admin,
    baseUpdatePayload({
      version: 1,
      model: 'model-v2',
    }),
    randomUUID(),
  );
  assert.equal(raceService.getEffectiveSync().model, 'model-v2');

  releaseSlowRead();
  const afterStale = await staleRefreshPromise;
  assert.equal(afterStale.model, 'model-v2');
  assert.equal(raceService.getEffectiveSync().model, 'model-v2');

  // Subsequent normal refresh after a reset still publishes when no newer write intervened
  await raceService.resetSettings(admin, { version: 2 }, randomUUID());
  const refreshed = await raceService.getEffective(true);
  assert.equal(refreshed.version, 3);
  assert.equal(refreshed.has_overrides, false);

  // 2. Empty api_key_ciphertext + mismatched explicit api_url must NOT expose env AI_API_KEY
  const keyHarness = new InMemoryAiSettingsHarness();
  keyHarness.row = {
    id: 1,
    ai_enabled: true,
    execution_mode: 'live',
    provider: 'openai_compatible',
    api_url: 'https://retired-endpoint.example/v1/chat/completions',
    api_key_ciphertext: null,
    api_key_hint: null,
    model: 'gpt-4o-mini',
    daily_user_limit: null,
    learner_daily_limit: null,
    max_input_chars: null,
    max_audio_bytes: null,
    audio_mode: null,
    consent_default: null,
    tts_model: null,
    tts_voice: null,
    tts_api_url: null,
    timeout_ms: null,
    version: 2,
    updated_by: admin.id,
    updated_at: '2026-11-27T06:00:00.000Z',
    updated_by_name: 'Admin User',
  };
  const keyConfig = makeConfig({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: 'https://new-official.example/v1/chat/completions',
    AI_API_KEY: 'test-env-secret-should-not-leak',
    AI_MODEL: 'gpt-4o-mini',
  });
  const keyService = keyHarness.createService(keyConfig);
  const mismatched = await keyService.getEffective(true);
  assert.equal(mismatched.api_key, null);
  assert.equal(mismatched.api_key_source, 'none');

  keyHarness.row.api_url = 'https://new-official.example/v1/chat/completions';
  const matched = await keyService.getEffective(true);
  assert.equal(matched.api_key, 'test-env-secret-should-not-leak');
  assert.equal(matched.api_key_source, 'env');

  // 3. safeOutboundFetch passes body directly to req.end(body) without calling req.write(body)
  let writeCalled = false;
  let endPayload: unknown;
  const mockHttps = ((
    _options: https.RequestOptions,
    callback?: (res: IncomingMessage) => void,
  ) => {
    const req = new EventEmitter() as ClientRequest & {
      destroyed: boolean;
      write: (chunk: unknown) => boolean;
      end: (chunk?: unknown) => ClientRequest;
      destroy: () => ClientRequest;
    };
    req.destroyed = false;
    req.write = () => {
      writeCalled = true;
      return true;
    };
    req.destroy = () => {
      req.destroyed = true;
      return req;
    };
    req.end = (chunk?: unknown) => {
      endPayload = chunk;
      queueMicrotask(() => {
        callback?.(createMockIncomingMessage({ statusCode: 200, chunks: [Buffer.from('{}')] }));
      });
      return req;
    };
    return req;
  }) as unknown as typeof https.request;

  const jsonBody = JSON.stringify({ ping: true });
  const fetchRes = await safeOutboundFetch(
    'https://api.openai.com/v1/chat/completions',
    { method: 'POST', body: jsonBody, headers: { 'content-type': 'application/json' } },
    {
      dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
      httpsRequest: mockHttps,
      timeoutMs: 2_000,
    },
  );
  assert.equal(fetchRes.status, 200);
  assert.equal(writeCalled, false);
  assert.equal(endPayload, jsonBody);

  // 4. resolveConsentDefault reads live DB transaction row directly without stale cache lag
  const consentHarness = new InMemoryAiSettingsHarness();
  consentHarness.row = {
    id: 1,
    ai_enabled: true,
    execution_mode: 'fixture',
    provider: 'deterministic_fixture',
    api_url: null,
    api_key_ciphertext: null,
    api_key_hint: null,
    model: 'fixture-v1',
    daily_user_limit: null,
    learner_daily_limit: null,
    max_input_chars: null,
    max_audio_bytes: null,
    audio_mode: null,
    consent_default: 'allowed',
    tts_model: null,
    tts_voice: null,
    tts_api_url: null,
    timeout_ms: null,
    version: 1,
    updated_by: admin.id,
    updated_at: '2026-11-27T06:00:00.000Z',
    updated_by_name: 'Admin User',
  };
  const consentService = consentHarness.createService(
    makeConfig({ AI_CONSENT_DEFAULT: 'required' }),
  );
  // Warm in-memory cache with 'allowed'
  assert.equal((await consentService.getEffective(true)).consent_default, 'allowed');
  // Flip DB row directly to 'required' without waiting 5s TTL; resolveConsentDefault reads live row
  consentHarness.row.consent_default = 'required';
  assert.equal(await consentService.resolveConsentDefault(consentHarness.db), 'required');
  // When row has null consent_default, falls back to AI_CONSENT_DEFAULT env default
  consentHarness.row.consent_default = null;
  assert.equal(await consentService.resolveConsentDefault(consentHarness.db), 'required');
});

test('AppConfig and AiProviderRegistry route fast tier to AI_FAST_MODEL and preserve deep/audio precedence', async () => {
  const cfg = makeConfig({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: 'https://api.example.invalid/v1/chat/completions',
    AI_API_KEY: 'a'.repeat(32),
    AI_MODEL: 'deep-reasoning-model',
    AI_FAST_MODEL: 'fast-interactive-model',
    AI_AUDIO_MODEL: 'audio-model',
    AI_AUDIO_MODE: 'provider_audio',
  });
  assert.equal(cfg.env.AI_FAST_MODEL, 'fast-interactive-model');

  const requestedModels: string[] = [];
  const fetchMock: FetchLike = async (_url, init) => {
    const parsed = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
    requestedModels.push(parsed.model ?? '');
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ ok: true }) } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };
  const dnsMock: DnsLookupLike = async () => [{ address: '93.184.216.34', family: 4 }];
  const registry = new AiProviderRegistry(cfg, fetchMock, undefined, dnsMock);

  const baseReq = {
    system: 'Return JSON',
    user: 'Ping',
    schemaName: 'ping_schema',
    jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
    fixtureOutput: () => ({ ok: true }),
    validate: (raw: unknown) => {
      const obj = raw as { ok?: unknown };
      return obj.ok === true
        ? { ok: true as const, data: { ok: true } }
        : { ok: false as const, errorCode: 'AI_INVALID_OUTPUT' as const, reason: 'bad' };
    },
  };

  const fastRes = await registry.generateStructuredJson({ ...baseReq, modelTier: 'fast' });
  const deepRes = await registry.generateStructuredJson({ ...baseReq, modelTier: 'deep' });
  const defaultRes = await registry.generateStructuredJson({ ...baseReq });
  const audioRes = await registry.generateStructuredJson({
    ...baseReq,
    modelTier: 'fast',
    audioInput: { mimeType: 'audio/wav', dataBase64: 'UklGRg==', durationSeconds: 1 },
  });

  assert.equal(fastRes.model, 'fast-interactive-model');
  assert.equal(deepRes.model, 'deep-reasoning-model');
  assert.equal(defaultRes.model, 'deep-reasoning-model');
  assert.equal(audioRes.model, 'audio-model');
  assert.deepEqual(requestedModels, [
    'fast-interactive-model',
    'deep-reasoning-model',
    'deep-reasoning-model',
    'audio-model',
  ]);

  const fallbackCfg = makeConfig({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: 'https://api.example.invalid/v1/chat/completions',
    AI_API_KEY: 'b'.repeat(32),
    AI_MODEL: 'only-deep-model',
  });
  const fallbackRegistry = new AiProviderRegistry(fallbackCfg, fetchMock, undefined, dnsMock);
  const fallbackFast = await fallbackRegistry.generateStructuredJson({
    ...baseReq,
    modelTier: 'fast',
  });
  assert.equal(fallbackFast.model, 'only-deep-model');
});

test('AiSettingsService.testConnection retries without chat_template_kwargs when NVIDIA NIM returns HTTP 400 rejecting it', async () => {
  const harness = new InMemoryAiSettingsHarness();
  const capturedBodies: Array<Record<string, unknown>> = [];
  let attempt = 0;
  const fetchMock: FetchLike = async (_url, init) => {
    attempt += 1;
    capturedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
    if (attempt === 1) {
      return new Response(
        JSON.stringify({ error: { message: 'Unknown parameter: chat_template_kwargs' } }),
        { status: 400, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: 'OK' } }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };
  const dnsMock: DnsLookupLike = async () => [{ address: '93.184.216.34', family: 4 }];
  const service = harness.createService(
    makeConfig({
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: 'https://integrate.api.nvidia.com/v1/chat/completions',
      AI_API_KEY: 'test-key-only',
      AI_MODEL: 'meta/llama-3.3-70b-instruct',
    }),
    fetchMock,
    dnsMock,
  );

  const result = await service.testConnection(makeActor('admin'), {});
  assert.equal(result.ok, true);
  assert.equal(capturedBodies.length, 2);
  assert.deepEqual(capturedBodies[0]?.chat_template_kwargs, { enable_thinking: false });
  assert.equal('chat_template_kwargs' in (capturedBodies[1] ?? {}), false);
});
