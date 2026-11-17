import assert from 'node:assert/strict';
import test from 'node:test';
import { adaptationPreview, stageSnapshot, validateAdaptation } from '../src/stage-data';
import type { StageReport } from '../src/stage-data';
function report(date: string | null = '2024-02-28'): StageReport {
  return {
    plan_id: 'plan',
    as_of_date: '2024-02-28',
    timezone: 'Asia/Ho_Chi_Minh',
    recommendation: 'continue_plan',
    summary: {
      total: 1,
      completed: 0,
      in_progress: 0,
      not_started: 1,
      overdue: 0,
      completion_percent: 0,
    },
    items: [
      {
        item_id: 'item',
        sequence_no: 1,
        objective: 'Trình bày ý kiến.',
        target_date: date,
        status: 'not_started',
        reason: '',
        version: 0,
        updated_at: null,
        updated_by: null,
        overdue: false,
        goal_requirement: null,
        qualifying_evidence_count: 0,
      },
    ],
  };
}
test('adaptation validates whole calendar days and a bounded reason', () => {
  assert.deepEqual(validateAdaptation('1', ' Luyện thêm phần nghe. ').data, {
    shift_days: 1,
    reason: 'Luyện thêm phần nghe.',
  });
  assert.equal(validateAdaptation('365', 'x'.repeat(2000)).data?.shift_days, 365);
  for (const value of ['', '0', '-1', '366', '1.5', '1e2', '7,5'])
    assert.ok(validateAdaptation(value, 'Đủ lý do.').errors.shift_days, value);
  assert.ok(validateAdaptation('7', ' ').errors.reason);
  assert.ok(validateAdaptation('7', 'x'.repeat(2001)).errors.reason);
});
test('preview shifts calendar dates through leap days and year ends, keeps null, and rejects out-of-range dates', () => {
  assert.equal(adaptationPreview(report(), 1)[0]?.next_date, '2024-02-29');
  assert.equal(adaptationPreview(report(), 2)[0]?.next_date, '2024-03-01');
  assert.equal(adaptationPreview(report('2026-12-31'), 1)[0]?.next_date, '2027-01-01');
  assert.equal(adaptationPreview(report(null), 365)[0]?.next_date, null);
  assert.throws(() => adaptationPreview(report('9999-12-31'), 1), RangeError);
});
test('completed goals are excluded and stage changes invalidate a preview independently of the plan version', () => {
  const current = report();
  const initial = stageSnapshot(current);
  const item = current.items[0];
  assert.ok(item);
  item.status = 'in_progress';
  item.version = 1;
  assert.notEqual(stageSnapshot(current), initial);
  item.status = 'completed';
  assert.deepEqual(adaptationPreview(current, 7), []);
  assert.equal(item.target_date, '2024-02-28');
});
