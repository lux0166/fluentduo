import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Pagination } from '../../apps/api/src/shared/database/pagination';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import type { AcademicsRepository } from '../../apps/api/src/modules/academics/academics.repository';
import {
  EnrollmentRequestsService,
  type Stage2ModuleTrigger,
} from '../../apps/api/src/modules/academics/enrollment-requests.service';
import type { AvailabilityRepository } from '../../apps/api/src/modules/scheduling/availability.repository';
import { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import type { LearningMaterialRetrieverService } from '../../apps/api/src/modules/pce/application/learning-material-retriever.service';
import type { PceContentGeneratorService } from '../../apps/api/src/modules/pce/application/pce-content-generator.service';
import type {
  CurriculumFrameworkRow,
  CurriculumModuleRow,
  PceRepository,
} from '../../apps/api/src/modules/pce/infrastructure/pce.repository';

function makeFakeDatabase(): Database {
  const tx = {
    query: async () => ({ rows: [], rowCount: 0 }),
  } as unknown as Transaction;
  return {
    query: async () => ({ rows: [], rowCount: 0 }),
    transaction: async <T>(fn: (client: Transaction) => Promise<T>) => fn(tx),
  } as unknown as Database;
}

function makeFramework(studentId: string, enrollmentId: string | null): CurriculumFrameworkRow {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    student_id: studentId,
    enrollment_id: enrollmentId,
    source_assessment_id: studentId,
    assessment_mode: 'full',
    status: 'pending_review',
    entry_cefr: 'A2',
    target_cefr: 'B1',
    learner_profile_json: {},
    roadmap_json: {},
    validation_report_json: {},
    provenance: 'ai_live',
    approved_by: null,
    approved_at: null,
    version: 1,
    final_report_package_id: null,
    continuation_framework_id: null,
    created_at: now,
    updated_at: now,
  };
}

function makeModule(frameworkId: string): CurriculumModuleRow {
  const now = new Date().toISOString();
  return {
    id: randomUUID(),
    framework_id: frameworkId,
    module_index: 1,
    title: 'Module 1',
    target_cefr: 'B1',
    learning_objectives_json: [],
    topics_json: [],
    status: 'approved',
    synced_plan_id: null,
    approved_by: null,
    approved_at: null,
    version: 1,
    adapted_from_evaluation_id: null,
    adaptation_notes: null,
    created_at: now,
    updated_at: now,
  };
}

test('adoptTrialFramework returns {false,false} and does not transfer when no trial framework exists', async () => {
  const studentId = randomUUID();
  const paidEnrollmentId = randomUUID();
  const transfers: unknown[] = [];

  const fakeRepo = {
    findFrameworkByEnrollment: async () => null,
    findTrialFrameworkForStudent: async () => null,
    transferFrameworkToEnrollment: async (...args: unknown[]) => {
      transfers.push(args);
    },
    listModulesByFramework: async () => [],
  } as unknown as PceRepository;

  const planner = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    {} as LearningMaterialRetrieverService,
    {} as PceContentGeneratorService,
  );

  const result = await planner.adoptTrialFramework(paidEnrollmentId, studentId);
  assert.deepEqual(result, { transferred: false, hasModules: false });
  assert.equal(transfers.length, 0);
});

test('adoptTrialFramework transfers trial framework and reports hasModules=true when modules exist', async () => {
  const studentId = randomUUID();
  const trialEnrollmentId = randomUUID();
  const paidEnrollmentId = randomUUID();
  const trialFramework = makeFramework(studentId, trialEnrollmentId);
  const transfers: Array<{
    frameworkId: string;
    fromEnrollmentId: string;
    toEnrollmentId: string;
  }> = [];

  const fakeRepo = {
    findFrameworkByEnrollment: async () => null,
    findTrialFrameworkForStudent: async (_sql: SqlClient, sid: string, exclude: string) => {
      assert.equal(sid, studentId);
      assert.equal(exclude, paidEnrollmentId);
      return trialFramework;
    },
    transferFrameworkToEnrollment: async (
      _sql: SqlClient,
      frameworkId: string,
      fromEnrollmentId: string,
      toEnrollmentId: string,
    ) => {
      transfers.push({ frameworkId, fromEnrollmentId, toEnrollmentId });
    },
    listModulesByFramework: async (_sql: SqlClient, frameworkId: string) => {
      assert.equal(frameworkId, trialFramework.id);
      return [makeModule(trialFramework.id)];
    },
  } as unknown as PceRepository;

  const planner = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    {} as LearningMaterialRetrieverService,
    {} as PceContentGeneratorService,
  );

  const result = await planner.adoptTrialFramework(paidEnrollmentId, studentId);
  assert.deepEqual(result, { transferred: true, hasModules: true });
  assert.deepEqual(transfers, [
    {
      frameworkId: trialFramework.id,
      fromEnrollmentId: trialEnrollmentId,
      toEnrollmentId: paidEnrollmentId,
    },
  ]);
});

