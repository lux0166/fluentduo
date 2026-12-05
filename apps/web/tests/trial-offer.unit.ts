import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  complimentaryTrialUnits,
  placementFromRoadmap,
  rankTeachersForPlacement,
  resolveNextPaidCourse,
  resolveTrialExhausted,
  resolveTrialJourney,
  resolveTrialJourneyForEnrollment,
  resolveTrialOffer,
  type TrialOfferCourse,
} from '../src/trial-offer';
import type { PceRoadmapResponse } from '../src/pce/pce-data';

function makeCourse(overrides: Partial<TrialOfferCourse> & { id: string }): TrialOfferCourse {
  return {
    code: 'COURSE-' + overrides.id,
    title: 'Khóa học ' + overrides.id,
    description: null,
    cefr_from: 'A2',
    cefr_to: 'B1',
    package_units: 12,
    lesson_duration_minutes: 60,
    price_vnd: 2_400_000,
    is_trial_eligible: false,
    already_enrolled: false,
    syllabus_json: [],
    ...overrides,
  };
}

test('complimentaryTrialUnits returns package_units for 0 VND courses and 1 for paid courses', () => {
  assert.equal(complimentaryTrialUnits({ price_vnd: 0, package_units: 2 }), 2);
  assert.equal(complimentaryTrialUnits({ price_vnd: 0, package_units: 8 }), 8);
  assert.equal(complimentaryTrialUnits({ price_vnd: 0, package_units: 0 }), 1);
  assert.equal(complimentaryTrialUnits({ price_vnd: 99_000, package_units: 2 }), 1);
  assert.equal(complimentaryTrialUnits({ price_vnd: 2_500_000, package_units: 12 }), 1);
});

test('resolveTrialOffer returns null when trial_used is true or no eligible unenrolled course exists', () => {
  const freeTrial = makeCourse({
    id: 'trial-free',
    title: 'Học thử 1-1',
    price_vnd: 0,
    package_units: 2,
    is_trial_eligible: true,
  });

  assert.equal(resolveTrialOffer({ items: [freeTrial], trial_used: true }, 'A2', 'career'), null);
  assert.equal(
    resolveTrialOffer(
      { items: [{ ...freeTrial, already_enrolled: true }], trial_used: false },
      'A2',
      'career',
    ),
    null,
  );
  assert.equal(
    resolveTrialOffer(
      { items: [makeCourse({ id: 'paid-only', is_trial_eligible: false })], trial_used: false },
      'A2',
      'career',
    ),
    null,
  );
});

test('resolveTrialOffer prioritizes 0 VND trial courses over paid trial courses, then recommendation score and original order', () => {
  const paidTrialBetterTitle = makeCourse({
    id: 'paid-trial',
    title: 'Business Interview A2-B1',
    price_vnd: 199_000,
    package_units: 4,
    is_trial_eligible: true,
    cefr_from: 'A2',
    cefr_to: 'B1',
  });
  const freeTrialGeneric = makeCourse({
    id: 'free-1',
    title: 'Học thử giao tiếp',
    price_vnd: 0,
    package_units: 2,
    is_trial_eligible: true,
    cefr_from: 'A1',
    cefr_to: 'B2',
  });
  const freeTrialCareer = makeCourse({
    id: 'free-2',
    title: 'Học thử Business phỏng vấn',
    price_vnd: 0,
    package_units: 3,
    is_trial_eligible: true,
    cefr_from: 'A2',
    cefr_to: 'B1',
  });

  const offer = resolveTrialOffer(
    { items: [paidTrialBetterTitle, freeTrialGeneric, freeTrialCareer], trial_used: false },
    'A2',
    'career',
  );
  assert.ok(offer);
  assert.equal(offer.course.id, 'free-2');
  assert.equal(offer.units, 3);

  // Paid trial only returns 1 unit
  const paidOnlyOffer = resolveTrialOffer(
    { items: [paidTrialBetterTitle], trial_used: false },
    'A2',
    'career',
  );
  assert.ok(paidOnlyOffer);
  assert.equal(paidOnlyOffer.course.id, 'paid-trial');
  assert.equal(paidOnlyOffer.units, 1);

  // Stable tie-break keeps original order when scores and prices are identical
  const tieA = makeCourse({
    id: 'tie-a',
    title: 'Học thử cơ bản',
    price_vnd: 0,
    package_units: 2,
    is_trial_eligible: true,
  });
  const tieB = makeCourse({
    id: 'tie-b',
    title: 'Học thử cơ bản',
    price_vnd: 0,
    package_units: 2,
    is_trial_eligible: true,
  });
  const tieOffer = resolveTrialOffer(
    { items: [tieA, tieB], trial_used: false },
    'A2',
    'communication',
  );
  assert.equal(tieOffer?.course.id, 'tie-a');
});

test('resolveTrialExhausted returns true only when trial enrollment has 0 available, 0 reserved, and consumed > 0', () => {
  assert.equal(
    resolveTrialExhausted({
      isTrialEnrollment: true,
      totals: { available: 0, reserved: 0, consumed: 2 },
    }),
    true,
  );
  assert.equal(
    resolveTrialExhausted({
      isTrialEnrollment: false,
      totals: { available: 0, reserved: 0, consumed: 2 },
    }),
    false,
  );
  assert.equal(
    resolveTrialExhausted({
      isTrialEnrollment: true,
      totals: { available: 1, reserved: 0, consumed: 1 },
    }),
    false,
  );
  assert.equal(
    resolveTrialExhausted({
      isTrialEnrollment: true,
      totals: { available: 0, reserved: 1, consumed: 1 },
    }),
    false,
  );
  assert.equal(
    resolveTrialExhausted({
      isTrialEnrollment: true,
      totals: { available: 0, reserved: 0, consumed: 0 },
    }),
    false,
  );
  assert.equal(resolveTrialExhausted({ isTrialEnrollment: true, totals: null }), false);
});

