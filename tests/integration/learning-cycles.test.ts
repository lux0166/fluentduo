import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody, valueId, valueVersion } from '../helpers/test-app';
import {
  attemptsPage,
  checkpointsPage,
  revisionsPage,
  reviewsPage,
} from '../../apps/api/src/modules/learning/presentation/learning-cycles.contract';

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
async function fixture() {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const admin = await ctx.actor('admin'),
    mentor = await ctx.actor('teacher'),
    student = await ctx.actor('student');
  const a = await ctx.client(admin),
    m = await ctx.client(mentor),
    s = await ctx.client(student);
  const course = await post(a, '/courses', {
    code: randomUUID(),
    title: 'Learning cycles',
    package_units: 8,
    price_vnd: 800000,
  });
  const enrollment = await post(a, '/enrollments', {
    student_id: student.id,
    mentor_id: mentor.id,
    course_id: valueId(course),
  });
  const enrollmentId = valueId(enrollment);
  const assignment = await post(m, '/assignments', {
    enrollment_id: enrollmentId,
    title: 'Project proposal',
    instructions: 'Explain the proposal.',
    due_at: '2026-10-24T01:00:00Z',
  });
  const assignmentId = valueId(assignment);
  const submitted = await s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
    version: 0,
    answer_text: 'Original proposal.',
    answer_url: null,
  });
  assert.equal(submitted.status, 201);
  const submissionId = valueId(submitted.body);
  await post(
    m,
    `/submissions/${submissionId}/reviews`,
    { version: 1, score: 40, feedback: 'Explain why the proposal helps.' },
    200,
  );
  return { admin, mentor, student, a, m, s, enrollmentId, assignmentId, submissionId };
}
test('revision requests permit a new answer after the original deadline and preserve old answers and grades', async () => {
  const f = await fixture();
  ctx.clock.instant = new Date('2026-10-24T02:00:00Z');
  const headers = { 'Idempotency-Key': randomUUID() };
  const body = {
    version: 2,
    instructions: 'Add a reason and an example.',
    due_at: '2026-10-24T04:00:00Z',
  };
  const request = await f.m.request(
    'POST',
    `/api/v1/submissions/${f.submissionId}/revision-requests`,
    body,
    headers,
  );
  assert.equal(request.status, 201, JSON.stringify(request.body));
  assert.deepEqual(
    (
      await f.m.request(
        'POST',
        `/api/v1/submissions/${f.submissionId}/revision-requests`,
        body,
        headers,
      )
    ).body,
    request.body,
  );
  const revised = await f.s.request('PUT', `/api/v1/assignments/${f.assignmentId}/submission`, {
    version: 2,
    answer_text: 'Revised proposal with a reason.',
    answer_url: null,
  });
  assert.equal(revised.status, 200, JSON.stringify(revised.body));
  assert.equal(objectBody(revised.body).reviewed_at, null);
  await post(
    f.m,
    `/submissions/${f.submissionId}/reviews`,
    { version: valueVersion(revised.body), score: 80, feedback: 'The reason is clear.' },
    200,
  );
  const history = await f.s.request(
    'GET',
    `/api/v1/assignments/${f.assignmentId}/submission-attempts`,
  );
  assert.equal(history.status, 200);
  const attempts = z
    .object({
      items: z.array(
        z.object({
          id: z.uuid(),
          answer_text: z.string(),
          latest_review: z.object({ score: z.number() }).nullable(),
        }),
      ),
    })
    .parse(history.body).items;
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0]?.answer_text, 'Revised proposal with a reason.');
  assert.equal(attempts[0]?.latest_review?.score, 80);
  assert.equal(attempts[1]?.answer_text, 'Original proposal.');
  assert.equal(attempts[1]?.latest_review?.score, 40);
});
test('reassessment dates are teacher-chosen and complete only with a new published measurement', async () => {
  const f = await fixture();
  const scores = (score: number) =>
    ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
      skill,
      score,
      rationale: 'Observed response.',
    }));
  const base = await post(f.m, '/assessments', {
    enrollment_id: f.enrollmentId,
    rubric_version: 'internal-v1',
    scores: scores(40),
    comment: 'Initial assessment',
  });
  await post(f.m, `/assessments/${valueId(base)}/publications`, { version: 1 }, 200);
  const checkpoint = await post(f.m, `/enrollments/${f.enrollmentId}/reassessment-checkpoints`, {
    baseline_assessment_id: valueId(base),
    trigger_kind: 'date',
    due_date: '2026-10-24',
    completed_lessons: null,
    reason: 'Reassess explaining a proposal.',
  });
  const read = await f.s.request(
    'GET',
    `/api/v1/enrollments/${f.enrollmentId}/reassessment-checkpoints`,
  );
  assert.equal(read.status, 200);
  assert.equal(
    z.object({ items: z.array(z.object({ status: z.string() })) }).parse(read.body).items[0]
      ?.status,
    'due',
  );
  ctx.clock.instant = new Date('2026-10-24T01:00:00Z');
  const next = await post(f.m, '/assessments', {
    enrollment_id: f.enrollmentId,
    rubric_version: 'internal-v1',
    scores: scores(75),
    comment: 'Reassessment',
  });
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/reassessment-checkpoints/${valueId(checkpoint)}/completions`,
        { assessment_id: valueId(next) },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    409,
  );
  await post(f.m, `/assessments/${valueId(next)}/publications`, { version: 1 }, 200);
  const completed = await post(
    f.m,
    `/reassessment-checkpoints/${valueId(checkpoint)}/completions`,
    { assessment_id: valueId(next) },
    200,
  );
  assert.equal(objectBody(completed).status, 'completed');
  const comparison = z
    .object({ comparison: z.object({ skills: z.array(z.object({ delta: z.number() })) }) })
    .parse(completed).comparison;
  assert.ok(comparison.skills.every((row) => row.delta === 35));
});

test('revision expiry, cancellation, retries and competing requests preserve a single active cycle', async () => {
  const f = await fixture(),
    path = `/api/v1/submissions/${f.submissionId}/revision-requests`;
  const input = {
    version: 2,
    instructions: 'Explain the benefit.',
    due_at: '2026-10-24T02:00:00Z',
  };
  assert.equal(
    (await f.s.request('POST', path, input, { 'Idempotency-Key': randomUUID() })).status,
    403,
  );
  assert.equal(
    (await f.m.request('POST', path, { ...input, version: 1 }, { 'Idempotency-Key': randomUUID() }))
      .status,
    409,
  );
  assert.equal(
    (
      await f.m.request(
        'POST',
        path,
        { ...input, due_at: '2026-10-23T02:00:00Z' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    422,
  );
  const results = await Promise.all([
    f.m.request('POST', path, input, { 'Idempotency-Key': randomUUID() }),
    f.m.request('POST', path, input, { 'Idempotency-Key': randomUUID() }),
  ]);
  assert.deepEqual(results.map((row) => row.status).sort(), [201, 409]);
  const successful = results.find((row) => row.status === 201);
  assert.ok(successful);
  const first = valueId(successful.body);
  ctx.clock.instant = new Date('2026-10-24T02:00:00Z');
  assert.equal(
    (
      await f.s.request('PUT', `/api/v1/assignments/${f.assignmentId}/submission`, {
        version: 2,
        answer_text: 'Late revision',
        answer_url: null,
      })
    ).status,
    409,
  );
  const expired = revisionsPage.parse((await f.s.request('GET', path)).body);
  assert.equal(expired.items[0]?.status, 'expired');
  const replacement = await post(f.m, `/submissions/${f.submissionId}/revision-requests`, {
    ...input,
    due_at: '2026-10-24T04:00:00Z',
  });
  await post(
    f.m,
    `/submission-revision-requests/${valueId(replacement)}/cancellations`,
    { reason: 'Discuss this during the lesson.' },
    200,
  );
  const current = objectBody(
    (await f.s.request('GET', `/api/v1/assignments/${f.assignmentId}/submission`)).body,
  );
  assert.equal(
    current.revision_request_id,
    null,
    'Cancelling the latest request never reactivates an expired predecessor',
  );
  assert.equal(current.score, 40);
  await post(
    f.m,
    `/submission-revision-requests/${first}/cancellations`,
    { reason: 'Close the expired request.' },
    200,
  );
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/submission-revision-requests/${first}/cancellations`,
        { reason: 'Again' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    409,
  );
  const page = revisionsPage.parse((await f.s.request('GET', path + '?limit=1')).body);
  assert.ok(page.next_cursor);
  const older = revisionsPage.parse(
    (await f.s.request('GET', path + '?limit=1&cursor=' + encodeURIComponent(page.next_cursor)))
      .body,
  );
  assert.equal(older.items[0]?.id, first);
  assert.equal(
    (await f.m.request('GET', path + '?cursor=' + encodeURIComponent(page.next_cursor))).status,
    422,
  );
});

