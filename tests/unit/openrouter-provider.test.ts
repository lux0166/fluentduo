import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { parse } from '../../apps/api/src/bootstrap/input';
import {
  aiSettingsOutput,
  testAiSettingsInput,
  updateAiSettingsInput,
} from '../../apps/api/src/modules/ai/ai-settings.dto';
import {
  AiSettingsService,
  appConfigToResolved,
  type AiRuntimeEffectiveConfig,
} from '../../apps/api/src/modules/ai/application/ai-settings.service';
import {
  AiProviderException,
  AiProviderRegistry,
  LiveOpenAiCompatibleAdapter,
  OPENROUTER_PRIMARY_WITH_FALLBACK_TIMEOUT_MS,
  computeRetryBackoffMs,
  executeOpenAiStructuredJson,
  extractJsonPayload,
  isOpenRouterUrl,
  type DnsLookupLike,
  type FetchLike,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import {
  OutboundDestinationError,
  buildPinnedLookup,
  resolveAndAssertSafeOutboundUrl,
} from '../../apps/api/src/modules/ai/infrastructure/ai-fetch';
import {
  AiSettingsRepository,
  type AiRuntimeSettingsRow,
} from '../../apps/api/src/modules/ai/infrastructure/ai-settings.repository';
import { buildSanitizedAiContext } from '../../apps/api/src/modules/ai/domain/context-sanitizer';
import { wrapPcm16LeToWavBuffer } from '../../apps/api/src/modules/ai/domain/audio-inspector';
import { ExamContentStore } from '../../apps/api/src/modules/exams/exam-content.store';
import type { ExamsRepository } from '../../apps/api/src/modules/exams/exams.repository';
import { ExamsService } from '../../apps/api/src/modules/exams/exams.service';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';
import { MemoryThrottleStore } from '../../apps/api/src/shared/authorization/throttle-store';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig, isNvidiaNimUrl } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';

const PUBLIC_DNS: DnsLookupLike = async () => [{ address: '93.184.216.34', family: 4 }];
const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions';

function makeConfig(overrides: Record<string, string | undefined> = {}): AppConfig {
  const isProd = overrides.NODE_ENV === 'production';
  return new AppConfig({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://unused:unused@127.0.0.1:5432/fluentduo_test',
    APP_ORIGIN: 'https://test.example.invalid',
    CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
    ...(isProd
      ? {
          TRUST_PROXY_HOPS: '1',
          BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
          BILLING_WEBHOOK_SECRET: 'prod-webhook-secret-value-at-least-32-chars',
          AI_EXECUTION_MODE: 'live',
          AI_PROVIDER: 'openai_compatible',
          AI_API_URL: OPENROUTER_URL,
          AI_API_KEY: 'test-prod-placeholder-key',
          AI_MODEL: 'recursive/flint-v1.1:free',
        }
      : {}),
    ...overrides,
  });
}

function makeActor(role: 'admin' | 'teacher' | 'student' = 'admin'): Actor {
  return {
    id:
      role === 'student'
        ? '33333333-3333-4333-8333-333333333333'
        : '11111111-1111-4111-8111-111111111111',
    roles: [role],
    permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
    display_name: role === 'admin' ? 'Admin User' : 'Learner User',
    email: `${role}@example.invalid`,
    must_change_password: false,
    session_id: '22222222-2222-4222-8222-222222222222',
    csrf_token_hash: '0'.repeat(64),
  };
}

class FixedClock extends Clock {
  private current = new Date('2026-12-04T10:00:00.000Z');
  override now(): Date {
    return new Date(this.current.getTime());
  }
}

interface ExtendedRow extends AiRuntimeSettingsRow {
  fallback_model?: string | null | undefined;
  reasoning_effort?: 'minimal' | 'low' | 'medium' | 'high' | null | undefined;
  audio_provider?: 'disabled' | 'openai_compatible' | 'gemini_rest' | null | undefined;
  audio_api_url?: string | null | undefined;
  audio_model?: string | null | undefined;
  audio_tts_model?: string | null | undefined;
  audio_api_key_encrypted?: string | null | undefined;
}

class SplitAiSettingsHarness {
  row: ExtendedRow | null = null;
  audits: Array<{ action: string; safe_metadata: Record<string, unknown> }> = [];
  private readonly idemRecords = new Map<
    string,
    { request_hash: string; response_status: number | null; response_body: unknown }
  >();
  readonly clock = new FixedClock();
  readonly throttleStore = new MemoryThrottleStore();
  readonly repo = new AiSettingsRepository();
  readonly db: Database;
  readonly idem: Idempotency;

