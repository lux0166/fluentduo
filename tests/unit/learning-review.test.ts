import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  learningAttention,
  summarizeCriteria,
} from '../../apps/api/src/modules/learning/domain/learning-review';
import type { ReviewCriterion } from '../../apps/api/src/modules/learning/domain/learning-review';

const empty = {
  planPublished: false,
  baselineAvailable: false,
  comparisonAvailable: false,
  criteria: [],
  stages: [],
  overdueAssignments: { count: 0, resource_ids: [] },
  dueReviews: { count: 0, resource_ids: [] },
  awaitingReview: { count: 0, resource_ids: [] },
  skills: [{ delta: null }],
};
test('learning review identifies absent evidence without turning absence or attendance into low ability', () => {
  assert.deepEqual(learningAttention(empty), [
    { code: 'plan_not_published', count: 1, resource_ids: [] },
    { code: 'assessment_baseline_missing', count: 1, resource_ids: [] },
  ]);
  assert.deepEqual(learningAttention({ ...empty, planPublished: true, baselineAvailable: true }), [
    { code: 'assessment_comparison_missing', count: 1, resource_ids: [] },
  ]);
  assert.equal(
    learningAttention({ ...empty, skills: [{ delta: -10 }] }).some(
      (item) => item.code === 'skill_score_declined',
    ),
    false,
    'An incomparable measurement cannot establish a decline even if an upstream delta is supplied',
  );
  assert.deepEqual(
    learningAttention({
      ...empty,
      planPublished: true,
      baselineAvailable: true,
      comparisonAvailable: true,
      skills: [{ delta: null }, { delta: 0 }, { delta: 2 }],
    }),
    [],
  );
});
test('learning review preserves reasons in policy order and total counts when samples are trimmed', () => {
  const criteria: ReviewCriterion[] = Array.from({ length: 8 }, (_, index) => ({
    id: `criterion-${index}`,
    state: 'independent',
    achieved: false,
    ready_for_review: true,
    decision_state: 'stale',
  }));
  const attention = learningAttention({
    ...empty,
    planPublished: true,
    baselineAvailable: true,
    comparisonAvailable: true,
    criteria,
    overdueAssignments: { count: 12, resource_ids: ['a', 'b', 'c', 'd', 'e'] },
    stages: [
      { item_id: 'stage-1', overdue: true },
      { item_id: 'stage-2', overdue: false },
    ],
    dueReviews: {
      count: 7,
      resource_ids: [
        'practice-1',
        'practice-2',
        'practice-3',
        'practice-4',
        'practice-5',
        'practice-6',
      ],
    },
    awaitingReview: { count: 2, resource_ids: ['assignment-1', 'assignment-2'] },
    skills: [{ delta: -1 }, { delta: null }, { delta: -0.01 }, { delta: 2 }],
  });
  assert.deepEqual(
    attention.map((item) => item.code),
    [
      'evidence_stale',
      'overdue_assignments',
      'stages_overdue',
      'reviews_due',
      'awaiting_review',
      'criteria_ready',
      'skill_score_declined',
    ],
  );
  assert.equal(attention[0]?.count, 8);
  assert.equal(attention[0]?.resource_ids.length, 5);
  assert.equal(attention[1]?.count, 12);
  assert.deepEqual(attention.at(-1), { code: 'skill_score_declined', count: 2, resource_ids: [] });
  assert.ok(attention.every((item) => item.resource_ids.length <= 5));
});
test('criterion summary keeps observation state, mentor confirmation and readiness distinct', () => {
  const criterion = (
    id: string,
    state: ReviewCriterion['state'],
    extra: Partial<ReviewCriterion> = {},
  ): ReviewCriterion => ({
    id,
    state,
    achieved: false,
    ready_for_review: false,
    decision_state: 'none',
    ...extra,
  });
  assert.deepEqual(
    summarizeCriteria([
      criterion('1', 'not_observed'),
      criterion('2', 'needs_practice'),
      criterion('3', 'with_support', { decision_state: 'stale' }),
      criterion('4', 'independent', { ready_for_review: true }),
      criterion('5', 'independent', { achieved: true, decision_state: 'confirmed' }),
    ]),
    {
      total: 5,
      not_observed: 1,
      needs_practice: 1,
      with_support: 1,
      independent: 2,
      confirmed: 1,
      ready_for_review: 1,
      stale: 1,
    },
  );
});
