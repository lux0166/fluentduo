import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { clearSessionToken, type Enrollment } from '../src/api';
import {
  buildTrialWeekRangeLabel,
  classifySlotTimeOfDay,
  groupSlotsByTimeOfDay,
  pickPreferredSlotForDay,
} from '../src/components/book-trial-slot-modal';
import {
  buildSevenDayScheduleColumns,
  computeReviewStarHistogram,
  describeTeacherSpecialty,
  extractTeacherSpecialtyTags,
  formatTeacherLanguages,
  resolveTeacherYoutubeEmbedUrl,
  sortTeachersForDiscovery,
  TeacherAvatar,
  teacherNameInitials,
} from '../src/components/teacher-avatar';
import { filterRankedTeachersBySpecialty } from '../src/trial-booking-panel';
import { getUserInitials } from '../src/components/shell/user-initials';
import { recommendCoursesForPlacement } from '../src/curriculum-recommendation';
import { EnrollmentChangeActions } from '../src/enrollment-change-modal';
import {
  formatScheduleCreditBadge,
  resolveStudentBookingBlock,
} from '../src/learner-schedule-utils';
import { resolvePrioritySkillStatusLabel } from '../src/learner-charts-utils';
import {
  formatLandingBookingPolicyAnswer,
  formatLandingCancellationPolicyAnswer,
  formatLessonCancellationHint,
  formatTrialBookingPolicySummary,
} from '../src/platform-policy';
import {
  invalidateFirstConversationCache,
  loadFirstConversation,
  type FirstConversationSession,
} from '../src/first-conversation-data';
import { FirstConversationEntryContent } from '../src/first-conversation-entry';
import {
  getCachedStudentHasEnrollment,
  invalidateStudentEnrollmentGateCache,
  isStudentPreEnrollmentPath,
  loadStudentHasEnrollment,
  markStudentEnrolled,
  notifyStudentEnrollmentsChanged,
  resolveEnrolledRedirect,
  resolvePreEnrollmentRedirect,
  studentPreEnrollmentCatalogPath,
  studentPreEnrollmentPath,
  studentPreEnrollmentRoadmapPath,
  studentPreEnrollmentTeacherPath,
  useStudentEnrollmentGate,
} from '../src/student-enrollment-gate';
import {
  PreEnrollmentRoadmapFallback,
  RecommendedPaidPackageCard,
  TrialOfferCard,
} from '../src/trial-offer-cta';
import {
  complimentaryTrialUnits,
  formatCompactTrialDay,
  formatTeacherSlotAvailability,
  groupSlotsByDay,
  placementFromRoadmap,
  rankTeachersForPlacement,
  resolveJourneyRoadmapSubtitle,
  resolveNextPaidCourse,
  resolvePceDashboardFallback,
  resolvePreferredTeacherId,
  resolveTrialExhausted,
  resolveTrialJourney,
  resolveTrialJourneyForEnrollment,
  resolveTrialOffer,
  type TrialOfferCourse,
} from '../src/trial-offer';
import { mapCefrToPlacementLevel, type PceRoadmapResponse } from '../src/pce/pce-data';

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
  assert.equal(trialHtml.includes('bg-learner-highlight'), false);
  assert.ok(trialHtml.includes('Buổi học thử 1–1 miễn phí'));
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

  // Standalone pre-enrollment catalogPath routes stay inside /student/de-xuat/khoa-hoc
  const standaloneTrialHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TrialOfferCard, {
        offer: { course: paidCourse, units: 1 },
        variant: 'bento-highlight',
        hasFramework: true,
        catalogPath: studentPreEnrollmentCatalogPath,
      }),
    ),
  );
  assert.ok(standaloneTrialHtml.includes('/student/de-xuat/khoa-hoc?hoc-thu=paid-course-1'));

  const standalonePaidHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(RecommendedPaidPackageCard, {
        course: paidCourse,
        catalogPath: studentPreEnrollmentCatalogPath,
      }),
    ),
  );
  assert.ok(standalonePaidHtml.includes('/student/de-xuat/khoa-hoc?goi=paid-course-1'));

  const standaloneFallbackHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      PreEnrollmentRoadmapFallback({ catalogPath: studentPreEnrollmentCatalogPath }),
    ),
  );
  assert.ok(standaloneFallbackHtml.includes('/student/de-xuat/khoa-hoc'));
});

