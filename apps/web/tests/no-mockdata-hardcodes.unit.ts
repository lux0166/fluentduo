import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ApiError } from '../src/api';
import { buildRecurringAvailabilitySlots } from '../src/availability-batch-modal';
import {
  invalidateScheduleLimitsCache,
  loadScheduleLimits,
  resolveSlotQueryRangeMs,
} from '../src/availability-data';
import { errorMessage, formatDynamicPolicyError } from '../src/copy';
import { resolveEnrollmentSelectionNavigation } from '../src/enrollments';
import { resolveCompletionEligibility } from '../src/learner-schedule-utils';
import {
  formatAllowedMeetingHosts,
  getLatestSchedulingPolicy,
  invalidatePlatformPolicyCache,
  isPlatformPolicy,
  loadPlatformPolicy,
  setLatestSchedulingPolicy,
} from '../src/platform-policy';
import {
  formatEvidenceScore,
  resolveRubricMetadata,
  type RubricMetadata,
} from '../src/rubric-catalog';

function walkTsFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      results.push(...walkTsFiles(full));
    } else if (full.endsWith('.ts') || full.endsWith('.tsx')) {
      results.push(full);
    }
  }
  return results;
}

test('formatAllowedMeetingHosts formats empty, single, pair, and multi-host lists cleanly', () => {
  assert.equal(formatAllowedMeetingHosts([]), '');
  assert.equal(formatAllowedMeetingHosts(['  ']), '');
  assert.equal(formatAllowedMeetingHosts(['meet.google.com']), 'meet.google.com');
  assert.equal(
    formatAllowedMeetingHosts(['meet.google.com', 'zoom.us']),
    'meet.google.com hoặc zoom.us',
  );
  assert.equal(
    formatAllowedMeetingHosts(['meet.google.com', 'zoom.us', 'teams.microsoft.com']),
    'meet.google.com, zoom.us hoặc teams.microsoft.com',
  );
});

test('errorMessage and formatDynamicPolicyError use live platform policy without hardcoded business numbers', () => {
  setLatestSchedulingPolicy(undefined);

  // Without a loaded policy, fallback copy never hardcodes 12 giờ / 30 ngày / 2 lần / meet.google.com
  const rescheduleClosed = errorMessage(new ApiError('RESCHEDULE_WINDOW_CLOSED', 422));
  assert.doesNotMatch(rescheduleClosed, /12 giờ/);
  const rescheduleLimit = errorMessage(new ApiError('RESCHEDULE_LIMIT_REACHED', 422));
  assert.doesNotMatch(rescheduleLimit, /2 lần/);
  const bookingTime = errorMessage(new ApiError('INVALID_BOOKING_TIME', 422));
  assert.doesNotMatch(bookingTime, /2 giờ|30 ngày/);
  const meetingUrl = errorMessage(new ApiError('INVALID_MEETING_URL', 422));
  assert.doesNotMatch(meetingUrl, /meet\.google\.com|zoom\.us/);

  // With a live non-default policy loaded from /api/v1/public/policy, exact server values render
  setLatestSchedulingPolicy({
    min_advance_booking_hours: 4,
    max_booking_days: 60,
    refund_notice_hours: 24,
    reschedule_notice_hours: 18,
    max_student_reschedules: 5,
    allowed_meeting_hosts: ['classroom.fluentduo.vn', 'meet.example.edu'],
  });

  assert.match(errorMessage(new ApiError('RESCHEDULE_WINDOW_CLOSED', 422)), /18 giờ/);
  assert.match(errorMessage(new ApiError('RESCHEDULE_LIMIT_REACHED', 422)), /5 lần/);
  assert.match(errorMessage(new ApiError('INVALID_BOOKING_TIME', 422)), /4 giờ.*60 ngày/);
  assert.match(
    errorMessage(new ApiError('INVALID_MEETING_URL', 422)),
    /classroom\.fluentduo\.vn hoặc meet\.example\.edu/,
  );

  // Explicit policy override works cleanly
  assert.equal(
    formatDynamicPolicyError('INVALID_MEETING_URL', {
      min_advance_booking_hours: 1,
      max_booking_days: 14,
      refund_notice_hours: 6,
      reschedule_notice_hours: 6,
      max_student_reschedules: 3,
      allowed_meeting_hosts: [],
    }),
    undefined,
  );

  setLatestSchedulingPolicy(undefined);
});

