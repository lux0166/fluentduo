import assert from 'node:assert/strict';
import test from 'node:test';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { appConfigToResolved } from '../../apps/api/src/modules/ai/application/ai-settings.service';
import {
  decideHybridRoute,
  estimatePromptTokens,
  estimateSchemaComplexity,
} from '../../apps/api/src/modules/ai/domain/token-router.policy';
import {
  AiProviderRegistry,
  OPENROUTER_DEFAULT_MAX_TOKENS,
  executeGeminiTextStream,
  executeOpenAiTextStream,
  resolvePrimaryCloudMaxTokens,
  type DnsLookupLike,
  type FetchLike,
  type TextStreamEvent,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';

const PUBLIC_DNS: DnsLookupLike = async () => [{ address: '93.184.216.34', family: 4 }];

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
    AI_FAST_MODEL: 'qwen2.5-0.5b-instruct',
    AI_FAST_TIMEOUT_MS: '15000',
    AI_FAST_STREAM: 'true',
    AI_TIMEOUT_MS: '30000',
    ...overrides,
  };
  return new AppConfig(baseEnv as NodeJS.ProcessEnv);
}

function streamFromChunks(chunks: readonly string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      if (index >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(chunks[index]));
      index += 1;
    },
  });
}

test('estimatePromptTokens accurately accounts for Vietnamese diacritics (>= 650 tokens for 1500 Vietnamese chars)', () => {
  const viSentence =
    'Học viên cần cải thiện cấu trúc câu phức tiếng Anh ở kỹ năng viết luận học thuật, chú ý chia thì chính xác và dùng từ nối tự nhiên hơn. ';
  let viText = '';
  while (viText.length < 1500) {
    viText += viSentence;
  }
  viText = viText.slice(0, 1500);

  const viTokens = estimatePromptTokens('Bạn là gia sư tiếng Anh.', viText);
  assert.ok(
    viTokens >= 650,
    `Expected >= 650 tokens for 1500 accented Vietnamese chars, got ${viTokens}`,
  );

  const asciiText =
    'The student needs to practice complex English grammar structures daily. '.repeat(22);
  const asciiTokens = estimatePromptTokens('', asciiText.slice(0, 1500));
  assert.ok(
    asciiTokens >= 350 && asciiTokens <= 450,
    `Expected ~375 tokens for 1500 ASCII chars, got ${asciiTokens}`,
  );
  assert.ok(viTokens > asciiTokens * 1.5, 'Vietnamese text must estimate higher tokens than ASCII');
});

