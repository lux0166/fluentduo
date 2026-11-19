import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  cancellationKind,
  checkAvailabilitySlot,
  checkBookingTime,
  HOUR_MS,
} from '../../apps/api/src/modules/scheduling/scheduling.policy';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { canonicalJson } from '../../apps/api/src/shared/idempotency/idempotency';

const fails = (code: string) => (e: unknown) => e instanceof AppError && e.code === code;
test('cancellation refunds exactly at twelve hours, charges late only with explicit acceptance', () => {
  const now = new Date('2026-10-24T00:00:00Z');
  const start = new Date(now.getTime() + 12 * HOUR_MS);
  assert.equal(cancellationKind(true, start, now, false), 'release');
  assert.throws(
    () => cancellationKind(true, new Date(start.getTime() - 1), now, false),
    fails('POLICY_CONFIRMATION_REQUIRED'),
  );
  assert.equal(cancellationKind(true, new Date(start.getTime() - 1), now, true), 'consume');
  assert.throws(() => cancellationKind(true, now, now, true), fails('INVALID_STATE'));
  assert.equal(cancellationKind(false, new Date(now.getTime() - HOUR_MS), now, false), 'release');
});
test('booking uses server time and inclusive two-hour / thirty-day boundaries', () => {
  const now = new Date('2026-10-24T00:00:00Z');
  checkBookingTime(new Date(now.getTime() + 2 * HOUR_MS), now);
  checkBookingTime(new Date(now.getTime() + 30 * 24 * HOUR_MS), now);
  assert.throws(
    () => checkBookingTime(new Date(now.getTime() + 2 * HOUR_MS - 1), now),
    fails('INVALID_BOOKING_TIME'),
  );
  assert.throws(
    () => checkBookingTime(new Date(now.getTime() + 30 * 24 * HOUR_MS + 1), now),
    fails('INVALID_BOOKING_TIME'),
  );
});
test('slot check enforces availability bounds and exact hourly alignment', () => {
  const windowStart = new Date('2026-10-25T08:00:00Z');
  const windowEnd = new Date('2026-10-25T11:00:00Z');
  checkAvailabilitySlot(windowStart, new Date('2026-10-25T09:00:00Z'), windowStart, windowEnd);
  checkAvailabilitySlot(new Date('2026-10-25T10:00:00Z'), windowEnd, windowStart, windowEnd);
  assert.throws(
    () =>
      checkAvailabilitySlot(
        new Date('2026-10-25T08:30:00Z'),
        new Date('2026-10-25T09:30:00Z'),
        windowStart,
        windowEnd,
      ),
    fails('OUTSIDE_AVAILABILITY'),
  );
  assert.throws(
    () =>
      checkAvailabilitySlot(
        new Date('2026-10-25T10:30:00Z'),
        new Date('2026-10-25T11:30:00Z'),
        windowStart,
        windowEnd,
      ),
    fails('OUTSIDE_AVAILABILITY'),
  );
});
test('idempotency canonicalizes nested object keys while preserving ordered arrays', () => {
  assert.equal(
    canonicalJson({ b: 2, a: { d: 4, c: 3 } }),
    canonicalJson({ a: { c: 3, d: 4 }, b: 2 }),
  );
  assert.notEqual(canonicalJson([1, 2]), canonicalJson([2, 1]));
});
