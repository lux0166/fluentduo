import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { normalizeCertifications } from '../../apps/api/src/modules/academics/academics.repository';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import { AuthController } from '../../apps/api/src/modules/identity/presentation/auth.controller';
import { RealtimeBusService } from '../../apps/api/src/shared/realtime/realtime-bus.service';

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const MENTOR_ID = '22222222-2222-4222-8222-222222222222';
const UNRELATED_TEACHER_ID = '44444444-4444-4444-8444-444444444444';
const ENROLLMENT_ID = '55555555-5555-4555-8555-555555555555';
const SESSION_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SESSION_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SESSION_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function makeActor(
  id: string,
  role: 'student' | 'teacher' | 'admin',
  sessionId = SESSION_A,
): Actor {
  return {
    id,
    email: `${role}-${id.slice(0, 4)}@example.invalid`,
    roles: [role],
    permissions: role === 'admin' ? ['academics.view', 'academics.manage'] : [],
    display_name: `User ${role}`,
    session_id: sessionId,
    csrf_token_hash: 'test',
    must_change_password: false,
  };
}

test('normalizeCertifications handles legacy string arrays, structured objects, and skips empty entries', () => {
  assert.deepEqual(normalizeCertifications(['TESOL', '  IELTS 8.0  ', '', '   ']), [
    { title: 'TESOL', issuer: null, year: null },
    { title: 'IELTS 8.0', issuer: null, year: null },
  ]);

  assert.deepEqual(
    normalizeCertifications([
      { title: 'CELTA', issuer: 'Cambridge', year: 2021 },
      { title: '  ', issuer: 'Ignored', year: 2020 },
      { title: 'TEFL', issuer: '  ', year: 'not-a-year' },
      'IELTS 8.5',
      null,
      42,
      [],
    ]),
    [
      { title: 'CELTA', issuer: 'Cambridge', year: 2021 },
      { title: 'TEFL', issuer: null, year: null },
      { title: 'IELTS 8.5', issuer: null, year: null },
    ],
  );

  assert.deepEqual(normalizeCertifications(null), []);
  assert.deepEqual(normalizeCertifications('not-an-array'), []);
});

