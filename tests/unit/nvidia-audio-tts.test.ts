import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import type https from 'node:https';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { safeOutboundFetch } from '../../apps/api/src/modules/ai/infrastructure/ai-fetch';
import { buildPracticeSpeakingGradingMessages } from '../../apps/api/src/modules/ai/domain/practice-policy';
import { buildSpeakingFeedbackJsonSchema } from '../../apps/api/src/modules/ai/domain/practice-schemas';
import {
  AiProviderException,
  AiProviderRegistry,
  encodeMultipartFormFields,
  executeOpenAiTtsAudio,
  isNvidiaNvcfTtsUrl,
  NVIDIA_MAGPIE_EN_VOICES,
  resolveNvcfTtsLanguage,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';

const NVCF_MAGPIE_URL =
  'https://877104f7-e885-42b9-8de8-f6e4c6303969.invocation.api.nvcf.nvidia.com/v1/audio/synthesize';
const NVIDIA_NIM_URL = 'https://integrate.api.nvidia.com/v1/chat/completions';

function makeTestToneWav(durationSeconds = 0.8, sampleRate = 22050): Buffer {
  const sampleCount = Math.floor(sampleRate * durationSeconds);
  const dataBytes = sampleCount * 2;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);
  for (let i = 0; i < sampleCount; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * 14000);
    buf.writeInt16LE(sample, 44 + i * 2);
  }
  return buf;
}

function parseMultipartStringFields(body: string, contentType: string): Record<string, string> {
  const match = /boundary=([^\s;]+)/i.exec(contentType);
  assert.ok(match && match[1], `Missing multipart boundary in ${contentType}`);
  const boundary = match[1];
  const parts = body.split(`--${boundary}`);
  const fields: Record<string, string> = {};
  for (const part of parts) {
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd < 0) continue;
    const headerBlock = part.slice(0, headerEnd);
    const nameMatch = /name="([^"]+)"/.exec(headerBlock);
    if (!nameMatch || !nameMatch[1]) continue;
    const rawValue = part.slice(headerEnd + 4);
    fields[nameMatch[1]] = rawValue.replace(/\r\n$/, '');
  }
  return fields;
}

const publicDnsLookup = async () => [{ address: '203.0.113.10', family: 4 }];

test('NVIDIA NVCF TTS URL detector, language parser, and multipart serializer handle inputs safely', () => {
  assert.equal(isNvidiaNvcfTtsUrl(NVCF_MAGPIE_URL), true);
  assert.equal(
    isNvidiaNvcfTtsUrl('https://sub.invocation.api.nvcf.nvidia.com/v1/audio/synthesize'),
    true,
  );
  assert.equal(
    isNvidiaNvcfTtsUrl('http://877104f7.invocation.api.nvcf.nvidia.com/v1/audio/synthesize'),
    false,
  );
  assert.equal(
    isNvidiaNvcfTtsUrl(
      'https://evil.example.com/invocation.api.nvcf.nvidia.com/v1/audio/synthesize',
    ),
    false,
  );
  assert.equal(isNvidiaNvcfTtsUrl('https://api.openai.com/v1/audio/speech'), false);
  assert.equal(isNvidiaNvcfTtsUrl(''), false);

  assert.equal(resolveNvcfTtsLanguage('Magpie-Multilingual.EN-US.Mia'), 'en-US');
  assert.equal(resolveNvcfTtsLanguage('Magpie-Multilingual.VI-VN.Mia'), 'vi-VN');
  assert.equal(resolveNvcfTtsLanguage('Magpie-Multilingual.FR-FR.Jason'), 'fr-FR');
  assert.equal(resolveNvcfTtsLanguage('alloy'), 'en-US');

  const encoded = encodeMultipartFormFields(
    [
      ['text', 'Xin chào FluentDuo!'],
      ['language', 'en-US'],
    ],
    'TestBoundary123',
  );
  assert.equal(encoded.contentType, 'multipart/form-data; boundary=TestBoundary123');
  assert.equal(encoded.contentLength, Buffer.byteLength(encoded.body, 'utf8'));
  assert.ok(
    encoded.contentLength > encoded.body.length,
    'UTF-8 byte length must account for accents',
  );
  const parsed = parseMultipartStringFields(encoded.body, encoded.contentType);
  assert.deepEqual(parsed, { text: 'Xin chào FluentDuo!', language: 'en-US' });
});

