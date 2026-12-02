import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  decryptSecret,
  deriveAiSettingsKey,
} from '../../apps/api/src/modules/ai/domain/secret-box';
import { MeetingLinkService } from '../../apps/api/src/modules/scheduling/meeting-link.service';
import { TeacherCalendarService } from '../../apps/api/src/modules/scheduling/teacher-calendar.service';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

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

test('F14: teacher connects Google Calendar with HMAC CSRF state, syncs busy blocks, subtracts slots, uses per-teacher token for Meet links, and disconnects cleanly', async () => {
  const admin = await ctx.actor('admin');
  const teacherConnected = await ctx.actor('teacher');
  const teacherFallback = await ctx.actor('teacher');
  const student = await ctx.actor('student');

  const a = await ctx.client(admin);
  const tConn = await ctx.client(teacherConnected);
  const s = await ctx.client(student);

  // Create course + enrollment for student with connected teacher, and another with fallback teacher
  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: `GCAL-${randomUUID().slice(0, 8)}`,
    title: 'Google Calendar Sync Course',
    package_units: 10,
    price_vnd: 2_000_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = valueId(courseRes.body);

  const enrollConnRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: student.id, mentor_id: teacherConnected.id, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollConnRes.status, 201);
  const enrollConnId = valueId(enrollConnRes.body);

  const enrollFallbackRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: student.id, mentor_id: teacherFallback.id, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollFallbackRes.status, 201);
  const enrollFallbackId = valueId(enrollFallbackRes.body);

  for (const enrollmentId of [enrollConnId, enrollFallbackId]) {
    const payRes = await a.request(
      'POST',
      '/api/v1/payment-records',
      {
        enrollment_id: enrollmentId,
        amount_vnd: 2_000_000,
        credit_units: 10,
        method: 'bank_transfer',
        reference: `GCAL-PAY-${enrollmentId.slice(0, 8)}`,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(payRes.status, 201);
    const confirmPay = await a.request(
      'POST',
      `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
      { version: valueVersion(payRes.body), reason: 'Confirmed for F14 test' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(confirmPay.status, 200);
  }

  // Create 3-hour availability for connected teacher: 2026-10-26 09:00Z..12:00Z
  const availConnRes = await tConn.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherConnected.id,
    starts_at: '2026-10-26T09:00:00Z',
    ends_at: '2026-10-26T12:00:00Z',
  });
  assert.equal(availConnRes.status, 201, JSON.stringify(availConnRes.body));
  const availConnId = valueId(availConnRes.body);

  // Create 2-hour availability for fallback teacher: 2026-10-27 09:00Z..11:00Z
  const availFallbackRes = await a.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherFallback.id,
    starts_at: '2026-10-27T09:00:00Z',
    ends_at: '2026-10-27T11:00:00Z',
  });
  assert.equal(availFallbackRes.status, 201);
  const availFallbackId = valueId(availFallbackRes.body);

  // 1. Student cannot call connect endpoint
  const studentConnect = await s.request(
    'GET',
    '/api/v1/teacher/integrations/google-calendar/connect',
  );
  assert.equal(studentConnect.status, 403);

  // 2. Teacher starts OAuth connect -> receives auth_url & HMAC-signed state
  const connectRes = await tConn.request(
    'GET',
    '/api/v1/teacher/integrations/google-calendar/connect',
  );
  assert.equal(connectRes.status, 200, JSON.stringify(connectRes.body));
  const connectBody = objectBody(connectRes.body);
  assert.equal(typeof connectBody.auth_url, 'string');
  assert.equal(typeof connectBody.state, 'string');

  // 3. Tampered state on callback is rejected
  const tamperedRes = await fetch(
    `${ctx.base}/api/v1/integrations/google-calendar/callback?code=auth-code-1&state=${encodeURIComponent(String(connectBody.state) + 'tampered')}`,
  );
  assert.ok(
    tamperedRes.status === 400 || tamperedRes.status === 422,
    `Expected 400/422, got ${tamperedRes.status}`,
  );

  // 4. Mock Google OAuth + Calendar API for TeacherCalendarService & MeetingLinkService
  const calendarService = ctx.app.get(TeacherCalendarService);
  const meetingService = ctx.app.get(MeetingLinkService);
  const tokenRequests: Array<{ refreshToken: string | null; code: string | null }> = [];
  const eventCreates: Array<{ authHeader: string | null; url: string }> = [];

  const mockGoogleFetch: typeof fetch = async (input, init) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    if (url === 'https://oauth2.googleapis.com/token') {
      const params = new URLSearchParams(String(init?.body ?? ''));
      const grantType = params.get('grant_type');
      const code = params.get('code');
      const refreshToken = params.get('refresh_token');
      tokenRequests.push({ refreshToken, code });
      if (grantType === 'authorization_code' && code === 'auth-code-1') {
        return new Response(
          JSON.stringify({
            access_token: 'teacher-access-token-1',
            refresh_token: 'teacher-refresh-token-secret-xyz',
            expires_in: 3600,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (grantType === 'refresh_token' && refreshToken === 'teacher-refresh-token-secret-xyz') {
        return new Response(
          JSON.stringify({ access_token: 'teacher-access-token-2', expires_in: 3600 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (grantType === 'refresh_token' && refreshToken === 'system-refresh-token') {
        return new Response(
          JSON.stringify({ access_token: 'system-access-token-1', expires_in: 3600 }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
    }
    if (
      url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary') &&
      (!init?.method || init.method === 'GET')
    ) {
      if (url.includes('/events')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'gcal-busy-1',
                status: 'confirmed',
                transparency: 'opaque',
                start: { dateTime: '2026-10-26T10:00:00Z' },
                end: { dateTime: '2026-10-26T11:00:00Z' },
              },
              {
                id: 'gcal-free-ignored',
                status: 'confirmed',
                transparency: 'transparent',
                start: { dateTime: '2026-10-26T11:00:00Z' },
                end: { dateTime: '2026-10-26T12:00:00Z' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({ id: 'teacher.calendar@gmail.com', summary: 'Teacher Primary' }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (url.includes('/events?conferenceDataVersion=1') && init?.method === 'POST') {
      const headers = new Headers(init.headers);
      const authHeader = headers.get('authorization');
      eventCreates.push({ authHeader, url });
      const suffix = authHeader === 'Bearer teacher-access-token-2' ? 'tchr' : 'syst';
      return new Response(
        JSON.stringify({
          id: `gcal-created-${suffix}-${eventCreates.length}`,
          hangoutLink: `https://meet.google.com/${suffix}-abcd-efg`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({ error: 'unexpected_url', url }), { status: 500 });
  };

  calendarService.setFetchForTesting(mockGoogleFetch);
  meetingService.setFetchForTesting(mockGoogleFetch);

  try {
    // 5. Valid callback exchanges code and stores AES-256-GCM encrypted refresh token
    const cbRes = await fetch(
      `${ctx.base}/api/v1/integrations/google-calendar/callback?code=auth-code-1&state=${encodeURIComponent(String(connectBody.state))}`,
      { headers: { Accept: 'application/json' } },
    );
    assert.equal(cbRes.status, 200, await cbRes.clone().text());
    const cbJson = objectBody(await cbRes.json());
    assert.equal(cbJson.connected, true);
    assert.equal(cbJson.calendar_email, 'teacher.calendar@gmail.com');

    const storedRow = (
      await ctx.fixtures.query<{ encrypted_refresh_token: string; calendar_email: string }>(
        'SELECT encrypted_refresh_token, calendar_email FROM teacher_calendar_connections WHERE teacher_id = $1',
        [teacherConnected.id],
      )
    ).rows[0];
    assert.ok(storedRow);
    assert.ok(storedRow.encrypted_refresh_token.startsWith('v1:'));
    assert.notEqual(storedRow.encrypted_refresh_token, 'teacher-refresh-token-secret-xyz');
    const decrypted = decryptSecret(
      storedRow.encrypted_refresh_token,
      deriveAiSettingsKey(ctx.config.env),
    );
    assert.equal(decrypted, 'teacher-refresh-token-secret-xyz');

    // 6. Sync pulls busy blocks (10:00Z..11:00Z) and leaves transparent event out
    const syncRes = await tConn.request(
      'POST',
      '/api/v1/teacher/integrations/google-calendar/sync',
      {},
    );
    assert.equal(syncRes.status, 200, JSON.stringify(syncRes.body));
    const syncBody = objectBody(syncRes.body);
    assert.equal(syncBody.busy_blocks_count, 1);

    // 7. AvailabilityRepository.slots() excludes 10:00Z..11:00Z, keeping 09:00Z & 11:00Z
    const slotsRes = await s.request(
      'GET',
      `/api/v1/lesson-slots?teacher_id=${teacherConnected.id}&from=2026-10-26T08:00:00Z&to=2026-10-26T13:00:00Z`,
    );
    assert.equal(slotsRes.status, 200, JSON.stringify(slotsRes.body));
    const slotStarts = (slotsRes.body as Array<{ starts_at: string }>).map(
      (item) => item.starts_at,
    );
    assert.deepEqual(slotStarts, ['2026-10-26T09:00:00.000Z', '2026-10-26T11:00:00.000Z']);

    // Booking directly into the external busy block fails with 409 SLOT_CONFLICT
    const busyBookRes = await s.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: enrollConnId,
        availability_id: availConnId,
        starts_at: '2026-10-26T10:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(busyBookRes.status, 409, JSON.stringify(busyBookRes.body));
    assert.equal(objectBody(busyBookRes.body).code, 'SLOT_CONFLICT');

    // 8. Booking with connected teacher uses teacher's per-teacher token
    const connBookRes = await s.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: enrollConnId,
        availability_id: availConnId,
        starts_at: '2026-10-26T09:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(connBookRes.status, 201, JSON.stringify(connBookRes.body));
    assert.equal(objectBody(connBookRes.body).meeting_url, 'https://meet.google.com/tchr-abcd-efg');

    // Booking with unconnected teacher falls back to system token
    const fallbackBookRes = await s.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: enrollFallbackId,
        availability_id: availFallbackId,
        starts_at: '2026-10-27T09:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(fallbackBookRes.status, 201, JSON.stringify(fallbackBookRes.body));
    assert.equal(
      objectBody(fallbackBookRes.body).meeting_url,
      'https://meet.google.com/syst-abcd-efg',
    );
    assert.equal(eventCreates[0]?.authHeader, 'Bearer teacher-access-token-2');
    assert.equal(eventCreates[1]?.authHeader, 'Bearer system-access-token-1');

    // 9. Disconnect removes connection + busy blocks and restores 10:00Z slot
    const delRes = await tConn.request('DELETE', '/api/v1/teacher/integrations/google-calendar');
    assert.equal(delRes.status, 204);

    const statusAfterDel = await tConn.request(
      'GET',
      '/api/v1/teacher/integrations/google-calendar',
    );
    assert.equal(statusAfterDel.status, 200);
    assert.equal(objectBody(statusAfterDel.body).connected, false);

    const slotsAfterDel = await s.request(
      'GET',
      `/api/v1/lesson-slots?teacher_id=${teacherConnected.id}&from=2026-10-26T08:00:00Z&to=2026-10-26T13:00:00Z`,
    );
    assert.equal(slotsAfterDel.status, 200);
    const startsAfterDel = (slotsAfterDel.body as Array<{ starts_at: string }>).map(
      (item) => item.starts_at,
    );
    assert.deepEqual(startsAfterDel, ['2026-10-26T10:00:00.000Z', '2026-10-26T11:00:00.000Z']);
  } finally {
    calendarService.setFetchForTesting(null);
    meetingService.setFetchForTesting(null);
  }
});
