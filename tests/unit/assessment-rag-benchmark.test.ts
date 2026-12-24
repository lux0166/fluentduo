import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rubric } from '../../apps/api/src/modules/first-conversation/dual-writing.policy';
import {
  BENCHMARK_CSV_HEADERS,
  runPairedRagBenchmark,
} from '../../apps/api/src/modules/first-conversation/rag/benchmark';
import type { RagRetrievalAuthContext } from '../../apps/api/src/modules/first-conversation/rag/contracts';
import {
  buildBaselineRuleChunks,
  buildSecurityAndExampleChunks,
  buildThirtyTwoSyntheticCases,
  QA_SCOPE_ID,
  SNAPSHOT_V2_ID,
} from '../fixtures/assessment-rag/fixtures';

const QA_AUTH: RagRetrievalAuthContext = {
  scope_id: QA_SCOPE_ID,
  now: '2026-12-20T00:00:00.000Z',
  excluded_source_ids: [],
  excluded_student_ids: [],
  excluded_attempt_ids: [],
  excluded_prompt_families: [],
};

test('PR 5: paired M3/M4a/M4b benchmark computes cluster CI, order-swap check, strict sanitized CSV, and never flips flags', async () => {
  const cases = buildThirtyTwoSyntheticCases();
  const candidates = [
    ...buildBaselineRuleChunks(QA_SCOPE_ID),
    ...buildSecurityAndExampleChunks({ e1Approved: true, e2Approved: true }),
  ];

  const output = await runPairedRagBenchmark({
    cases,
    candidates,
    auth: QA_AUTH,
    rubricVersion: rubric,
    snapshotId: SNAPSHOT_V2_ID,
    arms: ['M3', 'M4a', 'M4b'],
    checkOrderSwap: true,
  });

  // 1) Sanitized CSV columns match Section 7.7 exactly and contain zero learner essay text or PII
  const lines = output.csv.trim().split('\n');
  assert.equal(lines[0], BENCHMARK_CSV_HEADERS.join(','));
  assert.equal(lines.length, output.rows.length + 1);
  assert.equal(output.rows.length, 32 * 2 * 3); // 32 cases x 2 models x 3 arms
  assert.doesNotMatch(output.csv, /Hello team|Thursday|weekly sync|malicious\.invalid/i);

  // 2) Writer clusters counted cleanly (8 total writers across 32 cases; 6 writers carry answerable scored items because writers 04 & 08 are unanswerable-only)
  assert.equal(output.summary.writer_cluster_count, 8);
  assert.equal(output.summary.arms.M4b?.writer_clusters, 8);
  assert.equal(output.summary.arms.M4b?.cluster_mae_95ci.cluster_count, 6);

  // 3) Retrieval & unanswerable abstain guarantees hold
  assert.equal(output.summary.retrieval.hitAt3Rate, 1);
  assert.equal(output.summary.retrieval.unanswerableAbstainRate, 1);
  assert.equal(output.summary.arms.M4a?.unanswerable_abstain_rate, 1);
  assert.equal(output.summary.arms.M4b?.unanswerable_abstain_rate, 1);

  // 4) Paired deltas demonstrate M4a improves over M3 and M4b improves over M4a on identical scored cases
  assert.equal(output.summary.paired_deltas.common_scored_count, 24 * 2);
  assert.ok((output.summary.paired_deltas.m4a_vs_m3_mae_delta ?? 1) < 0);
  assert.ok((output.summary.paired_deltas.m4b_vs_m4a_mae_delta ?? 1) <= 0);
  assert.ok((output.summary.paired_deltas.m4b_vs_m3_mae_delta ?? 1) < 0);

  // 5) Example-order swap check ran and stayed stable; QA gate passes without auto-flipping flags
  assert.equal(output.summary.example_order_swap.checked, true);
  assert.equal(output.summary.example_order_swap.compared_rows, 24 * 2);
  assert.equal(output.summary.example_order_swap.max_abs_delta, 0);
  assert.equal(output.summary.qa_gate.overall_passed, true);
  assert.equal(output.summary.qa_gate.auto_flag_flip, false);
  assert.equal(output.summary.source_counts.rules, 8);
  assert.equal(output.summary.source_counts.approved_examples, 2);
  assert.equal(output.summary.source_counts.excluded_or_adversarial, 3);
});
