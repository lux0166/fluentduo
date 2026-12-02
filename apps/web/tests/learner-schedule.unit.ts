import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Lesson } from '../src/api';
import {
  buildTimetableModel,
  buildWeekDays,
  formatStudyDuration,
  formatWeekHeading,
  lessonPeriod,
  meetingLinkLabel,
  parseScheduleWeek,
  teacherInitials,
  vietnamHour,
} from '../src/learner-schedule-utils';

function makeLesson(overrides: Partial<Lesson> = {}): Lesson {
  return {
    id: 'lesson-1',
    enrollment_id: 'enr-1',
    student_id: 'stu-1',
    teacher_id: 'tea-1',
    availability_id: 'ava-1',
    starts_at: '2026-10-20T12:00:00Z', // 19:00 GMT+7 (Tuesday evening)
    ends_at: '2026-10-20T13:00:00Z',
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: null,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    version: 1,
    created_at: '2026-10-15T00:00:00Z',
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
    ...overrides,
  };
}

test('vietnamHour and lessonPeriod bucket UTC instants strictly in Asia/Ho_Chi_Minh (GMT+7)', () => {
  // 17:00Z == 00:00 GMT+7 (next calendar day, early period)
  assert.equal(vietnamHour('2026-10-19T17:00:00Z'), 0);
  assert.equal(lessonPeriod('2026-10-19T17:00:00Z'), 'early');

  // 22:59Z == 05:59 GMT+7 (early)
  assert.equal(vietnamHour('2026-10-19T22:59:00Z'), 5);
  assert.equal(lessonPeriod('2026-10-19T22:59:00Z'), 'early');

  // 23:00Z == 06:00 GMT+7 (morning)
  assert.equal(vietnamHour('2026-10-19T23:00:00Z'), 6);
  assert.equal(lessonPeriod('2026-10-19T23:00:00Z'), 'morning');

  // 04:59Z == 11:59 GMT+7 (morning)
  assert.equal(lessonPeriod('2026-10-20T04:59:00Z'), 'morning');

  // 05:00Z == 12:00 GMT+7 (afternoon)
  assert.equal(lessonPeriod('2026-10-20T05:00:00Z'), 'afternoon');

  // 10:59Z == 17:59 GMT+7 (afternoon)
  assert.equal(lessonPeriod('2026-10-20T10:59:00Z'), 'afternoon');

  // 11:00Z == 18:00 GMT+7 (evening)
  assert.equal(lessonPeriod('2026-10-20T11:00:00Z'), 'evening');

  // 16:30Z == 23:30 GMT+7 (evening)
  assert.equal(lessonPeriod('2026-10-20T16:30:00Z'), 'evening');
});

test('buildWeekDays returns 7 Monday-Sunday columns with today, past, and weekend flags', () => {
  const days = buildWeekDays('2026-10-19', '2026-10-24');
  assert.equal(days.length, 7);
  assert.equal(days[0]?.key, '2026-10-19');
  assert.equal(days[0]?.shortLabel, 'T2');
  assert.equal(days[0]?.fullLabel, 'Thứ 2');
  assert.equal(days[0]?.isPast, true);
  assert.equal(days[0]?.isToday, false);
  assert.equal(days[0]?.isWeekend, false);

  assert.equal(days[5]?.key, '2026-10-24');
  assert.equal(days[5]?.shortLabel, 'T7');
  assert.equal(days[5]?.isToday, true);
  assert.equal(days[5]?.isPast, false);
  assert.equal(days[5]?.isWeekend, true);

  assert.equal(days[6]?.key, '2026-10-25');
  assert.equal(days[6]?.shortLabel, 'CN');
  assert.equal(days[6]?.fullLabel, 'Chủ nhật');
  assert.equal(days[6]?.isPast, false);
  assert.equal(days[6]?.isWeekend, true);
});

test('formatWeekHeading handles same-month, cross-month, and cross-year weeks cleanly', () => {
  assert.equal(formatWeekHeading('2026-10-19'), '19/10 – 25/10/2026');
  assert.equal(formatWeekHeading('2026-10-26'), '26/10 – 01/11/2026');
  assert.equal(formatWeekHeading('2026-12-28'), '28/12/2026 – 03/01/2027');
});

test('formatStudyDuration and teacherInitials handle boundaries and Vietnamese names', () => {
  assert.equal(formatStudyDuration(0), '0 phút');
  assert.equal(formatStudyDuration(-15), '0 phút');
  assert.equal(formatStudyDuration(45), '45 phút');
  assert.equal(formatStudyDuration(60), '1 giờ');
  assert.equal(formatStudyDuration(90), '1g 30p');
  assert.equal(formatStudyDuration(120), '2 giờ');

  assert.equal(teacherInitials('Trần Thu Lan'), 'TL');
  assert.equal(teacherInitials('Đặng Ánh'), 'ĐÁ');
  assert.equal(teacherInitials('Lan'), 'LA');
  assert.equal(teacherInitials('   '), 'GV');
  assert.equal(teacherInitials(undefined), 'GV');
});

