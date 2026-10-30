import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import { objectBody, valueId } from '../helpers/test-app';
import { learningPathFixture } from '../helpers/learning-path-fixture';
const key = () => ({ 'Idempotency-Key': randomUUID() });
const workspaceSchema = z.object({
  plan: z.object({ id: z.string(), version: z.number(), status: z.string() }).nullable(),
  criteria: z.array(
    z.object({
      id: z.string(),
      competency_code: z.string(),
      state: z.string(),
      achieved: z.boolean(),
      ready_for_review: z.boolean(),
      decision_state: z.string(),
      observations: z.array(z.object({ id: z.string(), valid: z.boolean() })),
    }),
  ),
});
test('two learners get evidence-based different tasks; approvals/replay, source corrections and mentor access are enforced', async () => {
  const f = await learningPathFixture();
  const { ctx, m, s, o, b, enrollmentId, enrollmentB, p } = f;
  try {
    const empty = workspaceSchema.parse(
      (await s.request('GET', `/api/v1/enrollments/${enrollmentId}/learning-workspace`)).body,
    );
    assert.equal(empty.criteria[0]?.state, 'not_observed');
    assert.equal(
      (await o.request('GET', `/api/v1/enrollments/${enrollmentId}/learning-workspace`)).status,
      404,
    );
    assert.equal(
      (await b.request('GET', `/api/v1/enrollments/${enrollmentId}/learning-workspace`)).status,
      404,
    );
    assert.equal(
      (
        await s.request(
          'POST',
          `/api/v1/enrollments/${enrollmentId}/task-recommendations`,
          {},
          key(),
        )
      ).status,
      404,
    );
    const source = await f.assessment('needs_practice');
    const ra = await m.request(
      'POST',
      `/api/v1/enrollments/${enrollmentId}/task-recommendations`,
      {},
      key(),
    );
    const rb = await m.request(
      'POST',
      `/api/v1/enrollments/${enrollmentB}/task-recommendations`,
      {},
      key(),
    );
    const list = z.object({
      items: z.array(
        z.object({
          id: z.string(),
          content_id: z.string(),
          reason_code: z.string(),
          version: z.number(),
        }),
      ),
    });
    const ca = list.parse(ra.body).items[0],
      cb = list.parse(rb.body).items[0];
    assert.ok(ca && cb);
    assert.equal(ca.content_id, f.guided);
    assert.equal(cb.content_id, f.diagnostic);
    assert.equal(ca.reason_code, 'competency_gap');
    const approvePath = `/api/v1/learning-recommendations/${ca.id}/decisions`,
      approve = {
        version: 1,
        decision: 'approve',
        reason: 'Appropriate task',
        due_at: new Date(Date.now() + 86400000).toISOString(),
      },
      idem = key();
    const approved = await m.request('POST', approvePath, approve, idem);
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    assert.ok(objectBody(approved.body).assignment_id);
    assert.deepEqual((await m.request('POST', approvePath, approve, idem)).body, approved.body);
    assert.equal(
      (await m.request('POST', approvePath, { ...approve, reason: 'Different intent' }, idem))
        .status,
      409,
    );
    assert.equal(
      (
        await s.request(
          'GET',
          `/api/v1/assignments/${String(objectBody(approved.body).assignment_id)}`,
        )
      ).status,
      200,
    );
    const pending = await m.request(
      'POST',
      `/api/v1/enrollments/${enrollmentId}/task-recommendations`,
      {},
      key(),
    );
    const oldCandidate = list.parse(pending.body).items[0];
    assert.ok(oldCandidate);
    const correction = await m.request('POST', `/api/v1/assessments/${source.id}/corrections`, {
      reason: 'Correct measurement',
      scores: ['speaking', 'listening', 'reading', 'writing'].map((skill) => ({
        skill,
        score: 60,
      })),
      comment: 'Corrected',
    });
    assert.equal(correction.status, 201);
    assert.equal(
      (
        await m.request(
          'POST',
          `/api/v1/assessments/${valueId(correction.body)}/publications`,
          { version: 1 },
          key(),
        )
      ).status,
      200,
    );
    const stale = await m.request(
      'POST',
      `/api/v1/learning-recommendations/${oldCandidate.id}/decisions`,
      approve,
      key(),
    );
    assert.equal(stale.status, 409);
    assert.equal(objectBody(stale.body).code, 'STALE_RECOMMENDATION');
    const profile = workspaceSchema.parse(
      (await s.request('GET', `/api/v1/enrollments/${enrollmentId}/goal-evidence`)).body,
    );
    assert.equal(profile.criteria[0]?.state, 'not_observed');
    assert.equal(profile.criteria[0]?.observations[0]?.valid, false);
    const observation1 = await f.assessment('independent');
    ctx.clock.instant = new Date(ctx.clock.now().getTime() + 1000);
    const observation2 = await f.assessment('independent');
    const confirm = await m.request(
      'POST',
      `/api/v1/learning-criteria/${p.criterionId}/confirmations`,
      {
        observation_ids: [observation1.observationId, observation2.observationId],
        reason: 'Two distinct tasks achieved',
      },
      key(),
    );
    assert.equal(confirm.status, 201, JSON.stringify(confirm.body));
    const confirmed = workspaceSchema.parse(
      (await s.request('GET', `/api/v1/enrollments/${enrollmentId}/goal-evidence`)).body,
    );
    assert.equal(confirmed.criteria[0]?.achieved, true);
    // New conflicting evidence invalidates the previous achievement instead of silently keeping mastery.
    ctx.clock.instant = new Date(ctx.clock.now().getTime() + 1000);
    await f.assessment('with_support');
    const changed = workspaceSchema.parse(
      (await s.request('GET', `/api/v1/enrollments/${enrollmentId}/goal-evidence`)).body,
    );
    assert.equal(changed.criteria[0]?.achieved, false);
    assert.equal(changed.criteria[0]?.decision_state, 'stale');
    const rec = await m.request(
      'POST',
      `/api/v1/enrollments/${enrollmentId}/plan-recommendations`,
      {},
      key(),
    );
    assert.equal(rec.status, 201, JSON.stringify(rec.body));
    const mentorWorkspace = await m.request(
      'GET',
      `/api/v1/enrollments/${enrollmentId}/learning-workspace`,
    );
    assert.equal(mentorWorkspace.status, 200, JSON.stringify(mentorWorkspace.body));
    workspaceSchema.parse(mentorWorkspace.body);
    const decided = await m.request(
      'POST',
      `/api/v1/learning-recommendations/${valueId(rec.body)}/decisions`,
      { version: 1, decision: 'approve', reason: 'More guided practice needed' },
      key(),
    );
    assert.equal(decided.status, 200, JSON.stringify(decided.body));
    const draftId = objectBody(decided.body).draft_plan_id;
    assert.equal(typeof draftId, 'string');
    const before = workspaceSchema.parse(
      (await s.request('GET', `/api/v1/enrollments/${enrollmentId}/learning-workspace`)).body,
    );
    assert.equal(before.plan?.id, p.id, 'New draft not auto-published');
    await ctx.fixtures.query('UPDATE enrollments SET mentor_id=$2 WHERE id=$1', [
      enrollmentId,
      f.other.id,
    ]);
    assert.equal(
      (await m.request('POST', approvePath, approve, idem)).status,
      404,
      'Former mentor replay revoked',
    );
  } finally {
    await ctx.close();
  }
});
