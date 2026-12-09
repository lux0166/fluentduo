import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { teachingContextOutput } from '../../apps/api/src/modules/learning/presentation/teaching-context.contract';
import { testApp, objectBody, valueId } from '../helpers/test-app';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

async function fixture() {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const admin = await ctx.actor('admin'),
    student = await ctx.actor('student'),
    mentor = await ctx.actor('teacher'),
    teacher = await ctx.actor('teacher');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [teacher.id],
  );
  const academics = ctx.app.get(AcademicsService);
  await academics.patchStudent(student, student.id, {
    version: 1,
    target_description: 'Private learning target',
    contact: 'Private student contact',
  });
  const course = await academics.createCourse(admin, {
    code: randomUUID(),
    title: 'Teaching continuity',
    package_units: 8,
    price_vnd: 975000,
  });
  const enrollment = await academics.createEnrollment(admin, {
    student_id: student.id,
    mentor_id: mentor.id,
    course_id: course.id,
  });
  const billing = ctx.app.get(BillingService);
  const payment = await billing.create(
    admin,
    {
      enrollment_id: enrollment.id,
      amount_vnd: 975000,
      credit_units: 8,
      method: 'cash',
      reference: randomUUID(),
    },
    randomUUID(),
  );
  await billing.action(
    admin,
    valueId(payment.body),
    { version: 1, reason: 'Received' },
    'confirm',
    randomUUID(),
  );
  const availability = await ctx.app.get(AvailabilityService).create(teacher, {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T10:00:00Z',
  });
  const a = await ctx.client(admin),
    s = await ctx.client(student),
    m = await ctx.client(mentor),
    t = await ctx.client(teacher);
  const booked = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollment.id,
      availability_id: availability.id,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(booked.status, 201);
  const lessonId = valueId(booked.body);
  assert.equal(
    (
      await t.request('PATCH', `/api/v1/lessons/${lessonId}/meeting-link`, {
        version: 1,
        meeting_url: 'https://meet.google.com/abc-defg-hij',
      })
    ).status,
    200,
  );
  return {
    admin,
    student,
    mentor,
    teacher,
    enrollment,
    lessonId,
    a,
    s,
    m,
    t,
    path: `/api/v1/enrollments/${enrollment.id}/teaching-context`,
  };
}

test('current mentor and scheduled teacher receive a bounded educational context; outsiders do not', async () => {
  const f = await fixture();
  const response = await f.m.request('GET', f.path);
  assert.equal(response.status, 200);
  const body = objectBody(response.body);
  assert.equal(body.enrollment_id, f.enrollment.id);
  assert.equal(body.target_description, 'Private learning target');
  const activeSubIdentity = objectBody(
    (await f.t.request('GET', `/api/v1/students/${f.student.id}`)).body,
  );
  assert.equal(activeSubIdentity.contact, null);
  assert.equal(
    activeSubIdentity.target_description,
    'Private learning target',
    'Active scheduled substitute teacher preserves learning target while contact PII remains stripped (M-P0-05)',
  );
  assert.equal(
    objectBody((await f.m.request('GET', `/api/v1/students/${f.student.id}`)).body)
      .target_description,
    'Private learning target',
  );
  assert.equal(body.current_plan, null);
  assert.equal(body.latest_assessment, null);
  assert.deepEqual(body.recent_lessons, []);
  assert.equal((await f.t.request('GET', f.path)).status, 200);
  assert.equal((await f.s.request('GET', f.path)).status, 403);
  const outsider = await ctx.client(await ctx.actor('teacher'));
  assert.equal((await outsider.request('GET', f.path)).status, 404);
  assert.equal(
    (await f.t.request('GET', `/api/v1/enrollments/${f.enrollment.id}/credit-ledger`)).status,
    404,
  );
});

