import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  buildWeeklySeriesDates,
  checkAvailabilitySlot,
  SERIES_MAX_WEEKS,
  validateWeeklySeriesItems,
} from '../../apps/api/src/modules/scheduling/scheduling.policy';
import { buildGoogleCalendarEventPayload } from '../../apps/api/src/modules/scheduling/meeting-link.service';
import { parseGoogleEventBounds } from '../../apps/api/src/modules/scheduling/teacher-calendar.service';

test('M-P1-10 (BS-11): series stepping preserves local wall-clock across DST transition and supports up to 12 weeks & multi-day-of-week', () => {
  assert.equal(SERIES_MAX_WEEKS, 12);

  // America/New_York springs forward on Sunday 2026-03-08 (EST UTC-5 -> EDT UTC-4).
  // Monday 2026-03-02 09:00 EST = 2026-03-02T14:00:00.000Z.
  // Next Monday 2026-03-09 09:00 EDT MUST be 2026-03-09T13:00:00.000Z (NOT 14:00Z!).
  const anchor = new Date('2026-03-02T14:00:00.000Z');
  const buildFn = buildWeeklySeriesDates as (
    anchorStart: Date,
    weeks: number,
    durationMinutes?: number,
    ianaTz?: string,
    weekdays?: readonly number[],
  ) => Array<{ weekIndex: number; startsAt: Date; endsAt: Date }>;

  const dstDates = buildFn(anchor, 3, 60, 'America/New_York');
  assert.equal(dstDates.length, 3);
  assert.equal(dstDates[0]?.startsAt.toISOString(), '2026-03-02T14:00:00.000Z');
  assert.equal(dstDates[1]?.startsAt.toISOString(), '2026-03-09T13:00:00.000Z');
  assert.equal(dstDates[2]?.startsAt.toISOString(), '2026-03-16T13:00:00.000Z');

  // 12-week series generation + multi-day-of-week (Mon=1, Wed=3) for 2 weeks = 4 slots
  const twelveWeeks = buildFn(new Date('2026-04-06T02:00:00.000Z'), 12, 60, 'Asia/Ho_Chi_Minh');
  assert.equal(twelveWeeks.length, 12);

  const multiDay = buildFn(
    new Date('2026-04-06T02:00:00.000Z'), // Monday 09:00 UTC+7
    2,
    60,
    'Asia/Ho_Chi_Minh',
    [1, 3],
  );
  assert.equal(multiDay.length, 4);
  assert.deepEqual(
    multiDay.map((d) => d.startsAt.toISOString()),
    [
      '2026-04-06T02:00:00.000Z',
      '2026-04-08T02:00:00.000Z',
      '2026-04-13T02:00:00.000Z',
      '2026-04-15T02:00:00.000Z',
    ],
  );

  const validateFn = validateWeeklySeriesItems as (
    anchorStart: Date,
    weeksRequested: number,
    items: readonly { week_index: number; starts_at: string }[],
    now: Date,
    policyConfig?: unknown,
    ianaTz?: string,
    weekdays?: readonly number[],
  ) => void;
  assert.doesNotThrow(() =>
    validateFn(
      anchor,
      3,
      dstDates.map((d) => ({ week_index: d.weekIndex, starts_at: d.startsAt.toISOString() })),
      new Date('2026-03-01T00:00:00.000Z'),
      undefined,
      'America/New_York',
    ),
  );
});

test('M-P1-14 (BS-07): checkAvailabilitySlot allows buffer-shifted starts aligned by gcd(duration, buffer)', () => {
  const windowStart = new Date('2026-10-26T08:00:00.000Z');
  const windowEnd = new Date('2026-10-26T12:00:00.000Z');
  assert.doesNotThrow(() =>
    checkAvailabilitySlot(
      new Date('2026-10-26T09:15:00.000Z'),
      new Date('2026-10-26T10:15:00.000Z'),
      windowStart,
      windowEnd,
      60,
      15,
    ),
  );
  assert.throws(() =>
    checkAvailabilitySlot(
      new Date('2026-10-26T09:05:00.000Z'),
      new Date('2026-10-26T10:05:00.000Z'),
      windowStart,
      windowEnd,
      60,
      15,
    ),
  );
});

test('M-P2-10 (BS-13): buildGoogleCalendarEventPayload tags FluentDuo events & parseGoogleEventBounds skips self-created and converts all-day in teacher TZ', () => {
  const payload = buildGoogleCalendarEventPayload({
    lessonId: '11111111-1111-4111-8111-111111111111',
    startsAt: new Date('2026-10-26T08:00:00.000Z'),
    endsAt: new Date('2026-10-26T09:00:00.000Z'),
    teacherName: 'Teacher A',
    teacherEmail: 'teacher@real.example.com',
    studentName: 'Student A',
    studentEmail: 'student@real.example.com',
    courseTitle: 'IELTS',
  }) as Record<string, unknown>;

  const ext = payload.extendedProperties as { private?: Record<string, string> } | undefined;
  assert.equal(ext?.private?.fluentduoSource, 'fluentduo');
  assert.equal(ext?.private?.fluentduoLessonId, '11111111-1111-4111-8111-111111111111');

  // 1) FluentDuo extendedProperties event must be skipped
  assert.equal(
    parseGoogleEventBounds(
      {
        id: 'evt-fd-1',
        status: 'confirmed',
        start: { dateTime: '2026-10-26T08:00:00Z' },
        end: { dateTime: '2026-10-26T09:00:00Z' },
        extendedProperties: { private: { fluentduoSource: 'fluentduo' } },
      },
      'Asia/Ho_Chi_Minh',
    ),
    null,
  );

  // 2) Tracked DB meeting_provider_event_id must be skipped
  assert.equal(
    parseGoogleEventBounds(
      {
        id: 'evt-tracked-1',
        status: 'confirmed',
        start: { dateTime: '2026-10-26T08:00:00Z' },
        end: { dateTime: '2026-10-26T09:00:00Z' },
      },
      'Asia/Ho_Chi_Minh',
      new Set(['evt-tracked-1']),
    ),
    null,
  );

  // 3) All-day event 2026-10-26..2026-10-27 in Asia/Ho_Chi_Minh (UTC+7) -> 2026-10-25T17:00:00Z .. 2026-10-26T17:00:00Z
  const allDay = parseGoogleEventBounds(
    {
      id: 'evt-allday-1',
      status: 'confirmed',
      start: { date: '2026-10-26' },
      end: { date: '2026-10-27' },
    },
    'Asia/Ho_Chi_Minh',
  );
  assert.ok(allDay);
  assert.equal(allDay.startsAt.toISOString(), '2026-10-25T17:00:00.000Z');
  assert.equal(allDay.endsAt.toISOString(), '2026-10-26T17:00:00.000Z');
});