test('snapshots retain regrades and paginate tied timestamps; runtime cannot alter history', async () => {
  const f = await fixture();
  await post(
    f.m,
    `/submissions/${f.submissionId}/reviews`,
    { version: 2, score: 45, feedback: 'A corrected grade.' },
    200,
  );
  const path = `/api/v1/assignments/${f.assignmentId}/submission-attempts`;
  const history = attemptsPage.parse((await f.s.request('GET', path)).body);
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0]?.review_count, 2);
  const attempt = history.items[0];
  assert.ok(attempt);
  const reviewsPath = `/api/v1/submission-attempts/${attempt.id}/reviews`;
  const latest = reviewsPage.parse((await f.s.request('GET', reviewsPath + '?limit=1')).body);
  assert.equal(latest.items[0]?.score, 45);
  assert.ok(latest.next_cursor);
  assert.equal(
    reviewsPage.parse(
      (
        await f.s.request(
          'GET',
          reviewsPath + '?limit=1&cursor=' + encodeURIComponent(latest.next_cursor),
        )
      ).body,
    ).items[0]?.score,
    40,
  );
  await assert.rejects(
    ctx.db.query('UPDATE submission_attempts SET answer_text=$1 WHERE id=$2', [
      'Overwrite',
      attempt.id,
    ]),
    { code: '42501' },
  );
  await assert.rejects(
    ctx.db.query('DELETE FROM submission_attempt_reviews WHERE attempt_id=$1', [attempt.id]),
    { code: '42501' },
  );
  const outsider = await ctx.client(await ctx.actor('student'));
  assert.equal((await outsider.request('GET', path)).status, 404);
  assert.equal((await outsider.request('GET', reviewsPath)).status, 404);
  await post(f.m, `/submissions/${f.submissionId}/revision-requests`, {
    version: 3,
    instructions: 'Add the example.',
    due_at: '2026-10-24T04:00:00Z',
  });
  const body = { version: 3, answer_text: 'A revised proposal.', answer_url: null };
  assert.equal(
    (await f.s.request('PUT', `/api/v1/assignments/${f.assignmentId}/submission`, body)).status,
    200,
  );
  assert.equal(
    (await f.s.request('PUT', `/api/v1/assignments/${f.assignmentId}/submission`, body)).status,
    409,
  );
  const newer = attemptsPage.parse((await f.s.request('GET', path + '?limit=1')).body);
  assert.ok(newer.next_cursor);
  assert.equal(newer.items[0]?.attempt_no, 2);
  assert.equal(
    attemptsPage.parse(
      (await f.s.request('GET', path + '?limit=1&cursor=' + encodeURIComponent(newer.next_cursor)))
        .body,
    ).items[0]?.id,
    attempt.id,
  );
});

