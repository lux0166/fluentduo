import assert from 'node:assert/strict';
import { test } from 'node:test';
import { historyRange } from '../src/history-data';
test('history dates include both Vietnamese calendar days and stay within each API window', () => {
  assert.deepEqual(historyRange('2024-02-29', '2024-02-29', 30), {
    from: '2024-02-28T17:00:00.000Z',
    to: '2024-02-29T17:00:00.000Z',
    error: '',
  });
  assert.equal(historyRange('2026-01-01', '2026-01-30', 30).error, '');
  assert.match(historyRange('2026-01-01', '2026-01-31', 30).error, /30 ngày/);
  assert.equal(historyRange('2026-01-01', '2026-03-31', 90).error, '');
  assert.match(historyRange('2026-01-01', '2026-04-01', 90).error, /90 ngày/);
  assert.ok(historyRange('2026-02-30', '2026-03-01', 90).error);
  assert.ok(historyRange('2026-03-02', '2026-03-01', 90).error);
  assert.ok(historyRange('', '2026-03-01', 90).error);
  assert.ok(historyRange('9999-12-31', '9999-12-31', 90).error);
});
