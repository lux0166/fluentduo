import { useEffect } from 'react';
import { request, type Input, type Output } from './api';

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

export function loadFirstConversation(signal?: AbortSignal) {
  return request<Availability>(firstConversationApi, signal ? { signal } : {});
}
