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

type Contract = '/api/v1/student/first-conversation';
type Availability = Output<Contract>;
export type FirstConversationSession = Extract<Availability, { available: true }>;
export type FirstConversationUpdate = Input<Contract, 'patch'>;
export type ConversationGoal = NonNullable<FirstConversationSession['answers']['goal']>;
export type ConversationCapacity = NonNullable<FirstConversationSession['answers']['capacity']>;
export type ConversationDeadline = NonNullable<FirstConversationSession['answers']['deadline']>;
export type ConversationBarrier = NonNullable<FirstConversationSession['answers']['barrier']>;
export type ConversationScenario = NonNullable<
  FirstConversationSession['answers']['scenario_choice']
>;
export type ConversationGuidance = NonNullable<FirstConversationSession['guidance']>;

export function loadFirstConversation(signal?: AbortSignal) {
  return request<Availability>(firstConversationApi, signal ? { signal } : {});
}
