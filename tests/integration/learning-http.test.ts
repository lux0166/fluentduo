import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});
const scoreValues = (score: number) =>
  ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
    skill,
    score,
    rationale: 'Evidence from the test exercise',
  }));
const planItems = [
  {
    skill: 'speaking',
    objective: 'Describe a familiar topic clearly',
    target_score: 80,
    target_date: '2026-12-01',
  },
];
const planList = z.array(
  z.object({
    id: z.uuid(),
    goal: z.string(),
    status: z.enum(['draft', 'published', 'retired']),
    version: z.number(),
  }),
);

test('real HTTP learning journey preserves scoped drafts, published goals, lesson notes and reviewed submission content', async () => {
  const admin = await ctx.actor('admin');
  const mentor = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const stranger = await ctx.actor('student');
  const a = await ctx.client(admin);
  const m = await ctx.client(mentor);
  const s = await ctx.client(student);
  const o = await ctx.client(stranger);
  const course = await a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'HTTP learning fixture',
    package_units: 12,
    price_vnd: 1200000,
  });
  assert.equal(course.status, 201, JSON.stringify(course.body));
  const enrollment = await a.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: mentor.id,
      course_id: valueId(course.body),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollment.status, 201, JSON.stringify(enrollment.body));
  const enrollmentId = valueId(enrollment.body);
  const emptyProgress = await s.request('GET', `/api/v1/enrollments/${enrollmentId}/progress`);
  assert.equal(emptyProgress.status, 200);
  const emptyData = z
    .object({
      baseline: z.null(),
      latest: z.null(),
      comparison_available: z.literal(false),
      skills: z
        .array(z.object({ baseline: z.null(), latest: z.null(), delta: z.null() }))
        .length(4),
    })
    .parse(emptyProgress.body);
  assert.equal(emptyData.comparison_available, false);
  const payment = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1200000,
      credit_units: 12,
      method: 'bank_transfer',
      reference: randomUUID(),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payment.status, 201, JSON.stringify(payment.body));
  const confirmation = await a.request(
    'POST',
    `/api/v1/payment-records/${valueId(payment.body)}/confirmations`,
    { version: valueVersion(payment.body), reason: 'Receipt verified in HTTP fixture' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmation.status, 200, JSON.stringify(confirmation.body));
  const ledgerPath = `/api/v1/enrollments/${enrollmentId}/credit-ledger`;
  assert.deepEqual(objectBody((await s.request('GET', ledgerPath)).body).totals, {
    available: 12,
    reserved: 0,
    consumed: 0,
  });
  assert.equal(
    (await m.request('GET', ledgerPath)).status,
    404,
    'Mentor history must not open billing access',
  );
  assert.equal((await o.request('GET', ledgerPath)).status, 404);

  const plan = await m.request('POST', `/api/v1/enrollments/${enrollmentId}/learning-plans`, {
    goal: 'Published educational goal',
    items: planItems,
    base_plan_id: null,
    base_version: 0,
  });
  assert.equal(plan.status, 201, JSON.stringify(plan.body));
  const planId = valueId(plan.body);
  const hidden = await s.request('GET', `/api/v1/enrollments/${enrollmentId}/learning-plans`);
  assert.equal(hidden.status, 200);
  assert.deepEqual(objectBody(hidden.body).items, []);
  const draftFilter = await s.request(
    'GET',
    `/api/v1/enrollments/${enrollmentId}/learning-plans?status=draft`,
  );
  assert.equal(draftFilter.status, 422);
  assert.equal(objectBody(draftFilter.body).code, 'INVALID_PLAN_STATUS_FILTER');
  assert.equal(
    (await o.request('GET', `/api/v1/enrollments/${enrollmentId}/learning-plans`)).status,
    404,
  );
  assert.equal(
    (
      await a.request(
        'POST',
        `/api/v1/learning-plans/${planId}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    404,
  );
  const planPublicationKey = randomUUID();
  const published = await m.request(
    'POST',
    `/api/v1/learning-plans/${planId}/publications`,
    { version: 1 },
    { 'Idempotency-Key': planPublicationKey },
  );
  assert.equal(published.status, 200, JSON.stringify(published.body));
  const profile = await s.request('GET', `/api/v1/students/${student.id}`);
  assert.equal(profile.status, 200);
  const profileChange = await s.request('PATCH', `/api/v1/students/${student.id}`, {
    version: valueVersion(profile.body),
    target_description: 'My new self-declared target',
    contact: 'Synthetic private contact',
  });
  assert.equal(profileChange.status, 200);
  assert.equal(objectBody(profileChange.body).target_description, 'My new self-declared target');
  assert.equal(
    objectBody((await m.request('GET', `/api/v1/students/${student.id}`)).body).contact,
    null,
  );
  const stillPublished = await s.request(
    'GET',
    `/api/v1/enrollments/${enrollmentId}/learning-plans`,
  );
  assert.equal(
    planList.parse(objectBody(stillPublished.body).items)[0]?.goal,
    'Published educational goal',
  );
  const immutable = await m.request('PATCH', `/api/v1/learning-plans/${planId}`, {
    version: valueVersion(published.body),
    goal: 'Overwrite',
    items: planItems,
  });
  assert.equal(immutable.status, 409);
  assert.equal(objectBody(immutable.body).code, 'IMMUTABLE_PUBLISHED');

  const baseline = await m.request('POST', '/api/v1/assessments', {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: scoreValues(20),
    comment: 'Baseline',
  });
  assert.equal(baseline.status, 201, JSON.stringify(baseline.body));
  const baselineId = valueId(baseline.body);
  assert.equal((await s.request('GET', `/api/v1/assessments/${baselineId}`)).status, 404);
  const assessmentPublicationKey = randomUUID();
  const basePublish = await m.request(
    'POST',
    `/api/v1/assessments/${baselineId}/publications`,
    { version: 1 },
    { 'Idempotency-Key': assessmentPublicationKey },
  );
  assert.equal(basePublish.status, 200, JSON.stringify(basePublish.body));
  assert.equal((await s.request('GET', `/api/v1/assessments/${baselineId}`)).status, 200);
  assert.equal((await o.request('GET', `/api/v1/assessments/${baselineId}`)).status, 404);
  const oneMeasurement = z
    .object({
      comparison_available: z.literal(false),
      skills: z
        .array(z.object({ baseline: z.literal(20), latest: z.literal(20), delta: z.null() }))
        .length(4),
    })
    .parse((await s.request('GET', `/api/v1/enrollments/${enrollmentId}/progress`)).body);
  assert.equal(oneMeasurement.comparison_available, false);

  const available = await m.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: mentor.id,
    starts_at: '2026-10-24T02:00:00Z',
    ends_at: '2026-10-24T03:00:00Z',
  });
  assert.equal(available.status, 201, JSON.stringify(available.body));
  const slotPath = `/api/v1/lesson-slots?teacher_id=${mentor.id}&from=2026-10-24T02:00:00Z&to=2026-10-24T03:00:00Z`;
  assert.equal(z.array(z.unknown()).parse((await s.request('GET', slotPath)).body).length, 1);
  const booked = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: valueId(available.body),
      starts_at: '2026-10-24T02:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  const lessonId = valueId(booked.body);
  assert.deepEqual(objectBody((await s.request('GET', ledgerPath)).body).totals, {
    available: 11,
    reserved: 1,
    consumed: 0,
  });
  assert.deepEqual((await s.request('GET', slotPath)).body, []);
  const calendar = await s.request(
    'GET',
    '/api/v1/lessons?from=2026-10-24T00:00:00Z&to=2026-10-25T00:00:00Z',
  );
  assert.equal(calendar.status, 200);
  assert.ok(
    z
      .object({ items: z.array(z.object({ id: z.uuid(), status: z.string() })) })
      .parse(calendar.body)
      .items.some((row) => row.id === lessonId && row.status === 'scheduled'),
  );
  ctx.clock.instant = new Date('2026-10-24T03:00:00Z');
  try {
    const completion = await m.request(
      'POST',
      `/api/v1/lessons/${lessonId}/completions`,
      {
        attendance: 'attended',
        summary: 'Completed the exercise with useful feedback',
        version: 1,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(completion.status, 200, JSON.stringify(completion.body));
    assert.equal(objectBody(completion.body).status, 'completed');
    const note = await s.request('GET', `/api/v1/lessons/${lessonId}/notes`);
    assert.equal(note.status, 200);
    assert.equal(objectBody(note.body).summary, 'Completed the exercise with useful feedback');
    assert.equal((await o.request('GET', `/api/v1/lessons/${lessonId}/notes`)).status, 404);
    assert.deepEqual(objectBody((await s.request('GET', ledgerPath)).body).totals, {
      available: 11,
      reserved: 0,
      consumed: 1,
    });
  } finally {
    ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  }

  const assignment = await m.request('POST', '/api/v1/assignments', {
    enrollment_id: enrollmentId,
    lesson_id: lessonId,
    title: 'Reflect on the exercise',
    instructions: 'Write about the lesson topic',
    due_at: '2026-11-01T00:00:00Z',
  });
  assert.equal(assignment.status, 201, JSON.stringify(assignment.body));
  const assignmentId = valueId(assignment.body);
  const homework = await s.request('GET', `/api/v1/assignments?enrollment_id=${enrollmentId}`);
  assert.equal(homework.status, 200);
  assert.ok(
    z
      .object({ items: z.array(z.object({ id: z.uuid() })) })
      .parse(homework.body)
      .items.some((row) => row.id === assignmentId),
  );
  const submissionPath = `/api/v1/assignments/${assignmentId}/submission`;
  const invalidLink = await s.request('PUT', submissionPath, {
    answer_text: 'My first completed answer',
    answer_url: 'http://example.invalid/student-work',
    version: 0,
  });
  assert.equal(invalidLink.status, 422);
  const answerUrl = 'https://example.invalid/student-work';
  const submission = await s.request('PUT', submissionPath, {
    answer_text: 'My first completed answer',
    answer_url: answerUrl,
    version: 0,
  });
  assert.equal(submission.status, 201, JSON.stringify(submission.body));
  const submissionId = valueId(submission.body);
  assert.equal(
    (await o.request('GET', `/api/v1/assignments/${assignmentId}/submission`)).status,
    404,
  );
  assert.equal(
    (await m.request('GET', `/api/v1/assignments/${assignmentId}/submission`)).status,
    200,
  );
  const review = await m.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
    score: 70,
    feedback: 'Clear ideas and examples',
    version: 1,
  });
  assert.equal(review.status, 200, JSON.stringify(review.body));
  const rejectedEdit = await s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
    answer_text: 'Changed after review',
    answer_url: null,
    version: valueVersion(review.body),
  });
  assert.equal(rejectedEdit.status, 409);
  assert.equal(objectBody(rejectedEdit.body).code, 'SUBMISSION_ALREADY_REVIEWED');
  const preserved = await s.request('GET', `/api/v1/assignments/${assignmentId}/submission`);
  assert.equal(objectBody(preserved.body).answer_text, 'My first completed answer');
  assert.equal(objectBody(preserved.body).answer_url, answerUrl);
  const staffRead = await a.request('GET', submissionPath);
  assert.equal(staffRead.status, 200);
  assert.equal(objectBody(staffRead.body).answer_url, answerUrl);
  assert.equal(objectBody(preserved.body).score, 70);

  ctx.clock.instant = new Date('2026-10-24T00:01:00Z');
  const latest = await m.request('POST', '/api/v1/assessments', {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: scoreValues(80),
    comment: 'Latest',
  });
  assert.equal(latest.status, 201, JSON.stringify(latest.body));
  const privateDraft = await m.request('POST', '/api/v1/assessments', {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: scoreValues(99),
    comment: 'Unpublished draft must not influence progress',
  });
  assert.equal(privateDraft.status, 201);
  assert.equal(
    (
      await m.request(
        'POST',
        `/api/v1/assessments/${valueId(latest.body)}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  const correction = await m.request('POST', `/api/v1/assessments/${baselineId}/corrections`, {
    reason: 'Correct baseline evidence',
    scores: scoreValues(30),
    comment: 'Corrected baseline',
  });
  assert.equal(correction.status, 201, JSON.stringify(correction.body));
  assert.equal(
    (
      await m.request(
        'POST',
        `/api/v1/assessments/${valueId(correction.body)}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  const result = await s.request('GET', `/api/v1/enrollments/${enrollmentId}/progress`);
  assert.equal(result.status, 200, JSON.stringify(result.body));
  const parsed = z
    .object({
      baseline: z.object({ id: z.uuid() }),
      latest: z.object({ id: z.uuid() }),
      skills: z.array(z.object({ skill: z.string(), delta: z.number() })),
      lessons: z.object({ completed: z.number() }),
      assignments: z.object({ reviewed: z.number() }),
    })
    .parse(result.body);
  assert.equal(parsed.baseline.id, valueId(correction.body));
  assert.equal(parsed.latest.id, valueId(latest.body));
  assert.ok(parsed.skills.every((skill) => skill.delta === 50));
  assert.equal(parsed.lessons.completed, 1);
  assert.equal(parsed.assignments.reviewed, 1);
  const nextPlan = await m.request('POST', `/api/v1/enrollments/${enrollmentId}/learning-plans`, {
    goal: 'Next published educational objective',
    items: planItems,
    base_plan_id: planId,
    base_version: valueVersion(published.body),
  });
  assert.equal(nextPlan.status, 201);
  const nextPublicationKey = randomUUID();
  assert.equal(
    (
      await m.request(
        'POST',
        `/api/v1/learning-plans/${valueId(nextPlan.body)}/publications`,
        { version: 1 },
        { 'Idempotency-Key': nextPublicationKey },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await m.request(
        'POST',
        `/api/v1/learning-plans/${valueId(nextPlan.body)}/publications`,
        { version: 1 },
        { 'Idempotency-Key': nextPublicationKey },
      )
    ).status,
    200,
  );
  const currentPlans = planList.parse(
    objectBody((await s.request('GET', `/api/v1/enrollments/${enrollmentId}/learning-plans`)).body)
      .items,
  );
  assert.equal(currentPlans.length, 1);
  assert.equal(currentPlans[0]?.goal, 'Next published educational objective');
  const oldPlans = planList.parse(
    objectBody(
      (await s.request('GET', `/api/v1/enrollments/${enrollmentId}/learning-plans?status=retired`))
        .body,
    ).items,
  );
  assert.equal(oldPlans.length, 1);
  assert.equal(oldPlans[0]?.id, planId);
  assert.equal(oldPlans[0]?.goal, 'Published educational goal');
  const history = await m.request(
    'GET',
    `/api/v1/enrollments/${enrollmentId}/learning-history?from=${new Date(Date.now() - 86400000).toISOString()}&to=${new Date(Date.now() + 86400000).toISOString()}&limit=100`,
  );
  assert.equal(history.status, 200);
  const changes = z
    .object({
      items: z.array(
        z.object({
          action: z.string(),
          entity_id: z.uuid(),
          safe_metadata: z.record(z.string(), z.unknown()),
        }),
      ),
    })
    .parse(history.body).items;
  assert.equal(
    changes.filter(
      (e) =>
        e.action === 'learning_plan.retired' &&
        e.entity_id === planId &&
        e.safe_metadata.version === 3 &&
        e.safe_metadata.revision === 1,
    ).length,
    1,
    'Publication replay must not duplicate retirement history',
  );
  assert.ok(
    changes.some(
      (e) =>
        e.action === 'lesson.completed' &&
        e.entity_id === lessonId &&
        e.safe_metadata.attendance === 'attended' &&
        e.safe_metadata.version === 2,
    ),
  );
  assert.ok(
    changes.some(
      (e) =>
        e.action === 'lesson_note.completed' &&
        e.entity_id === lessonId &&
        e.safe_metadata.version === 1,
    ),
  );
  assert.ok(
    changes.some(
      (e) =>
        e.action === 'assessment.correction_created' &&
        e.entity_id === valueId(correction.body) &&
        e.safe_metadata.supersedes_id === baselineId &&
        e.safe_metadata.reason === 'Correct baseline evidence',
    ),
  );
  assert.equal(
    (await o.request('GET', `/api/v1/enrollments/${enrollmentId}/progress`)).status,
    404,
  );
  const nextMentor = await ctx.actor('teacher');
  const transfer = await a.request('PATCH', `/api/v1/enrollments/${enrollmentId}`, {
    mentor_id: nextMentor.id,
    version: valueVersion(enrollment.body),
    reason: 'Authorized mentor handover',
  });
  assert.equal(transfer.status, 200, JSON.stringify(transfer.body));
  const nextClient = await ctx.client(nextMentor);
  const privateAssignment = await nextClient.request('POST', '/api/v1/assignments', {
    enrollment_id: enrollmentId,
    title: 'New mentor exercise',
    instructions: 'Keep this exercise within its authorized teaching scope',
    due_at: new Date(ctx.clock.now().getTime() + 86400000).toISOString(),
  });
  assert.equal(privateAssignment.status, 201, JSON.stringify(privateAssignment.body));
  const authorList = await m.request('GET', `/api/v1/assignments?enrollment_id=${enrollmentId}`);
  assert.equal(authorList.status, 200, JSON.stringify(authorList.body));
  const authored = z.object({ items: z.array(z.object({ id: z.uuid() })) }).parse(authorList.body);
  assert.deepEqual(
    authored.items.map((item) => item.id),
    [assignmentId],
  );
  assert.equal(
    (await m.request('GET', `/api/v1/assignments/${valueId(privateAssignment.body)}`)).status,
    404,
  );
  assert.equal(
    (await m.request('GET', `/api/v1/enrollments/${enrollmentId}/learning-plans`)).status,
    404,
  );
  assert.equal(
    (
      await m.request(
        'POST',
        `/api/v1/learning-plans/${planId}/publications`,
        { version: 1 },
        { 'Idempotency-Key': planPublicationKey },
      )
    ).status,
    404,
    'Replay must recheck current mentor permission',
  );
  assert.equal(
    (
      await m.request(
        'POST',
        `/api/v1/assessments/${baselineId}/publications`,
        { version: 1 },
        { 'Idempotency-Key': assessmentPublicationKey },
      )
    ).status,
    404,
    'Assessment replay must recheck current mentor permission',
  );
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
});
