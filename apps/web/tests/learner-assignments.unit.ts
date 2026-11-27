import assert from 'node:assert/strict';
import test from 'node:test';
import type { Assignment } from '../src/api';
import {
  classifyAssignmentBucket,
  filterAndSortAssignments,
  formatAssignmentDueCue,
  summarizeAssignments,
} from '../src/learner-assignments-utils';

function makeAssignment(overrides: Partial<Assignment> & { id: string }): Assignment {
  return {
    enrollment_id: 'enr-1',
    lesson_id: null,
    teacher_id: 'tch-1',
    title: 'Bài tập mặc định',
    instructions: 'Hoàn thành yêu cầu.',
    focus_skill: 'writing',
    due_at: '2026-10-27T11:00:00.000Z',
    action_due_at: '2026-10-27T11:00:00.000Z',
    submission_state: 'not_submitted',
    version: 1,
    created_at: '2026-10-20T00:00:00.000Z',
    ...overrides,
  };
}

test('classifyAssignmentBucket and summarizeAssignments separate overdue, revision, todo, submitted, and reviewed', () => {
  const nowMs = Date.parse('2026-10-24T10:00:00.000Z');
  const overdueItem = makeAssignment({
    id: 'a-overdue',
    submission_state: 'not_submitted',
    action_due_at: '2026-10-23T10:00:00.000Z',
  });
  const revisionItem = makeAssignment({
    id: 'a-rev',
    submission_state: 'revision_requested',
    action_due_at: '2026-10-26T10:00:00.000Z',
  });
  const todoItem = makeAssignment({
    id: 'a-todo',
    submission_state: 'not_submitted',
    action_due_at: '2026-10-28T10:00:00.000Z',
  });
  const submittedItem = makeAssignment({
    id: 'a-sub',
    submission_state: 'submitted',
    action_due_at: '2026-10-25T10:00:00.000Z',
  });
  const reviewedItem = makeAssignment({
    id: 'a-revd',
    submission_state: 'reviewed',
    action_due_at: '2026-10-22T10:00:00.000Z',
  });
  const items = [overdueItem, revisionItem, todoItem, submittedItem, reviewedItem];

  assert.equal(classifyAssignmentBucket(overdueItem, nowMs), 'overdue');
  assert.equal(classifyAssignmentBucket(revisionItem, nowMs), 'revision');
  assert.equal(classifyAssignmentBucket(todoItem, nowMs), 'todo');
  assert.equal(classifyAssignmentBucket(submittedItem, nowMs), 'submitted');
  assert.equal(classifyAssignmentBucket(reviewedItem, nowMs), 'reviewed');

  assert.deepEqual(summarizeAssignments(items, nowMs), {
    total: 5,
    pending: 3,
    overdue: 1,
    revision: 1,
    submitted: 1,
    reviewed: 1,
  });
});

test('filterAndSortAssignments prioritizes urgent items first and filters by status and skill', () => {
  const nowMs = Date.parse('2026-10-24T10:00:00.000Z');
  const reviewed = makeAssignment({
    id: '1-reviewed',
    focus_skill: 'reading',
    submission_state: 'reviewed',
    action_due_at: '2026-10-21T10:00:00.000Z',
  });
  const todo = makeAssignment({
    id: '2-todo',
    focus_skill: 'listening',
    submission_state: 'not_submitted',
    action_due_at: '2026-10-29T10:00:00.000Z',
  });
  const overdue = makeAssignment({
    id: '3-overdue',
    focus_skill: 'speaking',
    submission_state: 'not_submitted',
    action_due_at: '2026-10-22T10:00:00.000Z',
  });
  const revision = makeAssignment({
    id: '4-revision',
    focus_skill: 'writing',
    submission_state: 'revision_requested',
    action_due_at: '2026-10-25T10:00:00.000Z',
  });

  const sortedAll = filterAndSortAssignments([reviewed, todo, overdue, revision], 'all', '', nowMs);
  assert.deepEqual(
    sortedAll.map((a) => a.id),
    ['3-overdue', '4-revision', '2-todo', '1-reviewed'],
  );

  assert.deepEqual(
    filterAndSortAssignments([reviewed, todo, overdue, revision], 'todo', '', nowMs).map(
      (a) => a.id,
    ),
    ['3-overdue', '4-revision', '2-todo'],
  );
  assert.deepEqual(
    filterAndSortAssignments([reviewed, todo, overdue, revision], 'all', 'reading', nowMs).map(
      (a) => a.id,
    ),
    ['1-reviewed'],
  );
});

test('formatAssignmentDueCue computes Vietnamese urgency cues safely in Asia/Ho_Chi_Minh', () => {
  const nowMs = Date.parse('2026-10-24T10:00:00.000Z');
  assert.deepEqual(
    formatAssignmentDueCue(
      { submission_state: 'not_submitted', action_due_at: '2026-10-22T10:00:00.000Z' },
      nowMs,
    ),
    { text: 'Quá hạn 2 ngày', tone: 'danger' },
  );
  assert.deepEqual(
    formatAssignmentDueCue(
      { submission_state: 'not_submitted', action_due_at: '2026-10-24T11:30:00.000Z' },
      nowMs,
    ),
    { text: 'Hôm nay · 18:30', tone: 'warning' },
  );
  assert.deepEqual(
    formatAssignmentDueCue(
      { submission_state: 'not_submitted', action_due_at: '2026-10-29T10:00:00.000Z' },
      nowMs,
    ),
    { text: 'Còn 5 ngày', tone: 'neutral' },
  );
  assert.deepEqual(
    formatAssignmentDueCue(
      { submission_state: 'reviewed', action_due_at: '2026-10-20T10:00:00.000Z' },
      nowMs,
    ),
    { text: 'Đã có điểm', tone: 'success' },
  );
});
