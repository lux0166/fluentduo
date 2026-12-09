import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import {
  availabilityInput,
  localAvailabilityTime,
  localDateTimeToIsoInTimezone,
  validateMaxLessonsPerDay,
} from '../src/availability-data';
import { buildRecurringAvailabilitySlots } from '../src/availability-batch-modal';
import { buildWeekSlotQueryWindow, countWeekSlotsByDay } from '../src/booking-calendar';
import { groupPreviewSlotsByDay } from '../src/classroom-booking-api';
import { EnrollmentChangeActions } from '../src/enrollment-change-modal';
import {
  EnrollmentHandoffNotesCard,
  validateHandoffNoteInput,
} from '../src/enrollment-handoff-notes';
import { LessonAttendanceLogCard, formatAttendanceDuration } from '../src/lesson-attendance-log';
import { LessonDisputeActions } from '../src/lesson-dispute-modal';
import {
  buildTimetableModel,
  countActiveLessons,
  lessonPeriod,
  resolveCompletionEligibility,
} from '../src/learner-schedule-utils';
import { minutesOfDayInTimezone } from '../src/teacher-schedule-data';
import { TrialOfferCard } from '../src/trial-offer-cta';
import type { Enrollment, Lesson } from '../src/api';

function makeLesson(overrides: Partial<Lesson> = {}): Lesson {
  return {
    id: 'les-1',
    enrollment_id: 'enr-1',
    student_id: 'stu-1',
    teacher_id: 'tea-1',
    availability_id: 'ava-1',
    starts_at: '2026-12-10T10:00:00.000Z',
    ends_at: '2026-12-10T11:00:00.000Z',
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: null,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    version: 1,
    created_at: '2026-12-01T00:00:00.000Z',
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    ...overrides,
  };
}

function makeEnrollment(overrides: Partial<Enrollment> = {}): Enrollment {
  return {
    id: 'enr-1',
    student_id: 'stu-1',
    course_id: 'crs-1',
    mentor_id: 'tea-1',
    status: 'active',
    course_title_snapshot: 'Giao tiếp 1-1',
    package_units_snapshot: 1,
    agreed_price_vnd: 0,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'ready',
    version: 1,
    created_at: '2026-12-01T00:00:00.000Z',
    ...overrides,
  } as Enrollment;
}

test('M-P1-13: timezone conversion across availability, recurring slots, learner schedule, and teacher timeline respects explicit IANA timezone (no +7h split-brain)', () => {
  // 2026-12-10T14:00:00Z is 09:00 in America/New_York (EST UTC-5) and 21:00 in Asia/Ho_Chi_Minh (UTC+7)
  const utcIso = '2026-12-10T14:00:00.000Z';
  assert.equal(localAvailabilityTime(utcIso, 'America/New_York'), '2026-12-10T09:00');
  assert.equal(localAvailabilityTime(utcIso, 'Asia/Ho_Chi_Minh'), '2026-12-10T21:00');

  assert.equal(
    localDateTimeToIsoInTimezone('2026-12-10T09:00', 'America/New_York'),
    '2026-12-10T14:00:00.000Z',
  );

  const parsedNy = availabilityInput(
    { starts_at: '2026-12-10T09:00', ends_at: '2026-12-10T11:00' },
    { min_availability_ms: 1_500_000, max_range_ms: 2_592_000_000 },
    undefined,
    'America/New_York',
  );
  assert.deepEqual(parsedNy.errors, {});
  assert.equal(parsedNy.body?.starts_at, '2026-12-10T14:00:00.000Z');
  assert.equal(parsedNy.body?.ends_at, '2026-12-10T16:00:00.000Z');

  // Batch recurring slots respect IANA timezone instead of hardcoded +07:00
  const recurringNy = buildRecurringAvailabilitySlots({
    selectedDays: [0],
    startTime: '09:00',
    endTime: '11:00',
    weeks: 2,
    recurringBaseWeek: '2026-12-07',
    timezone: 'America/New_York',
  });
  assert.equal(recurringNy.error, undefined);
  assert.equal(recurringNy.slots?.[0]?.starts_at, '2026-12-07T14:00:00.000Z');
  assert.equal(recurringNy.slots?.[0]?.ends_at, '2026-12-07T16:00:00.000Z');

  // Learner schedule period & Teacher timeline minutes match America/New_York (09:00 => morning, 540 min)
  assert.equal(lessonPeriod(utcIso, 'America/New_York'), 'morning');
  assert.equal(lessonPeriod(utcIso, 'Asia/Ho_Chi_Minh'), 'evening');
  assert.equal(minutesOfDayInTimezone(utcIso, 'America/New_York'), 9 * 60);
  assert.equal(minutesOfDayInTimezone(utcIso, 'Asia/Ho_Chi_Minh'), 21 * 60);

  const modelNy = buildTimetableModel(
    [makeLesson({ starts_at: utcIso, ends_at: '2026-12-10T15:00:00.000Z' })],
    '2026-12-07',
    '2026-12-10',
    'America/New_York',
  );
  assert.equal(modelNy.cells.morning.get('2026-12-10')?.length, 1);
  assert.equal(modelNy.cells.evening.get('2026-12-10')?.length, 0);
});

