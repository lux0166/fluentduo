import type { QuickCheckView } from '../first-conversation-data';

export type DeepExamData = NonNullable<QuickCheckView['deep_exam']>;
export type DeepQuestion = DeepExamData['questions'][number];
export type DeepGroup = DeepExamData['groups'][number];
export type DeepPartMeta = DeepExamData['parts'][number];
export type DeepPartNumber = DeepQuestion['part'];
export type DeepOptionKey = DeepQuestion['options'][number]['key'];
export type DeepDiagnostic = NonNullable<
  NonNullable<QuickCheckView['session']>['diagnostic_result']
>;

export type DeepGroupLike = Pick<DeepGroup, 'group_id' | 'part'>;
export type DeepQuestionLike = Pick<DeepQuestion, 'id' | 'part' | 'group_id' | 'order_index'>;

export type NavigatorTileState =
  'current' | 'answered' | 'flagged' | 'unanswered' | 'correct' | 'wrong';

export type SaveSyncState = 'idle' | 'saving' | 'saved' | 'error';

export interface DeepSavePayload {
  responses: Record<string, DeepOptionKey>;
  flagged: string[];
}

export interface SerializedSaveQueue {
  enqueue(payload: DeepSavePayload): void;
  flushNow(overridePayload?: DeepSavePayload): Promise<void>;
  isFlushing(): boolean;
  hasPending(): boolean;
  getVersion(): number;
  setVersion(nextVersion: number): void;
  cancelPending(): void;
}

export function computePartProgress(
  questions: readonly DeepQuestionLike[],
  answers: Readonly<Record<string, DeepOptionKey | undefined>>,
): Record<DeepPartNumber, { answered: number; total: number }> {
  const result: Record<DeepPartNumber, { answered: number; total: number }> = {
    1: { answered: 0, total: 0 },
    2: { answered: 0, total: 0 },
    3: { answered: 0, total: 0 },
    4: { answered: 0, total: 0 },
    5: { answered: 0, total: 0 },
    6: { answered: 0, total: 0 },
    7: { answered: 0, total: 0 },
  };
  for (const q of questions) {
    result[q.part].total += 1;
    if (answers[q.id]) {
      result[q.part].answered += 1;
    }
  }
  return result;
}

export function findFirstUnansweredQuestionId(
  questions: readonly DeepQuestionLike[],
  answers: Readonly<Record<string, DeepOptionKey | undefined>>,
): string | null {
  for (const q of questions) {
    if (!answers[q.id]) return q.id;
  }
  return null;
}

export function resolveAdjacentTarget(
  groups: readonly DeepGroupLike[],
  questions: readonly DeepQuestionLike[],
  activeGroupId: string,
  direction: 'prev' | 'next',
): { groupId: string; firstQuestionId: string } | null {
  const currentIdx = groups.findIndex((g) => g.group_id === activeGroupId);
  if (currentIdx < 0) return null;
  const targetIdx = direction === 'next' ? currentIdx + 1 : currentIdx - 1;
  const targetGroup = groups[targetIdx];
  if (!targetGroup) return null;
  const firstQuestion = questions.find((q) => q.group_id === targetGroup.group_id);
  if (!firstQuestion) return null;
  return {
    groupId: targetGroup.group_id,
    firstQuestionId: firstQuestion.id,
  };
}

export function resolveAdjacentQuestion(
  questions: readonly DeepQuestionLike[],
  activeQuestionId: string,
  direction: 'prev' | 'next',
): DeepQuestionLike | null {
  const currentIdx = questions.findIndex((q) => q.id === activeQuestionId);
  if (currentIdx < 0) return null;
  const targetIdx = direction === 'next' ? currentIdx + 1 : currentIdx - 1;
  return questions[targetIdx] ?? null;
}

export function classifyNavigatorTile(
  mode: 'exam' | 'review',
  questionId: string,
  activeId: string,
  answers: Readonly<Record<string, DeepOptionKey | undefined>>,
  flagged: ReadonlySet<string>,
  reviewMap: ReadonlyMap<string, boolean>,
): NavigatorTileState {
  if (mode === 'review') {
    return reviewMap.get(questionId) === true ? 'correct' : 'wrong';
  }
  if (questionId === activeId) return 'current';
  if (flagged.has(questionId)) return 'flagged';
  if (answers[questionId]) return 'answered';
  return 'unanswered';
}

const MAX_SUBMITTED_ELAPSED_SECONDS = 7200;

export function questionAnchorId(questionId: string): string {
  return `deep-q-${questionId}`;
}

