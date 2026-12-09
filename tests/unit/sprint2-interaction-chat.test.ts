import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import type { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import type { RealtimeBusService } from '../../apps/api/src/shared/realtime/realtime-bus.service';
import type { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import { ChatRepository } from '../../apps/api/src/modules/messaging/chat.repository';
import { ChatService } from '../../apps/api/src/modules/messaging/chat.service';

const BASE_DEV_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
  APP_ORIGIN: 'https://localhost:8443',
  CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
};

const studentActor: Actor = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'student@example.invalid',
  roles: ['student'],
  permissions: [],
  display_name: 'Học viên A',
  session_id: 's1',
  csrf_token_hash: 'h1',
  must_change_password: false,
};

const teacherId = '22222222-2222-4222-8222-222222222222';
const threadId = '33333333-3333-4333-8333-333333333333';
const enrollmentId = '44444444-4444-4444-8444-444444444444';

test('M-P1-07 & M-P2-15: ChatService rejects nonexistent/cross-enrollment attachment_id with 422, blocks closed enrollments with 409, debounces emails 15m, and emits chat.message to both tabs + chat.read', async () => {
  let now = new Date('2026-12-09T10:00:00.000Z');
  const clock = { now: () => now } as Clock;
  const ssePublished: Array<{ userId: string; event: string; payload: Record<string, unknown> }> =
    [];
  const realtime = {
    publishAfterCommit: async (userId: string, event: string, payload: Record<string, unknown>) => {
      ssePublished.push({ userId, event, payload });
    },
  } as unknown as RealtimeBusService;

  let enrollmentStatus: 'active' | 'paused' | 'closed' = 'active';
  let lastTeacherEmailNotifiedAt: Date | null = null;
  const validAttachmentIds = new Set<string>(['55555555-5555-4555-8555-555555555555']);
  let outboxEnqueues = 0;

  const tx: SqlClient = {
    query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('INSERT INTO notifications')) {
        return { rows: [{ id: String(values[0]) }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('SELECT email FROM users')) {
        return { rows: [{ email: 'teacher@example.com' }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('FROM notification_preferences')) {
        return { rows: [] as T[], rowCount: 0 };
      }
      if (sql.includes('INSERT INTO email_outbox')) {
        outboxEnqueues += 1;
        return { rows: [{ id: String(values[0]) }] as unknown as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const fakeRepo = {
    requireAuthorizedThread: async () => ({
      id: threadId,
      enrollment_id: enrollmentId,
      student_id: studentActor.id,
      teacher_id: teacherId,
      enrollment_status: enrollmentStatus,
      last_student_email_notified_at: null,
      last_teacher_email_notified_at: lastTeacherEmailNotifiedAt,
    }),
    verifyAttachmentForEnrollment: async (_t: SqlClient, attId: string, enrId: string) =>
      enrId === enrollmentId && validAttachmentIds.has(attId),
    markEmailNotified: async (
      _t: SqlClient,
      _tid: string,
      role: 'student' | 'teacher',
      at: Date,
    ) => {
      if (role === 'teacher') lastTeacherEmailNotifiedAt = at;
    },
    insertMessage: async (_t: SqlClient, input: { body: string; attachmentId?: string }) => ({
      id: '66666666-6666-4666-8666-666666666666',
      thread_id: threadId,
      sender_id: studentActor.id,
      sender_name: studentActor.display_name,
      body: input.body,
      attachment_id: input.attachmentId ?? null,
      read_at: null,
      created_at: now.toISOString(),
    }),
    markThreadRead: async () => 2,
  } as unknown as ChatRepository;

  const fakeIdem = {
    execute: async (
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _input: unknown,
      work: (t: SqlClient) => Promise<unknown>,
    ) => work(tx),
  } as unknown as Idempotency;
  const fakeDb = {
    transaction: async <T>(work: (t: SqlClient) => Promise<T>) => work(tx),
  } as unknown as Database;

  const service = new ChatService(fakeDb, clock, fakeIdem, fakeRepo, realtime);

  // 1. Nonexistent/foreign attachment_id MUST be rejected with 422
  await assert.rejects(
    () =>
      service.sendMessage(
        studentActor,
        threadId,
        { body: 'bad file', attachment_id: '00000000-0000-4000-8000-000000000001' },
        'k1',
      ),
    (err: { status?: number }) => err.status === 422,
  );

  // 2. Valid attachment_id succeeds, sends 1 email, emits chat.message to BOTH teacher and sender tabs
  const res1 = await service.sendMessage(
    studentActor,
    threadId,
    { body: 'msg 1', attachment_id: '55555555-5555-4555-8555-555555555555' },
    'k2',
  );
  assert.equal(res1.status, 201);
  assert.equal(outboxEnqueues, 1);
  assert.deepEqual(
    ssePublished.filter((e) => e.event === 'chat.message').map((e) => e.userId),
    [teacherId, studentActor.id],
  );

  // 3. Second message 2 minutes later is debounced -> 0 additional email_outbox rows
  now = new Date('2026-12-09T10:02:00.000Z');
  await service.sendMessage(studentActor, threadId, { body: 'msg 2' }, 'k3');
  assert.equal(outboxEnqueues, 1, 'Chat email must be debounced within 15 minutes');

  // 4. Third message 16 minutes later -> sends 1 fresh email
  now = new Date('2026-12-09T10:16:00.000Z');
  await service.sendMessage(studentActor, threadId, { body: 'msg 3' }, 'k4');
  assert.equal(outboxEnqueues, 2, 'Chat email should fire again after 15 minute cooldown');

  // 5. Closed enrollment blocks sending with 409 ENROLLMENT_CLOSED
  enrollmentStatus = 'closed';
  await assert.rejects(
    () => service.sendMessage(studentActor, threadId, { body: 'after close' }, 'k5'),
    (err: { status?: number; code?: string }) =>
      err.status === 409 && err.code === 'ENROLLMENT_CLOSED',
  );

  // 6. markRead emits SSE chat.read to both participants
  enrollmentStatus = 'active';
  ssePublished.length = 0;
  const readRes = await service.markRead(studentActor, threadId);
  assert.equal(readRes.updated_count, 2);
  assert.deepEqual(
    ssePublished.filter((e) => e.event === 'chat.read').map((e) => e.userId),
    [teacherId, studentActor.id],
  );
});

test('M-P1-20 & M-P2-20: ChatRepository sorts listThreads by COALESCE(last_message_at, created_at) DESC and computes unread-count', async () => {
  const capturedSql: string[] = [];
  const fakeSql: SqlClient = {
    query: async <T extends object>(sql: string) => {
      capturedSql.push(sql);
      if (sql.includes('unread_chat_count')) {
        return {
          rows: [{ unread_chat_count: 7, unread_threads_count: 3 }] as unknown as T[],
          rowCount: 1,
        };
      }
      return {
        rows: [
          {
            id: threadId,
            enrollment_id: enrollmentId,
            student_id: studentActor.id,
            teacher_id: teacherId,
            student_name: 'S',
            teacher_name: 'T',
            course_title: 'C',
            last_message_at: '2026-12-09T12:00:00.000000Z',
            last_message_body: 'hi',
            last_message_sender_id: teacherId,
            unread_count: 1,
            created_at: '2026-10-01T00:00:00.000000Z',
            activity_at: '2026-12-09T12:00:00.000000Z',
          },
        ] as unknown as T[],
        rowCount: 1,
      };
    },
  };
  const cfg = new AppConfig(BASE_DEV_ENV);
  const repo = new ChatRepository(fakeSql as unknown as Database, new Pagination(cfg));

  const page = await repo.listThreads(fakeSql, studentActor, { limit: 10 });
  assert.equal(page.items.length, 1);
  assert.equal('activity_at' in (page.items[0] as unknown as Record<string, unknown>), false);
  assert.match(
    capturedSql[0] ?? '',
    /ORDER BY COALESCE\(t\.last_message_at,\s*t\.created_at\) DESC,\s*t\.id DESC/i,
  );

  const unread = await (
    repo as unknown as {
      countUnread: (
        sql: SqlClient,
        actor: Actor,
      ) => Promise<{ unread_chat_count: number; unread_threads_count: number }>;
    }
  ).countUnread(fakeSql, studentActor);
  assert.equal(unread.unread_chat_count, 7);
  assert.equal(unread.unread_threads_count, 3);
});

test('M-P1-07: ChatService.uploadAttachment stores validated file via R2 under chat_thread owner_kind and rejects closed enrollment', async () => {
  const now = new Date('2026-12-09T10:00:00.000Z');
  let enrollmentStatus: 'active' | 'closed' = 'active';
  const storedObjects: Array<{ relativeKey: string; contentType: string }> = [];
  const insertedAttachments: Array<Record<string, unknown>> = [];

  const tx: SqlClient = {
    query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('COUNT(*)::int')) {
        return { rows: [{ cnt: 0 }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO learning_attachments')) {
        assert.ok(sql.includes("'chat_thread'"), 'SQL must insert owner_kind=chat_thread');
        const rec = {
          id: String(values[0]),
          owner_kind: 'chat_thread',
          owner_id: String(values[1]),
          assignment_id: null,
          lesson_id: null,
          resource_id: null,
          chat_thread_id: String(values[2]),
          enrollment_id: String(values[3]),
          uploaded_by: String(values[4]),
          file_name: String(values[5]),
          mime_type: String(values[6]),
          size_bytes: Number(values[7]),
          sha256: String(values[8]),
          r2_key: String(values[9]),
          created_at: now.toISOString(),
        };
        insertedAttachments.push(rec);
        return { rows: [rec] as unknown as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };
  const fakeDb = {
    transaction: async <T>(work: (t: SqlClient) => Promise<T>) => work(tx),
  } as unknown as Database;
  const fakeStorage = {
    isEnabled: () => true,
    maxUploadBytes: 10 * 1024 * 1024,
    putObject: async (input: { relativeKey: string; contentType: string; body: Buffer }) => {
      storedObjects.push({ relativeKey: input.relativeKey, contentType: input.contentType });
      return {
        key: `fluentduo/${input.relativeKey}`,
        sha256: 'a'.repeat(64),
        sizeBytes: input.body.length,
      };
    },
    deleteObject: async () => undefined,
  } as unknown as R2StorageService;
  const fakeRepo = {
    requireAuthorizedThread: async () => ({
      id: threadId,
      enrollment_id: enrollmentId,
      student_id: studentActor.id,
      teacher_id: teacherId,
      enrollment_status: enrollmentStatus,
      last_student_email_notified_at: null,
      last_teacher_email_notified_at: null,
    }),
  } as unknown as ChatRepository;

  const service = new ChatService(
    fakeDb,
    { now: () => now } as Clock,
    {} as Idempotency,
    fakeRepo,
    undefined,
    fakeStorage,
  );

  const uploaded = await (
    service as unknown as {
      uploadAttachment: (
        actor: Actor,
        tid: string,
        file: { originalName: string; reportedMimeType: string; buffer: Buffer },
      ) => Promise<{ id: string; owner_kind: string; content_url: string }>;
    }
  ).uploadAttachment(studentActor, threadId, {
    originalName: 'homework-note.txt',
    reportedMimeType: 'text/plain',
    buffer: Buffer.from('chat attachment body', 'utf8'),
  });

  assert.equal(uploaded.owner_kind, 'chat_thread');
  assert.ok(uploaded.content_url.startsWith('/api/v1/attachments/'));
  assert.equal(storedObjects.length, 1);
  assert.ok(storedObjects[0]?.relativeKey.startsWith(`chat-threads/${threadId}/attachments/`));
  assert.equal(insertedAttachments.length, 1);

  enrollmentStatus = 'closed';
  await assert.rejects(
    () =>
      (
        service as unknown as {
          uploadAttachment: (
            actor: Actor,
            tid: string,
            file: { originalName: string; reportedMimeType: string; buffer: Buffer },
          ) => Promise<unknown>;
        }
      ).uploadAttachment(studentActor, threadId, {
        originalName: 'closed.txt',
        reportedMimeType: 'text/plain',
        buffer: Buffer.from('nope', 'utf8'),
      }),
    (err: { status?: number; code?: string }) =>
      err.status === 409 && err.code === 'ENROLLMENT_CLOSED',
  );
});
