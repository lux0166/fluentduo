import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Response } from 'express';
import type { Actor, AuthRequest } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import {
  AUTH_FAILURE_LIMIT,
  MemoryThrottleStore,
} from '../../apps/api/src/shared/authorization/throttle-store';
import { SESSION_PROBE } from '../../apps/api/src/shared/authorization/route-metadata';
import { CsrfService } from '../../apps/api/src/modules/identity/application/csrf.service';
import type { SessionService } from '../../apps/api/src/modules/identity/application/session.service';
import { SessionGuard } from '../../apps/api/src/modules/identity/presentation/session.guard';
import { AuthController } from '../../apps/api/src/modules/identity/presentation/auth.controller';
import {
  hashToken,
  newToken,
  SESSION_COOKIE,
} from '../../apps/api/src/modules/identity/domain/session-tokens';
import {
  deliverNotification,
  deliverNotificationAndEmail,
  inferNotificationDeepLink,
} from '../../apps/api/src/modules/notifications/notifications.public';
import { AssignmentsService } from '../../apps/api/src/modules/learning/application/assignments.service';
import type {
  Assignment,
  AssignmentsRepository,
  Submission,
} from '../../apps/api/src/modules/learning/infrastructure/assignments.repository';
import type { SubmissionCyclesRepository } from '../../apps/api/src/modules/learning/infrastructure/submission-cycles.repository';

class FixedClock extends Clock {
  time = Date.parse('2026-12-10T08:00:00.000Z');
  override now(): Date {
    return new Date(this.time);
  }
}

function makeFakeResponse() {
  const headers: Record<string, string> = {};
  const clearedCookies: string[] = [];
  let statusCode = 200;
  const response = {
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    clearCookie(name: string) {
      clearedCookies.push(name);
      return response;
    },
    status(code: number) {
      statusCode = code;
      return response;
    },
  } as unknown as Response;
  return {
    response,
    getStatus: () => statusCode,
    getHeader: (name: string) => headers[name.toLowerCase()],
    getClearedCookies: () => clearedCookies,
  };
}

function makeReflector(): ConstructorParameters<typeof SessionGuard>[0] {
  return {
    getAllAndOverride: (key: string, targets: unknown[]) => {
      for (const target of targets) {
        if (target && (typeof target === 'function' || typeof target === 'object')) {
          const val = Reflect.getMetadata(key, target);
          if (val !== undefined) return val;
        }
      }
      return undefined;
    },
  } as unknown as ConstructorParameters<typeof SessionGuard>[0];
}

function makeExecutionContext(
  req: AuthRequest,
  handler: unknown,
  targetClass: unknown,
): Parameters<SessionGuard['canActivate']>[0] {
  return {
    getHandler: () => handler,
    getClass: () => targetClass,
    switchToHttp: () => ({
      getRequest: () => req,
    }),
  } as unknown as Parameters<SessionGuard['canActivate']>[0];
}

function makeAuthRequest(options: {
  method?: string;
  headers?: Record<string, string>;
  cookies?: Record<string, string>;
  ip?: string;
}): AuthRequest {
  const normalized: Record<string, string> = {};
  for (const [key, value] of Object.entries(options.headers ?? {})) {
    normalized[key.toLowerCase()] = value;
  }
  return {
    method: options.method ?? 'GET',
    ip: options.ip ?? '198.51.100.25',
    cookies: options.cookies ?? {},
    get: (name: string) => normalized[name.toLowerCase()],
  } as unknown as AuthRequest;
}