  constructor() {
    const sqlClient: SqlClient = {
      query: async <T extends object = Record<string, unknown>>(
        sql: string,
        values: readonly unknown[] = [],
      ): Promise<{ rows: T[]; rowCount: number | null }> => {
        if (sql.includes('INSERT INTO idempotency_records')) {
          const key = `${String(values[0])}:${String(values[1])}:${String(values[2])}`;
          if (this.idemRecords.has(key)) return { rows: [], rowCount: 0 };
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
          return { rows: [{ ...found, expired: false } as unknown as T], rowCount: 1 };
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
              ...(this.row ?? {}),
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
              fallback_model: null,
              reasoning_effort: 'low',
              audio_provider: 'disabled',
              audio_api_url: null,
              audio_model: null,
              audio_tts_model: null,
              audio_api_key_encrypted: null,
              version: nextVersion,
              updated_by: values[0] as string,
              updated_at: updatedAt.toISOString(),
              updated_by_name: 'Admin User',
            };
          }
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('UPDATE ai_runtime_settings') && this.row) {
          if (values.length === 7) {
            this.row.fallback_model = values[0] as string | null;
            this.row.reasoning_effort = values[1] as ExtendedRow['reasoning_effort'];
            this.row.audio_provider = values[2] as ExtendedRow['audio_provider'];
            this.row.audio_api_url = values[3] as string | null;
            this.row.audio_model = values[4] as string | null;
            this.row.audio_tts_model = values[5] as string | null;
            this.row.audio_api_key_encrypted = values[6] as string | null;
          } else {
            this.row.fallback_model = null;
            this.row.reasoning_effort = 'low';
            this.row.audio_provider = 'disabled';
            this.row.audio_api_url = null;
            this.row.audio_model = null;
            this.row.audio_tts_model = null;
            this.row.audio_api_key_encrypted = null;
          }
          return { rows: [], rowCount: 1 };
        }
        if (sql.includes('INSERT INTO audit_events')) {
          this.audits.push({
            action: String(values[2]),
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
        const tx = { query: sqlClient.query.bind(sqlClient) } as unknown as Transaction;
        return work(tx);
      },
    };
    this.db = mockDb as unknown as Database;
    this.idem = new Idempotency(this.db);
  }

  createService(
    config = makeConfig(),
    fetchFn?: FetchLike,
    dnsLookup: DnsLookupLike = PUBLIC_DNS,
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

function buildToneWav(durationSeconds = 1, sampleRate = 16000): Buffer {
  const numSamples = Math.round(sampleRate * durationSeconds);
  const pcm = Buffer.alloc(numSamples * 2);
  for (let i = 0; i < numSamples; i += 1) {
    pcm.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 9000), i * 2);
  }
  return wrapPcm16LeToWavBuffer(pcm, sampleRate, 1);
}

test('extractJsonPayload strips <think> blocks, markdown fences, and extracts balanced JSON objects/arrays', () => {
  assert.deepEqual(extractJsonPayload('{"ok":true,"score":7.5}'), { ok: true, score: 7.5 });
  assert.deepEqual(extractJsonPayload('[1, 2, {"a": "b"}]'), [1, 2, { a: 'b' }]);

  const reasoningWithFence = [
    '<think>',
    'Let me reason about {braces} inside thinking.',
    'Maybe return {"wrong": true}?',
    '</think>',
    '```json',
    '{"ok": true, "note": "contains {braces} and \\"quotes\\" safely"}',
    '```',
  ].join('\n');
  assert.deepEqual(extractJsonPayload(reasoningWithFence), {
    ok: true,
    note: 'contains {braces} and "quotes" safely',
  });

  const proseAroundJson =
    'Here is the structured assessment:\n{"band": 6.5, "items": ["a", "b"]}\nEnd of output.';
  assert.deepEqual(extractJsonPayload(proseAroundJson), { band: 6.5, items: ['a', 'b'] });

  const multipleThinks =
    '<THINK>first</THINK> preamble <think>second</think> ```\n[{"id":1},{"id":2}]\n```';
  assert.deepEqual(extractJsonPayload(multipleThinks), [{ id: 1 }, { id: 2 }]);

  for (const invalid of [
    '',
    '   \n\t  ',
    '<think>only reasoning without final json</think>',
    '<think>truncated reasoning containing {"fake":true}',
    'Not JSON at all!',
    '{"unterminated": [1, 2',
    '42',
    '"just a string"',
  ]) {
    assert.throws(
      () => extractJsonPayload(invalid),
      (err: unknown) => err instanceof AiProviderException && err.code === 'AI_INVALID_OUTPUT',
      `Expected AI_INVALID_OUTPUT for input: ${invalid}`,
    );
  }
});

test('isOpenRouterUrl detects openrouter.ai hosts and rejects lookalike domains', () => {
  assert.equal(isOpenRouterUrl('https://openrouter.ai/api/v1/chat/completions'), true);
  assert.equal(isOpenRouterUrl('https://api.openrouter.ai/v1/chat/completions'), true);
  assert.equal(isOpenRouterUrl('https://api.openai.com/v1/chat/completions'), false);
  assert.equal(isOpenRouterUrl('https://notopenrouter.ai/v1/chat/completions'), false);
  assert.equal(isOpenRouterUrl(null), false);
});

test('resolveAndAssertSafeOutboundUrl prefers IPv4 over IPv6 while preserving SSRF checks', async () => {
  const resolved = await resolveAndAssertSafeOutboundUrl(OPENROUTER_URL, {
    dnsLookup: async () => [
      { address: '2606:4700::6812:1234', family: 6 },
      { address: '2606:4700::6812:5678', family: 6 },
      { address: '104.18.2.115', family: 4 },
      { address: '104.18.3.115', family: 4 },
    ],
  });

  assert.deepEqual(resolved.pinnedAddress, { address: '104.18.2.115', family: 4 });
  assert.deepEqual(resolved.pinnedAddresses, [
    { address: '104.18.2.115', family: 4 },
    { address: '104.18.3.115', family: 4 },
    { address: '2606:4700::6812:1234', family: 6 },
    { address: '2606:4700::6812:5678', family: 6 },
  ]);

  const lookup = buildPinnedLookup(resolved.pinnedAddresses);
  assert.ok(lookup);
  await new Promise<void>((resolve, reject) => {
    lookup('openrouter.ai', {}, (err, address, family) => {
      try {
        assert.equal(err, null);
        assert.equal(address, '104.18.2.115');
        assert.equal(family, 4);
        resolve();
      } catch (assertionError) {
        reject(assertionError);
      }
    });
  });

  // SSRF check must still reject if ANY IPv6 or IPv4 address is private/local
  await assert.rejects(
    () =>
      resolveAndAssertSafeOutboundUrl('https://mixed-ssrf.example/v1', {
        dnsLookup: async () => [
          { address: '104.18.2.115', family: 4 },
          { address: 'fd00::1', family: 6 },
        ],
      }),
    (err: unknown) => err instanceof OutboundDestinationError && err.code === 'invalid_endpoint',
  );
  await assert.rejects(
    () =>
      resolveAndAssertSafeOutboundUrl('https://mixed-ssrf-v4.example/v1', {
        dnsLookup: async () => [
          { address: '2606:4700::6812:1234', family: 6 },
          { address: '10.0.0.1', family: 4 },
        ],
      }),
    (err: unknown) => err instanceof OutboundDestinationError && err.code === 'invalid_endpoint',
  );
});

test('executeOpenAiStructuredJson skips json_schema on OpenRouter with default max_tokens=4096, downgrades on 422, and honors explicit maxTokens + full downgrade on non-OpenRouter', async () => {
  // 1. OpenRouter skips wasted json_schema round-trip, sends json_object + schema prompt + max_tokens=4096 directly
  const captured: Array<{
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
  }> = [];

  const fetchMock: FetchLike = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    captured.push({ url, headers, body });

    if (captured.length === 1) {
      return new Response(
        JSON.stringify({
          error: { message: 'response_format json_object is not supported for this route' },
        }),
        { status: 422, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content:
                '<think>reasoning tokens</think>\n```json\n{"ok":true,"mode":"prompt_only"}\n```',
            },
          },
        ],
        usage: { prompt_tokens: 45, completion_tokens: 30 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const result = await executeOpenAiStructuredJson({
    apiUrl: OPENROUTER_URL,
    apiKey: 'test-openrouter-key-1234',
    model: 'recursive/flint-v1.1:free',
    timeoutMs: 10_000,
    fetchFn: fetchMock,
    dnsLookup: PUBLIC_DNS,
    retryDelayMs: 1,
    prompt: {
      system: 'Return JSON only.',
      user: 'Say ok.',
      schemaName: 'test_schema',
      jsonSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['ok', 'mode'],
        properties: { ok: { type: 'boolean' }, mode: { type: 'string' } },
      },
    },
  });

  assert.deepEqual(result.parsedContent, { ok: true, mode: 'prompt_only' });
  // Only 2 attempts (json_object -> prompt_only), NEVER wasted a json_schema call on OpenRouter!
  assert.equal(captured.length, 2);

  for (const call of captured) {
    assert.equal(call.headers['http-referer'], 'https://www.fluentduo.tech');
    assert.equal(call.headers['x-title'], 'FluentDuo');
    assert.deepEqual(call.body['reasoning'], { effort: 'low' });
    assert.equal(call.body['max_tokens'], 4096);
    const messages = call.body['messages'] as Array<{ role: string; content: string }>;
    assert.ok(messages[0]?.content.includes('"required":["ok","mode"]'));
  }

  assert.deepEqual(captured[0]?.body['response_format'], { type: 'json_object' });
  assert.equal('response_format' in (captured[1]?.body ?? {}), false);

  // 2. Non-OpenRouter endpoint still uses json_schema -> json_object -> prompt_only ladder and honors explicit maxTokens
  const nonOrCaptured: Array<Record<string, unknown>> = [];
  const nonOrRes = await executeOpenAiStructuredJson({
    apiUrl: 'https://api.openai.com/v1/chat/completions',
    apiKey: 'test-openai-key-1234',
    model: 'gpt-4o-mini',
    timeoutMs: 10_000,
    fetchFn: async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      nonOrCaptured.push(body);
      if (nonOrCaptured.length === 1) {
        return new Response(
          JSON.stringify({
            error: { message: 'structured_outputs / json_schema unsupported' },
          }),
          { status: 400 },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true,"mode":"json_object"}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200 },
      );
    },
    dnsLookup: PUBLIC_DNS,
    retryDelayMs: 1,
    prompt: {
      system: 'Return JSON only.',
      user: 'Say ok.',
      schemaName: 'test_schema',
      maxTokens: 2048,
      jsonSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['ok', 'mode'],
        properties: { ok: { type: 'boolean' }, mode: { type: 'string' } },
      },
    },
  });
  assert.deepEqual(nonOrRes.parsedContent, { ok: true, mode: 'json_object' });
  assert.equal(nonOrCaptured.length, 2);
  assert.equal((nonOrCaptured[0]?.['response_format'] as { type?: string })?.type, 'json_schema');
  assert.deepEqual(nonOrCaptured[1]?.['response_format'], { type: 'json_object' });
  assert.equal(nonOrCaptured[0]?.['max_tokens'], 2048);
  assert.equal(nonOrCaptured[1]?.['max_tokens'], 2048);
});

