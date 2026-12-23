import fs from 'node:fs';
import path from 'node:path';
import { rubric } from '../../apps/api/src/modules/first-conversation/dual-writing.policy';
import { runPairedRagBenchmark } from '../../apps/api/src/modules/first-conversation/rag/benchmark';
import type {
  RagArm,
  RagRetrievalAuthContext,
} from '../../apps/api/src/modules/first-conversation/rag/contracts';
import {
  buildBaselineRuleChunks,
  buildSecurityAndExampleChunks,
  buildThirtyTwoSyntheticCases,
  QA_SCOPE_ID,
  SNAPSHOT_V2_ID,
} from '../../tests/fixtures/assessment-rag/fixtures';

function parseArgs(argv: readonly string[]) {
  const runStamp = new Date().toISOString().replace(/[:.]/gu, '-');
  let outDir = path.resolve(process.cwd(), '.data', 'assessment-rag', 'reports', `run-${runStamp}`);
  let arms: RagArm[] = ['M3', 'M4a', 'M4b'];
  let checkOrderSwap = true;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && argv[i + 1]) {
      outDir = path.resolve(argv[i + 1] ?? outDir);
      i += 1;
    } else if (arg === '--arms' && argv[i + 1]) {
      const raw = (argv[i + 1] ?? '').split(',').map((s) => s.trim());
      const valid = raw.filter((s): s is RagArm => s === 'M3' || s === 'M4a' || s === 'M4b');
      if (valid.length > 0) arms = valid;
      i += 1;
    } else if (arg === '--no-order-swap') {
      checkOrderSwap = false;
    }
  }
  return { outDir, arms, checkOrderSwap };
}

function assertSafeReportDirectory(outDir: string): void {
  const rel = path.relative(process.cwd(), outDir).replace(/\\/gu, '/');
  if (
    !rel.startsWith('..') &&
    /^(apps|packages|database|scripts|tests|\.github|infra)(\/|$)/iu.test(rel)
  ) {
    throw new Error(
      `Refusing to write benchmark reports inside tracked directory (${rel}); use .data/assessment-rag/reports/<run>/`,
    );
  }
}

async function main(): Promise<void> {
  const { outDir, arms, checkOrderSwap } = parseArgs(process.argv.slice(2));
  assertSafeReportDirectory(outDir);

  const auth: RagRetrievalAuthContext = {
    scope_id: QA_SCOPE_ID,
    now: '2026-12-20T00:00:00.000Z',
    excluded_source_ids: [],
    excluded_student_ids: [],
    excluded_attempt_ids: [],
    excluded_prompt_families: [],
  };

  // Include adversarial S2/S3/S4 alongside approved rules + examples to verify zero leakage during benchmark.
  const candidates = [
    ...buildBaselineRuleChunks(QA_SCOPE_ID),
    ...buildSecurityAndExampleChunks({ e1Approved: true, e2Approved: true }),
  ];

  const cases = buildThirtyTwoSyntheticCases();
  const output = await runPairedRagBenchmark({
    cases,
    candidates,
    auth,
    rubricVersion: rubric,
    snapshotId: SNAPSHOT_V2_ID,
    arms,
    checkOrderSwap,
  });

  fs.mkdirSync(outDir, { recursive: true });
  const csvPath = path.join(outDir, 'rows.csv');
  const summaryPath = path.join(outDir, 'summary.json');
  fs.writeFileSync(csvPath, output.csv, 'utf8');
  fs.writeFileSync(summaryPath, `${JSON.stringify(output.summary, null, 2)}\n`, 'utf8');

  console.log(
    JSON.stringify(
      {
        out_dir: path.relative(process.cwd(), outDir).replace(/\\/gu, '/'),
        csv_rows: output.rows.length,
        report_hash: output.summary.report_hash,
        manifest_hash: output.summary.manifest_hash,
        dataset_hash: output.summary.dataset_hash,
        retrieval: output.summary.retrieval,
        paired_deltas: output.summary.paired_deltas,
        example_order_swap: output.summary.example_order_swap,
        qa_gate: output.summary.qa_gate,
      },
      null,
      2,
    ),
  );
}

void main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : 'Benchmark run failed');
  process.exitCode = 1;
});
