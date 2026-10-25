import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody, valueId, valueVersion } from '../helpers/test-app';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';

const historyPage = z
  .object({
    items: z.array(
      z
        .object({
          id: z.uuid(),
          actor_id: z.uuid().nullable(),
          actor_display_name: z.string().nullable(),
          action: z.string(),
          entity_type: z.string(),
          entity_id: z.uuid(),
          safe_metadata: z.record(z.string(), z.unknown()),
          created_at: z.string(),
        })
        .strict(),
    ),
    next_cursor: z.string().nullable(),
  })
  .strict();
async function setup() {
  const ctx = await testApp();
  ctx.clock.instant = new Date();
  try {
    const admin = await ctx.actor('admin'),
      mentor = await ctx.actor('teacher'),
      student = await ctx.actor('student'),
      other = await ctx.actor('teacher');
    const academics = ctx.app.get(AcademicsService);
    const course = await academics.createCourse(admin, {
      code: randomUUID(),
      title: 'Learning history scope fixture',
      package_units: 12,
      price_vnd: 1200000,
    });
    const enrollment = await academics.createEnrollment(admin, {
      student_id: student.id,
      mentor_id: mentor.id,
      course_id: course.id,
    });
    const otherEnrollment = await academics.createEnrollment(admin, {
      student_id: student.id,
      mentor_id: other.id,
      course_id: course.id,
    });
    const a = await ctx.client(admin),
      m = await ctx.client(mentor),
      s = await ctx.client(student),
      o = await ctx.client(other);
    return {
      ctx,
      admin,
      mentor,
      student,
      other,
      enrollment,
      otherEnrollment,
      a,
      m,
      s,
      o,
      path: `/api/v1/enrollments/${enrollment.id}/learning-history`,
    };
  } catch (error) {
    await ctx.close();
    throw error;
  }
}
test('learning history is available only to the current mentor/admin and preserves educational changes without exposing global audit', async () => {
  const f = await setup();
  const { ctx, a, m, s, o, path, enrollment, otherEnrollment, other } = f;
  try {
    const empty = await m.request('GET', path);
    assert.equal(empty.status, 200, JSON.stringify(empty.body));
    assert.deepEqual(historyPage.parse(empty.body).items, []);
    const plan = await m.request('POST', `/api/v1/enrollments/${enrollment.id}/learning-plans`, {
      goal: 'First published objective',
      items: [{ skill: 'speaking', objective: 'Present a clear argument' }],
      base_plan_id: null,
      base_version: 0,
    });
    assert.equal(plan.status, 201);
    const planId = valueId(plan.body);
    const published = await m.request(
      'POST',
      `/api/v1/learning-plans/${planId}/publications`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(published.status, 200);
    const assignment = await m.request('POST', '/api/v1/assignments', {
      enrollment_id: enrollment.id,
      title: 'Learning reflection',
      instructions: 'Explain your next learning goal',
      due_at: new Date(ctx.clock.now().getTime() + 86400000).toISOString(),
    });
    assert.equal(assignment.status, 201);
    const submission = await s.request(
      'PUT',
      `/api/v1/assignments/${valueId(assignment.body)}/submission`,
      { answer_text: 'I will practice linking ideas', version: 0 },
    );
    assert.equal(submission.status, 201);
    const firstReview = await m.request(
      'POST',
      `/api/v1/submissions/${valueId(submission.body)}/reviews`,
      { score: 70, feedback: 'Clear first attempt', version: 1 },
    );
    assert.equal(firstReview.status, 200);
    const revised = await m.request(
      'POST',
      `/api/v1/submissions/${valueId(submission.body)}/reviews`,
      {
        score: 80,
        feedback: 'Corrected scoring evidence',
        version: valueVersion(firstReview.body),
      },
    );
    assert.equal(revised.status, 200);
    const foreignPlan = await o.request(
      'POST',
      `/api/v1/enrollments/${otherEnrollment.id}/learning-plans`,
      {
        goal: 'Unrelated enrollment',
        items: [{ skill: 'reading', objective: 'Read a paragraph' }],
        base_plan_id: null,
        base_version: 0,
      },
    );
    assert.equal(foreignPlan.status, 201);
    await ctx.fixtures.query(
      'INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,trace_id,safe_metadata) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [
        randomUUID(),
        f.admin.id,
        'payment.confirmed',
        'learning_plan',
        planId,
        randomUUID(),
        JSON.stringify({ reason: 'PrivateFinanceMarker', amount_vnd: 1200000 }),
      ],
    );
    const response = await m.request('GET', path + '?limit=100');
    assert.equal(response.status, 200);
    const page = historyPage.parse(response.body);
    assert.ok(
      page.items.some(
        (e) =>
          e.action === 'learning_plan.published' &&
          e.safe_metadata.version === 2 &&
          e.safe_metadata.revision === 1,
      ),
    );
    assert.ok(
      page.items.some(
        (e) =>
          e.action === 'submission.reviewed' &&
          e.safe_metadata.previous_score === 70 &&
          e.safe_metadata.new_score === 80 &&
          e.safe_metadata.version === 3,
      ),
    );
    assert.ok(
      page.items.some(
        (e) => e.actor_id === f.student.id && e.actor_display_name === f.student.display_name,
      ),
    );
    assert.ok(
      page.items.every(
        (e) => e.entity_id !== valueId(foreignPlan.body) && !e.action.startsWith('payment.'),
      ),
    );
    assert.ok(!JSON.stringify(page).includes('PrivateFinanceMarker'));
    assert.equal((await a.request('GET', path)).status, 200);
    assert.equal((await s.request('GET', path)).status, 403);
    assert.equal((await o.request('GET', path)).status, 404);
    assert.equal((await m.request('GET', '/api/v1/audit-events')).status, 403);
    assert.equal((await m.request('GET', path + '?entity_type=payment')).status, 422);
    assert.equal((await m.request('GET', path + '?actor_id=' + f.admin.id)).status, 422);
    assert.equal(
      (await fetch(ctx.base + path, { signal: AbortSignal.timeout(10000) })).status,
      401,
    );
    const foreignFilter = await m.request('GET', path + '?entity_id=' + valueId(foreignPlan.body));
    assert.equal(foreignFilter.status, 200);
    assert.deepEqual(historyPage.parse(foreignFilter.body).items, []);
    const adminFirst = historyPage.parse((await a.request('GET', path + '?limit=1')).body);
    assert.ok(adminFirst.next_cursor);
    assert.equal(
      (
        await a.request(
          'GET',
          `/api/v1/enrollments/${otherEnrollment.id}/learning-history?cursor=${encodeURIComponent(adminFirst.next_cursor)}`,
        )
      ).status,
      422,
    );
    const first = historyPage.parse((await m.request('GET', path + '?limit=1')).body);
    assert.ok(first.next_cursor);
    assert.equal(
      (await a.request('GET', path + '?cursor=' + encodeURIComponent(first.next_cursor))).status,
      422,
    );
    assert.equal(
      (
        await m.request(
          'GET',
          path + '?entity_type=assessment&cursor=' + encodeURIComponent(first.next_cursor),
        )
      ).status,
      422,
    );
    const transfer = await a.request('PATCH', `/api/v1/enrollments/${enrollment.id}`, {
      mentor_id: other.id,
      version: 1,
      reason: 'Authorized handover',
    });
    assert.equal(transfer.status, 200);
    assert.equal(
      (await m.request('GET', path + '?cursor=' + encodeURIComponent(first.next_cursor))).status,
      404,
    );
    assert.equal((await o.request('GET', path)).status, 200);
    await ctx.fixtures.query("DELETE FROM user_roles WHERE user_id=$1 AND role='teacher'", [
      other.id,
    ]);
    assert.equal((await o.request('GET', path)).status, 403);
  } finally {
    await ctx.close();
  }
});

