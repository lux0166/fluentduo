import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { testApp, objectBody, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

async function setupEnrollment(params: {
  adminClient: Awaited<ReturnType<typeof ctx.client>>;
  studentId: string;
  mentorId: string;
  units?: number;
}) {
  const units = params.units ?? 4;
  const suffix = randomUUID().slice(0, 8);
  const courseRes = await params.adminClient.request('POST', '/api/v1/courses', {
    code: `S1P0-${suffix}`,
    title: 'Sprint 1 P0 Features Course',
    package_units: units,
    price_vnd: units * 300_000,
    onboarding_policy: 'flexible',
    lesson_duration_minutes: 60,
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
      reference: `S1P0-PAY-${suffix}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const confirmRes = await params.adminClient.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: 1, reason: 'Confirm test payment' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmRes.status, 200);

  return { courseId, enrollmentId };
}

test('P0 Gap 2.3: GET /api/v1/public/teachers/:id/availability-preview returns anonymized 7-14d slots for approved+listed teachers without auth', async () => {
  ctx.clock.instant = new Date('2026-10-01T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacherPublic = await ctx.actor('teacher');
  const teacherUnlisted = await ctx.actor('teacher');
  const teacherPending = await ctx.actor('teacher');
  const student = await ctx.actor('student');

  await ctx.fixtures.query(
    `UPDATE teacher_profiles SET is_listed_publicly = TRUE, profile_review_status = 'approved', timezone = 'Asia/Ho_Chi_Minh' WHERE user_id = $1`,
    [teacherPublic.id],
  );
  await ctx.fixtures.query(
    `UPDATE teacher_profiles SET is_listed_publicly = FALSE, profile_review_status = 'approved' WHERE user_id = $1`,
    [teacherUnlisted.id],
  );
  await ctx.fixtures.query(
    `UPDATE teacher_profiles SET is_listed_publicly = TRUE, profile_review_status = 'pending_review' WHERE user_id = $1`,
    [teacherPending.id],
  );

  const a = await ctx.client(admin);
  const tPub = await ctx.client(teacherPublic);
  const tUnl = await ctx.client(teacherUnlisted);
  const tPen = await ctx.client(teacherPending);
  const s = await ctx.client(student);

  const { enrollmentId } = await setupEnrollment({
    adminClient: a,
    studentId: student.id,
    mentorId: teacherPublic.id,
  });

  // Open 2 windows for public teacher: day +2 (2h, with 1h booked) and day +10 (1h)
  const av1 = valueId(
    (
      await tPub.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacherPublic.id,
        starts_at: '2026-10-03T08:00:00.000Z',
        ends_at: '2026-10-03T10:00:00.000Z',
      })
    ).body,
  );
  await tPub.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherPublic.id,
    starts_at: '2026-10-11T08:00:00.000Z',
    ends_at: '2026-10-11T09:00:00.000Z',
  });
  await tUnl.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherUnlisted.id,
    starts_at: '2026-10-03T08:00:00.000Z',
    ends_at: '2026-10-03T10:00:00.000Z',
  });
  await tPen.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherPending.id,
    starts_at: '2026-10-03T08:00:00.000Z',
    ends_at: '2026-10-03T10:00:00.000Z',
  });

  // Book 08:00-09:00 on Oct 3 so only 09:00-10:00 remains on Oct 3
  const bookRes = await s.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enrollmentId, availability_id: av1, starts_at: '2026-10-03T08:00:00.000Z' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(bookRes.status, 201);

  // Unauthenticated fetch for 7-day preview -> only Oct 3 09:00-10:00 (not Oct 11!)
  const pub7Res = await fetch(
    `${ctx.base}/api/v1/public/teachers/${teacherPublic.id}/availability-preview`,
  );
  assert.equal(pub7Res.status, 200, await pub7Res.clone().text());
  const pub7 = objectBody(await pub7Res.json());
  assert.equal(pub7.teacher_id, teacherPublic.id);
  assert.equal(pub7.timezone, 'Asia/Ho_Chi_Minh');
  const slots7 = pub7.slots as Array<Record<string, unknown>>;
  assert.equal(slots7.length, 1);
  const firstSlot7 = slots7[0];
  assert.ok(firstSlot7);
  assert.equal(firstSlot7.starts_at, '2026-10-03T09:00:00.000Z');
  assert.equal(firstSlot7.ends_at, '2026-10-03T10:00:00.000Z');
  assert.deepEqual(Object.keys(firstSlot7).sort(), ['ends_at', 'starts_at']);

  // 14-day preview includes both Oct 3 09:00 and Oct 11 08:00
  const pub14Res = await fetch(
    `${ctx.base}/api/v1/public/teachers/${teacherPublic.id}/availability-preview?days=14`,
  );
  assert.equal(pub14Res.status, 200);
  const slots14 = objectBody(await pub14Res.json()).slots as Array<{ starts_at: string }>;
  assert.deepEqual(
    slots14.map((x) => x.starts_at),
    ['2026-10-03T09:00:00.000Z', '2026-10-11T08:00:00.000Z'],
  );

  // Unlisted and pending teachers return 404
  const unlRes = await fetch(
    `${ctx.base}/api/v1/public/teachers/${teacherUnlisted.id}/availability-preview`,
  );
  assert.equal(unlRes.status, 404);
  const penRes = await fetch(
    `${ctx.base}/api/v1/public/teachers/${teacherPending.id}/availability-preview`,
  );
  assert.equal(penRes.status, 404);
});

test('P0 Gap 3.3: student subscribable webcal:// .ics feed token, public RFC 5545 feed, and token rotation', async () => {
  ctx.clock.instant = new Date('2026-10-01T00:00:00.000Z');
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

  const { enrollmentId } = await setupEnrollment({
    adminClient: a,
    studentId: student.id,
    mentorId: teacher.id,
  });

  // Teacher cannot request student calendar feed token -> 403
  assert.equal((await t.request('GET', '/api/v1/student/calendar-feed-token')).status, 403);
  assert.equal(
    (await t.request('POST', '/api/v1/student/calendar-feed-token/rotate', {})).status,
    403,
  );

  // Book 2 lessons, cancel 1
  const avId = valueId(
    (
      await t.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: teacher.id,
        starts_at: '2026-10-05T08:00:00.000Z',
        ends_at: '2026-10-05T11:00:00.000Z',
      })
    ).body,
  );
  const l1Id = valueId(
    (
      await s.request(
        'POST',
        '/api/v1/lessons',
        {
          enrollment_id: enrollmentId,
          availability_id: avId,
          starts_at: '2026-10-05T08:00:00.000Z',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  const l2Id = valueId(
    (
      await s.request(
        'POST',
        '/api/v1/lessons',
        {
          enrollment_id: enrollmentId,
          availability_id: avId,
          starts_at: '2026-10-05T09:00:00.000Z',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  await s.request(
    'POST',
    `/api/v1/lessons/${l2Id}/cancellations`,
    { reason: 'Cancel second lesson', version: 1, accept_late_charge: false },
    { 'Idempotency-Key': randomUUID() },
  );

  // Student fetches stable token twice
  const tok1Res = await s.request('GET', '/api/v1/student/calendar-feed-token');
  assert.equal(tok1Res.status, 200, JSON.stringify(tok1Res.body));
  const tok1Body = objectBody(tok1Res.body);
  const token1 = String(tok1Body.token);
  assert.ok(token1.length >= 24);
  assert.ok(String(tok1Body.webcal_url).startsWith('webcal://'));
  assert.ok(String(tok1Body.feed_url).endsWith(`/api/v1/public/calendar-feed/${token1}.ics`));

  const tok1Again = await s.request('GET', '/api/v1/student/calendar-feed-token');
  assert.equal(objectBody(tok1Again.body).token, token1);

  // Public unauthenticated fetch of .ics feed returns RFC 5545 text/calendar with L1 and WITHOUT cancelled L2
  const icsRes = await fetch(`${ctx.base}/api/v1/public/calendar-feed/${token1}.ics`);
  assert.equal(icsRes.status, 200);
  assert.match(icsRes.headers.get('content-type') ?? '', /^text\/calendar/i);
  const icsText = await icsRes.text();
  assert.match(icsText, /BEGIN:VCALENDAR/);
  assert.match(icsText, /VERSION:2\.0/);
  assert.match(icsText, new RegExp(`UID:lesson-${l1Id}@fluentduo\\.local`));
  assert.equal(icsText.includes(`UID:lesson-${l2Id}@fluentduo.local`), false);

  // Rotate token -> old token immediately returns 404, new token returns 200
  const rotRes = await s.request('POST', '/api/v1/student/calendar-feed-token/rotate', {});
  assert.equal(rotRes.status, 200, JSON.stringify(rotRes.body));
  const token2 = String(objectBody(rotRes.body).token);
  assert.notEqual(token2, token1);

  const oldFeed = await fetch(`${ctx.base}/api/v1/public/calendar-feed/${token1}.ics`);
  assert.equal(oldFeed.status, 404);

  const newFeed = await fetch(`${ctx.base}/api/v1/public/calendar-feed/${token2}.ics`);
  assert.equal(newFeed.status, 200);

  const bogusFeed = await fetch(`${ctx.base}/api/v1/public/calendar-feed/nonexistent-token.ics`);
  assert.equal(bogusFeed.status, 404);
});

test('P0 Gap 8.3: structured teacher handoff notes accessible to current mentor, previous mentor, substitute teacher and admin; blocked for others', async () => {
  ctx.clock.instant = new Date('2026-10-01T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const mentorA = await ctx.actor('teacher');
  const mentorB = await ctx.actor('teacher');
  const subTeacher = await ctx.actor('teacher');
  const unrelatedTeacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const unrelatedStudent = await ctx.actor('student');

  await ctx.fixtures.query(
    `UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = ANY($1::uuid[])`,
    [[mentorA.id, mentorB.id, subTeacher.id, unrelatedTeacher.id]],
  );

  const a = await ctx.client(admin);
  const tA = await ctx.client(mentorA);
  const tB = await ctx.client(mentorB);
  const tSub = await ctx.client(subTeacher);
  const tUnrel = await ctx.client(unrelatedTeacher);
  const s = await ctx.client(student);
  const sUnrel = await ctx.client(unrelatedStudent);

  const { enrollmentId } = await setupEnrollment({
    adminClient: a,
    studentId: student.id,
    mentorId: mentorA.id,
  });

  // Change mentor from mentorA -> mentorB so mentorA becomes previous_mentor_id
  const chReq = await s.request(
    'POST',
    `/api/v1/enrollments/${enrollmentId}/change-requests`,
    { kind: 'change_mentor', requested_mentor_id: mentorB.id, reason: 'Schedule match' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(chReq.status, 201);
  const chApprove = await a.request(
    'POST',
    `/api/v1/admin/enrollment-change-requests/${valueId(chReq.body)}/review`,
    { action: 'approve', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(chApprove.status, 200);

  // Book lesson with mentorB and approve subTeacher as substitute
  const avB = valueId(
    (
      await tB.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: mentorB.id,
        starts_at: '2026-10-05T08:00:00.000Z',
        ends_at: '2026-10-05T10:00:00.000Z',
      })
    ).body,
  );
  const lessonId = valueId(
    (
      await s.request(
        'POST',
        '/api/v1/lessons',
        {
          enrollment_id: enrollmentId,
          availability_id: avB,
          starts_at: '2026-10-05T08:00:00.000Z',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  const subReq = await tB.request(
    'POST',
    `/api/v1/lessons/${lessonId}/substitute-requests`,
    { reason: 'Conference' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(subReq.status, 201);
  assert.equal(
    (
      await tSub.request(
        'POST',
        `/api/v1/substitute-requests/${valueId(subReq.body)}/claim`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await a.request(
        'POST',
        `/api/v1/admin/substitute-requests/${valueId(subReq.body)}/approve`,
        { version: 2 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  // 1) Previous mentor (mentorA) creates structured handoff note
  const createNoteA = await tA.request(
    'POST',
    `/api/v1/enrollments/${enrollmentId}/handoff-notes`,
    {
      handoff_kind: 'mentor_change',
      to_teacher_id: mentorB.id,
      summary: 'Student reached strong B1 fluency; ready for IELTS Part 2 cue cards.',
      learner_profile: 'Visual learner, prefers structured examples before free speaking',
      strengths: 'Natural pronunciation and strong topic vocabulary',
      recurring_errors: 'Past simple vs present perfect tense switching',
      curriculum_position: 'Module 2 Lesson 4 completed',
      next_lesson_recommendations: 'Focus 15m on timed Part 2 monologues with follow-up drills',
      preferred_topics: 'Technology, product design, travel',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(createNoteA.status, 201, JSON.stringify(createNoteA.body));
  const noteA = objectBody(createNoteA.body);
  assert.equal(noteA.author_id, mentorA.id);
  assert.equal(noteA.handoff_kind, 'mentor_change');

  // 2) Substitute teacher can create substitute handoff note
  const createNoteSub = await tSub.request(
    'POST',
    `/api/v1/enrollments/${enrollmentId}/handoff-notes`,
    {
      handoff_kind: 'substitute',
      to_teacher_id: mentorB.id,
      summary: 'Covered Part 2 cue card on technology; student scored 6.5 band equivalent.',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(createNoteSub.status, 201, JSON.stringify(createNoteSub.body));

  // 3) Current mentor (mentorB), previous mentor (mentorA), substitute (subTeacher), and admin can ALL list notes
  for (const [label, client] of [
    ['current mentor', tB],
    ['previous mentor', tA],
    ['substitute teacher', tSub],
    ['admin', a],
  ] as const) {
    const listRes = await client.request(
      'GET',
      `/api/v1/enrollments/${enrollmentId}/handoff-notes`,
    );
    assert.equal(
      listRes.status,
      200,
      `${label} must read handoff notes: ${JSON.stringify(listRes.body)}`,
    );
    const items = objectBody(listRes.body).items as Array<Record<string, unknown>>;
    assert.equal(items.length, 2, `${label} should see both handoff notes`);
  }

  // 4) Unrelated teacher, student, and unrelated student are ALL blocked (403/404) on GET and POST
  for (const [label, client] of [
    ['unrelated teacher', tUnrel],
    ['student', s],
    ['unrelated student', sUnrel],
  ] as const) {
    const getBlocked = await client.request(
      'GET',
      `/api/v1/enrollments/${enrollmentId}/handoff-notes`,
    );
    assert.ok(
      getBlocked.status === 403 || getBlocked.status === 404,
      `${label} GET must be blocked, got ${getBlocked.status}`,
    );
    const postBlocked = await client.request(
      'POST',
      `/api/v1/enrollments/${enrollmentId}/handoff-notes`,
      { handoff_kind: 'general', summary: 'Should be rejected' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.ok(
      postBlocked.status === 403 || postBlocked.status === 404,
      `${label} POST must be blocked, got ${postBlocked.status}`,
    );
  }
});
