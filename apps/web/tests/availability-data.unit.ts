import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  availabilityInput as parseAvailability,
  localAvailabilityTime,
} from '../src/availability-data';
const availabilityInput = (values: Parameters<typeof parseAvailability>[0]) =>
  parseAvailability(values, { min_availability_ms: 3_600_000, max_range_ms: 2_592_000_000 });
test('availability input converts Vietnam time across dates without requiring future dates', () => {
  const result = availabilityInput({ starts_at: '2024-02-29T01:00', ends_at: '2024-02-29T02:00' });
  assert.deepEqual(result.errors, {});
  assert.deepEqual(result.body, {
    starts_at: '2024-02-28T18:00:00.000Z',
    ends_at: '2024-02-28T19:00:00.000Z',
  });
  assert.equal(localAvailabilityTime('2024-02-28T18:00:00.000000Z'), '2024-02-29T01:00');
});
test('availability input rejects empty, reversed and over-30-day ranges but accepts the exact boundary', () => {
  assert.equal(Object.keys(availabilityInput({ starts_at: '', ends_at: '' }).errors).length, 2);
  assert.ok(
    availabilityInput({ starts_at: '2026-11-12T19:00', ends_at: '2026-11-12T18:00' }).errors
      .ends_at,
  );
  assert.ok(
    availabilityInput({ starts_at: '2026-11-12T19:00', ends_at: '2026-11-12T19:59' }).errors
      .ends_at,
  );
  assert.deepEqual(
    availabilityInput({ starts_at: '2026-11-12T19:00', ends_at: '2026-11-12T20:00' }).errors,
    {},
  );
  assert.deepEqual(
    availabilityInput({ starts_at: '2026-11-01T19:00', ends_at: '2026-12-01T19:00' }).errors,
    {},
  );
  assert.ok(
    availabilityInput({ starts_at: '2026-11-01T19:00', ends_at: '2026-12-01T19:01' }).errors
      .ends_at,
  );
});