test('adoptTrialFramework transfers trial framework and reports hasModules=false when 0 modules exist', async () => {
  const studentId = randomUUID();
  const trialEnrollmentId = randomUUID();
  const paidEnrollmentId = randomUUID();
  const trialFramework = makeFramework(studentId, trialEnrollmentId);
  const transfers: Array<{
    frameworkId: string;
    fromEnrollmentId: string;
    toEnrollmentId: string;
  }> = [];

  const fakeRepo = {
    findFrameworkByEnrollment: async () => null,
    findTrialFrameworkForStudent: async () => trialFramework,
    transferFrameworkToEnrollment: async (
      _sql: SqlClient,
      frameworkId: string,
      fromEnrollmentId: string,
      toEnrollmentId: string,
    ) => {
      transfers.push({ frameworkId, fromEnrollmentId, toEnrollmentId });
    },
    listModulesByFramework: async () => [],
  } as unknown as PceRepository;

  const planner = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    {} as LearningMaterialRetrieverService,
    {} as PceContentGeneratorService,
  );

  const result = await planner.adoptTrialFramework(paidEnrollmentId, studentId);
  assert.deepEqual(result, { transferred: true, hasModules: false });
  assert.equal(transfers.length, 1);
});

test('adoptTrialFramework skips transfer when target enrollment already has a framework', async () => {
  const studentId = randomUUID();
  const paidEnrollmentId = randomUUID();
  const existingFramework = makeFramework(studentId, paidEnrollmentId);
  let trialLookupCalls = 0;
  let transferCalls = 0;

  const fakeRepo = {
    findFrameworkByEnrollment: async () => existingFramework,
    findTrialFrameworkForStudent: async () => {
      trialLookupCalls += 1;
      return null;
    },
    transferFrameworkToEnrollment: async () => {
      transferCalls += 1;
    },
    listModulesByFramework: async () => [],
  } as unknown as PceRepository;

  const planner = new CurriculumPlannerService(
    makeFakeDatabase(),
    fakeRepo,
    {} as LearningMaterialRetrieverService,
    {} as PceContentGeneratorService,
  );

  const result = await planner.adoptTrialFramework(paidEnrollmentId, studentId);
  assert.deepEqual(result, { transferred: false, hasModules: false });
  assert.equal(trialLookupCalls, 0);
  assert.equal(transferCalls, 0);
});

