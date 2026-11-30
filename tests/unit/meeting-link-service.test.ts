import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import {
  buildGoogleCalendarEventPayload,
  extractGoogleMeetLink,
  generateSandboxGoogleMeetUrl,
  MeetingLinkService,
} from '../../apps/api/src/modules/scheduling/meeting-link.service';

const BASE_DEV_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
  APP_ORIGIN: 'https://localhost:8443',
  CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
};

const BASE_PROD_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://app:secret@db.internal:5432/fluentduo',
  APP_ORIGIN: 'https://fluentduo.example.com',
  CSRF_SECRET: 'prod-csrf-secret-value-at-least-32-chars-long',
  TRUST_PROXY_HOPS: '1',
  BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
  BILLING_WEBHOOK_SECRET: 'a-strong-production-webhook-secret-32-chars-plus',
};

function makeGoogleCalendarConfig(): AppConfig {
  return new AppConfig({
    ...BASE_DEV_ENV,
    MEETING_LINK_PROVIDER: 'google_calendar',
    GOOGLE_CALENDAR_CLIENT_ID: '123456-test.apps.googleusercontent.com',
    GOOGLE_CALENDAR_CLIENT_SECRET: 'test-client-secret-value',
    GOOGLE_CALENDAR_REFRESH_TOKEN: '1//0g-test-refresh-token',
    GOOGLE_CALENDAR_ID: 'primary',
    GOOGLE_CALENDAR_TIMEOUT_MS: '5000',
  });
}

test('AppConfig validates MEETING_LINK_PROVIDER defaults, production guards, and Google Calendar credentials', () => {
  const defaultCfg = new AppConfig(BASE_DEV_ENV);
  assert.equal(defaultCfg.env.MEETING_LINK_PROVIDER, 'manual');

  assert.throws(
    () =>
      new AppConfig({
        ...BASE_PROD_ENV,
        MEETING_LINK_PROVIDER: 'google_meet_sandbox',
      }),
    /MEETING_LINK_PROVIDER/,
  );

  assert.throws(
    () =>
      new AppConfig({
        ...BASE_DEV_ENV,
        MEETING_LINK_PROVIDER: 'google_calendar',
      }),
    /GOOGLE_CALENDAR_/,
  );

  assert.throws(
    () =>
      new AppConfig({
        ...BASE_DEV_ENV,
        MEETING_LINK_PROVIDER: 'google_meet_sandbox',
        MEETING_HOSTS: 'zoom.us',
      }),
    /MEETING_HOSTS/,
  );

  assert.throws(
    () =>
      new AppConfig({
        ...BASE_DEV_ENV,
        MEETING_LINK_PROVIDER: 'google_calendar',
        MEETING_HOSTS: 'zoom.us',
        GOOGLE_CALENDAR_CLIENT_ID: 'client-id',
        GOOGLE_CALENDAR_CLIENT_SECRET: 'client-secret',
        GOOGLE_CALENDAR_REFRESH_TOKEN: 'refresh-token',
      }),
    /MEETING_HOSTS/,
  );

  const validCalendarCfg = makeGoogleCalendarConfig();
  assert.equal(validCalendarCfg.env.MEETING_LINK_PROVIDER, 'google_calendar');
});

test('generateSandboxGoogleMeetUrl generates valid unique meet.google.com room codes', () => {
  const pattern = /^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/;
  const seen = new Set<string>();
  for (let i = 0; i < 20; i += 1) {
    const url = generateSandboxGoogleMeetUrl();
    assert.match(url, pattern);
    seen.add(url);
  }
  assert.equal(seen.size, 20);
});

test('buildGoogleCalendarEventPayload includes Hangouts Meet request and skips .invalid emails', () => {
  const payload = buildGoogleCalendarEventPayload({
    lessonId: '11111111-1111-4111-8111-111111111111',
    startsAt: new Date('2026-10-25T08:00:00Z'),
    endsAt: new Date('2026-10-25T09:00:00Z'),
    teacherName: 'Trần Lan',
    teacherEmail: 'teacher@real.example.com',
    studentName: 'Nguyễn Hà',
    studentEmail: 'core-123@example.invalid',
    courseTitle: 'IELTS Speaking 1-1',
  });

  assert.equal(
    payload.conferenceData.createRequest.requestId,
    'lesson-11111111-1111-4111-8111-111111111111',
  );
  assert.equal(payload.conferenceData.createRequest.conferenceSolutionKey.type, 'hangoutsMeet');
  assert.equal(payload.start.timeZone, 'Asia/Ho_Chi_Minh');
  assert.equal(payload.end.timeZone, 'Asia/Ho_Chi_Minh');
  assert.equal(payload.start.dateTime, '2026-10-25T08:00:00.000Z');
  assert.equal(payload.end.dateTime, '2026-10-25T09:00:00.000Z');
  assert.match(payload.summary, /IELTS Speaking 1-1/);
  assert.deepEqual(payload.attendees, [
    { email: 'teacher@real.example.com', displayName: 'Trần Lan' },
  ]);
});

