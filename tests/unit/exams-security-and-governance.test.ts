import assert from 'node:assert/strict';
import test from 'node:test';
import { MemoryThrottleStore } from '../../apps/api/src/shared/authorization/throttle-store';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { AiSettingsService } from '../../apps/api/src/modules/ai/application/ai-settings.service';
import type { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { startExamAttemptInput } from '../../apps/api/src/modules/exams/exams.dto';
import { ExamsService } from '../../apps/api/src/modules/exams/exams.service';
import type { ExamContentStore } from '../../apps/api/src/modules/exams/exam-content.store';
import type {
  ExamPaperRow,
  ExamsRepository,
} from '../../apps/api/src/modules/exams/exams.repository';
import { PceApprovalService } from '../../apps/api/src/modules/pce/application/pce-approval.service';
import { PceContentGeneratorService } from '../../apps/api/src/modules/pce/application/pce-content-generator.service';
import type { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import { calibrateTargetDifficulty } from '../../apps/api/src/modules/pce/domain/difficulty-calibration.policy';
import { analyzeLearnerGaps } from '../../apps/api/src/modules/pce/domain/knowledge-gap-analyzer.policy';
import type { PceRepository } from '../../apps/api/src/modules/pce/infrastructure/pce.repository';

class FixedClock extends Clock {
  override now(): Date {
    return new Date('2026-12-06T09:00:00.000Z');
  }
}

const TEACHER_A_ID = '11111111-1111-4111-8111-111111111111';
const TEACHER_B_ID = '22222222-2222-4222-8222-222222222222';
const STUDENT_1_ID = '33333333-3333-4333-8333-333333333333';
const STUDENT_2_ID = '44444444-4444-4444-8444-444444444444';
const ADMIN_ID = '55555555-5555-4555-8555-555555555555';
const ENR_1_ID = '66666666-6666-4666-8666-666666666666';
const ENR_2_ID = '77777777-7777-4777-8777-777777777777';
const PAPER_ID = '88888888-8888-4888-8888-888888888888';

function makeActor(
  id: string,
  roles: Actor['roles'],
  permissions: Actor['permissions'] = [],
): Actor {
  return {
    id,
    roles,
    permissions,
    display_name: id,
    email: `${id}@test.invalid`,
    must_change_password: false,
    session_id: '99999999-9999-4999-8999-999999999999',
    csrf_token_hash: '0'.repeat(64),
  };
}

const teacherA = makeActor(TEACHER_A_ID, ['teacher']);
const teacherB = makeActor(TEACHER_B_ID, ['teacher']);
const student1 = makeActor(STUDENT_1_ID, ['student']);
const student2 = makeActor(STUDENT_2_ID, ['student']);
const adminManage = makeActor(ADMIN_ID, ['admin'], ['academics.manage']);

function makePaper(overrides: Partial<ExamPaperRow> = {}): ExamPaperRow {
  return {
    id: PAPER_ID,
    source_type: 'teacher',
    status: 'published',
    visibility: 'library',
    title: 'Sample Paper',
    summary: '',
    exam_track: 'ielts',
    cefr_level: 'B2',
    focus_skills: ['reading'],
    duration_minutes: 20,
    pass_percent: 70,
    is_timed: true,
    author_id: TEACHER_A_ID,
    author_name: 'Teacher A',
    enrollment_id: null,
    ai_metadata: {},
    source_metadata: {},
    content_r2_key: null,
    content_sha256: null,
    total_points: 10,
    question_count: 4,
    attachment_count: 0,
    version: 1,
    created_at: new Date('2026-12-01T00:00:00.000Z'),
    updated_at: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makeFakeDb(handler: SqlClient['query']): Database {
  const sqlClient: SqlClient = { query: handler };
  return {
    query: handler,
    async transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
      return work(sqlClient as unknown as Transaction);
    },
  } as unknown as Database;
}

test('BUG-25: startExamAttemptInput rejects adaptive mode and accepts exam/practice/retry_wrong', () => {
  assert.equal(
    startExamAttemptInput.safeParse({ enrollment_id: ENR_1_ID, attempt_mode: 'adaptive' }).success,
    false,
  );
  for (const mode of ['exam', 'practice', 'retry_wrong'] as const) {
    const parsed = startExamAttemptInput.safeParse({ enrollment_id: ENR_1_ID, attempt_mode: mode });
    assert.equal(parsed.success, true);
    if (parsed.success) assert.equal(parsed.data.attempt_mode, mode);
  }
  const defaulted = startExamAttemptInput.safeParse({ enrollment_id: ENR_1_ID });
  assert.equal(defaulted.success, true);
  if (defaulted.success) assert.equal(defaulted.data.attempt_mode, 'exam');
});

test('BUG-02: authorizePaperRead blocks cross-teacher drafts/assigned/private and student draft/null-enrollment private papers', async () => {
  let currentPaper = makePaper();
  let assignedToStudent1 = false;

  const db = makeFakeDb(
    async <T extends object = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[],
    ) => {
      if (sql.includes('FROM enrollments')) {
        const enrId = params?.[0];
        if (enrId === ENR_1_ID) {
          return {
            rows: [
              {
                id: ENR_1_ID,
                student_id: STUDENT_1_ID,
                mentor_id: TEACHER_A_ID,
                course_id: 'c1',
                status: 'active',
              } as unknown as T,
            ],
            rowCount: 1,
          };
        }
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('FROM exam_assignments')) {
        const sid = params?.[1];
        if (assignedToStudent1 && sid === STUDENT_1_ID) {
          return { rows: [{ id: 'asg-1' } as unknown as T], rowCount: 1 };
        }
        return { rows: [], rowCount: 0 };
      }
      return { rows: [], rowCount: 0 };
    },
  );

  const repo = {
    findPaper: async () => currentPaper,
    listPaperQuestions: async () => [],
    listAttachmentsForPaper: async () => [],
  } as unknown as ExamsRepository;

  const contentStore = {
    readPaperQuestionsOrFallback: async () => [],
  } as unknown as ExamContentStore;

  const service = new ExamsService(db, new FixedClock(), repo, contentStore);

  // Non-author teacher CANNOT read another teacher's draft library paper
  currentPaper = makePaper({ visibility: 'library', status: 'draft', author_id: TEACHER_A_ID });
  await assert.rejects(
    () => service.getPaper(teacherB, PAPER_ID),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
  // Author teacher CAN read own draft paper
  const ownDraft = await service.getPaper(teacherA, PAPER_ID);
  assert.equal(ownDraft.id, PAPER_ID);

  // Non-author teacher CANNOT read another teacher's assigned paper
  currentPaper = makePaper({
    visibility: 'assigned',
    status: 'published',
    author_id: TEACHER_A_ID,
  });
  await assert.rejects(
    () => service.getPaper(teacherB, PAPER_ID),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );

  // Non-author teacher CAN read published library paper
  currentPaper = makePaper({ visibility: 'library', status: 'published', author_id: TEACHER_A_ID });
  assert.equal((await service.getPaper(teacherB, PAPER_ID)).id, PAPER_ID);

  // Student CANNOT read draft library paper
  currentPaper = makePaper({ visibility: 'library', status: 'draft' });
  await assert.rejects(
    () => service.getPaper(student1, PAPER_ID),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );

  // Student CANNOT read private paper with null enrollment_id (IDOR fail-closed)
  currentPaper = makePaper({
    visibility: 'private',
    status: 'published',
    enrollment_id: null,
    source_type: 'ai',
    author_id: null,
  });
  await assert.rejects(
    () => service.getPaper(student1, PAPER_ID),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );

  // Student CANNOT read another student's private paper; owning student CAN
  currentPaper = makePaper({
    visibility: 'private',
    status: 'published',
    enrollment_id: ENR_1_ID,
    source_type: 'ai',
    author_id: null,
  });
  await assert.rejects(
    () => service.getPaper(student2, PAPER_ID),
    (err: unknown) => err instanceof AppError && (err.status === 403 || err.status === 404),
  );
  assert.equal((await service.getPaper(student1, PAPER_ID)).id, PAPER_ID);

  // Student CANNOT read unassigned assigned-paper; assigned student CAN
  currentPaper = makePaper({ visibility: 'assigned', status: 'published' });
  assignedToStudent1 = false;
  await assert.rejects(
    () => service.getPaper(student1, PAPER_ID),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
  assignedToStudent1 = true;
  assert.equal((await service.getPaper(student1, PAPER_ID)).id, PAPER_ID);
});

test('BUG-20: assignPaper and publishAndAssignPaper block private/AI assignment and non-admin bank paper hijack', async () => {
  let currentPaper = makePaper();

  const db = makeFakeDb(async () => ({ rows: [], rowCount: 0 }));
  const repo = {
    findPaper: async () => currentPaper,
  } as unknown as ExamsRepository;
  const contentStore = {} as ExamContentStore;
  const service = new ExamsService(db, new FixedClock(), repo, contentStore);

  // assignPaper blocks private/ai papers
  currentPaper = makePaper({
    source_type: 'ai',
    visibility: 'private',
    status: 'published',
    author_id: null,
  });
  await assert.rejects(
    () =>
      service.assignPaper(teacherA, PAPER_ID, {
        enrollment_id: ENR_1_ID,
        max_attempts: 2,
        note: '',
      }),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );

  // publishAndAssignPaper blocks non-admin teacher hijacking bank paper
  currentPaper = makePaper({
    source_type: 'bank',
    visibility: 'library',
    status: 'published',
    author_id: null,
  });
  await assert.rejects(
    () =>
      service.publishAndAssignPaper(teacherA, PAPER_ID, {
        visibility: 'assigned',
        enrollment_ids: [ENR_1_ID],
        max_attempts: 2,
        note: '',
      }),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );

  // publishAndAssignPaper blocks even admin publishing student private AI paper
  currentPaper = makePaper({
    source_type: 'ai',
    visibility: 'private',
    status: 'published',
    author_id: null,
  });
  await assert.rejects(
    () =>
      service.publishAndAssignPaper(adminManage, PAPER_ID, {
        visibility: 'library',
        enrollment_ids: [ENR_1_ID],
        max_attempts: 2,
        note: '',
      }),
    (err: unknown) => err instanceof AppError && err.status === 403,
  );
});

test('BUG-15: startAdaptiveAttempt rejects paused enrollments and unpaid first-purchase enrollments', async () => {
  let enrollmentStatus: 'active' | 'paused' = 'paused';
  let firstPurchasePaid = false;

  const db = makeFakeDb(async <T extends object = Record<string, unknown>>(sql: string) => {
    if (sql.includes('FROM enrollments')) {
      return {
        rows: [
          {
            id: ENR_1_ID,
            student_id: STUDENT_1_ID,
            mentor_id: TEACHER_A_ID,
            status: enrollmentStatus,
          } as unknown as T,
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM enrollment_requests')) {
      return {
        rows: [{ mentor_required: true, paid: firstPurchasePaid } as unknown as T],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  });

  const repo = {
    listAdaptiveBankPool: async () => [],
  } as unknown as ExamsRepository;
  const service = new ExamsService(db, new FixedClock(), repo, {} as ExamContentStore);

  // Paused enrollment -> 409 INVALID_STATE
  await assert.rejects(
    () =>
      service.startAdaptiveAttempt(student1, {
        enrollment_id: ENR_1_ID,
        exam_track: 'ielts',
        focus_skills: ['reading'],
      }),
    (err: unknown) => err instanceof AppError && err.status === 409 && err.code === 'INVALID_STATE',
  );

  // Active but unpaid first purchase -> 409 FIRST_PURCHASE_PAYMENT_REQUIRED
  enrollmentStatus = 'active';
  firstPurchasePaid = false;
  await assert.rejects(
    () =>
      service.startAdaptiveAttempt(student1, {
        enrollment_id: ENR_1_ID,
        exam_track: 'ielts',
        focus_skills: ['reading'],
      }),
    (err: unknown) =>
      err instanceof AppError &&
      err.status === 409 &&
      err.code === 'FIRST_PURCHASE_PAYMENT_REQUIRED',
  );
});

test('BUG-23: generateTeacherAiExam enforces ai_consents and daily_user_limit', async () => {
  let consentAllowed = false;
  let dailyUsed = 0;

  const db = makeFakeDb(async <T extends object = Record<string, unknown>>(sql: string) => {
    if (sql.includes('FROM enrollments')) {
      return {
        rows: [
          {
            id: ENR_1_ID,
            student_id: STUDENT_1_ID,
            mentor_id: TEACHER_A_ID,
            status: 'active',
          } as unknown as T,
        ],
        rowCount: 1,
      };
    }
    if (sql.includes('FROM ai_consents')) {
      return { rows: [{ allowed: consentAllowed } as unknown as T], rowCount: 1 };
    }
    if (sql.includes('FROM ai_jobs')) {
      return { rows: [{ count: dailyUsed } as unknown as T], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  });

  const aiSettings = {
    refreshConfig: async () => ({
      ai_enabled: true,
      execution_mode: 'live',
      consent_default: 'allowed',
      daily_user_limit: 5,
      learner_daily_limit: 5,
    }),
    resolveConsentDefault: async () => 'allowed',
  } as unknown as AiSettingsService;

  const service = new ExamsService(
    db,
    new FixedClock(),
    { listPublishedBankPapersForRetrieval: async () => [] } as unknown as ExamsRepository,
    {} as ExamContentStore,
    undefined,
    undefined,
    undefined,
    aiSettings,
    new MemoryThrottleStore(),
  );

  // Denied student consent -> 409 AI_CONSENT_REQUIRED
  await assert.rejects(
    () =>
      service.generateTeacherAiExam(teacherA, {
        target_enrollment_id: ENR_1_ID,
        exam_track: 'ielts',
        cefr_level: 'B2',
        focus_skills: ['reading'],
        duration_minutes: 20,
        generation_mode: 'generate_only',
      }),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'AI_CONSENT_REQUIRED',
  );

  // Consent allowed, but daily quota exhausted -> 429 AI_DAILY_LIMIT
  consentAllowed = true;
  dailyUsed = 5;
  await assert.rejects(
    () =>
      service.generateTeacherAiExam(teacherA, {
        target_enrollment_id: ENR_1_ID,
        exam_track: 'ielts',
        cefr_level: 'B2',
        focus_skills: ['reading'],
        duration_minutes: 20,
        generation_mode: 'generate_only',
      }),
    (err: unknown) =>
      err instanceof AppError && err.status === 429 && err.code === 'AI_DAILY_LIMIT',
  );
});

test('BUG-23: PceContentGeneratorService skips live LLM when allowLiveAi is false and PceApprovalService enforces daily quota', async () => {
  let aiInvocations = 0;
  const fakeProviders = {
    modeSummary: () => ({ ai_enabled: true, execution_mode: 'live' }),
    generateStructuredJson: async () => {
      aiInvocations += 1;
      throw new Error('Should not invoke live LLM when allowLiveAi=false');
    },
  } as unknown as AiProviderRegistry;

  const generator = new PceContentGeneratorService(fakeProviders);
  const profile = analyzeLearnerGaps({
    student_id: STUDENT_1_ID,
    assessment_mode: 'quick',
    interview: {
      goal: 'work',
      scenario: 'Họp nhóm công việc',
      scenario_choice: 'work_meeting',
      capacity: { mode: 'known', days: 3, minutes: 40 },
      barrier: 'listening',
      deadline: 'month',
    },
  });
  const envelopes = [calibrateTargetDifficulty(profile, 1)];

  const fallbackResult = await generator.generateStage1Roadmap({
    profile,
    envelopes,
    allowLiveAi: false,
  });
  assert.equal(aiInvocations, 0);
  assert.equal(fallbackResult.provenance, 'deterministic_fallback');

  // PceApprovalService enforces live daily quota on manual Stage 1 generation
  let plannerCalls = 0;
  const fakePlanner = {
    generateStage1Framework: async () => {
      plannerCalls += 1;
      return {
        framework_id: ENR_2_ID,
        status: 'draft_preview' as const,
        provenance: 'deterministic_fallback' as const,
        validation_report: {},
      };
    },
  } as unknown as CurriculumPlannerService;

  const aiSettings = {
    getEffective: async () => ({
      ai_enabled: true,
      execution_mode: 'live',
      daily_user_limit: 5,
      learner_daily_limit: 2,
    }),
  } as unknown as AiSettingsService;

  const approval = new PceApprovalService(
    makeFakeDb(async () => ({ rows: [], rowCount: 0 })),
    new FixedClock(),
    {} as PceRepository,
    fakePlanner,
    undefined,
    new MemoryThrottleStore(),
    aiSettings,
  );

  await approval.generateStudentRoadmap(student1);
  await approval.generateStudentRoadmap(student1);
  assert.equal(plannerCalls, 2);
  await assert.rejects(
    () => approval.generateStudentRoadmap(student1),
    (err: unknown) =>
      err instanceof AppError && err.status === 429 && err.code === 'AI_DAILY_LIMIT',
  );
});