test('decideHybridRoute covers fast_local and all 4 cloud bypass reasons', () => {
  const fastRouting = {
    maxInputTokens: 900,
    maxOutputTokens: 450,
    circuitCooldownMs: 120_000,
  };
  const simpleSchema = {
    type: 'object',
    properties: { answer: { type: 'string' } },
    required: ['answer'],
  };
  const complexSchema = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            id: { type: 'string' },
            prompt: { type: 'string' },
            passage: { type: 'string' },
            options: { type: 'array', items: { type: 'string' } },
            rubric: {
              type: 'object',
              properties: {
                grammar: { type: 'number' },
                vocab: { type: 'number' },
                coherence: { type: 'number' },
                task: { type: 'number' },
              },
            },
          },
        },
      },
      summary: { type: 'string' },
      advice: { type: 'array', items: { type: 'string' } },
    },
  };

  assert.ok(estimateSchemaComplexity(complexSchema) > estimateSchemaComplexity(simpleSchema));

  // 1. fast_local
  const d1 = decideHybridRoute({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    hasFastChannel: true,
    system: 'You are Alex.',
    user: 'Explain present perfect briefly.',
    jsonSchema: simpleSchema,
    maxOutputTokens: 300,
    fastChannelInFlight: 0,
    fastCircuitOpenUntilMs: 0,
    nowMs: 10_000,
    fastRouting,
  });
  assert.equal(d1.channel, 'fast_local');
  assert.equal(d1.reason, 'fast_local');

  // 2. cloud_bypass_tokens (long Vietnamese prompt > 900 tokens)
  const d2 = decideHybridRoute({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    hasFastChannel: true,
    system: 'Bạn là gia sư AI FluentDuo.',
    user: 'Phân tích chi tiết bài viết luận tiếng Anh và toàn bộ ngữ cảnh các lỗi sai gần đây của học viên. '.repeat(
      25,
    ),
    jsonSchema: simpleSchema,
    maxOutputTokens: 300,
    fastChannelInFlight: 0,
    fastCircuitOpenUntilMs: 0,
    nowMs: 10_000,
    fastRouting,
  });
  assert.equal(d2.channel, 'cloud_primary');
  assert.equal(d2.reason, 'cloud_bypass_tokens');

  // 3. cloud_bypass_complexity (complex schema or heavy routingHint)
  const d3 = decideHybridRoute({
    modelTier: 'fast',
    routingHint: 'general',
    hasFastChannel: true,
    system: 'Return JSON',
    user: 'Short prompt',
    jsonSchema: complexSchema,
    maxOutputTokens: 300,
    fastChannelInFlight: 0,
    fastCircuitOpenUntilMs: 0,
    nowMs: 10_000,
    fastRouting,
  });
  assert.equal(d3.channel, 'cloud_primary');
  assert.equal(d3.reason, 'cloud_bypass_complexity');

  // 4. cloud_bypass_busy
  const d4 = decideHybridRoute({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    hasFastChannel: true,
    system: 'Short',
    user: 'Short',
    jsonSchema: simpleSchema,
    maxOutputTokens: 300,
    fastChannelInFlight: 1,
    fastCircuitOpenUntilMs: 0,
    nowMs: 10_000,
    fastRouting,
  });
  assert.equal(d4.channel, 'cloud_primary');
  assert.equal(d4.reason, 'cloud_bypass_busy');

  // 5. cloud_bypass_circuit
  const d5 = decideHybridRoute({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    hasFastChannel: true,
    system: 'Short',
    user: 'Short',
    jsonSchema: simpleSchema,
    maxOutputTokens: 300,
    fastChannelInFlight: 0,
    fastCircuitOpenUntilMs: 50_000,
    nowMs: 10_000,
    fastRouting,
  });
  assert.equal(d5.channel, 'cloud_primary');
  assert.equal(d5.reason, 'cloud_bypass_circuit');
});

test('AppConfig resolves fastRouting defaults and custom env overrides while preserving fastChannel', () => {
  const defaultResolved = appConfigToResolved(buildHybridConfig());
  assert.deepEqual(defaultResolved.fastRouting, {
    maxInputTokens: 900,
    maxOutputTokens: 450,
    circuitCooldownMs: 120_000,
  });
  assert.deepEqual(defaultResolved.fastChannel, {
    apiUrl: 'https://vps-local.example.com/v1/chat/completions',
    apiKey: 'vps-local-api-key-1234',
    model: 'qwen2.5-0.5b-instruct',
    timeoutMs: 15000,
    stream: true,
  });

  const customResolved = appConfigToResolved(
    buildHybridConfig({
      AI_FAST_MAX_INPUT_TOKENS: '1200',
      AI_FAST_MAX_OUTPUT_TOKENS: '600',
      AI_FAST_CIRCUIT_COOLDOWN_MS: '60000',
    }),
  );
  assert.deepEqual(customResolved.fastRouting, {
    maxInputTokens: 1200,
    maxOutputTokens: 600,
    circuitCooldownMs: 60_000,
  });
});

test('executeOpenAiTextStream handles split SSE chunks and separates delta.reasoning from delta.content', async () => {
  const splitChunks = [
    'data: {"choices":[{"delta":{"reasoning":"Internal step 1"}}]}\n\n',
    'data: {"choices":[{"delta":{"content":"Xin "',
    '}}]}\ndata: {"choices":[{"delta":{"reasoning_content":"step 2","content":"chào "}}]}\n',
    'data: {"choices":[{"delta":{"content":"bạn!"}}]}\n',
    'data: {"choices":[],"usage":{"prompt_tokens":31,"completion_tokens":9}}\n',
    'data: [DONE]\n',
  ];

  const mockFetch: FetchLike = async () =>
    new Response(streamFromChunks(splitChunks), {
      status: 200,
      headers: { 'content-type': 'text/event-stream; charset=utf-8' },
    });

  const events: TextStreamEvent[] = [];
  for await (const ev of executeOpenAiTextStream({
    apiUrl: 'https://cloud.example.com/v1/chat/completions',
    apiKey: 'test-key-1234',
    model: 'cloud/primary-120b',
    timeoutMs: 10_000,
    fetchFn: mockFetch,
    dnsLookup: PUBLIC_DNS,
    system: 'You are Alex.',
    user: 'Say hi.',
    routeDecision: {
      channel: 'cloud_primary',
      reason: 'cloud_deep_tier',
      estimatedInputTokens: 10,
      estimatedOutputTokens: 100,
      schemaComplexity: 0,
    },
  })) {
    events.push(ev);
  }

  const deltas = events
    .filter((e): e is Extract<TextStreamEvent, { type: 'delta' }> => e.type === 'delta')
    .map((e) => e.text);
  const reasonings = events
    .filter((e): e is Extract<TextStreamEvent, { type: 'reasoning' }> => e.type === 'reasoning')
    .map((e) => e.text);
  const done = events.find(
    (e): e is Extract<TextStreamEvent, { type: 'done' }> => e.type === 'done',
  );

  assert.deepEqual(deltas, ['Xin ', 'chào ', 'bạn!']);
  assert.deepEqual(reasonings, ['Internal step 1', 'step 2']);
  assert.ok(done);
  assert.equal(done.fullText, 'Xin chào bạn!');
  assert.equal(done.usage.input_tokens, 31);
  assert.equal(done.usage.output_tokens, 9);
});

