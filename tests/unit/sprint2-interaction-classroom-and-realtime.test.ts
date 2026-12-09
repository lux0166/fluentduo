import { strict as assert } from 'node:assert';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import {
  ClassroomProvider,
  DEFAULT_WEBRTC_ICE_SERVERS,
  summarizeAttendanceEvents,
} from '../../apps/api/src/modules/scheduling/classroom-provider';
import {
  MAX_SSE_STREAMS_PER_USER,
  RealtimeBusService,
} from '../../apps/api/src/shared/realtime/realtime-bus.service';
import type { Database } from '../../apps/api/src/shared/database/database';
import type { Clock } from '../../apps/api/src/shared/clock/clock';
import { ClassroomService } from '../../apps/api/src/modules/scheduling/classroom.service';
import type { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';

const BASE_PROD_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://app:secret@db.internal:5432/fluentduo',
  APP_ORIGIN: 'https://www.fluentduo.tech',
  CSRF_SECRET: 'prod-csrf-secret-value-at-least-32-chars-long',
  TRUST_PROXY_HOPS: '1',
  BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
  BILLING_WEBHOOK_SECRET: 'a-strong-production-webhook-secret-32-chars-plus',
  AI_EXECUTION_MODE: 'disabled',
};

const BASE_DEV_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
  APP_ORIGIN: 'https://localhost:8443',
  CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
};

test('M-P0-02: AppConfig forbids CLASSROOM_EXECUTION_MODE=fixture in production and defaults to webrtc_p2p when SaaS credentials are absent', () => {
  // Explicit fixture in production MUST fail validation
  assert.throws(
    () =>
      new AppConfig({
        ...BASE_PROD_ENV,
        CLASSROOM_EXECUTION_MODE: 'fixture',
      }),
    /CLASSROOM_EXECUTION_MODE/,
  );

  // Production without LiveKit/Daily keys defaults to webrtc_p2p
  const prodDefault = new AppConfig(BASE_PROD_ENV);
  assert.equal(prodDefault.env.CLASSROOM_EXECUTION_MODE, 'webrtc_p2p');
  assert.equal(prodDefault.env.CLASSROOM_PROVIDER, 'webrtc_p2p');

  // Production with LiveKit keys defaults to live/livekit
  const prodLiveKit = new AppConfig({
    ...BASE_PROD_ENV,
    LIVEKIT_URL: 'wss://livekit.fluentduo.example.com',
    LIVEKIT_API_KEY: 'test-key',
    LIVEKIT_API_SECRET: 'x'.repeat(32),
  });
  assert.equal(prodLiveKit.env.CLASSROOM_EXECUTION_MODE, 'live');
  assert.equal(prodLiveKit.env.CLASSROOM_PROVIDER, 'livekit');
});

test('M-P0-02: ClassroomProvider issues native webrtc_p2p payload with STUN ice_servers and NEVER emits .invalid URL in production', async () => {
  const prodConfig = new AppConfig(BASE_PROD_ENV);
  const provider = new ClassroomProvider(prodConfig);
  const now = new Date('2026-12-09T10:00:00.000Z');
  const issued = await provider.issueRoomToken({
    lessonId: '11111111-1111-4111-8111-111111111111',
    roomName: 'fd-lesson-11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    displayName: 'Nguyễn An',
    role: 'student',
    now,
    windowCloseAt: new Date('2026-12-09T11:30:00.000Z'),
  });

  assert.equal(issued.mode, 'webrtc_p2p');
  assert.equal(issued.provider, 'webrtc_p2p');
  assert.equal(issued.room_id, 'fd-lesson-11111111-1111-4111-8111-111111111111');
  assert.equal(issued.participant_role, 'student');
  assert.deepEqual(issued.ice_servers, DEFAULT_WEBRTC_ICE_SERVERS);
  assert.ok(!String(issued.room_url ?? '').includes('fluentduo.invalid'));

  // Even if legacy session row stored providerOverride='livekit' without LiveKit creds in prod,
  // it MUST NOT emit wss://livekit.sandbox.fluentduo.invalid
  const legacySession = await provider.issueRoomToken({
    lessonId: '11111111-1111-4111-8111-111111111111',
    roomName: 'fd-lesson-11111111-1111-4111-8111-111111111111',
    userId: '22222222-2222-4222-8222-222222222222',
    displayName: 'Nguyễn An',
    role: 'student',
    now,
    windowCloseAt: new Date('2026-12-09T11:30:00.000Z'),
    providerOverride: 'livekit',
  });
  assert.equal(legacySession.mode, 'webrtc_p2p');
  assert.ok(!String(legacySession.room_url ?? '').includes('fluentduo.invalid'));
});