test('buildTimetableModel omits early row by default, stacks multi-lesson cells cleanly, and excludes cancelled duration', () => {
  const lessons: Lesson[] = [
    makeLesson({
      id: 'cancelled-same-slot',
      starts_at: '2026-10-20T12:00:00Z', // Tue 19:00
      ends_at: '2026-10-20T13:00:00Z',
      status: 'cancelled',
    }),
    makeLesson({
      id: 'active-same-slot',
      starts_at: '2026-10-20T12:00:00Z', // Tue 19:00
      ends_at: '2026-10-20T13:00:00Z',
      status: 'completed',
    }),
    makeLesson({
      id: 'later-evening',
      starts_at: '2026-10-20T13:30:00Z', // Tue 20:30
      ends_at: '2026-10-20T14:30:00Z',
      status: 'scheduled',
    }),
    makeLesson({
      id: 'out-of-week',
      starts_at: '2026-10-27T12:00:00Z', // Next week Tue
      ends_at: '2026-10-27T13:00:00Z',
      status: 'scheduled',
    }),
  ];

  const model = buildTimetableModel(lessons, '2026-10-19', '2026-10-24');
  assert.deepEqual(
    model.periods.map((p) => p.id),
    ['morning', 'afternoon', 'evening'],
  );
  assert.deepEqual(model.counts, {
    total: 3,
    scheduled: 1,
    completed: 1,
    no_show: 0,
    teacher_no_show: 0,
    cancelled: 1,
    studyMinutes: 120,
  });

  const tueEvening = model.cells.evening.get('2026-10-20') ?? [];
  assert.deepEqual(
    tueEvening.map((lesson) => lesson.id),
    ['active-same-slot', 'cancelled-same-slot', 'later-evening'],
  );
});

test('buildTimetableModel dynamically adds early period row only when a lesson starts in 00:00-05:59 GMT+7', () => {
  const earlyLesson = makeLesson({
    id: 'early-1',
    starts_at: '2026-10-19T21:00:00Z', // Tue 04:00 GMT+7 (2026-10-20)
    ends_at: '2026-10-19T22:00:00Z',
    status: 'scheduled',
  });
  const model = buildTimetableModel([earlyLesson], '2026-10-19', '2026-10-24');
  assert.deepEqual(
    model.periods.map((p) => p.id),
    ['early', 'morning', 'afternoon', 'evening'],
  );
  assert.equal(model.cells.early.get('2026-10-20')?.[0]?.id, 'early-1');
  assert.equal(model.counts.total, 1);
  assert.equal(model.counts.studyMinutes, 60);
});

test('buildTimetableModel handles empty week cleanly', () => {
  const model = buildTimetableModel([], '2026-10-19', '2026-10-24');
  assert.deepEqual(model.counts, {
    total: 0,
    scheduled: 0,
    completed: 0,
    no_show: 0,
    teacher_no_show: 0,
    cancelled: 0,
    studyMinutes: 0,
  });
  assert.equal(model.counts.total, 0);
  assert.equal(model.days.length, 7);
  assert.equal(model.periods.length, 3);
});

test('parseScheduleWeek normalizes valid dates to Monday and rejects malformed or impossible dates', () => {
  assert.equal(parseScheduleWeek('2026-10-22', '2026-10-24'), '2026-10-19');
  assert.equal(parseScheduleWeek('2027-01-01', '2026-10-24'), '2026-12-28');
  assert.equal(parseScheduleWeek('2026-02-30', '2026-10-24'), '2026-10-19');
  assert.equal(parseScheduleWeek('2026-13-01', '2026-10-24'), '2026-10-19');
  assert.equal(parseScheduleWeek('1999-05-10', '2026-10-24'), '2026-10-19');
  assert.equal(parseScheduleWeek('not-a-date', '2026-10-24'), '2026-10-19');
  assert.equal(parseScheduleWeek(null, '2026-10-24'), '2026-10-19');
});

test('buildTimetableModel excludes no_show and cancelled from studyMinutes and ignores invalid timestamps safely', () => {
  assert.equal(vietnamHour('invalid-iso'), 0);
  const lessons: Lesson[] = [
    makeLesson({
      id: 'ok-scheduled',
      starts_at: '2026-10-20T12:00:00Z',
      ends_at: '2026-10-20T13:00:00Z',
      status: 'scheduled',
    }),
    makeLesson({
      id: 'missed-no-show',
      starts_at: '2026-10-21T12:00:00Z',
      ends_at: '2026-10-21T13:00:00Z',
      status: 'no_show',
    }),
    makeLesson({
      id: 'cancelled-slot',
      starts_at: '2026-10-22T12:00:00Z',
      ends_at: '2026-10-22T13:00:00Z',
      status: 'cancelled',
    }),
    makeLesson({
      id: 'broken-timestamp',
      starts_at: 'not-a-timestamp',
      ends_at: '2026-10-22T14:00:00Z',
      status: 'scheduled',
    }),
  ];
  const model = buildTimetableModel(lessons, '2026-10-19', '2026-10-24');
  assert.equal(model.counts.total, 3);
  assert.equal(model.counts.scheduled, 1);
  assert.equal(model.counts.no_show, 1);
  assert.equal(model.counts.cancelled, 1);
  assert.equal(model.counts.studyMinutes, 60);
});

test('meetingLinkLabel classifies meet.google.com, zoom.us, and unknown hosts cleanly', () => {
  assert.equal(meetingLinkLabel('meet.google.com'), 'Google Meet');
  assert.equal(meetingLinkLabel('MEET.GOOGLE.COM'), 'Google Meet');
  assert.equal(meetingLinkLabel('zoom.us'), 'Zoom');
  assert.equal(meetingLinkLabel('us02web.zoom.us'), 'Zoom');
  assert.equal(meetingLinkLabel('teams.microsoft.com'), 'Phòng học');
});
