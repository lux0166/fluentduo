import assert from 'node:assert/strict';
import test from 'node:test';
import type { StoredPlanItem } from '../../apps/api/src/modules/learning/infrastructure/plans.repository';
import {
  advanceTargetDate,
  boostTargetScore,
  buildAdaptedItems,
  suggestedAdaptationMode,
} from '../../apps/api/src/modules/learning/domain/adaptive-plan-policy';

const items: StoredPlanItem[] = [
  {
    id: 'item-1',
    sequence_no: 1,
    skill: 'listening',
    objective: 'Nghe hiểu thông báo.',
    source_item_id: null,
    target_score: 70,
    target_date: '2026-11-10',
    goal_requirement: null,
  },
  {
    id: 'item-2',
    sequence_no: 2,
    skill: 'speaking',
    objective: 'Trình bày đề xuất.',
    source_item_id: null,
    target_score: 80,
    target_date: '2026-11-19',
    goal_requirement: { min_evidence_count: 2, required_attainment: 'independent' },
  },
  {
    id: 'item-3',
    sequence_no: 3,
    skill: 'writing',
    objective: 'Viết biên bản cuộc họp.',
    source_item_id: null,
    target_score: null,
    target_date: null,
    goal_requirement: null,
  },
  {
    id: 'item-4',
    sequence_no: 4,
    skill: 'reading',
    objective: 'Đọc báo cáo tài chính.',
    source_item_id: null,
    target_score: 95,
    target_date: '2026-12-01',
    goal_requirement: { min_evidence_count: 1, required_attainment: 'with_support' },
  },
];

test('suggestedAdaptationMode follows priority: all-complete null > overdue pace_delay > skill_gap > completed accelerated > baseline null', () => {
  assert.equal(
    suggestedAdaptationMode({ total: 0, completed: 0, overdue: 0, hasSkillGap: false }),
    null,
  );
  assert.equal(
    suggestedAdaptationMode({ total: 3, completed: 3, overdue: 1, hasSkillGap: true }),
    null,
  );
  assert.equal(
    suggestedAdaptationMode({ total: 3, completed: 1, overdue: 1, hasSkillGap: true }),
    'pace_delay',
  );
  assert.equal(
    suggestedAdaptationMode({ total: 3, completed: 2, overdue: 0, hasSkillGap: true }),
    'skill_gap',
  );
  assert.equal(
    suggestedAdaptationMode({ total: 3, completed: 1, overdue: 0, hasSkillGap: false }),
    'accelerated',
  );
  assert.equal(
    suggestedAdaptationMode({ total: 3, completed: 0, overdue: 0, hasSkillGap: false }),
    null,
  );
});

test('pace_delay preserves missing dates by default or anchors undated incomplete stages weekly when anchored', () => {
  const now = new Date('2026-11-18T05:00:00Z');
  const completed = new Set(['item-1']);

  const plain = buildAdaptedItems(items, completed, { mode: 'pace_delay', shift_days: 5 }, now);
  assert.equal(plain.shiftDays, 5);
  assert.equal(plain.focusSkill, null);
  assert.deepEqual(
    plain.items.map((i) => [i.source_item_id, i.target_date]),
    [
      ['item-2', '2026-11-24'],
      ['item-3', null],
      ['item-4', '2026-12-06'],
    ],
  );

  const anchored = buildAdaptedItems(
    items,
    completed,
    { mode: 'pace_delay', shift_days: 5, anchor_missing_dates_from: '2026-11-20' },
    now,
  );
  assert.deepEqual(
    anchored.items.map((i) => [i.source_item_id, i.target_date]),
    [
      ['item-2', '2026-11-24'],
      ['item-3', '2026-11-20'],
      ['item-4', '2026-12-06'],
    ],
  );
});

