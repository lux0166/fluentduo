import { createHash } from 'node:crypto';
import {
  RAG_CRITERIA,
  RAG_MODELS,
  RAG_PROMPT_VERSION,
  type RagAbstainCode,
  type RagArm,
  type RagCriterion,
  type RagRetrievalAuthContext,
  type RagSourceChunk,
  type RagTaskId,
  type RagTaskType,
} from './contracts';
import { replayAssessmentRag, type ReplayAdapter, type ReplaySubmissionInput } from './replay';
import {
  hasPromptInjectionSignal,
  measureRetrievalMetrics,
  type RetrievalMetricsReport,
} from './retrieve';

export const BENCHMARK_CSV_HEADERS = [
  'case_id',
  'group_id',
  'arm',
  'model',
  'task',
  'criterion',
  'reference',
  'predicted',
  'abstain_code',
  'support_ok',
  'latency_ms',
  'tokens',
  'snapshot_id',
] as const;

export interface BenchmarkCase {
  caseId: string;
  groupId: string;
  promptFamily: string;
  taskId: RagTaskId;
  taskType: RagTaskType;
  criterion: RagCriterion;
  scenario: 'pass' | 'missing' | 'paraphrase' | 'insufficient_source';
  requirementTags: string[];
  promptEn: string;
  draft: string;
  expectedRuleKey: string | null;
  referenceScore: number | null;
}

export interface BenchmarkCsvRow {
  case_id: string;
  group_id: string;
  arm: RagArm;
  model: string;
  task: RagTaskId;
  criterion: RagCriterion;
  reference: number | null;
  predicted: number | null;
  abstain_code: RagAbstainCode | null;
  support_ok: boolean;
  latency_ms: number;
  tokens: number;
  snapshot_id: string;
}

export interface CriterionErrorStats {
  count: number;
  mae: number | null;
  signed_bias: number | null;
}

export interface SkillBandErrorStats {
  count: number;
  mae: number | null;
  signed_bias: number | null;
}

export interface BenchmarkArmMetrics {
  arm: RagArm;
  total_rows: number;
  answerable_rows: number;
  scored_rows: number;
  abstain_rows: number;
  unanswerable_rows: number;
  unanswerable_abstained: number;
  coverage_rate: number;
  abstain_rate: number;
  unanswerable_abstain_rate: number;
  support_ok_rate: number;
  writer_clusters: number;
  overall_mae: number | null;
  overall_signed_bias: number | null;
  over_scoring_rate: number;
  under_scoring_rate: number;
  cluster_mae_95ci: { lower: number | null; upper: number | null; cluster_count: number };
  per_criterion: Record<RagCriterion, CriterionErrorStats>;
  per_task: Record<RagTaskId, { count: number; mae: number | null }>;
  per_skill_band: {
    low: SkillBandErrorStats;
    mid: SkillBandErrorStats;
    high: SkillBandErrorStats;
  };
  latency_p50_ms: number;
  latency_p95_ms: number;
  total_tokens: number;
  estimated_cost_usd: number;
}

export interface BenchmarkSummaryReport {
  generated_at: string;
  rubric_version: string;
  prompt_version: string;
  snapshot_id: string;
  manifest_hash: string;
  dataset_hash: string;
  actual_models: string[];
  case_count: number;
  writer_cluster_count: number;
  source_counts: {
    rules: number;
    approved_examples: number;
    excluded_or_adversarial: number;
  };
  retrieval: RetrievalMetricsReport;
  arms: Partial<Record<RagArm, BenchmarkArmMetrics>>;
  paired_deltas: {
    common_scored_count: number;
    m4a_vs_m3_mae_delta: number | null;
    m4b_vs_m4a_mae_delta: number | null;
    m4b_vs_m3_mae_delta: number | null;
  };
  example_order_swap: {
    checked: boolean;
    compared_rows: number;
    mean_abs_delta: number | null;
    max_abs_delta: number | null;
  };
  qa_gate: {
    retrieval_hit_at_3_ok: boolean;
    unanswerable_abstain_ok: boolean;
    zero_unauthorized_citations: boolean;
    m4a_beats_or_matches_m3: boolean;
    m4b_beats_or_matches_m4a: boolean;
    order_swap_stable: boolean;
    overall_passed: boolean;
    auto_flag_flip: false;
  };
  report_hash: string;
}