test('handover bounds learning context while original assignment authors retain revision history and review rights', async () => {
  const f = await fixture(),
    next = await ctx.actor('teacher'),
    n = await ctx.client(next);
  await f.a.request('PATCH', `/api/v1/enrollments/${f.enrollmentId}`, {
    mentor_id: next.id,
    version: 1,
    reason: 'Handover',
  });
  const context = `/api/v1/enrollments/${f.enrollmentId}/teaching-context`;
  assert.equal((await f.m.request('GET', context)).status, 404);
  await post(f.m, `/submissions/${f.submissionId}/revision-requests`, {
    version: 2,
    instructions: 'Add the reason.',
    due_at: '2026-10-24T04:00:00Z',
  });
  assert.equal(
    (await f.m.request('GET', context)).status,
    404,
    'Requesting revision alone does not grant full context',
  );
  assert.equal(
    attemptsPage.parse(
      (await f.m.request('GET', `/api/v1/assignments/${f.assignmentId}/submission-attempts`)).body,
    ).can_review,
    true,
  );
  assert.equal(
    attemptsPage.parse(
      (await n.request('GET', `/api/v1/assignments/${f.assignmentId}/submission-attempts`)).body,
    ).can_review,
    true,
  );
  await f.s.request('PUT', `/api/v1/assignments/${f.assignmentId}/submission`, {
    version: 2,
    answer_text: 'The reason is specific.',
    answer_url: null,
  });
  assert.equal((await f.m.request('GET', context)).status, 200);
  await post(
    f.m,
    `/submissions/${f.submissionId}/reviews`,
    { version: 3, score: 70, feedback: 'Clear reason.' },
    200,
  );
  assert.equal((await f.m.request('GET', context)).status, 404);
  const unrelated = await ctx.client(await ctx.actor('teacher'));
  assert.equal(
    (await unrelated.request('GET', `/api/v1/assignments/${f.assignmentId}/submission-attempts`))
      .status,
    404,
  );
});

