import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditWindow } from '../../apps/api/src/modules/audit/audit-window';
import { learningMetadata } from '../../apps/api/src/modules/audit/learning-history.policy';

test('history window is bounded to 90 days and stays stable for cursor pagination within a UTC day', () => {
  const input = {};
  const morning = auditWindow(new Date('2026-10-25T01:00:00Z'), input);
  assert.deepEqual(auditWindow(new Date('2026-10-25T23:59:00Z'), input), morning);
  assert.equal(Date.parse(morning.to) - Date.parse(morning.from), 90 * 86400000);
  assert.equal(morning.to, '2026-10-26T00:00:00.000Z');
  for (const range of [
    { from: 'invalid' },
    { from: '2026-01-01T00:00:00Z', to: '2026-10-25T00:00:00Z' },
    { from: '2026-10-25T00:00:00Z', to: '2026-10-25T00:00:00Z' },
  ])
    assert.throws(() => auditWindow(new Date('2026-10-25T01:00:00Z'), range));
});
test('learning history exposes only typed educational metadata, preserving zero and null scores', () => {
  assert.deepEqual(
    learningMetadata({
      version: 3,
      previous_version: 2,
      previous_score: 0,
      new_score: 10,
      reason: 'Correction',
      password: 'private',
      contact: { email: 'private' },
      amount_vnd: 10,
      roles: 'admin',
      meeting_url: 'https://private.invalid',
    }),
    { version: 3, previous_version: 2, previous_score: 0, new_score: 10, reason: 'Correction' },
  );
  assert.deepEqual(learningMetadata({ previous_score: null, new_score: 0 }), {
    previous_score: null,
    new_score: 0,
  });
  assert.deepEqual(
    learningMetadata({
      version: -1,
      previous_version: '1',
      new_score: 101,
      previous_score: '0',
      reason: 'x'.repeat(2001),
      attendance: 'invented',
      policy: 'invented',
      revision: NaN,
    }),
    {},
  );
});
test('legacy events without metadata never invent historical versions or scores', () => {
  for (const input of [null, [], 2, 'old', {}, { unrecognized: 'private' }])
    assert.deepEqual(learningMetadata(input), {});
});