test('executeGeminiTextStream parses incremental SSE chunks and usageMetadata', async () => {
  const geminiChunks = [
    'data: {"candidates":[{"content":{"parts":[{"text":"Hello "}]}}]}\n\n',
    'data: {"candidates":[{"content":{"parts":[{"text":"learner',
    '!"}]}}],"usageMetadata":{"promptTokenCount":18,"candidatesTokenCount":6}}\n\n',
  ];
  let capturedUrl = '';
  const mockFetch: FetchLike = async (input) => {
    capturedUrl = String(input);
    return new Response(streamFromChunks(geminiChunks), {
      status: 200,
      headers: { 'content-type': 'text/event-stream' },
    });
  };

  const events: TextStreamEvent[] = [];
  for await (const ev of executeGeminiTextStream({
    baseUrl: 'https://generativelanguage.googleapis.com',
    apiKey: 'gemini-key-1234',
    model: 'gemini-2.5-flash',
    timeoutMs: 10_000,
    fetchFn: mockFetch,
    dnsLookup: PUBLIC_DNS,
    system: 'Be concise.',
    user: 'Greet me.',
    routeDecision: {
      channel: 'cloud_primary',
      reason: 'cloud_deep_tier',
      estimatedInputTokens: 10,
      estimatedOutputTokens: 100,
      schemaComplexity: 0,
    },
  })) {
    events.push(ev);
  }

  assert.ok(capturedUrl.includes(':streamGenerateContent'));
  assert.ok(capturedUrl.includes('alt=sse'));
  const done = events.find(
    (e): e is Extract<TextStreamEvent, { type: 'done' }> => e.type === 'done',
  );
  assert.ok(done);
  assert.equal(done.fullText, 'Hello learner!');
  assert.equal(done.usage.input_tokens, 18);
  assert.equal(done.usage.output_tokens, 6);
});

