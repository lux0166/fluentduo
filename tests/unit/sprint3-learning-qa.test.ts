import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildAdaptedItems,
  suggestedAdaptationMode,
} from '../../apps/api/src/modules/learning/domain/adaptive-plan-policy';
import { summarizeStages } from '../../apps/api/src/modules/learning/domain/stage-progress';
import type { StageRow } from '../../apps/api/src/modules/learning/domain/stage-model';
import type { StoredPlanItem } from '../../apps/api/src/modules/learning/infrastructure/plans.repository';
import { deriveNotificationCategory } from '../../apps/api/src/modules/notifications/infrastructure/notifications.repository';
import { formatVietnamLessonTime } from '../../apps/api/src/modules/notifications/notifications.public';

function makeStage(
  overrides: Partial<StageRow> & Pick<StageRow, 'item_id' | 'sequence_no'>,
): StageRow {
  return {
    objective: `Objective ${overrides.sequence_no}`,
    target_date: null,
    status: 'not_started',
    reason: '',
    updated_by: null,
    updated_at: null,
    version: 0,
    ...overrides,
  };
}

test('F3.2: suggestedAdaptationMode requires on-time completions for accelerated and never falsely suggests accelerated on late completions', () => {
  assert.equal(
    suggestedAdaptationMode({
      total: 3,
      completed: 1,
      overdue: 0,
      hasSkillGap: false,
      onTimeCompleted: 1,
      lateCompleted: 0,
    }),
    'accelerated',
  );
  assert.equal(
    suggestedAdaptationMode({
      total: 3,
      completed: 1,
      overdue: 0,
      hasSkillGap: false,
      onTimeCompleted: 0,
      lateCompleted: 1,
    }),
    null,
    'Late completion without overdue remaining stages must NOT falsely suggest accelerated',
  );
  assert.equal(
    suggestedAdaptationMode({
      total: 3,
      completed: 2,
      overdue: 0,
      hasSkillGap: false,
      onTimeCompleted: 1,
      lateCompleted: 1,
    }),
    null,
    'Mixed on-time and late completions must NOT suggest accelerated',
  );
  assert.equal(
    suggestedAdaptationMode({
      total: 3,
      completed: 1,
      overdue: 0,
      hasSkillGap: false,
      onTimeCompleted: 0,
      lateCompleted: 0,
    }),
    null,
    'Undated completion without on-time evidence must NOT suggest accelerated',
  );
  // Backward compatibility when pace fields are omitted
  assert.equal(
    suggestedAdaptationMode({ total: 3, completed: 1, overdue: 0, hasSkillGap: false }),
    'accelerated',
  );
});

