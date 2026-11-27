import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Assignment } from '../src/api';
import { allPendingAssignments, pendingAssignments, taskStatus } from '../src/today-tasks';

const tasks = Array.from({ length: 25 }, (_, i) => ({
  id: String(i).padStart(2, '0'),
  action_due_at: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
  submission_state: (i < 21 ? 'submitted' : 'not_submitted') as Assignment['submission_state'],
}));
test('dashboard finds overdue work beyond the first page and excludes submitted work', () => {
  const reversed = [...tasks].reverse();
  assert.deepEqual(
    pendingAssignments(reversed).map((row) => row.id),
    ['21', '22', '23'],
  );
  assert.deepEqual(
    reversed.map((row) => row.id),
    [...tasks].reverse().map((row) => row.id),
    'Do not mutate cached assignments',
  );
});
test('new revision deadlines determine order and expired revisions stay visible', () => {
  const deadline = '2026-01-01T00:00:00Z';
  const rows = [
    { id: 'd', action_due_at: deadline, submission_state: 'reviewed' },
    { id: 'b', action_due_at: deadline, submission_state: 'revision_requested' },
    { id: 'a', action_due_at: deadline, submission_state: 'revision_expired' },
    ...tasks,
  ] satisfies Pick<Assignment, 'id' | 'action_due_at' | 'submission_state'>[];
  assert.deepEqual(
    pendingAssignments(rows).map((row) => row.id),
    ['a', 'b', '21'],
  );
  assert.deepEqual(
    pendingAssignments(tasks.map((row) => ({ ...row, submission_state: 'reviewed' as const }))),
    [],
  );
  assert.deepEqual(pendingAssignments([]), []);
});
test('the deadline boundary matches server expiry', () => {
  const due = '2026-10-24T08:00:00Z',
    time = Date.parse(due);
  assert.equal(taskStatus(due, time - 1), 'Chưa nộp');
  assert.equal(taskStatus(due, time), 'Quá hạn');
  assert.equal(taskStatus(due, time + 1), 'Quá hạn');
});
test('allPendingAssignments returns every pending task beyond 3 in deadline order without mutating input', () => {
  const many = Array.from({ length: 6 }, (_, i) => ({
    id: `task-${i}`,
    action_due_at: new Date(Date.UTC(2026, 2, 10 - i)).toISOString(),
    submission_state: (i === 2 ? 'submitted' : 'not_submitted') as Assignment['submission_state'],
  }));
  const before = many.map((row) => row.id);
  const result = allPendingAssignments(many);
  assert.deepEqual(
    result.map((row) => row.id),
    ['task-5', 'task-4', 'task-3', 'task-1', 'task-0'],
  );
  assert.deepEqual(
    many.map((row) => row.id),
    before,
  );
});
