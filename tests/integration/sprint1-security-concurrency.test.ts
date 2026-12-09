import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

async function setupEnrolledStudent(params: {
  adminClient: Awaited<ReturnType<typeof ctx.client>>;
  studentId: string;
  mentorId: string;
  units?: number;
  durationMinutes?: 25 | 30 | 45 | 50 | 60 | 90;
}) {
  const units = params.units ?? 4;
  const suffix = randomUUID().slice(0, 8);
  const courseRes = await params.adminClient.request('POST', '/api/v1/courses', {
    code: `S1SC-${suffix}`,
    title: 'Sprint 1 Security Course',
    package_units: units,
    price_vnd: units * 300_000,
    onboarding_policy: 'flexible',
    lesson_duration_minutes: params.durationMinutes ?? 60,
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = valueId(courseRes.body);

  const enrRes = await params.adminClient.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: params.studentId, mentor_id: params.mentorId, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrRes.status, 201, JSON.stringify(enrRes.body));
  const enrollmentId = valueId(enrRes.body);

  const payRes = await params.adminClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: units * 300_000,
      credit_units: units,
      method: 'cash',
      reference: `S1SC-PAY-${suffix}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201, JSON.stringify(payRes.body));
  const payId = valueId(payRes.body);
  const confirmRes = await params.adminClient.request(
    'POST',
    `/api/v1/payment-records/${payId}/confirmations`,
    { version: 1, reason: 'Confirm test payment' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmRes.status, 200, JSON.stringify(confirmRes.body));

  return { courseId, enrollmentId };
}

test('M-P0-01 (BS-01): student teacher-no-show opens dispute without auto-refund; admin resolves refund', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [teacher.id],
  );

  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  const { enrollmentId } = await setupEnrolledStudent({
    adminClient: a,
    studentId: student.id,
    mentorId: teacher.id,
    units: 3,
  });

  const availRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T08:00:00.000Z',
    ends_at: '2026-10-25T13:00:00.000Z',
  });
  assert.equal(availRes.status, 201);
  const availId = valueId(availRes.body);

  const l1Res = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: availId,
      starts_at: '2026-10-25T08:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(l1Res.status, 201);
  const lessonId = valueId(l1Res.body);

  // Move to starts_at + 20m: student reports teacher no-show
  ctx.clock.instant = new Date('2026-10-25T08:20:00.000Z');
  const sNow = await ctx.client(student);
  const aNow = await ctx.client(admin);

  const reportRes = await sNow.request(
    'POST',
    `/api/v1/lessons/${lessonId}/teacher-no-show`,
    { version: 1, reason: 'Teacher did not join classroom after 20 minutes' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(reportRes.status, 200, JSON.stringify(reportRes.body));

  const reportBody = z
    .object({
      id: z.uuid(),
      status: z.string(),
      credits: z.object({ available: z.number(), reserved: z.number(), consumed: z.number() }),
      dispute: z.object({
        id: z.uuid(),
        status: z.string(),
        resolved_by: z.string().nullable(),
        resolved_at: z.string().nullable(),
        credit_action: z.string().nullable(),
      }),
    })
    .parse(reportRes.body);

  // MUST NOT auto-refund or flip lesson status to teacher_no_show
  assert.equal(
    reportBody.status,
    'scheduled',
    'Student report must keep lesson scheduled pending admin review',
  );
  assert.equal(reportBody.dispute.status, 'open');
  assert.equal(reportBody.dispute.resolved_by, null);
  assert.equal(reportBody.dispute.resolved_at, null);
  assert.equal(reportBody.dispute.credit_action, null);
  // Credits unchanged: 3 granted - 1 reserved = 2 available, 1 reserved, 0 consumed
  assert.deepEqual(reportBody.credits, { available: 2, reserved: 1, consumed: 0 });

  // Verify DB dispute row has status='open' and resolved_by IS NULL and 0 dispute credit movements
  const cmCount = (
    await ctx.fixtures.query<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM credit_movements WHERE dispute_id = $1',
      [reportBody.dispute.id],
    )
  ).rows[0]?.n;
  assert.equal(cmCount, 0);

  // Admin reviews and approves refund_credit -> transitions lesson to teacher_no_show & refunds 1 credit
  const resolveRes = await aNow.request(
    'POST',
    `/api/v1/admin/lesson-disputes/${reportBody.dispute.id}/resolve`,
    { outcome: 'refund_credit', resolution_note: 'Confirmed teacher absence via logs' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(resolveRes.status, 200, JSON.stringify(resolveRes.body));
  const resolved = objectBody(resolveRes.body);
  assert.equal(objectBody(resolved.dispute).status, 'resolved_refund');
  assert.equal(objectBody(resolved.dispute).resolved_by, admin.id);
  assert.equal(objectBody(resolved.lesson).status, 'teacher_no_show');
  assert.deepEqual(resolved.credits, { available: 3, reserved: 0, consumed: 0 });

  // Admin calling teacher-no-show directly STILL directly approves refund & marks teacher_no_show
  const l2Res = await sNow.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: availId,
      starts_at: '2026-10-25T11:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(l2Res.status, 201, JSON.stringify(l2Res.body));
  const lesson2Id = valueId(l2Res.body);
  const adminDirectRes = await aNow.request(
    'POST',
    `/api/v1/lessons/${lesson2Id}/teacher-no-show`,
    { version: 1, reason: 'Admin verified immediate absence' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(adminDirectRes.status, 200, JSON.stringify(adminDirectRes.body));
  const adminDirectBody = objectBody(adminDirectRes.body);
  assert.equal(adminDirectBody.status, 'teacher_no_show');
  assert.equal(objectBody(adminDirectBody.dispute).status, 'resolved_refund');
  assert.deepEqual(adminDirectBody.credits, { available: 3, reserved: 0, consumed: 0 });
});

test('M-P1-01 (BS-02): teacher without scheduling.manage cannot book or reschedule onto another teacher calendar', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher1 = await ctx.actor('teacher');
  const teacher2 = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = ANY($1::uuid[])',
    [[teacher1.id, teacher2.id]],
  );

  const a = await ctx.client(admin);
  const t1 = await ctx.client(teacher1);
  const t2 = await ctx.client(teacher2);

  const { enrollmentId } = await setupEnrolledStudent({
    adminClient: a,
    studentId: student.id,
    mentorId: teacher1.id,
    units: 4,
  });

  const avail1Res = await t1.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher1.id,
    starts_at: '2026-10-25T08:00:00.000Z',
    ends_at: '2026-10-25T12:00:00.000Z',
  });
  assert.equal(avail1Res.status, 201);
  const avail1Id = valueId(avail1Res.body);

  const avail2Res = await t2.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher2.id,
    starts_at: '2026-10-26T08:00:00.000Z',
    ends_at: '2026-10-26T12:00:00.000Z',
  });
  assert.equal(avail2Res.status, 201);
  const avail2Id = valueId(avail2Res.body);

  // Teacher 1 tries to book student onto Teacher 2's availability -> MUST fail 403 FORBIDDEN
  const crossBookRes = await t1.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: avail2Id,
      starts_at: '2026-10-26T08:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(crossBookRes.status, 403, JSON.stringify(crossBookRes.body));
  assert.equal(objectBody(crossBookRes.body).code, 'FORBIDDEN');

  // Teacher 1 CAN book student onto Teacher 1's own availability
  const ownBookRes = await t1.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: avail1Id,
      starts_at: '2026-10-25T08:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(ownBookRes.status, 201, JSON.stringify(ownBookRes.body));
  const lessonId = valueId(ownBookRes.body);

  // Teacher 1 tries to reschedule lesson onto Teacher 2's availability -> MUST fail 403 FORBIDDEN
  const crossReschedRes = await t1.request(
    'POST',
    `/api/v1/lessons/${lessonId}/reschedules`,
    {
      availability_id: avail2Id,
      starts_at: '2026-10-26T09:00:00.000Z',
      version: 1,
      reason: 'Trying to push onto colleague calendar',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(crossReschedRes.status, 403, JSON.stringify(crossReschedRes.body));
  assert.equal(objectBody(crossReschedRes.body).code, 'FORBIDDEN');

  // Teacher 1 CAN reschedule onto Teacher 1's own availability
  const ownReschedRes = await t1.request(
    'POST',
    `/api/v1/lessons/${lessonId}/reschedules`,
    {
      availability_id: avail1Id,
      starts_at: '2026-10-25T10:00:00.000Z',
      version: 1,
      reason: 'Moving on own calendar',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(ownReschedRes.status, 201, JSON.stringify(ownReschedRes.body));
  const movedLessonId = valueId(ownReschedRes.body);

  // Admin with scheduling.manage CAN still reschedule onto Teacher 2's availability
  const adminReschedRes = await a.request(
    'POST',
    `/api/v1/lessons/${movedLessonId}/reschedules`,
    {
      availability_id: avail2Id,
      starts_at: '2026-10-26T10:00:00.000Z',
      version: 1,
      reason: 'Admin reassignment',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(adminReschedRes.status, 201, JSON.stringify(adminReschedRes.body));
});

test('M-P1-02 (BS-03): concurrent bookings on two distinct availabilities cannot bypass buffer_minutes or max_lessons_per_day', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student1 = await ctx.actor('student');
  const student2 = await ctx.actor('student');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [teacher.id],
  );

  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s1 = await ctx.client(student1);
  const s2 = await ctx.client(student2);

  // Set buffer_minutes = 15, max_lessons_per_day = 1
  const prof = objectBody((await t.request('GET', '/api/v1/teachers/me/profile')).body);
  const patchProf = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    buffer_minutes: 15,
    max_lessons_per_day: 1,
    version: prof.version,
  });
  assert.equal(patchProf.status, 200);

  const enr1 = (
    await setupEnrolledStudent({ adminClient: a, studentId: student1.id, mentorId: teacher.id })
  ).enrollmentId;
  const enr2 = (
    await setupEnrolledStudent({ adminClient: a, studentId: student2.id, mentorId: teacher.id })
  ).enrollmentId;

  // Two distinct availability rows on the same day, adjacent (09:00-10:00 and 10:00-11:00)
  const av1 = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-27T09:00:00.000Z',
        ends_at: '2026-10-27T10:00:00.000Z',
      })
    ).body,
  );
  const av2 = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-27T10:00:00.000Z',
        ends_at: '2026-10-27T11:00:00.000Z',
      })
    ).body,
  );

  // Hold the teacher-schedule advisory lock briefly from an external connection so both HTTP requests
  // genuinely reach the exact same serialization point concurrently!
  const barrier = await ctx.fixtures.connect();
  await barrier.query('BEGIN');
  await barrier.query(
    `SELECT pg_advisory_xact_lock(hashtextextended('teacher-schedule:' || $1::text, 672911))`,
    [teacher.id],
  );

  const p1 = s1.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enr1, availability_id: av1, starts_at: '2026-10-27T09:00:00.000Z' },
    { 'Idempotency-Key': randomUUID() },
  );
  const p2 = s2.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enr2, availability_id: av2, starts_at: '2026-10-27T10:00:00.000Z' },
    { 'Idempotency-Key': randomUUID() },
  );

  // Wait briefly so both requests arrive at the advisory lock barrier before releasing
  await new Promise((resolve) => setTimeout(resolve, 150));
  await barrier.query('COMMIT');
  barrier.release();

  const [r1, r2] = await Promise.all([p1, p2]);
  const statuses = [r1.status, r2.status].sort((x, y) => x - y);
  assert.deepEqual(
    statuses,
    [201, 409],
    `Expected exactly one 201 and one 409, got r1=${r1.status} (${JSON.stringify(r1.body)}) r2=${r2.status} (${JSON.stringify(r2.body)})`,
  );

  // Confirm DB has strictly 1 lesson for this teacher on that day
  const countRow = (
    await ctx.fixtures.query<{ n: number }>(
      `SELECT COUNT(*)::int AS n FROM lesson_details WHERE teacher_id = $1 AND status <> 'cancelled'`,
      [teacher.id],
    )
  ).rows[0];
  assert.equal(countRow?.n, 1);
});

test('M-P2-02 (BS-18): GET /lesson-slots enforces enrollment course duration & DB trigger blocks self-booking', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const dualUser = await ctx.actor('student');
  await ctx.fixtures.query("INSERT INTO user_roles(user_id, role) VALUES($1, 'teacher')", [
    dualUser.id,
  ]);
  await ctx.fixtures.query(
    'INSERT INTO teacher_profiles(user_id, is_listed_publicly) VALUES($1, TRUE)',
    [dualUser.id],
  );
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [teacher.id],
  );

  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(dualUser);

  const { enrollmentId } = await setupEnrolledStudent({
    adminClient: a,
    studentId: dualUser.id,
    mentorId: teacher.id,
    durationMinutes: 60,
  });

  await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T08:00:00.000Z',
    ends_at: '2026-10-25T11:00:00.000Z',
  });

  // Passing mismatched duration_minutes=30 for a 60m enrollment MUST fail 422 INVALID_LESSON_DURATION
  const mismatchSlots = await s.request(
    'GET',
    `/api/v1/lesson-slots?teacher_id=${teacher.id}&enrollment_id=${enrollmentId}&duration_minutes=30&from=2026-10-25T08:00:00.000Z&to=2026-10-25T11:00:00.000Z`,
  );
  assert.equal(mismatchSlots.status, 422, JSON.stringify(mismatchSlots.body));
  assert.equal(objectBody(mismatchSlots.body).code, 'INVALID_LESSON_DURATION');

  // Matching duration_minutes=60 succeeds
  const matchSlots = await s.request(
    'GET',
    `/api/v1/lesson-slots?teacher_id=${teacher.id}&enrollment_id=${enrollmentId}&duration_minutes=60&from=2026-10-25T08:00:00.000Z&to=2026-10-25T11:00:00.000Z`,
  );
  assert.equal(matchSlots.status, 200);
  assert.equal((matchSlots.body as unknown[]).length, 3);

  // DB defense-in-depth: direct SQL INSERT where avail_teacher === enrollment.student_id MUST fail with 23514
  const selfAvailId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at) VALUES($1, $2, $3, $4)`,
    [selfAvailId, dualUser.id, '2026-10-28T08:00:00.000Z', '2026-10-28T10:00:00.000Z'],
  );
  await assert.rejects(
    ctx.fixtures.query(
      `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, duration_minutes)
       VALUES($1, $2, $3, $4, 60)`,
      [randomUUID(), enrollmentId, selfAvailId, '2026-10-28T08:00:00.000Z'],
    ),
    (err: unknown) =>
      typeof err === 'object' &&
      err !== null &&
      (err as { code?: string }).code === '23514' &&
      /student and teacher cannot match/i.test(String((err as { message?: string }).message)),
  );
});