test('rankTeachersForPlacement prioritizes teachers with upcoming slots and groups slots cleanly by day', () => {
  const ranked = rankTeachersForPlacement(
    [
      {
        id: 't-zero-match',
        headline: 'A1 business công việc',
        bio: 'Tiếng Anh công việc',
        specialties: 'business',
        upcoming_slots_count: 0,
        next_slot_at: null,
      },
      {
        id: 't-open-later',
        headline: 'General English',
        bio: 'Hội thoại cơ bản',
        specialties: 'general',
        upcoming_slots_count: 3,
        next_slot_at: '2026-12-14T12:00:00.000Z',
      },
      {
        id: 't-open-sooner',
        headline: 'General English',
        bio: 'Hội thoại cơ bản',
        specialties: 'general',
        upcoming_slots_count: 2,
        next_slot_at: '2026-12-12T09:00:00.000Z',
      },
    ],
    { level: 'A1', goal: 'career' },
  );

  assert.deepEqual(
    ranked.map((r) => r.teacher.id),
    ['t-open-sooner', 't-open-later', 't-zero-match'],
  );
  assert.equal(resolvePreferredTeacherId(ranked, ''), 't-open-sooner');
  assert.equal(resolvePreferredTeacherId(ranked, 't-zero-match'), 't-open-sooner');
  assert.equal(resolvePreferredTeacherId(ranked, 't-open-later'), 't-open-later');

  const grouped = groupSlotsByDay(
    [
      {
        availability_id: 'a2',
        starts_at: '2026-12-13T12:00:00.000Z',
        ends_at: '2026-12-13T13:00:00.000Z',
      },
      {
        availability_id: 'a1',
        starts_at: '2026-12-12T02:00:00.000Z',
        ends_at: '2026-12-12T03:00:00.000Z',
      },
      {
        availability_id: 'a1',
        starts_at: '2026-12-12T12:00:00.000Z',
        ends_at: '2026-12-12T13:00:00.000Z',
      },
    ],
    'Asia/Ho_Chi_Minh',
  );
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0]?.dayKey, '2026-12-12');
  assert.equal(grouped[0]?.slots.length, 2);
  assert.equal(grouped[1]?.dayKey, '2026-12-13');
  assert.ok(formatCompactTrialDay('2026-12-12', 'Asia/Ho_Chi_Minh').includes('12/12'));
  assert.equal(formatCompactTrialDay('2026-12-14', 'Asia/Ho_Chi_Minh').includes('Thứ'), false);
});

test('student-enrollment-gate path helpers resolve pre-enrollment and enrolled redirects without loops', () => {
  assert.equal(isStudentPreEnrollmentPath(studentPreEnrollmentPath), true);
  assert.equal(isStudentPreEnrollmentPath('/student/de-xuat/'), true);
  assert.equal(isStudentPreEnrollmentPath(studentPreEnrollmentRoadmapPath), true);
  assert.equal(isStudentPreEnrollmentPath(studentPreEnrollmentCatalogPath), true);
  assert.equal(isStudentPreEnrollmentPath('/student/de-xuat/unknown'), true);
  assert.equal(isStudentPreEnrollmentPath('/student'), false);
  assert.equal(isStudentPreEnrollmentPath('/student/de-xuat-khac'), false);
  assert.equal(isStudentPreEnrollmentPath('/teacher/de-xuat'), false);

  // Unenrolled redirects into standalone /student/de-xuat* preserving catalog/roadmap intent & query params
  assert.equal(resolvePreEnrollmentRedirect('/student'), studentPreEnrollmentPath);
  assert.equal(resolvePreEnrollmentRedirect('/student/'), studentPreEnrollmentPath);
  assert.equal(
    resolvePreEnrollmentRedirect('/student', '?hoc-thu=trial-1'),
    '/student/de-xuat/khoa-hoc?hoc-thu=trial-1',
  );
  assert.equal(
    resolvePreEnrollmentRedirect('/student', 'goi=paid-1&giao-vien=t-1'),
    '/student/de-xuat/khoa-hoc?goi=paid-1&giao-vien=t-1',
  );
  assert.equal(resolvePreEnrollmentRedirect('/student/de-xuat'), null);
  assert.equal(resolvePreEnrollmentRedirect('/student/de-xuat/'), null);
  assert.equal(
    resolvePreEnrollmentRedirect('/student/de-xuat', '?hoc-thu=trial-1'),
    '/student/de-xuat/khoa-hoc?hoc-thu=trial-1',
  );
  assert.equal(
    resolvePreEnrollmentRedirect('/student/de-xuat', '?goi=paid-1'),
    '/student/de-xuat/khoa-hoc?goi=paid-1',
  );
  assert.equal(resolvePreEnrollmentRedirect('/student/de-xuat/lo-trinh'), studentPreEnrollmentPath);
  assert.equal(resolvePreEnrollmentRedirect('/student/de-xuat/khoa-hoc', '?hoc-thu=trial-1'), null);
  assert.equal(
    resolvePreEnrollmentRedirect(studentPreEnrollmentTeacherPath('teacher-42'), ''),
    null,
  );
  assert.equal(
    studentPreEnrollmentTeacherPath('teacher-42'),
    '/student/de-xuat/giao-vien/teacher-42',
  );
  assert.equal(resolvePreEnrollmentRedirect('/student/de-xuat/foo'), studentPreEnrollmentPath);
  assert.equal(resolvePreEnrollmentRedirect('/student/khoa-hoc'), studentPreEnrollmentCatalogPath);
  assert.equal(
    resolvePreEnrollmentRedirect('/student/khoa-hoc', '?hoc-thu=trial-1&giao-vien=t-1'),
    '/student/de-xuat/khoa-hoc?hoc-thu=trial-1&giao-vien=t-1',
  );
  assert.equal(
    resolvePreEnrollmentRedirect('/student/khoa-hoc', '?goi=paid-1'),
    '/student/de-xuat/khoa-hoc?goi=paid-1',
  );
  assert.equal(
    resolvePreEnrollmentRedirect('/student/mua-buoi-dau'),
    studentPreEnrollmentCatalogPath,
  );
  assert.equal(
    resolvePreEnrollmentRedirect('/student/mua-buoi-dau', '?goi=paid-1'),
    '/student/de-xuat/khoa-hoc?goi=paid-1',
  );
  assert.equal(resolvePreEnrollmentRedirect('/student/lo-trinh'), studentPreEnrollmentPath);
  assert.equal(
    resolvePreEnrollmentRedirect('/student/lo-trinh', '?tab=tong-quan'),
    studentPreEnrollmentPath,
  );
  assert.equal(resolvePreEnrollmentRedirect('/student/lich-hoc'), studentPreEnrollmentPath);
  assert.equal(resolvePreEnrollmentRedirect('/student/bai-tap'), studentPreEnrollmentPath);
  assert.equal(resolvePreEnrollmentRedirect('/student/hoc-phi'), studentPreEnrollmentPath);
  assert.equal(resolvePreEnrollmentRedirect('/student/ho-so'), studentPreEnrollmentPath);
  assert.equal(resolvePreEnrollmentRedirect('/teacher'), null);
  assert.equal(resolvePreEnrollmentRedirect('/dang-nhap'), null);

  // Enrolled redirects out of /student/de-xuat* into /student* preserving subpath & query params
  assert.equal(resolveEnrolledRedirect('/student/de-xuat'), '/student');
  assert.equal(resolveEnrolledRedirect('/student/de-xuat/'), '/student');
  assert.equal(resolveEnrolledRedirect('/student/de-xuat/unknown'), '/student');
  assert.equal(
    resolveEnrolledRedirect('/student/de-xuat', '?hoc-thu=trial-1'),
    '/student/khoa-hoc?hoc-thu=trial-1',
  );
  assert.equal(
    resolveEnrolledRedirect('/student/de-xuat', '?goi=paid-1'),
    '/student/khoa-hoc?goi=paid-1',
  );
  assert.equal(
    resolveEnrolledRedirect('/student/de-xuat/khoa-hoc', '?goi=paid-1&giao-vien=t-1'),
    '/student/khoa-hoc?goi=paid-1&giao-vien=t-1',
  );
  assert.equal(resolveEnrolledRedirect('/student/de-xuat/lo-trinh'), '/student/lo-trinh');
  assert.equal(
    resolveEnrolledRedirect('/student/de-xuat/lo-trinh', '?ho-so=enr-1'),
    '/student/lo-trinh?ho-so=enr-1',
  );
  assert.equal(resolveEnrolledRedirect('/student'), null);
  assert.equal(resolveEnrolledRedirect('/student/lich-hoc'), null);
  assert.equal(resolveEnrolledRedirect('/student/khoa-hoc'), null);
  assert.equal(resolveEnrolledRedirect('/teacher'), null);
});

