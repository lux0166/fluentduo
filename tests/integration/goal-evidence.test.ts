import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import {
  goalLinksOutput,
  evidencePage,
} from '../../apps/api/src/modules/learning/presentation/goal-evidence.contract';
import { testApp, objectBody, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});
type Client = Awaited<ReturnType<typeof ctx.client>>;
async function post(client: Client, path: string, body: object, status = 201) {
  const result = await client.request('POST', '/api/v1' + path, body, {
    'Idempotency-Key': randomUUID(),
  });
  assert.equal(result.status, status, JSON.stringify(result.body));
  return result.body;
}
const planItems = (body: unknown) =>
  z
    .object({
      items: z.array(z.object({ id: z.uuid(), source_item_id: z.uuid().nullable().optional() })),
    })
    .parse(body).items;
async function fixture() {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const admin = await ctx.actor('admin'),
    mentor = await ctx.actor('teacher'),
    teacher = await ctx.actor('teacher'),
    student = await ctx.actor('student');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [teacher.id],
  );
  const a = await ctx.client(admin),
    m = await ctx.client(mentor),
    t = await ctx.client(teacher),
    s = await ctx.client(student);
  const course = await post(a, '/courses', {
    code: randomUUID(),
    title: 'Learning goals',
    package_units: 3,
    price_vnd: 300000,
  });
  const enrollment = await post(a, '/enrollments', {
    student_id: student.id,
    mentor_id: mentor.id,
    course_id: valueId(course),
  });
  const enrollmentId = valueId(enrollment);
  const payment = await post(a, '/payment-records', {
    enrollment_id: enrollmentId,
    amount_vnd: 300000,
    credit_units: 3,
    method: 'cash',
    reference: randomUUID(),
  });
  await post(
    a,
    `/payment-records/${valueId(payment)}/confirmations`,
    { version: 1, reason: 'Received' },
    200,
  );
  const available = await post(t, '/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-24T03:00:00Z',
    ends_at: '2026-10-24T04:00:00Z',
  });
  const lesson = await post(s, '/lessons', {
    enrollment_id: enrollmentId,
    availability_id: valueId(available),
    starts_at: '2026-10-24T03:00:00Z',
  });
  const path = `/enrollments/${enrollmentId}/learning-plans`;
  const draft = await post(m, path, {
    goal: 'Present a project',
    base_plan_id: null,
    base_version: 0,
    items: [{ skill: 'speaking', objective: 'Introduce a proposal', target_date: null }],
  });
  const plan = await post(m, `/learning-plans/${valueId(draft)}/publications`, { version: 1 }, 200);
  const itemId = planItems(plan)[0]?.id;
  assert.ok(itemId);
  return {
    a,
    m,
    t,
    s,
    admin,
    mentor,
    teacher,
    student,
    enrollmentId,
    lessonId: valueId(lesson),
    planId: valueId(plan),
    itemId,
    path,
  };
}

test('published goal lineage survives draft edits and inherits evidence without changing progress', async () => {
  const f = await fixture();
  const next = await post(f.m, f.path, {
    goal: 'Develop the proposal',
    base_plan_id: f.planId,
    base_version: 2,
    items: [
      { skill: 'speaking', objective: 'Explain the proposal clearly', source_item_id: f.itemId },
    ],
  });
  assert.equal(planItems(next)[0]?.source_item_id, f.itemId);
  const edited = await f.m.request('PATCH', `/api/v1/learning-plans/${valueId(next)}`, {
    version: 1,
    goal: 'Develop the proposal',
    items: [
      {
        skill: 'speaking',
        objective: 'Explain the proposal with examples',
        source_item_id: f.itemId,
      },
    ],
  });
  assert.equal(edited.status, 200);
  assert.equal(planItems(edited.body)[0]?.source_item_id, f.itemId);
  await post(f.m, `/learning-plans/${valueId(next)}/publications`, { version: 2 }, 200);
  assert.equal(
    (
      await f.t.request('PUT', `/api/v1/lessons/${f.lessonId}/learning-goals`, {
        version: 1,
        item_ids: [f.itemId],
      })
    ).status,
    409,
    'Retired goal additions require a fresh selection',
  );
});