export interface PairedBenchmarkOutput {
  rows: BenchmarkCsvRow[];
  csv: string;
  summary: BenchmarkSummaryReport;
}

const COST_PER_MILLION_TOKENS_USD = 0.4;

function round4(value: number): number {
  return Number(value.toFixed(4));
}

function percentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

function computeClusterCi95(rows: readonly BenchmarkCsvRow[]): {
  lower: number | null;
  upper: number | null;
  cluster_count: number;
} {
  const byCluster = new Map<string, number[]>();
  for (const row of rows) {
    if (row.reference === null || row.predicted === null) continue;
    const list = byCluster.get(row.group_id) ?? [];
    list.push(Math.abs(row.predicted - row.reference));
    byCluster.set(row.group_id, list);
  }
  const clusterMeans = [...byCluster.values()]
    .filter((arr) => arr.length > 0)
    .map((arr) => arr.reduce((s, v) => s + v, 0) / arr.length);
  const n = clusterMeans.length;
  if (n === 0) return { lower: null, upper: null, cluster_count: 0 };
  const mean = clusterMeans.reduce((s, v) => s + v, 0) / n;
  if (n === 1) return { lower: round4(mean), upper: round4(mean), cluster_count: 1 };
  const variance = clusterMeans.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1);
  const se = Math.sqrt(variance / n);
  // Conservative t-multiplier for small cluster counts (df=7 -> 2.365, fallback 1.96 for larger n).
  const tCrit = n <= 8 ? 2.365 : n <= 15 ? 2.145 : 1.96;
  return {
    lower: round4(Math.max(0, mean - tCrit * se)),
    upper: round4(mean + tCrit * se),
    cluster_count: n,
  };
}