test('loadStudentHasEnrollment deduplicates concurrent reads, flips synchronously on markStudentEnrolled, isolates users, and fails open on 404/network error', async (t) => {
  clearSessionToken();
  invalidateStudentEnrollmentGateCache();

  let fetchCalls = 0;
  let mode: 'empty' | 'enrolled' | 'not_found' | 'network_error' = 'empty';
  const requestedUrls: string[] = [];

  t.mock.method(globalThis, 'fetch', async (input: string) => {
    fetchCalls += 1;
    requestedUrls.push(input);
    if (mode === 'network_error') {
      throw new TypeError('network down');
    }
    if (mode === 'not_found') {
      return new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
    }
    return new Response(
      JSON.stringify({
        items: mode === 'enrolled' ? [{ id: 'enr-1', status: 'active' }] : [],
        next_cursor: null,
      }),
      { status: 200 },
    );
  });

  try {
    // 1. Concurrent reads deduplicate to 1 request and cache result
    const [a, b] = await Promise.all([
      loadStudentHasEnrollment('student-a'),
      loadStudentHasEnrollment('student-a'),
    ]);
    assert.equal(fetchCalls, 1);
    assert.equal(requestedUrls[0], '/api/v1/enrollments?role=student&limit=1');
    assert.equal(a, false);
    assert.equal(b, false);
    assert.equal(getCachedStudentHasEnrollment('student-a'), false);
    assert.equal(getCachedStudentHasEnrollment('student-b'), undefined);

    // 2. Cached read avoids extra fetch
    assert.equal(await loadStudentHasEnrollment('student-a'), false);
    assert.equal(fetchCalls, 1);

    // 3. markStudentEnrolled flips synchronously to true without fetching
    markStudentEnrolled('student-a');
    assert.equal(getCachedStudentHasEnrollment('student-a'), true);
    assert.equal(await loadStudentHasEnrollment('student-a'), true);
    assert.equal(fetchCalls, 1);

    // 4. Different userId does not inherit previous user's cache
    mode = 'empty';
    assert.equal(await loadStudentHasEnrollment('student-b'), false);
    assert.equal(fetchCalls, 2);
    assert.equal(getCachedStudentHasEnrollment('student-b'), false);

    // 5. Invalidation & clearSessionToken force refetch
    invalidateStudentEnrollmentGateCache();
    assert.equal(getCachedStudentHasEnrollment('student-b'), undefined);
    mode = 'enrolled';
    assert.equal(await loadStudentHasEnrollment('student-b'), true);
    assert.equal(fetchCalls, 3);

    clearSessionToken();
    assert.equal(getCachedStudentHasEnrollment('student-b'), undefined);

    // 6. Fail-open: 404 and network errors resolve null and do not cache false
    mode = 'not_found';
    assert.equal(await loadStudentHasEnrollment('student-c'), null);
    assert.equal(getCachedStudentHasEnrollment('student-c'), undefined);

    mode = 'network_error';
    assert.equal(await loadStudentHasEnrollment('student-c'), null);
    assert.equal(getCachedStudentHasEnrollment('student-c'), undefined);
  } finally {
    clearSessionToken();
    invalidateStudentEnrollmentGateCache();
  }
});

