import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import {
  buildWeeklySeriesDates,
  checkRescheduleAllowed,
  HOUR_MS,
  MAX_ADVANCE_MS,
  MAX_STUDENT_RESCHEDULES,
  MIN_ADVANCE_MS,
  RESCHEDULE_NOTICE_MS,
  validateWeeklySeriesItems,
  vietnamDateTimeParts,
  WEEK_MS,
} from '../../apps/api/src/modules/scheduling/scheduling.policy';

test('reschedule policy enforces 12h window and max 2 student reschedules while exempting staff', () => {
  const now = new Date('2026-10-25T00:00:00Z');
  const exactBoundary = new Date(now.getTime() + RESCHEDULE_NOTICE_MS);
  const insideClosed = new Date(now.getTime() + RESCHEDULE_NOTICE_MS - 1);

  assert.doesNotThrow(() =>
    checkRescheduleAllowed({
      isStaff: false,
      oldStartsAt: exactBoundary,
      now,
      rescheduleCount: MAX_STUDENT_RESCHEDULES - 1,
    }),
  );

  assert.throws(
    () =>
      checkRescheduleAllowed({
        isStaff: false,
        oldStartsAt: insideClosed,
        now,
        rescheduleCount: 0,
      }),
    (err: unknown) => err instanceof AppError && err.code === 'RESCHEDULE_WINDOW_CLOSED',
  );

  assert.throws(
    () =>
      checkRescheduleAllowed({
        isStaff: false,
        oldStartsAt: exactBoundary,
        now,
        rescheduleCount: MAX_STUDENT_RESCHEDULES,
      }),
    (err: unknown) => err instanceof AppError && err.code === 'RESCHEDULE_LIMIT_REACHED',
  );

  assert.doesNotThrow(() =>
    checkRescheduleAllowed({
      isStaff: true,
      oldStartsAt: insideClosed,
      now,
      rescheduleCount: 5,
    }),
  );
});

test('vietnamDateTimeParts computes UTC+7 weekday and HH:MM without DST drift', () => {
  assert.deepEqual(vietnamDateTimeParts(new Date('2026-10-25T17:00:00Z')), {
    weekday: 1,
    localTime: '00:00',
  });
  assert.deepEqual(vietnamDateTimeParts(new Date('2026-10-25T12:30:00Z')), {
    weekday: 0,
    localTime: '19:30',
  });
});

test('weekly series date builder and validator enforce 2-12 weeks, +7d cadence and 2h..30d bounds', () => {
  const now = new Date('2026-10-24T00:00:00Z');
  const anchor = new Date(now.getTime() + MIN_ADVANCE_MS);

  const fourWeeks = buildWeeklySeriesDates(anchor, 4);
  const [w1, w2, , w4] = fourWeeks;
  assert.ok(w1 && w2 && w4);
  assert.equal(fourWeeks.length, 4);
  assert.equal(w2.startsAt.getTime(), anchor.getTime() + WEEK_MS);
  assert.equal(w4.startsAt.getTime(), anchor.getTime() + 3 * WEEK_MS);

  assert.throws(
    () => buildWeeklySeriesDates(anchor, 1),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_SERIES_CADENCE',
  );
  assert.throws(
    () => buildWeeklySeriesDates(anchor, 13),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_SERIES_CADENCE',
  );

  assert.doesNotThrow(() =>
    validateWeeklySeriesItems(
      anchor,
      4,
      [
        { week_index: 1, starts_at: w1.startsAt.toISOString() },
        { week_index: 4, starts_at: w4.startsAt.toISOString() },
      ],
      now,
    ),
  );

  assert.throws(
    () =>
      validateWeeklySeriesItems(
        anchor,
        3,
        [
          { week_index: 1, starts_at: w1.startsAt.toISOString() },
          { week_index: 1, starts_at: w1.startsAt.toISOString() },
        ],
        now,
      ),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_SERIES_CADENCE',
  );

  assert.throws(
    () =>
      validateWeeklySeriesItems(
        anchor,
        3,
        [
          { week_index: 1, starts_at: w1.startsAt.toISOString() },
          {
            week_index: 2,
            starts_at: new Date(w2.startsAt.getTime() + HOUR_MS).toISOString(),
          },
        ],
        now,
      ),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_SERIES_CADENCE',
  );

  const lateAnchor = new Date(now.getTime() + MAX_ADVANCE_MS - 2 * WEEK_MS);
  const lateWeeks = buildWeeklySeriesDates(lateAnchor, 4);
  const [lw1, , , lw4] = lateWeeks;
  assert.ok(lw1 && lw4);
  assert.throws(
    () =>
      validateWeeklySeriesItems(
        lateAnchor,
        4,
        [
          { week_index: 1, starts_at: lw1.startsAt.toISOString() },
          { week_index: 4, starts_at: lw4.startsAt.toISOString() },
        ],
        now,
      ),
    (err: unknown) => err instanceof AppError && err.code === 'INVALID_BOOKING_TIME',
  );
});