test('loadPlatformPolicy deduplicates concurrent calls, caches result, updates latest policy, and invalidates cleanly', async () => {
  invalidatePlatformPolicyCache();
  let calls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    calls += 1;
    return new Response(
      JSON.stringify({
        min_advance_booking_hours: 3,
        max_booking_days: 45,
        refund_notice_hours: 24,
        reschedule_notice_hours: 16,
        max_student_reschedules: 4,
        noshow_grace_minutes: 10,
        allowed_meeting_hosts: ['meet.google.com'],
        standard_lesson_duration_minutes: 50,
        referral_reward_vnd: 150_000,
        referral_min_order_vnd: 300_000,
        referral_valid_days: 60,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const c1 = new AbortController();
    const c2 = new AbortController();
    const [p1, p2] = await Promise.all([
      loadPlatformPolicy(c1.signal),
      loadPlatformPolicy(c2.signal),
    ]);
    assert.equal(calls, 1);
    assert.equal(p1.refund_notice_hours, 24);
    assert.equal(p2.max_booking_days, 45);
    assert.equal(getLatestSchedulingPolicy()?.reschedule_notice_hours, 16);

    // Subsequent call uses cache
    const p3 = await loadPlatformPolicy(new AbortController().signal);
    assert.equal(calls, 1);
    assert.equal(p3.referral_reward_vnd, 150_000);

    // Invalidation clears cache & latest scheduling policy
    invalidatePlatformPolicyCache();
    assert.equal(getLatestSchedulingPolicy(), undefined);
    await loadPlatformPolicy(new AbortController().signal);
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
    invalidatePlatformPolicyCache();
  }
});

test('loadPlatformPolicy rejects malformed non-policy payloads without caching or crashing consumers', async () => {
  invalidatePlatformPolicyCache();
  assert.equal(isPlatformPolicy(null), false);
  assert.equal(isPlatformPolicy({ items: [], next_cursor: null }), false);
  assert.equal(
    isPlatformPolicy({
      min_advance_booking_hours: 2,
      max_booking_days: 30,
      refund_notice_hours: 12,
      reschedule_notice_hours: 12,
      max_student_reschedules: 2,
      noshow_grace_minutes: 15,
      standard_lesson_duration_minutes: 60,
      referral_reward_vnd: 100_000,
      referral_min_order_vnd: 200_000,
      referral_valid_days: 90,
      allowed_meeting_hosts: [123],
    }),
    false,
  );
  // Missing noshow_grace_minutes or non-positive max_booking_days must also fail
  assert.equal(
    isPlatformPolicy({
      min_advance_booking_hours: 2,
      max_booking_days: 30,
      refund_notice_hours: 12,
      reschedule_notice_hours: 12,
      max_student_reschedules: 2,
      standard_lesson_duration_minutes: 60,
      referral_reward_vnd: 100_000,
      referral_min_order_vnd: 200_000,
      referral_valid_days: 90,
      allowed_meeting_hosts: ['meet.google.com'],
    }),
    false,
  );
  assert.equal(
    isPlatformPolicy({
      min_advance_booking_hours: 2,
      max_booking_days: 0,
      refund_notice_hours: 12,
      reschedule_notice_hours: 12,
      max_student_reschedules: 2,
      noshow_grace_minutes: 15,
      standard_lesson_duration_minutes: 60,
      referral_reward_vnd: 100_000,
      referral_min_order_vnd: 200_000,
      referral_valid_days: 90,
      allowed_meeting_hosts: ['meet.google.com'],
    }),
    false,
  );

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(JSON.stringify({ items: [], next_cursor: null }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;

  try {
    await assert.rejects(
      () => loadPlatformPolicy(new AbortController().signal),
      /INVALID_PLATFORM_POLICY/,
    );
    assert.equal(getLatestSchedulingPolicy(), undefined);
  } finally {
    globalThis.fetch = originalFetch;
    invalidatePlatformPolicyCache();
  }
});

test('resolveRubricMetadata prefers attached and API catalog and contains no hardcoded demo/IELTS fallback catalog', () => {
  const ieltsFromApi: RubricMetadata = {
    version: 'ielts-academic-v1',
    program: 'ielts_academic',
    title: 'IELTS Academic v1',
    scale_min: 0,
    scale_max: 9,
    step: 0.5,
    unit_label: 'band',
    aggregation_rule: 'mean_half_band',
    review_status: 'approved',
  };

  assert.equal(resolveRubricMetadata('ielts-academic-v1', [ieltsFromApi]).scale_max, 9);
  assert.equal(
    resolveRubricMetadata('ielts-academic-v1', undefined, ieltsFromApi).unit_label,
    'band',
  );
  // Without API catalog or attached metadata, unknown versions do NOT silently invent IELTS/demo rubrics
  const unknown = resolveRubricMetadata('historical-demo-v0');
  assert.equal(unknown.title, 'historical-demo-v0');
  assert.doesNotMatch(unknown.title, /Historical demo rubric/i);
  assert.equal(resolveRubricMetadata('internal-v1').title, 'Thang điểm nội bộ');
});

test('resolveSlotQueryRangeMs uses live server max_range_ms and falls back safely when missing or invalid', () => {
  assert.equal(resolveSlotQueryRangeMs({ max_range_ms: 45 * 86_400_000 }), 45 * 86_400_000);
  assert.equal(resolveSlotQueryRangeMs({ max_range_ms: 0 }), 14 * 86_400_000);
  assert.equal(resolveSlotQueryRangeMs(null), 14 * 86_400_000);
  assert.equal(resolveSlotQueryRangeMs(undefined), 14 * 86_400_000);
});

test('apps/web/src contains zero removed demo/sandbox/fallback mock artifacts', () => {
  const srcDir = path.join(import.meta.dirname, '..', 'src');
  assert.equal(existsSync(path.join(srcDir, 'billing-demo-checkout.tsx')), false);

  const files = walkTsFiles(srcDir);
  const forbiddenPatterns: ReadonlyArray<{ label: string; regex: RegExp }> = [
    { label: 'DemoCardCheckoutPanel', regex: /\bDemoCardCheckoutPanel\b/ },
    { label: 'DEMO_CARD_PRESETS', regex: /\bDEMO_CARD_PRESETS\b/ },
    { label: 'FALLBACK_RUBRICS', regex: /\bFALLBACK_RUBRICS\b/ },
    { label: 'historical-demo-v0', regex: /historical-demo-v0/ },
    { label: 'FALLBACK_BARS', regex: /\bFALLBACK_BARS\b/ },
    { label: 'TRACK_PHASE_TEMPLATES', regex: /\bTRACK_PHASE_TEMPLATES\b/ },
    { label: 'STUDIO_PROGRESS_STAGES', regex: /\bSTUDIO_PROGRESS_STAGES\b/ },
    { label: 'startProgressTicker', regex: /\bstartProgressTicker\b/ },
    { label: 'placeholder Meet room', regex: /abc-defg-hij/ },
    { label: 'fixture speaking demo notice', regex: /Chế độ demo · chỉ minh họa hiển thị/ },
    { label: 'fixture speaking demo button', regex: /Đồng ý gửi bản ghi demo/ },
    { label: 'fixture speaking result label', regex: /Kết quả Nói minh họa/ },
  ];

  for (const file of files) {
    const content = readFileSync(file, 'utf8');
    const rel = path.relative(srcDir, file);
    for (const rule of forbiddenPatterns) {
      assert.equal(
        rule.regex.test(content),
        false,
        `Forbidden artifact "${rule.label}" found in apps/web/src/${rel}`,
      );
    }
  }

  const learnerBilling = readFileSync(path.join(srcDir, 'learner-billing.tsx'), 'utf8');
  assert.doesNotMatch(learnerBilling, /100\.000\s*VND/);

  const gcalCard = readFileSync(path.join(srcDir, 'teacher-google-calendar-card.tsx'), 'utf8');
  assert.doesNotMatch(gcalCard, /mode === 'sandbox'/);

  for (const file of ['teacher-lesson.tsx', 'lesson-completion.tsx', 'lesson-dispute-modal.tsx']) {
    const content = readFileSync(path.join(srcDir, file), 'utf8');
    assert.doesNotMatch(content, /15 phút/, `Hardcoded "15 phút" found in apps/web/src/${file}`);
  }
});

test('resolveCompletionEligibility honors dynamic lesson actions.noshow_grace_minutes and platform policy', () => {
  setLatestSchedulingPolicy(undefined);
  const startsAt = '2026-12-10T10:00:00.000Z';
  const endsAt = '2026-12-10T11:00:00.000Z';

  // Lesson with custom 5-minute grace unlocks at 10:05, not hardcoded 10:15
  const shortGrace = {
    status: 'scheduled' as const,
    starts_at: startsAt,
    ends_at: endsAt,
    actions: { noshow_grace_minutes: 5 },
  };
  assert.equal(
    resolveCompletionEligibility(shortGrace, Date.parse('2026-12-10T10:04:59.000Z')).canMarkNoShow,
    false,
  );
  const at5m = resolveCompletionEligibility(shortGrace, Date.parse('2026-12-10T10:05:00.000Z'));
  assert.equal(at5m.canMarkNoShow, true);
  assert.equal(at5m.noshowGraceMinutes, 5);

  // Lesson with custom 30-minute grace stays locked at 10:20
  const longGrace = {
    status: 'scheduled' as const,
    starts_at: startsAt,
    ends_at: endsAt,
    actions: { noshow_grace_minutes: 30 },
  };
  const at20m = resolveCompletionEligibility(longGrace, Date.parse('2026-12-10T10:20:00.000Z'));
  assert.equal(at20m.canMarkNoShow, false);
  assert.equal(at20m.noshowGraceMinutes, 30);

  // Policy fallback when lesson.actions does not include noshow_grace_minutes
  setLatestSchedulingPolicy({
    min_advance_booking_hours: 2,
    max_booking_days: 30,
    refund_notice_hours: 12,
    reschedule_notice_hours: 12,
    max_student_reschedules: 2,
    noshow_grace_minutes: 20,
    allowed_meeting_hosts: ['meet.google.com'],
  });
  const fromPolicy = resolveCompletionEligibility(
    { status: 'scheduled', starts_at: startsAt, ends_at: endsAt },
    Date.parse('2026-12-10T10:19:59.000Z'),
  );
  assert.equal(fromPolicy.canMarkNoShow, false);
  assert.equal(fromPolicy.noshowGraceMinutes, 20);
  setLatestSchedulingPolicy(undefined);
});

test('formatEvidenceScore preserves IELTS band formatting with or without loaded rubric catalog', () => {
  const ielts: RubricMetadata = {
    version: 'ielts-academic-v1',
    program: 'ielts_academic',
    title: 'IELTS Academic',
    scale_min: 0,
    scale_max: 9,
    step: 0.5,
    unit_label: 'band',
    aggregation_rule: 'mean_half_band',
    review_status: 'approved',
  };
  assert.equal(
    formatEvidenceScore(
      6.5,
      { source_rubric_version: 'ielts-academic-v1', source_unit_label: 'band' },
      [ielts],
    ),
    'Band 6,5/9',
  );
  assert.equal(
    formatEvidenceScore(6.5, {
      source_rubric_version: 'ielts-academic-v1',
      source_unit_label: 'band',
    }),
    'Band 6,5',
  );
  assert.equal(formatEvidenceScore(82, { source_rubric_version: 'internal-v1' }), '82/100');
});

test('buildRecurringAvailabilitySlots respects dynamic minDurationMinutes instead of hardcoded 60 minutes', () => {
  const valid30 = buildRecurringAvailabilitySlots({
    selectedDays: [0],
    startTime: '09:00',
    endTime: '09:30',
    weeks: 2,
    recurringBaseWeek: '2026-12-14',
    timezone: 'Asia/Ho_Chi_Minh',
    minDurationMinutes: 25,
  });
  assert.equal(valid30.error, undefined);
  assert.equal(valid30.slots?.length, 2);

  const tooShort = buildRecurringAvailabilitySlots({
    selectedDays: [0],
    startTime: '09:00',
    endTime: '09:20',
    weeks: 2,
    recurringBaseWeek: '2026-12-14',
    timezone: 'Asia/Ho_Chi_Minh',
    minDurationMinutes: 25,
  });
  assert.match(tooShort.error ?? '', /25 phút/);

  const customMin = buildRecurringAvailabilitySlots({
    selectedDays: [0],
    startTime: '09:00',
    endTime: '09:45',
    weeks: 2,
    recurringBaseWeek: '2026-12-14',
    timezone: 'Asia/Ho_Chi_Minh',
    minDurationMinutes: 60,
  });
  assert.match(customMin.error ?? '', /60 phút/);
});

test('loadPlatformPolicy retries transparently when cache is invalidated mid-flight for an active caller', async () => {
  invalidatePlatformPolicyCache();
  let calls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    const callNumber = calls;
    if (callNumber === 1) {
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {
          once: true,
        });
      });
    }
    return Promise.resolve(
      new Response(
        JSON.stringify({
          min_advance_booking_hours: 4,
          max_booking_days: 60,
          refund_notice_hours: 24,
          reschedule_notice_hours: 18,
          max_student_reschedules: 3,
          noshow_grace_minutes: 20,
          allowed_meeting_hosts: ['meet.google.com'],
          standard_lesson_duration_minutes: 50,
          referral_reward_vnd: 150_000,
          referral_min_order_vnd: 300_000,
          referral_valid_days: 45,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  }) as typeof fetch;

  try {
    const caller = new AbortController();
    const pending = loadPlatformPolicy(caller.signal);
    assert.equal(calls, 1);

    // Mid-flight invalidation (e.g. login clearSessionToken or admin saving settings)
    invalidatePlatformPolicyCache();

    const resolved = await pending;
    assert.equal(calls, 2);
    assert.equal(resolved.refund_notice_hours, 24);
    assert.equal(getLatestSchedulingPolicy()?.refund_notice_hours, 24);
  } finally {
    globalThis.fetch = originalFetch;
    invalidatePlatformPolicyCache();
  }
});

test('loadScheduleLimits retries transparently on mid-flight invalidation and clears latest scheduling policy', async () => {
  invalidateScheduleLimitsCache();
  let calls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((_input: RequestInfo | URL, init?: RequestInit) => {
    calls += 1;
    const callNumber = calls;
    if (callNumber === 1) {
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        if (signal?.aborted) {
          reject(new DOMException('Aborted', 'AbortError'));
          return;
        }
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), {
          once: true,
        });
      });
    }
    return Promise.resolve(
      new Response(
        JSON.stringify({
          min_availability_ms: 1_800_000,
          max_range_ms: 45 * 86_400_000,
          min_advance_booking_hours: 3,
          max_booking_days: 45,
          refund_notice_hours: 18,
          reschedule_notice_hours: 16,
          max_student_reschedules: 4,
          noshow_grace_minutes: 10,
          allowed_meeting_hosts: ['zoom.us'],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
  }) as typeof fetch;

  try {
    const caller = new AbortController();
    const pending = loadScheduleLimits(caller.signal);
    assert.equal(calls, 1);

    invalidateScheduleLimitsCache();

    const resolved = await pending;
    assert.equal(calls, 2);
    assert.equal(resolved.max_booking_days, 45);
    assert.equal(getLatestSchedulingPolicy()?.max_booking_days, 45);

    invalidateScheduleLimitsCache();
    assert.equal(getLatestSchedulingPolicy(), undefined);
  } finally {
    globalThis.fetch = originalFetch;
    invalidateScheduleLimitsCache();
  }
});

test('public legal and landing pages contain zero leaked code enums or unslop copy tells', () => {
  const srcDir = path.join(import.meta.dirname, '..', 'src');
  const publicLegal = readFileSync(path.join(srcDir, 'public-legal.tsx'), 'utf8');
  assert.doesNotMatch(publicLegal, /\(teacher_no_show\)/);
  assert.doesNotMatch(publicLegal, /catalog-kicker/);

  const publicCatalog = readFileSync(path.join(srcDir, 'public-catalog.tsx'), 'utf8');
  assert.doesNotMatch(publicCatalog, /catalog-kicker/);

  const landingLesson = readFileSync(path.join(srcDir, 'landing-journey-lesson.tsx'), 'utf8');
  assert.doesNotMatch(landingLesson, /trên hệ thống/);

  const landingRoadmap = readFileSync(path.join(srcDir, 'landing-journey-roadmap.tsx'), 'utf8');
  assert.doesNotMatch(landingRoadmap, /từ hệ thống/);
});

test('resolveEnrollmentSelectionNavigation never reverts an in-flight route transition back to the outgoing route', () => {
  const sameRoute = resolveEnrollmentSelectionNavigation({
    scope: 'student:schedule',
    selectedEnrollmentId: 'enr-2',
    routePathname: '/student/lich-hoc',
    routeParams: new URLSearchParams('tuan=2026-10-19&foo=1'),
    resetParamsOnEnrollmentChange: ['tuan', 'dat'],
    browserLocation: { pathname: '/student/lich-hoc', search: '?tuan=2026-10-19&foo=1' },
    syncedWithBrowserHistory: true,
  });
  assert.equal(sameRoute.kind, 'set-params');
  assert.equal(sameRoute.params.get('ho-so'), 'enr-2');
  assert.equal(sameRoute.params.get('tuan'), null);
  assert.equal(sameRoute.params.get('foo'), '1');

  const inWorkspaceTransition = resolveEnrollmentSelectionNavigation({
    scope: 'student:schedule',
    selectedEnrollmentId: 'enr-2',
    routePathname: '/student/lich-hoc',
    routeParams: new URLSearchParams('tuan=2026-10-19'),
    resetParamsOnEnrollmentChange: ['tuan'],
    browserLocation: { pathname: '/student', search: '' },
    syncedWithBrowserHistory: true,
  });
  assert.deepEqual(inWorkspaceTransition, {
    kind: 'navigate',
    pathname: '/student',
    search: '?ho-so=enr-2',
  });

  const leavingWorkspace = resolveEnrollmentSelectionNavigation({
    scope: 'student:schedule',
    selectedEnrollmentId: 'enr-2',
    routePathname: '/student/lich-hoc',
    routeParams: new URLSearchParams(),
    resetParamsOnEnrollmentChange: [],
    browserLocation: { pathname: '/dang-nhap', search: '' },
    syncedWithBrowserHistory: true,
  });
  assert.deepEqual(leavingWorkspace, { kind: 'ignore' });

  const memoryRouter = resolveEnrollmentSelectionNavigation({
    scope: 'student:schedule',
    selectedEnrollmentId: 'enr-2',
    routePathname: '/student/lich-hoc',
    routeParams: new URLSearchParams('tuan=2026-10-19'),
    resetParamsOnEnrollmentChange: ['tuan'],
    browserLocation: { pathname: '/', search: '' },
    syncedWithBrowserHistory: false,
  });
  assert.equal(memoryRouter.kind, 'set-params');
  assert.equal(memoryRouter.params.get('ho-so'), 'enr-2');
  assert.equal(memoryRouter.params.get('tuan'), null);
});