test('executeOpenAiStructuredJson retries 429/503 with Retry-After and falls back once to fallbackModel', async () => {
  assert.equal(
    computeRetryBackoffMs(0, 1000, '2', 10_000, () => 0.5),
    2000,
  );
  assert.equal(
    computeRetryBackoffMs(0, 1000, '999', 5_000, () => 0.5),
    5000,
  );
  const jittered0 = computeRetryBackoffMs(0, 1000, null, 10_000, () => 0.5);
  const jittered1 = computeRetryBackoffMs(1, 1000, null, 10_000, () => 0.5);
  assert.ok(jittered0 >= 800 && jittered0 <= 1200);
  assert.ok(jittered1 >= 2000 && jittered1 <= 3000);

  const requestedModels: string[] = [];
  const fetchMock: FetchLike = async (_input, init) => {
    const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
    requestedModels.push(body.model ?? '');
    if (body.model === 'recursive/flint-v1.1:free') {
      return new Response('rate limited', {
        status: requestedModels.length === 1 ? 429 : 503,
        headers: { 'retry-after': '0' },
      });
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"ok":true,"from":"fallback"}' } }],
        usage: { prompt_tokens: 12, completion_tokens: 8 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const res = await executeOpenAiStructuredJson({
    apiUrl: OPENROUTER_URL,
    apiKey: 'test-openrouter-key-5678',
    model: 'recursive/flint-v1.1:free',
    fallbackModel: 'meta-llama/llama-3.3-70b-instruct:free',
    reasoningEffort: 'minimal',
    timeoutMs: 10_000,
    fetchFn: fetchMock,
    dnsLookup: PUBLIC_DNS,
    maxRetries: 2,
    retryDelayMs: 1,
    prompt: {
      system: 'Return JSON',
      user: 'Hello',
      schemaName: 'fallback_test',
      jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
    },
  });

  // 1 initial + 2 retries on primary, then 1 attempt on fallbackModel
  assert.deepEqual(requestedModels, [
    'recursive/flint-v1.1:free',
    'recursive/flint-v1.1:free',
    'recursive/flint-v1.1:free',
    'meta-llama/llama-3.3-70b-instruct:free',
  ]);
  assert.deepEqual(res.parsedContent, { ok: true, from: 'fallback' });
  assert.equal(res.model, 'meta-llama/llama-3.3-70b-instruct:free');

  // Also verify LiveOpenAiCompatibleAdapter forwards OpenRouter options (json_object + max_tokens=4096) & downgrade
  let adapterCalls = 0;
  const adapter = new LiveOpenAiCompatibleAdapter(
    OPENROUTER_URL,
    'test-openrouter-key-5678',
    'recursive/flint-v1.1:free',
    10_000,
    async (_url, init) => {
      adapterCalls += 1;
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      assert.deepEqual(body['reasoning'], { effort: 'low' });
      assert.equal(body['max_tokens'], 4096);
      if (adapterCalls === 1) {
        assert.deepEqual(body['response_format'], { type: 'json_object' });
        return new Response(JSON.stringify({ error: { message: 'json_object not supported' } }), {
          status: 400,
        });
      }
      assert.equal('response_format' in body, false);
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '<think>drafting assignment</think>```json\n' +
                  JSON.stringify({
                    task_kind: 'assignment_suggestion',
                    title: 'Cohesion Practice',
                    instructions: 'Write 200 words using discourse markers.',
                    skill: 'writing',
                    writing_task_type: 'ielts_writing_task2',
                    suggested_due_days: 5,
                    linked_goal_item_ids: [],
                    rationale: 'Focuses on linking devices.',
                  }) +
                  '\n```',
              },
            },
          ],
          usage: { prompt_tokens: 20, completion_tokens: 40 },
        }),
        { status: 200 },
      );
    },
    PUBLIC_DNS,
    { reasoningEffort: 'low', retryDelayMs: 1 },
  );
  const ctx = buildSanitizedAiContext({
    task_kind: 'assignment_suggestion',
    enrollment_id: '11111111-1111-4111-8111-111111111111',
    mentor_id: '22222222-2222-4222-8222-222222222222',
    rubric: {
      version: 'ielts-academic-v1',
      program: 'ielts_academic',
      title: 'IELTS Academic v1',
      scale_min: 0,
      scale_max: 9,
      step: 0.5,
      unit_label: 'band',
      aggregation_rule: 'mean_half_band',
    },
    rubric_criteria: [
      { criterion_code: 'coherence', title: 'Coherence', description: 'Logical flow' },
    ],
    student_target_description: 'Reach band 7.0',
    plan_snapshot: null,
    goal_evidence_excerpts: [],
    assignment: null,
    submission: null,
    focus_skill: 'writing',
    teacher_guidance: null,
  });
  const adapterResult = await adapter.generate(ctx);
  assert.equal(adapterResult.task_kind, 'assignment_suggestion');
  assert.equal(adapterCalls, 2);
});