test('M-P2-11: buildWeekSlotQueryWindow extends query past Sunday midnight and countWeekSlotsByDay buckets Sunday 23:30-00:30 accurately', () => {
  const window = buildWeekSlotQueryWindow('2026-12-07', 'Asia/Ho_Chi_Minh');
  // Monday 00:00 VN = 2026-12-06T17:00:00.000Z; Sunday + 1 day midnight + 2h pad = 2026-12-13T19:00:00.000Z
  assert.equal(window.from, '2026-12-06T17:00:00.000Z');
  assert.equal(window.to, '2026-12-13T19:00:00.000Z');

  const slots = [
    // Sunday 2026-12-13 23:30 VN -> Monday 2026-12-14 00:30 VN
    {
      availability_id: 'a1',
      teacher_id: 't1',
      starts_at: '2026-12-13T16:30:00.000Z',
      ends_at: '2026-12-13T17:30:00.000Z',
    },
    // Monday 2026-12-14 00:30 VN (next week -> must NOT be counted in this week!)
    {
      availability_id: 'a2',
      teacher_id: 't1',
      starts_at: '2026-12-13T17:30:00.000Z',
      ends_at: '2026-12-13T18:30:00.000Z',
    },
  ];
  const counts = countWeekSlotsByDay(
    slots,
    '2026-12-07',
    '2026-12-07',
    '2026-12-31',
    'Asia/Ho_Chi_Minh',
  );
  assert.equal(counts.get('2026-12-13'), 1);
  assert.equal(counts.has('2026-12-14'), false);
});

test('M-P1-16: resolveCompletionEligibility unlocks no_show at starts_at + 15m and gates attended until ends_at', () => {
  const lesson = makeLesson({
    starts_at: '2026-12-10T10:00:00.000Z',
    ends_at: '2026-12-10T11:00:00.000Z',
  });

  const tooEarly = resolveCompletionEligibility(lesson, Date.parse('2026-12-10T10:14:59.000Z'));
  assert.equal(tooEarly.canComplete, false);
  assert.equal(tooEarly.canMarkNoShow, false);
  assert.equal(tooEarly.canMarkAttended, false);

  const after15m = resolveCompletionEligibility(lesson, Date.parse('2026-12-10T10:15:00.000Z'));
  assert.equal(after15m.canComplete, true);
  assert.equal(after15m.canMarkNoShow, true);
  assert.equal(after15m.canMarkAttended, false);
  assert.equal(after15m.defaultAttendance, 'no_show');

  const afterEnd = resolveCompletionEligibility(lesson, Date.parse('2026-12-10T11:00:00.000Z'));
  assert.equal(afterEnd.canComplete, true);
  assert.equal(afterEnd.canMarkNoShow, true);
  assert.equal(afterEnd.canMarkAttended, true);
  assert.equal(afterEnd.defaultAttendance, 'attended');
});

test('M-P3-01..04: max_lessons_per_day validation, active count excluding cancelled, dynamic trial duration, free trial pause hiding', () => {
  assert.equal(validateMaxLessonsPerDay(''), null);
  assert.equal(validateMaxLessonsPerDay('1'), null);
  assert.equal(validateMaxLessonsPerDay('20'), null);
  assert.ok(validateMaxLessonsPerDay('0'));
  assert.ok(validateMaxLessonsPerDay('21'));
  assert.ok(validateMaxLessonsPerDay('2.5'));
  assert.ok(validateMaxLessonsPerDay('abc'));

  assert.equal(
    countActiveLessons([
      { status: 'scheduled' },
      { status: 'completed' },
      { status: 'cancelled' },
      { status: 'no_show' },
    ]),
    3,
  );

  // Dynamic duration (45 phút, NOT hardcoded 60 phút) on TrialOfferCard
  const trialHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(TrialOfferCard, {
        variant: 'bento-highlight',
        offer: {
          units: 1,
          course: {
            id: 'c-trial',
            code: 'TRIAL-45',
            title: 'Học thử 45 phút',
            description: 'Thử học',
            syllabus_json: [],
            cefr_from: 'A1',
            cefr_to: 'A2',
            package_units: 1,
            lesson_duration_minutes: 45,
            credit_validity_days: 30,
            price_vnd: 0,
            onboarding_policy: 'flexible',
            is_trial_eligible: true,
            is_public: true,
            cover_image_url: null,
            active: true,
            version: 1,
            created_at: '2026-12-01T00:00:00.000Z',
            already_enrolled: false,
            active_enrollment_id: null,
          } as Parameters<typeof TrialOfferCard>[0]['offer'] extends infer O
            ? O extends { course: infer C }
              ? C
              : never
            : never,
        },
      }),
    ),
  );
  assert.ok(trialHtml.includes('45 phút'));
  assert.equal(trialHtml.includes('60 phút'), false);

  // Hide Xin bảo lưu on ANY free 0 VND trial even when package_units_snapshot > 1
  const freeMultiUnitHtml = renderToStaticMarkup(
    createElement(EnrollmentChangeActions, {
      enrollment: makeEnrollment({ agreed_price_vnd: 0, package_units_snapshot: 2 }),
    }),
  );
  assert.equal(freeMultiUnitHtml.includes('Xin bảo lưu'), false);

  // Paid enrollment still shows Xin bảo lưu
  const paidHtml = renderToStaticMarkup(
    createElement(EnrollmentChangeActions, {
      enrollment: makeEnrollment({ agreed_price_vnd: 2_400_000, package_units_snapshot: 12 }),
    }),
  );
  assert.ok(paidHtml.includes('Xin bảo lưu'));
});

