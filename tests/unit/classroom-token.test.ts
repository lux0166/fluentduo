import { strict as assert } from 'node:assert';
import { createHash, createHmac } from 'node:crypto';
import { test } from 'node:test';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import {
  ClassroomProvider,
  isWithinAttendanceWindow,
  isWithinClassroomWindow,
  normalizeClassroomWebhookEvent,
  signHmacSha256Hex,
  signHs256Jwt,
  summarizeAttendanceEvents,
  verifyClassroomWebhookSignature,
  verifyHs256Jwt,
} from '../../apps/api/src/modules/scheduling/classroom-provider';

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
  AI_EXECUTION_MODE: 'disabled',
};

test('AppConfig boots in production with webrtc_p2p default when SaaS credentials are absent, forbids fixture, and validates live mode', () => {
  const prodDefault = new AppConfig(BASE_PROD_ENV);
  assert.equal(prodDefault.env.CLASSROOM_PROVIDER, 'webrtc_p2p');
  assert.equal(prodDefault.env.CLASSROOM_EXECUTION_MODE, 'webrtc_p2p');

  assert.throws(
    () =>
      new AppConfig({
        ...BASE_PROD_ENV,
        CLASSROOM_EXECUTION_MODE: 'fixture',
      }),
    /CLASSROOM_EXECUTION_MODE/,
  );

  assert.throws(
    () =>
      new AppConfig({
        ...BASE_DEV_ENV,
        CLASSROOM_EXECUTION_MODE: 'live',
        CLASSROOM_PROVIDER: 'livekit',
      }),
    /LIVEKIT_/,
  );

  assert.throws(
    () =>
      new AppConfig({
        ...BASE_DEV_ENV,
        CLASSROOM_EXECUTION_MODE: 'live',
        CLASSROOM_PROVIDER: 'daily',
      }),
    /DAILY_/,
  );

  const validLiveKit = new AppConfig({
    ...BASE_PROD_ENV,
    CLASSROOM_EXECUTION_MODE: 'live',
    CLASSROOM_PROVIDER: 'livekit',
    LIVEKIT_URL: 'wss://livekit.fluentduo.example.com',
    LIVEKIT_API_KEY: 'lk-key-123',
    LIVEKIT_API_SECRET: 'lk-secret-at-least-16-chars',
  });
  assert.equal(validLiveKit.env.CLASSROOM_EXECUTION_MODE, 'live');
  assert.equal(validLiveKit.env.LIVEKIT_URL, 'wss://livekit.fluentduo.example.com');
});

test('isWithinClassroomWindow enforces exact [starts_at - 15m, ends_at + 30m] boundaries', () => {
  const startsAt = new Date('2026-10-25T10:00:00.000Z');
  const endsAt = new Date('2026-10-25T11:00:00.000Z');

  assert.equal(
    isWithinClassroomWindow(startsAt, endsAt, new Date('2026-10-25T09:44:59.999Z')),
    false,
  );
  assert.equal(
    isWithinClassroomWindow(startsAt, endsAt, new Date('2026-10-25T09:45:00.000Z')),
    true,
  );
  assert.equal(
    isWithinClassroomWindow(startsAt, endsAt, new Date('2026-10-25T10:30:00.000Z')),
    true,
  );
  assert.equal(
    isWithinClassroomWindow(startsAt, endsAt, new Date('2026-10-25T11:30:00.000Z')),
    true,
  );
  assert.equal(
    isWithinClassroomWindow(startsAt, endsAt, new Date('2026-10-25T11:30:00.001Z')),
    false,
  );

  // Students can enter early at any time prior to ends_at + 30m, while still blocked after close
  assert.equal(
    isWithinClassroomWindow(startsAt, endsAt, new Date('2026-10-23T06:00:00.000Z'), 'student'),
    true,
  );
  assert.equal(
    isWithinClassroomWindow(startsAt, endsAt, new Date('2026-10-25T09:44:59.999Z'), 'student'),
    true,
  );
  assert.equal(
    isWithinClassroomWindow(startsAt, endsAt, new Date('2026-10-25T11:30:00.000Z'), 'student'),
    true,
  );
  assert.equal(
    isWithinClassroomWindow(startsAt, endsAt, new Date('2026-10-25T11:30:00.001Z'), 'student'),
    false,
  );
});

