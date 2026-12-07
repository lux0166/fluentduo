import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  checkOnboardingBooking,
  deriveOnboardingStatus,
} from '../../apps/api/src/modules/academics/onboarding.policy';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

const fails = (code: string) => (error: unknown) =>
  error instanceof AppError && error.code === code;

test('flexible policy always derives not_applicable regardless of lessons, assessment or plan', () => {
  for (const hasEffectivePublishedAssessment of [false, true]) {
    for (const hasPublishedPlan of [false, true]) {
      for (const hasScheduledOrCompletedLesson of [false, true]) {
        assert.equal(
          deriveOnboardingStatus({
            policy: 'flexible',
            hasEffectivePublishedAssessment,
            hasPublishedPlan,
            hasScheduledOrCompletedLesson,
          }),
          'not_applicable',
        );
      }
    }
  }
});

test('diagnostic_required policy transitions across awaiting_diagnostic, awaiting_plan and ready', () => {
  assert.equal(
    deriveOnboardingStatus({
      policy: 'diagnostic_required',
      hasEffectivePublishedAssessment: false,
      hasPublishedPlan: false,
      hasScheduledOrCompletedLesson: false,
    }),
    'awaiting_diagnostic',
  );
  assert.equal(
    deriveOnboardingStatus({
      policy: 'diagnostic_required',
      hasEffectivePublishedAssessment: false,
      hasPublishedPlan: false,
      hasScheduledOrCompletedLesson: true,
    }),
    'awaiting_plan',
  );
  assert.equal(
    deriveOnboardingStatus({
      policy: 'diagnostic_required',
      hasEffectivePublishedAssessment: true,
      hasPublishedPlan: false,
      hasScheduledOrCompletedLesson: true,
    }),
    'awaiting_plan',
  );
  assert.equal(
    deriveOnboardingStatus({
      policy: 'diagnostic_required',
      hasEffectivePublishedAssessment: false,
      hasPublishedPlan: true,
      hasScheduledOrCompletedLesson: true,
    }),
    'awaiting_plan',
  );
  assert.equal(
    deriveOnboardingStatus({
      policy: 'diagnostic_required',
      hasEffectivePublishedAssessment: true,
      hasPublishedPlan: true,
      hasScheduledOrCompletedLesson: false,
    }),
    'ready',
  );
  assert.equal(
    deriveOnboardingStatus({
      policy: 'diagnostic_required',
      hasEffectivePublishedAssessment: true,
      hasPublishedPlan: true,
      hasScheduledOrCompletedLesson: true,
    }),
    'ready',
  );
  assert.equal(
    deriveOnboardingStatus({
      policy: 'diagnostic_required',
      hasEffectivePublishedAssessment: false,
      hasPublishedPlan: false,
      hasScheduledOrCompletedLesson: false,
      hasCompletedEntryAssessment: true,
    }),
    'ready',
  );
});

test('onboarding booking policy enforces mentor for diagnostic, single active diagnostic and regular once ready', () => {
  const mentorId = '11111111-1111-4111-8111-111111111111';
  const otherId = '22222222-2222-4222-8222-222222222222';

  assert.equal(
    checkOnboardingBooking({ onboardingStatus: 'not_applicable', mentorId, teacherId: otherId }),
    'regular',
  );
  assert.equal(
    checkOnboardingBooking({ onboardingStatus: 'ready', mentorId, teacherId: otherId }),
    'regular',
  );
  assert.equal(
    checkOnboardingBooking({
      onboardingStatus: 'awaiting_diagnostic',
      mentorId,
      teacherId: mentorId,
    }),
    'diagnostic',
  );
  assert.throws(
    () =>
      checkOnboardingBooking({
        onboardingStatus: 'awaiting_diagnostic',
        mentorId,
        teacherId: otherId,
      }),
    fails('DIAGNOSTIC_REQUIRES_MENTOR'),
  );
  for (const teacherId of [mentorId, otherId]) {
    assert.throws(
      () =>
        checkOnboardingBooking({
          onboardingStatus: 'awaiting_plan',
          mentorId,
          teacherId,
        }),
      fails('ONBOARDING_INCOMPLETE'),
    );
  }
});