async function published(f: Awaited<ReturnType<typeof fixture>>, score: number) {
  const row = await post(f.m, '/assessments', {
    enrollment_id: f.enrollmentId,
    rubric_version: 'internal-v1',
    scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
      skill,
      score,
      rationale: 'Observed response.',
    })),
    comment: 'Assessment',
  });
  await post(f.m, `/assessments/${valueId(row)}/publications`, { version: 1 }, 200);
  return valueId(row);
}
test('checkpoint comparisons resolve corrections, preserve logical measurements and reject correction outcomes', async () => {
  const f = await fixture(),
    base = await published(f, 40),
    path = `/enrollments/${f.enrollmentId}/reassessment-checkpoints`;
  const checkpoint = await post(f.m, path, {
    baseline_assessment_id: base,
    trigger_kind: 'completed_lessons',
    due_date: null,
    completed_lessons: 2,
    reason: 'Review proposal skills.',
  });
  const correction = await post(f.m, `/assessments/${base}/corrections`, {
    reason: 'Correct a score.',
    scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
      skill,
      score: 45,
      rationale: 'Rechecked.',
    })),
    comment: 'Corrected baseline.',
  });
  await post(f.m, `/assessments/${valueId(correction)}/publications`, { version: 1 }, 200);
  assert.equal(
    (
      await f.m.request(
        'POST',
        '/api/v1' + path,
        {
          baseline_assessment_id: valueId(correction),
          trigger_kind: 'date',
          due_date: '2026-10-24',
          completed_lessons: null,
          reason: 'Invalid baseline',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    409,
  );
  ctx.clock.instant = new Date('2026-10-24T01:00:00Z');
  const next = await published(f, 75);
  const completed = await post(
    f.m,
    `/reassessment-checkpoints/${valueId(checkpoint)}/completions`,
    { assessment_id: next },
    200,
  );
  assert.equal(
    z
      .object({ comparison: z.object({ skills: z.array(z.object({ delta: z.number() })) }) })
      .parse(completed).comparison.skills[0]?.delta,
    30,
  );
  const nextCorrection = await post(f.m, `/assessments/${next}/corrections`, {
    reason: 'Correct another score.',
    scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
      skill,
      score: 80,
      rationale: 'Rechecked.',
    })),
    comment: 'Corrected reassessment.',
  });
  await post(f.m, `/assessments/${valueId(nextCorrection)}/publications`, { version: 1 }, 200);
  const reread = checkpointsPage.parse((await f.s.request('GET', '/api/v1' + path)).body);
  assert.equal(reread.items[0]?.comparison?.skills[0]?.delta, 35);
  assert.equal(reread.items[0]?.baseline_assessment_id, base);
  assert.equal(reread.items[0]?.completed_assessment_id, next);
  assert.ok(
    reread.measurement_options.every(
      (row) => ![valueId(correction), valueId(nextCorrection)].includes(row.id),
    ),
  );
  await assert.rejects(
    ctx.db.query('UPDATE reassessment_checkpoints SET reason=$1 WHERE id=$2', [
      'Overwrite',
      valueId(checkpoint),
    ]),
    { code: '42501' },
  );
});

