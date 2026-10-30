import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nextReview, selectToday } from '../../apps/api/src/modules/learning/path/practice.policy';
import { contentInput } from '../../apps/api/src/modules/learning/path/content.contract';
test('review-v1 records first correct at one day, advances existing correct and resets wrong without claiming mastery', () => {
  const now = new Date('2026-10-28T23:30:00Z');
  assert.deepEqual(nextReview(now, 0, false, true), {
    stage: 0,
    next_due_at: new Date('2026-10-29T23:30:00Z'),
  });
  assert.deepEqual(nextReview(now, 0, true, true), {
    stage: 1,
    next_due_at: new Date('2026-10-31T23:30:00Z'),
  });
  assert.deepEqual(nextReview(now, 3, true, true), {
    stage: 3,
    next_due_at: new Date('2026-11-11T23:30:00Z'),
  });
  assert.deepEqual(nextReview(now, 3, true, false), {
    stage: 0,
    next_due_at: new Date('2026-10-29T23:30:00Z'),
  });
});
test('correct free practice before due preserves schedule; exact due advances while wrong resets', () => {
  const due = new Date('2026-10-29T00:00:00Z'),
    before = new Date('2026-10-28T23:59:59.999Z');
  assert.deepEqual(nextReview(before, 2, true, true, due), { stage: 2, next_due_at: due });
  assert.deepEqual(nextReview(due, 2, true, true, due), {
    stage: 3,
    next_due_at: new Date('2026-11-12T00:00:00Z'),
  });
  assert.deepEqual(nextReview(before, 2, true, false, due), {
    stage: 0,
    next_due_at: new Date('2026-10-29T23:59:59.999Z'),
  });
});
test('today budget uses deterministic due/id order, skips oversized tasks and never mutates input', () => {
  const items = [
    { item_id: 'b', title: 'Second', estimated_minutes: 4, next_due_at: '2026-10-28T00:00:00Z' },
    { item_id: 'a', title: 'Long', estimated_minutes: 20, next_due_at: '2026-10-27T00:00:00Z' },
    { item_id: 'c', title: 'Third', estimated_minutes: 5, next_due_at: '2026-10-28T00:00:00Z' },
  ];
  const before = JSON.stringify(items),
    selected = selectToday(items, 10);
  assert.deepEqual(
    selected.items.map((i) => i.item_id),
    ['b', 'c'],
  );
  assert.equal(selected.used_minutes, 9);
  assert.equal(selected.deferred_count, 1);
  assert.equal(JSON.stringify(items), before);
  assert.equal(selectToday(items, 3).reason_code, 'budget_too_small');
  assert.equal(selectToday([], 15).reason_code, 'no_due_items');
});
test('single-choice input refuses a nonexistent answer index and identical options', () => {
  const good = {
    competency_code: 'past_tense',
    title: 'Tell your story',
    prompt: 'Which sentence is correct?',
    options: ['I worked', 'I workeds'],
    correct_index: 0,
    explanation: 'Use the past form',
    support_level: 'guided',
    estimated_minutes: 5,
  };
  assert.equal(contentInput.safeParse(good).success, true);
  assert.equal(contentInput.safeParse({ ...good, correct_index: 2 }).success, false);
  assert.equal(contentInput.safeParse({ ...good, options: ['Same', 'Same'] }).success, false);
});
test('today prioritizes due reviews then approved goal assignments within one budget', () => {
  const review = {
    item_id: 'review',
    title: 'Review',
    estimated_minutes: 6,
    next_due_at: '2026-10-30T00:00:00Z',
  };
  const assignments = [
    {
      assignment_id: 'later',
      title: 'Later',
      estimated_minutes: 5,
      due_at: '2026-11-02T00:00:00Z',
    },
    {
      assignment_id: 'first',
      title: 'First',
      estimated_minutes: 4,
      due_at: '2026-11-01T00:00:00Z',
    },
  ];
  const selected = selectToday([review], 10, assignments);
  assert.deepEqual(
    selected.items.map((i) => i.item_id),
    ['review'],
  );
  assert.deepEqual(
    selected.assignments.map((i) => i.assignment_id),
    ['first'],
  );
  assert.equal(selected.used_minutes, 10);
  assert.equal(selected.deferred_count, 1);
  assert.equal(selectToday([], 5, assignments).reason_code, null);
});
