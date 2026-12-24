import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import {
  buildLiveRagRequestBody,
  createProductionRagAdapter,
  isLiveRagWorkerActive,
  resetSlotBFallbackCooldowns,
  resolveLiveRagRaterConfig,
} from '../../apps/api/src/modules/first-conversation/rag/live-worker';
import { fallbackModel } from '../../apps/api/src/modules/first-conversation/placement-fallback';
import { RAG_PROMPT_VERSION } from '../../apps/api/src/modules/first-conversation/rag/contracts';

const BASE_PROD_ENV: Record<string, string> = {
  NODE_ENV: 'production',
  TRUST_PROXY_HOPS: '1',
  APP_ORIGIN: 'https://www.fluentduo.tech',
  DATABASE_URL: 'postgresql://app_runtime:secret@127.0.0.1:5432/fluentduo',
  CSRF_SECRET: 'a'.repeat(48),
  BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
  BILLING_WEBHOOK_SECRET: 'b'.repeat(48),
  FIRST_CONVERSATION_ENABLED: 'true',
  FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
  R2_STORAGE_MODE: 'r2',
  R2_ENDPOINT: 'https://r2.example.invalid',
  R2_BUCKET: 'fluentduo-test',
  R2_ACCESS_KEY_ID: 'r2-access',
  R2_SECRET_ACCESS_KEY: 'r2-secret',
  AI_ENABLED: 'true',
  AI_EXECUTION_MODE: 'live',
  AI_PROVIDER: 'openai_compatible',
  AI_API_URL: 'https://integrate.api.nvidia.com/v1/chat/completions',
  AI_API_KEY: 'test-ai-key',
  AI_MODEL: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
  PLACEMENT_PILOT_ENABLED: 'true',
  PLACEMENT_PUBLIC_ENABLED: 'true',
  PLACEMENT_EVIDENCE_ENABLED: 'true',
  PLACEMENT_WORKER_ENABLED: 'true',
  PLACEMENT_DUAL_WRITING_ENABLED: 'true',
  PLACEMENT_RATERS_LIVE: 'true',
  PLACEMENT_WRITING_LIVE: 'true',
  PLACEMENT_WRITING_MODEL: 'nvidia/nemotron-3.5-lightning-30b-a3b',
  PLACEMENT_BANK_SHA256: 'c'.repeat(64),
  PLACEMENT_QWEN_FALLBACK_ENABLED: 'true',
  PLACEMENT_RATER_A_URL: 'https://integrate.api.nvidia.com/v1/chat/completions',
  PLACEMENT_RATER_A_KEY: 'rater-a-key',
  PLACEMENT_RATER_A_MODEL: 'nvidia/nemotron-3.5-lightning-30b-a3b',
  PLACEMENT_RATER_B_URL: 'https://integrate.api.nvidia.com/v1/chat/completions',
  PLACEMENT_RATER_B_KEY: 'rater-b-key',
  PLACEMENT_RATER_B_MODEL: 'qwen/qwen4-35b-a3b',
};

test('AppConfig accepts ASSESSMENT_RAG_MODE=live in production without allowlists while keeping teacher_preview gated', () => {
  const liveCfg = new AppConfig({
    ...BASE_PROD_ENV,
    ASSESSMENT_RAG_MODE: 'live',
    ASSESSMENT_RAG_EXAMPLES: 'true',
    ASSESSMENT_RAG_SCOPE_ID: 'prod',
  });
  assert.equal(liveCfg.env.ASSESSMENT_RAG_MODE, 'live');
  assert.equal(liveCfg.env.ASSESSMENT_RAG_EXAMPLES, true);
  assert.equal(liveCfg.env.ASSESSMENT_RAG_SCOPE_ID, 'prod');
  assert.deepEqual(liveCfg.env.ASSESSMENT_RAG_QA_TEACHER_IDS, []);
  assert.deepEqual(liveCfg.env.ASSESSMENT_RAG_QA_STUDENT_IDS, []);

  assert.throws(
    () =>
      new AppConfig({
        ...BASE_PROD_ENV,
        ASSESSMENT_RAG_MODE: 'teacher_preview',
      }),
    /explicit student and teacher allowlists/i,
  );
});

test('resolveLiveRagRaterConfig resolves unrestricted live dual-model config with slot B fallback', () => {
  const liveCfg = new AppConfig({
    ...BASE_PROD_ENV,
    ASSESSMENT_RAG_MODE: 'live',
    ASSESSMENT_RAG_EXAMPLES: 'true',
    ASSESSMENT_RAG_SCOPE_ID: 'prod',
  });
  assert.equal(isLiveRagWorkerActive(liveCfg.env), true);
  const resolved = resolveLiveRagRaterConfig(liveCfg.env);
  assert.ok(resolved);
  assert.equal(resolved.arm, 'M4b');
  assert.equal(resolved.allowStudentIds, undefined);
  assert.deepEqual(resolved.models, [
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    'qwen/qwen4-35b-a3b',
  ]);
  assert.equal(resolved.slotB.fallbackModel, fallbackModel);

  const overrideCfg = new AppConfig({
    ...BASE_PROD_ENV,
    ASSESSMENT_RAG_MODE: 'live',
    ASSESSMENT_RAG_EXAMPLES: 'true',
    ASSESSMENT_RAG_SCOPE_ID: 'prod',
    ASSESSMENT_RAG_MODEL_A: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    ASSESSMENT_RAG_MODEL_B: 'nvidia/nemotron-3.5-super-vl-120b-a12b',
  });
  const overridden = resolveLiveRagRaterConfig(overrideCfg.env);
  assert.ok(overridden);
  assert.deepEqual(overridden.models, [
    'nvidia/nemotron-3.5-lightning-30b-a3b',
    'nvidia/nemotron-3.5-super-vl-120b-a12b',
  ]);
  assert.equal(overridden.slotB.fallbackModel, undefined);

  const offCfg = new AppConfig({ ...BASE_PROD_ENV, ASSESSMENT_RAG_MODE: 'off' });
  assert.equal(resolveLiveRagRaterConfig(offCfg.env), null);
});

