import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { clearSessionToken } from '../src/api';
import {
  invalidateFirstConversationCache,
  loadFirstConversation,
  type FirstConversationSession,
} from '../src/first-conversation-data';
import { FirstConversationEntryContent } from '../src/first-conversation-entry';
import {
  PreEnrollmentRoadmapFallback,
  RecommendedPaidPackageCard,
  TrialOfferCard,
} from '../src/trial-offer-cta';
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
    cefr_from: 'A2' as const,
    cefr_to: 'B1' as const,
    package_units: 12,
    lesson_duration_minutes: 60,
    price_vnd: 2_400_000,
    is_trial_eligible: false,
    already_enrolled: false,
    syllabus_json: [],
    ...overrides,
  };
}

test('complimentaryTrialUnits always caps complimentary free trial at 1 session regardless of course price or package_units', () => {
  assert.equal(complimentaryTrialUnits({ price_vnd: 0, package_units: 1 }), 1);
  assert.equal(complimentaryTrialUnits({ price_vnd: 0, package_units: 2 }), 1);
  assert.equal(complimentaryTrialUnits({ price_vnd: 0, package_units: 8 }), 1);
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
    cefr_from: 'A2' as const,
    cefr_to: 'B1' as const,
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
    cefr_from: 'A2' as const,
    cefr_to: 'B1' as const,
  });

  const offer = resolveTrialOffer(
    { items: [paidTrialBetterTitle, freeTrialGeneric, freeTrialCareer], trial_used: false },
    'A2',
    'career',
  );
  assert.ok(offer);
  assert.equal(offer.course.id, 'free-2');
  assert.equal(offer.units, 1);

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

test('resolveNextPaidCourse picks highest-scoring unenrolled paid course including trial-eligible paid courses', () => {
  const trial = makeCourse({
    id: 'trial',
    title: 'Học thử IELTS',
    is_trial_eligible: true,
    price_vnd: 0,
    package_units: 1,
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
    price_vnd: 2_400_000,
  });
  const trialEligiblePaidExamCourse = makeCourse({
    id: 'exam-trial-eligible',
    title: 'Luyện thi IELTS 6.5+',
    is_trial_eligible: true,
    cefr_from: 'B1',
    cefr_to: 'B2',
    price_vnd: 4_800_000,
  });

  const next = resolveNextPaidCourse(
    [trial, enrolledPaid, commCourse, trialEligiblePaidExamCourse],
    'B1',
    'exam',
  );
  assert.equal(next?.id, 'exam-trial-eligible');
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

test('resolveTrialJourneyForEnrollment gates on trialUnits, hides on unpaid 0/0/0 enrollments, and hides when paid credits exceed trial grant', () => {
  assert.deepEqual(
    resolveTrialJourneyForEnrollment(1, { available: 1, reserved: 0, consumed: 0 }),
    { current: 'book', consumed: 0, units: 1 },
  );
  assert.deepEqual(
    resolveTrialJourneyForEnrollment(1, { available: 0, reserved: 1, consumed: 0 }),
    { current: 'learn', consumed: 0, units: 1 },
  );
  assert.deepEqual(
    resolveTrialJourneyForEnrollment(1, { available: 0, reserved: 0, consumed: 1 }),
    { current: 'continue', consumed: 1, units: 1 },
  );
  assert.equal(
    resolveTrialJourneyForEnrollment(1, { available: 0, reserved: 0, consumed: 0 }),
    null,
  );
  assert.equal(
    resolveTrialJourneyForEnrollment(1, { available: 10, reserved: 0, consumed: 0 }),
    null,
  );
  assert.equal(
    resolveTrialJourneyForEnrollment(0, { available: 1, reserved: 0, consumed: 0 }),
    null,
  );
  assert.equal(resolveTrialJourneyForEnrollment(1, null), null);
});

test('loadFirstConversation deduplicates concurrent requests, caches for 2s, and resets on invalidation or logout', async (t) => {
  clearSessionToken();
  invalidateFirstConversationCache();
  let calls = 0;

  t.mock.method(globalThis, 'fetch', async (input: string) => {
    if (input === '/api/v1/student/first-conversation') {
      calls += 1;
      return new Response(
        JSON.stringify({
          available: true,
          step: 'completed',
          offer_pending: false,
          version: calls,
          answers: { goal: 'work' },
          goal_hint: null,
          guidance: null,
          assessment_enabled: true,
          assessment_consent: false,
          assessment_revision: 1,
          assessment_pending: false,
          assessment_mode: 'full',
          policy_skip_reason: null,
          ai_profile_summary: null,
          stage1_framework_id: null,
          assessment_satisfied: true,
          proposal: null,
        }),
        { status: 200 },
      );
    }
    return new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
  });

  try {
    const [a, b] = await Promise.all([
      loadFirstConversation(new AbortController().signal),
      loadFirstConversation(new AbortController().signal),
    ]);
    assert.equal(calls, 1);
    assert.equal(a.available, true);
    assert.equal(b.available, true);

    const c = await loadFirstConversation(new AbortController().signal);
    assert.equal(calls, 1);
    assert.equal(c.available, true);

    invalidateFirstConversationCache();
    const d = await loadFirstConversation(new AbortController().signal);
    assert.equal(calls, 2);
    assert.equal(d.available && d.version, 2);

    clearSessionToken();
    const e = await loadFirstConversation(new AbortController().signal);
    assert.equal(calls, 3);
    assert.equal(e.available && e.version, 3);
  } finally {
    clearSessionToken();
    invalidateFirstConversationCache();
  }
});

test('FirstConversationEntryContent header-actions renders accessible compact links and onboarding UI excludes policy_skip', () => {
  const baseSession: FirstConversationSession = {
    available: true,
    step: 'completed',
    offer_pending: false,
    version: 3,
    answers: { goal: 'work' },
    goal_hint: null,
    guidance: null,
    assessment_enabled: true,
    assessment_consent: false,
    assessment_revision: 1,
    assessment_pending: false,
    assessment_mode: 'full',
    policy_skip_reason: null,
    ai_profile_summary: null,
    stage1_framework_id: '11111111-1111-4111-8111-111111111111',
    assessment_satisfied: true,
    proposal: null,
  };

  const assessedHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(FirstConversationEntryContent, {
        session: baseSession,
        variant: 'header-actions',
      }),
    ),
  );
  assert.ok(assessedHtml.includes('Xem kết quả đánh giá'));
  assert.ok(assessedHtml.includes('/student/bat-dau/danh-gia'));
  assert.equal(assessedHtml.includes('Xem đề xuất'), false);

  const portraitHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(FirstConversationEntryContent, {
        session: {
          ...baseSession,
          step: 'portrait',
          assessment_revision: 0,
          assessment_satisfied: false,
        },
        variant: 'header-actions',
      }),
    ),
  );
  assert.ok(portraitHtml.includes('Đánh giá đầu vào'));
  assert.ok(portraitHtml.includes('Tiếp tục trò chuyện'));

  const candidate = path.join(process.cwd(), 'apps', 'web', 'src', 'first-conversation.tsx');
  const firstConvoPath = existsSync(candidate)
    ? candidate
    : path.join(process.cwd(), 'src', 'first-conversation.tsx');
  const firstConvoSource = readFileSync(firstConvoPath, 'utf8');
  assert.equal(firstConvoSource.includes('policy_skip'), false);
});

