import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import { MeetingLinkService } from '../../apps/api/src/modules/scheduling/meeting-link.service';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

const MEET_REGEX = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;

async function setupPaidFlexibleEnrollment(
  ctx: Awaited<ReturnType<typeof testApp>>,
  adminClient: Awaited<ReturnType<Awaited<ReturnType<typeof testApp>>['client']>>,
  studentId: string,
  mentorId: string,
  units = 10,
) {
  const courseRes = await adminClient.request('POST', '/api/v1/courses', {
    code: 'AGM-' + randomUUID().slice(0, 8),
    title: 'Auto Google Meet Course',
    package_units: units,
    price_vnd: units * 200000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = valueId(courseRes.body);

  const enrollRes = await adminClient.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: studentId, mentor_id: mentorId, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollRes.status, 201, JSON.stringify(enrollRes.body));
  const enrollmentId = valueId(enrollRes.body);

  const payRes = await adminClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: units * 200000,
      credit_units: units,
      method: 'cash',
      reference: 'AGM-' + randomUUID().slice(0, 8),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201, JSON.stringify(payRes.body));
  const payId = valueId(payRes.body);

  const confirmRes = await adminClient.request(
    'POST',
    `/api/v1/payment-records/${payId}/confirmations`,
    { version: valueVersion(payRes.body), reason: 'Confirmed' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmRes.status, 200, JSON.stringify(confirmRes.body));
  return enrollmentId;
}

test('google_meet_sandbox auto-generates unique Meet links per lesson while enforcing teacher & student conflict checks and first-purchase flow', async (t) => {
  const ctx = await testApp(process.env, { MEETING_LINK_PROVIDER: 'google_meet_sandbox' });
  t.after(() => ctx.close());
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');

  const admin = await ctx.actor('admin');
  const studentA = await ctx.actor('student');
  const studentB = await ctx.actor('student');
  const teacher1 = await ctx.actor('teacher');
  const teacher2 = await ctx.actor('teacher');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = ANY($1::uuid[])',
    [[teacher1.id, teacher2.id]],
  );

  const a = await ctx.client(admin);
  const sA = await ctx.client(studentA);
  const sB = await ctx.client(studentB);
  const t1 = await ctx.client(teacher1);
  const t2 = await ctx.client(teacher2);

  const enrollmentA = await setupPaidFlexibleEnrollment(ctx, a, studentA.id, teacher1.id, 10);
  const enrollmentB = await setupPaidFlexibleEnrollment(ctx, a, studentB.id, teacher1.id, 10);

  const availT1W1 = await t1.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher1.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T13:00:00Z',
  });
  assert.equal(availT1W1.status, 201, JSON.stringify(availT1W1.body));
  const availT1W1Id = valueId(availT1W1.body);

  const availT1W2 = await t1.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher1.id,
    starts_at: '2026-11-01T10:00:00Z',
    ends_at: '2026-11-01T12:00:00Z',
  });
  assert.equal(availT1W2.status, 201, JSON.stringify(availT1W2.body));
  const availT1W2Id = valueId(availT1W2.body);

  const availT2 = await t2.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher2.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T12:00:00Z',
  });
  assert.equal(availT2.status, 201, JSON.stringify(availT2.body));
  const availT2Id = valueId(availT2.body);

  // 1. Single booking with teacher1 (default_meeting_url=null) auto-creates a Meet link
  const singleRes = await sA.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentA,
      availability_id: availT1W1Id,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(singleRes.status, 201, JSON.stringify(singleRes.body));
  const singleLesson = objectBody(singleRes.body);
  assert.equal(typeof singleLesson.meeting_url, 'string');
  assert.match(String(singleLesson.meeting_url), MEET_REGEX);

  // 2. Teacher conflict check still rejects Student B booking exact overlapping slot
  const teacherConflict = await sB.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentB,
      availability_id: availT1W1Id,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(teacherConflict.status, 409, JSON.stringify(teacherConflict.body));
  assert.equal(objectBody(teacherConflict.body).code, 'SLOT_CONFLICT');

  // 3. Student conflict check still rejects Student A double-booking with teacher2 at 08:00Z
  const studentConflict = await sA.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentA,
      availability_id: availT2Id,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(studentConflict.status, 409, JSON.stringify(studentConflict.body));
  assert.equal(objectBody(studentConflict.body).code, 'SLOT_CONFLICT');

  // 4. 2-week series auto-generates distinct Meet links per lesson
  const seriesRes = await sA.request(
    'POST',
    '/api/v1/lesson-series',
    {
      enrollment_id: enrollmentA,
      teacher_id: teacher1.id,
      anchor_starts_at: '2026-10-25T10:00:00Z',
      weeks_requested: 2,
      items: [
        { week_index: 1, availability_id: availT1W1Id, starts_at: '2026-10-25T10:00:00Z' },
        { week_index: 2, availability_id: availT1W2Id, starts_at: '2026-11-01T10:00:00Z' },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(seriesRes.status, 201, JSON.stringify(seriesRes.body));
  const seriesLessons = z
    .object({ lessons: z.array(z.record(z.string(), z.unknown())) })
    .parse(seriesRes.body).lessons;
  assert.equal(seriesLessons.length, 2);
  const seriesUrls = seriesLessons.map((item) => String(item.meeting_url));
  for (const url of seriesUrls) assert.match(url, MEET_REGEX);
  assert.notEqual(seriesUrls[0], seriesUrls[1]);

  // 5. Reschedule generates a fresh distinct Meet link
  const reschedRes = await sA.request(
    'POST',
    `/api/v1/lessons/${singleLesson.id}/reschedules`,
    {
      availability_id: availT2Id,
      starts_at: '2026-10-25T09:00:00Z',
      version: singleLesson.version,
      reason: 'Need a different time',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(reschedRes.status, 201, JSON.stringify(reschedRes.body));
  const reschedUrl = String(objectBody(reschedRes.body).meeting_url);
  assert.match(reschedUrl, MEET_REGEX);
  assert.notEqual(reschedUrl, singleLesson.meeting_url);

  // 6. First-purchase flow does not require manual teacher default_meeting_url when auto-provisioning is active
  const firstCourseId = randomUUID();
  await ctx.fixtures.query(
    'INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,4,800000)',
    [firstCourseId, firstCourseId, 'Pilot Auto Meet'],
  );
  ctx.config.env.FIRST_PURCHASE_COURSE_ID = firstCourseId;
  const freshStudent = await ctx.actor('student');
  await ctx.fixtures.query(
    `INSERT INTO admission_requests(id,kind,display_name,email,motivation,availability,
       request_key,request_hash,status,user_id,reviewed_by,reviewed_at)
     VALUES($1,'student','Pilot Auto Learner',$2,'Work','Evenings',$3,$4,'accepted',$5,$6,CURRENT_TIMESTAMP)`,
    [
      randomUUID(),
      freshStudent.email,
      randomUUID(),
      randomUUID().replaceAll('-', '').repeat(2),
      freshStudent.id,
      admin.id,
    ],
  );
  const fsClient = await ctx.client(freshStudent);
  const teacherListRes = await fsClient.request(
    'GET',
    '/api/v1/teachers?first_purchase=true&limit=100',
  );
  assert.equal(teacherListRes.status, 200);
  const listedTeachers = (teacherListRes.body as { items: Array<{ id: string }> }).items;
  assert.ok(listedTeachers.some((item) => item.id === teacher1.id));
  const reqRes = await fsClient.request(
    'POST',
    '/api/v1/student/enrollment-request',
    { course_id: firstCourseId, mentor_id: teacher1.id },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(reqRes.status, 201, JSON.stringify(reqRes.body));
});

test('google_calendar provisions Meet link atomically without orphan events on conflict or replay and cleans up on reschedule/cancel', async (t) => {
  const ctx = await testApp(process.env, {
    MEETING_LINK_PROVIDER: 'google_calendar',
    GOOGLE_CALENDAR_CLIENT_ID: 'client-id-test',
    GOOGLE_CALENDAR_CLIENT_SECRET: 'client-secret-test',
    GOOGLE_CALENDAR_REFRESH_TOKEN: 'refresh-token-test',
    GOOGLE_CALENDAR_ID: 'primary',
  });
  t.after(() => ctx.close());
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');

  const meetingService = ctx.app.get(MeetingLinkService);
  let createCalls = 0;
  const deletedEventIds: string[] = [];
  let failCreateWith503 = false;

  meetingService.setFetchForTesting(async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({ access_token: 'mock-access-token', expires_in: 3600 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (
      url ===
        'https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1' &&
      init?.method === 'POST'
    ) {
      if (failCreateWith503) {
        return new Response('Service Unavailable', { status: 503 });
      }
      createCalls += 1;
      return new Response(
        JSON.stringify({
          id: `evt-${createCalls}`,
          hangoutLink: `https://meet.google.com/gcal-live-${String(createCalls).padStart(3, 'a')}`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (
      url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events/') &&
      init?.method === 'DELETE'
    ) {
      const eventId = url.split('/').pop() ?? '';
      deletedEventIds.push(eventId);
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch URL: ${init?.method ?? 'GET'} ${url}`);
  });

  const admin = await ctx.actor('admin');
  const studentA = await ctx.actor('student');
  const studentB = await ctx.actor('student');
  const teacher = await ctx.actor('teacher');

  const a = await ctx.client(admin);
  const sA = await ctx.client(studentA);
  const sB = await ctx.client(studentB);
  const tClient = await ctx.client(teacher);

  const enrollmentA = await setupPaidFlexibleEnrollment(ctx, a, studentA.id, teacher.id, 10);
  const enrollmentB = await setupPaidFlexibleEnrollment(ctx, a, studentB.id, teacher.id, 10);

  const availRes = await tClient.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T13:00:00Z',
  });
  assert.equal(availRes.status, 201, JSON.stringify(availRes.body));
  const availId = valueId(availRes.body);

  // 1. Booking calls Google Calendar once and saves URL + event ID
  const idemKey = randomUUID();
  const bookRes = await sA.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentA,
      availability_id: availId,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': idemKey },
  );
  assert.equal(bookRes.status, 201, JSON.stringify(bookRes.body));
  const lesson1 = objectBody(bookRes.body);
  assert.equal(lesson1.meeting_url, 'https://meet.google.com/gcal-live-aa1');
  assert.equal(createCalls, 1);

  const dbRow1 = (
    await ctx.fixtures.query<{ meeting_provider_event_id: string | null }>(
      'SELECT meeting_provider_event_id FROM lessons WHERE id=$1',
      [lesson1.id],
    )
  ).rows[0];
  assert.equal(dbRow1?.meeting_provider_event_id, 'evt-1');

  // 2. Idempotency replay returns same URL and does NOT call Google Calendar again
  const replayRes = await sA.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentA,
      availability_id: availId,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': idemKey },
  );
  assert.equal(replayRes.status, 201);
  assert.equal(objectBody(replayRes.body).meeting_url, 'https://meet.google.com/gcal-live-aa1');
  assert.equal(createCalls, 1);

  // 3. Conflicting booking gets 409 and creates 0 orphan Google Calendar events
  const conflictRes = await sB.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentB,
      availability_id: availId,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(conflictRes.status, 409);
  assert.equal(objectBody(conflictRes.body).code, 'SLOT_CONFLICT');
  assert.equal(createCalls, 1);

  // 4. Reschedule deletes evt-1 and provisions evt-2
  const reschedRes = await sA.request(
    'POST',
    `/api/v1/lessons/${lesson1.id}/reschedules`,
    {
      availability_id: availId,
      starts_at: '2026-10-25T09:00:00Z',
      version: lesson1.version,
      reason: 'Move 1 hour later',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(reschedRes.status, 201, JSON.stringify(reschedRes.body));
  const lesson2 = objectBody(reschedRes.body);
  assert.equal(lesson2.meeting_url, 'https://meet.google.com/gcal-live-aa2');
  assert.deepEqual(deletedEventIds, ['evt-1']);

  // 5. Cancel deletes evt-2
  const cancelRes = await sA.request(
    'POST',
    `/api/v1/lessons/${lesson2.id}/cancellations`,
    {
      version: lesson2.version,
      reason: 'Sick day',
      accept_late_charge: false,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cancelRes.status, 200, JSON.stringify(cancelRes.body));
  assert.deepEqual(deletedEventIds, ['evt-1', 'evt-2']);

  // 6. Graceful fallback on Google Calendar 503 preserves booking creation
  failCreateWith503 = true;
  const fallbackRes = await sB.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentB,
      availability_id: availId,
      starts_at: '2026-10-25T10:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(fallbackRes.status, 201, JSON.stringify(fallbackRes.body));
  assert.equal(objectBody(fallbackRes.body).meeting_url, null);
});
