import { useEffect, useRef } from 'react';
import { registerSessionCacheClearer, request, type Input, type Output } from './api';

export const firstConversationPath = '/student/bat-dau';
export const firstConversationApi = '/student/first-conversation';
export const firstConversationAssessmentPath = firstConversationPath + '/danh-gia';
export const firstConversationAssessmentApi = firstConversationApi + '/assessment';

type AssessmentContract = '/api/v1/student/first-conversation/assessment';
export type QuickCheckView = Output<AssessmentContract>;
export type QuickCheckUpdate = Input<AssessmentContract, 'patch'>;

export function loadQuickCheck(signal: AbortSignal) {
  return request<QuickCheckView>(firstConversationAssessmentApi, { signal });
}

export function useAssessmentPolling(
  pending: boolean,
  refreshing: boolean,
  reload: () => void,
  attempt?: string,
) {
  const budget = useRef({ attempt, remaining: 12 });
  useEffect(() => {
    if (!pending || attempt !== budget.current.attempt) budget.current = { attempt, remaining: 12 };
    if (!pending || refreshing) return;
    let timer: number | undefined;
    function schedule() {
      window.clearTimeout(timer);
      if (document.visibilityState === 'visible' && (!attempt || budget.current.remaining > 0))
        // Keep the 12-read cap, spreading later reads across the worker's first retry.
        timer = window.setTimeout(
          () => {
            if (document.visibilityState !== 'visible') return;
            if (attempt) budget.current.remaining--;
            reload();
          },
          !attempt || budget.current.remaining > 8
            ? 2_500
            : budget.current.remaining > 4
              ? 10_000
              : 20_000,
        );
    }
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [pending, refreshing, reload, attempt]);
}

type Contract = '/api/v1/student/first-conversation';
type Availability = Output<Contract>;
export type FirstConversationSession = Extract<Availability, { available: true }>;
export type FirstConversationUpdate = Input<Contract, 'patch'>;
export type AssessmentModeChoice = FirstConversationSession['assessment_mode'];
export type AiProfileSummary = NonNullable<FirstConversationSession['ai_profile_summary']>;
export type ConversationGoal = NonNullable<FirstConversationSession['answers']['goal']>;
export type ConversationCapacity = NonNullable<FirstConversationSession['answers']['capacity']>;
export type ConversationDeadline = NonNullable<FirstConversationSession['answers']['deadline']>;
export type ConversationBarrier = NonNullable<FirstConversationSession['answers']['barrier']>;
export type ConversationScenario = NonNullable<
  FirstConversationSession['answers']['scenario_choice']
>;
export type ConversationGuidance = NonNullable<FirstConversationSession['guidance']>;

export type StudentGateInput = {
  step: FirstConversationSession['step'];
  assessment_enabled: boolean;
  assessment_revision: number;
  assessment_mode?: AssessmentModeChoice | undefined;
  assessment_satisfied?: boolean | undefined;
};

export function isAssessmentSatisfied(
  session: Pick<
    StudentGateInput,
    'assessment_revision' | 'assessment_mode' | 'assessment_satisfied'
  >,
): boolean {
  return (
    session.assessment_satisfied === true ||
    session.assessment_revision > 0 ||
    session.assessment_mode === 'policy_skip'
  );
}

export type PortraitAssessmentViewState = 'completed' | 'select_mode' | 'disabled';

export function resolvePortraitAssessmentViewState(
  session: Pick<
    StudentGateInput,
    'assessment_enabled' | 'assessment_revision' | 'assessment_mode' | 'assessment_satisfied'
  >,
): PortraitAssessmentViewState {
  if (!session.assessment_enabled) return 'disabled';
  return isAssessmentSatisfied(session) ? 'completed' : 'select_mode';
}

export function resolveStudentGateDestination(session: StudentGateInput): string | null {
  const needsAssessment = session.assessment_enabled && !isAssessmentSatisfied(session);
  if (needsAssessment) {
    const interviewDone =
      session.step === 'portrait' || session.step === 'proposal' || session.step === 'completed';
    return interviewDone ? firstConversationAssessmentPath : firstConversationPath;
  }
  if (session.step !== 'completed') {
    return firstConversationPath;
  }
  return null;
}

export type QuickCheckPhase = 'gateway' | 'ai_active' | 'active' | 'listening' | 'results';
export type QuickCheckSaveSyncState = 'idle' | 'saving' | 'saved' | 'error';

export interface QuickCheckStatusPillInput {
  phase: QuickCheckPhase;
  hasSession: boolean;
  busy: boolean;
  generatingAi: boolean;
  saveState: QuickCheckSaveSyncState;
  dirty: boolean;
}

export interface QuickCheckStatusPill {
  state: QuickCheckSaveSyncState;
  text: string;
}

export function resolveQuickCheckStatusPill(
  input: QuickCheckStatusPillInput,
): QuickCheckStatusPill {
  if (!input.hasSession || input.phase === 'gateway') {
    if (input.generatingAi) {
      return { state: 'saving', text: 'Đang chuẩn bị đề…' };
    }
    if (input.busy) {
      return { state: 'saving', text: 'Đang mở bài…' };
    }
    return { state: 'idle', text: 'Sẵn sàng' };
  }
  if (input.phase === 'results') {
    if (input.busy || input.saveState === 'saving') {
      return { state: 'saving', text: 'Đang lưu…' };
    }
    return { state: 'saved', text: 'Đã nộp bài' };
  }
  if (input.busy || input.saveState === 'saving') {
    return { state: 'saving', text: 'Đang lưu…' };
  }
  if (input.saveState === 'error') {
    return { state: 'error', text: 'Chưa lưu được. Bài làm của bạn vẫn còn ở đây.' };
  }
  if (!input.dirty && input.saveState === 'saved') {
    return { state: 'saved', text: 'Đã lưu tiến độ' };
  }
  if (input.dirty) {
    return { state: 'idle', text: 'Chưa lưu thay đổi' };
  }
  return { state: 'idle', text: 'Sẵn sàng' };
}

export type ListeningDraftAnswers = NonNullable<QuickCheckView['session']>['listening_answers'];

export interface ListeningAutoSaveQueueOptions {
  initialVersion: number;
  debounceMs?: number;
  save: (version: number, answers: ListeningDraftAnswers) => Promise<void>;
  refetchOnConflict?: () => Promise<{ version: number; answers: ListeningDraftAnswers }>;
  onMerged?: (merged: ListeningDraftAnswers) => void;
  onStateChange?: (state: QuickCheckSaveSyncState, dirty: boolean, error?: unknown) => void;
}

export interface ListeningAutoSaveQueue {
  enqueue: (answers: ListeningDraftAnswers) => void;
  flushNow: (forceAnswers?: ListeningDraftAnswers) => Promise<void>;
  cancelPending: () => void;
  getVersion: () => number;
  setVersion: (version: number) => void;
  isDirty: () => boolean;
  isFlushing: () => boolean;
}

function isVersionConflictLike(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { status?: unknown; code?: unknown };
  return candidate.status === 409 && candidate.code === 'VERSION_CONFLICT';
}

export function createListeningAutoSaveQueue(
  options: ListeningAutoSaveQueueOptions,
): ListeningAutoSaveQueue {
  const debounceMs = options.debounceMs ?? 400;
  let version = options.initialVersion;
  let pendingAnswers: ListeningDraftAnswers | null = null;
  let latestEnqueuedSeq = 0;
  let lastSavedSeq = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: Promise<void> | null = null;

  function isDirty(): boolean {
    return latestEnqueuedSeq > lastSavedSeq || pendingAnswers !== null;
  }

  function clearTimer() {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  async function runLoop(): Promise<void> {
    while (pendingAnswers !== null) {
      const answersToSave = { ...pendingAnswers };
      const seqAtStart = latestEnqueuedSeq;
      pendingAnswers = null;
      options.onStateChange?.('saving', true);

      try {
        await options.save(version, answersToSave);
        version += 1;
        lastSavedSeq = Math.max(lastSavedSeq, seqAtStart);
        if (pendingAnswers === null && latestEnqueuedSeq === lastSavedSeq) {
          options.onStateChange?.('saved', false);
        }
      } catch (error) {
        if (isVersionConflictLike(error) && options.refetchOnConflict) {
          try {
            const remote = await options.refetchOnConflict();
            version = remote.version;
            const merged: ListeningDraftAnswers = {
              ...remote.answers,
              ...answersToSave,
              ...(pendingAnswers ?? {}),
            };
            options.onMerged?.(merged);
            pendingAnswers = merged;
            continue;
          } catch (refetchError) {
            pendingAnswers = { ...answersToSave, ...(pendingAnswers ?? {}) };
            options.onStateChange?.('error', true, refetchError);
            return;
          }
        }
        pendingAnswers = { ...answersToSave, ...(pendingAnswers ?? {}) };
        options.onStateChange?.('error', true, error);
        return;
      }
    }
  }

  function startFlush(): Promise<void> {
    if (inFlight) return inFlight;
    const promise = runLoop().finally(() => {
      if (inFlight === promise) {
        inFlight = null;
      }
    });
    inFlight = promise;
    return promise;
  }

  return {
    enqueue(answers) {
      pendingAnswers = { ...answers };
      latestEnqueuedSeq += 1;
      options.onStateChange?.('saving', true);
      clearTimer();
      timer = setTimeout(() => {
        timer = undefined;
        void startFlush();
      }, debounceMs);
    },
    async flushNow(forceAnswers) {
      clearTimer();
      if (forceAnswers !== undefined) {
        pendingAnswers = { ...forceAnswers };
        latestEnqueuedSeq += 1;
      }
      if (pendingAnswers === null && !inFlight) return;
      await startFlush();
      // If another edit arrived just as runLoop finished, drain it too.
      if (pendingAnswers !== null) {
        await startFlush();
      }
    },
    cancelPending() {
      clearTimer();
    },
    getVersion() {
      return version;
    },
    setVersion(nextVersion) {
      version = nextVersion;
    },
    isDirty,
    isFlushing() {
      return inFlight !== null;
    },
  };
}

export function formatOnboardingAccountLabel(
  displayName?: string | null,
  email?: string | null,
): string {
  const name = displayName?.trim();
  if (name) return name;
  return email?.trim() ?? '';
}

const FIRST_CONVERSATION_CACHE_TTL_MS = 2_000;
let cachedFirstConversation: { value: Availability; expiresAt: number } | undefined;
let firstConversationInFlight:
  | {
      promise: Promise<Availability>;
      controller: AbortController;
      callers: number;
      generation: number;
    }
  | undefined;
let firstConversationGeneration = 0;

export function invalidateFirstConversationCache() {
  firstConversationGeneration += 1;
  cachedFirstConversation = undefined;
  if (firstConversationInFlight) {
    firstConversationInFlight.controller.abort();
    firstConversationInFlight = undefined;
  }
}

registerSessionCacheClearer(invalidateFirstConversationCache);

export function loadFirstConversation(
  signal?: AbortSignal,
  options?: { force?: boolean },
): Promise<Availability> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  if (
    !options?.force &&
    cachedFirstConversation &&
    cachedFirstConversation.expiresAt > Date.now()
  ) {
    return Promise.resolve(cachedFirstConversation.value);
  }
  if (options?.force) {
    invalidateFirstConversationCache();
  }
  let entry = firstConversationInFlight;
  if (!entry) {
    const generation = firstConversationGeneration;
    const controller = new AbortController();
    const created = {
      controller,
      callers: 0,
      generation,
      promise: Promise.resolve<Availability>({ available: false }),
    };
    created.promise = request<Availability>(firstConversationApi, { signal: controller.signal })
      .then((value) => {
        if (firstConversationGeneration === generation) {
          cachedFirstConversation = {
            value,
            expiresAt: Date.now() + FIRST_CONVERSATION_CACHE_TTL_MS,
          };
        }
        return value;
      })
      .finally(() => {
        if (firstConversationInFlight === created) {
          firstConversationInFlight = undefined;
        }
      });
    entry = created;
    firstConversationInFlight = entry;
  }
  entry.callers += 1;
  const activeEntry = entry;
  return new Promise<Availability>((resolve, reject) => {
    let settled = false;
    const onAbort = () => {
      if (settled) return;
      settled = true;
      activeEntry.callers = Math.max(0, activeEntry.callers - 1);
      if (activeEntry.callers === 0) {
        activeEntry.controller.abort();
        if (firstConversationInFlight === activeEntry) {
          firstConversationInFlight = undefined;
        }
      }
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    activeEntry.promise.then(
      (value) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', onAbort);
        reject(error);
      },
    );
  });
}