test('buildLiveRagRequestBody disables thinking and omits response_format on NVIDIA NIM', () => {
  const nimBody = buildLiveRagRequestBody({
    url: 'https://integrate.api.nvidia.com/v1/chat/completions',
    model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
    systemPrompt: 'Sys',
    userPrompt: '{}',
  });
  assert.deepEqual(nimBody.chat_template_kwargs, { enable_thinking: false });
  assert.equal('response_format' in nimBody, false);
  assert.match(
    ((nimBody.messages as Array<{ content: string }>)[0] ?? { content: '' }).content,
    /MINIFIED single-line JSON/,
  );

  const nimRetryBody = buildLiveRagRequestBody({
    url: 'https://integrate.api.nvidia.com/v1/chat/completions',
    model: 'poolside/laguna-xs-2.1',
    systemPrompt: 'Sys',
    userPrompt: '{}',
    includeNvidiaNoThinking: false,
  });
  assert.equal('chat_template_kwargs' in nimRetryBody, false);
  assert.equal('response_format' in nimRetryBody, false);

  const nonNimBody = buildLiveRagRequestBody({
    url: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'nvidia/nemotron-3.5-super-vl:free',
    systemPrompt: 'Sys',
    userPrompt: '{}',
  });
  assert.deepEqual(nonNimBody.response_format, { type: 'json_object' });
  assert.equal('chat_template_kwargs' in nonNimBody, false);
});

test('createProductionRagAdapter includes strict JSON schema instruction, falls back slot B, and caches cooldown', async () => {
  resetSlotBFallbackCooldowns();
  const receivedModels: string[] = [];
  let sawSchemaHint = false;

  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as {
      model: string;
      messages: Array<{ role: string; content: string }>;
    };
    receivedModels.push(parsed.model);
    if (parsed.messages[0]?.content.includes('"task_id":"task1"|"task2"')) {
      sawSchemaHint = true;
    }
    if (parsed.model === 'qwen/qwen4-35b-a3b') {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'upstream overloaded' }));
      return;
    }
    const payload = {
      model: parsed.model,
      choices: [
        {
          message: {
            content: JSON.stringify({
              ratings: [
                {
                  task_id: 'task1',
                  criterion: 'task_achievement',
                  score: 82,
                  sentence_ids: [1],
                  chunk_ids: ['30000000-0000-4000-8000-000000000001'],
                  evidence_kind: 'cited',
                  full_text_checked: true,
                  reason: 'Nêu đủ ngày và giờ họp.',
                  sufficient_evidence: true,
                  abstain_code: null,
                },
              ],
            }),
          },
        },
      ],
      usage: { total_tokens: 420 },
    };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(`   \n${JSON.stringify(payload)}`);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  try {
    const adapter = createProductionRagAdapter(
      {
        slotA: {
          url: `http://127.0.0.1:${port}/v1/chat/completions`,
          apiKey: 'k-a',
          model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
        },
        slotB: {
          url: `http://127.0.0.1:${port}/v1/chat/completions`,
          apiKey: 'k-b',
          model: 'qwen/qwen4-35b-a3b',
          fallbackModel,
        },
        models: ['nvidia/nemotron-3.5-lightning-30b-a3b', 'qwen/qwen4-35b-a3b'],
        arm: 'M4b',
      },
      { timeoutMs: 5000, allowLoopbackHttp: true },
    );

    const reply = await adapter({
      arm: 'M4b',
      slot: 'B',
      model: 'qwen/qwen4-35b-a3b',
      prompt: { promptVersion: RAG_PROMPT_VERSION, system: 'Sys', user: '{}' },
      tasks: [],
      evidenceByPair: {},
    });

    assert.equal(sawSchemaHint, true);
    assert.deepEqual(receivedModels, ['qwen/qwen4-35b-a3b', fallbackModel]);
    assert.equal(reply.model, fallbackModel);
    assert.equal(reply.tokens, 420);
    assert.equal(reply.ratings.length, 1);
    assert.equal(reply.ratings[0]?.score, 82);

    // Second call during 5-minute cooldown goes directly to fallback without retrying dead primary.
    const reply2 = await adapter({
      arm: 'M4b',
      slot: 'B',
      model: 'qwen/qwen4-35b-a3b',
      prompt: { promptVersion: RAG_PROMPT_VERSION, system: 'Sys', user: '{}' },
      tasks: [],
      evidenceByPair: {},
    });
    assert.deepEqual(receivedModels, ['qwen/qwen4-35b-a3b', fallbackModel, fallbackModel]);
    assert.equal(reply2.model, fallbackModel);
  } finally {
    resetSlotBFallbackCooldowns();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