test('AiProviderRegistry opens circuit after 2 consecutive VPS failures, bypasses on tokens, and releases fastChannelInFlight on abort', async () => {
  const cfg = buildHybridConfig({
    AI_FAST_MAX_INPUT_TOKENS: '200',
    AI_FAST_CIRCUIT_COOLDOWN_MS: '60000',
  });
  const calledUrls: string[] = [];
  let vpsBehavior: 'fail' | 'hang_until_abort' | 'ok' = 'ok';

  const mockFetch: FetchLike = async (input, init) => {
    const url = String(input);
    calledUrls.push(url);

    if (url.includes('vps-local.example.com')) {
      if (vpsBehavior === 'fail') {
        return new Response('VPS down', { status: 503 });
      }
      if (vpsBehavior === 'hang_until_abort') {
        return await new Promise<Response>((_resolve, reject) => {
          const onAbort = () => {
            const err = new Error('Aborted by client');
            err.name = 'AbortError';
            reject(err);
          };
          if (init?.signal?.aborted) {
            onAbort();
            return;
          }
          init?.signal?.addEventListener('abort', onAbort, { once: true });
        });
      }
      return new Response(
        streamFromChunks([
          'data: {"choices":[{"delta":{"content":"fast-ok"}}]}\n',
          'data: [DONE]\n',
        ]),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      );
    }

    const body = JSON.parse(String(init?.body ?? '{}')) as { stream?: boolean };
    if (body.stream) {
      return new Response(
        streamFromChunks([
          'data: {"choices":[{"delta":{"content":"cloud-stream-ok"}}]}\n',
          'data: [DONE]\n',
        ]),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      );
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ answer: 'cloud-json-ok' }) } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const registry = new AiProviderRegistry(cfg, mockFetch, undefined, PUBLIC_DNS);

  // 1. Token bypass goes straight to Primary Cloud without touching VPS
  const longUser = 'Ngữ cảnh tiếng Việt dài để vượt ngưỡng 200 token của kênh local VPS. '.repeat(
    12,
  );
  const tokenBypassRes = await registry.generateStructuredJson({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    system: 'Return JSON',
    user: longUser,
    schemaName: 'reply',
    jsonSchema: {
      type: 'object',
      properties: { answer: { type: 'string' } },
      required: ['answer'],
    },
    fixtureOutput: () => ({ answer: 'fixture' }),
    validate: (raw) => {
      const obj = raw as { answer?: unknown };
      return typeof obj?.answer === 'string'
        ? { ok: true, data: { answer: obj.answer } }
        : { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: 'missing' };
    },
  });
  assert.equal(tokenBypassRes.data.answer, 'cloud-json-ok');
  assert.equal(tokenBypassRes.routeDecision?.reason, 'cloud_bypass_tokens');
  assert.equal(calledUrls.length, 1);
  assert.ok(calledUrls[0]?.includes('cloud.example.com'));

  // 2. Abort during VPS stream releases fastChannelInFlight cleanly so next request still hits VPS
  vpsBehavior = 'hang_until_abort';
  const controller = new AbortController();
  const abortStream = registry.streamText({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    system: 'Hi',
    user: 'Short',
    signal: controller.signal,
    fixtureText: () => 'fixture',
  });
  const pendingNext = abortStream.next();
  await new Promise((r) => setTimeout(r, 10));
  controller.abort();
  await assert.rejects(pendingNext);

  vpsBehavior = 'ok';
  const recovered: TextStreamEvent[] = [];
  for await (const ev of registry.streamText({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    system: 'Hi',
    user: 'Short',
    fixtureText: () => 'fixture',
  })) {
    recovered.push(ev);
  }
  const recoveredDone = recovered.find(
    (e): e is Extract<TextStreamEvent, { type: 'done' }> => e.type === 'done',
  );
  assert.equal(recoveredDone?.fullText, 'fast-ok');
  assert.equal(recoveredDone?.routeDecision.reason, 'fast_local');

  // 3. Two consecutive VPS failures open circuit breaker; 3rd request skips VPS completely
  vpsBehavior = 'fail';
  calledUrls.length = 0;

  for (let i = 0; i < 2; i += 1) {
    const events: TextStreamEvent[] = [];
    for await (const ev of registry.streamText({
      modelTier: 'fast',
      routingHint: 'coach_chat',
      system: 'Hi',
      user: 'Short',
      fixtureText: () => 'fixture',
    })) {
      events.push(ev);
    }
    const done = events.find(
      (e): e is Extract<TextStreamEvent, { type: 'done' }> => e.type === 'done',
    );
    assert.equal(done?.fullText, 'cloud-stream-ok');
    assert.equal(done?.routeDecision.reason, 'cloud_fallback_after_fast_error');
  }
  assert.equal(
    calledUrls.filter((u) => u.includes('vps-local.example.com')).length,
    2,
    'First two requests should attempt VPS before opening circuit',
  );

  // 3rd request must bypass VPS due to open circuit
  calledUrls.length = 0;
  const circuitEvents: TextStreamEvent[] = [];
  for await (const ev of registry.streamText({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    system: 'Hi',
    user: 'Short',
    fixtureText: () => 'fixture',
  })) {
    circuitEvents.push(ev);
  }
  const circuitDone = circuitEvents.find(
    (e): e is Extract<TextStreamEvent, { type: 'done' }> => e.type === 'done',
  );
  assert.equal(circuitDone?.fullText, 'cloud-stream-ok');
  assert.equal(circuitDone?.routeDecision.reason, 'cloud_bypass_circuit');
  assert.equal(calledUrls.filter((u) => u.includes('vps-local.example.com')).length, 0);
});