test('student-enrollment-gate retains last known state across 30s TTL expiry and supports silent markStudentEnrolled', async (t) => {
  clearSessionToken();
  invalidateStudentEnrollmentGateCache();

  let now = 1_700_000_000_000;
  t.mock.method(Date, 'now', () => now);

  let fetchCalls = 0;
  let items: Array<{ id: string; status: string }> = [];
  t.mock.method(globalThis, 'fetch', async () => {
    fetchCalls += 1;
    return new Response(JSON.stringify({ items, next_cursor: null }), { status: 200 });
  });

  function GateProbe({ userId }: { userId: string }) {
    const gate = useStudentEnrollmentGate(userId, true);
    return createElement('div', null, `${gate.state}:${String(gate.hasEnrollment)}`);
  }

  try {
    // Before first load -> loading
    assert.ok(
      renderToStaticMarkup(createElement(GateProbe, { userId: 'student-ttl' })).includes(
        'loading:undefined',
      ),
    );

    // Initial load -> ready:false
    assert.equal(await loadStudentHasEnrollment('student-ttl'), false);
    assert.equal(fetchCalls, 1);
    assert.ok(
      renderToStaticMarkup(createElement(GateProbe, { userId: 'student-ttl' })).includes(
        'ready:false',
      ),
    );

    // Advance past 30s TTL -> fresh cache expires, but hook MUST retain ready:false (no loading hang!)
    now += 35_000;
    assert.equal(getCachedStudentHasEnrollment('student-ttl'), undefined);
    assert.ok(
      renderToStaticMarkup(createElement(GateProbe, { userId: 'student-ttl' })).includes(
        'ready:false',
      ),
    );

    // Revalidation fetches updated server state
    items = [{ id: 'enr-99', status: 'active' }];
    assert.equal(await loadStudentHasEnrollment('student-ttl'), true);
    assert.equal(fetchCalls, 2);
    assert.ok(
      renderToStaticMarkup(createElement(GateProbe, { userId: 'student-ttl' })).includes(
        'ready:true',
      ),
    );

    // Silent markStudentEnrolled updates cache synchronously without clearing on notifyStudentEnrollmentsChanged
    invalidateStudentEnrollmentGateCache();
    assert.ok(
      renderToStaticMarkup(createElement(GateProbe, { userId: 'student-ttl' })).includes(
        'loading:undefined',
      ),
    );
    markStudentEnrolled('student-ttl', { silent: true });
    notifyStudentEnrollmentsChanged();
    assert.equal(getCachedStudentHasEnrollment('student-ttl'), true);
    assert.ok(
      renderToStaticMarkup(createElement(GateProbe, { userId: 'student-ttl' })).includes(
        'ready:true',
      ),
    );
  } finally {
    clearSessionToken();
    invalidateStudentEnrollmentGateCache();
  }
});

test('getUserInitials formats Vietnamese multi-word, single-word, and empty names consistently', () => {
  assert.equal(getUserInitials('Nguyễn Minh Anh'), 'NA');
  assert.equal(getUserInitials('Lê Minh'), 'LM');
  assert.equal(getUserInitials('Lan'), 'LA');
  assert.equal(getUserInitials('   '), 'HV');
  assert.equal(getUserInitials('', 'U'), 'U');
});

test('resolveStudentBookingBlock separates ALL_CREDITS_RESERVED from INSUFFICIENT_CREDITS', () => {
  assert.equal(
    resolveStudentBookingBlock({
      role: 'student',
      enrollmentStatus: 'active',
      options: {
        credits: { available: 0, reserved: 1, consumed: 0 },
        first_payment_confirmed: true,
      },
    }),
    'ALL_CREDITS_RESERVED',
  );
  assert.equal(
    resolveStudentBookingBlock({
      role: 'student',
      enrollmentStatus: 'active',
      options: {
        credits: { available: 0, reserved: 0, consumed: 1 },
        first_payment_confirmed: true,
      },
    }),
    'INSUFFICIENT_CREDITS',
  );
  assert.equal(
    resolveStudentBookingBlock({
      role: 'student',
      enrollmentStatus: 'active',
      options: {
        credits: { available: 0, reserved: 0, consumed: 0 },
        first_payment_confirmed: false,
      },
    }),
    'INSUFFICIENT_CREDITS',
  );
  assert.equal(
    resolveStudentBookingBlock({
      role: 'student',
      enrollmentStatus: 'active',
      options: {
        credits: { available: 1, reserved: 0, consumed: 0 },
        first_payment_confirmed: true,
      },
    }),
    undefined,
  );
  assert.equal(
    resolveStudentBookingBlock({
      role: 'admin',
      enrollmentStatus: 'active',
      options: {
        credits: { available: 0, reserved: 1, consumed: 0 },
        first_payment_confirmed: true,
      },
    }),
    undefined,
  );
});