test('signHs256Jwt and verifyHs256Jwt sign, verify, reject tampered tokens and expired tokens', () => {
  const secret = 'test-hs256-secret-at-least-16-chars';
  const now = new Date('2026-10-25T10:00:00.000Z');
  const exp = Math.floor(now.getTime() / 1000) + 900;
  const token = signHs256Jwt({ sub: 'user-1', room: 'fd-lesson-1', exp }, secret);

  const decoded = verifyHs256Jwt(token, secret, now);
  assert.ok(decoded);
  assert.equal(decoded.sub, 'user-1');
  assert.equal(decoded.room, 'fd-lesson-1');

  const parts = token.split('.');
  assert.equal(parts.length, 3);
  const tampered = `${parts[0]}.${parts[1]}.tampered_sig`;
  assert.equal(verifyHs256Jwt(tampered, secret, now), null);
  assert.equal(verifyHs256Jwt(token, 'wrong-secret-value', now), null);
  assert.equal(verifyHs256Jwt(token, secret, new Date((exp + 1) * 1000)), null);
});

test('ClassroomProvider issues valid LiveKit and Daily HS256 tokens without external dependencies', async () => {
  const livekitSecret = 'test-livekit-fixture-aaaa';
  const livekitCfg = new AppConfig({
    ...BASE_DEV_ENV,
    CLASSROOM_PROVIDER: 'livekit',
    LIVEKIT_API_KEY: 'lk-test-key',
    LIVEKIT_API_SECRET: livekitSecret,
  });
  const livekitProvider = new ClassroomProvider(livekitCfg);
  const now = new Date('2026-10-25T09:50:00.000Z');
  const issued = await livekitProvider.issueRoomToken({
    lessonId: '11111111-1111-4111-8111-111111111111',
    roomName: 'fd-lesson-11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    displayName: 'Nguyễn Hà',
    role: 'student',
    now,
    windowCloseAt: new Date('2026-10-25T11:30:00.000Z'),
  });

  assert.equal(issued.provider, 'livekit');
  assert.ok(issued.room_url && issued.room_url.startsWith('wss://'));
  assert.ok(issued.token);
  const claims = verifyHs256Jwt(issued.token, livekitSecret, now);
  assert.ok(claims);
  assert.equal(claims.sub, '22222222-2222-4222-8222-222222222222');
  assert.equal(
    (claims.video as Record<string, unknown>).room,
    'fd-lesson-11111111-1111-4111-8111-111111111111',
  );

  const dailySecret = 'test-daily-fixture-aaaaaa';
  const dailyCfg = new AppConfig({
    ...BASE_DEV_ENV,
    CLASSROOM_PROVIDER: 'daily',
    DAILY_DOMAIN: 'fluentduo-test.daily.co',
    DAILY_API_KEY: dailySecret,
  });
  const dailyProvider = new ClassroomProvider(dailyCfg);
  const dailyIssued = await dailyProvider.issueRoomToken({
    lessonId: '11111111-1111-4111-8111-111111111111',
    roomName: 'fd-lesson-11111111-1111-4111-8111-111111111111',
    userId: '33333333-3333-4333-8333-333333333333',
    displayName: 'Trần Lan',
    role: 'teacher',
    now,
    windowCloseAt: new Date('2026-10-25T11:30:00.000Z'),
  });
  assert.equal(dailyIssued.provider, 'daily');
  assert.equal(
    dailyIssued.room_url,
    'https://fluentduo-test.daily.co/fd-lesson-11111111-1111-4111-8111-111111111111',
  );
  assert.ok(dailyIssued.token);
  const dailyClaims = verifyHs256Jwt(dailyIssued.token, dailySecret, now);
  assert.ok(dailyClaims);
  assert.equal(dailyClaims.o, true);
  assert.equal(dailyClaims.r, 'fd-lesson-11111111-1111-4111-8111-111111111111');
});