test('SessionGuard + AuthController.me silent probe returns 204 without auth-failure penalty when no cookie is present, preserves 401 without probe header, and throttles invalid cookies', async () => {
  const clock = new FixedClock();
  const config = new AppConfig({
    APP_ORIGIN: 'https://test.fluentduo.tech',
    DATABASE_URL: 'postgresql://unused',
    CSRF_SECRET: 'unit-fixture-secret-with-at-least-32-chars',
  });
  const csrf = new CsrfService(config, clock);
  const store = new MemoryThrottleStore();
  const validToken = newToken();
  const validActor: Actor = {
    id: '00000000-0000-4000-8000-000000000111',
    display_name: 'Student Probe',
    email: 'student@example.invalid',
    roles: ['student'],
    permissions: [],
    session_id: '00000000-0000-4000-8000-000000000222',
    csrf_token_hash: hashToken(newToken()),
    must_change_password: false,
    mfa_verified: true,
  };
  let resolveCalls = 0;
  const fakeSessions = {
    sessionTokenHash: (req: AuthRequest) => {
      const token = req.cookies?.[SESSION_COOKIE];
      return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token)
        ? hashToken(token)
        : undefined;
    },
    resolve: async (req: AuthRequest) => {
      resolveCalls += 1;
      return req.cookies?.[SESSION_COOKIE] === validToken ? validActor : undefined;
    },
    me: async (actor: Actor) => ({
      id: actor.id,
      email: 'student@example.invalid',
      display_name: 'Student Probe',
      roles: actor.roles,
      permissions: [],
      admin_roles: [],
      must_change_password: false,
      status: 'active',
      version: 1,
      created_at: clock.now().toISOString(),
    }),
  } as unknown as SessionService;

  const reflector = makeReflector();
  assert.equal(Reflect.getMetadata(SESSION_PROBE, AuthController.prototype.me), true);

  const guard = new SessionGuard(reflector, fakeSessions, csrf, clock, store);
  const controller = new AuthController(fakeSessions, csrf, clock, store);

  // 1. Silent probe without cookie -> allowed without calling resolve() or recording auth failure, returns 204 + no-store
  const anonProbeReq = makeAuthRequest({ headers: { 'x-session-probe': '1' } });
  const anonProbeCtx = makeExecutionContext(
    anonProbeReq,
    AuthController.prototype.me,
    AuthController,
  );
  assert.equal(await guard.canActivate(anonProbeCtx), true);
  assert.equal(anonProbeReq.actor, undefined);
  assert.equal(resolveCalls, 0);
  const anonRes = makeFakeResponse();
  const anonBody = await controller.me(anonProbeReq, anonRes.response);
  assert.equal(anonBody, undefined);
  assert.equal(anonRes.getStatus(), 204);
  assert.equal(anonRes.getHeader('cache-control'), 'no-store');
  assert.equal(anonRes.getHeader('vary'), 'Cookie, X-Session-Probe');
  assert.deepEqual(anonRes.getClearedCookies(), []);

  // 1b. Silent probe with a stale/expired cookie clears the dead HttpOnly cookie on 204
  const staleProbeReq = makeAuthRequest({
    headers: { 'x-session-probe': '1' },
    cookies: { [SESSION_COOKIE]: newToken() },
  });
  const staleProbeRes = makeFakeResponse();
  const staleProbeBody = await controller.me(staleProbeReq, staleProbeRes.response);
  assert.equal(staleProbeBody, undefined);
  assert.equal(staleProbeRes.getStatus(), 204);
  assert.deepEqual(staleProbeRes.getClearedCookies(), [SESSION_COOKIE]);

  // 2. Non-probe GET /auth/me without cookie -> preserves 401 UNAUTHENTICATED
  const plainReq = makeAuthRequest({});
  const plainCtx = makeExecutionContext(plainReq, AuthController.prototype.me, AuthController);
  await assert.rejects(
    () => guard.canActivate(plainCtx),
    (err: unknown) =>
      err instanceof AppError && err.status === 401 && err.code === 'UNAUTHENTICATED',
  );
  assert.equal(resolveCalls, 1);

  // 3. POST with x-session-probe: 1 is NOT treated as a silent probe
  const postProbeReq = makeAuthRequest({
    method: 'POST',
    headers: { 'x-session-probe': '1' },
  });
  const postProbeCtx = makeExecutionContext(
    postProbeReq,
    AuthController.prototype.me,
    AuthController,
  );
  await assert.rejects(
    () => guard.canActivate(postProbeCtx),
    (err: unknown) =>
      err instanceof AppError && err.status === 401 && err.code === 'UNAUTHENTICATED',
  );

  // 4. Valid cookie + x-session-probe: 1 -> attaches actor and returns 200 user
  const authedReq = makeAuthRequest({
    headers: { 'x-session-probe': '1' },
    cookies: { [SESSION_COOKIE]: validToken },
  });
  const authedCtx = makeExecutionContext(authedReq, AuthController.prototype.me, AuthController);
  assert.equal(await guard.canActivate(authedCtx), true);
  assert.equal(authedReq.actor?.id, validActor.id);
  const authedRes = makeFakeResponse();
  const authedBody = await controller.me(authedReq, authedRes.response);
  assert.equal(authedRes.getStatus(), 200);
  assert.equal(authedRes.getHeader('cache-control'), 'no-store');
  assert.equal(authedBody?.id, validActor.id);

  // 5. Invalid cookie with x-session-probe: 1 -> still counts toward auth-failure throttle (returns 204 until limit, then 429)
  const freshStore = new MemoryThrottleStore();
  const throttledGuard = new SessionGuard(reflector, fakeSessions, csrf, clock, freshStore);
  const badCookieReq = makeAuthRequest({
    ip: '198.51.100.77',
    headers: { 'x-session-probe': '1' },
    cookies: { [SESSION_COOKIE]: newToken() },
  });
  const badCookieCtx = makeExecutionContext(
    badCookieReq,
    AuthController.prototype.me,
    AuthController,
  );
  for (let i = 0; i < AUTH_FAILURE_LIMIT; i += 1) {
    assert.equal(await throttledGuard.canActivate(badCookieCtx), true);
  }
  await assert.rejects(
    () => throttledGuard.canActivate(badCookieCtx),
    (err: unknown) => err instanceof AppError && err.status === 429 && err.code === 'RATE_LIMITED',
  );
});