test('resolveNextPaidCourse picks highest-scoring unenrolled non-trial course with stable tie-break', () => {
  const trial = makeCourse({
    id: 'trial',
    title: 'Học thử IELTS',
    is_trial_eligible: true,
    price_vnd: 0,
    package_units: 2,
  });
  const enrolledPaid = makeCourse({
    id: 'enrolled',
    title: 'IELTS Intensive',
    is_trial_eligible: false,
    already_enrolled: true,
  });
  const commCourse = makeCourse({
    id: 'comm',
    title: 'Giao tiếp hằng ngày',
    is_trial_eligible: false,
    cefr_from: 'A1',
    cefr_to: 'A2',
  });
  const examCourse = makeCourse({
    id: 'exam',
    title: 'Luyện thi IELTS 6.5+',
    is_trial_eligible: false,
    cefr_from: 'B1',
    cefr_to: 'B2',
  });

  const next = resolveNextPaidCourse([trial, enrolledPaid, commCourse, examCourse], 'B1', 'exam');
  assert.equal(next?.id, 'exam');
  assert.equal(resolveNextPaidCourse([trial, enrolledPaid], 'B1', 'exam'), null);
});

test('rankTeachersForPlacement ranks by CEFR (+2) and goal keywords (+1 each) with stable tie-break', () => {
  const tGeneral = {
    id: 't1',
    display_name: 'GV Chung',
    headline: 'Giáo viên nhiệt tình',
    specialties: 'Ngữ pháp cơ bản',
    bio: 'Kinh nghiệm 3 năm',
  };
  const tGoalOnly = {
    id: 't2',
    display_name: 'GV Công việc',
    headline: 'Business English',
    specialties: 'Phỏng vấn công việc',
    bio: '',
  };
  const tCefrAndGoal = {
    id: 't3',
    display_name: 'GV A2 Business',
    headline: 'Lộ trình A2 thực chiến',
    specialties: 'Business, interview',
    bio: 'Hỗ trợ office communication',
  };
  const tGeneral2 = {
    id: 't4',
    display_name: 'GV Chung 2',
    headline: null,
    specialties: '',
    bio: 'Dạy giao tiếp',
  };

  const ranked = rankTeachersForPlacement([tGeneral, tGoalOnly, tCefrAndGoal, tGeneral2], {
    level: 'A2',
    goal: 'career',
  });

  assert.deepEqual(
    ranked.map((r) => [r.teacher.id, r.matched]),
    [
      ['t3', true], // +2 (A2) + 3 (business, interview, office) = 5
      ['t2', true], // +3 (business, phỏng vấn, công việc) = 3
      ['t1', false], // 0 (preserves order ahead of t4)
      ['t4', false], // 0
    ],
  );
});

test('placementFromRoadmap extracts CEFR level and goal track with A2/career defaults', () => {
  assert.deepEqual(placementFromRoadmap(null), { level: 'A2', goal: 'career' });

  const mockRoadmap = {
    framework: {
      entry_cefr: 'B1',
      learner_profile: {
        goal_synthesis: { primary_goal: 'exam' },
      },
    },
  } as unknown as PceRoadmapResponse;
  assert.deepEqual(placementFromRoadmap(mockRoadmap), { level: 'B1', goal: 'exam' });
});

test('resolveTrialJourney derives current step and clamped consumed units cleanly', () => {
  assert.deepEqual(resolveTrialJourney({ available: 8, reserved: 0, consumed: 0 }, 8), {
    current: 'book',
    consumed: 0,
    units: 8,
  });
  assert.deepEqual(resolveTrialJourney({ available: 7, reserved: 1, consumed: 0 }, 8), {
    current: 'learn',
    consumed: 0,
    units: 8,
  });
  assert.deepEqual(resolveTrialJourney({ available: 5, reserved: 1, consumed: 2 }, 8), {
    current: 'learn',
    consumed: 2,
    units: 8,
  });
  assert.deepEqual(resolveTrialJourney({ available: 0, reserved: 0, consumed: 8 }, 8), {
    current: 'continue',
    consumed: 8,
    units: 8,
  });
  assert.deepEqual(resolveTrialJourney({ available: 1, reserved: 0, consumed: 0 }, 0), {
    current: 'book',
    consumed: 0,
    units: 1,
  });
});

test('resolveTrialJourneyForEnrollment gates on trialUnits and hides when paid credits exceed trial grant', () => {
  assert.deepEqual(
    resolveTrialJourneyForEnrollment(8, { available: 8, reserved: 0, consumed: 0 }),
    { current: 'book', consumed: 0, units: 8 },
  );
  assert.deepEqual(
    resolveTrialJourneyForEnrollment(1, { available: 1, reserved: 0, consumed: 0 }),
    { current: 'book', consumed: 0, units: 1 },
  );
  assert.equal(
    resolveTrialJourneyForEnrollment(1, { available: 10, reserved: 0, consumed: 0 }),
    null,
  );
  assert.equal(
    resolveTrialJourneyForEnrollment(0, { available: 8, reserved: 0, consumed: 0 }),
    null,
  );
  assert.equal(resolveTrialJourneyForEnrollment(8, null), null);
});