test('learning history paginates exact microseconds, binds filters and redacts malformed or sensitive metadata', async () => {
  const f = await setup();
  const { ctx, m, path, enrollment } = f;
  try {
    const plan = await m.request('POST', `/api/v1/enrollments/${enrollment.id}/learning-plans`, {
      goal: 'History pagination',
      items: [{ skill: 'writing', objective: 'Write an introduction' }],
      base_plan_id: null,
      base_version: 0,
    });
    assert.equal(plan.status, 201);
    const day = ctx.clock.now().toISOString().slice(0, 10),
      ids: string[] = [];
    for (const fraction of ['000001', '000002', '000003']) {
      const id = randomUUID();
      ids.push(id);
      await ctx.fixtures.query(
        'INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,trace_id,safe_metadata,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          id,
          f.mentor.id,
          'learning_plan.updated',
          'learning_plan',
          valueId(plan.body),
          randomUUID(),
          JSON.stringify({
            version: 2,
            previous_version: 1,
            revision: 1,
            reason: 'Version evidence',
            password: 'PrivateHistoryMarker',
            contact: { email: 'PrivateHistoryMarker' },
            amount_vnd: 1200000,
            roles: 'admin',
            previous_score: 'not-a-score',
            new_score: 120,
          }),
          `${day}T00:00:00.${fraction}Z`,
        ],
      );
    }
    const query = `?entity_type=learning_plan&from=${day}T00:00:00Z&to=${day}T00:00:01Z&limit=1`;
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let i = 0; i < 4; i++) {
      const response = await m.request(
        'GET',
        path + query + (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
      );
      assert.equal(response.status, 200);
      const page = historyPage.parse(response.body);
      seen.push(...page.items.map((e) => e.id));
      for (const event of page.items) {
        assert.deepEqual(event.safe_metadata, {
          version: 2,
          previous_version: 1,
          revision: 1,
          reason: 'Version evidence',
        });
        assert.match(event.created_at, /\.00000[123]Z$/);
        assert.ok(!JSON.stringify(event).includes('PrivateHistoryMarker'));
      }
      cursor = page.next_cursor;
      if (!cursor) break;
    }
    assert.deepEqual(seen, [...ids].reverse());
    assert.equal(
      (await m.request('GET', path + '?from=2026-01-01T00:00:00Z&to=2026-10-25T00:00:00Z')).status,
      422,
    );
    assert.equal(
      (await m.request('GET', path + '?from=2026-10-25T00:00:00Z&to=2026-10-24T00:00:00Z')).status,
      422,
    );
    const invalid = await m.request('GET', path + '?cursor=invalid');
    assert.equal(invalid.status, 422);
    assert.equal(objectBody(invalid.body).code, 'INVALID_CURSOR');
  } finally {
    await ctx.close();
  }
});
