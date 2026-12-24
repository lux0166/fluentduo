import { countEnglishWords } from '../ai-assessment.policy';
import {
  DEFAULT_RETRIEVAL_LIMITS,
  RAG_CRITERIA,
  RAG_MODELS,
  RAG_PROMPT_VERSION,
  type RagArm,
  type RagRetrievalAuthContext,
  type RagRetrievalLimits,
  type RagSourceChunk,
  type RagTaskId,
  type ValidatedRagRating,
} from './contracts';
import {
  buildRagPromptPayload,
  splitNumberedSentences,
  type PreparedReplayTask,
  type ReplayAdapter,
  type ReplaySlotOutcome,
  type ReplaySubmissionInput,
} from './replay';
import { selectPairEvidence, type PairEvidencePlan } from './retrieve';
import { validateRating } from './validate';

export class RagDeadlineError extends Error {
  readonly code = 'TIMEOUT';
  constructor(message = 'RAG run deadline exceeded') {
    super(message);
  }
}

export class RagAuthorizationWithdrawnError extends Error {
  readonly code = 'STALE';
  constructor(message = 'Authorization or consent changed during RAG rating') {
    super(message);
  }
}

export interface RateWithRagParams {
  arm: RagArm;
  submission: ReplaySubmissionInput;
  candidates: readonly RagSourceChunk[];
  auth: RagRetrievalAuthContext;
  limits?: Partial<RagRetrievalLimits>;
  models?: readonly [string, string];
  send: ReplayAdapter;
  beforeSend: () => Promise<boolean>;
  runTimeoutMs: number;
  maxTransientRetries?: number;
}

export interface RateWithRagResult {
  status: 'complete' | 'partial' | 'stale' | 'failed';
  errorCode: string | null;
  evidencePlan: PairEvidencePlan | null;
  slots: [ReplaySlotOutcome, ReplaySlotOutcome];
  totalTokens: number;
  totalLatencyMs: number;
  estimatedCostUsd: number;
}

async function withTimeout<T>(work: () => Promise<T>, ms: number): Promise<T> {
  if (ms <= 0) throw new RagDeadlineError();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new RagDeadlineError()), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function buildAbstainSlot(
  slot: 'A' | 'B',
  requestedModel: string,
  actualModel: string,
  preparedTasks: readonly PreparedReplayTask[],
  sentenceMapByTask: ReadonlyMap<RagTaskId, Map<number, string>>,
  code: 'provider_error' | 'model_mismatch' | 'insufficient_source' | 'budget_exceeded',
  reason: string,
  latencyMs: number,
): ReplaySlotOutcome {
  const ratings = preparedTasks.flatMap((t) =>
    RAG_CRITERIA.map(
      (c) =>
        validateRating(
          {
            task_id: t.id,
            criterion: c,
            score: null,
            sentence_ids: [],
            chunk_ids: [],
            evidence_kind: 'abstain',
            full_text_checked: true,
            reason,
            sufficient_evidence: false,
            abstain_code: code,
          },
          sentenceMapByTask.get(t.id) ?? new Map<number, string>(),
          new Map(),
          c,
          t.id,
          { allowNoChunks: true },
        ).rating,
    ),
  );
  return {
    slot,
    requestedModel,
    actualModel,
    status: 'failed',
    task1Score: null,
    task2Score: null,
    overallScore: null,
    ratings,
    rejectedReasons: [code],
    latencyMs,
    tokens: 0,
  };
}

function computeTaskMean(ratings: readonly ValidatedRagRating[], taskId: RagTaskId): number | null {
  const subset = ratings.filter((r) => r.task_id === taskId);
  if (subset.length !== RAG_CRITERIA.length) return null;
  if (subset.some((r) => r.score === null)) return null;
  return Math.round(subset.reduce((sum, r) => sum + (r.score ?? 0), 0) / subset.length);
}