test('extractGoogleMeetLink reads hangoutLink or entryPoints video URI and validates allowlist', () => {
  const allowed = 'meet.google.com,zoom.us';
  assert.equal(
    extractGoogleMeetLink({ hangoutLink: 'https://meet.google.com/abc-defg-hij' }, allowed),
    'https://meet.google.com/abc-defg-hij',
  );
  assert.equal(
    extractGoogleMeetLink(
      {
        conferenceData: {
          entryPoints: [
            { entryPointType: 'phone', uri: 'tel:+123456' },
            { entryPointType: 'video', uri: 'https://meet.google.com/xyz-abcd-efg' },
          ],
        },
      },
      allowed,
    ),
    'https://meet.google.com/xyz-abcd-efg',
  );
  assert.throws(
    () => extractGoogleMeetLink({ hangoutLink: 'https://evil.example.com/abc-defg-hij' }, allowed),
    /INVALID_MEETING_URL/,
  );
  assert.equal(extractGoogleMeetLink({}, allowed), null);
});

test('MeetingLinkService provisions via Google Calendar API, caches tokens, retries once on 401, and deletes events', async () => {
  const service = new MeetingLinkService(makeGoogleCalendarConfig());
  let tokenCalls = 0;
  let createCalls = 0;
  let deleteCalls = 0;

  service.setFetchForTesting(async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://oauth2.googleapis.com/token') {
      tokenCalls += 1;
      return new Response(
        JSON.stringify({ access_token: `access-token-${tokenCalls}`, expires_in: 3600 }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (
      url ===
      'https://www.googleapis.com/calendar/v3/calendars/primary/events?conferenceDataVersion=1'
    ) {
      createCalls += 1;
      const auth = new Headers(init?.headers).get('Authorization');
      if (createCalls === 2 && auth === 'Bearer access-token-1') {
        return new Response('Unauthorized', { status: 401 });
      }
      return new Response(
        JSON.stringify({
          id: `gcal-evt-${createCalls}`,
          hangoutLink: `https://meet.google.com/aaa-bbbb-cc${createCalls === 1 ? 'a' : 'b'}`,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (
      url === 'https://www.googleapis.com/calendar/v3/calendars/primary/events/gcal-evt-1' &&
      init?.method === 'DELETE'
    ) {
      deleteCalls += 1;
      return new Response(null, { status: 204 });
    }
    throw new Error(`Unexpected fetch URL: ${init?.method ?? 'GET'} ${url}`);
  });

  const first = await service.provisionForBookedLesson({
    lessonId: '11111111-1111-4111-8111-111111111111',
    startsAt: new Date('2026-10-25T08:00:00Z'),
    endsAt: new Date('2026-10-25T09:00:00Z'),
    teacherName: 'Trần Lan',
    teacherEmail: 'teacher@example.invalid',
    studentName: 'Nguyễn Hà',
    studentEmail: 'student@example.invalid',
    courseTitle: 'IELTS Speaking',
  });
  assert.deepEqual(first, {
    meetingUrl: 'https://meet.google.com/aaa-bbbb-cca',
    providerEventId: 'gcal-evt-1',
  });
  assert.equal(tokenCalls, 1);

  // Second call uses cached token, gets 401 once, refreshes token, and succeeds
  const second = await service.provisionForBookedLesson({
    lessonId: '22222222-2222-4222-8222-222222222222',
    startsAt: new Date('2026-10-26T08:00:00Z'),
    endsAt: new Date('2026-10-26T09:00:00Z'),
    teacherName: 'Trần Lan',
    teacherEmail: 'teacher@example.invalid',
    studentName: 'Nguyễn Hà',
    studentEmail: 'student@example.invalid',
    courseTitle: 'IELTS Speaking',
  });
  assert.deepEqual(second, {
    meetingUrl: 'https://meet.google.com/aaa-bbbb-ccb',
    providerEventId: 'gcal-evt-3',
  });
  assert.equal(tokenCalls, 2);

  await service.deleteProviderEvent('gcal-evt-1');
  assert.equal(deleteCalls, 1);

  // 500 error returns null gracefully without throwing
  service.setFetchForTesting(async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === 'https://oauth2.googleapis.com/token') {
      return new Response(JSON.stringify({ access_token: 'tok', expires_in: 3600 }), {
        status: 200,
      });
    }
    return new Response('Upstream error', { status: 500 });
  });
  const failed = await service.provisionForBookedLesson({
    lessonId: '33333333-3333-4333-8333-333333333333',
    startsAt: new Date('2026-10-27T08:00:00Z'),
    endsAt: new Date('2026-10-27T09:00:00Z'),
    teacherName: 'Trần Lan',
    teacherEmail: 'teacher@example.invalid',
    studentName: 'Nguyễn Hà',
    studentEmail: 'student@example.invalid',
    courseTitle: 'IELTS Speaking',
  });
  assert.equal(failed, null);
});