test('verifyClassroomWebhookSignature verifies HMAC-SHA256 hex, sha256= prefix, base64, and LiveKit Bearer JWT', () => {
  const secret = 'classroom-webhook-secret-123456';
  const rawBody = Buffer.from('{"event":"participant_joined"}', 'utf8');
  const hexSig = signHmacSha256Hex(rawBody, secret);
  const b64Sig = createHmac('sha256', secret).update(rawBody).digest('base64');

  assert.equal(
    verifyClassroomWebhookSignature({
      provider: 'livekit',
      rawBody,
      headers: { 'x-webhook-signature': hexSig },
      secret,
    }),
    true,
  );
  assert.equal(
    verifyClassroomWebhookSignature({
      provider: 'daily',
      rawBody,
      headers: { 'x-webhook-signature': `sha256=${hexSig}` },
      secret,
    }),
    true,
  );
  assert.equal(
    verifyClassroomWebhookSignature({
      provider: 'daily',
      rawBody,
      headers: { 'x-webhook-signature': b64Sig },
      secret,
    }),
    true,
  );

  const now = new Date('2026-10-25T10:00:00.000Z');
  const bodySha256 = createHash('sha256').update(rawBody).digest('base64');
  const lkJwt = signHs256Jwt(
    { iss: 'lk-key', sha256: bodySha256, exp: Math.floor(now.getTime() / 1000) + 300 },
    secret,
  );
  assert.equal(
    verifyClassroomWebhookSignature({
      provider: 'livekit',
      rawBody,
      headers: { authorization: `Bearer ${lkJwt}` },
      secret,
      now,
    }),
    true,
  );

  assert.equal(
    verifyClassroomWebhookSignature({
      provider: 'livekit',
      rawBody,
      headers: { 'x-webhook-signature': '0'.repeat(64) },
      secret,
    }),
    false,
  );
  assert.equal(
    verifyClassroomWebhookSignature({
      provider: 'daily',
      rawBody,
      headers: {},
      secret,
    }),
    false,
  );
});