test('AiProviderRegistry.streamText keeps small maxTokens for fast_local/decideHybridRoute but lifts primary_cloud (direct & fallback) to >= 4096 for reasoning models', async () => {
  assert.equal(resolvePrimaryCloudMaxTokens(undefined), undefined);
  assert.equal(resolvePrimaryCloudMaxTokens(Number.NaN), undefined);
  assert.equal(resolvePrimaryCloudMaxTokens(Number.POSITIVE_INFINITY), undefined);
  assert.equal(resolvePrimaryCloudMaxTokens(0), OPENROUTER_DEFAULT_MAX_TOKENS);
  assert.equal(resolvePrimaryCloudMaxTokens(-10), OPENROUTER_DEFAULT_MAX_TOKENS);
  assert.equal(resolvePrimaryCloudMaxTokens(420), OPENROUTER_DEFAULT_MAX_TOKENS);
  assert.equal(resolvePrimaryCloudMaxTokens(520), OPENROUTER_DEFAULT_MAX_TOKENS);
  assert.equal(resolvePrimaryCloudMaxTokens(4096), 4096);
  assert.equal(resolvePrimaryCloudMaxTokens(6144), 6144);

  const cfg = buildHybridConfig({
    AI_API_URL: 'https://integrate.api.nvidia.com/v1/chat/completions',
    AI_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    AI_FALLBACK_MODEL: 'nvidia/llama-3.3-nemotron-super-49b-v1',
    AI_FAST_MAX_OUTPUT_TOKENS: '450',
  });

  const captured: Array<{ url: string; model: unknown; maxTokens: unknown }> = [];
  let vpsShouldFail = false;
  let primaryCloudShouldFail = false;

  const mockFetch: FetchLike = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    captured.push({ url, model: body['model'], maxTokens: body['max_tokens'] });

    if (url.includes('vps-local.example.com')) {
      if (vpsShouldFail) {
        return new Response('VPS unavailable', { status: 503 });
      }
      return new Response(
        streamFromChunks([
          'data: {"choices":[{"delta":{"content":"fast-answer"}}]}\n',
          'data: [DONE]\n',
        ]),
        { status: 200, headers: { 'content-type': 'text/event-stream' } },
      );
    }

    if (primaryCloudShouldFail && body['model'] === 'nvidia/nemotron-3.5-super-vl-120b-a12b') {
      return new Response('Primary model overloaded', { status: 503 });
    }

    return new Response(
      streamFromChunks([
        'data: {"choices":[{"delta":{"reasoning_content":"Thinking carefully..."}}]}\n',
        'data: {"choices":[{"delta":{"content":"cloud-answer"}}]}\n',
        'data: [DONE]\n',
      ]),
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    );
  };

  const registry = new AiProviderRegistry(cfg, mockFetch, undefined, PUBLIC_DNS);

  // 1. Small maxTokens (420 <= 450) routes to fast_local and preserves max_tokens: 420 on VPS
  captured.length = 0;
  let doneEvent: Extract<TextStreamEvent, { type: 'done' }> | undefined;
  for await (const ev of registry.streamText({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    system: 'You are Alex.',
    user: 'Short question',
    maxTokens: 420,
    fixtureText: () => 'fixture',
  })) {
    if (ev.type === 'done') doneEvent = ev;
  }
  assert.equal(doneEvent?.routeDecision.channel, 'fast_local');
  assert.equal(captured.length, 1);
  assert.ok(captured[0]?.url.includes('vps-local.example.com'));
  assert.equal(captured[0]?.maxTokens, 420);

  // 2. Coach chat with tool/entity context (maxTokens: 520 > 450) bypasses VPS via decideHybridRoute,
  //    and primary_cloud receives max_tokens: 4096 (not 520) so reasoning tokens cannot starve content
  captured.length = 0;
  doneEvent = undefined;
  for await (const ev of registry.streamText({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    system: 'You are Alex.',
    user: 'Short question with entity context',
    maxTokens: 520,
    fixtureText: () => 'fixture',
  })) {
    if (ev.type === 'done') doneEvent = ev;
  }
  assert.equal(doneEvent?.routeDecision.channel, 'cloud_primary');
  assert.equal(doneEvent?.routeDecision.reason, 'cloud_bypass_tokens');
  assert.equal(doneEvent?.fullText, 'cloud-answer');
  assert.equal(captured.length, 1);
  assert.ok(captured[0]?.url.includes('integrate.api.nvidia.com'));
  assert.equal(captured[0]?.model, 'nvidia/nemotron-3.5-super-vl-120b-a12b');
  assert.equal(captured[0]?.maxTokens, 4096);

  // 3. Fallback from fast_local (420) to primary_cloud lifts cloud max_tokens to 4096
  captured.length = 0;
  vpsShouldFail = true;
  doneEvent = undefined;
  for await (const ev of registry.streamText({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    system: 'You are Alex.',
    user: 'Short question',
    maxTokens: 420,
    fixtureText: () => 'fixture',
  })) {
    if (ev.type === 'done') doneEvent = ev;
  }
  assert.equal(doneEvent?.routeDecision.reason, 'cloud_fallback_after_fast_error');
  assert.equal(captured.length, 2);
  assert.equal(captured[0]?.maxTokens, 420);
  assert.ok(captured[1]?.url.includes('integrate.api.nvidia.com'));
  assert.equal(captured[1]?.maxTokens, 4096);

  // 4. Primary cloud retryable error -> fallback cloud model also receives max_tokens: 4096
  captured.length = 0;
  primaryCloudShouldFail = true;
  doneEvent = undefined;
  for await (const ev of registry.streamText({
    modelTier: 'deep',
    routingHint: 'coach_chat',
    system: 'You are Alex.',
    user: 'Need deep advice',
    maxTokens: 520,
    fixtureText: () => 'fixture',
  })) {
    if (ev.type === 'done') doneEvent = ev;
  }
  assert.equal(doneEvent?.model, 'nvidia/llama-3.3-nemotron-super-49b-v1');
  assert.equal(captured.length, 2);
  assert.equal(captured[0]?.maxTokens, 4096);
  assert.equal(captured[1]?.maxTokens, 4096);

  // 5. Explicit maxTokens > 4096 is preserved, and undefined remains omitted on non-OpenRouter cloud
  captured.length = 0;
  primaryCloudShouldFail = false;
  let seenHighDone = false;
  for await (const ev of registry.streamText({
    modelTier: 'deep',
    system: 'You are Alex.',
    user: 'Long output',
    maxTokens: 6144,
    fixtureText: () => 'fixture',
  })) {
    if (ev.type === 'done') seenHighDone = true;
  }
  let seenDefaultDone = false;
  for await (const ev of registry.streamText({
    modelTier: 'deep',
    system: 'You are Alex.',
    user: 'Default output',
    fixtureText: () => 'fixture',
  })) {
    if (ev.type === 'done') seenDefaultDone = true;
  }
  assert.equal(seenHighDone, true);
  assert.equal(seenDefaultDone, true);
  assert.equal(captured[0]?.maxTokens, 6144);
  assert.equal(captured[1]?.maxTokens, undefined);

  // 6. generateStructuredJson also preserves fast_local maxTokens (420) and lifts primary_cloud
  //    (bypass, fallback, and audio) to >= 4096, and gemini_rest streamText lifts maxOutputTokens to 4096
  const jsonCaptured: Array<{ url: string; maxTokens: unknown; maxOutputTokens: unknown }> = [];
  let jsonVpsShouldFail = false;
  const jsonFetch: FetchLike = async (input, init) => {
    const url = String(input);
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    const genCfg = body['generationConfig'] as Record<string, unknown> | undefined;
    jsonCaptured.push({
      url,
      maxTokens: body['max_tokens'],
      maxOutputTokens: genCfg?.['maxOutputTokens'],
    });
    if (url.includes('vps-local.example.com') && jsonVpsShouldFail) {
      return new Response('VPS down', { status: 503 });
    }
    if (url.includes('generativelanguage.googleapis.com')) {
      if (url.includes(':streamGenerateContent')) {
        return new Response(
          streamFromChunks([
            'data: {"candidates":[{"content":{"parts":[{"text":"gemini-stream-ok"}]}}]}\n\n',
          ]),
          { status: 200, headers: { 'content-type': 'text/event-stream' } },
        );
      }
      return new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: JSON.stringify({ answer: 'gemini-audio-ok' }) }] } },
          ],
          usageMetadata: { promptTokenCount: 12, candidatesTokenCount: 8 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(
      JSON.stringify({
        choices: [{ message: { content: JSON.stringify({ answer: 'json-ok' }) } }],
        usage: { prompt_tokens: 10, completion_tokens: 5 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const jsonRegistry = new AiProviderRegistry(
    buildHybridConfig({
      AI_API_URL: 'https://integrate.api.nvidia.com/v1/chat/completions',
      AI_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      AI_FAST_MAX_OUTPUT_TOKENS: '450',
      AI_FAST_STREAM: 'false',
      AI_AUDIO_MODE: 'provider_audio',
      AI_AUDIO_PROVIDER: 'gemini_rest',
      AI_AUDIO_API_URL: 'https://generativelanguage.googleapis.com',
      AI_AUDIO_API_KEY: 'gemini-audio-key-1234',
      AI_AUDIO_MODEL: 'gemini-2.5-flash',
    }),
    jsonFetch,
    undefined,
    PUBLIC_DNS,
  );
  const simpleSchema = {
    type: 'object',
    properties: { answer: { type: 'string' } },
    required: ['answer'],
  };
  const validateSimple = (raw: unknown) => {
    const obj = raw as { answer?: unknown };
    return typeof obj?.answer === 'string'
      ? { ok: true as const, data: { answer: obj.answer } }
      : { ok: false as const, errorCode: 'AI_INVALID_OUTPUT' as const, reason: 'missing' };
  };

  // fast_local keeps 420
  await jsonRegistry.generateStructuredJson({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    system: 'Return JSON',
    user: 'Short',
    schemaName: 'reply',
    jsonSchema: simpleSchema,
    maxTokens: 420,
    fixtureOutput: () => ({ answer: 'fixture' }),
    validate: validateSimple,
  });
  assert.equal(jsonCaptured.length, 1);
  assert.ok(jsonCaptured[0]?.url.includes('vps-local.example.com'));
  assert.equal(jsonCaptured[0]?.maxTokens, 420);

  // fallback from fast_local to primary_cloud lifts 420 -> 4096
  jsonCaptured.length = 0;
  jsonVpsShouldFail = true;
  await jsonRegistry.generateStructuredJson({
    modelTier: 'fast',
    routingHint: 'coach_chat',
    system: 'Return JSON',
    user: 'Short',
    schemaName: 'reply',
    jsonSchema: simpleSchema,
    maxTokens: 420,
    fixtureOutput: () => ({ answer: 'fixture' }),
    validate: validateSimple,
  });
  assert.equal(jsonCaptured.length, 2);
  assert.equal(jsonCaptured[0]?.maxTokens, 420);
  assert.ok(jsonCaptured[1]?.url.includes('integrate.api.nvidia.com'));
  assert.equal(jsonCaptured[1]?.maxTokens, 4096);

  // audio primary_cloud path also lifts small maxTokens 420 -> 4096
  jsonCaptured.length = 0;
  await jsonRegistry.generateStructuredJson({
    modelTier: 'deep',
    system: 'Grade audio',
    user: 'Audio clip',
    schemaName: 'reply',
    jsonSchema: simpleSchema,
    maxTokens: 420,
    audioInput: {
      mimeType: 'audio/wav',
      dataBase64: Buffer.from('RIFFtest').toString('base64'),
      durationSeconds: 3,
    },
    fixtureOutput: () => ({ answer: 'fixture' }),
    validate: validateSimple,
  });
  assert.equal(jsonCaptured.length, 1);
  assert.ok(jsonCaptured[0]?.url.includes('generativelanguage.googleapis.com'));
  assert.equal(jsonCaptured[0]?.maxOutputTokens, 4096);

  // gemini_rest streamText lifts small maxTokens 520 -> 4096
  jsonCaptured.length = 0;
  const geminiRegistry = new AiProviderRegistry(
    buildHybridConfig({
      AI_PROVIDER: 'gemini_rest',
      AI_API_URL: 'https://generativelanguage.googleapis.com',
      AI_API_KEY: 'gemini-key-1234',
      AI_MODEL: 'gemini-2.5-flash',
      AI_FAST_API_URL: undefined,
      AI_FAST_API_KEY: undefined,
      AI_FAST_MODEL: undefined,
    }),
    jsonFetch,
    undefined,
    PUBLIC_DNS,
  );
  let geminiDone: Extract<TextStreamEvent, { type: 'done' }> | undefined;
  for await (const ev of geminiRegistry.streamText({
    modelTier: 'fast',
    system: 'You are Alex.',
    user: 'Short question',
    maxTokens: 520,
    fixtureText: () => 'fixture',
  })) {
    if (ev.type === 'done') geminiDone = ev;
  }
  assert.equal(geminiDone?.fullText, 'gemini-stream-ok');
  assert.equal(jsonCaptured.length, 1);
  assert.equal(jsonCaptured[0]?.maxOutputTokens, 4096);
});