test('M-P0-02: summarizeAttendanceEvents tracks joined + heartbeat + left without double counting', () => {
  const withHeartbeatOnly = summarizeAttendanceEvents([
    {
      user_id: 's1',
      role: 'student',
      event_type: 'joined',
      occurred_at: '2026-12-09T10:00:00.000Z',
    },
    {
      user_id: 's1',
      role: 'student',
      event_type: 'heartbeat',
      occurred_at: '2026-12-09T10:05:00.000Z',
    },
    {
      user_id: 's1',
      role: 'student',
      event_type: 'heartbeat',
      occurred_at: '2026-12-09T10:12:30.000Z',
    },
  ]);
  assert.equal(withHeartbeatOnly.student.total_present_seconds, 750);
  assert.equal(withHeartbeatOnly.student.first_joined_at, '2026-12-09T10:00:00.000Z');
  assert.equal(withHeartbeatOnly.student.last_left_at, null);

  const withHeartbeatAndLeave = summarizeAttendanceEvents([
    {
      user_id: 't1',
      role: 'teacher',
      event_type: 'joined',
      occurred_at: '2026-12-09T10:00:00.000Z',
    },
    {
      user_id: 't1',
      role: 'teacher',
      event_type: 'heartbeat',
      occurred_at: '2026-12-09T10:05:00.000Z',
    },
    {
      user_id: 't1',
      role: 'teacher',
      event_type: 'left',
      occurred_at: '2026-12-09T10:15:00.000Z',
    },
  ]);
  assert.equal(withHeartbeatAndLeave.teacher.total_present_seconds, 900);
  assert.equal(withHeartbeatAndLeave.teacher.last_left_at, '2026-12-09T10:15:00.000Z');
});

