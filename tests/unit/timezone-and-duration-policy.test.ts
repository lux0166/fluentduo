import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { formatStudentScheduleIcs } from '../../apps/api/src/modules/scheduling/ics.formatter';
import {
  buildWeeklySeriesDates,
  checkAvailabilitySlot,
  dateTimePartsInTimezone,
  dayBoundsInTimezone,
  formatLessonTimeInTimezone,
  isValidIanaTimezone,
  isValidLessonDuration,
  VALID_LESSON_DURATIONS,
} from '../../apps/api/src/modules/scheduling/scheduling.policy';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

const fails = (code: string) => (e: unknown) => e instanceof AppError && e.code === code;

test('isValidIanaTimezone validates canonical IANA zones and rejects invalid zones', () => {
  assert.equal(isValidIanaTimezone('Asia/Ho_Chi_Minh'), true);
  assert.equal(isValidIanaTimezone('America/New_York'), true);
  assert.equal(isValidIanaTimezone('Europe/London'), true);
  assert.equal(isValidIanaTimezone('Invalid/Zone'), false);
  assert.equal(isValidIanaTimezone('GMT+7'), false);
  assert.equal(isValidIanaTimezone(''), false);
});

test('dayBoundsInTimezone handles DST spring-forward (23h) and fall-back (25h) in America/New_York', () => {
  // 2026-03-08: spring forward at 02:00 EST -> 03:00 EDT (23-hour local day)
  const spring = dayBoundsInTimezone('2026-03-08', 'America/New_York');
  assert.equal(spring.dayStartUtc.toISOString(), '2026-03-08T05:00:00.000Z');
  assert.equal(spring.dayEndUtc.toISOString(), '2026-03-09T04:00:00.000Z');
  assert.equal((spring.dayEndUtc.getTime() - spring.dayStartUtc.getTime()) / (60 * 60 * 1000), 23);

  // 2026-11-01: fall back at 02:00 EDT -> 01:00 EST (25-hour local day)
  const fall = dayBoundsInTimezone('2026-11-01', 'America/New_York');
  assert.equal(fall.dayStartUtc.toISOString(), '2026-11-01T04:00:00.000Z');
  assert.equal(fall.dayEndUtc.toISOString(), '2026-11-02T05:00:00.000Z');
  assert.equal((fall.dayEndUtc.getTime() - fall.dayStartUtc.getTime()) / (60 * 60 * 1000), 25);

  // Asia/Ho_Chi_Minh stays 24 hours without DST
  const vn = dayBoundsInTimezone('2026-03-08', 'Asia/Ho_Chi_Minh');
  assert.equal(vn.dayStartUtc.toISOString(), '2026-03-07T17:00:00.000Z');
  assert.equal(vn.dayEndUtc.toISOString(), '2026-03-08T17:00:00.000Z');

  assert.throws(
    () => dayBoundsInTimezone('2026-02-30', 'America/New_York'),
    fails('INVALID_TIME_RANGE'),
  );
  assert.throws(
    () => dayBoundsInTimezone('2026-03-08', 'Mars/Olympus'),
    fails('INVALID_TIME_RANGE'),
  );
});

test('dateTimePartsInTimezone and formatLessonTimeInTimezone convert UTC instants accurately across zones', () => {
  const summerInstant = new Date('2026-07-15T13:30:00Z');
  assert.deepEqual(dateTimePartsInTimezone(summerInstant, 'America/New_York'), {
    dateKey: '2026-07-15',
    weekday: 3,
    localTime: '09:30',
  });
  assert.deepEqual(dateTimePartsInTimezone(summerInstant, 'Asia/Ho_Chi_Minh'), {
    dateKey: '2026-07-15',
    weekday: 3,
    localTime: '20:30',
  });

  assert.equal(
    formatLessonTimeInTimezone(summerInstant, 'Asia/Ho_Chi_Minh'),
    '20:30 15/07/2026 (GMT+7)',
  );
  assert.equal(
    formatLessonTimeInTimezone(summerInstant, 'America/New_York'),
    '09:30 15/07/2026 (GMT-4)',
  );
  assert.equal(
    formatLessonTimeInTimezone(new Date('2026-01-15T14:00:00Z'), 'America/New_York'),
    '09:00 15/01/2026 (GMT-5)',
  );
});

test('duration policy supports 25, 30, 45, 50, 60, 90 minutes and validates slot alignment', () => {
  assert.deepEqual([...VALID_LESSON_DURATIONS], [25, 30, 45, 50, 60, 90]);
  assert.equal(isValidLessonDuration(30), true);
  assert.equal(isValidLessonDuration(40), false);

  const windowStart = new Date('2026-10-25T09:00:00Z');
  const windowEnd = new Date('2026-10-25T12:00:00Z');

  for (const duration of [30, 45, 60, 90] as const) {
    const firstEnd = new Date(windowStart.getTime() + duration * 60_000);
    checkAvailabilitySlot(windowStart, firstEnd, windowStart, windowEnd, duration);
    const secondStart = firstEnd;
    const secondEnd = new Date(secondStart.getTime() + duration * 60_000);
    checkAvailabilitySlot(secondStart, secondEnd, windowStart, windowEnd, duration);

    const series = buildWeeklySeriesDates(windowStart, 2, duration);
    assert.equal(series.length, 2);
    const firstSeries = series[0];
    const secondSeries = series[1];
    assert.ok(firstSeries && secondSeries);
    assert.equal(firstSeries.endsAt.getTime() - firstSeries.startsAt.getTime(), duration * 60_000);
    assert.equal(
      secondSeries.endsAt.getTime() - secondSeries.startsAt.getTime(),
      duration * 60_000,
    );
  }

  // Misaligned 45m slot (offset 30m from windowStart) fails
  assert.throws(
    () =>
      checkAvailabilitySlot(
        new Date('2026-10-25T09:30:00Z'),
        new Date('2026-10-25T10:15:00Z'),
        windowStart,
        windowEnd,
        45,
      ),
    fails('OUTSIDE_AVAILABILITY'),
  );
  // Wrong span for 30m slot (45m span) fails
  assert.throws(
    () =>
      checkAvailabilitySlot(
        windowStart,
        new Date('2026-10-25T09:45:00Z'),
        windowStart,
        windowEnd,
        30,
      ),
    fails('OUTSIDE_AVAILABILITY'),
  );
});

test('formatStudentScheduleIcs produces valid RFC 5545 calendar with teacher name and flexible durations', () => {
  const ics = formatStudentScheduleIcs(
    [
      {
        id: 'lesson-stu-1',
        starts_at: '2026-11-20T09:00:00Z',
        ends_at: '2026-11-20T09:30:00Z',
        teacher_name: 'Cô Mai',
        course_title: 'Phát âm cấp tốc 30p',
        lesson_kind: 'regular',
        status: 'scheduled',
        meeting_url: 'https://meet.google.com/abc-defg-hij',
      },
    ],
    new Date('2026-11-15T00:00:00Z'),
  );
  assert.match(ics, /BEGIN:VCALENDAR/);
  assert.match(ics, /X-WR-CALNAME:FluentDuo Lịch học/);
  assert.match(ics, /DTSTART:20261120T090000Z/);
  assert.match(ics, /DTEND:20261120T093000Z/);
  assert.match(ics, /Cô Mai/);
  assert.match(ics, /END:VCALENDAR/);
});
