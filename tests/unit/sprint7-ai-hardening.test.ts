import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { appConfigToResolved } from '../../apps/api/src/modules/ai/application/ai-settings.service';
import { isValidRubricStepScore } from '../../apps/api/src/modules/ai/domain/output-validator';
import {
  buildGeminiGenerateContentUrl,
  executeGeminiStructuredJson,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';

test('F7.1 AppConfig accepts AI_TIMEOUT_MS up to 120000 and optional AI_AUDIO_MODEL', () => {
  const cfg = new AppConfig({
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/fluentduo',
    APP_ORIGIN: 'https://localhost:8443',
    CSRF_SECRET: 'a'.repeat(32),
    AI_TIMEOUT_MS: '120000',
    AI_AUDIO_MODEL: 'gemini-2.5-flash-audio',
  });
  assert.equal(cfg.env.AI_TIMEOUT_MS, 120000);
  assert.equal(cfg.env.AI_AUDIO_MODEL, 'gemini-2.5-flash-audio');

  const resolved = appConfigToResolved(cfg);
  assert.equal(resolved.audio_model, 'gemini-2.5-flash-audio');
  assert.equal(resolved.timeout_ms, 120000);
});

test('F7.1 buildGeminiGenerateContentUrl preserves gateway path prefixes cleanly', () => {
  assert.equal(
    buildGeminiGenerateContentUrl('https://gateway.example.com/v1/gemini', 'gemini-2.5-flash'),
    'https://gateway.example.com/v1/gemini/v1beta/models/gemini-2.5-flash:generateContent',
  );
  assert.equal(
    buildGeminiGenerateContentUrl('https://gateway.example.com/v1/gemini/', 'gemini-2.5-flash'),
    'https://gateway.example.com/v1/gemini/v1beta/models/gemini-2.5-flash:generateContent',
  );
  assert.equal(
    buildGeminiGenerateContentUrl('https://generativelanguage.googleapis.com', 'gemini-2.5-flash'),
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
  );
});

test('F7.1 executeGeminiStructuredJson retries transient 429/503 errors with backoff and succeeds', async () => {
  let calls = 0;
  const fetchFn: typeof fetch = async () => {
    calls += 1;
    if (calls === 1) {
      return new Response('rate limited', { status: 429 });
    }
    if (calls === 2) {
      return new Response('upstream busy', { status: 503 });
    }
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ score: 7 }) }] } }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 5 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const result = await executeGeminiStructuredJson({
    baseUrl: 'https://gateway.example.com/proxy/gemini',
    apiKey: 'x'.repeat(20),
    model: 'gemini-2.5-flash',
    timeoutMs: 5000,
    fetchFn,
    retryDelayMs: 1,
    prompt: {
      system: 'sys',
      user: 'usr',
      schemaName: 'test_schema',
      jsonSchema: { type: 'object', properties: { score: { type: 'number' } } },
    },
  });

  assert.equal(calls, 3);
  assert.deepEqual(result.parsedContent, { score: 7 });
});

test('F7.1 isValidRubricStepScore tolerates float rounding within 0.01 around valid steps', () => {
  assert.equal(isValidRubricStepScore(6.505, 0, 9, 0.5), true);
  assert.equal(isValidRubricStepScore(6.494, 0, 9, 0.5), true);
  assert.equal(isValidRubricStepScore(6.65, 0, 9, 0.5), false);
});