test('F3.2: summarizeStages computes Vietnam-date absorption pace metrics and gates accelerated suggestion', () => {
  // 2026-10-24T17:00:00Z is 2026-10-25 00:00:00 in Asia/Ho_Chi_Minh -> 1 day LATE vs target_date 2026-10-24
  const lateSummary = summarizeStages(
    [
      makeStage({
        item_id: 's1',
        sequence_no: 1,
        target_date: '2026-10-24',
        status: 'completed',
        updated_at: new Date('2026-10-24T17:00:00Z'),
      }),
      makeStage({
        item_id: 's2',
        sequence_no: 2,
        target_date: '2026-11-10',
        status: 'in_progress',
      }),
    ],
    new Date('2026-10-25T02:00:00Z'),
  );
  assert.equal(lateSummary.suggested_mode, null);
  assert.deepEqual(lateSummary.learning_pace, {
    on_time_completed: 0,
    late_completed: 1,
    status: 'slow',
  });

  // 2026-10-23T10:00:00Z is 2026-10-23 17:00 VN -> strictly early vs target_date 2026-10-24
  const fastSummary = summarizeStages(
    [
      makeStage({
        item_id: 's1',
        sequence_no: 1,
        target_date: '2026-10-24',
        status: 'completed',
        updated_at: new Date('2026-10-23T10:00:00Z'),
      }),
      makeStage({
        item_id: 's2',
        sequence_no: 2,
        target_date: '2026-11-10',
        status: 'not_started',
      }),
    ],
    new Date('2026-10-25T02:00:00Z'),
  );
  assert.equal(fastSummary.suggested_mode, 'accelerated');
  assert.deepEqual(fastSummary.learning_pace, {
    on_time_completed: 1,
    late_completed: 0,
    status: 'fast',
  });

  // 2026-10-24T16:59:59Z is 2026-10-24 23:59:59 VN -> right on target_date 2026-10-24
  const onTrackSummary = summarizeStages(
    [
      makeStage({
        item_id: 's1',
        sequence_no: 1,
        target_date: '2026-10-24',
        status: 'completed',
        updated_at: new Date('2026-10-24T16:59:59Z'),
      }),
      makeStage({
        item_id: 's2',
        sequence_no: 2,
        target_date: '2026-11-10',
        status: 'not_started',
      }),
    ],
    new Date('2026-10-25T02:00:00Z'),
  );
  assert.equal(onTrackSummary.suggested_mode, 'accelerated');
  assert.deepEqual(onTrackSummary.learning_pace, {
    on_time_completed: 1,
    late_completed: 0,
    status: 'on_track',
  });

  // No completed dated stages and no overdue -> insufficient_data
  const insufficient = summarizeStages(
    [
      makeStage({
        item_id: 's1',
        sequence_no: 1,
        target_date: '2026-11-10',
        status: 'in_progress',
      }),
    ],
    new Date('2026-10-25T02:00:00Z'),
  );
  assert.deepEqual(insufficient.learning_pace, {
    on_time_completed: 0,
    late_completed: 0,
    status: 'insufficient_data',
  });
});

test('F3.2: buildAdaptedItems(skill_gap) preserves parent goal_requirement on the last remedial step', () => {
  const existing: StoredPlanItem[] = [
    {
      id: 'item-1',
      sequence_no: 1,
      skill: 'speaking',
      objective: 'Deliver structured proposal',
      source_item_id: null,
      target_score: 80,
      target_date: '2026-11-20',
      goal_requirement: { min_evidence_count: 2, required_attainment: 'independent' },
    },
    {
      id: 'item-2',
      sequence_no: 2,
      skill: 'writing',
      objective: 'Write follow-up report',
      source_item_id: null,
      target_score: 75,
      target_date: '2026-12-01',
      goal_requirement: { min_evidence_count: 1, required_attainment: 'with_support' },
    },
  ];
  const adapted = buildAdaptedItems(
    existing,
    new Set(),
    {
      mode: 'skill_gap',
      split_item_id: 'item-1',
      remedial_steps: [
        { objective: 'Step 1: outline', target_score: 70, target_date: '2026-11-22' },
        { objective: 'Step 2: rehearse', target_score: 75, target_date: '2026-11-25' },
        { objective: 'Step 3: full delivery', target_score: 80, target_date: '2026-11-28' },
      ],
      shift_days: 5,
    },
    new Date('2026-11-18T05:00:00Z'),
  );
  assert.equal(adapted.items.length, 4);
  assert.equal(adapted.items[0]?.goal_requirement, null);
  assert.equal(adapted.items[1]?.goal_requirement, null);
  assert.deepEqual(adapted.items[2]?.goal_requirement, {
    min_evidence_count: 2,
    required_attainment: 'independent',
  });
  assert.deepEqual(adapted.items[3]?.goal_requirement, {
    min_evidence_count: 1,
    required_attainment: 'with_support',
  });
});

test('F3.3: deriveNotificationCategory classifies low_quality_alert as alert and 24h reminders as lesson_reminder', () => {
  assert.equal(
    deriveNotificationCategory(
      'lesson:00000000-0000-4000-8000-000000000001:low_quality_alert:00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000001',
    ),
    'alert',
  );
  assert.equal(
    deriveNotificationCategory(
      'lesson:00000000-0000-4000-8000-000000000001:reminder:24h:00000000-0000-4000-8000-000000000002',
      '00000000-0000-4000-8000-000000000001',
    ),
    'lesson_reminder',
  );
  assert.equal(
    formatVietnamLessonTime(new Date('2026-10-25T18:30:00Z')),
    '01:30 26/10/2026 (GMT+7)',
  );
});
