import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Database } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import { PceAsyncTriggerService } from '../../apps/api/src/modules/pce/application/pce-async-trigger.service';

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