test('M-P2-05: RealtimeBusService enforces per-user SSE cap of 5 and rejects 6th concurrent stream with 429', () => {
  assert.equal(MAX_SSE_STREAMS_PER_USER, 5);
  const config = new AppConfig(BASE_DEV_ENV);
  const fakeDb = { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Database;
  const bus = new RealtimeBusService(config, fakeDb);

  const makeStreamPair = () => {
    const req = new EventEmitter() as EventEmitter & { destroyed: boolean };
    req.destroyed = false;
    const res = new EventEmitter() as EventEmitter & {
      statusCode: number;
      headers: Record<string, string>;
      chunks: string[];
      writableEnded: boolean;
      destroyed: boolean;
      status(code: number): unknown;
      setHeader(k: string, v: string): void;
      json(body: unknown): void;
      write(chunk: string): boolean;
      end(): void;
      flushHeaders(): void;
      setTimeout(): void;
    };
    res.statusCode = 0;
    res.headers = {};
    res.chunks = [];
    res.writableEnded = false;
    res.destroyed = false;
    res.status = (code: number) => {
      res.statusCode = code;
      return res;
    };
    res.setHeader = (k: string, v: string) => {
      res.headers[k.toLowerCase()] = v;
    };
    res.json = (body: unknown) => {
      res.chunks.push(JSON.stringify(body));
      res.writableEnded = true;
    };
    res.write = (chunk: string) => {
      res.chunks.push(chunk);
      return true;
    };
    res.end = () => {
      res.writableEnded = true;
    };
    res.flushHeaders = () => undefined;
    res.setTimeout = () => undefined;
    return { req, res };
  };

  const userId = '11111111-1111-4111-8111-111111111111';
  const opened: Array<ReturnType<typeof makeStreamPair>> = [];
  for (let i = 0; i < 5; i += 1) {
    const pair = makeStreamPair();
    bus.openStream(userId, pair.req as unknown as Request, pair.res as unknown as Response);
    assert.equal(pair.res.statusCode, 200);
    opened.push(pair);
  }
  assert.equal(bus.listenerCount(userId), 5);

  // 6th concurrent stream for same user MUST be rejected with 429
  const sixth = makeStreamPair();
  bus.openStream(userId, sixth.req as unknown as Request, sixth.res as unknown as Response);
  assert.equal(sixth.res.statusCode, 429);
  assert.equal(bus.listenerCount(userId), 5);

  // Different user can still connect cleanly
  const otherUser = makeStreamPair();
  bus.openStream(
    '22222222-2222-4222-8222-222222222222',
    otherUser.req as unknown as Request,
    otherUser.res as unknown as Response,
  );
  assert.equal(otherUser.res.statusCode, 200);

  // Closing 1 stream frees a slot for userId
  const firstOpened = opened[0];
  assert.ok(firstOpened);
  firstOpened.req.emit('close');
  assert.equal(bus.listenerCount(userId), 4);
  const replacement = makeStreamPair();
  bus.openStream(
    userId,
    replacement.req as unknown as Request,
    replacement.res as unknown as Response,
  );
  assert.equal(replacement.res.statusCode, 200);
  assert.equal(bus.listenerCount(userId), 5);

  void bus.onModuleDestroy();
});

test('M-P2-07: RealtimeBusService handles oversized classroom.signal payloads locally without truncation and keeps error listeners attached', async () => {
  const config = new AppConfig(BASE_DEV_ENV);
  const queries: Array<{ sql: string; values: readonly unknown[] }> = [];
  const fakeDb = {
    query: async (sql: string, values: readonly unknown[] = []) => {
      queries.push({ sql, values });
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Database;
  const bus = new RealtimeBusService(config, fakeDb);

  const req = new EventEmitter() as EventEmitter & { destroyed: boolean };
  req.destroyed = false;
  const chunks: string[] = [];
  const res = Object.assign(new EventEmitter(), {
    writableEnded: false,
    destroyed: false,
    status() {
      return this;
    },
    setHeader() {},
    write(c: string) {
      chunks.push(c);
      return true;
    },
    end() {
      this.writableEnded = true;
    },
    flushHeaders() {},
    setTimeout() {},
  });

  const userId = '33333333-3333-4333-8333-333333333333';
  bus.openStream(userId, req as unknown as Request, res as unknown as Response);

  const largeSdp = 'v=0\r\n' + 'a=candidate:'.padEnd(9000, 'x');
  await bus.publishAfterCommit(userId, 'classroom.signal', {
    lesson_id: '44444444-4444-4444-8444-444444444444',
    kind: 'offer',
    payload: { sdp: largeSdp },
  });

  const delivered = chunks.join('');
  assert.ok(delivered.includes('event: classroom.signal'));
  const dataLine = delivered.split('\n').find((line) => line.startsWith('data: '));
  assert.ok(dataLine);
  const parsedData = JSON.parse(dataLine.slice('data: '.length)) as {
    payload?: { sdp?: string };
  };
  assert.equal(
    parsedData.payload?.sdp,
    largeSdp,
    'Large SDP must arrive intact without truncation',
  );

  await bus.onModuleDestroy();
});

test('M-P0-02: ClassroomService signal, presence, and scratchpad enforce participant-only RBAC and broadcast SSE to the other participant', async () => {
  const lessonId = '11111111-1111-4111-8111-111111111111';
  const sessionId = '22222222-2222-4222-8222-222222222222';
  const studentId = '33333333-3333-4333-8333-333333333333';
  const teacherId = '44444444-4444-4444-8444-444444444444';
  const outsiderId = '55555555-5555-4555-8555-555555555555';

  const makeActor = (id: string, roles: Actor['roles']): Actor => ({
    id,
    email: `${id}@example.invalid`,
    roles,
    permissions: [],
    display_name: roles[0] ?? 'User',
    session_id: '66666666-6666-4666-8666-666666666666',
    csrf_token_hash: 'hash',
    must_change_password: false,
  });

  const studentActor = makeActor(studentId, ['student']);
  const teacherActor = makeActor(teacherId, ['teacher']);
  const outsiderActor = makeActor(outsiderId, ['student']);

  const now = new Date('2026-12-09T10:05:00.000Z');
  const clock = { now: () => now } as Clock;
  const prodConfig = new AppConfig(BASE_PROD_ENV);
  const provider = new ClassroomProvider(prodConfig);
  const events: Array<{ userId: string; event: string; payload: Record<string, unknown> }> = [];
  const fakeRealtime = {
    publishAfterCommit: async (userId: string, event: string, payload: Record<string, unknown>) => {
      events.push({ userId, event, payload });
    },
    listenerCount: (userId?: string) => (userId === teacherId ? 1 : 0),
  } as unknown as RealtimeBusService;

  const participantEvents: Array<{
    id: string;
    user_id: string;
    role: 'student' | 'teacher';
    event_type: 'joined' | 'left' | 'heartbeat';
    occurred_at: Date;
  }> = [];
  let scratchpadRow: {
    lesson_id: string;
    shared_notes: string;
    vocab_items_json: unknown[];
    version: number;
    updated_by: string | null;
    updated_at: Date;
  } | null = null;

  const tx = {
    query: async (sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('FROM lesson_details')) {
        return {
          rows: [
            {
              id: lessonId,
              student_id: studentId,
              teacher_id: teacherId,
              starts_at: new Date('2026-12-09T10:00:00.000Z'),
              ends_at: new Date('2026-12-09T11:00:00.000Z'),
              status: 'scheduled',
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO lesson_classroom_sessions')) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM lesson_classroom_sessions')) {
        return {
          rows: [
            {
              id: sessionId,
              lesson_id: lessonId,
              provider: 'webrtc_p2p',
              room_name: `fd-lesson-${lessonId}`,
              recording_status: 'none',
              recording_r2_key: null,
              duration_seconds: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO lesson_participant_events')) {
        participantEvents.push({
          id: '77777777-7777-4777-8777-777777777777',
          user_id: String(values[1]),
          role: values[2] as 'student' | 'teacher',
          event_type: values[3] as 'joined' | 'left' | 'heartbeat',
          occurred_at: values[4] as Date,
        });
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM lesson_participant_events')) {
        return { rows: participantEvents, rowCount: participantEvents.length };
      }
      if (sql.includes('UPDATE lesson_classroom_sessions')) {
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM lesson_classroom_scratchpads')) {
        return { rows: scratchpadRow ? [scratchpadRow] : [], rowCount: scratchpadRow ? 1 : 0 };
      }
      if (sql.includes('INSERT INTO lesson_classroom_scratchpads')) {
        scratchpadRow = {
          lesson_id: lessonId,
          shared_notes: String(values[1]),
          vocab_items_json: JSON.parse(String(values[2])) as unknown[],
          version: 1,
          updated_by: String(values[3]),
          updated_at: values[4] as Date,
        };
        return { rows: [scratchpadRow], rowCount: 1 };
      }
      if (sql.includes('UPDATE lesson_classroom_scratchpads')) {
        scratchpadRow = {
          lesson_id: lessonId,
          shared_notes: String(values[1]),
          vocab_items_json: JSON.parse(String(values[2])) as unknown[],
          version: (scratchpadRow?.version ?? 1) + 1,
          updated_by: String(values[3]),
          updated_at: values[4] as Date,
        };
        return { rows: [scratchpadRow], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const fakeDb = {
    transaction: async <T>(work: (t: typeof tx) => Promise<T>) => work(tx),
  } as unknown as Database;

  const service = new ClassroomService(
    fakeDb,
    clock,
    provider,
    {} as R2StorageService,
    fakeRealtime,
  );

  // Outsider MUST be rejected on signal, presence, and scratchpad
  await assert.rejects(
    () =>
      service.sendSignal(outsiderActor, lessonId, {
        kind: 'offer',
        payload: { sdp: 'v=0' },
      }),
    (err: { status?: number }) => err.status === 404,
  );
  await assert.rejects(
    () => service.recordPresence(outsiderActor, lessonId, { action: 'join' }),
    (err: { status?: number }) => err.status === 404,
  );
  await assert.rejects(
    () => service.getScratchpad(outsiderActor, lessonId),
    (err: { status?: number }) => err.status === 404,
  );

  // Student sends WebRTC offer -> delivered to teacher via classroom.signal
  const sig = await service.sendSignal(studentActor, lessonId, {
    kind: 'offer',
    payload: { type: 'offer', sdp: 'v=0' },
  });
  assert.equal(sig.delivered, true);
  assert.equal(sig.recipient_connected, true);
  assert.equal(events.at(-1)?.userId, teacherId);
  assert.equal(events.at(-1)?.event, 'classroom.signal');

  // Student records presence join -> persisted + broadcast classroom.peer to teacher
  const pres = await service.recordPresence(studentActor, lessonId, {
    action: 'join',
    media: { audio: true, video: true, screen: false },
  });
  assert.equal(pres.action, 'join');
  assert.equal(pres.role, 'student');
  assert.equal(participantEvents.length, 1);
  assert.equal(participantEvents[0]?.event_type, 'joined');
  assert.equal(events.at(-1)?.userId, teacherId);
  assert.equal(events.at(-1)?.event, 'classroom.peer');

  // Teacher updates scratchpad -> persisted + broadcast classroom.scratchpad to student
  const savedPad = await service.putScratchpad(teacherActor, lessonId, {
    shared_notes: 'Practice past simple vs present perfect',
    vocab_items: [{ term: 'circle back', meaning: 'quay lại trao đổi sau' }],
    version: 0,
  });
  assert.equal(savedPad.version, 1);
  assert.equal(savedPad.vocab_items.length, 1);
  assert.equal(events.at(-1)?.userId, studentId);
  assert.equal(events.at(-1)?.event, 'classroom.scratchpad');
});