test('mentor reads another teacher lesson and notes without meeting access or write privileges', async () => {
  const f = await fixture();
  assert.equal(
    (
      await f.t.request('PUT', `/api/v1/lessons/${f.lessonId}/notes`, {
        summary: 'Practise project introductions',
        strengths: 'Clear opening',
        improvements: 'Past tense',
        version: 0,
      })
    ).status,
    200,
  );
  const lesson = await f.m.request('GET', `/api/v1/lessons/${f.lessonId}`);
  assert.equal(lesson.status, 200);
  assert.equal(objectBody(lesson.body).meeting_url, null);
  assert.equal((await f.m.request('GET', `/api/v1/lessons/${f.lessonId}/notes`)).status, 200);
  assert.equal(
    (
      await f.m.request('PUT', `/api/v1/lessons/${f.lessonId}/notes`, {
        summary: 'Overwrite',
        strengths: '',
        improvements: '',
        version: 1,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await f.m.request('PATCH', `/api/v1/lessons/${f.lessonId}/meeting-link`, {
        meeting_url: 'https://meet.google.com/xyz-abcd-efg',
        version: 2,
      })
    ).status,
    404,
  );
  assert.equal((await f.t.request('GET', `/api/v1/lessons/${f.lessonId}/feedback`)).status, 403);
  const next = await ctx.actor('teacher');
  assert.equal(
    (
      await f.a.request('PATCH', `/api/v1/enrollments/${f.enrollment.id}`, {
        mentor_id: next.id,
        version: 1,
        reason: 'Handover',
      })
    ).status,
    200,
  );
  assert.equal((await f.m.request('GET', f.path)).status, 404);
  assert.equal((await f.m.request('GET', `/api/v1/lessons/${f.lessonId}/notes`)).status, 404);
  const nextMentor = await ctx.client(next);
  assert.equal(
    (await nextMentor.request('GET', `/api/v1/lessons/${f.lessonId}/notes`)).status,
    200,
  );
  assert.equal((await f.t.request('GET', f.path)).status, 200);
});

test('access ends after cancellations, survives only submitted unreviewed work, and ends after review', async () => {
  const f = await fixture();
  const assignment = await f.t.request('POST', '/api/v1/assignments', {
    enrollment_id: f.enrollment.id,
    lesson_id: f.lessonId,
    title: 'Project introduction',
    instructions: 'Write an introduction.',
    due_at: '2026-10-27T08:00:00Z',
  });
  assert.equal(assignment.status, 201);
  assert.equal(
    (
      await f.s.request(
        'POST',
        `/api/v1/lessons/${f.lessonId}/cancellations`,
        { version: 2, reason: 'Unavailable', accept_late_charge: false },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (await f.t.request('GET', f.path)).status,
    404,
    'An assignment without a submission must not retain broad context access',
  );
  const submitted = await f.s.request(
    'PUT',
    `/api/v1/assignments/${valueId(assignment.body)}/submission`,
    { answer_text: 'My project is about teaching.', answer_url: null, version: 0 },
  );
  assert.equal(submitted.status, 201);
  assert.equal((await f.t.request('GET', f.path)).status, 200);
  assert.equal(
    (
      await f.t.request('POST', `/api/v1/submissions/${valueId(submitted.body)}/reviews`, {
        score: 80,
        feedback: 'Use a clearer introduction.',
        version: 1,
      })
    ).status,
    200,
  );
  assert.equal((await f.t.request('GET', f.path)).status, 404);
  assert.equal(
    objectBody((await f.t.request('GET', `/api/v1/students/${f.student.id}`)).body)
      .target_description,
    '',
  );
  assert.equal(
    (await f.t.request('GET', `/api/v1/assignments/${valueId(assignment.body)}`)).status,
    200,
    'Own historical work remains available',
  );
});

test('context exposes only published effective education records and read-only progress', async () => {
  const f = await fixture();
  const plans = `/api/v1/enrollments/${f.enrollment.id}/learning-plans`;
  const plan = await f.m.request('POST', plans, {
    goal: 'Introduce a project',
    base_plan_id: null,
    base_version: 0,
    items: [{ skill: 'speaking', objective: 'Open a presentation', target_date: '2026-11-01' }],
  });
  assert.equal(plan.status, 201);
  const planId = valueId(plan.body);
  assert.equal(
    teachingContextOutput.parse((await f.t.request('GET', f.path)).body).current_plan,
    null,
  );
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/learning-plans/${planId}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  const itemId = teachingContextOutput.parse((await f.t.request('GET', f.path)).body).current_plan
    ?.plan.items[0]?.id;
  assert.ok(itemId);
  assert.equal(
    (
      await f.m.request('PUT', `/api/v1/learning-plans/${planId}/stage-progress/${itemId}`, {
        status: 'completed',
        reason: 'Presented independently',
        version: 0,
      })
    ).status,
    200,
  );
  const scores = (score: number) =>
    ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
      skill,
      score,
      rationale: 'Observed in an assessment',
    }));
  const assessment = await f.m.request('POST', '/api/v1/assessments', {
    enrollment_id: f.enrollment.id,
    rubric_version: 'internal-v1',
    scores: scores(40),
    comment: 'First assessment',
  });
  assert.equal(assessment.status, 201);
  assert.equal(
    teachingContextOutput.parse((await f.t.request('GET', f.path)).body).latest_assessment,
    null,
  );
  const assessmentId = valueId(assessment.body);
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/assessments/${assessmentId}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  const correction = await f.m.request('POST', `/api/v1/assessments/${assessmentId}/corrections`, {
    reason: 'Correct a score',
    scores: scores(55),
    comment: 'Corrected assessment',
  });
  assert.equal(correction.status, 201);
  assert.equal(
    teachingContextOutput.parse((await f.t.request('GET', f.path)).body).latest_assessment?.id,
    assessmentId,
    'Draft correction does not hide the published result',
  );
  const correctedId = valueId(correction.body);
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/assessments/${correctedId}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.m.request('POST', plans, {
        goal: 'Private next plan',
        base_plan_id: planId,
        base_version: 2,
        items: [{ skill: 'writing', objective: 'Private draft', target_date: null }],
      })
    ).status,
    201,
  );
  const response = await f.t.request('GET', f.path);
  const data = teachingContextOutput.parse(response.body);
  assert.equal(data.current_plan?.plan.id, planId);
  assert.equal(data.current_plan?.progress.summary.completion_percent, 100);
  assert.equal(data.latest_assessment?.id, correctedId);
  assert.equal(data.latest_assessment?.scores[0]?.score, 55);
  assert.deepEqual(
    Object.keys(data).sort(),
    [
      'enrollment_id',
      'student_name',
      'target_description',
      'mentor_id',
      'mentor_name',
      'current_plan',
      'latest_assessment',
      'recent_lessons',
      'recent_practice_summary',
    ].sort(),
  );
  for (const hidden of [
    'Private next plan',
    'Private draft',
    'Private student contact',
    'meet.google.com',
  ]) {
    assert.ok(!JSON.stringify(response.body).includes(hidden), 'Context excludes ' + hidden);
  }
  assert.equal(
    (await f.t.request('GET', `/api/v1/learning-plans/${planId}`)).status,
    404,
    'No blanket enrollment permission',
  );
  assert.equal(
    (
      await f.t.request('PUT', `/api/v1/learning-plans/${planId}/stage-progress/${itemId}`, {
        status: 'in_progress',
        reason: 'Unauthorized',
        version: 1,
      })
    ).status,
    404,
  );
});