test('executeOpenAiStructuredJson caps OpenRouter primary timeout when distinct fallbackModel is set and preserves full timeout otherwise', async () => {
  assert.equal(OPENROUTER_PRIMARY_WITH_FALLBACK_TIMEOUT_MS, 25_000);

  const origTimeout = AbortSignal.timeout;
  const capturedTimeouts: number[] = [];
  AbortSignal.timeout = ((ms: number) => {
    capturedTimeouts.push(ms);
    return origTimeout.call(AbortSignal, ms);
  }) as typeof AbortSignal.timeout;

  try {
    // 1. OpenRouter WITH distinct fallbackModel + timeoutMs=60000:
    //    primary capped to <= 25_000ms, 0 retries on timeout, hands off immediately to fallbackModel!
    const requestedModels: string[] = [];
    const fallbackRes = await executeOpenAiStructuredJson({
      apiUrl: OPENROUTER_URL,
      apiKey: 'test-openrouter-key-timeout',
      model: 'recursive/flint-v1.1:free',
      fallbackModel: 'openrouter/free',
      timeoutMs: 60_000,
      maxRetries: 2,
      retryDelayMs: 1,
      dnsLookup: PUBLIC_DNS,
      fetchFn: async (_input, init) => {
        const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
        requestedModels.push(body.model ?? '');
        if (body.model === 'recursive/flint-v1.1:free') {
          const err = new Error('Primary reasoning model timed out');
          err.name = 'TimeoutError';
          throw err;
        }
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"ok":true,"source":"fast-fallback"}' } }],
            usage: { prompt_tokens: 15, completion_tokens: 9 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      },
      prompt: {
        system: 'Return JSON',
        user: 'Build roadmap',
        schemaName: 'roadmap_test',
        jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
      },
    });

    assert.deepEqual(requestedModels, ['recursive/flint-v1.1:free', 'openrouter/free']);
    assert.deepEqual(fallbackRes.parsedContent, { ok: true, source: 'fast-fallback' });
    assert.equal(fallbackRes.model, 'openrouter/free');
    assert.equal(capturedTimeouts.length, 2);
    assert.ok(
      (capturedTimeouts[0] ?? 0) > 0 && (capturedTimeouts[0] ?? 0) <= 25_000,
      `Expected primary timeout <= 25000ms, got ${capturedTimeouts[0]}`,
    );
    assert.ok(
      (capturedTimeouts[1] ?? 0) >= 15_000 && (capturedTimeouts[1] ?? 0) <= 60_000,
      `Expected fallback timeout in [15000, 60000]ms, got ${capturedTimeouts[1]}`,
    );

    // 2. OpenRouter WITHOUT fallbackModel keeps full timeoutMs (60_000ms)
    capturedTimeouts.length = 0;
    const noFallbackRes = await executeOpenAiStructuredJson({
      apiUrl: OPENROUTER_URL,
      apiKey: 'test-openrouter-key-timeout',
      model: 'recursive/flint-v1.1:free',
      timeoutMs: 60_000,
      dnsLookup: PUBLIC_DNS,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"ok":true}' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      prompt: {
        system: 'Return JSON',
        user: 'Ping',
        schemaName: 'ping_test',
        jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
      },
    });
    assert.deepEqual(noFallbackRes.parsedContent, { ok: true });
    assert.equal(capturedTimeouts.length, 1);
    assert.ok(
      (capturedTimeouts[0] ?? 0) >= 59_000 && (capturedTimeouts[0] ?? 0) <= 60_000,
      `Expected full ~60000ms timeout without fallbackModel, got ${capturedTimeouts[0]}`,
    );

    // 3. Non-OpenRouter endpoint with fallbackModel preserves full timeoutMs (60_000ms)
    capturedTimeouts.length = 0;
    await executeOpenAiStructuredJson({
      apiUrl: 'https://api.openai.com/v1/chat/completions',
      apiKey: 'test-openai-key-timeout',
      model: 'gpt-4o',
      fallbackModel: 'gpt-4o-mini',
      timeoutMs: 60_000,
      dnsLookup: PUBLIC_DNS,
      fetchFn: async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"ok":true}' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      prompt: {
        system: 'Return JSON',
        user: 'Ping',
        schemaName: 'ping_test',
        jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
      },
    });
    assert.equal(capturedTimeouts.length, 1);
    assert.ok(
      (capturedTimeouts[0] ?? 0) >= 59_000 && (capturedTimeouts[0] ?? 0) <= 60_000,
      `Expected full ~60000ms timeout for non-OpenRouter endpoint, got ${capturedTimeouts[0]}`,
    );
  } finally {
    AbortSignal.timeout = origTimeout;
  }
});