export function computeInitialElapsedSeconds(
  startedAt: string | null | undefined,
  nowMs: number = Date.now(),
): number {
  if (!startedAt) return 0;
  const startedMs = Date.parse(startedAt);
  if (!Number.isFinite(startedMs)) return 0;
  const diff = Math.floor((nowMs - startedMs) / 1000);
  // Resuming a saved exam more than 2 hours later (e.g., next day) starts a clean session timer
  // rather than displaying 1440:00 or exceeding the server's 7200s validation bound.
  if (diff < 0 || diff > MAX_SUBMITTED_ELAPSED_SECONDS) return 0;
  return diff;
}

export function clampSubmittedElapsedSeconds(elapsedSeconds: number): number {
  if (!Number.isFinite(elapsedSeconds)) return 0;
  return Math.max(0, Math.min(MAX_SUBMITTED_ELAPSED_SECONDS, Math.round(elapsedSeconds)));
}

export function isVersionConflictError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown; status?: unknown };
  if (typeof candidate.code === 'string') return candidate.code === 'VERSION_CONFLICT';
  return candidate.status === 409;
}

export function isInvalidStateError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { code?: unknown };
  return candidate.code === 'INVALID_STATE';
}

export function isAssessmentTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; code?: unknown; status?: unknown };
  if (candidate.name === 'AbortError' || candidate.name === 'TimeoutError') return true;
  if (candidate.code === 'AI_TIMEOUT' || candidate.code === 'AI_PROVIDER_TIMEOUT') return true;
  return candidate.status === 504;
}

export function mergeResponsesLocalWins(
  serverResponses: Readonly<Record<string, DeepOptionKey>>,
  localResponses: Readonly<Record<string, DeepOptionKey>>,
): Record<string, DeepOptionKey> {
  return {
    ...serverResponses,
    ...localResponses,
  };
}

export function createSerializedSaveQueue(options: {
  initialVersion: number;
  debounceMs?: number;
  save: (version: number, payload: DeepSavePayload) => Promise<void>;
  refetchOnConflict: () => Promise<{
    version: number;
    responses: Record<string, DeepOptionKey>;
    flagged?: string[];
  }>;
  onMerged?: (merged: DeepSavePayload) => void;
  onStateChange?: (state: SaveSyncState, error?: unknown) => void;
}): SerializedSaveQueue {
  const debounceMs = options.debounceMs ?? 1500;
  let version = options.initialVersion;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pendingPayload: DeepSavePayload | null = null;
  let activeDrain: Promise<void> | null = null;
  let flushing = false;

  function clonePayload(payload: DeepSavePayload): DeepSavePayload {
    return {
      responses: { ...payload.responses },
      flagged: [...payload.flagged],
    };
  }

  async function saveSingle(payload: DeepSavePayload): Promise<void> {
    try {
      await options.save(version, payload);
      version += 1;
    } catch (error) {
      if (!isVersionConflictError(error)) {
        throw error;
      }
      const server = await options.refetchOnConflict();
      version = server.version;
      const latestLocal = pendingPayload ? clonePayload(pendingPayload) : payload;
      pendingPayload = null;
      const mergedResponses = mergeResponsesLocalWins(server.responses, latestLocal.responses);
      const mergedFlagged = Array.from(
        new Set([...(server.flagged ?? []), ...latestLocal.flagged]),
      ).slice(0, 40);
      const merged: DeepSavePayload = { responses: mergedResponses, flagged: mergedFlagged };
      options.onMerged?.(merged);
      await options.save(version, merged);
      version += 1;
    }
  }

  function startDrain(): Promise<void> {
    if (activeDrain) return activeDrain;
    flushing = true;
    options.onStateChange?.('saving');
    activeDrain = (async () => {
      try {
        while (pendingPayload !== null) {
          const next = pendingPayload;
          pendingPayload = null;
          await saveSingle(next);
        }
        options.onStateChange?.('saved');
      } catch (error) {
        options.onStateChange?.('error', error);
        throw error;
      } finally {
        flushing = false;
        activeDrain = null;
      }
    })();
    return activeDrain;
  }

  function cancelPending() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  return {
    enqueue(payload) {
      pendingPayload = clonePayload(payload);
      cancelPending();
      options.onStateChange?.('saving');
      if (activeDrain) return;
      timer = setTimeout(() => {
        timer = undefined;
        void startDrain().catch(() => undefined);
      }, debounceMs);
    },

    async flushNow(overridePayload) {
      cancelPending();
      if (overridePayload) {
        pendingPayload = clonePayload(overridePayload);
      }
      while (activeDrain || pendingPayload !== null) {
        if (activeDrain) {
          await activeDrain;
        }
        if (pendingPayload !== null) {
          await startDrain();
        }
      }
    },

    isFlushing() {
      return flushing;
    },

    hasPending() {
      return flushing || pendingPayload !== null;
    },

    getVersion() {
      return version;
    },

    setVersion(nextVersion) {
      version = nextVersion;
    },

    cancelPending,
  };
}