test('EnrollmentChangeActions hides Xin bảo lưu for 1-session 0 VND trial while keeping it for paid enrollments', () => {
  const baseEnrollment: Enrollment = {
    id: 'enr-trial-1',
    student_id: 'stu-1',
    mentor_id: 'tea-1',
    course_id: 'crs-trial',
    course_title_snapshot: 'Buổi học thử 1–1 miễn phí',
    package_units_snapshot: 1,
    agreed_price_vnd: 0,
    status: 'active',
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'ready',
    version: 1,
    created_at: '2026-12-07T00:00:00Z',
  };

  const trialHtml = renderToStaticMarkup(
    createElement(EnrollmentChangeActions, { enrollment: baseEnrollment }),
  );
  assert.ok(trialHtml.includes('Xin đổi giáo viên'));
  assert.equal(trialHtml.includes('Xin bảo lưu'), false);

  const paidHtml = renderToStaticMarkup(
    createElement(EnrollmentChangeActions, {
      enrollment: {
        ...baseEnrollment,
        id: 'enr-paid-1',
        package_units_snapshot: 12,
        agreed_price_vnd: 3_600_000,
      },
    }),
  );
  assert.ok(paidHtml.includes('Xin đổi giáo viên'));
  assert.ok(paidHtml.includes('Xin bảo lưu'));
});

test('resolveJourneyRoadmapSubtitle and resolvePceDashboardFallback align roadmap state when trial lesson is reserved', () => {
  assert.equal(
    resolveJourneyRoadmapSubtitle({ moduleIndex: 1, title: 'Module 1 · Mở đầu' }, 1),
    'Chặng 1 · Mở đầu',
  );
  assert.ok(resolveJourneyRoadmapSubtitle(null, 1).includes('Đã đặt buổi học'));
  assert.equal(
    resolveJourneyRoadmapSubtitle(null, 0),
    'Giáo viên đang chuẩn bị bài chặng 1. Bạn vẫn đặt lịch được.',
  );

  const roadmap: PceRoadmapResponse = {
    framework: {
      id: 'fw-1',
      student_id: 'stu-1',
      enrollment_id: 'enr-1',
      entry_cefr: 'A1',
      target_cefr: 'A2',
      status: 'draft_preview',
      profile: {},
      roadmap: {
        title: 'Tiếng Anh công việc A1 → A2',
        summary: 'Tập trung phản xạ.',
        entry_cefr: 'A1',
        target_cefr: 'A2',
        total_weeks: 8,
        weekly_cadence: { sessions_per_week: 3, minutes_per_session: 30 },
        module_outlines: [
          {
            module_index: 1,
            title: 'Chặng 1',
            target_cefr: 'A2',
            learning_objectives: [],
            topics: [],
            focus_skills: ['speaking'],
          },
          {
            module_index: 2,
            title: 'Chặng 2',
            target_cefr: 'A2',
            learning_objectives: [],
            topics: [],
            focus_skills: ['listening'],
          },
          {
            module_index: 3,
            title: 'Chặng 3',
            target_cefr: 'A2',
            learning_objectives: [],
            topics: [],
            focus_skills: ['writing'],
          },
        ],
      },
      version: 1,
      created_at: '2026-12-07T00:00:00Z',
    },
    modules: [],
    packages: [],
    notice: 'Đề xuất AI sơ bộ',
  } as unknown as PceRoadmapResponse;

  const fallback = resolvePceDashboardFallback(roadmap);
  assert.ok(fallback);
  assert.equal(fallback.outlineCount, 3);
  assert.equal(fallback.cefrBadge, 'A1 → A2');
  assert.ok(fallback.kpiSubtitle.includes('A1 → A2'));
  assert.ok(fallback.coachSummary.includes('A1') && fallback.coachSummary.includes('A2'));
  assert.equal(resolvePceDashboardFallback(null), null);
});

test('recommendCoursesForPlacement prefers A1-covering course for A1+career learner while keeping A2+career on work track, and RecommendedPaidPackageCard allows 2-line titles', () => {
  const catalog: TrialOfferCourse[] = [
    {
      id: 'comm-12',
      code: 'COMM-1V1-12',
      title: 'Tiếng Anh Giao Tiếp 1–1 (Speakout · 12 buổi)',
      description: 'Giao tiếp phản xạ từ mất gốc A1 đến B2.',
      cefr_from: 'A1',
      cefr_to: 'B2',
      package_units: 12,
      lesson_duration_minutes: 60,
      price_vnd: 3_600_000,
      is_trial_eligible: false,
      already_enrolled: false,
    },
    {
      id: 'work-16',
      code: 'WORK-1V1-16',
      title: 'Tiếng Anh Công Việc & IELTS Speaking 1–1 (16 buổi)',
      description: 'Họp dự án và thuyết trình công việc cho người đi làm.',
      cefr_from: 'A2',
      cefr_to: 'C1',
      package_units: 16,
      lesson_duration_minutes: 60,
      price_vnd: 4_800_000,
      is_trial_eligible: false,
      already_enrolled: false,
    },
  ];

  const rankedA1 = recommendCoursesForPlacement(catalog, 'A1', 'career');
  assert.equal(rankedA1[0]?.courseId, 'comm-12');
  const rankedA2 = recommendCoursesForPlacement(catalog, 'A2', 'career');
  assert.equal(rankedA2[0]?.courseId, 'work-16');

  const workCourse = catalog[1];
  assert.ok(workCourse);
  const cardHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(RecommendedPaidPackageCard, {
        course: {
          ...workCourse,
          active_enrollment_id: null,
          syllabus_json: [],
          lesson_duration_minutes: 60,
        } as unknown as Parameters<typeof RecommendedPaidPackageCard>[0]['course'],
      }),
    ),
  );
  assert.ok(cardHtml.includes('line-clamp-2'));
  assert.equal(cardHtml.includes('line-clamp-1'), false);
});

