import assert from 'node:assert/strict';
import test from 'node:test';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { appConfigToResolved } from '../../apps/api/src/modules/ai/application/ai-settings.service';
import {
  AiProviderRegistry,
  parseOpenAiSsePayload,
  type FetchLike,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';

function buildHybridConfig(overrides: Record<string, string | undefined> = {}): AppConfig {
  const baseEnv: Record<string, string | undefined> = {
    NODE_ENV: 'test',
    APP_ORIGIN: 'https://localhost:8443',
    DATABASE_URL: 'postgresql://app_runtime:test@127.0.0.1:5432/fluentduo_test',
    CSRF_SECRET: 'test-csrf-secret-value-at-least-32-characters',
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: 'https://cloud.example.com/v1/chat/completions',
    AI_API_KEY: 'cloud-primary-api-key-1234',
    AI_MODEL: 'cloud/primary-120b',
    AI_FAST_API_URL: 'https://vps-local.example.com/v1/chat/completions',
    AI_FAST_API_KEY: 'vps-local-api-key-1234',
    AI_FAST_MODEL: 'qwen2.5-1.5b-instruct',
    AI_FAST_TIMEOUT_MS: '15000',
    AI_FAST_STREAM: 'true',
    AI_TIMEOUT_MS: '30000',
    ...overrides,
  };
  return new AppConfig(baseEnv as NodeJS.ProcessEnv);
}

test('parseOpenAiSsePayload reconstructs streamed JSON content and token usage', () => {
  const sse = [
    ': keepalive',
    'data: {"choices":[{"delta":{"content":"{\\"reply\\":"}}]}',
    '',
    'data: {"choices":[{"delta":{"content":"\\"Xin chào\\"}"}}]}',
    'data: {"choices":[],"usage":{"prompt_tokens":42,"completion_tokens":11}}',
    'data: [DONE]',
    '',
  ].join('\n');

  const parsed = parseOpenAiSsePayload(sse);
  assert.equal(parsed.content, '{"reply":"Xin chào"}');
  assert.equal(parsed.inputTokens, 42);
  assert.equal(parsed.outputTokens, 11);
});

test('AppConfig validates dedicated fast channel requirements and resolves fastChannel', () => {
  assert.throws(
    () => buildHybridConfig({ AI_FAST_API_KEY: undefined }),
    /Invalid configuration keys:.*AI_FAST_API_KEY/,
  );
  assert.throws(
    () => buildHybridConfig({ AI_FAST_MODEL: undefined }),
    /Invalid configuration keys:.*AI_FAST_MODEL/,
  );

  const cfg = buildHybridConfig();
  const resolved = appConfigToResolved(cfg);
  assert.deepEqual(resolved.fastChannel, {
    apiUrl: 'https://vps-local.example.com/v1/chat/completions',
    apiKey: 'vps-local-api-key-1234',
    model: 'qwen2.5-1.5b-instruct',
    timeoutMs: 15000,
    stream: true,
  });
});

test('Hybrid routing: fast hits local VPS SSE, deep hits cloud, busy/failure overflows cleanly to cloud', async () => {
  const cfg = buildHybridConfig();
  const seenCalls: Array<{
    url: string;
    model: string;
    stream: boolean | undefined;
    auth: string;
  }> = [];
  let releaseFirstFast!: () => void;
  const firstFastGate = new Promise<void>((resolve) => {
    releaseFirstFast = resolve;
  });
  let fastMode: 'ok_sse' | 'slow_gate' | 'http_524' | 'bad_schema' = 'ok_sse';

  const mockFetch: FetchLike = async (url, init) => {
    const target = String(url);
    const body = JSON.parse(String(init?.body ?? '{}')) as {
      model: string;
      stream?: boolean;
    };
    const headers = (init?.headers ?? {}) as Record<string, string>;
    seenCalls.push({
      url: target,
      model: body.model,
      stream: body.stream,
      auth: headers['Authorization'] ?? '',
    });

    if (target.includes('vps-local.example.com')) {
      if (fastMode === 'slow_gate') {
        await firstFastGate;
      }
      if (fastMode === 'http_524') {
        return new Response('Cloudflare timeout', { status: 524 });
      }
      if (fastMode === 'bad_schema') {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ wrong_field: 123 }) } }],
            usage: { prompt_tokens: 10, completion_tokens: 5 },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      const ssePayload = [
        'data: {"choices":[{"delta":{"content":"{\\"answer\\":"}}]}',
        'data: {"choices":[{"delta":{"content":"\\"from-vps\\"}"}}]}',
        'data: {"choices":[],"usage":{"prompt_tokens":20,"completion_tokens":8}}',
        'data: [DONE]',
      ].join('\n');
      return new Response(ssePayload, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream; charset=utf-8' },
      });
    }

    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ answer: 'from-cloud' }) } }],
        usage: { prompt_tokens: 30, completion_tokens: 12 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const registry = new AiProviderRegistry(cfg, mockFetch);

  const validate = (raw: unknown) => {
    const obj = raw as { answer?: unknown };
    if (typeof obj?.answer === 'string') {
      return { ok: true as const, data: { answer: obj.answer } };
    }
    return {
      ok: false as const,
      errorCode: 'AI_INVALID_OUTPUT' as const,
      reason: 'Missing answer string',
    };
  };

  // 1. modelTier='fast' hits VPS local with stream=true
  const fastResult = await registry.generateStructuredJson({
    modelTier: 'fast',
    system: 'Return JSON',
    user: 'Say hello',
    schemaName: 'reply',
    jsonSchema: {
      type: 'object',
      properties: { answer: { type: 'string' } },
      required: ['answer'],
    },
    fixtureOutput: () => ({ answer: 'fixture' }),
    validate,
  });
  assert.equal(fastResult.data.answer, 'from-vps');
  assert.equal(fastResult.model, 'qwen2.5-1.5b-instruct');
  assert.equal(seenCalls[0]?.url, 'https://vps-local.example.com/v1/chat/completions');
  assert.equal(seenCalls[0]?.stream, true);
  assert.equal(seenCalls[0]?.auth, 'Bearer vps-local-api-key-1234');

  // 2. modelTier='deep' goes straight to Primary Cloud
  const deepResult = await registry.generateStructuredJson({
    modelTier: 'deep',
    system: 'Return JSON',
    user: 'Generate roadmap',
    schemaName: 'reply',
    jsonSchema: {
      type: 'object',
      properties: { answer: { type: 'string' } },
      required: ['answer'],
    },
    fixtureOutput: () => ({ answer: 'fixture' }),
    validate,
  });
  assert.equal(deepResult.data.answer, 'from-cloud');
  assert.equal(deepResult.model, 'cloud/primary-120b');

  // 3. Concurrent fast request overflows immediately to Primary Cloud with cloud/primary-120b
  fastMode = 'slow_gate';
  const req1 = registry.generateStructuredJson({
    modelTier: 'fast',
    system: 'Return JSON',
    user: 'First concurrent',
    schemaName: 'reply',
    jsonSchema: {
      type: 'object',
      properties: { answer: { type: 'string' } },
      required: ['answer'],
    },
    fixtureOutput: () => ({ answer: 'fixture' }),
    validate,
  });
  await new Promise((r) => setTimeout(r, 10));
  const req2 = await registry.generateStructuredJson({
    modelTier: 'fast',
    system: 'Return JSON',
    user: 'Second concurrent',
    schemaName: 'reply',
    jsonSchema: {
      type: 'object',
      properties: { answer: { type: 'string' } },
      required: ['answer'],
    },
    fixtureOutput: () => ({ answer: 'fixture' }),
    validate,
  });
  assert.equal(req2.data.answer, 'from-cloud');
  assert.equal(req2.model, 'cloud/primary-120b');
  releaseFirstFast();
  const res1 = await req1;
  assert.equal(res1.data.answer, 'from-vps');

  // 4. VPS HTTP 524 falls back transparently to Primary Cloud
  fastMode = 'http_524';
  const fallback524 = await registry.generateStructuredJson({
    modelTier: 'fast',
    system: 'Return JSON',
    user: 'Handle 524',
    schemaName: 'reply',
    jsonSchema: {
      type: 'object',
      properties: { answer: { type: 'string' } },
      required: ['answer'],
    },
    fixtureOutput: () => ({ answer: 'fixture' }),
    validate,
  });
  assert.equal(fallback524.data.answer, 'from-cloud');
  assert.equal(fallback524.model, 'cloud/primary-120b');

  // 5. VPS schema validation failure falls back transparently to Primary Cloud
  fastMode = 'bad_schema';
  const fallbackSchema = await registry.generateStructuredJson({
    modelTier: 'fast',
    system: 'Return JSON',
    user: 'Handle bad schema',
    schemaName: 'reply',
    jsonSchema: {
      type: 'object',
      properties: { answer: { type: 'string' } },
      required: ['answer'],
    },
    fixtureOutput: () => ({ answer: 'fixture' }),
    validate,
  });
  assert.equal(fallbackSchema.data.answer, 'from-cloud');
  assert.equal(fallbackSchema.model, 'cloud/primary-120b');
});
