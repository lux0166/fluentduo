import { useEffect } from 'react';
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

export function useAssessmentPolling(pending: boolean, refreshing: boolean, reload: () => void) {
  useEffect(() => {
    if (!pending || refreshing) return;
    let timer: number | undefined;
    function schedule() {
      window.clearTimeout(timer);
      if (document.visibilityState === 'visible') timer = window.setTimeout(reload, 2_500);
    }
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', schedule);
    };
  }, [pending, refreshing, reload]);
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
