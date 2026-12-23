import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { rubric } from '../../apps/api/src/modules/first-conversation/dual-writing.policy';
import { runPairedRagBenchmark } from '../../apps/api/src/modules/first-conversation/rag/benchmark';
import { RAG_CRITERIA } from '../../apps/api/src/modules/first-conversation/rag/contracts';
import {
  createQaLiveOpenAiAdapter,
  QaLiveConfigError,
  readQaLiveConfigFromEnv,
} from '../../apps/api/src/modules/first-conversation/rag/live-qa-adapter';
import {
  buildBaselineRuleChunks,
  buildSecurityAndExampleChunks,
  buildThirtyTwoSyntheticCases,
  QA_SCOPE_ID,
  SNAPSHOT_V2_ID,
} from '../fixtures/assessment-rag/fixtures';

test('readQaLiveConfigFromEnv rejects production NODE_ENV and missing dedicated QA keys', () => {
  assert.throws(
    () =>
      readQaLiveConfigFromEnv({
        NODE_ENV: 'production',
        ASSESSMENT_RAG_QA_API_BASE_URL: 'https://api.example.invalid/v1',
        ASSESSMENT_RAG_QA_API_KEY: 'qa-key',
      }),
    QaLiveConfigError,
  );
  assert.throws(
    () =>
      readQaLiveConfigFromEnv({
        NODE_ENV: 'test',
        AI_API_KEY: 'must-never-be-read',
      }),
    QaLiveConfigError,
  );
});

test('createQaLiveOpenAiAdapter validates HTTPS, model identity, token/cost caps, and parses structured ratings over loopback mock HTTP', async () => {
  const rules = buildBaselineRuleChunks(QA_SCOPE_ID);
  const s1 = rules.find((r) => r.source_key === 'S1');
  assert.ok(s1);

  let serverCalls = 0;
  let forceWrongModel = false;

  const server = createServer((req, res) => {
    serverCalls += 1;
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString('utf8');
    });
    req.on('end', () => {
      const payload = JSON.parse(body) as { model: string; messages: Array<{ content: string }> };
      const userJson = JSON.parse(payload.messages[1]?.content ?? '{}') as {
        arm: string;
        reference_guidance?: Record<
          string,
          { rule?: { chunk_id: string } | null; example?: { chunk_id: string } | null }
        >;
      };
      const ratings = (['task1', 'task2'] as const).flatMap((taskId) =>
        RAG_CRITERIA.map((criterion) => {
          const pair = userJson.reference_guidance?.[`${taskId}:${criterion}`];
          const chunkIds =
            userJson.arm === 'M3'
              ? []
              : [
                  ...(pair?.rule?.chunk_id ? [pair.rule.chunk_id] : []),
                  ...(pair?.example?.chunk_id ? [pair.example.chunk_id] : []),
                ];
          return {
            task_id: taskId,
            criterion,
            score: 84,
            sentence_ids: [1],
            chunk_ids: chunkIds,
            evidence_kind: 'cited',
            full_text_checked: true,
            reason: 'Structured mock QA live rating.',
            sufficient_evidence: true,
            abstain_code: null,
          };
        }),
      );
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          model: forceWrongModel ? 'spoofed/other-model' : payload.model,
          choices: [{ message: { content: JSON.stringify({ ratings }) } }],
          usage: { prompt_tokens: 150, completion_tokens: 100, total_tokens: 250 },
        }),
      );
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  const baseUrl = `http://127.0.0.1:${port}/v1`;

  try {
    // 1) Healthy loopback QA run with strict budget
    const { adapter, getTelemetry } = createQaLiveOpenAiAdapter({
      baseUrl,
      apiKey: 'qa-ephemeral-test-key',
      maxTokens: 2000,
      maxCostUsd: 0.1,
      timeoutMs: 5000,
      allowLoopbackHttp: true,
    });

    const singleCase = buildThirtyTwoSyntheticCases().slice(0, 1);
    const candidates = [
      ...rules,
      ...buildSecurityAndExampleChunks({ e1Approved: true, e2Approved: true }),
    ];

    const output = await runPairedRagBenchmark({
      cases: singleCase,
      candidates,
      auth: {
        scope_id: QA_SCOPE_ID,
        now: '2026-12-20T00:00:00.000Z',
        excluded_source_ids: [],
        excluded_student_ids: [],
        excluded_attempt_ids: [],
        excluded_prompt_families: [],
      },
      rubricVersion: rubric,
      snapshotId: SNAPSHOT_V2_ID,
      arms: ['M3', 'M4a'],
      adapter,
      checkOrderSwap: false,
    });

    assert.equal(output.rows.length, 4); // 1 case x 2 models x 2 arms
    assert.ok(output.rows.every((r) => r.predicted === 84 && r.support_ok));
    assert.equal(getTelemetry().requestsSent, 4);
    assert.equal(getTelemetry().totalTokens, 1000);
    assert.equal(serverCalls, 4);

    // 2) Spoofed model identity is rejected cleanly (score -> null, abstain_code -> model_mismatch)
    forceWrongModel = true;
    const spoofOut = await runPairedRagBenchmark({
      cases: singleCase,
      candidates,
      auth: {
        scope_id: QA_SCOPE_ID,
        now: '2026-12-20T00:00:00.000Z',
        excluded_source_ids: [],
        excluded_student_ids: [],
        excluded_attempt_ids: [],
        excluded_prompt_families: [],
      },
      rubricVersion: rubric,
      snapshotId: SNAPSHOT_V2_ID,
      arms: ['M4a'],
      adapter,
      checkOrderSwap: false,
    });
    assert.ok(
      spoofOut.rows.every((r) => r.predicted === null && r.abstain_code === 'model_mismatch'),
    );

    // 3) Budget cap halts calls before sending once maxTokens is hit
    forceWrongModel = false;
    const capped = createQaLiveOpenAiAdapter({
      baseUrl,
      apiKey: 'qa-ephemeral-test-key',
      maxTokens: 250,
      maxCostUsd: 0.1,
      timeoutMs: 5000,
      allowLoopbackHttp: true,
    });
    const callsBeforeCap = serverCalls;
    const capOut = await runPairedRagBenchmark({
      cases: buildThirtyTwoSyntheticCases().slice(0, 2),
      candidates,
      auth: {
        scope_id: QA_SCOPE_ID,
        now: '2026-12-20T00:00:00.000Z',
        excluded_source_ids: [],
        excluded_student_ids: [],
        excluded_attempt_ids: [],
        excluded_prompt_families: [],
      },
      rubricVersion: rubric,
      snapshotId: SNAPSHOT_V2_ID,
      arms: ['M4a'],
      adapter: capped.adapter,
      checkOrderSwap: false,
    });
    // First 2 parallel calls see 0 tokens before response; next case is blocked by budget cap before hitting HTTP server.
    assert.equal(serverCalls - callsBeforeCap, 2);
    assert.ok(capOut.rows.some((r) => r.abstain_code === 'provider_error' && r.predicted === null));
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
