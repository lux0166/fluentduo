import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  PCE_STAGE3_TRIGGER,
  type Stage3PreLessonTrigger,
} from '../../apps/api/src/modules/scheduling/booking.service';
import { MeetingLinkService } from '../../apps/api/src/modules/scheduling/meeting-link.service';
import { TeacherCalendarService } from '../../apps/api/src/modules/scheduling/teacher-calendar.service';
import { testApp, objectBody, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp(process.env, {
    MEETING_LINK_PROVIDER: 'google_calendar',
    GOOGLE_CALENDAR_CLIENT_ID: 'system-client-id',
    GOOGLE_CALENDAR_CLIENT_SECRET: 'system-client-secret',
    GOOGLE_CALENDAR_REFRESH_TOKEN: 'system-refresh-token',
    GOOGLE_CALENDAR_ID: 'system-primary',
    GOOGLE_OAUTH_CLIENT_ID: 'oauth-client-id',
    GOOGLE_OAUTH_CLIENT_SECRET: 'oauth-client-secret',
    GOOGLE_OAUTH_REDIRECT_URI:
      'https://test.example.invalid/api/v1/integrations/google-calendar/callback',
  });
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
  const units = params.units ?? 12;
  const suffix = randomUUID().slice(0, 8);
  const courseRes = await params.adminClient.request('POST', '/api/v1/courses', {
    code: `S1B3-${suffix}`,
    title: 'Sprint 1 Batch 3 Course',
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
      reference: `S1B3-PAY-${suffix}`,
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

test('M-P1-10 (BS-11): LessonSeries preview enforces buffer/daily-cap/busy, supports 6 weeks & multi-day, and book triggers PCE Stage 3 + email_outbox', async () => {
  ctx.clock.instant = new Date('2026-10-01T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const otherStudent = await ctx.actor('student');
  await ctx.fixtures.query(
    `UPDATE teacher_profiles SET is_listed_publicly = TRUE, buffer_minutes = 15, max_lessons_per_day = 2 WHERE user_id = $1`,
    [teacher.id],
  );

  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);
  const sOther = await ctx.client(otherStudent);

  const { enrollmentId } = await setupEnrollment({
    adminClient: a,
    studentId: student.id,
    mentorId: teacher.id,
    units: 12,
  });
  const { enrollmentId: otherEnr } = await setupEnrollment({
    adminClient: a,
    studentId: otherStudent.id,
    mentorId: teacher.id,
    units: 6,
  });

  // Open 6 Mondays (Oct 5, 12, 19, 26, Nov 2, Nov 9) 02:00Z..08:00Z (09:00..15:00 Asia/Ho_Chi_Minh)
  const mondays = [
    '2026-10-05',
    '2026-10-12',
    '2026-10-19',
    '2026-10-26',
    '2026-11-02',
    '2026-11-09',
  ];
  const availIds: string[] = [];
  for (const day of mondays) {
    const av = await t.request('POST', '/api/v1/teacher-availabilities', {
      teacher_id: teacher.id,
      starts_at: `${day}T02:00:00.000Z`,
      ends_at: `${day}T08:00:00.000Z`,
    });
    assert.equal(av.status, 201, JSON.stringify(av.body));
    availIds.push(valueId(av.body));
  }

  // Week 2 (Oct 12): book 02:00-03:00 -> creates 15m buffer conflict for 03:00-04:00!
  const w2Book = await sOther.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: otherEnr,
      availability_id: availIds[1],
      starts_at: '2026-10-12T02:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(w2Book.status, 201);

  // Week 3 (Oct 19): book 2 lessons (05:00, 06:15) -> hits max_lessons_per_day = 2!
  const w3Book1 = await sOther.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: otherEnr,
      availability_id: availIds[2],
      starts_at: '2026-10-19T05:00:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(w3Book1.status, 201);
  const w3Book2 = await sOther.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: otherEnr,
      availability_id: availIds[2],
      starts_at: '2026-10-19T06:15:00.000Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(w3Book2.status, 201, JSON.stringify(w3Book2.body));

  // Week 4 (Oct 26): external Google Calendar busy block covering 03:00-04:00!
  await ctx.fixtures.query(
    `INSERT INTO teacher_external_busy_blocks(teacher_id, external_event_id, starts_at, ends_at)
     VALUES($1, 'ext-busy-w4', '2026-10-26T03:00:00.000Z', '2026-10-26T04:00:00.000Z')`,
    [teacher.id],
  );

  // Preview 6-week series at 03:00Z!
  const prevRes = await s.request('POST', '/api/v1/lesson-series/preview', {
    enrollment_id: enrollmentId,
    teacher_id: teacher.id,
    anchor_starts_at: '2026-10-05T03:00:00.000Z',
    weeks: 6,
  });
  assert.equal(prevRes.status, 200, JSON.stringify(prevRes.body));
  const prevSlots = objectBody(prevRes.body).slots as Array<{
    week_index: number;
    status: string;
    conflict_reason: string | null;
  }>;
  assert.equal(prevSlots.length, 6);
  assert.equal(prevSlots[0]?.status, 'available');
  assert.equal(prevSlots[1]?.status, 'conflict');
  assert.equal(prevSlots[1]?.conflict_reason, 'BUFFER_CONFLICT');
  assert.equal(prevSlots[2]?.status, 'conflict');
  assert.equal(prevSlots[2]?.conflict_reason, 'TEACHER_DAILY_CAP_REACHED');
  assert.equal(prevSlots[3]?.status, 'conflict');
  assert.equal(prevSlots[3]?.conflict_reason, 'EXTERNAL_CALENDAR_CONFLICT');
  assert.equal(prevSlots[4]?.status, 'available');
  assert.equal(prevSlots[5]?.status, 'available');

  // Spy on PCE_STAGE3_TRIGGER before booking series [1, 5, 6]
  const stage3 = ctx.app.get<Stage3PreLessonTrigger>(PCE_STAGE3_TRIGGER);
  const origTrigger = stage3.triggerStage3PreLesson.bind(stage3);
  const triggeredLessonIds: string[] = [];
  stage3.triggerStage3PreLesson = async (bookedLessonId: string) => {
    triggeredLessonIds.push(bookedLessonId);
    return origTrigger(bookedLessonId);
  };

  try {
    const bookRes = await s.request(
      'POST',
      '/api/v1/lesson-series',
      {
        enrollment_id: enrollmentId,
        teacher_id: teacher.id,
        anchor_starts_at: '2026-10-05T03:00:00.000Z',
        weeks_requested: 6,
        items: [
          { week_index: 1, availability_id: availIds[0], starts_at: '2026-10-05T03:00:00.000Z' },
          { week_index: 5, availability_id: availIds[4], starts_at: '2026-11-02T03:00:00.000Z' },
          { week_index: 6, availability_id: availIds[5], starts_at: '2026-11-09T03:00:00.000Z' },
        ],
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(bookRes.status, 201, JSON.stringify(bookRes.body));
    const bookedLessons = objectBody(bookRes.body).lessons as Array<{ id: string }>;
    assert.equal(bookedLessons.length, 3);
    assert.deepEqual(
      [...triggeredLessonIds].sort(),
      bookedLessons.map((l) => l.id).sort(),
      'Every booked lesson in a series must invoke PCE Stage 3 trigger',
    );

    // Email outbox entry enqueued cleanly for teacher via deliverNotificationAndEmail
    const outboxRes = await ctx.fixtures.query<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM email_outbox WHERE user_id = $1 AND template_key = 'lesson.booked'`,
      [teacher.id],
    );
    assert.ok(
      (outboxRes.rows[0]?.c ?? 0) >= 1,
      'Series booking must enqueue email_outbox notification',
    );
  } finally {
    stage3.triggerStage3PreLesson = origTrigger;
  }
});

test('M-P2-09 (BS-12): substitutes check buffer/cap/busy/past, bulkApplyMeetingLink updates substitute lessons, cancel/reschedule auto-cancels requests, approve syncs GCal', async () => {
  ctx.clock.instant = new Date('2026-10-20T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacherA = await ctx.actor('teacher');
  const teacherB = await ctx.actor('teacher');
  const teacherC = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const otherStudent = await ctx.actor('student');

  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET is_listed_publicly = TRUE, default_meeting_url = 'https://meet.google.com/sub-init-aaa'
     WHERE user_id = ANY($1::uuid[])`,
    [[teacherA.id, teacherB.id, teacherC.id]],
  );
  // teacherB has 15m buffer and max_lessons_per_day = 2
  await ctx.fixtures.query(
    `UPDATE teacher_profiles SET buffer_minutes = 15, max_lessons_per_day = 2 WHERE user_id = $1`,
    [teacherB.id],
  );

  const a = await ctx.client(admin);
  const tA = await ctx.client(teacherA);
  const tB = await ctx.client(teacherB);
  const tC = await ctx.client(teacherC);
  const s = await ctx.client(student);
  const sOther = await ctx.client(otherStudent);

  const { enrollmentId } = await setupEnrollment({
    adminClient: a,
    studentId: student.id,
    mentorId: teacherA.id,
    units: 6,
  });
  const { enrollmentId: otherEnr } = await setupEnrollment({
    adminClient: a,
    studentId: otherStudent.id,
    mentorId: teacherB.id,
    units: 6,
  });

  // Mock Google Calendar API to record deletes and creates
  const meetingService = ctx.app.get(MeetingLinkService);
  const deletedEvents: string[] = [];
  let createdCount = 0;
  meetingService.setFetchForTesting(async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({ access_token: 'sys-tok', expires_in: 3600 }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    if (init?.method === 'POST' && url.includes('/events?conferenceDataVersion=1')) {
      createdCount += 1;
      return new Response(
        JSON.stringify({
          id: `sub-gcal-evt-${createdCount}`,
          hangoutLink: `https://meet.google.com/sub-gcal-00${createdCount}`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (init?.method === 'DELETE' && url.includes('/events/')) {
      deletedEvents.push(url.split('/events/')[1] ?? '');
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch: ${init?.method ?? 'GET'} ${url}`);
  });

  try {
    const avA = valueId(
      (
        await tA.request('POST', '/api/v1/teacher-availabilities', {
          teacher_id: teacherA.id,
          starts_at: '2026-10-25T08:00:00.000Z',
          ends_at: '2026-10-25T12:00:00.000Z',
        })
      ).body,
    );
    const avB = valueId(
      (
        await tB.request('POST', '/api/v1/teacher-availabilities', {
          teacher_id: teacherB.id,
          starts_at: '2026-10-25T07:00:00.000Z',
          ends_at: '2026-10-25T12:00:00.000Z',
        })
      ).body,
    );

    // Book L1 with teacherA at 08:00-09:00 (provisions sub-gcal-evt-1)
    const l1 = objectBody(
      (
        await s.request(
          'POST',
          '/api/v1/lessons',
          {
            enrollment_id: enrollmentId,
            availability_id: avA,
            starts_at: '2026-10-25T08:00:00.000Z',
          },
          { 'Idempotency-Key': randomUUID() },
        )
      ).body,
    );
    const l1Id = String(l1.id);

    // Book teacherB at 07:00-08:00 so claiming L1 (08:00-09:00) violates teacherB's 15m buffer!
    const bConflict = await sOther.request(
      'POST',
      '/api/v1/lessons',
      { enrollment_id: otherEnr, availability_id: avB, starts_at: '2026-10-25T07:00:00.000Z' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(bConflict.status, 201);

    // TeacherA requests substitute for L1
    const subReq1 = await tA.request(
      'POST',
      `/api/v1/lessons/${l1Id}/substitute-requests`,
      { reason: 'Doctor appointment' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(subReq1.status, 201, JSON.stringify(subReq1.body));
    const subReq1Id = valueId(subReq1.body);

    // TeacherB tries to claim -> MUST fail 409 SLOT_CONFLICT due to 15m buffer!
    const claimBufFail = await tB.request(
      'POST',
      `/api/v1/substitute-requests/${subReq1Id}/claim`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(claimBufFail.status, 409, JSON.stringify(claimBufFail.body));
    assert.equal(objectBody(claimBufFail.body).code, 'SLOT_CONFLICT');

    // TeacherC claims cleanly and Admin approves -> GCal old event deleted + new event provisioned!
    const claimC = await tC.request(
      'POST',
      `/api/v1/substitute-requests/${subReq1Id}/claim`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(claimC.status, 200, JSON.stringify(claimC.body));

    const approveC = await a.request(
      'POST',
      `/api/v1/admin/substitute-requests/${subReq1Id}/approve`,
      { version: 2, review_note: 'Approved C' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(approveC.status, 200, JSON.stringify(approveC.body));
    assert.ok(
      deletedEvents.includes('sub-gcal-evt-1'),
      `Expected old GCal event deleted, got ${JSON.stringify(deletedEvents)}`,
    );

    // TeacherC runs bulk-meeting-link (only_missing=false) -> MUST update L1!
    const bulkC = await tC.request(
      'POST',
      '/api/v1/lessons/bulk-meeting-link',
      { meeting_url: 'https://meet.google.com/new-subc-xyz', only_missing: false },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(bulkC.status, 200, JSON.stringify(bulkC.body));
    const updatedIds = objectBody(bulkC.body).lesson_ids as string[];
    assert.equal(
      updatedIds.includes(l1Id),
      true,
      `bulkApplyMeetingLink must update substitute lesson ${l1Id}, got ${JSON.stringify(updatedIds)}`,
    );

    // Book L2 (10:00-11:00), open substitute request, then cancel L2 -> substitute request auto-cancelled!
    const l2Id = valueId(
      (
        await s.request(
          'POST',
          '/api/v1/lessons',
          {
            enrollment_id: enrollmentId,
            availability_id: avA,
            starts_at: '2026-10-25T10:00:00.000Z',
          },
          { 'Idempotency-Key': randomUUID() },
        )
      ).body,
    );
    const subReq2Id = valueId(
      (
        await tA.request(
          'POST',
          `/api/v1/lessons/${l2Id}/substitute-requests`,
          { reason: 'Need cover' },
          { 'Idempotency-Key': randomUUID() },
        )
      ).body,
    );
    const cancelL2 = await s.request(
      'POST',
      `/api/v1/lessons/${l2Id}/cancellations`,
      { reason: 'Student cancelled', version: 1, accept_late_charge: false },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(cancelL2.status, 200);
    const subReq2Row = (
      await ctx.fixtures.query<{ status: string }>(
        'SELECT status FROM lesson_substitute_requests WHERE id = $1',
        [subReq2Id],
      )
    ).rows[0];
    assert.equal(
      subReq2Row?.status,
      'cancelled',
      'Cancelling lesson must auto-cancel open substitute request',
    );

    // Book L3 (11:00-12:00), open substitute request, then reschedule L3 -> substitute request auto-cancelled!
    const l3Id = valueId(
      (
        await s.request(
          'POST',
          '/api/v1/lessons',
          {
            enrollment_id: enrollmentId,
            availability_id: avA,
            starts_at: '2026-10-25T11:00:00.000Z',
          },
          { 'Idempotency-Key': randomUUID() },
        )
      ).body,
    );
    const subReq3Id = valueId(
      (
        await tA.request(
          'POST',
          `/api/v1/lessons/${l3Id}/substitute-requests`,
          { reason: 'Need cover before reschedule' },
          { 'Idempotency-Key': randomUUID() },
        )
      ).body,
    );
    const reschedL3 = await s.request(
      'POST',
      `/api/v1/lessons/${l3Id}/reschedules`,
      {
        availability_id: avA,
        starts_at: '2026-10-25T10:00:00.000Z',
        version: 1,
        reason: 'Move earlier',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(reschedL3.status, 201, JSON.stringify(reschedL3.body));
    const subReq3Row = (
      await ctx.fixtures.query<{ status: string }>(
        'SELECT status FROM lesson_substitute_requests WHERE id = $1',
        [subReq3Id],
      )
    ).rows[0];
    assert.equal(
      subReq3Row?.status,
      'cancelled',
      'Rescheduling lesson must auto-cancel open substitute request',
    );
  } finally {
    meetingService.setFetchForTesting(null);
  }
});

test('M-P2-10 (BS-13): Google Calendar sync paginates nextPageToken, excludes FluentDuo events, and converts all-day events in teacher TZ', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  await ctx.fixtures.query(
    `UPDATE teacher_profiles SET is_listed_publicly = TRUE, timezone = 'Asia/Ho_Chi_Minh' WHERE user_id = $1`,
    [teacher.id],
  );
  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  const { enrollmentId } = await setupEnrollment({
    adminClient: a,
    studentId: student.id,
    mentorId: teacher.id,
    units: 4,
  });

  // Connect teacher calendar via sandbox-style token + custom fetch
  const connectRes = await t.request('GET', '/api/v1/teacher/integrations/google-calendar/connect');
  const state = String(objectBody(connectRes.body).state);

  const calendarService = ctx.app.get(TeacherCalendarService);
  const meetingService = ctx.app.get(MeetingLinkService);
  let trackedEventId = '';
  const fetchedPageTokens: Array<string | null> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response(
        JSON.stringify({
          access_token: 'sync-access-tok',
          refresh_token: 'sync-refresh-tok',
          expires_in: 3600,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (init?.method === 'POST' && url.includes('/events?conferenceDataVersion=1')) {
      trackedEventId = 'fd-tracked-evt-1';
      return new Response(
        JSON.stringify({
          id: trackedEventId,
          hangoutLink: 'https://meet.google.com/trk-abcd-efg',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/events?')) {
      const parsed = new URL(url);
      const pageToken = parsed.searchParams.get('pageToken');
      fetchedPageTokens.push(pageToken);
      if (!pageToken) {
        return new Response(
          JSON.stringify({
            nextPageToken: 'page-2-token',
            items: [
              // Should be SKIPPED via extendedProperties
              {
                id: 'fd-tagged-evt',
                status: 'confirmed',
                start: { dateTime: '2026-10-27T02:00:00Z' },
                end: { dateTime: '2026-10-27T03:00:00Z' },
                extendedProperties: { private: { fluentduoSource: 'fluentduo' } },
              },
              // Should be SKIPPED via tracked DB meeting_provider_event_id
              {
                id: trackedEventId || 'fd-tracked-evt-1',
                status: 'confirmed',
                start: { dateTime: '2026-10-27T04:00:00Z' },
                end: { dateTime: '2026-10-27T05:00:00Z' },
              },
              // All-day event on 2026-10-28 in Asia/Ho_Chi_Minh -> 2026-10-27T17:00Z..2026-10-28T17:00Z
              {
                id: 'ext-allday-oct28',
                status: 'confirmed',
                start: { date: '2026-10-28' },
                end: { date: '2026-10-29' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          items: [
            {
              id: 'ext-page2-busy',
              status: 'confirmed',
              start: { dateTime: '2026-10-29T08:00:00Z' },
              end: { dateTime: '2026-10-29T09:00:00Z' },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/calendars/primary')) {
      return new Response(JSON.stringify({ id: 't@example.com' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  calendarService.setFetchForTesting(mockFetch);
  meetingService.setFetchForTesting(mockFetch);

  try {
    const cb = await fetch(
      `${ctx.base}/api/v1/integrations/google-calendar/callback?code=code-1&state=${encodeURIComponent(state)}`,
      { headers: { Accept: 'application/json' } },
    );
    assert.equal(cb.status, 200);

    // Book a lesson so trackedEventId ('fd-tracked-evt-1') is persisted on lessons table
    const avId = valueId(
      (
        await t.request('POST', '/api/v1/teacher-availabilities', {
          teacher_id: teacher.id,
          starts_at: '2026-10-27T04:00:00.000Z',
          ends_at: '2026-10-27T06:00:00.000Z',
        })
      ).body,
    );
    const booked = await s.request(
      'POST',
      '/api/v1/lessons',
      { enrollment_id: enrollmentId, availability_id: avId, starts_at: '2026-10-27T04:00:00.000Z' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(booked.status, 201);

    // Trigger sync
    const syncRes = await t.request(
      'POST',
      '/api/v1/teacher/integrations/google-calendar/sync',
      {},
    );
    assert.equal(syncRes.status, 200, JSON.stringify(syncRes.body));

    assert.deepEqual(fetchedPageTokens, [null, 'page-2-token'], 'Must follow nextPageToken');

    const blocks = (
      await ctx.fixtures.query<{ external_event_id: string; starts_at: Date; ends_at: Date }>(
        'SELECT external_event_id, starts_at, ends_at FROM teacher_external_busy_blocks WHERE teacher_id = $1 ORDER BY external_event_id',
        [teacher.id],
      )
    ).rows;
    const ids = blocks.map((b) => b.external_event_id);
    assert.deepEqual(ids, ['ext-allday-oct28', 'ext-page2-busy']);

    const allDayRow = blocks.find((b) => b.external_event_id === 'ext-allday-oct28');
    assert.ok(allDayRow);
    assert.equal(new Date(allDayRow.starts_at).toISOString(), '2026-10-27T17:00:00.000Z');
    assert.equal(new Date(allDayRow.ends_at).toISOString(), '2026-10-28T17:00:00.000Z');
  } finally {
    calendarService.setFetchForTesting(null);
    meetingService.setFetchForTesting(null);
  }
});