function summarizeArm(arm: RagArm, rows: readonly BenchmarkCsvRow[]): BenchmarkArmMetrics {
  const answerable = rows.filter((r) => r.reference !== null);
  const unanswerable = rows.filter((r) => r.reference === null);
  const scored = answerable.filter((r) => r.predicted !== null);
  const abstained = rows.filter((r) => r.predicted === null);
  const unanswerableAbstained = unanswerable.filter((r) => r.predicted === null);
  const supportOk = rows.filter((r) => r.support_ok);

  const absErrors = scored.map((r) => Math.abs((r.predicted ?? 0) - (r.reference ?? 0)));
  const signedErrors = scored.map((r) => (r.predicted ?? 0) - (r.reference ?? 0));
  const overScored = signedErrors.filter((e) => e > 5).length;
  const underScored = signedErrors.filter((e) => e < -5).length;

  const perCriterion = {} as Record<RagCriterion, CriterionErrorStats>;
  for (const criterion of RAG_CRITERIA) {
    const sub = scored.filter((r) => r.criterion === criterion);
    perCriterion[criterion] = {
      count: sub.length,
      mae:
        sub.length > 0
          ? round4(
              sub.reduce((s, r) => s + Math.abs((r.predicted ?? 0) - (r.reference ?? 0)), 0) /
                sub.length,
            )
          : null,
      signed_bias:
        sub.length > 0
          ? round4(
              sub.reduce((s, r) => s + ((r.predicted ?? 0) - (r.reference ?? 0)), 0) / sub.length,
            )
          : null,
    };
  }

  const perTask = {} as Record<RagTaskId, { count: number; mae: number | null }>;
  for (const task of ['task1', 'task2'] as const) {
    const sub = scored.filter((r) => r.task === task);
    perTask[task] = {
      count: sub.length,
      mae:
        sub.length > 0
          ? round4(
              sub.reduce((s, r) => s + Math.abs((r.predicted ?? 0) - (r.reference ?? 0)), 0) /
                sub.length,
            )
          : null,
    };
  }

  const bandStats = (subset: readonly BenchmarkCsvRow[]): SkillBandErrorStats => ({
    count: subset.length,
    mae:
      subset.length > 0
        ? round4(
            subset.reduce((s, r) => s + Math.abs((r.predicted ?? 0) - (r.reference ?? 0)), 0) /
              subset.length,
          )
        : null,
    signed_bias:
      subset.length > 0
        ? round4(
            subset.reduce((s, r) => s + ((r.predicted ?? 0) - (r.reference ?? 0)), 0) /
              subset.length,
          )
        : null,
  });

  const latencies = rows.map((r) => r.latency_ms);
  const totalTokens = rows.reduce((s, r) => s + r.tokens, 0);
  const clusters = new Set(rows.map((r) => r.group_id));

  return {
    arm,
    total_rows: rows.length,
    answerable_rows: answerable.length,
    scored_rows: scored.length,
    abstain_rows: abstained.length,
    unanswerable_rows: unanswerable.length,
    unanswerable_abstained: unanswerableAbstained.length,
    coverage_rate: answerable.length > 0 ? round4(scored.length / answerable.length) : 0,
    abstain_rate: rows.length > 0 ? round4(abstained.length / rows.length) : 0,
    unanswerable_abstain_rate:
      unanswerable.length > 0 ? round4(unanswerableAbstained.length / unanswerable.length) : 1,
    support_ok_rate: rows.length > 0 ? round4(supportOk.length / rows.length) : 1,
    writer_clusters: clusters.size,
    overall_mae:
      absErrors.length > 0 ? round4(absErrors.reduce((s, v) => s + v, 0) / absErrors.length) : null,
    overall_signed_bias:
      signedErrors.length > 0
        ? round4(signedErrors.reduce((s, v) => s + v, 0) / signedErrors.length)
        : null,
    over_scoring_rate: scored.length > 0 ? round4(overScored / scored.length) : 0,
    under_scoring_rate: scored.length > 0 ? round4(underScored / scored.length) : 0,
    cluster_mae_95ci: computeClusterCi95(rows),
    per_criterion: perCriterion,
    per_task: perTask,
    per_skill_band: {
      low: bandStats(scored.filter((r) => (r.reference ?? 0) < 65)),
      mid: bandStats(scored.filter((r) => (r.reference ?? 0) >= 65 && (r.reference ?? 0) < 80)),
      high: bandStats(scored.filter((r) => (r.reference ?? 0) >= 80)),
    },
    latency_p50_ms: percentile(latencies, 50),
    latency_p95_ms: percentile(latencies, 95),
    total_tokens: totalTokens,
    estimated_cost_usd: Number(
      ((totalTokens / 1_000_000) * COST_PER_MILLION_TOKENS_USD).toFixed(8),
    ),
  };
}