test('completed notes are newest first, capped at five, and final completion revokes context', async () => {
  const f = await fixture();
  const lessons: string[] = [];
  for (let day = 26; day <= 31; day++) {
    const starts = `2026-10-${day}T08:00:00Z`,
      ends = `2026-10-${day}T09:00:00Z`;
    const availability = await ctx.app
      .get(AvailabilityService)
      .create(f.teacher, { teacher_id: f.teacher.id, starts_at: starts, ends_at: ends });
    const booked = await f.s.request(
      'POST',
      '/api/v1/lessons',
      { enrollment_id: f.enrollment.id, availability_id: availability.id, starts_at: starts },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(booked.status, 201);
    lessons.push(valueId(booked.body));
  }
  assert.equal(
    (
      await f.t.request('PUT', `/api/v1/lessons/${f.lessonId}/notes`, {
        summary: 'Scheduled draft note',
        strengths: '',
        improvements: '',
        version: 0,
      })
    ).status,
    200,
  );
  ctx.clock.instant = new Date('2026-11-01T00:00:00Z');
  f.t = await ctx.client(f.teacher);
  f.m = await ctx.client(f.mentor);
  for (const [index, id] of lessons.entries()) {
    assert.equal(
      (
        await f.t.request(
          'POST',
          `/api/v1/lessons/${id}/completions`,
          { attendance: 'attended', summary: 'Completed lesson ' + index, version: 1 },
          { 'Idempotency-Key': randomUUID() },
        )
      ).status,
      200,
    );
  }
  const data = teachingContextOutput.parse((await f.t.request('GET', f.path)).body);
  assert.deepEqual(
    data.recent_lessons.map((lesson) => lesson.id),
    lessons.slice(1).reverse(),
  );
  assert.ok(
    data.recent_lessons.every(
      (lesson) => lesson.teacher_name && lesson.note.summary.startsWith('Completed lesson'),
    ),
  );
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/lessons/${f.lessonId}/completions`,
        { attendance: 'attended', summary: 'Unauthorized', version: 2 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/lessons/${f.lessonId}/cancellations`,
        { version: 2, reason: 'Unauthorized', accept_late_charge: true },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    404,
  );
  assert.equal(
    (
      await f.t.request(
        'POST',
        `/api/v1/lessons/${f.lessonId}/completions`,
        { attendance: 'attended', summary: 'Final scheduled lesson', version: 2 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal((await f.t.request('GET', f.path)).status, 404);
  assert.equal((await f.t.request('GET', `/api/v1/lessons/${f.lessonId}/notes`)).status, 200);
  assert.equal((await f.m.request('GET', f.path)).status, 200);
});