test('deliverNotification includes truncated body in pg_notify realtime payload', async () => {
  const notifyPayloads: Array<Record<string, unknown>> = [];
  const fakeTx = {
    query: async (sql: string, params?: unknown[]) => {
      if (sql.includes('INSERT INTO notifications')) {
        return { rows: [{ id: '00000000-0000-4000-8000-000000000901' }] };
      }
      if (sql.includes('pg_notify')) {
        const parsed = JSON.parse(String(params?.[1] ?? '{}')) as Record<string, unknown>;
        notifyPayloads.push(parsed);
        return { rows: [] };
      }
      return { rows: [] };
    },
  } as unknown as SqlClient;

  const longBody = 'A'.repeat(300);
  await deliverNotification(fakeTx, {
    userId: '00000000-0000-4000-8000-000000000301',
    dedupeKey: 'assignment:00000000-0000-4000-8000-000000000401:created:student',
    title: 'Bài tập mới được giao',
    body: longBody,
    actionUrl:
      '/student/bai-tap/00000000-0000-4000-8000-000000000401?ho-so=00000000-0000-4000-8000-000000000501',
    entityType: 'assignment',
    entityId: '00000000-0000-4000-8000-000000000401',
    now: new Date('2026-12-10T08:00:00.000Z'),
  });

  assert.equal(notifyPayloads.length, 1);
  const data = notifyPayloads[0]?.data as Record<string, unknown>;
  assert.equal(data.title, 'Bài tập mới được giao');
  assert.equal(typeof data.body, 'string');
  assert.equal((data.body as string).length, 240);
  assert.equal(
    data.action_url,
    '/student/bai-tap/00000000-0000-4000-8000-000000000401?ho-so=00000000-0000-4000-8000-000000000501',
  );
  assert.equal(data.entity_type, 'assignment');
  assert.equal(data.entity_id, '00000000-0000-4000-8000-000000000401');
});

