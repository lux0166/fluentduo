import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ClientRequest, IncomingMessage } from 'node:http';
import type https from 'node:https';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { safeOutboundFetch } from '../../apps/api/src/modules/ai/infrastructure/ai-fetch';
import {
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