test('normalizeClassroomWebhookEvent and summarizeAttendanceEvents handle LiveKit & Daily payloads and intervals', () => {
  const lkJoined = normalizeClassroomWebhookEvent('livekit', {
    id: 'evt-1',
    event: 'participant_joined',
    createdAt: '2026-10-25T10:00:00.000Z',
    room: { name: 'fd-lesson-123' },
    participant: { identity: '22222222-2222-4222-8222-222222222222' },
  });
  assert.equal(lkJoined.kind, 'participant');
  if (lkJoined.kind === 'participant') {
    assert.equal(lkJoined.eventType, 'joined');
    assert.equal(lkJoined.roomName, 'fd-lesson-123');
    assert.equal(lkJoined.userId, '22222222-2222-4222-8222-222222222222');
    assert.equal(lkJoined.externalEventId, 'livekit:evt-1');
  }

  const dailyReady = normalizeClassroomWebhookEvent('daily', {
    id: 'evt-rec-1',
    type: 'recording.ready-to-download',
    payload: {
      room_name: 'fd-lesson-123',
      r2_key: 'fluentduo/recordings/lesson-123.mp4',
      duration: 1800,
    },
  });
  assert.equal(dailyReady.kind, 'recording');
  if (dailyReady.kind === 'recording') {
    assert.equal(dailyReady.status, 'ready');
    assert.equal(dailyReady.recordingR2Key, 'fluentduo/recordings/lesson-123.mp4');
    assert.equal(dailyReady.durationSeconds, 1800);
  }

  const summary = summarizeAttendanceEvents([
    {
      user_id: 's1',
      role: 'student',
      event_type: 'joined',
      occurred_at: '2026-10-25T10:00:00.000Z',
    },
    {
      user_id: 's1',
      role: 'student',
      event_type: 'left',
      occurred_at: '2026-10-25T10:25:00.000Z',
    },
    {
      user_id: 's1',
      role: 'student',
      event_type: 'joined',
      occurred_at: '2026-10-25T10:30:00.000Z',
    },
    {
      user_id: 's1',
      role: 'student',
      event_type: 'left',
      occurred_at: '2026-10-25T10:50:00.000Z',
    },
    {
      user_id: 't1',
      role: 'teacher',
      event_type: 'joined',
      occurred_at: '2026-10-25T09:58:00.000Z',
    },
    {
      user_id: 't1',
      role: 'teacher',
      event_type: 'left',
      occurred_at: '2026-10-25T10:58:00.000Z',
    },
  ]);
  assert.equal(summary.student.total_present_seconds, 2700);
  assert.equal(summary.student.first_joined_at, '2026-10-25T10:00:00.000Z');
  assert.equal(summary.student.last_left_at, '2026-10-25T10:50:00.000Z');
  assert.equal(summary.teacher.total_present_seconds, 3600);

  // Official attendance window [startsAt - 15m, endsAt + 30m] excludes early preview visits
  const lessonWindow = {
    startsAt: new Date('2026-10-25T10:00:00.000Z'),
    endsAt: new Date('2026-10-25T11:00:00.000Z'),
  };
  assert.equal(
    isWithinAttendanceWindow(
      lessonWindow.startsAt,
      lessonWindow.endsAt,
      new Date('2026-10-25T09:44:59.999Z'),
    ),
    false,
  );
  assert.equal(
    isWithinAttendanceWindow(
      lessonWindow.startsAt,
      lessonWindow.endsAt,
      new Date('2026-10-25T09:45:00.000Z'),
    ),
    true,
  );

  const previewOnly = summarizeAttendanceEvents(
    [
      {
        user_id: 's1',
        role: 'student',
        event_type: 'joined',
        occurred_at: '2026-10-25T07:00:00.000Z',
      },
      {
        user_id: 's1',
        role: 'student',
        event_type: 'heartbeat',
        occurred_at: '2026-10-25T07:05:00.000Z',
      },
      {
        user_id: 's1',
        role: 'student',
        event_type: 'left',
        occurred_at: '2026-10-25T07:10:00.000Z',
      },
    ],
    lessonWindow,
  );
  assert.equal(previewOnly.student.total_present_seconds, 0);
  assert.equal(previewOnly.student.first_joined_at, null);
  assert.equal(previewOnly.student.last_left_at, null);

  // Staying from early preview across starts_at - 15m only counts in-window time [09:45, 10:30]
  const crossBoundary = summarizeAttendanceEvents(
    [
      {
        user_id: 's1',
        role: 'student',
        event_type: 'joined',
        occurred_at: '2026-10-25T09:30:00.000Z',
      },
      {
        user_id: 's1',
        role: 'student',
        event_type: 'left',
        occurred_at: '2026-10-25T10:30:00.000Z',
      },
      {
        user_id: 't1',
        role: 'teacher',
        event_type: 'joined',
        occurred_at: '2026-10-25T10:00:00.000Z',
      },
      {
        user_id: 't1',
        role: 'teacher',
        event_type: 'left',
        occurred_at: '2026-10-25T11:45:00.000Z',
      },
    ],
    lessonWindow,
  );
  assert.equal(crossBoundary.student.first_joined_at, '2026-10-25T09:45:00.000Z');
  assert.equal(crossBoundary.student.last_left_at, '2026-10-25T10:30:00.000Z');
  assert.equal(crossBoundary.student.total_present_seconds, 2700);
  assert.equal(crossBoundary.teacher.first_joined_at, '2026-10-25T10:00:00.000Z');
  assert.equal(crossBoundary.teacher.last_left_at, '2026-10-25T11:30:00.000Z');
  assert.equal(crossBoundary.teacher.total_present_seconds, 5400);
});