test('safeOutboundFetch transmits serialized multipart/form-data body over DNS-pinned node:https', async () => {
  const encoded = encodeMultipartFormFields([
    ['text', 'Hello from DNS-pinned HTTPS'],
    ['voice', NVIDIA_MAGPIE_EN_VOICES[0]],
  ]);
  let capturedBody = '';
  let capturedHeaders: Record<string, string> = {};

  const mockHttpsRequest = ((
    options: https.RequestOptions,
    callback?: (res: IncomingMessage) => void,
  ) => {
    capturedHeaders = (options.headers as Record<string, string>) ?? {};
    const req = new EventEmitter() as ClientRequest;
    req.end = ((chunk?: unknown) => {
      if (typeof chunk === 'string') capturedBody += chunk;
      else if (Buffer.isBuffer(chunk)) capturedBody += chunk.toString('utf8');
      const passThrough = new PassThrough();
      const resStream = passThrough as unknown as IncomingMessage;
      resStream.statusCode = 200;
      resStream.headers = { 'content-type': 'audio/wav' };
      callback?.(resStream);
      passThrough.end(makeTestToneWav(0.6, 22050));
      return req;
    }) as ClientRequest['end'];
    req.destroy = (() => req) as ClientRequest['destroy'];
    return req;
  }) as unknown as typeof https.request;

  const response = await safeOutboundFetch(
    NVCF_MAGPIE_URL,
    {
      method: 'POST',
      headers: {
        'Content-Type': encoded.contentType,
        'Content-Length': String(encoded.contentLength),
        Authorization: 'Bearer test-key',
      },
      body: encoded.body,
    },
    {
      dnsLookup: publicDnsLookup,
      httpsRequest: mockHttpsRequest,
      timeoutMs: 5000,
    },
  );

  assert.equal(response.status, 200);
  assert.equal(capturedHeaders['Content-Type'], encoded.contentType);
  assert.equal(capturedHeaders['Content-Length'], String(encoded.contentLength));
  const fields = parseMultipartStringFields(capturedBody, encoded.contentType);
  assert.equal(fields['text'], 'Hello from DNS-pinned HTTPS');
  assert.equal(fields['voice'], NVIDIA_MAGPIE_EN_VOICES[0]);
});

test('executeOpenAiTtsAudio sends string multipart/form-data and assigns distinct Magpie voices on NVIDIA NVCF TTS', async () => {
  const captured: Array<{
    url: string;
    contentTypeHeader: string | null;
    contentLengthHeader: string | null;
    auth: string | null;
    fields: Record<string, string>;
  }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);
    const contentType = headers.get('content-type') ?? '';
    const rawBody = init?.body;
    assert.equal(
      typeof rawBody,
      'string',
      'Body must be a serialized string so DNS-pinned https.request forwards it',
    );
    assert.match(contentType, /^multipart\/form-data; boundary=/i);
    const fields = parseMultipartStringFields(String(rawBody), contentType);
    captured.push({
      url,
      contentTypeHeader: contentType,
      contentLengthHeader: headers.get('content-length'),
      auth: headers.get('authorization'),
      fields,
    });
    const wav = makeTestToneWav(0.7, 22050);
    return new Response(new Uint8Array(wav), {
      status: 200,
      headers: { 'content-type': 'audio/wav' },
    });
  };

  const out = await executeOpenAiTtsAudio({
    ttsApiUrl: NVCF_MAGPIE_URL,
    apiKey: 'test-key',
    model: 'nvidia/magpie-tts-multilingual',
    voice: NVIDIA_MAGPIE_EN_VOICES[0],
    scriptText: 'Host: Welcome! Guest: Thanks for having me.',
    segments: [
      { speaker_label: 'Host', text: 'Welcome to the podcast!' },
      { speaker_label: 'Guest', text: 'Thanks for having me today.' },
    ],
    timeoutMs: 15000,
    fetchFn: mockFetch,
    dnsLookup: publicDnsLookup,
  });

  assert.equal(captured.length, 2);
  for (const call of captured) {
    assert.equal(call.url, NVCF_MAGPIE_URL);
    assert.ok(Number(call.contentLengthHeader) > 0);
    assert.equal(call.auth, 'Bearer test-key');
    assert.equal(call.fields['language'], 'en-US');
    assert.equal(call.fields['encoding'], 'LINEAR_PCM');
    assert.equal(call.fields['sample_rate_hz'], '22050');
  }
  const voicesUsed = captured.map((c) => c.fields['voice']).sort();
  assert.deepEqual(
    voicesUsed,
    [NVIDIA_MAGPIE_EN_VOICES[0], NVIDIA_MAGPIE_EN_VOICES[1]].sort(),
    'Multi-speaker dialogue must use distinct Magpie voices instead of OpenAI alloy/nova',
  );
  assert.equal(out.buffer.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.ok(out.durationSeconds >= 1);
});

