import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Response } from 'express';
import type { Actor, AuthRequest } from '../../apps/api/src/shared/authorization/actor';
import type { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import {
  R2RangeNotSatisfiableError,
  type R2StorageService,
} from '../../apps/api/src/shared/storage/r2-storage.service';
import { AttachmentsController } from '../../apps/api/src/modules/learning/presentation/attachments.controller';
import { AttachmentsService } from '../../apps/api/src/modules/learning/application/attachments.service';
import type { AssignmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assignments.repository';
import type { AttachmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/attachments.repository';
import { ClassroomController } from '../../apps/api/src/modules/scheduling/classroom.controller';
import type { ClassroomService } from '../../apps/api/src/modules/scheduling/classroom.service';
import { ResourcesService } from '../../apps/api/src/modules/learning/application/resources.service';
import type { ResourcesRepository } from '../../apps/api/src/modules/learning/infrastructure/resources.repository';
import type { AssignmentsService } from '../../apps/api/src/modules/learning/application/assignments.service';

const BASE_DEV_ENV: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
  APP_ORIGIN: 'https://localhost:8443',
  CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
};

const teacherActor: Actor = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 't@example.invalid',
  roles: ['teacher'],
  permissions: [],
  display_name: 'Teacher',
  session_id: 's1',
  csrf_token_hash: 'h1',
  must_change_password: false,
};

function makeResponseRecorder() {
  const headers = new Map<string, string>();
  let statusCode = 0;
  let sentBody: Buffer | undefined;
  let ended = false;
  const res = {
    setHeader(name: string, value: string) {
      headers.set(name.toLowerCase(), value);
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    send(body: Buffer) {
      sentBody = body;
      return this;
    },
    end() {
      ended = true;
      return this;
    },
  } as unknown as Response;
  return {
    res,
    snapshot: () => ({ statusCode, headers, sentBody, ended }),
  };
}

test('M-P2-04: AttachmentsController.downloadContent and ClassroomController.streamRecording serve 206 Partial Content, Accept-Ranges, Content-Range, and 416', async () => {
  const payload = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ', 'ascii');
  let lastAttachmentRange: string | undefined;
  const fakeAttachmentsSvc = {
    downloadContent: async (
      _actor: Actor,
      _attId: string,
      _forceDownload: boolean,
      rangeHeader?: string,
    ) => {
      lastAttachmentRange = rangeHeader;
      if (rangeHeader === 'bytes=999-1000') {
        throw new R2RangeNotSatisfiableError(payload.length);
      }
      if (rangeHeader === 'bytes=10-19') {
        return {
          status: 206 as const,
          body: payload.subarray(10, 20),
          mimeType: 'audio/wav',
          fileName: 'clip.wav',
          sizeBytes: 10,
          totalBytes: payload.length,
          start: 10,
          end: 19,
          contentDisposition: 'inline; filename="clip.wav"',
        };
      }
      return {
        status: 200 as const,
        body: payload,
        mimeType: 'audio/wav',
        fileName: 'clip.wav',
        sizeBytes: payload.length,
        totalBytes: payload.length,
        start: 0,
        end: payload.length - 1,
        contentDisposition: 'inline; filename="clip.wav"',
      };
    },
  } as unknown as AttachmentsService;

  const attCtrl = new AttachmentsController(fakeAttachmentsSvc, {} as R2StorageService);
  const makeReq = (range?: string) =>
    ({
      actor: teacherActor,
      headers: range ? { range } : {},
    }) as unknown as AuthRequest;

  const att206 = makeResponseRecorder();
  await attCtrl.downloadContent(
    makeReq('bytes=10-19'),
    '22222222-2222-4222-8222-222222222222',
    {},
    att206.res,
  );
  assert.equal(lastAttachmentRange, 'bytes=10-19');
  assert.equal(att206.snapshot().statusCode, 206);
  assert.equal(att206.snapshot().headers.get('accept-ranges'), 'bytes');
  assert.equal(att206.snapshot().headers.get('content-range'), `bytes 10-19/${payload.length}`);
  assert.equal(att206.snapshot().headers.get('content-length'), '10');
  assert.equal(att206.snapshot().sentBody?.toString('ascii'), 'ABCDEFGHIJ');

  const att416 = makeResponseRecorder();
  await attCtrl.downloadContent(
    makeReq('bytes=999-1000'),
    '22222222-2222-4222-8222-222222222222',
    {},
    att416.res,
  );
  assert.equal(att416.snapshot().statusCode, 416);
  assert.equal(att416.snapshot().headers.get('content-range'), `bytes */${payload.length}`);

  // Classroom recording streaming
  let lastRecRange: string | undefined;
  const fakeClassroomSvc = {
    downloadRecordingContent: async (_actor: Actor, _lessonId: string, rangeHeader?: string) => {
      lastRecRange = rangeHeader;
      if (rangeHeader === 'bytes=500-600') {
        throw new R2RangeNotSatisfiableError(payload.length);
      }
      if (rangeHeader === 'bytes=0-9') {
        return {
          status: 206 as const,
          body: payload.subarray(0, 10),
          contentType: 'video/webm',
          sizeBytes: 10,
          totalBytes: payload.length,
          start: 0,
          end: 9,
        };
      }
      return {
        status: 200 as const,
        body: payload,
        contentType: 'video/webm',
        sizeBytes: payload.length,
        totalBytes: payload.length,
        start: 0,
        end: payload.length - 1,
      };
    },
  } as unknown as ClassroomService;

  const clsCtrl = new ClassroomController(fakeClassroomSvc);
  const rec206 = makeResponseRecorder();
  await clsCtrl.streamRecording(
    makeReq('bytes=0-9'),
    '33333333-3333-4333-8333-333333333333',
    rec206.res,
  );
  assert.equal(lastRecRange, 'bytes=0-9');
  assert.equal(rec206.snapshot().statusCode, 206);
  assert.equal(rec206.snapshot().headers.get('accept-ranges'), 'bytes');
  assert.equal(rec206.snapshot().headers.get('content-range'), `bytes 0-9/${payload.length}`);
  assert.equal(rec206.snapshot().sentBody?.toString('ascii'), '0123456789');

  const rec416 = makeResponseRecorder();
  await clsCtrl.streamRecording(
    makeReq('bytes=500-600'),
    '33333333-3333-4333-8333-333333333333',
    rec416.res,
  );
  assert.equal(rec416.snapshot().statusCode, 416);
  assert.equal(rec416.snapshot().headers.get('content-range'), `bytes */${payload.length}`);
});

test('M-P2-16: ResourcesService.cloneToAssignment copies library_resource learning_attachments onto the new assignment', async () => {
  const templateId = '22222222-2222-4222-8222-222222222222';
  const assignmentId = '33333333-3333-4333-8333-333333333333';
  const enrollmentId = '44444444-4444-4444-8444-444444444444';
  const now = new Date('2026-12-09T10:00:00.000Z');

  const copiedR2Keys: string[] = [];
  const insertedClones: Array<{
    owner_kind: string;
    assignment_id: string | null;
    file_name: string;
  }> = [];

  const tx: SqlClient = {
    query: async <T extends object>() => ({ rows: [] as T[], rowCount: 0 }),
  };
  const fakeDb = {
    transaction: async <T>(work: (t: SqlClient) => Promise<T>) => work(tx),
  } as unknown as Database;

  const fakeResourcesRepo = {
    find: async () => ({
      id: templateId,
      owner_id: teacherActor.id,
      visibility: 'private',
      kind: 'assignment_template',
      title: 'IELTS Writing Task 2 Template',
      skill: 'writing',
      cefr_level: 'B2',
      content_json: { instructions: 'Write 250 words.' },
      version: 1,
      created_at: now.toISOString(),
      updated_at: now.toISOString(),
    }),
  } as unknown as ResourcesRepository;

  const fakeAssignmentsSvc = {
    create: async () => ({
      id: assignmentId,
      enrollment_id: enrollmentId,
      teacher_id: teacherActor.id,
      title: 'IELTS Writing Task 2 Template',
    }),
  } as unknown as AssignmentsService;

  const fakeAttachmentsRepo = {
    listByOwner: async (_sql: SqlClient, ownerKind: string, ownerId: string) => {
      if (ownerKind === 'library_resource' && ownerId === templateId) {
        return [
          {
            id: '55555555-5555-4555-8555-555555555555',
            owner_kind: 'library_resource',
            owner_id: templateId,
            assignment_id: null,
            lesson_id: null,
            resource_id: templateId,
            enrollment_id: null,
            uploaded_by: teacherActor.id,
            file_name: 'rubric.pdf',
            mime_type: 'application/pdf',
            size_bytes: 120,
            sha256: 'a'.repeat(64),
            r2_key: 'fluentduo/teaching-resources/t1/rubric.pdf',
            created_at: now.toISOString(),
          },
        ];
      }
      return [];
    },
    insert: async (
      _sql: SqlClient,
      input: { owner_kind: string; assignment_id: string | null; file_name: string },
    ) => {
      insertedClones.push(input);
      return input;
    },
  } as unknown as AttachmentsRepository;

  const fakeStorage = {
    isEnabled: () => true,
    getObject: async () => ({
      key: 'fluentduo/teaching-resources/t1/rubric.pdf',
      body: Buffer.from('%PDF-1.7 sample', 'ascii'),
      contentType: 'application/pdf',
      sizeBytes: 15,
    }),
    putObject: async (input: { relativeKey: string; body: Buffer }) => {
      copiedR2Keys.push(input.relativeKey);
      return {
        key: `fluentduo/${input.relativeKey}`,
        sha256: 'b'.repeat(64),
        sizeBytes: input.body.length,
      };
    },
    deleteObject: async () => undefined,
  } as unknown as R2StorageService;

  const svc = new ResourcesService(
    fakeDb,
    { now: () => now } as Clock,
    new Pagination(new AppConfig(BASE_DEV_ENV)),
    fakeResourcesRepo,
    fakeAssignmentsSvc,
    fakeAttachmentsRepo,
    fakeStorage,
  );

  await svc.cloneToAssignment(teacherActor, templateId, {
    enrollment_id: enrollmentId,
    due_at: '2026-12-20T10:00:00.000Z',
  });

  assert.equal(insertedClones.length, 1);
  assert.equal(insertedClones[0]?.owner_kind, 'assignment');
  assert.equal(insertedClones[0]?.assignment_id, assignmentId);
  assert.equal(insertedClones[0]?.file_name, 'rubric.pdf');
  assert.equal(copiedR2Keys.length, 1);
  assert.ok(copiedR2Keys[0]?.startsWith(`assignments/${assignmentId}/attachments/`));
});

test('M-P2-19: AttachmentsService blocks adding and deleting assignment attachments once submission is reviewed', async () => {
  const assignmentId = '33333333-3333-4333-8333-333333333333';
  const enrollmentId = '44444444-4444-4444-8444-444444444444';
  const studentId = '55555555-5555-4555-8555-555555555555';
  const attachmentId = '66666666-6666-4666-8666-666666666666';
  const now = new Date('2026-12-09T10:00:00.000Z');

  const tx: SqlClient = {
    query: async <T extends object>(sql: string) => {
      if (sql.includes('FROM enrollments')) {
        return {
          rows: [
            { status: 'active', student_id: studentId, mentor_id: teacherActor.id },
          ] as unknown as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };
  const fakeDb = {
    transaction: async <T>(work: (t: SqlClient) => Promise<T>) => work(tx),
  } as unknown as Database;

  const fakeAssignmentsRepo = {
    find: async () => ({
      id: assignmentId,
      enrollment_id: enrollmentId,
      teacher_id: teacherActor.id,
      due_at: new Date('2026-12-20T10:00:00.000Z'),
    }),
    submission: async () => ({
      id: '77777777-7777-4777-8777-777777777777',
      assignment_id: assignmentId,
      reviewed_at: new Date('2026-12-09T09:00:00.000Z'),
      revision_request_id: null,
      revision_due_at: null,
    }),
  } as unknown as AssignmentsRepository;

  const fakeAttachmentsRepo = {
    countByOwner: async () => 1,
    findById: async () => ({
      id: attachmentId,
      owner_kind: 'assignment',
      owner_id: assignmentId,
      assignment_id: assignmentId,
      lesson_id: null,
      resource_id: null,
      enrollment_id: enrollmentId,
      uploaded_by: teacherActor.id,
      file_name: 'sheet.txt',
      mime_type: 'text/plain',
      size_bytes: 10,
      sha256: 'a'.repeat(64),
      r2_key: 'k1',
      created_at: now.toISOString(),
    }),
    listByOwner: async () => [
      {
        id: attachmentId,
        owner_kind: 'assignment',
        owner_id: assignmentId,
        assignment_id: assignmentId,
        lesson_id: null,
        resource_id: null,
        enrollment_id: enrollmentId,
        uploaded_by: teacherActor.id,
        file_name: 'sheet.txt',
        mime_type: 'text/plain',
        size_bytes: 10,
        sha256: 'a'.repeat(64),
        r2_key: 'k1',
        created_at: now.toISOString(),
      },
    ],
    softDelete: async () => true,
  } as unknown as AttachmentsRepository;

  const fakeStorage = {
    isEnabled: () => true,
    maxUploadBytes: 10 * 1024 * 1024,
    putObject: async () => ({ key: 'k2', sha256: 'b'.repeat(64), sizeBytes: 5 }),
    deleteObject: async () => undefined,
  } as unknown as R2StorageService;

  const svc = new AttachmentsService(
    fakeDb,
    { now: () => now } as Clock,
    fakeStorage,
    fakeAssignmentsRepo,
    fakeAttachmentsRepo,
  );

  // List reports can_delete = false once graded
  const list = await svc.listForAssignment(teacherActor, assignmentId);
  assert.equal(list.items[0]?.can_delete, false);

  // Adding attachment rejected with 409 ASSIGNMENT_ALREADY_GRADED
  await assert.rejects(
    () => svc.assertCanUploadForAssignment(teacherActor, assignmentId),
    (err: { status?: number; code?: string }) =>
      err.status === 409 && err.code === 'ASSIGNMENT_ALREADY_GRADED',
  );
  await assert.rejects(
    () =>
      svc.uploadForAssignment(teacherActor, assignmentId, {
        originalName: 'extra.txt',
        reportedMimeType: 'text/plain',
        buffer: Buffer.from('extra', 'utf8'),
      }),
    (err: { status?: number; code?: string }) =>
      err.status === 409 && err.code === 'ASSIGNMENT_ALREADY_GRADED',
  );

  // Deleting attachment rejected with 409 ASSIGNMENT_ALREADY_GRADED
  await assert.rejects(
    () => svc.remove(teacherActor, attachmentId),
    (err: { status?: number; code?: string }) =>
      err.status === 409 && err.code === 'ASSIGNMENT_ALREADY_GRADED',
  );
});
