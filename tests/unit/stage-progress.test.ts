import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  summarizeStages,
  shiftTargetDate,
} from '../../apps/api/src/modules/learning/domain/stage-progress';
import type { StageRow } from '../../apps/api/src/modules/learning/domain/stage-model';
const row = (date: string | null, status: StageRow['status'] = 'not_started'): StageRow => ({
  item_id: 'item',
  sequence_no: 1,
  objective: 'Learn',
  target_date: date,
  status,
  reason: '',
  updated_by: null,
  updated_at: null,
  version: 0,
});
test('stage due dates use Vietnamese calendar midnight; completed or undated stages never become overdue', () => {
  const before = summarizeStages([row('2026-10-24')], new Date('2026-10-24T16:59:59Z'));
  assert.equal(before.as_of_date, '2026-10-24');
  assert.equal(before.summary.overdue, 0);
  const after = summarizeStages(
    [row('2026-10-24'), row(null), row('2026-10-01', 'completed')],
    new Date('2026-10-24T17:00:00Z'),
  );
  assert.equal(after.as_of_date, '2026-10-25');
  assert.equal(after.summary.overdue, 1);
  assert.equal(after.recommendation, 'review_pace');
  assert.equal(after.summary.completion_percent, 33.33);
  assert.equal(
    summarizeStages([row(null, 'completed')], new Date()).recommendation,
    'review_goals',
  );
  assert.equal(summarizeStages([], new Date()).summary.completion_percent, 0);
});
test('adaptation shifts calendar dates across leap years and preserves missing dates without inventing targets', () => {
  assert.equal(shiftTargetDate('2028-02-28', 1), '2028-02-29');
  assert.equal(shiftTargetDate('2026-12-31', 1), '2027-01-01');
  assert.equal(shiftTargetDate(null, 7), null);
  assert.throws(() => shiftTargetDate('9999-12-31', 1), /TARGET_DATE_OUT_OF_RANGE/);
});
