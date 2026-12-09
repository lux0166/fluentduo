import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import {
  deliverNotification,
  deliverNotificationAndEmail,
  inferNotificationDeepLink,
  scheduleLessonReminders,
} from '../../apps/api/src/modules/notifications/notifications.public';
import { NotificationsService } from '../../apps/api/src/modules/notifications/notifications.service';
import type { NotificationsRepository } from '../../apps/api/src/modules/notifications/infrastructure/notifications.repository';
import { EmailOutboxRepository } from '../../apps/api/src/modules/notifications/infrastructure/email-outbox.repository';
import { WebPushService } from '../../apps/api/src/modules/notifications/web-push.service';
import { REALTIME_NOTIFY_CHANNEL } from '../../apps/api/src/shared/realtime/realtime-bus.service';
import type { RealtimeBusService } from '../../apps/api/src/shared/realtime/realtime-bus.service';
import type { Lesson } from '../../apps/api/src/modules/scheduling/scheduling.public';
import { LessonAgendaService } from '../../apps/api/src/modules/learning/application/lesson-agenda.service';
import { LessonNotesService } from '../../apps/api/src/modules/learning/application/lesson-notes.service';
import { AttachmentsService } from '../../apps/api/src/modules/learning/application/attachments.service';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import type { AgendaRepository } from '../../apps/api/src/modules/learning/infrastructure/agenda.repository';
import type { NotesRepository } from '../../apps/api/src/modules/learning/infrastructure/notes.repository';
import type { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import type { AssignmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assignments.repository';
import type { AttachmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/attachments.repository';
import { BroadcastsService } from '../../apps/api/src/modules/admin/broadcasts.service';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';

const BASE_DEV_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
  APP_ORIGIN: 'https://localhost:8443',
  CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
};

test('M-P1-06: deliverNotification emits transactional pg_notify notification.created with deep-link metadata and skips pg_notify on dedupe conflict', async () => {
  const queries: Array<{ sql: string; values: readonly unknown[] }> = [];
  let conflictMode = false;
  const tx: SqlClient = {
    query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
      queries.push({ sql, values });
      if (sql.includes('INSERT INTO notifications')) {
        if (conflictMode) {
          return { rows: [] as T[], rowCount: 0 };
        }
        return {
          rows: [{ id: String(values[0]) }] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('SELECT email FROM users')) {
        return { rows: [{ email: 'u@example.com' }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('FROM notification_preferences')) {
        return { rows: [] as T[], rowCount: 0 };
      }
      if (sql.includes('INSERT INTO email_outbox')) {
        return { rows: [{ id: String(values[0]) }] as unknown as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const now = new Date('2026-12-09T10:00:00.000Z');
  await deliverNotification(tx, {
    userId: '11111111-1111-4111-8111-111111111111',
    lessonId: '22222222-2222-4222-8222-222222222222',
    dedupeKey: 'lesson:22222222-2222-4222-8222-222222222222:notes:v1',
    title: 'Ghi chú buổi học mới',
    body: 'Giáo viên vừa cập nhật ghi chú.',
    now,
    actionUrl: '/student/lich-hoc/22222222-2222-4222-8222-222222222222',
    entityType: 'lesson',
    entityId: '22222222-2222-4222-8222-222222222222',
  });

  const insertQ = queries.find((q) => q.sql.includes('INSERT INTO notifications'));
  assert.ok(insertQ?.sql.includes('action_url'));
  assert.ok(insertQ?.sql.includes('entity_type'));
  assert.ok(insertQ?.sql.includes('entity_id'));

  const notifyQ = queries.find((q) => q.sql.includes('pg_notify'));
  assert.ok(notifyQ, 'Expected transactional pg_notify after INSERT INTO notifications');
  assert.equal(notifyQ.values[0], REALTIME_NOTIFY_CHANNEL);
  const envelope = JSON.parse(String(notifyQ.values[1])) as {
    user_id: string;
    event: string;
    data: { action_url?: string; entity_type?: string; entity_id?: string };
  };
  assert.equal(envelope.event, 'notification.created');
  assert.equal(envelope.user_id, '11111111-1111-4111-8111-111111111111');
  assert.equal(envelope.data.action_url, '/student/lich-hoc/22222222-2222-4222-8222-222222222222');
  assert.equal(envelope.data.entity_type, 'lesson');

  // On dedupe conflict, pg_notify MUST NOT fire
  queries.length = 0;
  conflictMode = true;
  await deliverNotificationAndEmail(tx, {
    userId: '11111111-1111-4111-8111-111111111111',
    dedupeKey: 'dup:key',
    title: 'Dup',
    body: 'Dup',
    now,
    templateKey: 'lesson.booked',
    category: 'booking',
  });
  assert.equal(
    queries.some((q) => q.sql.includes('pg_notify')),
    false,
    'Duplicate conflict must not emit phantom SSE notification',
  );
});

test('M-P1-06: inferNotificationDeepLink derives deep links for chat, assignments, exams, disputes, lessons and strips unsafe URLs', () => {
  const threadId = '33333333-3333-4333-8333-333333333333';
  const assignmentId = '44444444-4444-4444-8444-444444444444';
  const lessonId = '55555555-5555-4555-8555-555555555555';

  const chat = inferNotificationDeepLink({
    dedupeKey: `chat_message:msg1:u1`,
    payload: { thread_id: threadId },
  });
  assert.equal(chat.entityType, 'chat_thread');
  assert.equal(chat.entityId, threadId);
  assert.ok(chat.actionUrl?.includes(threadId));

  const hw = inferNotificationDeepLink({
    dedupeKey: `assignment:${assignmentId}:created:u1`,
  });
  assert.equal(hw.entityType, 'assignment');
  assert.equal(hw.entityId, assignmentId);
  assert.ok(hw.actionUrl?.includes(assignmentId));

  const exam = inferNotificationDeepLink({
    dedupeKey: `exam_attempt:${assignmentId}:needs_grading:t1`,
  });
  assert.equal(exam.entityType, 'exam_attempt');
  assert.equal(exam.actionUrl, '/teacher/de-thi');

  const dispute = inferNotificationDeepLink({
    dedupeKey: `dispute:${assignmentId}:opened:admin1`,
    lessonId,
  });
  assert.equal(dispute.entityType, 'dispute');
  assert.ok(dispute.actionUrl?.startsWith('/'));

  // Reject unsafe javascript: or external https:// action_url
  const unsafe = inferNotificationDeepLink({
    dedupeKey: 'generic:1',
    actionUrl: 'javascript:alert(1)',
  });
  assert.equal(unsafe.actionUrl, null);
});

test('M-P1-09: WebPushService dispatches VAPID push notifications and auto-deletes expired 404/410 subscriptions', async () => {
  const deletedIds: string[] = [];
  const fakeDb = {
    query: async (sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('DELETE FROM web_push_subscriptions')) {
        deletedIds.push(String(values[0]));
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('FROM web_push_subscriptions')) {
        return {
          rows: [
            {
              id: 'sub-ok',
              endpoint: 'https://push.example.com/ok',
              p256dh: 'p256dh-ok',
              auth: 'auth-ok',
            },
            {
              id: 'sub-410',
              endpoint: 'https://push.example.com/gone',
              p256dh: 'p256dh-410',
              auth: 'auth-410',
            },
            {
              id: 'sub-404',
              endpoint: 'https://push.example.com/missing',
              p256dh: 'p256dh-404',
              auth: 'auth-404',
            },
          ],
          rowCount: 3,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as Database;

  const sentEndpoints: string[] = [];
  const vapidConfig = new AppConfig({
    ...BASE_DEV_ENV,
    VAPID_PUBLIC_KEY: 'BPublicKeyExampleForTesting1234567890',
    VAPID_PRIVATE_KEY: 'PrivateKeyExampleForTesting1234567890',
    VAPID_SUBJECT: 'mailto:support@fluentduo.tech',
  });

  const service = new WebPushService(fakeDb, vapidConfig, new Clock(), async (sub) => {
    sentEndpoints.push(sub.endpoint);
    if (sub.endpoint.endsWith('/gone')) {
      const err = new Error('Gone') as Error & { statusCode: number };
      err.statusCode = 410;
      throw err;
    }
    if (sub.endpoint.endsWith('/missing')) {
      const err = new Error('Not Found') as Error & { statusCode: number };
      err.statusCode = 404;
      throw err;
    }
  });

  assert.equal(service.isConfigured(), true);
  const res = await service.sendToUser('11111111-1111-4111-8111-111111111111', {
    title: 'Phòng học sắp mở',
    body: 'Buổi học bắt đầu sau 15 phút.',
    url: '/student/lop-hoc/22222222-2222-4222-8222-222222222222',
  });

  assert.equal(res.attempted, 3);
  assert.equal(res.delivered, 1);
  assert.equal(res.pruned, 2);
  assert.deepEqual(deletedIds.sort(), ['sub-404', 'sub-410']);
  assert.equal(sentEndpoints.length, 3);
});

test('M-P1-09 & M-P1-19: scheduleLessonReminders adds T-15m classroom push reminder and deliverDue honors email_booking_enabled + sends Web Push', async () => {
  const inserted: Array<{ dedupeKey: string; actionUrl: unknown; dueAt: Date }> = [];
  const tx: SqlClient = {
    query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('SELECT COALESCE(')) {
        return { rows: [{ timezone: 'Asia/Ho_Chi_Minh' }] as unknown as T[], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO notifications')) {
        inserted.push({
          dedupeKey: String(values[3]),
          dueAt: values[6] as Date,
          actionUrl: values[7],
        });
      }
      return { rows: [] as T[], rowCount: 1 };
    },
  };

  const now = new Date('2026-12-09T08:00:00.000Z');
  const lesson = {
    id: '22222222-2222-4222-8222-222222222222',
    student_id: '33333333-3333-4333-8333-333333333333',
    teacher_id: '44444444-4444-4444-8444-444444444444',
    starts_at: new Date('2026-12-10T10:00:00.000Z'),
    ends_at: new Date('2026-12-10T11:00:00.000Z'),
  } as Lesson;

  await scheduleLessonReminders(tx, lesson, now);
  const t15m = inserted.filter((row) => row.dedupeKey.includes(':preclass_15m:'));
  assert.equal(t15m.length, 2, 'Expected T-15m reminders for both student and teacher');
  assert.equal(t15m[0]?.dueAt.toISOString(), '2026-12-10T09:45:00.000Z');
  assert.ok(t15m.some((r) => r.actionUrl === `/student/lop-hoc/${lesson.id}`));
  assert.ok(t15m.some((r) => r.actionUrl === `/teacher/lop-hoc/${lesson.id}`));

  // Verify deliverDue suppresses reminder email when email_booking_enabled=false and dispatches Web Push
  const pushCalls: Array<{ userId: string; title: string; url?: string | undefined }> = [];
  const enqueuedOutboxUsers: string[] = [];
  const studentOptOut = '33333333-3333-4333-8333-333333333333';
  const teacherOptIn = '44444444-4444-4444-8444-444444444444';

  const fakeRepo = {
    enqueueDueReassessmentReminders: async () => 0,
    candidates: async () => [
      {
        id: 'n1',
        lesson_id: lesson.id,
        dedupe_key: `lesson:${lesson.id}:reminder:${studentOptOut}`,
      },
      {
        id: 'n2',
        lesson_id: lesson.id,
        dedupe_key: `lesson:${lesson.id}:reminder:${teacherOptIn}`,
      },
      {
        id: 'n3',
        lesson_id: lesson.id,
        dedupe_key: `lesson:${lesson.id}:preclass_15m:${studentOptOut}`,
      },
    ],
    lockLesson: async () => ({
      status: 'scheduled',
      starts_at: new Date('2026-12-10T10:00:00.000Z'),
      enrollment_status: 'active',
    }),
    claim: async (_tx: SqlClient, id: string) => {
      if (id === 'n1') {
        return {
          id: 'n1',
          user_id: studentOptOut,
          lesson_id: lesson.id,
          dedupe_key: `lesson:${lesson.id}:reminder:${studentOptOut}`,
          title: 'Nhắc lịch học',
          body: 'Sắp tới giờ học',
          action_url: `/student/lich-hoc/${lesson.id}`,
          entity_type: 'lesson',
          entity_id: lesson.id,
        };
      }
      if (id === 'n2') {
        return {
          id: 'n2',
          user_id: teacherOptIn,
          lesson_id: lesson.id,
          dedupe_key: `lesson:${lesson.id}:reminder:${teacherOptIn}`,
          title: 'Nhắc lịch học',
          body: 'Sắp tới giờ dạy',
          action_url: `/teacher/buoi-hoc/${lesson.id}`,
          entity_type: 'lesson',
          entity_id: lesson.id,
        };
      }
      return {
        id: 'n3',
        user_id: studentOptOut,
        lesson_id: lesson.id,
        dedupe_key: `lesson:${lesson.id}:preclass_15m:${studentOptOut}`,
        title: 'Phòng học sắp mở (còn 15 phút)',
        body: 'Vào phòng học ngay',
        action_url: `/student/lop-hoc/${lesson.id}`,
        entity_type: 'lesson',
        entity_id: lesson.id,
      };
    },
    deliver: async () => undefined,
    cancel: async () => undefined,
    recipientEmails: async () =>
      new Map([
        [studentOptOut, 'student@example.com'],
        [teacherOptIn, 'teacher@example.com'],
      ]),
  } as unknown as NotificationsRepository;

  const deliverTx: SqlClient = {
    query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('FROM notification_preferences')) {
        const uid = String(values[0]);
        return {
          rows: [
            {
              user_id: uid,
              email_booking_enabled: uid === teacherOptIn,
              email_billing_enabled: true,
              email_learning_enabled: true,
              email_marketing_enabled: false,
              version: 1,
              updated_at: null,
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO email_outbox')) {
        enqueuedOutboxUsers.push(String(values[1]));
        return { rows: [{ id: String(values[0]) }] as unknown as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };
  const fakeDb = {
    transaction: async <T>(work: (t: SqlClient) => Promise<T>) => work(deliverTx),
  } as unknown as Database;

  const cfg = new AppConfig(BASE_DEV_ENV);
  const sseEvents: string[] = [];
  const fakeRealtime = {
    publishAfterCommit: async (uid: string, event: string) => {
      sseEvents.push(`${uid}:${event}`);
    },
  } as unknown as RealtimeBusService;
  const fakeWebPush = {
    isConfigured: () => true,
    sendToUser: async (userId: string, payload: { title: string; url?: string }) => {
      pushCalls.push({ userId, title: payload.title, url: payload.url });
      return { attempted: 1, delivered: 1, pruned: 0 };
    },
  } as unknown as WebPushService;

  const svc = new NotificationsService(
    fakeDb,
    { now: () => new Date('2026-12-10T09:45:00.000Z') } as Clock,
    new Pagination(cfg),
    fakeRepo,
    cfg,
    new EmailOutboxRepository(),
    fakeRealtime,
    fakeWebPush,
  );

  const summary = await svc.deliverDue();
  assert.equal(summary.delivered, 3);
  assert.deepEqual(
    enqueuedOutboxUsers,
    [teacherOptIn],
    'Only teacher with email_booking_enabled=true should receive reminder email in email_outbox',
  );
  assert.equal(sseEvents.length, 3);
  assert.equal(
    pushCalls.length,
    3,
    'All 3 delivered notifications including T-15m should dispatch Web Push',
  );
  assert.ok(pushCalls.some((p) => p.url === `/student/lop-hoc/${lesson.id}`));
});

test('M-P2-14: LessonAgendaService.put, LessonNotesService.put, and AttachmentsService.uploadForLesson notify the student', async () => {
  const lessonId = '22222222-2222-4222-8222-222222222222';
  const enrollmentId = '33333333-3333-4333-8333-333333333333';
  const studentId = '44444444-4444-4444-8444-444444444444';
  const teacherId = '55555555-5555-4555-8555-555555555555';
  const teacher: Actor = {
    id: teacherId,
    email: 't@example.invalid',
    roles: ['teacher'],
    permissions: [],
    display_name: 'Thầy Minh',
    session_id: 's1',
    csrf_token_hash: 'h1',
    must_change_password: false,
  };
  const now = new Date('2026-12-09T09:00:00.000Z');
  const clock = { now: () => now } as Clock;

  const notifiedDedupeKeys: string[] = [];
  const makeTx = (): SqlClient => ({
    query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('FROM lesson_details')) {
        return {
          rows: [
            {
              id: lessonId,
              enrollment_id: enrollmentId,
              student_id: studentId,
              teacher_id: teacherId,
              availability_id: '66666666-6666-4666-8666-666666666666',
              starts_at: new Date('2026-12-09T10:00:00.000Z'),
              ends_at: new Date('2026-12-09T11:00:00.000Z'),
              duration_minutes: 60,
              status: 'scheduled',
              lesson_kind: 'regular',
              meeting_url: null,
              cancellation_policy: null,
              cancellation_reason: null,
              cancelled_at: null,
              ended_at: null,
              version: 1,
              created_at: now,
              rescheduled_from_id: null,
              reschedule_count: 0,
              series_id: null,
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM enrollments')) {
        return {
          rows: [
            { status: 'active', student_id: studentId, mentor_id: teacherId },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO notifications')) {
        notifiedDedupeKeys.push(String(values[3]));
        return { rows: [{ id: String(values[0]) }] as unknown as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  });
  const fakeDb = {
    transaction: async <T>(work: (t: SqlClient) => Promise<T>) => work(makeTx()),
  } as unknown as Database;

  // 1. Agenda update
  const agendaSvc = new LessonAgendaService(fakeDb, clock, {
    enrollment: async () => ({ mentor_id: teacherId, status: 'active' }),
    find: async () => null,
    firstIncompleteObjective: async () => null,
    put: async () => ({
      lesson_id: lessonId,
      focus_prompt: 'Speaking Part 2',
      warmup_tasks: 'Review cue card',
      student_questions: '',
      version: 1,
      updated_at: now,
    }),
  } as unknown as AgendaRepository);
  await agendaSvc.put(teacher, lessonId, { focus_prompt: 'Speaking Part 2', version: 0 });
  assert.ok(
    notifiedDedupeKeys.some((k) => k.includes('agenda')),
    'Updating lesson agenda should notify student',
  );

  // 2. Lesson notes update
  const notesSvc = new LessonNotesService(fakeDb, clock, {
    find: async () => null,
    put: async () => ({
      lesson_id: lessonId,
      summary: 'Good progress',
      strengths: 'Fluency',
      improvements: 'Past tense',
      error_items: [],
      takeaways: [],
      version: 1,
      updated_at: now,
    }),
  } as unknown as NotesRepository);
  await notesSvc.put(teacher, lessonId, {
    summary: 'Good progress',
    strengths: 'Fluency',
    improvements: 'Past tense',
    version: 0,
  });
  assert.ok(
    notifiedDedupeKeys.some((k) => k.includes('notes')),
    'Updating lesson notes should notify student',
  );

  // 3. Lesson attachment upload
  const attSvc = new AttachmentsService(
    fakeDb,
    clock,
    {
      isEnabled: () => true,
      maxUploadBytes: 1024 * 1024,
      putObject: async () => ({ key: 'k', sha256: 'a'.repeat(64), sizeBytes: 5 }),
      deleteObject: async () => undefined,
    } as unknown as R2StorageService,
    {} as AssignmentsRepository,
    {
      countByOwner: async () => 0,
      insert: async (_tx: SqlClient, row: Record<string, unknown>) => ({
        ...row,
        created_at: now.toISOString(),
      }),
    } as unknown as AttachmentsRepository,
  );
  await attSvc.uploadForLesson(teacher, lessonId, {
    originalName: 'slides.txt',
    reportedMimeType: 'text/plain',
    buffer: Buffer.from('hello', 'utf8'),
  });
  assert.ok(
    notifiedDedupeKeys.some((k) => k.includes('attachment')),
    'Uploading lesson attachment should notify student',
  );
});

test('M-P1-19: BroadcastsService filters email_outbox by notification_preferences.email_marketing_enabled = TRUE and emits SSE notification.created', async () => {
  const queries: string[] = [];
  const sseUsers: string[] = [];
  const admin: Actor = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'admin@example.invalid',
    roles: ['admin'],
    permissions: ['notifications.broadcast'],
    display_name: 'Admin',
    session_id: 's1',
    csrf_token_hash: 'h1',
    must_change_password: false,
  };
  const now = new Date('2026-12-09T10:00:00.000Z');
  const tx: SqlClient = {
    query: async <T extends object>(sql: string) => {
      queries.push(sql);
      if (sql.includes('FROM users u')) {
        return {
          rows: [
            { id: '22222222-2222-4222-8222-222222222222', email: 'u1@example.com' },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO notifications')) {
        return {
          rows: [
            {
              id: '33333333-3333-4333-8333-333333333333',
              user_id: '22222222-2222-4222-8222-222222222222',
              title: 'Thông báo mới',
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM admin_broadcasts')) {
        return {
          rows: [
            {
              id: '44444444-4444-4444-8444-444444444444',
              target_audience: 'all',
              title: 'Thông báo mới',
              body: 'Nội dung',
              send_email: true,
              recipient_count: 1,
              created_by: admin.id,
              created_by_name: admin.display_name,
              sent_at: now.toISOString(),
            },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 1 };
    },
  };
  const fakeIdem = {
    execute: async (
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _input: unknown,
      fn: (t: SqlClient) => Promise<unknown>,
    ) => fn(tx),
  } as unknown as Idempotency;
  const fakeRealtime = {
    publishAfterCommit: async (uid: string, event: string) => {
      if (event === 'notification.created') sseUsers.push(uid);
    },
  } as unknown as RealtimeBusService;

  const svc = new BroadcastsService(
    {} as Database,
    fakeIdem,
    { now: () => now } as Clock,
    new Pagination(new AppConfig(BASE_DEV_ENV)),
    fakeRealtime,
  );
  await svc.create(
    admin,
    { target_audience: 'all', title: 'Thông báo mới', body: 'Nội dung', send_email: true },
    'key-1',
  );

  const outboxSql = queries.find((q) => q.includes('INSERT INTO email_outbox')) ?? '';
  assert.match(outboxSql, /notification_preferences/i);
  assert.match(outboxSql, /email_marketing_enabled\s*=\s*TRUE/i);
  assert.deepEqual(sseUsers, ['22222222-2222-4222-8222-222222222222']);
});