test('TrialOfferCard and RecommendedPaidPackageCard use calm @efferd/pricing-2 hairline architecture without yellow bg-learner-highlight slab', () => {
  const paidCourse = {
    id: 'work-16',
    code: 'WORK-1V1-16',
    title: 'Tiếng Anh Công Việc & IELTS Speaking 1–1 (16 buổi)',
    description: 'Họp dự án và thuyết trình công việc.',
    cefr_from: 'A2' as const,
    cefr_to: 'C1' as const,
    package_units: 16,
    lesson_duration_minutes: 60,
    price_vnd: 4_800_000,
    onboarding_policy: 'flexible' as const,
    syllabus_json: [],
    active: true,
    version: 1,
    created_at: '2026-10-01T00:00:00Z',
    is_trial_eligible: true,
    already_enrolled: false,
    active_enrollment_id: null,
  };

  const trialColumnHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TrialOfferCard, {
        offer: { course: paidCourse, units: 1 },
        variant: 'bento-highlight',
        hasFramework: true,
        catalogPath: studentPreEnrollmentCatalogPath,
      }),
    ),
  );
  assert.equal(trialColumnHtml.includes('bg-learner-highlight'), false);
  assert.ok(trialColumnHtml.includes('Buổi học thử 1–1 miễn phí'));
  assert.ok(trialColumnHtml.includes('0 ₫'));
  assert.equal(trialColumnHtml.includes('Bao gồm trong buổi thử'), false);

  const trialBarHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TrialOfferCard, {
        offer: { course: paidCourse, units: 1 },
        variant: 'default',
        hasFramework: true,
        catalogPath: studentPreEnrollmentCatalogPath,
      }),
    ),
  );
  assert.equal(trialBarHtml.includes('bg-learner-highlight'), false);
  assert.ok(trialBarHtml.includes('1 buổi học thử 1–1 miễn phí · 0 ₫'));

  const paidColumnHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(RecommendedPaidPackageCard, {
        course: paidCourse,
        catalogPath: studentPreEnrollmentCatalogPath,
      }),
    ),
  );
  assert.equal(paidColumnHtml.includes('Chi tiết gói học'), false);
  assert.ok(paidColumnHtml.includes('4.800.000'));

  const paidStripHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(RecommendedPaidPackageCard, {
        course: paidCourse,
        catalogPath: studentPreEnrollmentCatalogPath,
        variant: 'strip',
      }),
    ),
  );
  assert.ok(paidStripHtml.includes('data-testid="recommended-paid-package-card"'));
  assert.ok(paidStripHtml.includes('4.800.000'));
  assert.ok(paidStripHtml.includes('Xem gói &amp; học phí'));
});

test('trial UAT fixes: C1/C2 placement sync, priority skill status, zero-hour policy copy, slot cap, and schedule credit badge', () => {
  // 1a. C1/C2 levels are preserved accurately instead of collapsing into B2
  assert.equal(mapCefrToPlacementLevel('C1'), 'C1');
  assert.equal(mapCefrToPlacementLevel('C2'), 'C2');
  assert.equal(mapCefrToPlacementLevel('B1'), 'B1');
  assert.equal(mapCefrToPlacementLevel('unknown'), null);

  // 1b. High skill scores are never labelled "Cần cải thiện"
  const scale100 = { scale_min: 0, scale_max: 100 };
  const scaleIelts = { scale_min: 0, scale_max: 9 };
  assert.equal(resolvePrioritySkillStatusLabel(100, scale100), 'Đang giữ tốt');
  assert.equal(resolvePrioritySkillStatusLabel(85, scale100), 'Đang giữ tốt');
  assert.equal(resolvePrioritySkillStatusLabel(75, scale100), 'Khá ổn');
  assert.equal(resolvePrioritySkillStatusLabel(25, scale100), 'Cần cải thiện');
  assert.equal(resolvePrioritySkillStatusLabel(8, scaleIelts), 'Đang giữ tốt');
  assert.equal(resolvePrioritySkillStatusLabel(5.5, scaleIelts), 'Cần cải thiện');

  // 3. Zero-hour demo policy copy reads naturally while preserving exact positive-hour text
  const zeroSummary = formatTrialBookingPolicySummary({
    min_advance_booking_hours: 0,
    max_booking_days: 60,
    refund_notice_hours: 0,
  });
  assert.equal(zeroSummary.includes('0 giờ'), false);
  assert.ok(zeroSummary.includes('linh hoạt kể cả sát giờ học'));
  assert.ok(zeroSummary.includes('hủy miễn phí trước giờ bắt đầu'));

  const positiveSummary = formatTrialBookingPolicySummary({
    min_advance_booking_hours: 3,
    max_booking_days: 45,
    refund_notice_hours: 24,
  });
  assert.ok(positiveSummary.includes('tối thiểu 3 giờ, tối đa 45 ngày; hủy miễn phí trước 24 giờ'));

  assert.equal(formatLessonCancellationHint(0).includes('0 giờ'), false);
  assert.ok(formatLessonCancellationHint(0).includes('trước giờ bắt đầu'));
  assert.ok(formatLessonCancellationHint(12).includes('trước 12 giờ'));

  assert.equal(
    formatLandingBookingPolicyAnswer({
      min_advance_booking_hours: 0,
      max_booking_days: 60,
    }).includes('0 giờ'),
    false,
  );
  assert.equal(
    formatLandingCancellationPolicyAnswer({
      refund_notice_hours: 0,
      reschedule_notice_hours: 0,
      max_student_reschedules: 3,
    }).includes('0 giờ'),
    false,
  );
  assert.ok(
    formatLandingCancellationPolicyAnswer({
      refund_notice_hours: 24,
      reschedule_notice_hours: 12,
      max_student_reschedules: 2,
    }).includes('Hủy trước giờ bắt đầu từ 24 giờ'),
  );

  // 4a. Teacher slot count caps cleanly at 99+
  assert.equal(formatTeacherSlotAvailability(0), 'Hết lịch');
  assert.equal(formatTeacherSlotAvailability(14), '14 giờ trống');
  assert.equal(formatTeacherSlotAvailability(99), '99 giờ trống');
  assert.equal(formatTeacherSlotAvailability(1000), '99+ giờ trống');

  // 4b. Schedule credit badge distinguishes reserved trial/lesson credits from genuinely empty balance
  assert.deepEqual(formatScheduleCreditBadge(0, 1), {
    label: '1 buổi đang giữ chỗ',
    isWarning: false,
  });
  assert.deepEqual(formatScheduleCreditBadge(0, 0), {
    label: 'Còn 0 buổi',
    isWarning: true,
  });
  assert.deepEqual(formatScheduleCreditBadge(5, 1), {
    label: 'Còn 5 buổi',
    isWarning: false,
  });
});