test('AssignmentsService emits accurate deep-link notifications and email outbox entries across create, update, remove, submit, and review', async () => {
  const clock = new FixedClock();
  const config = new AppConfig({
    APP_ORIGIN: 'https://test.fluentduo.tech',
    DATABASE_URL: 'postgresql://unused',
    CSRF_SECRET: 'unit-fixture-secret-with-at-least-32-chars',
  });
  const teacherId = '00000000-0000-4000-8000-000000001001';
  const studentId = '00000000-0000-4000-8000-000000001002';
  const enrollmentId = '00000000-0000-4000-8000-000000001003';
  const submissionId = '00000000-0000-4000-8000-000000001004';
  const teacherActor: Actor = {
    id: teacherId,
    display_name: 'Teacher Test',
    email: 'teacher@example.invalid',
    roles: ['teacher'],
    permissions: [],
    session_id: '00000000-0000-4000-8000-000000001010',
    csrf_token_hash: hashToken(newToken()),
    must_change_password: false,
    mfa_verified: true,
  };
  const studentActor: Actor = {
    id: studentId,
    display_name: 'Student Test',
    email: 'student@example.invalid',
    roles: ['student'],
    permissions: [],
    session_id: '00000000-0000-4000-8000-000000001011',
    csrf_token_hash: hashToken(newToken()),
    must_change_password: false,
    mfa_verified: true,
  };

  interface RecordedNotification {
    userId: unknown;
    title: unknown;
    body: unknown;
    actionUrl: unknown;
    entityType: unknown;
    entityId: unknown;
  }
  const notifications: RecordedNotification[] = [];
  const emails: Array<{ toEmail: unknown; templateKey: unknown; subject: unknown }> = [];

  const assignments = new Map<string, Assignment>();
  const submissions = new Map<string, Submission>();

  const fakeTx = {
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM enrollments')) {
        return {
          rows: [
            {
              id: enrollmentId,
              student_id: studentId,
              mentor_id: teacherId,
              status: 'active',
              onboarding_status: 'ready',
              version: 1,
            },
          ],
        };
      }
      if (sql.includes('SELECT email FROM users WHERE id=$1')) {
        return {
          rows: [
            {
              email:
                params[0] === studentId ? 'student@example.invalid' : 'teacher@example.invalid',
            },
          ],
        };
      }
      if (sql.includes('FROM notification_preferences')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO notifications')) {
        notifications.push({
          userId: params[1],
          title: params[4],
          body: params[5],
          actionUrl: params[7],
          entityType: params[8],
          entityId: params[9],
        });
        return { rows: [{ id: params[0] }] };
      }
      if (sql.includes('INSERT INTO email_outbox')) {
        emails.push({
          toEmail: params[2],
          templateKey: params[3],
          subject: params[4],
        });
        return { rows: [{ id: params[0] }] };
      }
      if (sql.includes('INSERT INTO audit_events') || sql.includes('pg_notify')) {
        return { rows: [] };
      }
      return { rows: [] };
    },
  } as unknown as SqlClient;

  const fakeDb = {
    transaction: async <T>(fn: (tx: SqlClient) => Promise<T>) => fn(fakeTx),
    query: fakeTx.query,
  } as unknown as Database;

  const fakeRepo = {
    create: async (
      _tx: SqlClient,
      input: {
        enrollment_id: string;
        lesson_id?: string | undefined;
        title: string;
        instructions: string;
        due_at: string;
        focus_skill?: Assignment['focus_skill'] | undefined;
      },
      actorId: string,
      now: Date,
      id: string,
    ) => {
      const dueDate = new Date(input.due_at);
      assignments.set(id, {
        id,
        enrollment_id: input.enrollment_id,
        lesson_id: input.lesson_id ?? null,
        teacher_id: actorId,
        focus_skill: input.focus_skill ?? null,
        title: input.title,
        instructions: input.instructions,
        due_at: dueDate,
        action_due_at: dueDate,
        submission_state: 'not_submitted',
        version: 1,
        created_at: now.toISOString(),
      });
    },
    find: async (_tx: SqlClient, id: string) => assignments.get(id),
    update: async (
      _tx: SqlClient,
      id: string,
      patch: {
        title: string;
        instructions: string;
        due_at: Date | string;
        focus_skill: Assignment['focus_skill'];
      },
    ) => {
      const current = assignments.get(id);
      if (current) {
        const dueDate = patch.due_at instanceof Date ? patch.due_at : new Date(patch.due_at);
        assignments.set(id, {
          ...current,
          title: patch.title,
          instructions: patch.instructions,
          due_at: dueDate,
          action_due_at: dueDate,
          focus_skill: patch.focus_skill,
          version: current.version + 1,
        });
      }
    },
    softDelete: async (_tx: SqlClient, id: string) => assignments.delete(id),
    submission: async (_tx: SqlClient, assignmentId: string) =>
      submissions.get(assignmentId) ?? null,
    submissionRecord: async () => null,
    submissionById: async (_tx: SqlClient, id: string) =>
      [...submissions.values()].find((item) => item.id === id) ?? null,
    submit: async (
      _tx: SqlClient,
      assignmentId: string,
      answerText: string,
      answerUrl: string | null,
      now: Date,
    ) => {
      submissions.set(assignmentId, {
        id: submissionId,
        assignment_id: assignmentId,
        student_id: studentId,
        answer_text: answerText,
        answer_url: answerUrl,
        score: null,
        feedback: null,
        reviewer_id: null,
        attempt_no: 1,
        submitted_at: now,
        reviewed_at: null,
        revision_request_id: null,
        revision_instructions: null,
        revision_due_at: null,
        version: 1,
      });
      const task = assignments.get(assignmentId);
      if (task) assignments.set(assignmentId, { ...task, submission_state: 'submitted' });
    },
    review: async (
      _tx: SqlClient,
      id: string,
      reviewerId: string,
      score: number,
      feedback: string,
      now: Date,
    ) => {
      const sub = [...submissions.values()].find((item) => item.id === id);
      if (sub) {
        submissions.set(sub.assignment_id, {
          ...sub,
          score,
          feedback,
          reviewer_id: reviewerId,
          reviewed_at: now,
          version: sub.version + 1,
        });
      }
    },
  } as unknown as AssignmentsRepository;

  const fakeCycles = {
    openRevision: async () => undefined,
    recordAttempt: async () => undefined,
    recordReview: async () => undefined,
  } as unknown as SubmissionCyclesRepository;

  const service = new AssignmentsService(
    fakeDb,
    clock,
    fakeRepo,
    new Pagination(config),
    fakeCycles,
  );

  // 1. Create assignment -> notifies student with deep link + enqueues assignment.created email
  const created = await service.create(teacherActor, {
    enrollment_id: enrollmentId,
    title: 'IELTS Task 2 Essay',
    instructions: 'Write 250 words about remote work.',
    due_at: '2026-12-15T14:00:00.000Z',
    focus_skill: 'writing',
  });
  assert.equal(notifications.length, 1);
  assert.equal(notifications[0]?.userId, studentId);
  assert.equal(notifications[0]?.actionUrl, `/student/bai-tap/${created.id}?ho-so=${enrollmentId}`);
  assert.equal(notifications[0]?.entityType, 'assignment');
  assert.equal(notifications[0]?.entityId, created.id);
  assert.match(String(notifications[0]?.body), /IELTS Task 2 Essay/);
  assert.equal(emails.length, 1);
  assert.equal(emails[0]?.toEmail, 'student@example.invalid');
  assert.equal(emails[0]?.templateKey, 'assignment.created');

  // 2. Update assignment -> notifies student with exact assignment deep link
  await service.update(teacherActor, created.id, {
    title: 'IELTS Task 2 Essay (Updated)',
    version: 1,
  });
  assert.equal(notifications.length, 2);
  assert.equal(notifications[1]?.actionUrl, `/student/bai-tap/${created.id}?ho-so=${enrollmentId}`);
  assert.equal(notifications[1]?.entityId, created.id);

  // 3. Submit assignment -> notifies teacher with /teacher/hoc-vien/bai-tap/:assignmentId?ho-so=:enrollmentId (NOT submissionId!)
  await service.submit(studentActor, created.id, {
    answer_text: 'Remote work improves flexibility and reduces commute time.',
    answer_url: null,
    version: 0,
  });
  assert.equal(notifications.length, 3);
  assert.equal(notifications[2]?.userId, teacherId);
  assert.equal(
    notifications[2]?.actionUrl,
    `/teacher/hoc-vien/bai-tap/${created.id}?ho-so=${enrollmentId}`,
  );
  assert.equal(notifications[2]?.entityType, 'assignment');
  assert.equal(notifications[2]?.entityId, created.id);

  // 4. Review assignment -> notifies student with score & assignment deep link
  await service.review(teacherActor, submissionId, {
    score: 88,
    feedback: 'Clear thesis and strong examples.',
    version: 1,
  });
  assert.equal(notifications.length, 4);
  assert.equal(notifications[3]?.userId, studentId);
  assert.equal(notifications[3]?.actionUrl, `/student/bai-tap/${created.id}?ho-so=${enrollmentId}`);
  assert.equal(notifications[3]?.entityType, 'assignment');
  assert.equal(notifications[3]?.entityId, created.id);
  assert.match(String(notifications[3]?.body), /88\/100/);

  // 5. Remove unsubmitted assignment -> notifies student with list URL /student/bai-tap?ho-so=:enrollmentId (NOT deleted ID!)
  const toDelete = await service.create(teacherActor, {
    enrollment_id: enrollmentId,
    title: 'Draft Task To Recall',
    instructions: 'Temporary homework task.',
    due_at: '2026-12-16T14:00:00.000Z',
  });
  await service.remove(teacherActor, toDelete.id);
  const removeNotif = notifications[notifications.length - 1];
  assert.equal(removeNotif?.userId, studentId);
  assert.equal(removeNotif?.actionUrl, `/student/bai-tap?ho-so=${enrollmentId}`);
  assert.doesNotMatch(String(removeNotif?.actionUrl), new RegExp(toDelete.id));
});

