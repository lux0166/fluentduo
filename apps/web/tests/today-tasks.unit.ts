import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pendingAssignments, taskStatus } from '../src/today-tasks';

const tasks = Array.from({ length: 25 }, (_, i) => ({
  id: String(i).padStart(2, '0'),
  due_at: new Date(Date.UTC(2026, 0, i + 1)).toISOString(),
}));

test('dashboard finds overdue work beyond the first page and excludes submitted work', async () => {
  const submitted = new Set(tasks.slice(0, 21).map((task) => task.id));
  const result = await pendingAssignments([...tasks].reverse(), async (id) => submitted.has(id));
  assert.deepEqual(
    result.map((task) => task.id),
    ['21', '22', '23'],
  );
  const first = result[0];
  assert.ok(first);
  assert.equal(taskStatus(first.due_at, Date.UTC(2026, 10, 13)), 'Quá hạn');
  assert.equal(taskStatus(first.due_at, Date.UTC(2025, 10, 13)), 'Chưa nộp');
});

test('queue distinguishes completed and unassigned work without listing submissions as pending', async () => {
  assert.deepEqual(await pendingAssignments(tasks, async () => true), []);
  assert.deepEqual(
    await pendingAssignments([], async () => {
      throw new Error('Unexpected read');
    }),
    [],
  );
});

test('submission reads stay bounded and failures do not become false pending work', async () => {
  let running = 0,
    peak = 0,
    reads = 0;
  const result = await pendingAssignments(tasks, async () => {
    reads++;
    peak = Math.max(peak, ++running);
    await new Promise<void>((resolve) => setImmediate(resolve));
    running--;
    return false;
  });
  assert.equal(result.length, 3);
  assert.equal(reads, 4);
  assert.equal(peak, 4);
  await assert.rejects(
    pendingAssignments(tasks, async () => {
      throw new Error('Network failed');
    }),
    /Network failed/,
  );
});