test('teacher portrait cards: TeacherAvatar, metadata formatters, and specialty filter work cleanly', () => {
  assert.equal(teacherNameInitials('Cô Lê Phương Linh'), 'LL');
  assert.equal(teacherNameInitials('Thầy Bùi Tiến Dũng'), 'BD');
  assert.equal(teacherNameInitials(''), 'GV');
  assert.equal(formatTeacherLanguages(['vi', 'en']), 'Tiếng Việt, Tiếng Anh');
  assert.deepEqual(
    extractTeacherSpecialtyTags('IELTS Speaking, IELTS Writing, Tiếng Anh học thuật, Phát âm', 3),
    ['IELTS Speaking', 'IELTS Writing', 'Tiếng Anh học thuật'],
  );

  const imgHtml = renderToStaticMarkup(
    createElement(TeacherAvatar, {
      name: 'Cô Lê Phương Linh',
      avatarUrl: '/api/v1/public/teachers/abc/avatar',
      size: 'lg',
    }),
  );
  assert.ok(imgHtml.includes('<img'));
  assert.ok(imgHtml.includes('src="/api/v1/public/teachers/abc/avatar"'));
  assert.ok(imgHtml.includes('alt="Cô Lê Phương Linh"'));

  const fallbackHtml = renderToStaticMarkup(
    createElement(TeacherAvatar, {
      name: 'Cô Võ Khánh Vy',
      avatarUrl: null,
      size: 'md',
    }),
  );
  assert.equal(fallbackHtml.includes('<img'), false);
  assert.ok(fallbackHtml.includes('VV'));

  const ranked = [
    {
      teacher: {
        display_name: 'Cô Lê Phương Linh',
        headline: 'IELTS 8.5 Speaking & Writing',
        specialties: 'IELTS Speaking, IELTS Writing',
        bio: 'Luyện thi IELTS',
      },
      matched: true,
    },
    {
      teacher: {
        display_name: 'Thầy Bùi Tiến Dũng',
        headline: 'Phỏng vấn & Công sở',
        specialties: 'Phỏng vấn xin việc, Công sở',
        bio: 'Huấn luyện phỏng vấn',
      },
      matched: false,
    },
  ];
  assert.equal(filterRankedTeachersBySpecialty(ranked, 'all').length, 2);
  assert.equal(filterRankedTeachersBySpecialty(ranked, 'ielts').length, 1);
  assert.equal(
    filterRankedTeachersBySpecialty(ranked, 'ielts')[0]?.teacher.display_name,
    'Cô Lê Phương Linh',
  );
  assert.equal(filterRankedTeachersBySpecialty(ranked, 'career').length, 1);
  assert.equal(
    filterRankedTeachersBySpecialty(ranked, 'career')[0]?.teacher.display_name,
    'Thầy Bùi Tiến Dũng',
  );
});