test('skill_gap splits target into 2-3 remedial steps sharing source_item_id and shifts later incomplete stages', () => {
  const now = new Date('2026-11-18T05:00:00Z');
  const completed = new Set(['item-1']);
  const result = buildAdaptedItems(
    items,
    completed,
    {
      mode: 'skill_gap',
      split_item_id: 'item-2',
      remedial_steps: [
        { objective: 'Luyện phát âm cụm từ chốt.', target_score: 70, target_date: '2026-11-22' },
        {
          objective: 'Thực hành thuyết trình 2 phút.',
          target_score: 78,
          target_date: '2026-11-26',
        },
      ],
      shift_days: 7,
    },
    now,
  );
  assert.equal(result.focusSkill, 'speaking');
  assert.equal(result.shiftDays, 7);
  assert.equal(result.items.length, 4);
  assert.equal(result.items[0]?.source_item_id, 'item-2');
  assert.equal(result.items[0]?.skill, 'speaking');
  assert.equal(result.items[1]?.source_item_id, 'item-2');
  assert.equal(result.items[1]?.skill, 'speaking');
  assert.equal(result.items[2]?.target_date, null);
  assert.equal(result.items[3]?.target_date, '2026-12-08');

  assert.throws(
    () =>
      buildAdaptedItems(
        items,
        completed,
        {
          mode: 'skill_gap',
          split_item_id: 'missing-id',
          remedial_steps: [
            { objective: 'A', target_score: null, target_date: null },
            { objective: 'B', target_score: null, target_date: null },
          ],
        },
        now,
      ),
    /INVALID_SPLIT_TARGET/,
  );

  assert.throws(
    () =>
      buildAdaptedItems(
        items,
        completed,
        {
          mode: 'skill_gap',
          split_item_id: 'item-1',
          remedial_steps: [
            { objective: 'A', target_score: null, target_date: null },
            { objective: 'B', target_score: null, target_date: null },
          ],
        },
        now,
      ),
    /SPLIT_TARGET_COMPLETED/,
  );
});

test('accelerated advances dates clamped to today VN and boosts scores clamped to 100', () => {
  assert.equal(advanceTargetDate('2026-11-20', 10, '2026-11-18'), '2026-11-18');
  assert.equal(advanceTargetDate('2026-12-01', 5, '2026-11-18'), '2026-11-26');
  assert.equal(advanceTargetDate(null, 5, '2026-11-18'), null);
  assert.equal(boostTargetScore(96.5, 5), 100);
  assert.equal(boostTargetScore(72.25, 4.5), 76.75);
  assert.equal(boostTargetScore(null, 10), null);

  // 2026-11-18T17:00:00Z is already 2026-11-19 in Asia/Ho_Chi_Minh (+07:00)
  const vnNextDay = new Date('2026-11-18T17:00:00Z');
  const result = buildAdaptedItems(
    items,
    new Set(['item-1']),
    { mode: 'accelerated', advance_days: 5, target_score_boost: 8 },
    vnNextDay,
  );
  assert.equal(result.shiftDays, -5);
  assert.equal(result.focusSkill, null);
  assert.deepEqual(
    result.items.map((i) => [i.target_date, i.target_score, i.goal_requirement]),
    [
      ['2026-11-19', 88, { min_evidence_count: 2, required_attainment: 'independent' }],
      [null, null, null],
      ['2026-11-26', 100, { min_evidence_count: 1, required_attainment: 'with_support' }],
    ],
  );

  // Active rubric scaling: IELTS 0..9 step 0.5 and general-comm 0..100 step 1
  const ielts = { scale_min: 0, scale_max: 9, step: 0.5 };
  assert.equal(boostTargetScore(7.5, 2, ielts), 9);
  assert.equal(boostTargetScore(6.5, 1, ielts), 7.5);
  assert.equal(boostTargetScore(6.5, 0.3, ielts), 7);
  const general = { scale_min: 0, scale_max: 100, step: 1 };
  assert.equal(boostTargetScore(75, 4.2, general), 79);
  assert.equal(boostTargetScore(95, 10, general), 100);
});