test('AiProviderRegistry honors explicit AI_TTS_API_URL over AI_AUDIO_API_URL and uses fast json_object + enable_thinking:false for NVIDIA NIM audioInput', async () => {
  const config = new AppConfig({
    NODE_ENV: 'test',
    APP_ORIGIN: 'https://www.fluentduo.tech',
    DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/fluentduo_test',
    CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: NVIDIA_NIM_URL,
    AI_API_KEY: 'test-key',
    AI_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    AI_REASONING_EFFORT: 'low',
    AI_AUDIO_MODE: 'provider_audio',
    AI_AUDIO_PROVIDER: 'openai_compatible',
    AI_AUDIO_API_URL: NVIDIA_NIM_URL,
    AI_AUDIO_MODEL: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
    AI_AUDIO_TTS_MODEL: 'nvidia/magpie-tts-multilingual',
    AI_TTS_API_URL: NVCF_MAGPIE_URL,
    AI_TIMEOUT_MS: '30000',
  });

  let capturedTtsUrl = '';
  let capturedTtsVoice = '';
  let capturedAudioBody: Record<string, unknown> | null = null;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (url === NVCF_MAGPIE_URL) {
      capturedTtsUrl = url;
      const contentType = new Headers(init?.headers).get('content-type') ?? '';
      const rawBody = init?.body;
      assert.equal(typeof rawBody, 'string');
      const fields = parseMultipartStringFields(String(rawBody), contentType);
      capturedTtsVoice = fields['voice'] ?? '';
      return new Response(new Uint8Array(makeTestToneWav(0.8, 22050)), {
        status: 200,
        headers: { 'content-type': 'audio/wav' },
      });
    }
    if (url === NVIDIA_NIM_URL) {
      capturedAudioBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({ transcript: 'Hello world', ok: true }),
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 20 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const service = new AiProviderRegistry(config, mockFetch, undefined, publicDnsLookup);

  const synth = await service.synthesizeListeningAudio({
    sessionId: '00000000-0000-4000-8000-000000000099',
    audioScript: 'Hello and welcome to FluentDuo.',
    segments: [{ speaker_label: 'Mia', text: 'Hello and welcome to FluentDuo.' }],
  });
  assert.equal(capturedTtsUrl, NVCF_MAGPIE_URL);
  assert.equal(capturedTtsVoice, NVIDIA_MAGPIE_EN_VOICES[0]);
  assert.equal(synth.mimeType, 'audio/wav');

  const wav = makeTestToneWav(0.6, 16000);
  const graded = await service.generateStructuredJson({
    schemaName: 'audio_probe',
    jsonSchema: {
      type: 'object',
      properties: { transcript: { type: 'string' }, ok: { type: 'boolean' } },
      required: ['transcript', 'ok'],
      additionalProperties: false,
    },
    system: 'Transcribe audio and return JSON.',
    user: 'Listen to the attached audio.',
    audioInput: {
      mimeType: 'audio/wav',
      dataBase64: wav.toString('base64'),
      durationSeconds: 0.6,
    },
    fixtureOutput: () => ({ transcript: 'fixture', ok: true }),
    validate: (raw) => {
      const rec = raw as { transcript?: string; ok?: boolean };
      if (rec?.ok && typeof rec.transcript === 'string') {
        return { ok: true, data: { transcript: rec.transcript, ok: true } };
      }
      return { ok: false, errorCode: 'AI_INVALID_OUTPUT', reason: 'invalid' };
    },
  });

  assert.equal(graded.model, 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning');
  assert.equal(graded.data.transcript, 'Hello world');
  assert.ok(capturedAudioBody);
  assert.equal(capturedAudioBody['model'], 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning');
  assert.deepEqual(capturedAudioBody['chat_template_kwargs'], { enable_thinking: false });
  assert.deepEqual(capturedAudioBody['response_format'], { type: 'json_object' });
});

test('executeOpenAiTtsAudio retries transient NVCF HTTP/network failures, caps NVCF concurrency at 2, and logs upstream HTTP status', async () => {
  const warnLogs: string[] = [];
  const origStdoutWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => {
    warnLogs.push(
      typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8'),
    );
    return (origStdoutWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof process.stdout.write;

  try {
    let inFlight = 0;
    let peakInFlight = 0;
    const attemptsByText = new Map<string, number>();

    const flakyNvcfFetch: typeof fetch = async (_input, init) => {
      inFlight += 1;
      peakInFlight = Math.max(peakInFlight, inFlight);
      try {
        const contentType = new Headers(init?.headers).get('content-type') ?? '';
        const fields = parseMultipartStringFields(String(init?.body ?? ''), contentType);
        const text = fields['text'] ?? '';
        const count = (attemptsByText.get(text) ?? 0) + 1;
        attemptsByText.set(text, count);

        await new Promise((r) => setTimeout(r, 15));

        if (text === 'Seg 1' && count === 1) {
          return new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } });
        }
        if (text === 'Seg 2' && count <= 2) {
          return new Response('upstream bad gateway', { status: count === 1 ? 502 : 503 });
        }
        if (text === 'Seg 3' && count === 1) {
          throw new TypeError('socket hang up');
        }
        if (text === 'Seg 4' && count === 1) {
          return new Response('internal error', { status: 500 });
        }

        return new Response(new Uint8Array(makeTestToneWav(0.5, 22050)), {
          status: 200,
          headers: { 'content-type': 'audio/wav' },
        });
      } finally {
        inFlight -= 1;
      }
    };

    const res = await executeOpenAiTtsAudio({
      ttsApiUrl: NVCF_MAGPIE_URL,
      apiKey: 'test-key',
      model: 'nvidia/magpie-tts-multilingual',
      voice: NVIDIA_MAGPIE_EN_VOICES[0],
      scriptText: '',
      segments: [
        { speaker_label: 'Host', text: 'Seg 1' },
        { speaker_label: 'Guest', text: 'Seg 2' },
        { speaker_label: 'Host', text: 'Seg 3' },
        { speaker_label: 'Guest', text: 'Seg 4' },
        { speaker_label: 'Host', text: 'Seg 5' },
        { speaker_label: 'Guest', text: 'Seg 6' },
      ],
      timeoutMs: 10000,
      maxRetries: 2,
      retryDelayMs: 5,
      fetchFn: flakyNvcfFetch,
      dnsLookup: publicDnsLookup,
    });

    assert.equal(res.buffer.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.ok(res.durationSeconds >= 3);
    assert.ok(
      peakInFlight <= 2,
      `NVIDIA NVCF TTS concurrency must be capped at 2, observed ${peakInFlight}`,
    );
    assert.equal(attemptsByText.get('Seg 1'), 2);
    assert.equal(attemptsByText.get('Seg 2'), 3);
    assert.equal(attemptsByText.get('Seg 3'), 2);
    assert.equal(attemptsByText.get('Seg 4'), 2);
    assert.ok(
      warnLogs.some((line) => line.includes('status=429') && line.includes('willRetry=true')),
    );
    assert.ok(
      warnLogs.some((line) => line.includes('status=502') && line.includes('willRetry=true')),
    );
    assert.ok(
      warnLogs.some((line) => line.includes('status=503') && line.includes('willRetry=true')),
    );
    assert.ok(
      warnLogs.some((line) => line.includes('status=500') && line.includes('willRetry=true')),
    );

    // Non-retryable HTTP 400 fails immediately without retrying
    let badReqCalls = 0;
    await assert.rejects(
      executeOpenAiTtsAudio({
        ttsApiUrl: NVCF_MAGPIE_URL,
        apiKey: 'test-key',
        model: 'nvidia/magpie-tts-multilingual',
        voice: NVIDIA_MAGPIE_EN_VOICES[0],
        scriptText: 'Bad input',
        timeoutMs: 5000,
        maxRetries: 2,
        retryDelayMs: 5,
        fetchFn: async () => {
          badReqCalls += 1;
          return new Response('invalid voice', { status: 400 });
        },
        dnsLookup: publicDnsLookup,
      }),
      (err: unknown) =>
        err instanceof AiProviderException &&
        err.code === 'AI_PROVIDER_ERROR' &&
        err.message.includes('HTTP 400'),
    );
    assert.equal(badReqCalls, 1, 'HTTP 400 must not be retried');
    assert.ok(
      warnLogs.some((line) => line.includes('status=400') && line.includes('willRetry=false')),
    );

    // Persistent 502 exhausts bounded retries (1 initial + 2 retries = 3 total attempts)
    let persistent502Calls = 0;
    await assert.rejects(
      executeOpenAiTtsAudio({
        ttsApiUrl: NVCF_MAGPIE_URL,
        apiKey: 'test-key',
        model: 'nvidia/magpie-tts-multilingual',
        voice: NVIDIA_MAGPIE_EN_VOICES[0],
        scriptText: 'Always failing',
        timeoutMs: 5000,
        maxRetries: 2,
        retryDelayMs: 5,
        fetchFn: async () => {
          persistent502Calls += 1;
          return new Response('bad gateway', { status: 502 });
        },
        dnsLookup: publicDnsLookup,
      }),
      (err: unknown) =>
        err instanceof AiProviderException &&
        err.code === 'AI_PROVIDER_ERROR' &&
        err.message.includes('HTTP 502'),
    );
    assert.equal(persistent502Calls, 3);
  } finally {
    process.stdout.write = origStdoutWrite;
  }
});

test('AiProviderRegistry.generateStructuredJson retries once on audioInput schema validation or transient HTTP error and respects non-retryable bounds', async () => {
  const makeAudioConfig = () =>
    new AppConfig({
      NODE_ENV: 'test',
      APP_ORIGIN: 'https://www.fluentduo.tech',
      DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/fluentduo_test',
      CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: NVIDIA_NIM_URL,
      AI_API_KEY: 'test-key',
      AI_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      AI_AUDIO_MODE: 'provider_audio',
      AI_AUDIO_PROVIDER: 'openai_compatible',
      AI_AUDIO_API_URL: NVIDIA_NIM_URL,
      AI_AUDIO_MODEL: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
      AI_TIMEOUT_MS: '15000',
    });

  const wavBase64 = makeTestToneWav(0.6, 16000).toString('base64');
  const schema = {
    type: 'object',
    properties: { transcript: { type: 'string' }, ok: { type: 'boolean' } },
    required: ['transcript', 'ok'],
    additionalProperties: false,
  };
  const validateOk = (raw: unknown) => {
    const rec = raw as { transcript?: unknown; ok?: unknown };
    if (rec?.ok === true && typeof rec.transcript === 'string' && rec.transcript.length > 0) {
      return { ok: true as const, data: { transcript: rec.transcript, ok: true } };
    }
    return {
      ok: false as const,
      errorCode: 'AI_INVALID_OUTPUT' as const,
      reason: 'schema mismatch',
    };
  };

  // 1. Validation failure on attempt 1 recovers cleanly on single retry
  const validationBodies: Array<Record<string, unknown>> = [];
  const validationRegistry = new AiProviderRegistry(
    makeAudioConfig(),
    async (_input, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
      validationBodies.push(body);
      const payload =
        validationBodies.length === 1
          ? { wrong_key: true }
          : { transcript: 'Recovered on retry', ok: true };
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify(payload) } }],
          usage: { prompt_tokens: 80, completion_tokens: 15 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
    undefined,
    publicDnsLookup,
  );
  const recovered = await validationRegistry.generateStructuredJson({
    schemaName: 'audio_retry_probe',
    jsonSchema: schema,
    system: 'Transcribe audio and return JSON.',
    user: 'Listen to the attached audio.',
    audioInput: { mimeType: 'audio/wav', dataBase64: wavBase64, durationSeconds: 0.6 },
    fixtureOutput: () => ({ transcript: 'fixture', ok: true }),
    validate: validateOk,
  });
  assert.equal(validationBodies.length, 2);
  assert.equal(recovered.data.transcript, 'Recovered on retry');
  const secondSystem = String(
    ((validationBodies[1]?.['messages'] as Array<{ content?: string }>) ?? [])[0]?.content ?? '',
  );
  assert.match(secondSystem, /STRICT SCHEMA RETRY/);

  // 2. Transient HTTP 502 on attempt 1 recovers on single retry
  let transientCalls = 0;
  const transientRegistry = new AiProviderRegistry(
    makeAudioConfig(),
    async () => {
      transientCalls += 1;
      if (transientCalls === 1) {
        return new Response('bad gateway', { status: 502 });
      }
      return new Response(
        JSON.stringify({
          choices: [
            { message: { content: JSON.stringify({ transcript: 'After 502', ok: true }) } },
          ],
          usage: { prompt_tokens: 70, completion_tokens: 10 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
    undefined,
    publicDnsLookup,
  );
  const after502 = await transientRegistry.generateStructuredJson({
    schemaName: 'audio_retry_502',
    jsonSchema: schema,
    system: 'Transcribe audio.',
    user: 'Listen.',
    audioInput: { mimeType: 'audio/wav', dataBase64: wavBase64, durationSeconds: 0.6 },
    fixtureOutput: () => ({ transcript: 'fixture', ok: true }),
    validate: validateOk,
  });
  assert.equal(transientCalls, 2);
  assert.equal(after502.data.transcript, 'After 502');

  // 3. Repeated validate() failures stop at max 2 attempts total
  let alwaysInvalidCalls = 0;
  const alwaysInvalidRegistry = new AiProviderRegistry(
    makeAudioConfig(),
    async () => {
      alwaysInvalidCalls += 1;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ wrong: alwaysInvalidCalls }) } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
    undefined,
    publicDnsLookup,
  );
  await assert.rejects(
    alwaysInvalidRegistry.generateStructuredJson({
      schemaName: 'audio_fail_twice',
      jsonSchema: schema,
      system: 'Transcribe audio.',
      user: 'Listen.',
      audioInput: { mimeType: 'audio/wav', dataBase64: wavBase64, durationSeconds: 0.6 },
      fixtureOutput: () => ({ transcript: 'fixture', ok: true }),
      validate: validateOk,
    }),
    (err: unknown) => err instanceof AiProviderException && err.code === 'AI_INVALID_OUTPUT',
  );
  assert.equal(alwaysInvalidCalls, 2);

  // 4. Non-retryable HTTP 400 and explicit maxRetries: 0 do not retry
  let http400Calls = 0;
  const http400Registry = new AiProviderRegistry(
    makeAudioConfig(),
    async () => {
      http400Calls += 1;
      return new Response('bad request', { status: 400 });
    },
    undefined,
    publicDnsLookup,
  );
  await assert.rejects(
    http400Registry.generateStructuredJson({
      schemaName: 'audio_400',
      jsonSchema: schema,
      system: 'Transcribe audio.',
      user: 'Listen.',
      audioInput: { mimeType: 'audio/wav', dataBase64: wavBase64, durationSeconds: 0.6 },
      fixtureOutput: () => ({ transcript: 'fixture', ok: true }),
      validate: validateOk,
    }),
    (err: unknown) => err instanceof AiProviderException && err.code === 'AI_PROVIDER_ERROR',
  );
  assert.equal(http400Calls, 1);

  let noRetryCalls = 0;
  const noRetryRegistry = new AiProviderRegistry(
    makeAudioConfig(),
    async () => {
      noRetryCalls += 1;
      return new Response(
        JSON.stringify({ choices: [{ message: { content: JSON.stringify({ bad: true }) } }] }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
    undefined,
    publicDnsLookup,
  );
  await assert.rejects(
    noRetryRegistry.generateStructuredJson({
      schemaName: 'audio_no_retry',
      jsonSchema: schema,
      system: 'Transcribe audio.',
      user: 'Listen.',
      maxRetries: 0,
      audioInput: { mimeType: 'audio/wav', dataBase64: wavBase64, durationSeconds: 0.6 },
      fixtureOutput: () => ({ transcript: 'fixture', ok: true }),
      validate: validateOk,
    }),
    (err: unknown) => err instanceof AiProviderException && err.code === 'AI_INVALID_OUTPUT',
  );
  assert.equal(noRetryCalls, 1);

  // 5. Authorization failure (non-AiProviderException) aborts immediately without retry
  let authErrorCalls = 0;
  const fakeSettings = {
    getEffective: async () => ({
      ai_enabled: true,
      execution_mode: 'live' as const,
      provider: 'openai_compatible' as const,
      api_url: NVIDIA_NIM_URL,
      api_key: 'test-key',
      model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      fast_model: null,
      fallback_model: null,
      reasoning_effort: 'low' as const,
      reasoning_effort_configured: false,
      audio_mode: 'provider_audio' as const,
      audio_provider: 'openai_compatible' as const,
      audio_provider_explicit: true,
      audio_api_url: NVIDIA_NIM_URL,
      audio_api_key: 'test-key',
      audio_model: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
      audio_tts_model: null,
      tts_api_url: null,
      tts_model: null,
      tts_voice: null,
      timeout_ms: 15000,
      daily_user_limit: 50,
      consent_default: 'allowed' as const,
      version: 1,
      fastChannel: null,
      fastRouting: null,
    }),
    getEffectiveSync() {
      throw new Error('not needed');
    },
    withLockedSettings: async <T>(fn: (tx: never, current: unknown) => Promise<T>): Promise<T> => {
      authErrorCalls += 1;
      const cfg = await fakeSettings.getEffective();
      return fn(undefined as never, cfg);
    },
  };
  const authFailRegistry = new AiProviderRegistry(
    makeAudioConfig(),
    async () => {
      throw new Error('fetch must not be called when authorizeAudioDispatch rejects');
    },
    fakeSettings as never,
    publicDnsLookup,
  );
  await assert.rejects(
    authFailRegistry.generateStructuredJson({
      schemaName: 'audio_auth_fail',
      jsonSchema: schema,
      system: 'Transcribe audio.',
      user: 'Listen.',
      audioInput: { mimeType: 'audio/wav', dataBase64: wavBase64, durationSeconds: 0.6 },
      authorizeAudioDispatch: async () => {
        throw new AppError(403, 'AI_CONSENT_REQUIRED');
      },
      fixtureOutput: () => ({ transcript: 'fixture', ok: true }),
      validate: validateOk,
    }),
    (err: unknown) =>
      err instanceof AppError && err.status === 403 && err.code === 'AI_CONSENT_REQUIRED',
  );
  assert.equal(authErrorCalls, 1);
});

test('buildPracticeSpeakingGradingMessages enforces natural Vietnamese feedback fields while preserving English transcripts and quotes', () => {
  const promptPayload = {
    skill: 'speaking' as const,
    topic_title: 'Teamwork Project',
    difficulty_band: 'core' as const,
    part_kind: 'part2_cue_card' as const,
    prompt_title: 'IELTS Speaking Part 2 - Cue Card',
    prompt_text: 'Describe a time when you worked in a team.',
    cue_points: ['What the project was', 'Who was on the team'],
    follow_up_questions: ['Do you prefer working alone or in a team?'],
    prep_seconds: 60,
    speaking_seconds: 120,
    model_outline: ['Introduction', 'Main points'],
  };
  const rubric = {
    version: 'ielts_speaking_v1',
    title: 'IELTS Speaking',
    scale_min: 0,
    scale_max: 9,
    step: 0.5,
    unit_label: 'band',
    aggregation_rule: 'mean_half_band' as const,
  };
  const criteria = [
    { criterion_code: 'fluency_coherence', title: 'Fluency & Coherence', description: 'Flow' },
    { criterion_code: 'pronunciation', title: 'Pronunciation', description: 'Clarity' },
  ];

  const audioNoHint = buildPracticeSpeakingGradingMessages({
    promptPayload,
    transcriptText: null,
    evaluatePronunciation: true,
    rubric,
    evaluatedCriteria: criteria,
  });
  assert.match(audioNoHint.system, /LANGUAGE REQUIREMENT \(MANDATORY\)/);
  assert.match(audioNoHint.system, /overall_comment/);
  assert.match(audioNoHint.system, /criterion_scores\[\]\.rationale/);
  assert.match(audioNoHint.system, /tiếng Việt tự nhiên/i);
  assert.match(audioNoHint.system, /transcribed_text/);
  assert.match(audioNoHint.user, /BẮT BUỘC.*tiếng Việt tự nhiên/i);
  assert.match(audioNoHint.user, /transcribed_text verbatim in English/i);

  const audioWithHint = buildPracticeSpeakingGradingMessages({
    promptPayload,
    transcriptText: 'I worked with three engineers on a web app.',
    evaluatePronunciation: true,
    rubric,
    evaluatedCriteria: criteria,
  });
  assert.match(audioWithHint.user, /BẮT BUỘC.*tiếng Việt tự nhiên/i);
  assert.match(audioWithHint.user, /IPA/i);

  const textOnly = buildPracticeSpeakingGradingMessages({
    promptPayload,
    transcriptText: 'I worked with three engineers on a web app.',
    evaluatePronunciation: false,
    rubric,
    evaluatedCriteria: criteria.slice(0, 1),
  });
  assert.match(textOnly.user, /BẮT BUỘC.*tiếng Việt tự nhiên/i);

  const schema = buildSpeakingFeedbackJsonSchema(true);
  const props = schema['properties'] as Record<string, Record<string, unknown>>;
  assert.match(String(props['overall_comment']?.['description'] ?? ''), /tiếng Việt/i);
  assert.match(String(props['strengths']?.['description'] ?? ''), /tiếng Việt/i);
  assert.match(String(props['next_steps']?.['description'] ?? ''), /tiếng Việt/i);
  assert.match(String(props['transcribed_text']?.['description'] ?? ''), /English/i);
  const critProps = (props['criterion_scores']?.['items'] as Record<string, unknown>)[
    'properties'
  ] as Record<string, Record<string, unknown>>;
  assert.match(String(critProps['rationale']?.['description'] ?? ''), /tiếng Việt/i);
  assert.match(String(critProps['evidence_quote']?.['description'] ?? ''), /English/i);
  const errProps = (props['errors']?.['items'] as Record<string, unknown>)['properties'] as Record<
    string,
    Record<string, unknown>
  >;
  assert.match(String(errProps['correction']?.['description'] ?? ''), /IPA/i);
});

test('executeOpenAiTtsAudio bounds per-attempt timeout so hung NVCF attempts retry cleanly and logs status=200 on mid-stream body failure', async () => {
  const warnLogs: string[] = [];
  const origStdoutWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: unknown, ...rest: unknown[]) => {
    warnLogs.push(
      typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString('utf8'),
    );
    return (origStdoutWrite as (...args: unknown[]) => boolean)(chunk, ...rest);
  }) as typeof process.stdout.write;

  const hangUntilAbort = (signal: AbortSignal | null | undefined) =>
    new Promise<Response>((_resolve, reject) => {
      const keepalive = setTimeout(() => reject(new Error('never-aborted')), 5000);
      signal?.addEventListener(
        'abort',
        () => {
          clearTimeout(keepalive);
          reject(
            signal.reason instanceof Error
              ? signal.reason
              : Object.assign(new Error('Aborted'), { name: 'TimeoutError' }),
          );
        },
        { once: true },
      );
    });

  try {
    // 1. Multi-speaker NVCF segment 0 hangs on attempt 1, times out within per-attempt cap, and recovers on attempt 2
    const attemptsByText = new Map<string, number>();
    const res = await executeOpenAiTtsAudio({
      ttsApiUrl: NVCF_MAGPIE_URL,
      apiKey: 'test-key',
      model: 'nvidia/magpie-tts-multilingual',
      voice: NVIDIA_MAGPIE_EN_VOICES[0],
      scriptText: '',
      segments: [
        { speaker_label: 'Host', text: 'Hung segment' },
        { speaker_label: 'Guest', text: 'Healthy segment' },
      ],
      timeoutMs: 500,
      maxRetries: 2,
      retryDelayMs: 5,
      dnsLookup: publicDnsLookup,
      fetchFn: async (_input, init) => {
        const ct = new Headers(init?.headers).get('content-type') ?? '';
        const text = parseMultipartStringFields(String(init?.body ?? ''), ct)['text'] ?? '';
        const count = (attemptsByText.get(text) ?? 0) + 1;
        attemptsByText.set(text, count);
        if (text === 'Hung segment' && count === 1) {
          return hangUntilAbort(init?.signal);
        }
        return new Response(new Uint8Array(makeTestToneWav(0.5, 22050)), {
          status: 200,
          headers: { 'content-type': 'audio/wav' },
        });
      },
    });
    assert.equal(attemptsByText.get('Hung segment'), 2);
    assert.equal(attemptsByText.get('Healthy segment'), 1);
    assert.equal(res.buffer.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.ok(
      warnLogs.some(
        (line) =>
          line.includes('code=AI_PROVIDER_TIMEOUT') &&
          line.includes('attempt=1/3') &&
          line.includes('willRetry=true'),
      ),
    );

    // 2. HTTP 200 mid-stream body error logs status=200 and retries cleanly
    let streamCalls = 0;
    const streamRecovered = await executeOpenAiTtsAudio({
      ttsApiUrl: NVCF_MAGPIE_URL,
      apiKey: 'test-key',
      model: 'nvidia/magpie-tts-multilingual',
      voice: NVIDIA_MAGPIE_EN_VOICES[0],
      scriptText: 'Stream drop test',
      timeoutMs: 2000,
      maxRetries: 1,
      retryDelayMs: 5,
      dnsLookup: publicDnsLookup,
      fetchFn: async () => {
        streamCalls += 1;
        if (streamCalls === 1) {
          const brokenStream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.error(Object.assign(new Error('socket reset'), { code: 'ECONNRESET' }));
            },
          });
          return new Response(brokenStream, {
            status: 200,
            headers: { 'content-type': 'audio/wav' },
          });
        }
        return new Response(new Uint8Array(makeTestToneWav(0.6, 22050)), {
          status: 200,
          headers: { 'content-type': 'audio/wav' },
        });
      },
    });
    assert.equal(streamCalls, 2);
    assert.equal(streamRecovered.buffer.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.ok(
      warnLogs.some((line) => line.includes('status=200') && line.includes('willRetry=true')),
    );
  } finally {
    process.stdout.write = origStdoutWrite;
  }
});

test('AiProviderRegistry.generateStructuredJson recovers from audioInput attempt-1 timeout and rejects stale settings rotation before retry dispatch', async () => {
  const wavBase64 = makeTestToneWav(0.6, 16000).toString('base64');
  const schema = {
    type: 'object',
    properties: { transcript: { type: 'string' }, ok: { type: 'boolean' } },
    required: ['transcript', 'ok'],
    additionalProperties: false,
  };
  const validateOk = (raw: unknown) => {
    const rec = raw as { transcript?: unknown; ok?: unknown };
    if (rec?.ok === true && typeof rec.transcript === 'string' && rec.transcript.length > 0) {
      return { ok: true as const, data: { transcript: rec.transcript, ok: true } };
    }
    return {
      ok: false as const,
      errorCode: 'AI_INVALID_OUTPUT' as const,
      reason: 'schema mismatch',
    };
  };

  const makeTimeoutConfig = (timeoutMs: number) =>
    new AppConfig({
      NODE_ENV: 'test',
      APP_ORIGIN: 'https://www.fluentduo.tech',
      DATABASE_URL: 'postgresql://postgres:postgres@127.0.0.1:5432/fluentduo_test',
      CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: NVIDIA_NIM_URL,
      AI_API_KEY: 'test-key',
      AI_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
      AI_AUDIO_MODE: 'provider_audio',
      AI_AUDIO_PROVIDER: 'openai_compatible',
      AI_AUDIO_API_URL: NVIDIA_NIM_URL,
      AI_AUDIO_MODEL: 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning',
      AI_TIMEOUT_MS: String(timeoutMs),
    });

  // 1. Timeout on attempt 1 recovers on attempt 2 within shared cfg.timeout_ms budget
  let timeoutCalls = 0;
  const timeoutRegistry = new AiProviderRegistry(
    makeTimeoutConfig(1000),
    async (_input, init) => {
      timeoutCalls += 1;
      if (timeoutCalls === 1) {
        return new Promise<Response>((_resolve, reject) => {
          const keepalive = setTimeout(() => reject(new Error('never-aborted')), 5000);
          init?.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(keepalive);
              reject(
                init.signal?.reason instanceof Error
                  ? init.signal.reason
                  : Object.assign(new Error('Aborted'), { name: 'TimeoutError' }),
              );
            },
            { once: true },
          );
        });
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({ transcript: 'Recovered after timeout', ok: true }),
              },
            },
          ],
          usage: { prompt_tokens: 75, completion_tokens: 12 },
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
    undefined,
    publicDnsLookup,
  );
  const recovered = await timeoutRegistry.generateStructuredJson({
    schemaName: 'audio_timeout_retry',
    jsonSchema: schema,
    system: 'Transcribe audio.',
    user: 'Listen.',
    audioInput: { mimeType: 'audio/wav', dataBase64: wavBase64, durationSeconds: 0.6 },
    fixtureOutput: () => ({ transcript: 'fixture', ok: true }),
    validate: validateOk,
  });
  assert.equal(timeoutCalls, 2);
  assert.equal(recovered.data.transcript, 'Recovered after timeout');

  // 2. Concurrent AI settings rotation between attempt 1 and attempt 2 aborts with AI_DISABLED
  let activeVersion = 1;
  let activeModel = 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning';
  let rotatedFetchCalls = 0;
  const buildSettingsSnapshot = () => ({
    ai_enabled: true,
    execution_mode: 'live' as const,
    provider: 'openai_compatible' as const,
    api_url: NVIDIA_NIM_URL,
    api_key: 'test-key',
    model: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
    fast_model: null,
    fallback_model: null,
    reasoning_effort: 'low' as const,
    reasoning_effort_configured: false,
    audio_mode: 'provider_audio' as const,
    audio_provider: 'openai_compatible' as const,
    audio_provider_explicit: true,
    audio_api_url: NVIDIA_NIM_URL,
    audio_api_key: 'test-key',
    audio_model: activeModel,
    audio_tts_model: null,
    tts_api_url: null,
    tts_model: null,
    tts_voice: null,
    timeout_ms: 15000,
    daily_user_limit: 50,
    consent_default: 'allowed' as const,
    version: activeVersion,
    fastChannel: null,
    fastRouting: null,
  });
  const rotatingSettings = {
    getEffective: async () => buildSettingsSnapshot(),
    getEffectiveSync: () => buildSettingsSnapshot(),
    withLockedSettings: async <T>(fn: (tx: never, current: unknown) => Promise<T>): Promise<T> =>
      fn(undefined as never, buildSettingsSnapshot()),
  };
  const rotatingRegistry = new AiProviderRegistry(
    makeTimeoutConfig(15000),
    async () => {
      rotatedFetchCalls += 1;
      // Admin rotates audio model while attempt 1 is in flight
      activeVersion = 2;
      activeModel = 'nvidia/new-audio-model';
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ invalid: true }) } }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    },
    rotatingSettings as never,
    publicDnsLookup,
  );
  await assert.rejects(
    rotatingRegistry.generateStructuredJson({
      schemaName: 'audio_settings_rotated',
      jsonSchema: schema,
      system: 'Transcribe audio.',
      user: 'Listen.',
      audioInput: { mimeType: 'audio/wav', dataBase64: wavBase64, durationSeconds: 0.6 },
      fixtureOutput: () => ({ transcript: 'fixture', ok: true }),
      validate: validateOk,
    }),
    (err: unknown) =>
      err instanceof AiProviderException &&
      err.code === 'AI_DISABLED' &&
      err.message.includes('Provider audio settings changed'),
  );
  assert.equal(rotatedFetchCalls, 1, 'Attempt 2 must be blocked before dispatching stale config');
});