test('teacher discovery & detail helpers: YouTube embed parser, discovery sort, review histogram, and 7-day schedule columns', () => {
  assert.equal(
    resolveTeacherYoutubeEmbedUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'),
    'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0',
  );
  assert.equal(
    resolveTeacherYoutubeEmbedUrl('https://youtu.be/abc123XYZ_9?t=15'),
    'https://www.youtube-nocookie.com/embed/abc123XYZ_9?rel=0',
  );
  assert.equal(
    resolveTeacherYoutubeEmbedUrl('https://m.youtube.com/shorts/shortID99'),
    'https://www.youtube-nocookie.com/embed/shortID99?rel=0',
  );
  assert.equal(resolveTeacherYoutubeEmbedUrl('https://vimeo.com/123456789'), null);
  assert.equal(resolveTeacherYoutubeEmbedUrl('javascript:alert(1)'), null);
  assert.equal(resolveTeacherYoutubeEmbedUrl(null), null);

  const items = [
    { id: 'a', experience_years: 4, avg_rating: 4.5, review_count: 10 },
    { id: 'b', experience_years: 9, avg_rating: null, review_count: 0 },
    { id: 'c', experience_years: 6, avg_rating: 4.9, review_count: 3 },
  ];
  assert.deepEqual(
    sortTeachersForDiscovery(items, 'default').map((x) => x.id),
    ['a', 'b', 'c'],
  );
  assert.deepEqual(
    sortTeachersForDiscovery(items, 'experience').map((x) => x.id),
    ['b', 'c', 'a'],
  );
  assert.deepEqual(
    sortTeachersForDiscovery(items, 'rating').map((x) => x.id),
    ['c', 'a', 'b'],
  );

  const histogram = computeReviewStarHistogram([
    { satisfaction: 5 },
    { satisfaction: 5 },
    { satisfaction: 5 },
    { satisfaction: 4 },
  ]);
  assert.deepEqual(histogram, [
    { star: 5, count: 3, percentage: 75 },
    { star: 4, count: 1, percentage: 25 },
    { star: 3, count: 0, percentage: 0 },
    { star: 2, count: 0, percentage: 0 },
    { star: 1, count: 0, percentage: 0 },
  ]);
  assert.equal(
    computeReviewStarHistogram([]).every((b) => b.count === 0 && b.percentage === 0),
    true,
  );

  const cols = buildSevenDayScheduleColumns([
    { dayKey: '2026-12-16', slots: ['09:00', '14:00'] },
    { dayKey: '2026-12-18', slots: ['19:00'] },
  ]);
  assert.equal(cols.length, 7);
  assert.deepEqual(
    cols.map((c) => [c.dayKey, c.slots.length]),
    [
      ['2026-12-16', 2],
      ['2026-12-17', 0],
      ['2026-12-18', 1],
      ['2026-12-19', 0],
      ['2026-12-20', 0],
      ['2026-12-21', 0],
      ['2026-12-22', 0],
    ],
  );

  assert.ok(describeTeacherSpecialty('IELTS Speaking').includes('IELTS'));
  assert.ok(describeTeacherSpecialty('Tiếng Anh công việc').includes('email'));
  assert.ok(describeTeacherSpecialty('Kỹ năng khác').includes('CEFR'));
});

test('BookTrialSlotModal helpers: time-of-day grouping (Sáng/Chiều/Tối/Đêm muộn), daytime preference, and week range label', () => {
  const tz = 'Asia/Ho_Chi_Minh';
  const sNight = { id: 's-night', starts_at: '2026-12-17T01:00:00+07:00' };
  const sMorning = { id: 's-morning', starts_at: '2026-12-17T09:00:00+07:00' };
  const sAfternoon = { id: 's-afternoon', starts_at: '2026-12-17T14:30:00+07:00' };
  const sEvening1 = { id: 's-evening-1', starts_at: '2026-12-17T20:00:00+07:00' };
  const sEvening2 = { id: 's-evening-2', starts_at: '2026-12-17T21:00:00+07:00' };
  const slots = [sNight, sMorning, sAfternoon, sEvening1, sEvening2];

  assert.equal(classifySlotTimeOfDay(sNight.starts_at, tz), 'late_night');
  assert.equal(classifySlotTimeOfDay(sMorning.starts_at, tz), 'morning');
  assert.equal(classifySlotTimeOfDay(sAfternoon.starts_at, tz), 'afternoon');
  assert.equal(classifySlotTimeOfDay(sEvening1.starts_at, tz), 'evening');

  const grouped = groupSlotsByTimeOfDay(slots, tz);
  assert.deepEqual(
    grouped.map((b) => [b.period, b.label, b.slots.length]),
    [
      ['morning', 'Sáng', 1],
      ['afternoon', 'Chiều', 1],
      ['evening', 'Tối', 2],
      ['late_night', 'Đêm muộn', 1],
    ],
  );

  // Daytime preference skips 01:00 late_night in favor of 09:00 morning
  assert.equal(pickPreferredSlotForDay(slots, tz)?.id, 's-morning');
  assert.equal(pickPreferredSlotForDay([sNight], tz)?.id, 's-night');
  assert.equal(pickPreferredSlotForDay([], tz), null);

  assert.equal(buildTrialWeekRangeLabel('2026-12-17', '2026-12-23'), '17 – 23/12, 2026');
  assert.equal(buildTrialWeekRangeLabel('2026-12-28', '2027-01-03'), '28/12 – 03/01, 2027');
});

test('noMatchingTeacher uses real availability and preserves existing bookings', () => {
  const teachers = [
    { id: 'busy', specialties: 'Speaking', upcoming_slots_count: 0 },
    { id: 'unknown', specialties: '', upcoming_slots_count: 1 },
  ];
  const target = { level: 'B1', goal: 'career' } as const;
  const list = rankTeachersForPlacement(teachers, target, {
    skill: 'speaking',
    bookedTeacherId: 'busy',
  });
  assert.equal(list[0]?.teacher.id, 'unknown');
  assert.equal(list[0]?.matched, false);
  assert.match(list[0]?.reason ?? '', /tư vấn/);
  assert.equal(resolvePreferredTeacherId(list, 'busy'), 'busy');
  const match = rankTeachersForPlacement(
    [...teachers, { id: 'ready', specialties: 'Business speaking', upcoming_slots_count: 1 }],
    target,
    { skill: 'speaking' },
  );
  assert.equal(match[0]?.teacher.id, 'ready');
  assert.match(match[0]?.reason ?? '', /Nói/);
});