test('executeOpenAiStructuredJson maps HTTP 200 body stream abort to AI_PROVIDER_TIMEOUT and falls back to fallbackModel', async () => {
  const makeAbortedKeepAliveResponse = () => {
    let sentSpaces = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (!sentSpaces) {
          sentSpaces = true;
          controller.enqueue(new TextEncoder().encode('   \n'));
          return;
        }
        controller.error(new Error('aborted'));
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  // 1. With distinct fallbackModel: HTTP 200 stream abort triggers fallback cleanly
  const requestedModels: string[] = [];
  const res = await executeOpenAiStructuredJson({
    apiUrl: OPENROUTER_URL,
    apiKey: 'test-openrouter-key-stream-abort',
    model: 'recursive/flint-v1.1:free',
    fallbackModel: 'openrouter/free',
    timeoutMs: 60_000,
    maxRetries: 2,
    retryDelayMs: 1,
    dnsLookup: PUBLIC_DNS,
    fetchFn: async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as { model?: string };
      requestedModels.push(body.model ?? '');
      if (body.model === 'recursive/flint-v1.1:free') {
        return makeAbortedKeepAliveResponse();
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true,"recovered":"fallback"}' } }],
          usage: { prompt_tokens: 18, completion_tokens: 11 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
    prompt: {
      system: 'Return JSON',
      user: 'Generate curriculum',
      schemaName: 'stream_abort_test',
      jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
    },
  });

  assert.deepEqual(requestedModels, ['recursive/flint-v1.1:free', 'openrouter/free']);
  assert.deepEqual(res.parsedContent, { ok: true, recovered: 'fallback' });
  assert.equal(res.model, 'openrouter/free');

  // 2. Without fallbackModel: HTTP 200 body stream abort throws AiProviderException('AI_PROVIDER_TIMEOUT', ..., true)
  await assert.rejects(
    () =>
      executeOpenAiStructuredJson({
        apiUrl: OPENROUTER_URL,
        apiKey: 'test-openrouter-key-stream-abort',
        model: 'recursive/flint-v1.1:free',
        timeoutMs: 10_000,
        maxRetries: 0,
        dnsLookup: PUBLIC_DNS,
        fetchFn: async () => makeAbortedKeepAliveResponse(),
        prompt: {
          system: 'Return JSON',
          user: 'Generate curriculum',
          schemaName: 'stream_abort_test',
          jsonSchema: {
            type: 'object',
            properties: { ok: { type: 'boolean' } },
            required: ['ok'],
          },
        },
      }),
    (err: unknown) =>
      err instanceof AiProviderException &&
      err.code === 'AI_PROVIDER_TIMEOUT' &&
      err.retryable === true,
  );
});

test('Split AI settings: DTO accepts 120s timeout & split fields, preserves fast_model, blocks production fixture, and hardens testConnection for OpenRouter', async () => {
  // DTO validation: timeout_ms up to 120_000 and split fields
  const parsedInput = parse(updateAiSettingsInput, {
    version: 0,
    ai_enabled: true,
    execution_mode: 'live',
    provider: 'openai_compatible',
    api_url: OPENROUTER_URL,
    api_key: 'test-openrouter-key-9999',
    model: 'recursive/flint-v1.1:free',
    fallback_model: 'meta-llama/llama-3.3-70b-instruct:free',
    reasoning_effort: 'medium',
    audio_provider: 'gemini_rest',
    audio_api_url: 'https://generativelanguage.googleapis.com',
    audio_model: 'gemini-2.5-flash',
    audio_tts_model: 'gemini-2.5-flash-preview-tts',
    audio_api_key: 'test-gemini-audio-secret-8888',
    daily_user_limit: 30,
    learner_daily_limit: 25,
    max_input_chars: 12000,
    max_audio_bytes: 5242880,
    audio_mode: 'provider_audio',
    consent_default: 'allowed',
    tts_model: null,
    tts_voice: 'Kore',
    tts_api_url: null,
    timeout_ms: 120000,
  });
  assert.equal(parsedInput.timeout_ms, 120000);
  assert.equal(parsedInput.fallback_model, 'meta-llama/llama-3.3-70b-instruct:free');
  assert.equal(parsedInput.reasoning_effort, 'medium');
  assert.equal(parsedInput.audio_provider, 'gemini_rest');

  assert.throws(() =>
    parse(updateAiSettingsInput, {
      ...parsedInput,
      timeout_ms: 120001,
    }),
  );
  assert.equal(parse(testAiSettingsInput, { timeout_ms: 120000 }).timeout_ms, 120000);

  // Preserve fast_model when only model is updated on matching destination
  const harness = new SplitAiSettingsHarness();
  const baseCfg = makeConfig({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: OPENROUTER_URL,
    AI_API_KEY: 'test-env-openrouter-key-1111',
    AI_MODEL: 'recursive/flint-v1.1:free',
    AI_FAST_MODEL: 'meta-llama/llama-3.3-70b-instruct:free',
  });
  const service = harness.createService(baseCfg);
  const admin = makeActor('admin');

  const updated = await service.updateSettings(
    admin,
    parse(updateAiSettingsInput, {
      version: 0,
      ai_enabled: true,
      execution_mode: 'live',
      provider: 'openai_compatible',
      api_url: OPENROUTER_URL,
      model: 'qwen/qwen3-32b:free',
      fallback_model: 'meta-llama/llama-3.3-70b-instruct:free',
      reasoning_effort: 'low',
      audio_provider: 'gemini_rest',
      audio_api_url: 'https://generativelanguage.googleapis.com',
      audio_model: 'gemini-2.5-flash',
      audio_tts_model: 'gemini-2.5-flash-preview-tts',
      audio_api_key: 'test-gemini-audio-secret-8888',
      daily_user_limit: 30,
      learner_daily_limit: 25,
      max_input_chars: 12000,
      max_audio_bytes: 5242880,
      audio_mode: 'provider_audio',
      consent_default: 'allowed',
      tts_model: null,
      tts_voice: null,
      tts_api_url: null,
      timeout_ms: 90000,
    }),
    randomUUID(),
  );
  assert.equal(updated.status, 200);
  const view = aiSettingsOutput.parse(updated.body);
  assert.equal(view.fallback_model, 'meta-llama/llama-3.3-70b-instruct:free');
  assert.equal(view.reasoning_effort, 'low');
  assert.equal(view.audio_provider, 'gemini_rest');
  assert.equal(view.audio_api_key_configured, true);
  assert.equal(view.audio_api_key_source, 'database');
  assert.equal(view.audio_api_key_hint, '••••8888');
  assert.equal(JSON.stringify(view).includes('test-gemini-audio-secret-8888'), false);
  assert.equal(JSON.stringify(harness.audits).includes('test-gemini-audio-secret-8888'), false);

  const effective: AiRuntimeEffectiveConfig = await service.getEffective(true);
  assert.equal(effective.fast_model, 'meta-llama/llama-3.3-70b-instruct:free');
  assert.equal(effective.fallbackModel, 'meta-llama/llama-3.3-70b-instruct:free');
  assert.equal(effective.reasoningEffort, 'low');
  assert.equal(effective.audioChannel.provider, 'gemini_rest');
  assert.equal(effective.audioChannel.apiKey, 'test-gemini-audio-secret-8888');

  // Block saving execution_mode='fixture' when NODE_ENV === 'production'
  const prodHarness = new SplitAiSettingsHarness();
  const prodService = prodHarness.createService(makeConfig({ NODE_ENV: 'production' }));
  await assert.rejects(
    () =>
      prodService.updateSettings(
        admin,
        parse(updateAiSettingsInput, {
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
        }),
        randomUUID(),
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 400 && err.code === 'INVALID_AI_CONFIGURATION',
  );

  // testConnection() on OpenRouter uses max_tokens >= 128, reasoning: { effort: 'low' }, headers, and timeout >= 15_000 (up to 20_000)
  const probeCalls: Array<{
    url: string;
    headers: Record<string, string>;
    body: Record<string, unknown>;
    signal?: AbortSignal | null | undefined;
  }> = [];
  const probeHarness = new SplitAiSettingsHarness();
  const probeService = probeHarness.createService(
    makeConfig({
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: OPENROUTER_URL,
      AI_API_KEY: 'test-openrouter-probe-1234',
      AI_MODEL: 'recursive/flint-v1.1:free',
      AI_TIMEOUT_MS: '8000',
    }),
    async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      probeCalls.push({
        url,
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
        body: JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>,
        signal: init?.signal,
      });
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
    PUBLIC_DNS,
  );
  const probeRes = await probeService.testConnection(admin, {});
  assert.equal(probeRes.ok, true);
  assert.equal(probeCalls.length, 1);
  assert.equal(probeCalls[0]?.headers['http-referer'], 'https://www.fluentduo.tech');
  assert.equal(probeCalls[0]?.headers['x-title'], 'FluentDuo');
  assert.equal(Number(probeCalls[0]?.body['max_tokens']), 128);
  assert.deepEqual(probeCalls[0]?.body['reasoning'], { effort: 'low' });

  // Verify timeoutMs is honored up to 20_000 (a 9s timeout would fail if capped at old 8_000; test via explicit 16_000 + immediate success + verifying slow-timeout config)
  const slowDnsCheckHarness = new SplitAiSettingsHarness();
  let observedTimeoutReached = false;
  const origTimeout = AbortSignal.timeout;
  let capturedTimeoutMs = 0;
  AbortSignal.timeout = ((ms: number) => {
    capturedTimeoutMs = ms;
    observedTimeoutReached = true;
    return origTimeout.call(AbortSignal, ms);
  }) as typeof AbortSignal.timeout;
  try {
    const tService = slowDnsCheckHarness.createService(
      makeConfig({
        AI_ENABLED: 'true',
        AI_EXECUTION_MODE: 'live',
        AI_PROVIDER: 'openai_compatible',
        AI_API_URL: OPENROUTER_URL,
        AI_API_KEY: 'test-openrouter-probe-1234',
        AI_MODEL: 'recursive/flint-v1.1:free',
        AI_TIMEOUT_MS: '8000',
      }),
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      PUBLIC_DNS,
    );
    await tService.testConnection(admin, {});
  } finally {
    AbortSignal.timeout = origTimeout;
  }
  assert.equal(observedTimeoutReached, true);
  assert.ok(
    capturedTimeoutMs >= 15_000 && capturedTimeoutMs <= 20_000,
    `Expected OpenRouter testConnection timeoutMs in [15000, 20000], got ${capturedTimeoutMs}`,
  );
});

test('Split audio channel isolates OpenRouter text-only endpoint and routes audio/TTS only through independent audio provider', async () => {
  // 1. OpenRouter text-only with audio_provider='disabled': audio & TTS MUST fail cleanly without calling OpenRouter!
  let openRouterAudioCalls = 0;
  const disabledAudioCfg = makeConfig({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: OPENROUTER_URL,
    AI_API_KEY: 'test-openrouter-text-key',
    AI_MODEL: 'recursive/flint-v1.1:free',
    AI_AUDIO_MODE: 'provider_audio',
    AI_AUDIO_PROVIDER: 'disabled',
  });
  const resolvedDisabled = appConfigToResolved(disabledAudioCfg);
  assert.equal(resolvedDisabled.audioChannel.provider, 'disabled');

  const disabledRegistry = new AiProviderRegistry(
    disabledAudioCfg,
    async () => {
      openRouterAudioCalls += 1;
      return new Response('{}', { status: 200 });
    },
    undefined,
    PUBLIC_DNS,
  );
  assert.equal(disabledRegistry.speakingMode(), 'unavailable');
  assert.deepEqual(disabledRegistry.supportedAudioUploadMimes(), []);

  await assert.rejects(
    () =>
      disabledRegistry.generateStructuredJson({
        system: 'Grade speaking',
        user: 'Audio attached',
        schemaName: 'speaking_grade',
        jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
        audioInput: { mimeType: 'audio/wav', dataBase64: 'UklGRg==', durationSeconds: 2 },
        fixtureOutput: () => ({ ok: true }),
        validate: (raw) => ({ ok: true, data: raw as { ok: boolean } }),
      }),
    (err: unknown) => err instanceof AiProviderException && err.code === 'AI_DISABLED',
  );

  await assert.rejects(
    () =>
      disabledRegistry.synthesizeListeningAudio({
        sessionId: randomUUID(),
        audioScript: 'Hello world',
        segments: [{ speaker_label: 'Host', text: 'Hello world' }],
      }),
    (err: unknown) => err instanceof AiProviderException && err.code === 'AI_DISABLED',
  );
  assert.equal(openRouterAudioCalls, 0);

  // 2. OpenRouter text + Gemini independent audio channel: text -> OpenRouter, speaking + TTS -> Gemini!
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const sampleWav = buildToneWav(1);
  const splitCfg = makeConfig({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: OPENROUTER_URL,
    AI_API_KEY: 'test-openrouter-text-key',
    AI_MODEL: 'recursive/flint-v1.1:free',
    AI_AUDIO_MODE: 'provider_audio',
    AI_AUDIO_PROVIDER: 'gemini_rest',
    AI_AUDIO_API_URL: 'https://generativelanguage.googleapis.com',
    AI_AUDIO_MODEL: 'gemini-2.5-flash',
    AI_AUDIO_TTS_MODEL: 'gemini-2.5-flash-preview-tts',
    AI_AUDIO_API_KEY: 'test-gemini-audio-key-7777',
  });
  const splitRegistry = new AiProviderRegistry(
    splitCfg,
    async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const headers = Object.fromEntries(new Headers(init?.headers).entries());
      calls.push({ url, headers });
      if (url.includes('openrouter.ai')) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"channel":"text"}' } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          { status: 200 },
        );
      }
      if (url.includes('gemini-2.5-flash-preview-tts')) {
        return new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    { inlineData: { mimeType: 'audio/wav', data: sampleWav.toString('base64') } },
                  ],
                },
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"channel":"audio"}' }] } }],
          usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 10 },
        }),
        { status: 200 },
      );
    },
    undefined,
    PUBLIC_DNS,
  );
  assert.equal(splitRegistry.speakingMode(), 'live');
  assert.deepEqual(splitRegistry.supportedAudioUploadMimes(), [
    'audio/wav',
    'audio/webm',
    'audio/ogg',
    'audio/mpeg',
    'audio/mp4',
  ]);

  const textRes = await splitRegistry.generateStructuredJson({
    system: 'sys',
    user: 'usr',
    schemaName: 'text_test',
    jsonSchema: { type: 'object', properties: { channel: { type: 'string' } } },
    fixtureOutput: () => ({ channel: 'fixture' }),
    validate: (raw) => ({ ok: true, data: raw as { channel: string } }),
  });
  assert.equal(textRes.provider, 'openai_compatible');
  assert.equal(textRes.data.channel, 'text');
  assert.ok(calls[0]?.url.includes('openrouter.ai'));

  const audioRes = await splitRegistry.generateStructuredJson({
    system: 'sys',
    user: 'usr',
    schemaName: 'audio_test',
    jsonSchema: { type: 'object', properties: { channel: { type: 'string' } } },
    audioInput: { mimeType: 'audio/webm', dataBase64: 'GkXfoA==', durationSeconds: 3 },
    fixtureOutput: () => ({ channel: 'fixture' }),
    validate: (raw) => ({ ok: true, data: raw as { channel: string } }),
  });
  assert.equal(audioRes.provider, 'gemini_rest');
  assert.equal(audioRes.model, 'gemini-2.5-flash');
  assert.equal(audioRes.data.channel, 'audio');
  assert.ok(calls[1]?.url.includes('generativelanguage.googleapis.com'));
  assert.equal(calls[1]?.headers['x-goog-api-key'], 'test-gemini-audio-key-7777');

  const ttsRes = await splitRegistry.synthesizeListeningAudio({
    sessionId: randomUUID(),
    audioScript: 'Welcome to FluentDuo.',
    segments: [{ speaker_label: 'Host', text: 'Welcome to FluentDuo.' }],
  });
  assert.equal(ttsRes.provider, 'gemini_rest');
  assert.equal(ttsRes.model, 'gemini-2.5-flash-preview-tts');
  assert.ok(calls[2]?.url.includes('generativelanguage.googleapis.com'));
  assert.equal(calls[2]?.headers['x-goog-api-key'], 'test-gemini-audio-key-7777');
});