test('03 Gaps 2.2, 2.3, 8.3 & M-P2-20: public preview grouping, feedback public opt-in, attendance log, and teacher handoff notes', () => {
  const grouped = groupPreviewSlotsByDay(
    [
      { starts_at: '2026-12-10T02:00:00.000Z', ends_at: '2026-12-10T03:00:00.000Z' },
      { starts_at: '2026-12-10T03:00:00.000Z', ends_at: '2026-12-10T04:00:00.000Z' },
      { starts_at: '2026-12-11T02:00:00.000Z', ends_at: '2026-12-11T03:00:00.000Z' },
    ],
    'Asia/Ho_Chi_Minh',
  );
  assert.equal(grouped.length, 2);
  assert.equal(grouped[0]?.dayKey, '2026-12-10');
  assert.equal(grouped[0]?.slots.length, 2);
  assert.equal(grouped[1]?.dayKey, '2026-12-11');

  assert.equal(formatAttendanceDuration(0), '0 giây');
  assert.equal(formatAttendanceDuration(45), '45 giây');
  assert.equal(formatAttendanceDuration(125), '2 phút 5 giây');

  assert.ok(validateHandoffNoteInput({ summary: '   ' }));
  assert.equal(validateHandoffNoteInput({ summary: 'Học viên cần ôn kỹ phát âm đuôi -ed' }), null);

  // SSR render checks for AttendanceLogCard, HandoffNotesCard, LessonFeedback, LessonDisputeActions
  const attendanceHtml = renderToStaticMarkup(
    createElement(LessonAttendanceLogCard, { lessonId: 'les-1' }),
  );
  assert.ok(typeof attendanceHtml === 'string');

  const handoffHtml = renderToStaticMarkup(
    createElement(EnrollmentHandoffNotesCard, { enrollmentId: 'enr-1', canCreate: true }),
  );
  assert.ok(handoffHtml.includes('Ghi chú bàn giao'));

  // Verify public review opt-in checkbox in LessonFeedback and student calendar sync in LearnerSchedule
  const srcRoot = path.resolve(import.meta.dirname, '..', 'src');
  const feedbackSrc = readFileSync(path.join(srcRoot, 'lesson-feedback.tsx'), 'utf8');
  assert.ok(feedbackSrc.includes('Hiển thị nhận xét ẩn danh trên hồ sơ giáo viên'));
  assert.ok(feedbackSrc.includes('is_public'));

  const learnerScheduleSrc = readFileSync(path.join(srcRoot, 'learner-schedule.tsx'), 'utf8');
  assert.ok(learnerScheduleSrc.includes('Đồng bộ lịch (webcal / .ics)'));
  assert.ok(learnerScheduleSrc.includes('rotateStudentCalendarFeedToken'));

  const publicCatalogSrc = readFileSync(path.join(srcRoot, 'public-catalog.tsx'), 'utf8');
  assert.ok(publicCatalogSrc.includes('Khung giờ trống 7 ngày tới'));
  assert.ok(publicCatalogSrc.includes('Đánh giá xác thực từ học viên'));

  const disputeHtml = renderToStaticMarkup(
    createElement(LessonDisputeActions, {
      lesson: makeLesson({
        actions: {
          cancellation: null,
          can_reschedule: false,
          reschedule_block: null,
          reschedule_limit: null,
          reschedule_notice_hours: null,
          reschedule_teacher_id: null,
          can_edit_meeting: false,
          can_report_teacher_no_show: true,
          can_open_dispute: false,
          reason_max_length: 1000,
          earliest_slot: '2026-12-10T10:00:00.000Z',
          latest_slot: '2026-12-20T10:00:00.000Z',
        },
      }),
      onChanged: () => undefined,
      onReload: () => undefined,
    }),
  );
  assert.ok(disputeHtml.includes('Báo giáo viên vắng'));
});