export async function rateSubmissionWithRag(params: RateWithRagParams): Promise<RateWithRagResult> {
  const startedAt = Date.now();
  const deadline = startedAt + params.runTimeoutMs;
  const pairModels = params.models ?? RAG_MODELS;
  const maxRetries = Math.min(1, Math.max(0, params.maxTransientRetries ?? 1));

  const preparedTasks: PreparedReplayTask[] = params.submission.tasks.map((t) => ({
    id: t.id,
    task_type: t.task_type,
    prompt_en: t.prompt_en,
    requirement_tags: [...t.requirement_tags],
    sentences: splitNumberedSentences(t.draft),
  }));

  const sentenceMapByTask = new Map<RagTaskId, Map<number, string>>();
  for (const task of preparedTasks) {
    sentenceMapByTask.set(task.id, new Map(task.sentences.map((s) => [s.id, s.text])));
  }

  // Enforce the same >= 15 words minimum per task as reviewWriting().
  const tooShort = params.submission.tasks.some((t) => countEnglishWords(t.draft) < 15);
  if (tooShort) {
    const slotA = buildAbstainSlot(
      'A',
      pairModels[0],
      pairModels[0],
      preparedTasks,
      sentenceMapByTask,
      'insufficient_source',
      'Bài viết chưa đủ tối thiểu 15 từ để chấm độc lập.',
      0,
    );
    const slotB = buildAbstainSlot(
      'B',
      pairModels[1],
      pairModels[1],
      preparedTasks,
      sentenceMapByTask,
      'insufficient_source',
      'Bài viết chưa đủ tối thiểu 15 từ để chấm độc lập.',
      0,
    );
    return {
      status: 'partial',
      errorCode: 'SHORT_DRAFT',
      evidencePlan: null,
      slots: [slotA, slotB],
      totalTokens: 0,
      totalLatencyMs: Date.now() - startedAt,
      estimatedCostUsd: 0,
    };
  }

  const effectiveLimits: RagRetrievalLimits = {
    ...DEFAULT_RETRIEVAL_LIMITS,
    ...params.limits,
    includeExamples: params.arm === 'M4b',
  };

  const evidencePlan =
    params.arm === 'M3'
      ? null
      : selectPairEvidence(params.submission, params.candidates, params.auth, effectiveLimits);

  if (evidencePlan?.budgetExceeded) {
    const slotA = buildAbstainSlot(
      'A',
      pairModels[0],
      pairModels[0],
      preparedTasks,
      sentenceMapByTask,
      'budget_exceeded',
      'Vượt ngân sách token tài liệu bắt buộc.',
      Date.now() - startedAt,
    );
    const slotB = buildAbstainSlot(
      'B',
      pairModels[1],
      pairModels[1],
      preparedTasks,
      sentenceMapByTask,
      'budget_exceeded',
      'Vượt ngân sách token tài liệu bắt buộc.',
      Date.now() - startedAt,
    );
    return {
      status: 'failed',
      errorCode: 'BUDGET_EXCEEDED',
      evidencePlan,
      slots: [slotA, slotB],
      totalTokens: 0,
      totalLatencyMs: Date.now() - startedAt,
      estimatedCostUsd: 0,
    };
  }

  const prompt = buildRagPromptPayload(params.arm, preparedTasks, evidencePlan);

  const allowedChunksByPair = new Map<string, Map<string, RagSourceChunk>>();
  if (evidencePlan) {
    for (const [pairKey, sel] of Object.entries(evidencePlan.byPair)) {
      const map = new Map<string, RagSourceChunk>();
      if (sel.selectedRule) map.set(sel.selectedRule.chunk_id, sel.selectedRule);
      if (sel.selectedExample) map.set(sel.selectedExample.chunk_id, sel.selectedExample);
      allowedChunksByPair.set(pairKey, map);
    }
  }

  let withdrawn = false;
  let timedOut = false;

  async function executeSlot(slot: 'A' | 'B', requestedModel: string): Promise<ReplaySlotOutcome> {
    const slotStart = Date.now();
    let attempts = 0;

    while (attempts <= maxRetries) {
      attempts += 1;
      const stillAuthorized = await params.beforeSend();
      if (!stillAuthorized) {
        withdrawn = true;
        throw new RagAuthorizationWithdrawnError();
      }
      const remainingMs = deadline - Date.now();
      if (remainingMs <= 0) {
        timedOut = true;
        return buildAbstainSlot(
          slot,
          requestedModel,
          requestedModel,
          preparedTasks,
          sentenceMapByTask,
          'provider_error',
          'Hết thời gian chờ chấm thử.',
          Date.now() - slotStart,
        );
      }

      try {
        const reply = await withTimeout(
          () =>
            params.send({
              arm: params.arm,
              slot,
              model: requestedModel,
              prompt,
              tasks: preparedTasks,
              evidenceByPair: evidencePlan?.byPair ?? {},
            }),
          remainingMs,
        );
        const latencyMs = reply.latencyMs ?? Date.now() - slotStart;
        const tokens = reply.tokens ?? 0;

        if (!reply.model || reply.model.trim() === '') {
          return buildAbstainSlot(
            slot,
            requestedModel,
            requestedModel,
            preparedTasks,
            sentenceMapByTask,
            'model_mismatch',
            'Thiếu định danh mô hình thực tế.',
            latencyMs,
          );
        }

        const validated: ValidatedRagRating[] = [];
        const rejectedReasons: string[] = [];

        for (const task of preparedTasks) {
          const sMap = sentenceMapByTask.get(task.id) ?? new Map<number, string>();
          for (const criterion of RAG_CRITERIA) {
            const pairKey = `${task.id}:${criterion}`;
            const sel = evidencePlan?.byPair[pairKey];
            if (params.arm !== 'M3' && (!sel || sel.status !== 'ok')) {
              const code =
                sel?.status === 'conflicting_rules' ? 'conflicting_rules' : 'insufficient_source';
              validated.push(
                validateRating(
                  {
                    task_id: task.id,
                    criterion,
                    score: null,
                    sentence_ids: [],
                    chunk_ids: [],
                    evidence_kind: 'abstain',
                    full_text_checked: true,
                    reason:
                      code === 'conflicting_rules'
                        ? 'Quy tắc chấm xung đột.'
                        : 'Thiếu hướng dẫn chấm bắt buộc.',
                    sufficient_evidence: false,
                    abstain_code: code,
                  },
                  sMap,
                  new Map(),
                  criterion,
                  task.id,
                  { allowNoChunks: true },
                ).rating,
              );
              continue;
            }
            const rawMatch = reply.ratings.find(
              (r) => r.task_id === task.id && r.criterion === criterion,
            );
            const checked = validateRating(
              rawMatch,
              sMap,
              allowedChunksByPair.get(pairKey) ?? new Map(),
              criterion,
              task.id,
              { allowNoChunks: params.arm === 'M3' },
            );
            validated.push(checked.rating);
            if (!checked.ok) {
              rejectedReasons.push(...checked.rejectedReasons.map((r) => `${pairKey}: ${r}`));
            }
          }
        }

        const task1Score = computeTaskMean(validated, 'task1');
        const task2Score = computeTaskMean(validated, 'task2');
        const overallScore =
          task1Score !== null && task2Score !== null
            ? Math.round(task1Score * 0.4 + task2Score * 0.6)
            : null;
        const anyScored = validated.some((r) => r.score !== null);
        const allScored = validated.every((r) => r.score !== null);

        return {
          slot,
          requestedModel,
          actualModel: reply.model,
          status: allScored ? 'complete' : anyScored ? 'partial' : 'failed',
          task1Score,
          task2Score,
          overallScore,
          ratings: validated,
          rejectedReasons,
          latencyMs,
          tokens,
        };
      } catch (err) {
        if (err instanceof RagAuthorizationWithdrawnError) {
          withdrawn = true;
          throw err;
        }
        if (err instanceof RagDeadlineError) {
          timedOut = true;
          return buildAbstainSlot(
            slot,
            requestedModel,
            requestedModel,
            preparedTasks,
            sentenceMapByTask,
            'provider_error',
            'Hết thời gian chờ chấm thử.',
            Date.now() - slotStart,
          );
        }
        // Single bounded retry for transient errors only while budget remains.
        if (attempts <= maxRetries && deadline - Date.now() > 250) {
          continue;
        }
        return buildAbstainSlot(
          slot,
          requestedModel,
          requestedModel,
          preparedTasks,
          sentenceMapByTask,
          'provider_error',
          'Không nhận được phản hồi hợp lệ từ mô hình chấm thử.',
          Date.now() - slotStart,
        );
      }
    }

    return buildAbstainSlot(
      slot,
      requestedModel,
      requestedModel,
      preparedTasks,
      sentenceMapByTask,
      'provider_error',
      'Hết số lần thử lại cho phép.',
      Date.now() - slotStart,
    );
  }

  let slotA: ReplaySlotOutcome;
  let slotB: ReplaySlotOutcome;
  try {
    // Run sequentially or bounded concurrency so mid-flight withdrawal between slot A and slot B is cleanly respected.
    slotA = await executeSlot('A', pairModels[0]);
    slotB = await executeSlot('B', pairModels[1]);
  } catch (err) {
    if (err instanceof RagAuthorizationWithdrawnError || withdrawn) {
      const emptyA = buildAbstainSlot(
        'A',
        pairModels[0],
        pairModels[0],
        preparedTasks,
        sentenceMapByTask,
        'provider_error',
        'Lượt chấm đã ngừng do thay đổi quyền hoặc xác nhận.',
        Date.now() - startedAt,
      );
      const emptyB = buildAbstainSlot(
        'B',
        pairModels[1],
        pairModels[1],
        preparedTasks,
        sentenceMapByTask,
        'provider_error',
        'Lượt chấm đã ngừng do thay đổi quyền hoặc xác nhận.',
        Date.now() - startedAt,
      );
      return {
        status: 'stale',
        errorCode: 'STALE',
        evidencePlan,
        slots: [emptyA, emptyB],
        totalTokens: 0,
        totalLatencyMs: Date.now() - startedAt,
        estimatedCostUsd: 0,
      };
    }
    throw err;
  }

  const totalTokens = slotA.tokens + slotB.tokens;
  const totalLatencyMs = Date.now() - startedAt;
  // Conservative flat estimate ($0.40 / 1M tokens) solely for QA telemetry reporting.
  const estimatedCostUsd = Number(((totalTokens / 1_000_000) * 0.4).toFixed(8));

  // Never count one repeated actual model across both slots as two independent AIs.
  const sameActualModel = slotA.actualModel === slotB.actualModel;
  const status: RateWithRagResult['status'] =
    slotA.status === 'complete' && slotB.status === 'complete' && !sameActualModel
      ? 'complete'
      : slotA.status !== 'failed' || slotB.status !== 'failed'
        ? 'partial'
        : 'failed';

  const errorCode = timedOut
    ? 'TIMEOUT'
    : sameActualModel
      ? 'SINGLE_MODEL_DUPLICATE'
      : status === 'partial'
        ? 'PARTIAL_RESULT'
        : status === 'failed'
          ? 'PROVIDER_FAILED'
          : null;

  return {
    status,
    errorCode,
    evidencePlan,
    slots: [slotA, slotB],
    totalTokens,
    totalLatencyMs,
    estimatedCostUsd,
  };
}

export { RAG_PROMPT_VERSION };
