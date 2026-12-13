import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import { PceAsyncTriggerService } from '../../apps/api/src/modules/pce/application/pce-async-trigger.service';
import { LessonQueryService } from '../../apps/api/src/modules/scheduling/lesson-query.service';
import type { LessonRepository } from '../../apps/api/src/modules/scheduling/lesson.repository';
import { lessonDetailOutput } from '../../apps/api/src/modules/scheduling/scheduling.dto';

interface JobRecord {
  id: string;
  status: string;
  error: string | null;
  deleted: boolean;
}

function createFakeJobDb(getLessonStatus: () => string | null) {
  const jobs: JobRecord[] = [];
  const enrollmentId = randomUUID();
  const studentId = randomUUID();
  const db = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes('INSERT INTO pce_generation_jobs')) {
        jobs.push({ id: String(params[0]), status: 'generating', error: null, deleted: false });
        return { rows: [{ id: String(params[0]) }], rowCount: 1 };
      }
      if (sql.includes('UPDATE pce_generation_jobs')) {
        const job = jobs.find((item) => item.id === String(params[0]));
        if (job) {
          job.status = String(params[1]);
          if (sql.includes('error_message = $3')) {
            job.error = params[2] ? String(params[2]) : null;
          }
        }
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('DELETE FROM pce_generation_jobs')) {
        const job = jobs.find((item) => item.id === String(params[0]));
        if (job) job.deleted = true;
        return { rows: [], rowCount: job ? 1 : 0 };
      }
      if (sql.includes('FROM lessons')) {
        const status = getLessonStatus();
        if (!status) return { rows: [], rowCount: 0 };
        return {
          rows: [{ enrollment_id: enrollmentId, student_id: studentId, status }],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };
  return { db: db as unknown as Database, jobs };
}

function attachLoggerSpy(service: PceAsyncTriggerService) {
  const warnings: string[] = [];
  const debugs: string[] = [];
  const target = service as unknown as {
    logger: { warn: (msg: unknown) => void; debug: (msg: unknown) => void };
  };
  target.logger = {
    warn(msg: unknown) {
      warnings.push(String(msg));
    },
    debug(msg: unknown) {
      debugs.push(String(msg));
    },
  };
  return { warnings, debugs };
}

test('NEW-03: skips stage_3_pre_lesson silently when lesson is cancelled after enqueue but before worker starts', async () => {
  let lessonStatus: string | null = 'scheduled';
  const { db, jobs } = createFakeJobDb(() => lessonStatus);
  let plannerCalled = false;

  const planner = {
    async generateStage3PreLesson() {
      plannerCalled = true;
      throw new AppError(409, 'INVALID_STATE');
    },
  } as unknown as CurriculumPlannerService;

  const service = new PceAsyncTriggerService(db, planner);
  const { warnings, debugs } = attachLoggerSpy(service);

  const ack = await service.triggerStage3PreLesson(randomUUID());
  assert.equal(ack.status, 'generating');

  // Lesson is immediately rescheduled/cancelled before setImmediate worker executes
  lessonStatus = 'cancelled';
  await service.drain();

  assert.equal(
    plannerCalled,
    false,
    'Should skip planner invocation when lesson already cancelled',
  );
  assert.equal(warnings.length, 0, `Expected 0 WARN logs, got: ${warnings.join('; ')}`);
  assert.ok(debugs.length >= 1, 'Expected a DEBUG log explaining the skipped stale Stage 3 job');
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.deleted, true, 'Obsolete generating job row should be cleaned up');
});

test('NEW-03: skips stage_3_pre_lesson without WARN when lesson is cancelled mid-flight and planner throws 409 INVALID_STATE', async () => {
  let lessonStatus: string | null = 'scheduled';
  const { db, jobs } = createFakeJobDb(() => lessonStatus);

  const planner = {
    async generateStage3PreLesson() {
      // Simulate reschedule cancelling the lesson while LLM generation was in flight
      lessonStatus = 'cancelled';
      throw new AppError(409, 'INVALID_STATE');
    },
  } as unknown as CurriculumPlannerService;

  const service = new PceAsyncTriggerService(db, planner);
  const { warnings, debugs } = attachLoggerSpy(service);

  await service.triggerStage3PreLesson(randomUUID());
  await service.drain();

  assert.equal(warnings.length, 0, `Expected 0 WARN logs, got: ${warnings.join('; ')}`);
  assert.ok(debugs.length >= 1, 'Expected a DEBUG log for mid-flight cancelled Stage 3 job');
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.deleted, true, 'Obsolete generating job row should be cleaned up');
  assert.notEqual(jobs[0]?.status, 'failed');
});