test('FirstConversationAssessmentService.get returns 200 with session:null when enrollment exists but student has no placement record yet', async () => {
  const mentor = makeActor(MENTOR_ID, 'teacher');
  const unrelated = makeActor(UNRELATED_TEACHER_ID, 'teacher');

  const fakeDb = {
    async query(sql: string) {
      if (sql.includes('FROM enrollments')) {
        return {
          rows: [
            {
              id: ENROLLMENT_ID,
              student_id: STUDENT_ID,
              mentor_id: MENTOR_ID,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM lessons')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('FROM first_conversation_sessions')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('FROM first_conversation_assessments')) {
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const svc = new FirstConversationAssessmentService(
    fakeDb as never,
    {
      env: {
        FIRST_CONVERSATION_ENABLED: true,
        FIRST_CONVERSATION_ASSESSMENT_ENABLED: true,
        NODE_ENV: 'test',
      },
    } as never,
    {} as never,
    {
      refreshConfig: async () => ({
        ai_enabled: false,
        execution_mode: 'fixture',
        audio_mode: 'disabled',
        provider: 'deterministic_fixture',
        api_key: null,
        api_url: null,
        audio_provider: null,
        audio_provider_explicit: false,
        audio_api_key: null,
        max_audio_bytes: 5 * 1024 * 1024,
      }),
    } as never,
  );

  const result = await svc.get(mentor, ENROLLMENT_ID);
  assert.equal(result.session, null);
  assert.equal(result.deep_exam, null);
  assert.equal(result.ai_exam, null);
  assert.equal(result.onboarding_step, 'portrait');

  await assert.rejects(
    () => svc.get(unrelated, ENROLLMENT_ID),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
});

test('RealtimeBusService.closeSessionStreams ends only the logged-out session SSE stream with session.ended event', async () => {
  const bus = new RealtimeBusService(
    { env: { DATABASE_URL: 'postgres://user:pass@localhost:5432/test' } } as never,
    {} as never,
  );

  function createFakeStream() {
    const req = new EventEmitter() as EventEmitter & { destroyed: boolean };
    req.destroyed = false;
    const chunks: string[] = [];
    const res = new EventEmitter() as EventEmitter & {
      writableEnded: boolean;
      destroyed: boolean;
      statusCode: number;
      headers: Record<string, string>;
      status: (code: number) => unknown;
      setHeader: (k: string, v: string) => void;
      flushHeaders: () => void;
      setTimeout: (ms: number) => void;
      write: (chunk: string) => boolean;
      end: (chunk?: string) => void;
    };
    const endChunks: string[] = [];
    res.writableEnded = false;
    res.destroyed = false;
    res.statusCode = 200;
    res.headers = {};
    res.status = (code: number) => {
      res.statusCode = code;
      return res;
    };
    res.setHeader = (k: string, v: string) => {
      res.headers[k] = v;
    };
    res.flushHeaders = () => undefined;
    res.setTimeout = () => undefined;
    res.write = (chunk: string) => {
      chunks.push(chunk);
      return true;
    };
    res.end = (chunk?: string) => {
      if (chunk) {
        chunks.push(chunk);
        endChunks.push(chunk);
      }
      res.writableEnded = true;
    };
    return { req, res, chunks, endChunks };
  }

  const streamA = createFakeStream();
  const streamB = createFakeStream();
  const streamOtherUser = createFakeStream();

  bus.openStream(STUDENT_ID, streamA.req as never, streamA.res as never, SESSION_A);
  bus.openStream(STUDENT_ID, streamB.req as never, streamB.res as never, SESSION_B);
  bus.openStream(MENTOR_ID, streamOtherUser.req as never, streamOtherUser.res as never, SESSION_C);
  assert.equal(bus.activeStreamCount(), 3);

  // Simulate logout through AuthController for SESSION_A only
  let loggedOutSession = '';
  let revokedOthersActor = '';
  let clearedCookie = '';
  const controller = new AuthController(
    {
      logout: async (actor: Actor) => {
        loggedOutSession = actor.session_id;
      },
      revokeOtherSessions: async (actor: Actor) => {
        revokedOthersActor = actor.session_id;
      },
    } as never,
    {} as never,
    { now: () => new Date() } as never,
    undefined,
    undefined,
    bus,
  );

  await controller.logout(
    { actor: makeActor(STUDENT_ID, 'student', SESSION_A) } as never,
    {
      clearCookie: (name: string) => {
        clearedCookie = name;
      },
    } as never,
  );

  assert.equal(loggedOutSession, SESSION_A);
  assert.ok(clearedCookie.length > 0);
  assert.equal(streamA.res.writableEnded, true);
  assert.ok(
    streamA.endChunks.some((chunk) => chunk.includes('event: session.ended')),
    'Expected session.ended event delivered atomically via res.end()',
  );
  assert.equal(streamB.res.writableEnded, false, 'Other device session stream must remain active');
  assert.equal(streamOtherUser.res.writableEnded, false, 'Other user stream must remain active');
  assert.equal(bus.activeStreamCount(), 2);

  // Open a new session for STUDENT_ID and revoke other sessions -> closes SESSION_B only
  const streamD = createFakeStream();
  const SESSION_D = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
  bus.openStream(STUDENT_ID, streamD.req as never, streamD.res as never, SESSION_D);
  assert.equal(bus.activeStreamCount(), 3);

  await controller.revokeOtherSessions({
    actor: makeActor(STUDENT_ID, 'student', SESSION_D),
  } as never);

  assert.equal(revokedOthersActor, SESSION_D);
  assert.equal(streamB.res.writableEnded, true);
  assert.ok(streamB.endChunks.some((chunk) => chunk.includes('event: session.ended')));
  assert.equal(streamD.res.writableEnded, false, 'Current session stream must remain active');
  assert.equal(streamOtherUser.res.writableEnded, false, 'Other user stream must remain active');
  assert.equal(bus.activeStreamCount(), 2);

  await bus.onModuleDestroy();
});
