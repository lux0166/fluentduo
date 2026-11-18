import { AppError } from '../../shared/errors/app-error';

export const ONBOARDING_POLICIES = ['flexible', 'diagnostic_required'] as const;
export type OnboardingPolicy = (typeof ONBOARDING_POLICIES)[number];

export const ONBOARDING_STATUSES = [
  'not_applicable',
  'awaiting_diagnostic',
  'awaiting_plan',
  'ready',
] as const;
export type OnboardingStatus = (typeof ONBOARDING_STATUSES)[number];

export const LESSON_KINDS = ['diagnostic', 'regular'] as const;
export type LessonKind = (typeof LESSON_KINDS)[number];

export function deriveOnboardingStatus(input: {
  policy: OnboardingPolicy;
  hasEffectivePublishedAssessment: boolean;
  hasPublishedPlan: boolean;
  hasScheduledOrCompletedLesson: boolean;
}): OnboardingStatus {
  if (input.policy === 'flexible') return 'not_applicable';
  if (input.hasEffectivePublishedAssessment && input.hasPublishedPlan) return 'ready';
  if (input.hasScheduledOrCompletedLesson) return 'awaiting_plan';
  return 'awaiting_diagnostic';
}

export function checkOnboardingBooking(input: {
  onboardingStatus: OnboardingStatus;
  mentorId: string;
  teacherId: string;
}): LessonKind {
  if (input.onboardingStatus === 'not_applicable' || input.onboardingStatus === 'ready') {
    return 'regular';
  }
  if (input.onboardingStatus === 'awaiting_plan') {
    throw new AppError(409, 'ONBOARDING_INCOMPLETE');
  }
  if (input.teacherId !== input.mentorId) {
    throw new AppError(409, 'DIAGNOSTIC_REQUIRES_MENTOR');
  }
  return 'diagnostic';
}