test('NEW-03: still logs WARN and marks failed if 409 INVALID_STATE occurs while lesson remains scheduled', async () => {
  const { db, jobs } = createFakeJobDb(() => 'scheduled');

  const planner = {
    async generateStage3PreLesson() {
      throw new AppError(409, 'INVALID_STATE');
    },
  } as unknown as CurriculumPlannerService;

  const service = new PceAsyncTriggerService(db, planner);
  const { warnings } = attachLoggerSpy(service);

  await service.triggerStage3PreLesson(randomUUID());
  await service.drain();

  assert.equal(warnings.length, 1);
  assert.match(warnings[0] ?? '', /INVALID_STATE/);
  assert.equal(jobs[0]?.status, 'failed');
  assert.equal(jobs[0]?.deleted, false);
});

test('NEW-03: skips stage_3_pre_lesson silently when lesson is deleted after enqueue before worker starts', async () => {
  let lessonStatus: string | null = 'scheduled';
  const { db, jobs } = createFakeJobDb(() => lessonStatus);
  let plannerCalled = false;

  const planner = {
    async generateStage3PreLesson() {
      plannerCalled = true;
      throw new AppError(404, 'NOT_FOUND');
    },
  } as unknown as CurriculumPlannerService;

  const service = new PceAsyncTriggerService(db, planner);
  const { warnings, debugs } = attachLoggerSpy(service);

  await service.triggerStage3PreLesson(randomUUID());
  // Lesson row removed before detached worker runs
  lessonStatus = null;
  await service.drain();

  assert.equal(plannerCalled, false, 'Must skip planner invocation when lesson no longer exists');
  assert.equal(warnings.length, 0, `Expected 0 WARN logs, got: ${warnings.join('; ')}`);
  assert.ok(debugs.length >= 1, 'Expected DEBUG log for deleted lesson');
  assert.equal(jobs[0]?.deleted, true, 'Obsolete generating job row should be cleaned up');
});

test('NEW-03: skips stage_3_pre_lesson silently when lesson is deleted mid-flight and planner throws 404 NOT_FOUND', async () => {
  let lessonStatus: string | null = 'scheduled';
  const { db, jobs } = createFakeJobDb(() => lessonStatus);

  const planner = {
    async generateStage3PreLesson() {
      lessonStatus = null;
      throw new AppError(404, 'NOT_FOUND');
    },
  } as unknown as CurriculumPlannerService;

  const service = new PceAsyncTriggerService(db, planner);
  const { warnings, debugs } = attachLoggerSpy(service);

  await service.triggerStage3PreLesson(randomUUID());
  await service.drain();

  assert.equal(warnings.length, 0, `Expected 0 WARN logs, got: ${warnings.join('; ')}`);
  assert.ok(debugs.length >= 1, 'Expected DEBUG log for mid-flight deleted lesson');
  assert.equal(jobs[0]?.deleted, true);
  assert.notEqual(jobs[0]?.status, 'failed');
});

test('NEW-03: does not swallow 409 INVALID_STATE when follow-up lesson status lookup fails with a DB error', async () => {
  const { db, jobs } = createFakeJobDb(() => 'scheduled');
  let lessonQueryCount = 0;
  const flakyDb = {
    async query(sql: string, params: unknown[] = []) {
      if (sql.includes('FROM lessons')) {
        lessonQueryCount += 1;
        // 1st call: enqueue scope check; 2nd call: pre-worker scope check; 3rd call: catch re-check fails
        if (lessonQueryCount >= 3) {
          throw new Error('connection terminated unexpectedly');
        }
      }
      return db.query(sql, params);
    },
  } as unknown as Database;

  const planner = {
    async generateStage3PreLesson() {
      throw new AppError(409, 'INVALID_STATE');
    },
  } as unknown as CurriculumPlannerService;

  const service = new PceAsyncTriggerService(flakyDb, planner);
  const { warnings } = attachLoggerSpy(service);

  await service.triggerStage3PreLesson(randomUUID());
  await service.drain();

  assert.equal(
    warnings.length,
    1,
    'Transient DB failure during catch verification must NOT silence real INVALID_STATE error',
  );
  assert.match(warnings[0] ?? '', /INVALID_STATE/);
  assert.equal(jobs[0]?.status, 'failed');
  assert.equal(jobs[0]?.deleted, false);
});