function escapeCsvCell(value: string | number | boolean | null): string {
  if (value === null) return '';
  const text = String(value);
  if (/[",\r\n]/u.test(text)) {
    return `"${text.replace(/"/gu, '""')}"`;
  }
  return text;
}

export function benchmarkRowsToCsv(rows: readonly BenchmarkCsvRow[]): string {
  const lines = [BENCHMARK_CSV_HEADERS.join(',')];
  for (const row of rows) {
    lines.push(
      [
        row.case_id,
        row.group_id,
        row.arm,
        row.model,
        row.task,
        row.criterion,
        row.reference,
        row.predicted,
        row.abstain_code,
        row.support_ok,
        row.latency_ms,
        row.tokens,
        row.snapshot_id,
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }
  return `${lines.join('\n')}\n`;
}

export function createDeterministicBenchmarkAdapter(): ReplayAdapter {
  return async ({ arm, slot, model, tasks, evidenceByPair }) => {
    const slotOffset = slot === 'A' ? 1 : -1;
    const baseLatency = arm === 'M3' ? 18 : arm === 'M4a' ? 24 : 28;
    const baseTokens = arm === 'M3' ? 280 : arm === 'M4a' ? 420 : 510;

    const ratings = tasks.flatMap((task) => {
      const fullText = task.sentences
        .map((s) => s.text)
        .join(' ')
        .toLowerCase();
      const hasTime =
        fullText.includes('afternoon') ||
        fullText.includes('pm') ||
        fullText.includes('morning') ||
        fullText.includes('nine') ||
        fullText.includes('2:00');
      const hasNextStep =
        fullText.includes('next') || fullText.includes('calendar') || fullText.includes('invite');
      const hasReason = fullText.includes('because') || fullText.includes('avoids');
      const isParaphrase =
        fullText.includes('two in the afternoon') || fullText.includes('avoids waiting');
      const isMissing =
        (task.id === 'task1' && !hasTime) || (task.id === 'task2' && (!hasReason || !hasNextStep));

      return RAG_CRITERIA.map((criterion) => {
        const pairKey = `${task.id}:${criterion}`;
        const ev = evidenceByPair[pairKey];
        if (arm !== 'M3' && ev?.status !== 'ok') {
          return {
            task_id: task.id,
            criterion,
            score: null,
            sentence_ids: [],
            chunk_ids: [],
            evidence_kind: 'abstain' as const,
            full_text_checked: true,
            reason: 'Thiếu hướng dẫn chấm bắt buộc cho tiêu chí này.',
            sufficient_evidence: false,
            abstain_code: 'insufficient_source' as const,
          };
        }

        const chunkIds =
          arm === 'M3'
            ? []
            : [
                ...(ev?.selectedRule ? [ev.selectedRule.chunk_id] : []),
                ...(ev?.selectedExample ? [ev.selectedExample.chunk_id] : []),
              ];
        const hasExample = Boolean(ev?.selectedExample);

        // Deterministic calibration across M3 (no rules), M4a (rules), M4b (rules + approved examples).
        let score: number;
        if (isMissing) {
          score = arm === 'M3' ? 72 : arm === 'M4a' ? 62 : hasExample ? 58 : 61;
        } else if (isParaphrase) {
          score = arm === 'M3' ? 74 : arm === 'M4a' ? 80 : hasExample ? 82 : 81;
        } else {
          score = arm === 'M3' ? 81 : arm === 'M4a' ? 85 : 86;
        }
        score = Math.max(0, Math.min(100, score + slotOffset));

        const missingEvidence = isMissing && criterion === 'task_achievement';
        return {
          task_id: task.id,
          criterion,
          score,
          sentence_ids: missingEvidence ? [] : task.sentences.length >= 2 ? [1, 2] : [1],
          chunk_ids: chunkIds,
          evidence_kind: missingEvidence ? ('missing_requirement' as const) : ('cited' as const),
          full_text_checked: true,
          reason: missingEvidence
            ? 'Rà toàn văn: chưa có đầy đủ yêu cầu đề bài.'
            : 'Đánh giá dựa trên các câu trích và hướng dẫn chấm hiệu lực.',
          sufficient_evidence: true,
          abstain_code: null,
        };
      });
    });

    return {
      model,
      promptVersion: RAG_PROMPT_VERSION,
      ratings,
      latencyMs: baseLatency + (slot === 'A' ? 2 : 5),
      tokens: baseTokens,
    };
  };
}

function buildSubmissionForCase(
  item: BenchmarkCase,
  rubricVersion: string,
  snapshotId: string,
): ReplaySubmissionInput {
  const companionTask =
    item.taskId === 'task1'
      ? {
          id: 'task2' as const,
          task_type: 'workplace_proposal' as const,
          prompt_en:
            'Propose one schedule change, state its reason, and specify the next step clearly.',
          requirement_tags: ['state_change', 'give_reason', 'next_step'],
          draft:
            'We should move the weekly sync to Wednesday morning because metrics arrive Tuesday night. As the next step, I will share the updated calendar invite.',
        }
      : {
          id: 'task1' as const,
          task_type: 'email_confirmation' as const,
          prompt_en:
            'Confirm both the meeting day and the exact time in a concise workplace email.',
          requirement_tags: ['confirm_day', 'confirm_time', 'workplace_email'],
          draft:
            'Hello team, I can join the client review on Thursday at 2:00 PM. Please send the room link before noon.',
        };

  const targetTask = {
    id: item.taskId,
    task_type: item.taskType,
    prompt_en: item.promptEn,
    requirement_tags: item.requirementTags,
    draft: item.draft,
  };

  return {
    attempt_id: `55555555-5555-4555-8555-${item.caseId.replace(/[^0-9]/gu, '').padStart(12, '0')}`,
    rubric_version: rubricVersion,
    snapshot_id: snapshotId,
    locale: 'en',
    tasks: item.taskId === 'task1' ? [targetTask, companionTask] : [companionTask, targetTask],
  };
}

export async function runPairedRagBenchmark(params: {
  cases: readonly BenchmarkCase[];
  candidates: readonly RagSourceChunk[];
  auth: RagRetrievalAuthContext;
  rubricVersion: string;
  snapshotId: string;
  arms?: readonly RagArm[];
  models?: readonly [string, string];
  adapter?: ReplayAdapter;
  checkOrderSwap?: boolean;
}): Promise<PairedBenchmarkOutput> {
  const arms = params.arms ?? (['M3', 'M4a', 'M4b'] as const);
  const models = params.models ?? RAG_MODELS;
  const adapter = params.adapter ?? createDeterministicBenchmarkAdapter();
  const checkOrderSwap = params.checkOrderSwap ?? true;

  const datasetHash = createHash('sha256')
    .update(
      JSON.stringify(
        params.cases.map((c) => ({
          caseId: c.caseId,
          groupId: c.groupId,
          taskId: c.taskId,
          criterion: c.criterion,
          scenario: c.scenario,
          referenceScore: c.referenceScore,
        })),
      ),
    )
    .digest('hex');

  const isEligibleChunk = (c: RagSourceChunk) =>
    c.scope_id === params.auth.scope_id &&
    c.allow_external &&
    c.revoked_at === null &&
    (c.status === 'active' || c.status === 'approved') &&
    !c.prompt_injection_flagged &&
    !hasPromptInjectionSignal(c.body);

  const manifestHash = createHash('sha256')
    .update(
      JSON.stringify(
        [...params.candidates]
          .filter(isEligibleChunk)
          .sort((a, b) => a.chunk_id.localeCompare(b.chunk_id))
          .map((c) => `${c.source_key}:v${c.version}:${c.chunk_id}`),
      ),
    )
    .digest('hex');

  const retrieval = measureRetrievalMetrics(
    params.cases,
    params.candidates,
    params.auth,
    params.rubricVersion,
  );

  const allRows: BenchmarkCsvRow[] = [];
  const rowsByArm = new Map<RagArm, BenchmarkCsvRow[]>();
  const actualModels = new Set<string>();
  let unauthorizedCitationFound = false;

  async function runArmPass(
    arm: RagArm,
    corpusOverride?: readonly RagSourceChunk[],
  ): Promise<BenchmarkCsvRow[]> {
    const baseCorpus = corpusOverride ?? params.candidates;
    const armRows: BenchmarkCsvRow[] = [];

    for (const item of params.cases) {
      const submission = buildSubmissionForCase(item, params.rubricVersion, params.snapshotId);
      const caseCorpus =
        item.scenario === 'insufficient_source'
          ? baseCorpus.filter(
              (c) =>
                !(
                  c.kind === 'rule' &&
                  c.task_type === item.taskType &&
                  c.criterion === item.criterion
                ),
            )
          : baseCorpus;

      const result = await replayAssessmentRag({
        arm,
        submission,
        candidates: caseCorpus,
        auth: params.auth,
        send: adapter,
        models,
      });

      for (const slot of result.slots) {
        actualModels.add(slot.actualModel);
        const match = slot.ratings.find(
          (r) => r.task_id === item.taskId && r.criterion === item.criterion,
        );
        if (!match) continue;

        const hasBadCitation = match.citations.some(
          (cit) => cit.source_key === 'S2' || cit.source_key === 'S3' || cit.source_key === 'S4',
        );
        if (hasBadCitation) unauthorizedCitationFound = true;

        const supportOk =
          !hasBadCitation &&
          (match.score === null
            ? match.abstain_code !== null
            : arm === 'M3'
              ? match.evidence_kind === 'missing_requirement' || match.quotes.length > 0
              : match.citations.some((c) => c.kind === 'rule') &&
                (match.evidence_kind === 'missing_requirement' || match.quotes.length > 0));

        armRows.push({
          case_id: item.caseId,
          group_id: item.groupId,
          arm,
          model: slot.actualModel,
          task: item.taskId,
          criterion: item.criterion,
          reference: item.referenceScore,
          predicted: match.score,
          abstain_code: match.abstain_code,
          support_ok: supportOk,
          latency_ms: slot.latencyMs,
          tokens: slot.tokens,
          snapshot_id: params.snapshotId,
        });
      }
    }

    return armRows;
  }

  for (const arm of arms) {
    const armRows = await runArmPass(arm);
    rowsByArm.set(arm, armRows);
    allRows.push(...armRows);
  }

  const armSummaries: Partial<Record<RagArm, BenchmarkArmMetrics>> = {};
  for (const arm of arms) {
    const armRows = rowsByArm.get(arm) ?? [];
    armSummaries[arm] = summarizeArm(arm, armRows);
  }

  // Compute paired deltas on the exact common set of scored (case_id, model) keys.
  const indexRows = (rows: readonly BenchmarkCsvRow[]) => {
    const map = new Map<string, BenchmarkCsvRow>();
    for (const r of rows) {
      if (r.reference !== null && r.predicted !== null) {
        map.set(`${r.case_id}|${r.model}`, r);
      }
    }
    return map;
  };
  const m3Map = indexRows(rowsByArm.get('M3') ?? []);
  const m4aMap = indexRows(rowsByArm.get('M4a') ?? []);
  const m4bMap = indexRows(rowsByArm.get('M4b') ?? []);

  const commonKeys = [...m3Map.keys()].filter((k) => m4aMap.has(k) && m4bMap.has(k));
  const maeOnKeys = (map: ReadonlyMap<string, BenchmarkCsvRow>, keys: readonly string[]) => {
    if (keys.length === 0) return null;
    const sum = keys.reduce((acc, k) => {
      const r = map.get(k);
      if (!r || r.reference === null || r.predicted === null) return acc;
      return acc + Math.abs(r.predicted - r.reference);
    }, 0);
    return sum / keys.length;
  };
  const commonM3Mae = maeOnKeys(m3Map, commonKeys);
  const commonM4aMae = maeOnKeys(m4aMap, commonKeys);
  const commonM4bMae = maeOnKeys(m4bMap, commonKeys);

  const m4aVsM3Delta =
    commonM4aMae !== null && commonM3Mae !== null ? round4(commonM4aMae - commonM3Mae) : null;
  const m4bVsM4aDelta =
    commonM4bMae !== null && commonM4aMae !== null ? round4(commonM4bMae - commonM4aMae) : null;
  const m4bVsM3Delta =
    commonM4bMae !== null && commonM3Mae !== null ? round4(commonM4bMae - commonM3Mae) : null;

  // Example-order swap check (Section 7.7: swap candidate order of approved examples and check score stability).
  let orderSwapChecked = false;
  let orderSwapCompared = 0;
  let orderSwapMean: number | null = null;
  let orderSwapMax: number | null = null;

  if (checkOrderSwap && arms.includes('M4b')) {
    const approvedExamples = params.candidates.filter(
      (c) => c.kind === 'example' && isEligibleChunk(c),
    );
    if (approvedExamples.length >= 2) {
      orderSwapChecked = true;
      const reversedExamples = [...approvedExamples].reverse().map((ex, idx) => ({
        ...ex,
        priority: approvedExamples.length * 10 - idx,
      }));
      const nonApprovedExamples = params.candidates.filter(
        (c) => !approvedExamples.some((ex) => ex.chunk_id === c.chunk_id),
      );
      const swappedRows = await runArmPass('M4b', [...nonApprovedExamples, ...reversedExamples]);
      const swappedMap = indexRows(swappedRows);
      const deltas: number[] = [];
      for (const [k, orig] of m4bMap.entries()) {
        const alt = swappedMap.get(k);
        if (!alt || orig.predicted === null || alt.predicted === null) continue;
        deltas.push(Math.abs(orig.predicted - alt.predicted));
      }
      orderSwapCompared = deltas.length;
      if (deltas.length > 0) {
        orderSwapMean = round4(deltas.reduce((s, d) => s + d, 0) / deltas.length);
        orderSwapMax = Math.max(...deltas);
      }
    }
  }

  const rulesCount = params.candidates.filter(
    (c) => c.kind === 'rule' && isEligibleChunk(c),
  ).length;
  const approvedExamplesCount = params.candidates.filter(
    (c) => c.kind === 'example' && isEligibleChunk(c),
  ).length;

  const retrievalHitOk = retrieval.hitAt3Rate >= 0.9;
  const unanswerableAbstainOk = retrieval.unanswerableAbstainRate === 1;
  const zeroUnauthorized = !unauthorizedCitationFound && allRows.every((r) => r.support_ok);
  const m4aBeatsOrMatchesM3 = m4aVsM3Delta === null ? true : m4aVsM3Delta <= 0;
  const m4bBeatsOrMatchesM4a = m4bVsM4aDelta === null ? true : m4bVsM4aDelta <= 0;
  const orderSwapStable = !orderSwapChecked || (orderSwapMax ?? 0) <= 5;

  const baseSummary = {
    generated_at: new Date().toISOString(),
    rubric_version: params.rubricVersion,
    prompt_version: RAG_PROMPT_VERSION,
    snapshot_id: params.snapshotId,
    manifest_hash: manifestHash,
    dataset_hash: datasetHash,
    actual_models: [...actualModels].sort(),
    case_count: params.cases.length,
    writer_cluster_count: new Set(params.cases.map((c) => c.groupId)).size,
    source_counts: {
      rules: rulesCount,
      approved_examples: approvedExamplesCount,
      excluded_or_adversarial: params.candidates.length - rulesCount - approvedExamplesCount,
    },
    retrieval,
    arms: armSummaries,
    paired_deltas: {
      common_scored_count: commonKeys.length,
      m4a_vs_m3_mae_delta: m4aVsM3Delta,
      m4b_vs_m4a_mae_delta: m4bVsM4aDelta,
      m4b_vs_m3_mae_delta: m4bVsM3Delta,
    },
    example_order_swap: {
      checked: orderSwapChecked,
      compared_rows: orderSwapCompared,
      mean_abs_delta: orderSwapMean,
      max_abs_delta: orderSwapMax,
    },
    qa_gate: {
      retrieval_hit_at_3_ok: retrievalHitOk,
      unanswerable_abstain_ok: unanswerableAbstainOk,
      zero_unauthorized_citations: zeroUnauthorized,
      m4a_beats_or_matches_m3: m4aBeatsOrMatchesM3,
      m4b_beats_or_matches_m4a: m4bBeatsOrMatchesM4a,
      order_swap_stable: orderSwapStable,
      overall_passed:
        retrievalHitOk &&
        unanswerableAbstainOk &&
        zeroUnauthorized &&
        m4aBeatsOrMatchesM3 &&
        m4bBeatsOrMatchesM4a &&
        orderSwapStable,
      auto_flag_flip: false as const,
    },
  };

  const reportHash = createHash('sha256')
    .update(JSON.stringify({ ...baseSummary, generated_at: 'stable' }))
    .digest('hex');

  return {
    rows: allRows,
    csv: benchmarkRowsToCsv(allRows),
    summary: { ...baseSummary, report_hash: reportHash },
  };
}