test('lesson checkpoints count only completed lessons after creation and bound reminders to the selected role', async () => {
  const f = await fixture(),
    base = await published(f, 40);
  const payment = await post(f.a, '/payment-records', {
    enrollment_id: f.enrollmentId,
    amount_vnd: 800000,
    credit_units: 8,
    method: 'cash',
    reference: randomUUID(),
  });
  await post(
    f.a,
    `/payment-records/${valueId(payment)}/confirmations`,
    { version: 1, reason: 'Received' },
    200,
  );
  const available = await post(f.m, '/teacher-availabilities', {
    teacher_id: f.mentor.id,
    starts_at: '2026-10-24T08:00:00Z',
    ends_at: '2026-10-24T11:00:00Z',
  });
  const lessons = [];
  for (const hour of [8, 9, 10])
    lessons.push(
      valueId(
        await post(f.s, '/lessons', {
          enrollment_id: f.enrollmentId,
          availability_id: valueId(available),
          starts_at: `2026-10-24T${hour.toString().padStart(2, '0')}:00:00Z`,
        }),
      ),
    );
  ctx.clock.instant = new Date('2026-10-24T12:00:00Z');
  f.m = await ctx.client(f.mentor);
  f.s = await ctx.client(f.student);
  await post(
    f.m,
    `/lessons/${lessons[0]}/completions`,
    { attendance: 'attended', summary: 'Completed before checkpoint.', version: 1 },
    200,
  );
  const path = `/enrollments/${f.enrollmentId}/reassessment-checkpoints`,
    body = {
      baseline_assessment_id: base,
      trigger_kind: 'completed_lessons',
      due_date: null,
      completed_lessons: 1,
      reason: 'Review after one more lesson.',
    };
  const checkpoint = await post(f.m, path, body);
  assert.equal(objectBody(checkpoint).baseline_completed_count, 1);
  assert.equal(objectBody(checkpoint).status, 'upcoming');
  await post(
    f.m,
    `/lessons/${lessons[1]}/completions`,
    { attendance: 'no_show', summary: 'Student was absent.', version: 1 },
    200,
  );
  let page = checkpointsPage.parse((await f.s.request('GET', '/api/v1' + path)).body);
  assert.equal(page.items[0]?.status, 'upcoming', 'Absences do not count as completed learning');
  await post(
    f.m,
    `/lessons/${lessons[2]}/completions`,
    { attendance: 'attended', summary: 'Completed after checkpoint.', version: 1 },
    200,
  );
  page = checkpointsPage.parse((await f.s.request('GET', '/api/v1' + path)).body);
  assert.equal(page.items[0]?.completed_since, 1);
  assert.equal(page.items[0]?.remaining_lessons, 0);
  assert.equal(page.items[0]?.status, 'due');
  await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [
    f.mentor.id,
  ]);
  const other = await fixture(),
    otherBase = await published(other, 50);
  await post(other.m, `/enrollments/${other.enrollmentId}/reassessment-checkpoints`, {
    ...body,
    baseline_assessment_id: otherBase,
    trigger_kind: 'date',
    completed_lessons: null,
    due_date: '2026-10-24',
  });
  f.m = await ctx.client(f.mentor);
  const reminders = z.object({ items: z.array(z.object({ enrollment_id: z.string() })) });
  assert.ok(
    reminders
      .parse((await f.m.request('GET', '/api/v1/reassessment-checkpoints?role=teacher')).body)
      .items.every((row) => row.enrollment_id === f.enrollmentId),
  );
  assert.ok(
    reminders
      .parse((await f.m.request('GET', '/api/v1/reassessment-checkpoints?role=admin')).body)
      .items.some((row) => row.enrollment_id === other.enrollmentId),
  );
  assert.equal(
    (await f.s.request('GET', '/api/v1/reassessment-checkpoints?role=admin')).status,
    403,
  );
  await post(
    f.m,
    `/reassessment-checkpoints/${valueId(checkpoint)}/cancellations`,
    { reason: 'Use an individual assessment instead.' },
    200,
  );
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/reassessment-checkpoints/${valueId(checkpoint)}/cancellations`,
        { reason: 'Again' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    409,
  );
});

test('each reviewed answer can add evidence without replacing prior observations', async () => {
  const f = await fixture();
  const plan = await post(f.m, `/enrollments/${f.enrollmentId}/learning-plans`, {
    goal: 'Explain proposals.',
    base_plan_id: null,
    base_version: 0,
    items: [{ skill: 'speaking', objective: 'Give a reason and example.' }],
  });
  const item = z.object({ items: z.array(z.object({ id: z.uuid() })) }).parse(plan).items[0];
  assert.ok(item);
  const itemId = item.id;
  await post(f.m, `/learning-plans/${valueId(plan)}/publications`, { version: 1 }, 200);
  assert.equal(
    (
      await f.m.request('PUT', `/api/v1/assignments/${f.assignmentId}/learning-goals`, {
        version: 1,
        item_ids: [itemId],
      })
    ).status,
    200,
  );
  const evidence = {
    source_kind: 'submission',
    source_id: f.submissionId,
    source_version: 2,
    attainment: 'needs_practice',
    comment: 'Original response lacks a reason.',
  };
  const original = await post(f.m, `/learning-plan-items/${itemId}/evidence`, evidence);
  assert.equal(objectBody(original).submission_attempt_no, 1);
  await post(f.m, `/submissions/${f.submissionId}/revision-requests`, {
    version: 2,
    instructions: 'Give a reason.',
    due_at: '2026-10-24T04:00:00Z',
  });
  await f.s.request('PUT', `/api/v1/assignments/${f.assignmentId}/submission`, {
    version: 2,
    answer_text: 'The proposal reduces delays.',
    answer_url: null,
  });
  await post(
    f.m,
    `/submissions/${f.submissionId}/reviews`,
    { version: 3, score: 80, feedback: 'Specific reason.' },
    200,
  );
  const links = objectBody(
    (await f.m.request('GET', `/api/v1/assignments/${f.assignmentId}/learning-goals`)).body,
  );
  assert.equal(
    z.array(z.object({ can_record: z.boolean() })).parse(links.items)[0]?.can_record,
    true,
  );
  const revised = await post(f.m, `/learning-plan-items/${itemId}/evidence`, {
    ...evidence,
    source_version: 4,
    attainment: 'independent',
    comment: 'Gave a specific reason.',
  });
  assert.equal(objectBody(revised).submission_attempt_no, 2);
  const saved = z
    .object({
      items: z.array(
        z.object({
          id: z.uuid(),
          source_score: z.number().nullable(),
          submission_attempt_no: z.number().nullable(),
        }),
      ),
    })
    .parse((await f.s.request('GET', `/api/v1/learning-plan-items/${itemId}/evidence`)).body);
  assert.equal(saved.items.length, 2);
  assert.ok(saved.items.some((row) => row.id === valueId(original) && row.source_score === 40));
});

test('checkpoint writes are idempotent, scoped and serialize completion against cancellation', async () => {
  const f = await fixture(),
    base = await published(f, 40),
    path = `/api/v1/enrollments/${f.enrollmentId}/reassessment-checkpoints`;
  const input = {
    baseline_assessment_id: base,
    trigger_kind: 'date',
    due_date: '2026-10-25',
    completed_lessons: null,
    reason: 'Review the next proposal.',
  };
  const key = { 'Idempotency-Key': randomUUID() };
  assert.equal(
    (await f.s.request('POST', path, input, { 'Idempotency-Key': randomUUID() })).status,
    404,
  );
  assert.equal(
    (
      await f.m.request(
        'POST',
        path,
        { ...input, completed_lessons: 2 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    422,
  );
  assert.equal(
    (
      await f.m.request(
        'POST',
        path,
        { ...input, due_date: '2026-10-23' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    422,
  );
  const created = await f.m.request('POST', path, input, key);
  assert.equal(created.status, 201);
  assert.deepEqual((await f.m.request('POST', path, input, key)).body, created.body);
  const another = await post(f.m, `/enrollments/${f.enrollmentId}/reassessment-checkpoints`, {
    ...input,
    reason: 'Review another goal.',
  });
  const first = checkpointsPage.parse((await f.s.request('GET', path + '?limit=1')).body);
  assert.ok(first.next_cursor);
  assert.equal(
    checkpointsPage.parse(
      (await f.s.request('GET', path + '?limit=1&cursor=' + encodeURIComponent(first.next_cursor)))
        .body,
    ).items.length,
    1,
  );
  assert.equal(
    (await f.m.request('GET', path + '?cursor=' + encodeURIComponent(first.next_cursor))).status,
    422,
  );
  ctx.clock.instant = new Date('2026-10-24T01:00:00Z');
  const next = await published(f, 75),
    completion = `/api/v1/reassessment-checkpoints/${valueId(created.body)}/completions`,
    cancel = `/api/v1/reassessment-checkpoints/${valueId(created.body)}/cancellations`;
  const completedKey = { 'Idempotency-Key': randomUUID() },
    cancelKey = { 'Idempotency-Key': randomUUID() };
  const [completed, cancelled] = await Promise.all([
    f.m.request('POST', completion, { assessment_id: next }, completedKey),
    f.m.request('POST', cancel, { reason: 'Replace this checkpoint.' }, cancelKey),
  ]);
  assert.deepEqual([completed.status, cancelled.status].sort(), [200, 409]);
  if (completed.status === 200) {
    assert.deepEqual(
      (await f.m.request('POST', completion, { assessment_id: next }, completedKey)).body,
      completed.body,
    );
    assert.equal(
      (
        await f.m.request(
          'POST',
          `/api/v1/reassessment-checkpoints/${valueId(another)}/completions`,
          { assessment_id: next },
          { 'Idempotency-Key': randomUUID() },
        )
      ).status,
      409,
    );
  } else
    assert.deepEqual(
      (await f.m.request('POST', cancel, { reason: 'Replace this checkpoint.' }, cancelKey)).body,
      cancelled.body,
    );
  const nextMentor = await ctx.actor('teacher');
  assert.equal(
    (
      await f.a.request('PATCH', `/api/v1/enrollments/${f.enrollmentId}`, {
        version: 1,
        mentor_id: nextMentor.id,
        reason: 'Handover',
      })
    ).status,
    200,
  );
  assert.equal(
    (await f.m.request('POST', path, input, key)).status,
    404,
    'A stored idempotency response cannot bypass revoked mentor access',
  );
});
