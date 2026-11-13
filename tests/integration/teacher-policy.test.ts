import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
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

async function fixture(useMentorForLesson = false) {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const admin = await ctx.actor('admin'),
    student = await ctx.actor('student');
  const mentor = await ctx.actor('teacher');
  const teacher = useMentorForLesson ? mentor : await ctx.actor('teacher');
  const academics = ctx.app.get(AcademicsService);
  const course = await academics.createCourse(admin, {
    code: randomUUID(),
    title: 'Teacher policy fixture',
    package_units: 3,
    price_vnd: 300000,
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
      amount_vnd: 300000,
      credit_units: 3,
      method: 'bank_transfer',
      reference: randomUUID(),
    },
    randomUUID(),
  );
  await billing.action(
    admin,
    valueId(payment.body),
    { version: 1, reason: 'Received payment' },
    'confirm',
    randomUUID(),
  );
  const availability = await ctx.app.get(AvailabilityService).create(teacher, {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T12:00:00Z',
  });
  return { admin, student, mentor, teacher, enrollment, availability };
}

test('student may book an active teacher other than the mentor, but not a blocked teacher or another student enrollment', async () => {
  const f = await fixture();
  const student = await ctx.client(f.student),
    admin = await ctx.client(f.admin);
  const input = {
    enrollment_id: f.enrollment.id,
    availability_id: f.availability.id,
    starts_at: '2026-10-25T08:00:00Z',
  };
  const slots = await student.request(
    'GET',
    `/api/v1/lesson-slots?teacher_id=${f.teacher.id}&from=2026-10-25T08:00:00Z&to=2026-10-25T12:00:00Z`,
  );
  assert.equal(slots.status, 200);
  assert.ok(
    Array.isArray(slots.body) &&
      slots.body.some((slot) => objectBody(slot).availability_id === f.availability.id),
  );
  const booked = await student.request('POST', '/api/v1/lessons', input, {
    'Idempotency-Key': randomUUID(),
  });
  assert.equal(booked.status, 201);
  assert.equal(objectBody(booked.body).teacher_id, f.teacher.id);
  assert.notEqual(f.teacher.id, f.mentor.id);
  const outsider = await ctx.client(await ctx.actor('student'));
  assert.equal(
    (
      await outsider.request(
        'POST',
        '/api/v1/lessons',
        { ...input, starts_at: '2026-10-25T09:00:00Z' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    404,
  );
  const blocked = await admin.request('PATCH', `/api/v1/users/${f.teacher.id}`, {
    version: 1,
    status: 'blocked',
  });
  assert.equal(blocked.status, 200);
  const refused = await student.request(
    'POST',
    '/api/v1/lessons',
    { ...input, starts_at: '2026-10-25T09:00:00Z' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(refused.status, 409);
  assert.equal(objectBody(refused.body).code, 'TEACHER_UNAVAILABLE');
});

test('dual-role accounts cannot book themselves, including bookings made by an administrator', async () => {
  const f = await fixture();
  await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'teacher')", [
    f.student.id,
  ]);
  await ctx.fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [f.student.id]);
  const availability = await ctx.app.get(AvailabilityService).create(f.admin, {
    teacher_id: f.student.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T12:00:00Z',
  });
  const student = await ctx.client(f.student);
  const admin = await ctx.client(f.admin);
  for (const client of [student, admin]) {
    const response = await client.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: f.enrollment.id,
        availability_id: availability.id,
        starts_at: '2026-10-25T08:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(response.status, 422);
    assert.equal(objectBody(response.body).code, 'SELF_BOOKING_NOT_ALLOWED');
  }
  const slots = await student.request(
    'GET',
    `/api/v1/lesson-slots?teacher_id=${f.student.id}&from=2026-10-25T08:00:00Z&to=2026-10-25T12:00:00Z`,
  );
  assert.deepEqual(slots.body, []);
  const ledger = await student.request(
    'GET',
    `/api/v1/enrollments/${f.enrollment.id}/credit-ledger`,
  );
  assert.deepEqual(objectBody(ledger.body).totals, { available: 3, reserved: 0, consumed: 0 });
});

test('historical self-taught lessons cannot receive feedback or influence quality reports', async () => {
  const f = await fixture();
  await ctx.fixtures.query("INSERT INTO user_roles(user_id,role) VALUES($1,'teacher')", [
    f.student.id,
  ]);
  await ctx.fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [f.student.id]);
  const availability = await ctx.app.get(AvailabilityService).create(f.admin, {
    teacher_id: f.student.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T12:00:00Z',
  });
  const lessonId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,ended_at)
     VALUES($1,$2,$3,'2026-10-25T08:00:00Z','completed','2026-10-25T09:00:00Z')`,
    [lessonId, f.enrollment.id, availability.id],
  );
  ctx.clock.instant = new Date('2026-10-25T10:00:00Z');
  const student = await ctx.client(f.student);
  const response = await student.request('POST', `/api/v1/lessons/${lessonId}/feedback`, {
    satisfaction: 5,
    content_fit: 5,
    comment: 'Self-rating must be rejected',
  });
  assert.equal(response.status, 409);
  assert.equal(objectBody(response.body).code, 'SELF_FEEDBACK_NOT_ALLOWED');
  await ctx.fixtures.query(
    `INSERT INTO lesson_feedback(lesson_id,satisfaction,content_fit,comment,created_at)
     VALUES($1,5,5,'Legacy self-rating','2026-10-25T09:30:00Z')`,
    [lessonId],
  );
  const admin = await ctx.client(f.admin);
  const report = await admin.request(
    'GET',
    `/api/v1/reports/teaching-quality?teacher_id=${f.student.id}&from=2026-10-25T00:00:00Z&to=2026-10-26T00:00:00Z`,
  );
  assert.equal(report.status, 200);
  assert.equal(objectBody(report.body).feedback_count, 0);
  assert.deepEqual(objectBody(report.body).lessons, {
    completed: 0,
    no_show: 0,
    cancelled: 0,
    pending_overdue: 0,
  });
});

test('mentor handover preserves booked teacher and credits; only the actual teacher completes the old lesson', async () => {
  const f = await fixture(true);
  const admin = await ctx.client(f.admin),
    student = await ctx.client(f.student);
  const oldMentor = await ctx.client(f.mentor),
    actualTeacher = await ctx.client(f.teacher);
  const next = await ctx.actor('teacher'),
    newMentor = await ctx.client(next);
  const booked = await student.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: f.enrollment.id,
      availability_id: f.availability.id,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(booked.status, 201);
  const lessonId = valueId(booked.body);
  const ledgerBefore = await student.request(
    'GET',
    `/api/v1/enrollments/${f.enrollment.id}/credit-ledger`,
  );
  const changed = await admin.request('PATCH', `/api/v1/enrollments/${f.enrollment.id}`, {
    mentor_id: next.id,
    version: 1,
    reason: 'Mentor handover; keep existing bookings',
  });
  assert.equal(changed.status, 200);
  const oldLesson = await student.request('GET', `/api/v1/lessons/${lessonId}`);
  assert.equal(objectBody(oldLesson.body).teacher_id, f.teacher.id);
  assert.equal(objectBody(oldLesson.body).status, 'scheduled');
  const ledgerAfter = await student.request(
    'GET',
    `/api/v1/enrollments/${f.enrollment.id}/credit-ledger`,
  );
  assert.deepEqual(ledgerAfter.body, ledgerBefore.body);
  assert.equal(
    (
      await admin.request('PATCH', `/api/v1/enrollments/${f.enrollment.id}`, {
        mentor_id: f.mentor.id,
        version: 1,
        reason: 'Stale handover',
      })
    ).status,
    409,
  );
  const plans = `/api/v1/enrollments/${f.enrollment.id}/learning-plans`;
  assert.equal((await oldMentor.request('GET', plans)).status, 404);
  assert.equal((await newMentor.request('GET', plans)).status, 200);
  const history = `/api/v1/enrollments/${f.enrollment.id}/learning-history`;
  assert.equal((await oldMentor.request('GET', history)).status, 404);
  assert.equal((await newMentor.request('GET', history)).status, 200);
  assert.equal((await student.request('GET', history)).status, 403);
  assert.equal((await actualTeacher.request('GET', `/api/v1/lessons/${lessonId}`)).status, 200);
  ctx.clock.instant = new Date('2026-10-25T10:00:00Z');
  const newMentorAfter = await ctx.client(next),
    actualTeacherAfter = await ctx.client(f.teacher);
  const completion = {
    version: 1,
    attendance: 'attended',
    summary: 'Practised explaining a work task.',
  };
  assert.equal(
    (
      await newMentorAfter.request('POST', `/api/v1/lessons/${lessonId}/completions`, completion, {
        'Idempotency-Key': randomUUID(),
      })
    ).status,
    404,
  );
  const completed = await actualTeacherAfter.request(
    'POST',
    `/api/v1/lessons/${lessonId}/completions`,
    completion,
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(completed.status, 200);
  assert.equal(objectBody(completed.body).status, 'completed');
});