test('inferNotificationDeepLink classifies revision: keys as assignment and deliverNotificationAndEmail forwards action_url to email_outbox', async () => {
  const assignmentId = '00000000-0000-4000-8000-000000007701';
  const revisionId = '00000000-0000-4000-8000-000000007702';
  const inferred = inferNotificationDeepLink({
    dedupeKey: `revision:${revisionId}:requested:student-1`,
    lessonId: null,
    payload: { assignment_id: assignmentId },
  });
  assert.equal(inferred.entityType, 'assignment');
  assert.equal(inferred.entityId, assignmentId);
  assert.equal(inferred.actionUrl, `/bai-tap/${assignmentId}`);

  const outboxPayloads: Array<Record<string, unknown>> = [];
  const fakeTx = {
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('INSERT INTO notifications')) {
        return { rows: [{ id: '00000000-0000-4000-8000-000000007799' }] };
      }
      if (sql.includes('SELECT email FROM users WHERE id=$1')) {
        return { rows: [{ email: 'teacher@example.invalid' }] };
      }
      if (sql.includes('FROM notification_preferences')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO email_outbox')) {
        outboxPayloads.push(JSON.parse(String(params[5] ?? '{}')) as Record<string, unknown>);
        return { rows: [{ id: params[0] }] };
      }
      return { rows: [] };
    },
  } as unknown as SqlClient;

  await deliverNotificationAndEmail(fakeTx, {
    userId: '00000000-0000-4000-8000-000000007710',
    lessonId: '00000000-0000-4000-8000-000000007711',
    dedupeKey: 'lesson:00000000-0000-4000-8000-000000007711:booked:teacher',
    title: 'Buổi học mới đã được đặt',
    body: 'Bạn có buổi học mới.',
    templateKey: 'lesson.booked',
    category: 'booking',
    actionUrl: '/teacher/buoi-hoc/00000000-0000-4000-8000-000000007711',
    entityType: 'lesson',
    entityId: '00000000-0000-4000-8000-000000007711',
    now: new Date('2026-12-10T08:00:00.000Z'),
  });

  assert.equal(outboxPayloads.length, 1);
  assert.equal(
    outboxPayloads[0]?.action_url,
    '/teacher/buoi-hoc/00000000-0000-4000-8000-000000007711',
  );
});