test('lesson goal linking is scoped, versioned and cannot attach drafts or another enrollment', async () => {
  const f = await fixture();
  const path = `/api/v1/lessons/${f.lessonId}/learning-goals`;
  const read = await f.t.request('GET', path);
  assert.equal(read.status, 200);
  assert.equal(goalLinksOutput.parse(read.body).version, 1);
  const links = await f.t.request('PUT', path, { version: 1, item_ids: [f.itemId] });
  assert.equal(links.status, 200, JSON.stringify(links.body));
  assert.equal(objectBody(links.body).version, 2);
  assert.equal((await f.m.request('PUT', path, { version: 2, item_ids: [] })).status, 404);
  assert.equal((await f.s.request('PUT', path, { version: 2, item_ids: [] })).status, 403);
  assert.equal((await f.t.request('PUT', path, { version: 1, item_ids: [] })).status, 409);
});

test('completed lesson evidence snapshots its source, is idempotent, and follows explicit lineage', async () => {
  const f = await fixture();
  const linksPath = `/api/v1/lessons/${f.lessonId}/learning-goals`;
  assert.equal(
    (await f.t.request('PUT', linksPath, { version: 1, item_ids: [f.itemId] })).status,
    200,
  );
  const path = `/api/v1/learning-plan-items/${f.itemId}/evidence`;
  const premature = await f.t.request(
    'POST',
    path,
    {
      source_kind: 'lesson',
      source_id: f.lessonId,
      source_version: 1,
      attainment: 'with_support',
      comment: 'Observed during practice',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(premature.status, 409);
  ctx.clock.instant = new Date('2026-10-24T05:00:00Z');
  await post(
    f.t,
    `/lessons/${f.lessonId}/completions`,
    { version: 2, attendance: 'attended', summary: 'Introduced a proposal with two examples.' },
    200,
  );
  const input = {
    source_kind: 'lesson',
    source_id: f.lessonId,
    source_version: 1,
    attainment: 'with_support',
    comment: 'Explained the examples after one prompt.',
  };
  const headers = { 'Idempotency-Key': randomUUID() };
  const recorded = await f.t.request('POST', path, input, headers);
  assert.equal(recorded.status, 201, JSON.stringify(recorded.body));
  assert.deepEqual((await f.t.request('POST', path, input, headers)).body, recorded.body);
  assert.equal(
    (await f.t.request('GET', path)).status,
    404,
    'A completed substitute does not retain broad educational reads',
  );
  const read = await f.s.request('GET', path);
  assert.equal(read.status, 200);
  evidencePage.parse(read.body);
  const items = z
    .object({ items: z.array(z.object({ id: z.uuid(), source_excerpt: z.string() })) })
    .parse(read.body).items;
  assert.equal(items.length, 1);
  assert.equal(items[0]?.source_excerpt, 'Introduced a proposal with two examples.');
  assert.equal(
    (
      await f.t.request('PUT', `/api/v1/lessons/${f.lessonId}/notes`, {
        version: 1,
        summary: 'Later corrected note',
        strengths: '',
        improvements: '',
      })
    ).status,
    200,
  );
  const preserved = z
    .object({ items: z.array(z.object({ source_excerpt: z.string() })) })
    .parse((await f.s.request('GET', path)).body);
  assert.equal(preserved.items[0]?.source_excerpt, 'Introduced a proposal with two examples.');
  assert.equal((await f.t.request('PUT', linksPath, { version: 3, item_ids: [] })).status, 409);
  assert.equal(
    (await f.s.request('POST', path, input, { 'Idempotency-Key': randomUUID() })).status,
    403,
  );
  const next = await post(f.m, f.path, {
    goal: 'Develop the proposal',
    base_plan_id: f.planId,
    base_version: 2,
    items: [
      { skill: 'speaking', objective: 'Explain with clear examples', source_item_id: f.itemId },
    ],
  });
  await post(f.m, `/learning-plans/${valueId(next)}/publications`, { version: 1 }, 200);
  const nextId = planItems(next)[0]?.id;
  assert.ok(nextId);
  const inherited = await f.s.request('GET', `/api/v1/learning-plan-items/${nextId}/evidence`);
  assert.equal(inherited.status, 200);
  const parsed = z
    .object({
      items: z.array(z.object({ id: z.uuid() })),
      lineage: z.array(z.object({ item_id: z.uuid() })),
    })
    .parse(inherited.body);
  assert.equal(parsed.items[0]?.id, valueId(recorded.body));
  assert.deepEqual(
    parsed.lineage.map((row) => row.item_id),
    [nextId, f.itemId],
  );
  const progress = objectBody(
    (await f.s.request('GET', `/api/v1/learning-plans/${valueId(next)}/stage-progress`)).body,
  );
  assert.equal(
    objectBody(progress.summary).completed,
    0,
    'Evidence never automatically completes a goal',
  );
  await assert.rejects(
    ctx.db.query("UPDATE learning_goal_evidence SET comment='Overwrite' WHERE id=$1", [
      valueId(recorded.body),
    ]),
    (error: unknown) => z.object({ code: z.literal('42501') }).safeParse(error).success,
  );
});

test('reviewed submissions and effective published assessments provide evidence; stale and foreign sources do not', async () => {
  const f = await fixture();
  const assignment = await post(f.m, '/assignments', {
    enrollment_id: f.enrollmentId,
    title: 'Project outline',
    instructions: 'Write your outline.',
    due_at: '2026-10-25T00:00:00Z',
  });
  const assignmentId = valueId(assignment);
  assert.equal(
    (
      await f.m.request('PUT', `/api/v1/assignments/${assignmentId}/learning-goals`, {
        version: 1,
        item_ids: [f.itemId],
      })
    ).status,
    200,
  );
  const submission = await f.s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
    version: 0,
    answer_text: 'Our proposal reduces waiting times.',
    answer_url: null,
  });
  assert.equal(submission.status, 201);
  const path = `/api/v1/learning-plan-items/${f.itemId}/evidence`;
  const input = {
    source_kind: 'submission',
    source_id: valueId(submission.body),
    source_version: 1,
    attainment: 'independent',
    comment: 'Gave a relevant proposal.',
  };
  assert.equal(
    (await f.m.request('POST', path, input, { 'Idempotency-Key': randomUUID() })).status,
    409,
  );
  await post(
    f.m,
    `/submissions/${valueId(submission.body)}/reviews`,
    { version: 1, score: 82, feedback: 'Clear proposal with a relevant reason.' },
    200,
  );
  assert.equal(
    (await f.m.request('POST', path, input, { 'Idempotency-Key': randomUUID() })).status,
    409,
    'Stale source version rejected',
  );
  const scored = await post(f.m, `/learning-plan-items/${f.itemId}/evidence`, {
    ...input,
    source_version: 2,
  });
  assert.equal(objectBody(scored).source_score, 82);
  assert.ok(
    String(objectBody(scored).source_excerpt).includes('Our proposal reduces waiting times.'),
  );
  assert.equal(
    (
      await f.m.request('PUT', `/api/v1/assignments/${assignmentId}/learning-goals`, {
        version: 2,
        item_ids: [],
      })
    ).status,
    409,
  );
  const assessment = await post(f.m, '/assessments', {
    enrollment_id: f.enrollmentId,
    rubric_version: 'internal-v1',
    comment: 'Presentation assessment',
    scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
      skill,
      score: 70,
      rationale: 'Observed independently',
    })),
  });
  const evidence = {
    source_kind: 'assessment',
    source_id: valueId(assessment),
    source_version: 1,
    attainment: 'independent',
    comment: 'Presented the proposal without prompts.',
  };
  assert.equal(
    (await f.m.request('POST', path, evidence, { 'Idempotency-Key': randomUUID() })).status,
    409,
  );
  await post(f.m, `/assessments/${valueId(assessment)}/publications`, { version: 1 }, 200);
  const observed = await post(f.m, `/learning-plan-items/${f.itemId}/evidence`, {
    ...evidence,
    source_version: 2,
  });
  assert.equal(objectBody(observed).source_score, 70);
  const outside = await ctx.client(await ctx.actor('teacher'));
  assert.equal((await outside.request('GET', path)).status, 404);
  assert.equal(
    (
      await outside.request(
        'POST',
        path,
        { ...evidence, source_version: 2 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    404,
  );
  await assert.rejects(
    ctx.db.query('DELETE FROM assignment_learning_goals WHERE assignment_id=$1', [assignmentId]),
  );
});

test('draft and cross-enrollment goals are rejected, lineage is explicit, and concurrent links serialize', async () => {
  const f = await fixture(),
    other = await fixture();
  const path = `/api/v1/lessons/${f.lessonId}/learning-goals`;
  assert.equal(
    (await f.t.request('PUT', path, { version: 1, item_ids: [other.itemId] })).status,
    404,
  );
  const draft = await post(f.m, f.path, {
    goal: 'Next draft',
    base_plan_id: f.planId,
    base_version: 2,
    items: [{ skill: 'speaking', objective: 'Draft-only goal' }],
  });
  const draftId = planItems(draft)[0]?.id;
  assert.ok(draftId);
  assert.equal((await f.t.request('PUT', path, { version: 1, item_ids: [draftId] })).status, 404);
  assert.equal(
    (
      await f.m.request('PATCH', `/api/v1/learning-plans/${valueId(draft)}`, {
        version: 1,
        goal: 'Next draft',
        items: [{ skill: 'speaking', objective: 'Foreign lineage', source_item_id: other.itemId }],
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await f.m.request('PATCH', `/api/v1/learning-plans/${valueId(draft)}`, {
        version: 1,
        goal: 'Next draft',
        items: [{ skill: 'writing', objective: 'Wrong skill lineage', source_item_id: f.itemId }],
      })
    ).status,
    422,
  );
  await assert.rejects(
    ctx.db.query('INSERT INTO lesson_learning_goals(lesson_id,item_id) VALUES($1,$2)', [
      f.lessonId,
      other.itemId,
    ]),
    (error: unknown) => z.object({ code: z.literal('23514') }).safeParse(error).success,
  );
  const races = await Promise.all(
    [[f.itemId], []].map((item_ids) => f.t.request('PUT', path, { version: 1, item_ids })),
  );
  assert.deepEqual(races.map((row) => row.status).sort(), [200, 409]);
  assert.equal(objectBody((await f.t.request('GET', path)).body).version, 2);
});

test('evidence pages bind cursors to reader and goal and preserve immutable snapshots with tied timestamps', async () => {
  const f = await fixture();
  const expected = new Set<string>();
  for (let index = 0; index < 4; index++) {
    const assessment = await post(f.m, '/assessments', {
      enrollment_id: f.enrollmentId,
      rubric_version: 'internal-v1',
      comment: 'Observed presentation ' + index,
      scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
        skill,
        score: 50 + index,
        rationale: 'Specific observed answer',
      })),
    });
    await post(f.m, `/assessments/${valueId(assessment)}/publications`, { version: 1 }, 200);
    const evidence = await post(f.m, `/learning-plan-items/${f.itemId}/evidence`, {
      source_kind: 'assessment',
      source_id: valueId(assessment),
      source_version: 2,
      attainment: 'with_support',
      comment: 'Observation ' + index,
    });
    expected.add(valueId(evidence));
  }
  let cursor = '',
    firstCursor = '';
  const seen = new Set<string>();
  do {
    const response = await f.s.request(
      'GET',
      `/api/v1/learning-plan-items/${f.itemId}/evidence?limit=1` +
        (cursor ? '&cursor=' + encodeURIComponent(cursor) : ''),
    );
    assert.equal(response.status, 200);
    const page = z
      .object({ items: z.array(z.object({ id: z.uuid() })), next_cursor: z.string().nullable() })
      .parse(response.body);
    for (const row of page.items) {
      assert.ok(!seen.has(row.id));
      seen.add(row.id);
    }
    cursor = page.next_cursor ?? '';
    if (!firstCursor) firstCursor = cursor;
  } while (cursor);
  assert.deepEqual(seen, expected);
  assert.equal(
    (
      await f.m.request(
        'GET',
        `/api/v1/learning-plan-items/${f.itemId}/evidence?cursor=` +
          encodeURIComponent(firstCursor),
      )
    ).status,
    422,
  );
  const recordedId = [...expected][0];
  await assert.rejects(
    ctx.db.query('DELETE FROM learning_goal_evidence WHERE id=$1', [recordedId]),
    (error: unknown) => z.object({ code: z.literal('42501') }).safeParse(error).success,
  );
});
