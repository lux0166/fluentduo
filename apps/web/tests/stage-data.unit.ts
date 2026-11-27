import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceleratedPreview,
  adaptationPreview,
  paceDelayPreview,
  skillGapPreview,
  stageSnapshot,
  validateAcceleratedAdaptation,
  validateAdaptation,
  validateSkillGapAdaptation,
} from '../src/stage-data';
import type { StageReport } from '../src/stage-data';
function report(date: string | null = '2024-02-28'): StageReport {
  return {
    plan_id: 'plan',
    as_of_date: '2024-02-28',
    timezone: 'Asia/Ho_Chi_Minh',
    recommendation: 'continue_plan',
    prior_completed_count: 0,
    suggested_mode: null,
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

test('multi-mode previews handle missing-date anchoring, skill-gap expansion, and accelerated clamping', () => {
  const anchored = paceDelayPreview(report(null), 7, '2024-03-01');
  assert.equal(anchored[0]?.next_date, '2024-03-01');

  const multi: StageReport = {
    ...report('2024-03-05'),
    items: [
      ...report('2024-03-05').items,
      {
        item_id: 'item-2',
        sequence_no: 2,
        objective: 'Viết email xác nhận.',
        target_date: '2024-03-10',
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
  const gapRows = skillGapPreview(
    multi,
    [
      {
        id: 'item',
        sequence_no: 1,
        skill: 'speaking',
        objective: 'Trình bày ý kiến.',
        source_item_id: null,
        target_score: 70,
        target_date: '2024-03-05',
      },
      {
        id: 'item-2',
        sequence_no: 2,
        skill: 'writing',
        objective: 'Viết email xác nhận.',
        source_item_id: null,
        target_score: 80,
        target_date: '2024-03-10',
      },
    ],
    'item',
    [
      { objective: 'Bước 1', target_score: '65', target_date: '2024-03-04' },
      { objective: 'Bước 2', target_score: '70', target_date: '2024-03-08' },
    ],
    7,
  );
  assert.equal(gapRows.length, 3);
  assert.equal(gapRows[0]?.isRemedial, true);
  assert.equal(gapRows[2]?.next_date, '2024-03-17');

  const fastRows = acceleratedPreview(
    multi,
    [
      {
        id: 'item',
        sequence_no: 1,
        skill: 'speaking',
        objective: 'Trình bày ý kiến.',
        source_item_id: null,
        target_score: 95,
        target_date: '2024-03-05',
      },
      {
        id: 'item-2',
        sequence_no: 2,
        skill: 'writing',
        objective: 'Viết email xác nhận.',
        source_item_id: null,
        target_score: 80,
        target_date: '2024-03-10',
      },
    ],
    10,
    10,
  );
  assert.equal(fastRows[0]?.next_date, '2024-02-28');
  assert.equal(fastRows[0]?.next_score, 100);
  assert.equal(fastRows[1]?.next_date, '2024-02-29');
  assert.equal(fastRows[1]?.next_score, 90);

  assert.ok(
    validateSkillGapAdaptation(
      'item',
      [
        { objective: 'A', target_score: '', target_date: '' },
        { objective: 'B', target_score: '75', target_date: '2024-03-05' },
      ],
      '5',
      'Chia nhỏ',
    ).data,
  );
  assert.ok(
    validateSkillGapAdaptation(
      '',
      [{ objective: 'A', target_score: '', target_date: '' }],
      '200',
      ' ',
    ).errors.shift_days,
  );
  assert.ok(validateAcceleratedAdaptation('14', '5', 'Đẩy nhanh tiến độ').data);
  assert.ok(validateAcceleratedAdaptation('181', '25', ' ').errors.advance_days);

  const ielts = { scale_min: 0, scale_max: 9, step: 0.5, unit_label: 'band' };
  const ieltsFast = acceleratedPreview(
    multi,
    [
      {
        id: 'item',
        sequence_no: 1,
        skill: 'speaking',
        objective: 'IELTS Part 3',
        source_item_id: null,
        target_score: 8.5,
        target_date: '2024-03-05',
      },
      {
        id: 'item-2',
        sequence_no: 2,
        skill: 'writing',
        objective: 'IELTS Task 2',
        source_item_id: null,
        target_score: 6.5,
        target_date: '2024-03-10',
      },
    ],
    7,
    1,
    ielts,
  );
  assert.equal(ieltsFast[0]?.next_score, 9);
  assert.equal(ieltsFast[1]?.next_score, 7.5);
  assert.ok(
    validateSkillGapAdaptation(
      'item',
      [
        { objective: 'A', target_score: '6.5', target_date: '' },
        { objective: 'B', target_score: '7.25', target_date: '' },
      ],
      '0',
      'Chia nhỏ',
      ielts,
    ).errors.step_1_target_score,
  );
  assert.ok(validateAcceleratedAdaptation('7', '10', 'Đẩy nhanh', ielts).errors.target_score_boost);
});
