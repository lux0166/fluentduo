import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import type { Server as HttpServer } from 'node:http';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  configureHttpServerTimeouts,
  createApplication,
  HTTP_HEADERS_TIMEOUT_MS,
  HTTP_KEEP_ALIVE_TIMEOUT_MS,
} from '../../apps/api/src/bootstrap/create-app';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import type { Clock } from '../../apps/api/src/shared/clock/clock';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import type { Pagination } from '../../apps/api/src/shared/database/pagination';
import {
  buildCompactPayload,
  type RealtimeBusService,
  type RealtimeEventName,
} from '../../apps/api/src/shared/realtime/realtime-bus.service';
import type { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import {
  classroomWhiteboardPutInput,
  whiteboardStrokeSchema,
  whiteboardTextSchema,
} from '../../apps/api/src/modules/scheduling/classroom.dto';
import { ClassroomProvider } from '../../apps/api/src/modules/scheduling/classroom-provider';
import { ClassroomService } from '../../apps/api/src/modules/scheduling/classroom.service';
import { LessonAgendaService } from '../../apps/api/src/modules/learning/application/lesson-agenda.service';
import { LessonNotesService } from '../../apps/api/src/modules/learning/application/lesson-notes.service';
import { AssignmentsService } from '../../apps/api/src/modules/learning/application/assignments.service';
import type { AgendaRepository } from '../../apps/api/src/modules/learning/infrastructure/agenda.repository';
import type { NotesRepository } from '../../apps/api/src/modules/learning/infrastructure/notes.repository';
import type { AssignmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assignments.repository';
import type { SubmissionCyclesRepository } from '../../apps/api/src/modules/learning/infrastructure/submission-cycles.repository';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';
import { expectedPublicTables } from '../helpers/schema';

const MIGRATION_0092_PATH = resolve('database/migrations/0092_classroom_whiteboard.sql');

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

const LESSON_ID = '11111111-1111-4111-8111-111111111111';
const ENROLLMENT_ID = '22222222-2222-4222-8222-222222222222';
const STUDENT_ID = '33333333-3333-4333-8333-333333333333';
const TEACHER_ID = '44444444-4444-4444-8444-444444444444';
const OUTSIDER_ID = '55555555-5555-4555-8555-555555555555';
const ADMIN_ID = '66666666-6666-4666-8666-666666666666';

function makeActor(
  id: string,
  roles: Actor['roles'],
  permissions: Actor['permissions'] = [],
): Actor {
  return {
    id,
    email: `${id}@example.invalid`,
    roles,
    permissions,
    display_name: roles[0] ?? 'User',
    session_id: '77777777-7777-4777-8777-777777777777',
    csrf_token_hash: 'hash',
    must_change_password: false,
  };
}

test('0092 migration creates idempotent lesson_classroom_whiteboards table with constraints and role grants', () => {
  const sql = readFileSync(MIGRATION_0092_PATH, 'utf8');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS lesson_classroom_whiteboards/i);
  assert.match(sql, /lesson_id UUID PRIMARY KEY REFERENCES lessons\(id\) ON DELETE CASCADE/i);
  assert.match(sql, /strokes_json JSONB NOT NULL DEFAULT '\[\]'::jsonb/i);
  assert.match(sql, /jsonb_typeof\(strokes_json\)\s*=\s*'array'/i);
  assert.match(sql, /texts_json JSONB NOT NULL DEFAULT '\[\]'::jsonb/i);
  assert.match(sql, /jsonb_typeof\(texts_json\)\s*=\s*'array'/i);
  assert.match(sql, /version INTEGER NOT NULL DEFAULT 1 CHECK \(version >= 1\)/i);
  assert.match(sql, /updated_by UUID NULL REFERENCES users\(id\) ON DELETE SET NULL/i);
  assert.match(sql, /GRANT SELECT ON lesson_classroom_whiteboards TO app_reader/i);
  assert.match(sql, /GRANT SELECT, INSERT, UPDATE ON lesson_classroom_whiteboards TO app_writer/i);
  assert.ok(
    expectedPublicTables.includes('lesson_classroom_whiteboards'),
    'expectedPublicTables in tests/helpers/schema.ts must include lesson_classroom_whiteboards',
  );
});

test('Whiteboard DTO schemas enforce strict bounds on tools, hex colors, coordinates, widths, font sizes, and array caps', () => {
  for (const tool of ['pen', 'highlighter', 'line', 'arrow', 'rect'] as const) {
    const parsed = whiteboardStrokeSchema.safeParse({
      id: `stroke-${tool}`,
      tool,
      color: '#ea580c',
      width: tool === 'pen' ? 1 : 24,
      points: [
        { x: 0, y: 0 },
        { x: 1, y: 1 },
      ],
    });
    assert.equal(parsed.success, true, `Tool ${tool} should pass validation`);
  }

  assert.equal(
    whiteboardTextSchema.safeParse({
      id: 'txt-1',
      x: 0.5,
      y: 0.25,
      text: 'Present Perfect',
      color: '#2563EB',
      font_size: 16,
    }).success,
    true,
  );

  // Invalid tool
  assert.equal(
    whiteboardStrokeSchema.safeParse({
      id: 's1',
      tool: 'eraser',
      color: '#000000',
      width: 4,
      points: [{ x: 0.2, y: 0.3 }],
    }).success,
    false,
  );

  // Invalid color formats
  for (const badColor of ['red', '#fff', '#12345g', '123456']) {
    assert.equal(
      whiteboardStrokeSchema.safeParse({
        id: 's1',
        tool: 'pen',
        color: badColor,
        width: 4,
        points: [{ x: 0.2, y: 0.3 }],
      }).success,
      false,
      `Color ${badColor} must fail`,
    );
  }

  // Out-of-range width and coordinates
  assert.equal(
    whiteboardStrokeSchema.safeParse({
      id: 's1',
      tool: 'pen',
      color: '#000000',
      width: 0.5,
      points: [{ x: 0.5, y: 0.5 }],
    }).success,
    false,
  );
  assert.equal(
    whiteboardStrokeSchema.safeParse({
      id: 's1',
      tool: 'pen',
      color: '#000000',
      width: 25,
      points: [{ x: 0.5, y: 0.5 }],
    }).success,
    false,
  );
  assert.equal(
    whiteboardStrokeSchema.safeParse({
      id: 's1',
      tool: 'pen',
      color: '#000000',
      width: 3,
      points: [{ x: 1.01, y: 0.5 }],
    }).success,
    false,
  );
  assert.equal(
    whiteboardStrokeSchema.safeParse({
      id: 's1',
      tool: 'pen',
      color: '#000000',
      width: 3,
      points: [{ x: 0.5, y: -0.01 }],
    }).success,
    false,
  );
  assert.equal(
    whiteboardStrokeSchema.safeParse({
      id: 's1',
      tool: 'pen',
      color: '#000000',
      width: 3,
      points: [],
    }).success,
    false,
  );
  assert.equal(
    whiteboardStrokeSchema.safeParse({
      id: 's1',
      tool: 'pen',
      color: '#000000',
      width: 3,
      points: Array.from({ length: 1001 }, () => ({ x: 0.5, y: 0.5 })),
    }).success,
    false,
  );

  // Text bounds
  assert.equal(
    whiteboardTextSchema.safeParse({
      id: 't1',
      x: 0.1,
      y: 0.2,
      text: '   ',
      color: '#000000',
      font_size: 16,
    }).success,
    false,
  );
  assert.equal(
    whiteboardTextSchema.safeParse({
      id: 't1',
      x: 0.1,
      y: 0.2,
      text: 'a'.repeat(501),
      color: '#000000',
      font_size: 16,
    }).success,
    false,
  );
  assert.equal(
    whiteboardTextSchema.safeParse({
      id: 't1',
      x: 0.1,
      y: 0.2,
      text: 'ok',
      color: '#000000',
      font_size: 9,
    }).success,
    false,
  );
  assert.equal(
    whiteboardTextSchema.safeParse({
      id: 't1',
      x: 0.1,
      y: 0.2,
      text: 'ok',
      color: '#000000',
      font_size: 49,
    }).success,
    false,
  );

  // Array limits & version
  assert.equal(
    classroomWhiteboardPutInput.safeParse({
      strokes: Array.from({ length: 501 }, (_, i) => ({
        id: `s-${i}`,
        tool: 'pen',
        color: '#000000',
        width: 2,
        points: [{ x: 0.1, y: 0.1 }],
      })),
      texts: [],
      version: 0,
    }).success,
    false,
  );
  assert.equal(
    classroomWhiteboardPutInput.safeParse({
      strokes: [],
      texts: Array.from({ length: 101 }, (_, i) => ({
        id: `t-${i}`,
        x: 0.1,
        y: 0.1,
        text: 'hi',
        color: '#000000',
        font_size: 14,
      })),
      version: 0,
    }).success,
    false,
  );
  assert.equal(
    classroomWhiteboardPutInput.safeParse({
      strokes: [],
      texts: [],
      version: -1,
    }).success,
    false,
  );
});

test('ClassroomService whiteboard enforces RBAC, optimistic locking, post-completion lock, payload byte cap, and broadcasts SSE to BOTH teacher and student', async () => {
  const studentActor = makeActor(STUDENT_ID, ['student']);
  const teacherActor = makeActor(TEACHER_ID, ['teacher']);
  const outsiderActor = makeActor(OUTSIDER_ID, ['student']);
  const adminActor = makeActor(ADMIN_ID, ['admin'], [...ADMIN_PERMISSIONS]);

  const now = new Date('2026-12-14T10:05:00.000Z');
  const clock = { now: () => now } as Clock;
  const provider = new ClassroomProvider(new AppConfig(BASE_PROD_ENV));
  const events: Array<{
    userId: string;
    event: RealtimeEventName;
    payload: Record<string, unknown>;
  }> = [];
  const fakeRealtime = {
    publishAfterCommit: async (
      userId: string,
      event: RealtimeEventName,
      payload: Record<string, unknown>,
    ) => {
      events.push({ userId, event, payload });
    },
    listenerCount: () => 1,
  } as unknown as RealtimeBusService;

  let lessonStatus: 'scheduled' | 'completed' | 'cancelled' = 'scheduled';
  let sawReadOnlyIsolation = false;
  let simulateInsertConflict = false;
  let whiteboardRow: {
    lesson_id: string;
    strokes_json: unknown[];
    texts_json: unknown[];
    version: number;
    updated_by: string | null;
    updated_at: Date;
  } | null = null;

  const tx = {
    query: async (sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('REPEATABLE READ, READ ONLY')) {
        sawReadOnlyIsolation = true;
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('FROM lesson_details')) {
        return {
          rows: [
            {
              id: LESSON_ID,
              enrollment_id: ENROLLMENT_ID,
              student_id: STUDENT_ID,
              teacher_id: TEACHER_ID,
              availability_id: '88888888-8888-4888-8888-888888888888',
              starts_at: new Date('2026-12-14T10:00:00.000Z'),
              ends_at: new Date('2026-12-14T11:00:00.000Z'),
              duration_minutes: 60,
              status: lessonStatus,
              lesson_kind: 'regular',
              meeting_url: null,
              cancellation_policy: null,
              cancellation_reason: null,
              cancelled_at: null,
              ended_at: lessonStatus === 'completed' ? now : null,
              version: 1,
              created_at: now,
              rescheduled_from_id: null,
              reschedule_count: 0,
              series_id: null,
            },
          ],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM lesson_classroom_whiteboards')) {
        return {
          rows: whiteboardRow ? [whiteboardRow] : [],
          rowCount: whiteboardRow ? 1 : 0,
        };
      }
      if (sql.includes('INSERT INTO lesson_classroom_whiteboards')) {
        if (simulateInsertConflict) {
          return { rows: [], rowCount: 0 };
        }
        whiteboardRow = {
          lesson_id: LESSON_ID,
          strokes_json: JSON.parse(String(values[1])) as unknown[],
          texts_json: JSON.parse(String(values[2])) as unknown[],
          version: 1,
          updated_by: String(values[3]),
          updated_at: values[4] as Date,
        };
        return { rows: [whiteboardRow], rowCount: 1 };
      }
      if (sql.includes('UPDATE lesson_classroom_whiteboards')) {
        whiteboardRow = {
          lesson_id: LESSON_ID,
          strokes_json: JSON.parse(String(values[1])) as unknown[],
          texts_json: JSON.parse(String(values[2])) as unknown[],
          version: (whiteboardRow?.version ?? 1) + 1,
          updated_by: String(values[3]),
          updated_at: values[4] as Date,
        };
        return { rows: [whiteboardRow], rowCount: 1 };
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

  // Initial GET returns empty state with REPEATABLE READ, READ ONLY
  const empty = await service.getWhiteboard(studentActor, LESSON_ID);
  assert.equal(sawReadOnlyIsolation, true);
  assert.deepEqual(empty, {
    lesson_id: LESSON_ID,
    strokes: [],
    texts: [],
    version: 0,
    updated_by: null,
    updated_at: null,
  });

  // Outsider cannot GET or PUT
  await assert.rejects(
    () => service.getWhiteboard(outsiderActor, LESSON_ID),
    (err: { status?: number; code?: string }) => err.status === 404 && err.code === 'NOT_FOUND',
  );
  await assert.rejects(
    () => service.putWhiteboard(outsiderActor, LESSON_ID, { strokes: [], texts: [], version: 0 }),
    (err: { status?: number; code?: string }) => err.status === 404 && err.code === 'NOT_FOUND',
  );

  // Admin can GET (for archive/audit) but CANNOT PUT
  const adminRead = await service.getWhiteboard(adminActor, LESSON_ID);
  assert.equal(adminRead.version, 0);
  await assert.rejects(
    () => service.putWhiteboard(adminActor, LESSON_ID, { strokes: [], texts: [], version: 0 }),
    (err: { status?: number; code?: string }) => err.status === 404 && err.code === 'NOT_FOUND',
  );

  // Initial insert race returns 409 VERSION_CONFLICT
  simulateInsertConflict = true;
  await assert.rejects(
    () => service.putWhiteboard(teacherActor, LESSON_ID, { strokes: [], texts: [], version: 0 }),
    (err: { status?: number; code?: string }) =>
      err.status === 409 && err.code === 'VERSION_CONFLICT',
  );
  simulateInsertConflict = false;

  // Teacher saves v1 -> broadcasts classroom.whiteboard to BOTH student & teacher
  const stroke1 = {
    id: 's-1',
    tool: 'pen' as const,
    color: '#ea580c',
    width: 3,
    points: [
      { x: 0.1, y: 0.2 },
      { x: 0.4, y: 0.6 },
    ],
  };
  const text1 = {
    id: 't-1',
    x: 0.5,
    y: 0.5,
    text: 'IELTS Part 2 Cue Card',
    color: '#2563eb',
    font_size: 18,
  };
  const v1 = await service.putWhiteboard(teacherActor, LESSON_ID, {
    strokes: [stroke1],
    texts: [text1],
    version: 0,
  });
  assert.equal(v1.version, 1);
  assert.equal(v1.updated_by, TEACHER_ID);
  assert.equal(v1.strokes.length, 1);
  assert.equal(v1.texts.length, 1);

  const v1Events = events.filter((e) => e.event === 'classroom.whiteboard');
  assert.equal(v1Events.length, 2, 'classroom.whiteboard must broadcast to BOTH participants');
  assert.deepEqual(v1Events.map((e) => e.userId).sort(), [STUDENT_ID, TEACHER_ID].sort());
  assert.equal(v1Events[0]?.payload.version, 1);
  assert.equal(v1Events[0]?.payload.lesson_id, LESSON_ID);

  // Stale version -> 409 VERSION_CONFLICT without emitting SSE
  const countBeforeConflict = events.length;
  await assert.rejects(
    () => service.putWhiteboard(studentActor, LESSON_ID, { strokes: [], texts: [], version: 0 }),
    (err: { status?: number; code?: string }) =>
      err.status === 409 && err.code === 'VERSION_CONFLICT',
  );
  assert.equal(events.length, countBeforeConflict);

  // Student saves v2 with correct version -> succeeds and broadcasts to both
  const v2 = await service.putWhiteboard(studentActor, LESSON_ID, {
    strokes: [stroke1],
    texts: [text1, { ...text1, id: 't-2', text: 'Student note' }],
    version: 1,
  });
  assert.equal(v2.version, 2);
  assert.equal(v2.updated_by, STUDENT_ID);
  assert.equal(events.length, countBeforeConflict + 2);

  // Oversized payload (> 512KB) rejected with 422 VALIDATION_FAILED
  const hugeStrokes = Array.from({ length: 120 }, (_, i) => ({
    id: `huge-${i}`,
    tool: 'pen' as const,
    color: '#111111',
    width: 2,
    points: Array.from({ length: 400 }, (__, j) => ({
      x: Number(((j % 100) / 100).toFixed(4)),
      y: Number((((i + j) % 100) / 100).toFixed(4)),
    })),
  }));
  await assert.rejects(
    () =>
      service.putWhiteboard(teacherActor, LESSON_ID, {
        strokes: hugeStrokes,
        texts: [],
        version: 2,
      }),
    (err: { status?: number; code?: string }) =>
      err.status === 422 && err.code === 'VALIDATION_FAILED',
  );

  // Completed lesson blocks PUT with 409 INVALID_STATE, while GET still works for post-lesson archive
  lessonStatus = 'completed';
  await assert.rejects(
    () => service.putWhiteboard(teacherActor, LESSON_ID, { strokes: [], texts: [], version: 2 }),
    (err: { status?: number; code?: string }) => err.status === 409 && err.code === 'INVALID_STATE',
  );
  const archive = await service.getWhiteboard(studentActor, LESSON_ID);
  assert.equal(archive.version, 2);
  assert.equal(archive.texts.length, 2);

  // Cancelled lesson also blocks PUT with 409 INVALID_STATE
  lessonStatus = 'cancelled';
  await assert.rejects(
    () => service.putWhiteboard(studentActor, LESSON_ID, { strokes: [], texts: [], version: 2 }),
    (err: { status?: number; code?: string }) => err.status === 409 && err.code === 'INVALID_STATE',
  );
});

test('buildCompactPayload preserves whiteboard version metadata when compacting oversized pg_notify payloads', () => {
  const largeStrokes = Array.from({ length: 120 }, (_, i) => ({
    id: `s-${i}`,
    tool: 'pen',
    color: '#ea580c',
    width: 3,
    points: Array.from({ length: 20 }, () => ({ x: 0.1234, y: 0.5678 })),
  }));
  const compact = JSON.parse(
    buildCompactPayload({
      id: '99999999-9999-4999-8999-999999999999',
      user_id: STUDENT_ID,
      event: 'classroom.whiteboard',
      data: {
        lesson_id: LESSON_ID,
        strokes: largeStrokes,
        texts: [],
        version: 7,
        updated_by: TEACHER_ID,
        updated_at: '2026-12-14T10:10:00.000Z',
      },
      emitted_at: '2026-12-14T10:10:00.000Z',
    }),
  ) as { data: Record<string, unknown> };

  assert.equal(compact.data.truncated, true);
  assert.equal(compact.data.lesson_id, LESSON_ID);
  assert.equal(compact.data.version, 7);
  assert.equal(compact.data.updated_by, TEACHER_ID);
  assert.equal(compact.data.updated_at, '2026-12-14T10:10:00.000Z');
  assert.equal(compact.data.strokes, undefined);
});

test('LessonAgendaService, LessonNotesService, and AssignmentsService broadcast live classroom SSE events to BOTH teacher and student', async () => {
  const teacher = makeActor(TEACHER_ID, ['teacher']);
  const now = new Date('2026-12-14T09:30:00.000Z');
  const clock = { now: () => now } as Clock;
  const emitted: Array<{
    userId: string;
    event: RealtimeEventName;
    payload: Record<string, unknown>;
  }> = [];
  const fakeRealtime = {
    publishAfterCommit: async (
      userId: string,
      event: RealtimeEventName,
      payload: Record<string, unknown>,
    ) => {
      emitted.push({ userId, event, payload });
    },
  } as unknown as RealtimeBusService;

  const makeTx = (): SqlClient => ({
    query: async <T extends object>(sql: string, values: readonly unknown[] = []) => {
      if (sql.includes('FROM lesson_details')) {
        return {
          rows: [
            {
              id: LESSON_ID,
              enrollment_id: ENROLLMENT_ID,
              student_id: STUDENT_ID,
              teacher_id: TEACHER_ID,
              availability_id: '88888888-8888-4888-8888-888888888888',
              starts_at: new Date('2026-12-14T10:00:00.000Z'),
              ends_at: new Date('2026-12-14T11:00:00.000Z'),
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
            { status: 'active', student_id: STUDENT_ID, mentor_id: TEACHER_ID },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      if (sql.includes('INSERT INTO notifications')) {
        return { rows: [{ id: String(values[0]) }] as unknown as T[], rowCount: 1 };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  });
  const fakeDb = {
    transaction: async <T>(work: (t: SqlClient) => Promise<T>) => work(makeTx()),
  } as unknown as Database;

  // 1. LessonAgendaService.put -> classroom.agenda
  const agendaSvc = new LessonAgendaService(
    fakeDb,
    clock,
    {
      enrollment: async () => ({ mentor_id: TEACHER_ID, status: 'active' }),
      find: async () => null,
      firstIncompleteObjective: async () => null,
      put: async () => ({
        lesson_id: LESSON_ID,
        focus_prompt: 'Conditionals Type 2 & 3',
        warmup_tasks: '2-minute warmup',
        student_questions: '',
        version: 1,
        updated_at: now,
      }),
    } as unknown as AgendaRepository,
    fakeRealtime,
  );
  await agendaSvc.put(teacher, LESSON_ID, { focus_prompt: 'Conditionals Type 2 & 3', version: 0 });
  const agendaEvents = emitted.filter((e) => e.event === 'classroom.agenda');
  assert.equal(agendaEvents.length, 2);
  assert.deepEqual(agendaEvents.map((e) => e.userId).sort(), [STUDENT_ID, TEACHER_ID].sort());
  assert.deepEqual(agendaEvents[0]?.payload, {
    lesson_id: LESSON_ID,
    updated_at: now.toISOString(),
  });

  // 2. LessonNotesService.put -> classroom.notes
  const notesSvc = new LessonNotesService(
    fakeDb,
    clock,
    {
      find: async () => null,
      put: async () => ({
        lesson_id: LESSON_ID,
        teacher_id: TEACHER_ID,
        summary: 'Strong fluency today',
        strengths: 'Natural intonation',
        improvements: 'Articles usage',
        error_items: [],
        takeaways: [],
        version: 1,
        updated_at: now,
      }),
    } as unknown as NotesRepository,
    undefined,
    fakeRealtime,
  );
  await notesSvc.put(teacher, LESSON_ID, {
    summary: 'Strong fluency today',
    strengths: 'Natural intonation',
    improvements: 'Articles usage',
    version: 0,
  });
  const notesEvents = emitted.filter((e) => e.event === 'classroom.notes');
  assert.equal(notesEvents.length, 2);
  assert.deepEqual(notesEvents.map((e) => e.userId).sort(), [STUDENT_ID, TEACHER_ID].sort());
  assert.deepEqual(notesEvents[0]?.payload, {
    lesson_id: LESSON_ID,
    has_notes: true,
    updated_at: now.toISOString(),
  });

  // 3. AssignmentsService.create -> classroom.assignment ONLY when lesson_id is present
  let lastCreatedId = '';
  let lastCreatedTitle = '';
  let lastCreatedLessonId: string | null = null;
  const assignmentsSvc = new AssignmentsService(
    fakeDb,
    clock,
    {
      derivedLessonSkill: async () => 'speaking',
      create: async (
        _tx: SqlClient,
        input: { title: string; lesson_id?: string | null },
        _teacherId: string,
        _now: Date,
        id: string,
      ) => {
        lastCreatedId = id;
        lastCreatedTitle = input.title;
        lastCreatedLessonId = input.lesson_id ?? null;
      },
      find: async () => ({
        id: lastCreatedId,
        enrollment_id: ENROLLMENT_ID,
        lesson_id: lastCreatedLessonId,
        teacher_id: TEACHER_ID,
        title: lastCreatedTitle,
        instructions: 'Record a 2-minute answer.',
        due_at: new Date('2026-12-16T10:00:00.000Z'),
        focus_skill: 'speaking',
        template_id: null,
        version: 1,
        created_at: now,
        updated_at: now,
      }),
    } as unknown as AssignmentsRepository,
    {} as Pagination,
    {} as SubmissionCyclesRepository,
    undefined,
    undefined,
    undefined,
    fakeRealtime,
  );

  // Linked to lesson -> emits classroom.assignment to both student & teacher
  const createdLinked = await assignmentsSvc.create(teacher, {
    enrollment_id: ENROLLMENT_ID,
    lesson_id: LESSON_ID,
    title: 'Speaking Part 2 Practice',
    instructions: 'Record a 2-minute answer.',
    due_at: '2026-12-16T10:00:00.000Z',
  });
  const assignmentEvents = emitted.filter((e) => e.event === 'classroom.assignment');
  assert.equal(assignmentEvents.length, 2);
  assert.deepEqual(assignmentEvents.map((e) => e.userId).sort(), [STUDENT_ID, TEACHER_ID].sort());
  assert.deepEqual(assignmentEvents[0]?.payload, {
    lesson_id: LESSON_ID,
    enrollment_id: ENROLLMENT_ID,
    assignment_id: createdLinked.id,
    title: 'Speaking Part 2 Practice',
  });

  // Not linked to lesson -> must NOT emit classroom.assignment
  const countBeforeUnlinked = emitted.filter((e) => e.event === 'classroom.assignment').length;
  await assignmentsSvc.create(teacher, {
    enrollment_id: ENROLLMENT_ID,
    title: 'General Homework',
    instructions: 'Write an essay.',
    due_at: '2026-12-16T10:00:00.000Z',
  });
  assert.equal(
    emitted.filter((e) => e.event === 'classroom.assignment').length,
    countBeforeUnlinked,
  );
});

test('createApplication configures HTTP keepAliveTimeout >= 125s and headersTimeout > keepAliveTimeout to prevent Caddy 502 keepalive resets', async () => {
  assert.ok(HTTP_KEEP_ALIVE_TIMEOUT_MS >= 125_000);
  assert.ok(HTTP_HEADERS_TIMEOUT_MS > HTTP_KEEP_ALIVE_TIMEOUT_MS);

  const stubServer = { keepAliveTimeout: 5_000, headersTimeout: 60_000 };
  configureHttpServerTimeouts(stubServer);
  assert.equal(stubServer.keepAliveTimeout, HTTP_KEEP_ALIVE_TIMEOUT_MS);
  assert.equal(stubServer.headersTimeout, HTTP_HEADERS_TIMEOUT_MS);

  const app = await createApplication(
    new AppConfig({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://contract:unused@127.0.0.1:1/contract',
      APP_ORIGIN: 'https://test.example.invalid',
      CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars-long',
      AI_EXECUTION_MODE: 'disabled',
    }),
  );
  try {
    await app.listen(0, '127.0.0.1');
    const server = app.getHttpServer() as HttpServer;
    assert.ok(
      server.keepAliveTimeout >= 125_000,
      `Expected keepAliveTimeout >= 125000, got ${server.keepAliveTimeout}`,
    );
    assert.ok(
      server.headersTimeout > server.keepAliveTimeout,
      `Expected headersTimeout (${server.headersTimeout}) > keepAliveTimeout (${server.keepAliveTimeout})`,
    );
  } finally {
    await app.close();
  }
});