function makeEnrollmentService(
  studentId: string,
  mentorId: string,
  courseId: string,
  enrollmentId: string,
  stage2Trigger: Stage2ModuleTrigger,
) {
  let createdRequestId = '';
  const fakeSql: SqlClient = {
    async query<T extends object>(sql: string, values?: readonly unknown[]) {
      const q = sql.replace(/\s+/g, ' ').trim();
      if (q.startsWith('SELECT p.user_id FROM student_profiles')) {
        return { rows: [{ user_id: studentId }] as T[], rowCount: 1 };
      }
      if (
        q.startsWith('SELECT 1 FROM enrollment_requests') ||
        q.startsWith('SELECT 1 FROM enrollments')
      ) {
        return { rows: [] as T[], rowCount: 0 };
      }
      if (
        q.startsWith('SELECT id, code, package_units, price_vnd, is_trial_eligible FROM courses')
      ) {
        return {
          rows: [
            {
              id: courseId,
              code: 'BUS-12',
              package_units: 12,
              price_vnd: 2400000,
              is_trial_eligible: true,
            },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.includes('teacher_profiles')) {
        return {
          rows: [
            { default_meeting_url: 'https://meet.example.invalid/r', is_listed_publicly: true },
          ] as T[],
          rowCount: 1,
        };
      }
      if (q.startsWith('INSERT INTO enrollment_requests')) {
        createdRequestId = String(values?.[0] ?? '');
        return { rows: [] as T[], rowCount: 1 };
      }
      if (q.startsWith('SELECT r.id,r.student_id')) {
        return {
          rows: [
            {
              id: createdRequestId,
              student_id: studentId,
              course_id: courseId,
              mentor_id: mentorId,
              request_kind: 'upgrade',
              student_name: 'Learner',
              course_name: 'Business 1-1',
              mentor_name: 'Mentor',
              status: 'approved',
              enrollment_id: enrollmentId,
              reason: null,
              version: 2,
              created_at: new Date().toISOString(),
            },
          ] as T[],
          rowCount: 1,
        };
      }
      return { rows: [] as T[], rowCount: 0 };
    },
  };

  const fakeIdem = {
    async execute<T>(
      _actor: Actor,
      _scope: string,
      _key: unknown,
      _input: unknown,
      fn: (tx: Transaction) => Promise<{ status: number; body: T }>,
    ) {
      return fn(fakeSql as Transaction);
    },
  } as unknown as Idempotency;

  const fakeAcademics = {
    createEnrollment: async () => ({ id: enrollmentId }),
  } as unknown as AcademicsRepository;

  const fakeAvailability = {
    slots: async () => [
      {
        availability_id: randomUUID(),
        starts_at: new Date(Date.now() + 86_400_000),
      },
    ],
  } as unknown as AvailabilityRepository;

  return new EnrollmentRequestsService(
    fakeSql as unknown as Database,
    new AppConfig({
      NODE_ENV: 'test',
      APP_ORIGIN: 'https://fluentduo.test',
      DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/fluentduo_test',
      CSRF_SECRET: 'unit-test-csrf-secret-at-least-32-characters',
      MEETING_LINK_PROVIDER: 'manual',
    }),
    new Clock(),
    fakeIdem,
    {} as Pagination,
    fakeAcademics,
    fakeAvailability,
    stage2Trigger,
  );
}

test('EnrollmentRequestsService defers trial PCE transfer on unpaid upgrade checkout so abandoned checkout never strips active trial framework', async () => {
  const studentId = randomUUID();
  const mentorId = randomUUID();
  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  const adoptCalls: Array<{ enrollmentId: string; studentId: string }> = [];
  const stage2Calls: Array<{ enrollmentId: string; studentId: string }> = [];

  const studentActor: Actor = {
    id: studentId,
    email: 'learner@example.invalid',
    roles: ['student'],
    permissions: [],
    display_name: 'Learner',
    session_id: randomUUID(),
    csrf_token_hash: 'test',
    must_change_password: false,
  };

  const service = makeEnrollmentService(studentId, mentorId, courseId, enrollmentId, {
    async hasTrialFramework() {
      return true;
    },
    async adoptTrialFramework(enrId, sid) {
      adoptCalls.push({ enrollmentId: enrId, studentId: sid });
      return { transferred: true, hasModules: true };
    },
    async triggerStage2Module1(enrId, sid) {
      stage2Calls.push({ enrollmentId: enrId, studentId: sid });
    },
  });

  const upgradeRes = await service.submit(
    studentActor,
    { course_id: courseId, mentor_id: mentorId, request_kind: 'upgrade' },
    randomUUID(),
  );

  assert.equal(upgradeRes.status, 201);
  assert.equal(adoptCalls.length, 0);
  assert.equal(stage2Calls.length, 0);

  const standardWithTrialRes = await service.submit(
    studentActor,
    { course_id: courseId, mentor_id: mentorId, request_kind: 'standard' },
    randomUUID(),
  );
  assert.equal(standardWithTrialRes.status, 201);
  assert.equal(adoptCalls.length, 0);
  assert.equal(stage2Calls.length, 0);
});

test('EnrollmentRequestsService triggers Stage 2 immediately on trial enrollment where complimentary credit is active', async () => {
  const studentId = randomUUID();
  const mentorId = randomUUID();
  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  const adoptCalls: Array<{ enrollmentId: string; studentId: string }> = [];
  const stage2Calls: Array<{ enrollmentId: string; studentId: string }> = [];

  const studentActor: Actor = {
    id: studentId,
    email: 'learner@example.invalid',
    roles: ['student'],
    permissions: [],
    display_name: 'Learner',
    session_id: randomUUID(),
    csrf_token_hash: 'test',
    must_change_password: false,
  };

  const service = makeEnrollmentService(studentId, mentorId, courseId, enrollmentId, {
    async adoptTrialFramework(enrId, sid) {
      adoptCalls.push({ enrollmentId: enrId, studentId: sid });
      return { transferred: false, hasModules: false };
    },
    async triggerStage2Module1(enrId, sid) {
      stage2Calls.push({ enrollmentId: enrId, studentId: sid });
    },
  });

  const res = await service.submit(
    studentActor,
    { course_id: courseId, mentor_id: mentorId, request_kind: 'trial' },
    randomUUID(),
  );

  assert.equal(res.status, 201);
  assert.equal(adoptCalls.length, 0);
  assert.deepEqual(stage2Calls, [{ enrollmentId, studentId }]);
});

test('CurriculumPlannerService.onPaidEnrollmentSettled transfers trial framework atomically and only triggers Stage 2 when 0 modules exist', async () => {
  const studentId = randomUUID();
  const trialEnrollmentId = randomUUID();
  const paidEnrollmentId = randomUUID();
  const trialFramework = makeFramework(studentId, trialEnrollmentId);
  const transfers: Array<{
    frameworkId: string;
    fromEnrollmentId: string;
    toEnrollmentId: string;
  }> = [];
  const stage2Calls: Array<{ enrollmentId: string; studentId: string }> = [];

  const makePlanner = (modules: CurriculumModuleRow[]) => {
    const fakeRepo = {
      findFrameworkByEnrollment: async () => null,
      findTrialFrameworkForStudent: async () => trialFramework,
      transferFrameworkToEnrollment: async (
        _sql: SqlClient,
        frameworkId: string,
        fromEnrollmentId: string,
        toEnrollmentId: string,
      ) => {
        transfers.push({ frameworkId, fromEnrollmentId, toEnrollmentId });
      },
      listModulesByFramework: async () => modules,
    } as unknown as PceRepository;

    const planner = new CurriculumPlannerService(
      makeFakeDatabase(),
      fakeRepo,
      {} as LearningMaterialRetrieverService,
      {} as PceContentGeneratorService,
    );
    planner.triggerStage2Module1 = async (enrId, sid) => {
      stage2Calls.push({ enrollmentId: enrId, studentId: sid });
      return {} as never;
    };
    return planner;
  };

  const plannerWithModules = makePlanner([makeModule(trialFramework.id)]);
  const resWithModules = await plannerWithModules.onPaidEnrollmentSettled(
    paidEnrollmentId,
    studentId,
  );
  assert.deepEqual(resWithModules, { transferred: true, hasModules: true });
  assert.equal(transfers.length, 1);
  assert.equal(stage2Calls.length, 0);

  const plannerWithoutModules = makePlanner([]);
  const resWithoutModules = await plannerWithoutModules.onPaidEnrollmentSettled(
    paidEnrollmentId,
    studentId,
  );
  assert.deepEqual(resWithoutModules, { transferred: true, hasModules: false });
  assert.equal(transfers.length, 2);
  assert.deepEqual(stage2Calls, [{ enrollmentId: paidEnrollmentId, studentId }]);
});

test('onPaidEnrollmentSettled handles concurrent transfer 409 conflict and bootstraps Stage 2 for standard/upgrade paid enrollments', async () => {
  const studentId = randomUUID();
  const trialEnrollmentId = randomUUID();
  const paidStandardEnrollmentId = randomUUID();
  const trialFramework = makeFramework(studentId, trialEnrollmentId);
  const stage2Calls: Array<{ enrollmentId: string; studentId: string }> = [];

  const dbWithStandardReq = {
    query: async (sql: string) => {
      if (sql.includes('FROM enrollment_requests')) {
        return { rows: [{ id: randomUUID() }], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
    transaction: async <T>(fn: (client: Transaction) => Promise<T>) =>
      fn({ query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Transaction),
  } as unknown as Database;

  const fakeRepo = {
    findFrameworkByEnrollment: async () => null,
    findTrialFrameworkForStudent: async () => trialFramework,
    findLatestUnboundDraftFrameworkForStudent: async () => null,
    transferFrameworkToEnrollment: async () => {
      throw new AppError(409, 'INVALID_STATE');
    },
    listModulesByFramework: async () => [],
  } as unknown as PceRepository;

  const planner = new CurriculumPlannerService(
    dbWithStandardReq,
    fakeRepo,
    {} as LearningMaterialRetrieverService,
    {} as PceContentGeneratorService,
  );
  planner.triggerStage2Module1 = async (enrId, sid) => {
    stage2Calls.push({ enrollmentId: enrId, studentId: sid });
    return {} as never;
  };

  const res = await planner.onPaidEnrollmentSettled(paidStandardEnrollmentId, studentId);
  assert.deepEqual(res, { transferred: false, hasModules: false });
  assert.deepEqual(stage2Calls, [{ enrollmentId: paidStandardEnrollmentId, studentId }]);
});