test('ExamsService.generateAiExam and gradeEssayWithAi refresh live config, enforce AI consent, and enforce daily quota', async () => {
  const student = makeActor('student');
  const enrollmentId = '44444444-4444-4444-8444-444444444444';

  function makeExamsHarness(opts: {
    aiEnabled: boolean;
    consentRow: { allowed: boolean } | null;
    consentDefault?: 'allowed' | 'required';
    dailyUsage: number;
    learnerDailyLimit?: number;
  }) {
    let refreshCalls = 0;
    let aiGenerateCalls = 0;
    const effective = {
      ...appConfigToResolved(makeConfig()),
      ai_enabled: opts.aiEnabled,
      execution_mode: opts.aiEnabled ? ('fixture' as const) : ('disabled' as const),
      consent_default: opts.consentDefault ?? 'allowed',
      learner_daily_limit: opts.learnerDailyLimit ?? 5,
      daily_user_limit: 10,
    };

    const sqlClient: SqlClient = {
      query: async <T extends object = Record<string, unknown>>(
        sql: string,
      ): Promise<{ rows: T[]; rowCount: number | null }> => {
        if (sql.includes('FROM enrollments')) {
          return {
            rows: [
              {
                id: enrollmentId,
                student_id: student.id,
                mentor_id: '22222222-2222-4222-8222-222222222222',
                status: 'active',
                course_title_snapshot: 'IELTS Core',
              } as unknown as T,
            ],
            rowCount: 1,
          };
        }
        if (sql.includes('FROM ai_consents')) {
          return {
            rows: opts.consentRow ? [opts.consentRow as unknown as T] : [],
            rowCount: opts.consentRow ? 1 : 0,
          };
        }
        if (sql.includes('AS count')) {
          return {
            rows: [{ count: opts.dailyUsage } as unknown as T],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      },
    };
    const db = {
      query: sqlClient.query.bind(sqlClient),
      async transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
        return work({ query: sqlClient.query.bind(sqlClient) } as unknown as Transaction);
      },
    } as unknown as Database;

    const repo = {
      listAttemptsForEnrollment: async () => [],
      listPublishedBankPapersForRetrieval: async () => [],
      listQuestionsForPapers: async () => new Map(),
      listAttachmentsForPapers: async () => new Map(),
    } as unknown as ExamsRepository;

    const contentStore = new ExamContentStore(new R2StorageService(makeConfig()));

    const aiSettings = {
      refreshConfig: async () => {
        refreshCalls += 1;
        return effective;
      },
      getEffective: async () => {
        refreshCalls += 1;
        return effective;
      },
      resolveConsentDefault: async () => effective.consent_default,
    } as unknown as AiSettingsService;

    const aiRegistry = {
      isEnabled: () => true, // intentionally stale to prove refreshConfig() is respected!
      refreshConfig: async () => effective,
      generateStructuredJson: async ({ fixtureOutput }: { fixtureOutput: () => unknown }) => {
        aiGenerateCalls += 1;
        return {
          provider: 'deterministic_fixture',
          model: 'fluentduo-fixture-v1',
          data: fixtureOutput(),
          usage: { input_tokens: 10, output_tokens: 10, latency_ms: 1 },
        };
      },
    } as unknown as AiProviderRegistry;

    const service = new ExamsService(
      db,
      new FixedClock(),
      repo,
      contentStore,
      undefined,
      undefined,
      aiRegistry,
      aiSettings,
    );
    return {
      service,
      getRefreshCalls: () => refreshCalls,
      getAiGenerateCalls: () => aiGenerateCalls,
    };
  }

  const sampleExamInput = {
    enrollment_id: enrollmentId,
    exam_track: 'ielts' as const,
    cefr_level: 'B2' as const,
    focus_skills: ['reading' as const],
    duration_minutes: 15,
    generation_mode: 'generate_only' as const,
  };
  const sampleEssayQuestion = {
    id: '55555555-5555-4555-8555-555555555555',
    order_index: 1,
    skill: 'writing' as const,
    question_type: 'essay' as const,
    passage: null,
    prompt: 'Discuss remote work benefits.',
    options: [],
    correct_answer: null,
    explanation: 'Evaluate clarity and coherence.',
    points: 10,
  };

  // 1. Live runtime config disabled -> 503 AI_DISABLED even when stale isEnabled() === true
  const disabled = makeExamsHarness({
    aiEnabled: false,
    consentRow: { allowed: true },
    dailyUsage: 0,
  });
  await assert.rejects(
    () => disabled.service.generateAiExam(student, sampleExamInput),
    (err: unknown) => err instanceof AppError && err.status === 503 && err.code === 'AI_DISABLED',
  );
  assert.ok(disabled.getRefreshCalls() >= 1);
  assert.equal(disabled.getAiGenerateCalls(), 0);

  await assert.rejects(
    () =>
      disabled.service.gradeEssayWithAi(
        student,
        enrollmentId,
        sampleEssayQuestion,
        'Remote work saves commute time and improves focus.',
      ),
    (err: unknown) => err instanceof AppError && err.status === 503 && err.code === 'AI_DISABLED',
  );
  assert.equal(disabled.getAiGenerateCalls(), 0);

  // 2. Revoked consent or consent_default='required' without consent row -> 409 AI_CONSENT_REQUIRED
  const revoked = makeExamsHarness({
    aiEnabled: true,
    consentRow: { allowed: false },
    dailyUsage: 0,
  });
  await assert.rejects(
    () => revoked.service.generateAiExam(student, sampleExamInput),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'AI_CONSENT_REQUIRED',
  );
  await assert.rejects(
    () =>
      revoked.service.gradeEssayWithAi(
        student,
        enrollmentId,
        sampleEssayQuestion,
        'Remote work saves commute time.',
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'AI_CONSENT_REQUIRED',
  );
  assert.equal(revoked.getAiGenerateCalls(), 0);

  const missingConsent = makeExamsHarness({
    aiEnabled: true,
    consentRow: null,
    consentDefault: 'required',
    dailyUsage: 0,
  });
  await assert.rejects(
    () => missingConsent.service.generateAiExam(student, sampleExamInput),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'AI_CONSENT_REQUIRED',
  );

  // 3. Daily quota reached -> 429 AI_DAILY_LIMIT
  const overQuota = makeExamsHarness({
    aiEnabled: true,
    consentRow: { allowed: true },
    dailyUsage: 5,
    learnerDailyLimit: 5,
  });
  await assert.rejects(
    () => overQuota.service.generateAiExam(student, sampleExamInput),
    (err: unknown) =>
      err instanceof AppError && err.status === 429 && err.code === 'AI_DAILY_LIMIT',
  );
  await assert.rejects(
    () =>
      overQuota.service.gradeEssayWithAi(
        student,
        enrollmentId,
        sampleEssayQuestion,
        'Remote work saves commute time.',
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 429 && err.code === 'AI_DAILY_LIMIT',
  );
  assert.equal(overQuota.getAiGenerateCalls(), 0);

  // 4. Enabled + consented + under quota -> gradeEssayWithAi succeeds
  const allowed = makeExamsHarness({
    aiEnabled: true,
    consentRow: { allowed: true },
    dailyUsage: 1,
    learnerDailyLimit: 5,
  });
  const graded = await allowed.service.gradeEssayWithAi(
    student,
    enrollmentId,
    sampleEssayQuestion,
    'Remote work saves commute time and lets employees focus deeply on complex deliverables.',
  );
  assert.ok(graded !== null);
  assert.ok(graded.awarded_points >= 0 && graded.awarded_points <= 10);
  assert.ok(graded.comment.length > 0);
  assert.equal(allowed.getAiGenerateCalls(), 1);
});

test('NVIDIA NIM thinking guard disables hidden thinking by default, retries same json_schema mode on rejection, honors retryOnTimeout=false, and guards testConnection', async () => {
  const NVIDIA_NIM_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';

  // 1. isNvidiaNimUrl host detection
  assert.equal(isNvidiaNimUrl(NVIDIA_NIM_URL), true);
  assert.equal(isNvidiaNimUrl('https://sub.api.nvidia.com/v1/chat/completions'), true);
  assert.equal(isNvidiaNimUrl(OPENROUTER_URL), false);
  assert.equal(isNvidiaNimUrl('https://api.openai.com/v1/chat/completions'), false);
  assert.equal(isNvidiaNimUrl(null), false);

  const samplePrompt = {
    system: 'Return JSON',
    user: 'Generate roadmap',
    schemaName: 'stage1_test',
    jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
  };

  // 2. Default / low reasoningEffort sends chat_template_kwargs: { enable_thinking: false }; medium/high & non-NIM omit it
  const capturedBodies: Array<Record<string, unknown>> = [];
  const okFetch: FetchLike = async (_url, init) => {
    capturedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"ok":true}' } }],
        usage: { prompt_tokens: 12, completion_tokens: 6 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  await executeOpenAiStructuredJson({
    apiUrl: NVIDIA_NIM_URL,
    apiKey: 'test-key',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    timeoutMs: 10_000,
    maxRetries: 0,
    retryDelayMs: 1,
    dnsLookup: PUBLIC_DNS,
    fetchFn: okFetch,
    prompt: samplePrompt,
  });
  await executeOpenAiStructuredJson({
    apiUrl: NVIDIA_NIM_URL,
    apiKey: 'test-key',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    reasoningEffort: 'low',
    timeoutMs: 10_000,
    maxRetries: 0,
    retryDelayMs: 1,
    dnsLookup: PUBLIC_DNS,
    fetchFn: okFetch,
    prompt: samplePrompt,
  });
  await executeOpenAiStructuredJson({
    apiUrl: NVIDIA_NIM_URL,
    apiKey: 'test-key',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    reasoningEffort: 'high',
    timeoutMs: 10_000,
    maxRetries: 0,
    retryDelayMs: 1,
    dnsLookup: PUBLIC_DNS,
    fetchFn: okFetch,
    prompt: samplePrompt,
  });
  await executeOpenAiStructuredJson({
    apiUrl: 'https://api.openai.com/v1/chat/completions',
    apiKey: 'test-openai-key-1234',
    model: 'gpt-4o-mini',
    timeoutMs: 10_000,
    maxRetries: 0,
    retryDelayMs: 1,
    dnsLookup: PUBLIC_DNS,
    fetchFn: okFetch,
    prompt: samplePrompt,
  });

  assert.deepEqual(capturedBodies[0]?.['chat_template_kwargs'], { enable_thinking: false });
  assert.deepEqual(capturedBodies[1]?.['chat_template_kwargs'], { enable_thinking: false });
  assert.equal('chat_template_kwargs' in (capturedBodies[2] ?? {}), false);
  assert.equal('chat_template_kwargs' in (capturedBodies[3] ?? {}), false);

  // 3. Review Focus #1: 400 rejecting chat_template_kwargs retries SAME json_schema mode without downgrading to json_object
  const retryBodies: Array<Record<string, unknown>> = [];
  const retryRes = await executeOpenAiStructuredJson({
    apiUrl: NVIDIA_NIM_URL,
    apiKey: 'test-key',
    model: 'nvidia/other-model',
    timeoutMs: 10_000,
    maxRetries: 0,
    retryDelayMs: 1,
    dnsLookup: PUBLIC_DNS,
    fetchFn: async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      retryBodies.push(body);
      if (retryBodies.length === 1) {
        return new Response(
          JSON.stringify({ error: { message: 'Unsupported parameter: chat_template_kwargs' } }),
          { status: 400, headers: { 'content-type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: '{"ok":true}' } }],
          usage: { prompt_tokens: 10, completion_tokens: 5 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
    prompt: samplePrompt,
  });
  assert.deepEqual(retryRes.parsedContent, { ok: true });
  assert.equal(retryBodies.length, 2);
  assert.deepEqual(retryBodies[0]?.['chat_template_kwargs'], { enable_thinking: false });
  assert.equal(
    (retryBodies[0]?.['response_format'] as Record<string, unknown> | undefined)?.['type'],
    'json_schema',
  );
  assert.equal('chat_template_kwargs' in (retryBodies[1] ?? {}), false);
  assert.equal(
    (retryBodies[1]?.['response_format'] as Record<string, unknown> | undefined)?.['type'],
    'json_schema',
  );

  // 4. AiProviderRegistry.generateStructuredJson forwards retryOnTimeout=false even when maxRetries=1
  let timeoutCalls = 0;
  const registry = new AiProviderRegistry(
    makeConfig({
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: NVIDIA_NIM_URL,
      AI_API_KEY: 'test-nvidia-key-timeout',
      AI_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    }),
    async () => {
      timeoutCalls += 1;
      const err = new Error('Simulated timeout');
      err.name = 'TimeoutError';
      throw err;
    },
    undefined,
    PUBLIC_DNS,
  );
  await assert.rejects(
    () =>
      registry.generateStructuredJson({
        modelTier: 'deep',
        maxRetries: 1,
        retryOnTimeout: false,
        system: 'Return JSON',
        user: 'Roadmap',
        schemaName: 'timeout_test',
        jsonSchema: samplePrompt.jsonSchema,
        fixtureOutput: () => ({ ok: true }),
        validate: (raw) => ({ ok: true, data: raw as { ok: boolean } }),
      }),
    (err: unknown) => err instanceof AiProviderException && err.code === 'AI_PROVIDER_TIMEOUT',
  );
  assert.equal(timeoutCalls, 1);

  // 5. AiSettingsService.testConnection sends chat_template_kwargs: { enable_thinking: false } on NVIDIA NIM
  const harness = new SplitAiSettingsHarness();
  let testConnBody: Record<string, unknown> | null = null;
  const settingsService = harness.createService(
    makeConfig({
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: NVIDIA_NIM_URL,
      AI_API_KEY: 'test-nvidia-key-conn',
      AI_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    }),
    async (_url, init) => {
      testConnBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(JSON.stringify({ choices: [{ message: { content: 'OK' } }] }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  );
  const connRes = await settingsService.testConnection(makeActor('admin'), {});
  assert.equal(connRes.ok, true);
  assert.deepEqual((testConnBody as Record<string, unknown> | null)?.['chat_template_kwargs'], {
    enable_thinking: false,
  });
});
