import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import { learningPathFixture } from '../helpers/learning-path-fixture';
import { valueId } from '../helpers/test-app';

const todaySchema = z.object({
  items: z.array(z.object({ item_id: z.string() })),
  assignments: z.array(
    z.object({ assignment_id: z.string(), reason_code: z.literal('assigned_goal_task') }),
  ),
  used_minutes: z.number(),
  deferred_count: z.number(),
});
test('today includes only approved unsubmitted future assignments, scoped to learner, without writing on read', async () => {
  const f = await learningPathFixture();
  try {
    await f.assessment('needs_practice');
    const candidates = await f.m.request(
      'POST',
      `/api/v1/enrollments/${f.enrollmentId}/task-recommendations`,
      {},
      { 'Idempotency-Key': randomUUID() },
    );
    const rec = z.object({ items: z.array(z.object({ id: z.string() })) }).parse(candidates.body)
      .items[0];
    assert.ok(rec);
    const path = `/api/v1/enrollments/${f.enrollmentId}/today-study-plan`;
    assert.deepEqual(todaySchema.parse((await f.s.request('GET', path)).body).assignments, []);
    const approved = await f.m.request(
      'POST',
      `/api/v1/learning-recommendations/${rec.id}/decisions`,
      {
        version: 1,
        decision: 'approve',
        reason: 'Practice the current goal',
        due_at: new Date(f.ctx.clock.now().getTime() + 86400000).toISOString(),
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(approved.status, 200);
    const assignmentId = z.object({ assignment_id: z.string() }).parse(approved.body).assignment_id;
    const counts = async () =>
      (
        await f.ctx.fixtures.query<{ n: number }>(
          'SELECT count(*)::int AS n FROM audit_events WHERE actor_id=ANY($1::uuid[])',
          [[f.student.id, f.mentor.id]],
        )
      ).rows[0]?.n;
    const before = await counts();
    const first = await f.s.request('GET', path);
    const plan = todaySchema.parse(first.body);
    assert.deepEqual(
      plan.assignments.map((a) => a.assignment_id),
      [assignmentId],
    );
    assert.equal(plan.used_minutes, 5);
    assert.deepEqual((await f.s.request('GET', path)).body, first.body);
    assert.equal(
      await counts(),
      before,
      'Reading the daily plan cannot create audit/attempt/assignment writes',
    );
    assert.equal((await f.b.request('GET', path)).status, 404);
    const sourceAssignment = await f.m.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'Error source',
      instructions: 'Describe a past event',
      due_at: new Date(f.ctx.clock.now().getTime() + 86400000).toISOString(),
    });
    const sourceSubmission = await f.s.request(
      'PUT',
      `/api/v1/assignments/${valueId(sourceAssignment.body)}/submission`,
      { version: 0, answer_text: 'I builded' },
    );
    const sourceReview = await f.m.request(
      'POST',
      `/api/v1/submissions/${valueId(sourceSubmission.body)}/reviews`,
      { version: 1, score: 50, feedback: 'Use built' },
    );
    const error = await f.m.request(
      'POST',
      `/api/v1/enrollments/${f.enrollmentId}/learning-errors`,
      {
        source_kind: 'submission',
        source_id: valueId(sourceSubmission.body),
        source_version: 2,
        competency_code: f.code,
        excerpt: 'builded',
        correction: 'built',
        content_id: f.guided,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(sourceReview.status, 200);
    assert.equal(error.status, 201);
    const deduplicated = todaySchema.parse((await f.s.request('GET', path)).body);
    assert.equal(deduplicated.items.length, 1);
    assert.equal(
      deduplicated.assignments.length,
      0,
      'The same content cannot be suggested twice as a due review and a formal task',
    );
    const itemId = z.object({ item_id: z.string() }).parse(error.body).item_id;
    assert.equal(
      (
        await f.s.request(
          'POST',
          `/api/v1/practice-items/${itemId}/attempts`,
          { answer_index: 0 },
          { 'Idempotency-Key': randomUUID() },
        )
      ).status,
      201,
    );
    assert.deepEqual(
      todaySchema
        .parse((await f.s.request('GET', path)).body)
        .assignments.map((a) => a.assignment_id),
      [assignmentId],
    );
    await f.ctx.fixtures.query('UPDATE assignments SET due_at=$2 WHERE id=$1', [
      assignmentId,
      new Date(f.ctx.clock.now().getTime() + 1000),
    ]);
    f.ctx.clock.instant = new Date(f.ctx.clock.now().getTime() + 1000);
    assert.deepEqual(
      todaySchema.parse((await f.s.request('GET', path)).body).assignments,
      [],
      'Exact deadline is no longer writable',
    );
    f.ctx.clock.instant = new Date(f.ctx.clock.now().getTime() - 1000);
    await f.ctx.fixtures.query('UPDATE assignments SET due_at=$2 WHERE id=$1', [
      assignmentId,
      new Date(f.ctx.clock.now().getTime() + 86400000),
    ]);
    const submitted = await f.s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
      version: 0,
      answer_text: 'I built a project.',
    });
    assert.equal(submitted.status, 201);
    assert.ok(valueId(submitted.body));
    assert.deepEqual(
      todaySchema.parse((await f.s.request('GET', path)).body).assignments,
      [],
      'Submitted work must not be proposed again while awaiting review',
    );
  } finally {
    await f.ctx.close();
  }
});