test('TrialOfferCard bento-highlight, RecommendedPaidPackageCard, and PreEnrollmentRoadmapFallback render key pricing and fallback selectors', () => {
  const paidCourse = {
    id: 'paid-course-1',
    code: 'WORK-B1-12',
    title: 'Tiếng Anh Công Việc A2 → B1',
    description: 'Lộ trình 12 buổi 1–1 thực chiến.',
    cefr_from: 'A2' as const,
    cefr_to: 'B1' as const,
    package_units: 12,
    lesson_duration_minutes: 60,
    price_vnd: 3_600_000,
    onboarding_policy: 'flexible' as const,
    syllabus_json: [],
    active: true,
    version: 1,
    created_at: '2026-12-05T00:00:00.000Z',
    is_trial_eligible: true,
    already_enrolled: false,
    active_enrollment_id: null,
  };

  const trialHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TrialOfferCard, {
        offer: { course: paidCourse, units: 1 },
        variant: 'bento-highlight',
        hasFramework: true,
      }),
    ),
  );
  assert.ok(trialHtml.includes('data-testid="trial-offer-card"'));
  assert.ok(trialHtml.includes('bg-learner-highlight'));
  assert.ok(trialHtml.includes('1 buổi học thử 1–1 miễn phí'));
  assert.ok(trialHtml.includes('0 ₫'));
  assert.ok(trialHtml.includes('Nhận 1 buổi học thử miễn phí'));
  assert.ok(trialHtml.includes('/student/khoa-hoc?hoc-thu=paid-course-1'));

  const trialUsedHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TrialOfferCard, {
        offer: null,
        variant: 'bento-highlight',
        hasFramework: true,
      }),
    ),
  );
  assert.ok(trialUsedHtml.includes('Chọn gói học'));
  assert.equal(trialUsedHtml.includes('Nhận 1 buổi học thử miễn phí'), false);

  const paidHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(RecommendedPaidPackageCard, { course: paidCourse }),
    ),
  );
  assert.ok(paidHtml.includes('data-testid="recommended-paid-package-card"'));
  assert.ok(paidHtml.includes('Tiếng Anh Công Việc A2 → B1'));
  assert.ok(paidHtml.includes('12 buổi'));
  assert.ok(paidHtml.includes('3.600.000'));
  assert.ok(paidHtml.includes('Xem gói &amp; học phí'));
  assert.ok(paidHtml.includes('/student/khoa-hoc?goi=paid-course-1'));

  const fallbackHtml = renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(PreEnrollmentRoadmapFallback)),
  );
  assert.ok(fallbackHtml.includes('data-testid="pre-enrollment-roadmap-fallback"'));
  assert.ok(fallbackHtml.includes('/student/bat-dau/danh-gia'));
  assert.ok(fallbackHtml.includes('/student/khoa-hoc'));
});