test('NEW-05: LessonQueryService.detail returns both student_display_name and teacher_display_name for teacher and student', async () => {
  const lessonId = randomUUID();
  const enrollmentId = randomUUID();
  const studentId = randomUUID();
  const teacherId = randomUUID();
  const availabilityId = randomUUID();
  const lessonRow = {
    id: lessonId,
    enrollment_id: enrollmentId,
    student_id: studentId,
    teacher_id: teacherId,
    availability_id: availabilityId,
    starts_at: '2026-12-13T09:00:00.000Z',
    ends_at: '2026-12-13T10:00:00.000Z',
    duration_minutes: 60,
    status: 'scheduled',
    lesson_kind: 'regular',
    meeting_url: null,
    cancellation_policy: null,
    cancellation_reason: null,
    cancelled_at: null,
    ended_at: null,
    version: 1,
    created_at: '2026-12-13T07:00:00.000Z',
    rescheduled_from_id: null,
    reschedule_count: 0,
    series_id: null,
  };

  const displayNames = new Map<string, string>([
    [teacherId, 'GV Video UAT'],
    [studentId, 'HV Video UAT'],
  ]);

  const tx: SqlClient = {
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM lesson_details')) return { rows: [lessonRow], rowCount: 1 };
      if (sql.includes('lesson_notes')) {
        return { rows: [{ has_notes: false, has_feedback: false }], rowCount: 1 };
      }
      if (sql.includes('FROM enrollments WHERE id=')) {
        return {
          rows: [{ status: 'active', mentor_id: teacherId, course_title_snapshot: 'IELTS 1-1' }],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM users WHERE id=')) {
        const name = displayNames.get(String(params[0]));
        return name ? { rows: [{ display_name: name }], rowCount: 1 } : { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as SqlClient;

  const db = {
    transaction: async <T>(fn: (client: SqlClient) => Promise<T>) => fn(tx),
  } as unknown as Database;
  const lessons = {
    activeUserWithRole: async () => true,
  } as unknown as LessonRepository;
  const service = new LessonQueryService(
    db,
    new Pagination(
      new AppConfig({
        NODE_ENV: 'test',
        DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/t',
        APP_ORIGIN: 'https://test.example.invalid',
        CSRF_SECRET: 'test-csrf-secret-value-at-least-32-chars',
      }),
    ),
    { now: () => new Date('2026-12-13T08:00:00.000Z') } as Clock,
    lessons,
  );

  const teacherView = await service.detail(
    {
      id: teacherId,
      display_name: 'GV Video UAT',
      email: 'gv@test.invalid',
      roles: ['teacher'],
      permissions: [],
      must_change_password: false,
      session_id: randomUUID(),
      csrf_token_hash: 'hash',
    },
    lessonId,
  );
  const parsedTeacherView = lessonDetailOutput.parse(teacherView);
  assert.equal(parsedTeacherView.student_display_name, 'HV Video UAT');
  assert.equal(parsedTeacherView.teacher_display_name, 'GV Video UAT');

  const studentView = await service.detail(
    {
      id: studentId,
      display_name: 'HV Video UAT',
      email: 'hv@test.invalid',
      roles: ['student'],
      permissions: [],
      must_change_password: false,
      session_id: randomUUID(),
      csrf_token_hash: 'hash',
    },
    lessonId,
  );
  const parsedStudentView = lessonDetailOutput.parse(studentView);
  assert.equal(parsedStudentView.student_display_name, 'HV Video UAT');
  assert.equal(parsedStudentView.teacher_display_name, 'GV Video UAT');
});
