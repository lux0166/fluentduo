import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import { AiPracticeWorkerService } from '../../apps/api/src/modules/ai/application/ai-practice-worker.service';
import { AiPracticeService } from '../../apps/api/src/modules/ai/application/ai-practice.service';
import { wrapPcm16LeToWavBuffer } from '../../apps/api/src/modules/ai/domain/audio-inspector';
import { AiPracticeRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-practice.repository';
import { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { parseAudioAttemptRequest } from '../../apps/api/src/modules/ai/infrastructure/audio-upload';
import type { Request, Response } from 'express';
import { AssessmentsService } from '../../apps/api/src/modules/learning/application/assessments.service';
import { PlansService } from '../../apps/api/src/modules/learning/application/plans.service';
import { TeachingContextService } from '../../apps/api/src/modules/learning/application/teaching-context.service';
import { AssessmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assessments.repository';
import { PlansRepository } from '../../apps/api/src/modules/learning/infrastructure/plans.repository';
import { RubricsRepository } from '../../apps/api/src/modules/learning/infrastructure/rubrics.repository';
import { StageProgressRepository } from '../../apps/api/src/modules/learning/infrastructure/stage-progress.repository';
import { TeachingContextRepository } from '../../apps/api/src/modules/learning/infrastructure/teaching-context.repository';
import type { Actor, Role } from '../../apps/api/src/shared/authorization/actor';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Database } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import { expectedPublicTables } from '../helpers/schema';

class TestClock extends Clock {
  instant = new Date('2026-11-19T08:00:00Z');
  override now(): Date {
    return new Date(this.instant);
  }
}

function createHarness(
  envOverrides: Record<string, string | undefined> = {},
  fetchImpl?: typeof fetch,
) {
  const runtime = process.env.TEST_DATABASE_URL;
  const migrator = process.env.TEST_MIGRATOR_DATABASE_URL;
  if (
    !runtime ||
    !migrator ||
    !new URL(runtime).pathname.endsWith('_test') ||
    !new URL(migrator).pathname.endsWith('_test')
  ) {
    throw new Error('Dedicated *_test TEST_DATABASE_URL and TEST_MIGRATOR_DATABASE_URL required');
  }

  const clock = new TestClock();
  const config = new AppConfig({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: runtime,
    APP_ORIGIN: 'https://ai-practice-int.example.invalid',
    CSRF_SECRET: randomUUID() + randomUUID(),
    ...envOverrides,
  });

  const db = new Database(config);
  const fixtures = new Pool({ connectionString: migrator, max: 4 });
  const pagination = new Pagination(config);
  const idem = new Idempotency(db);
  const practiceRepo = new AiPracticeRepository();
  const providers = new AiProviderRegistry(config, fetchImpl);
  const practiceWorker = new AiPracticeWorkerService(db, clock, practiceRepo, providers);
  const practiceService = new AiPracticeService(
    db,
    config,
    clock,
    pagination,
    idem,
    practiceRepo,
    providers,
    practiceWorker,
  );

  const plansRepo = new PlansRepository();
  const stageProgressRepo = new StageProgressRepository();
  const assessmentsRepo = new AssessmentsRepository();
  const rubricsRepo = new RubricsRepository();
  const teachingContextRepo = new TeachingContextRepository();

  const teachingContext = new TeachingContextService(
    db,
    clock,
    teachingContextRepo,
    plansRepo,
    assessmentsRepo,
    stageProgressRepo,
  );

  const plans = new PlansService(
    db,
    clock,
    plansRepo,
    idem,
    stageProgressRepo,
    pagination,
    assessmentsRepo,
    rubricsRepo,
  );
  const assessments = new AssessmentsService(
    db,
    clock,
    assessmentsRepo,
    idem,
    pagination,
    rubricsRepo,
  );

  async function createActor(role: Role, displayName = `Practice ${role}`): Promise<Actor> {
    const id = randomUUID();
    const email = `practice-${role}-${id}@example.invalid`;
    await fixtures.query(
      'INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)',
      [id, email, 'integration-hash', displayName],
    );
    await fixtures.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [id, role]);
    if (role === 'student') {
      await fixtures.query(
        'INSERT INTO student_profiles(user_id,contact,target_description) VALUES($1,$2,$3)',
        [id, '0909555666', 'Đạt IELTS Academic 7.0 để đi du học.'],
      );
    }
    if (role === 'teacher') {
      await fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [id]);
    }
    return {
      id,
      email,
      roles: [role],
      permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
      display_name: displayName,
      session_id: randomUUID(),
      csrf_token_hash: 'integration-fixture',
      must_change_password: false,
    };
  }

  async function seedEnrollment(options: {
    mentorId: string;
    studentId: string;
    courseTitle?: string;
    onboardingPolicy?: 'flexible' | 'diagnostic_required';
    status?: 'active' | 'closed';
  }) {
    const courseId = randomUUID();
    const enrollmentId = randomUUID();
    const title = options.courseTitle ?? 'IELTS Academic Mastery';
    const policy = options.onboardingPolicy ?? 'diagnostic_required';
    const status = options.status ?? 'active';
    await fixtures.query(
      'INSERT INTO courses(id,code,title,package_units,price_vnd,onboarding_policy) VALUES($1,$2,$3,12,4800000,$4)',
      [courseId, `PRC-${courseId.slice(0, 8)}`, title, policy],
    );
    await fixtures.query(
      'INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd,onboarding_policy_snapshot,status) VALUES($1,$2,$3,$4,$5,12,4800000,$6,$7)',
      [enrollmentId, options.studentId, options.mentorId, courseId, title, policy, status],
    );
    return enrollmentId;
  }

  async function seedLessonError(options: {
    enrollmentId: string;
    teacherId: string;
    category: 'grammar' | 'vocabulary' | 'pronunciation' | 'fluency';
    learnerExpression: string;
    correctedExpression: string;
    explanation: string;
  }) {
    const lessonId = randomUUID();
    const availabilityId = randomUUID();
    const start = new Date('2026-11-10T09:00:00Z');
    const end = new Date('2026-11-10T10:00:00Z');
    await fixtures.query(
      'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
      [availabilityId, options.teacherId, start, end],
    );
    await fixtures.query(
      `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind,ended_at)
       VALUES($1,$2,$3,$4,'completed','diagnostic',CURRENT_TIMESTAMP)`,
      [lessonId, options.enrollmentId, availabilityId, start],
    );
    await fixtures.query(
      `INSERT INTO lesson_notes(lesson_id,summary,strengths,improvements)
       VALUES($1,'Completed diagnostic session','Clear main ideas','Watch past tense consistency')`,
      [lessonId],
    );
    const errorId = randomUUID();
    await fixtures.query(
      `INSERT INTO lesson_error_items(id,lesson_id,sequence_no,category,learner_expression,corrected_expression,explanation)
       VALUES($1,$2,1,$3,$4,$5,$6)`,
      [
        errorId,
        lessonId,
        options.category,
        options.learnerExpression,
        options.correctedExpression,
        options.explanation,
      ],
    );
    return errorId;
  }

  async function waitForSessionReady(actor: Actor, sessionId: string) {
    for (let i = 0; i < 80; i++) {
      const current = await practiceService.getSession(actor, sessionId);
      if (current.status !== 'queued') {
        return current;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for practice session ${sessionId}`);
  }

  async function waitForAttemptTerminal(actor: Actor, sessionId: string, attemptNumber: number) {
    for (let i = 0; i < 80; i++) {
      const current = await practiceService.getSession(actor, sessionId);
      const attempt = current.attempts.find((a) => a.attempt_number === attemptNumber);
      if (attempt && attempt.status !== 'queued' && attempt.status !== 'running') {
        return { session: current, attempt };
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for attempt ${attemptNumber} of session ${sessionId}`);
  }

  return {
    clock,
    config,
    db,
    fixtures,
    practiceRepo,
    providers,
    practiceService,
    practiceWorker,
    plans,
    assessments,
    teachingContext,
    createActor,
    seedEnrollment,
    seedLessonError,
    waitForSessionReady,
    waitForAttemptTerminal,
    async close() {
      await practiceWorker.onModuleDestroy();
      await idem.onModuleDestroy();
      await db.onApplicationShutdown();
      await fixtures.end();
    },
  };
}

const errCode = (code: string) => (error: unknown) =>
  error instanceof AppError && error.code === code;

let harness: ReturnType<typeof createHarness>;

before(() => {
  harness = createHarness({ AI_ENABLED: 'true', AI_EXECUTION_MODE: 'fixture' });
});

after(async () => {
  if (harness) await harness.close();
});

test('public schema includes practice audio, reviews, consent and placement comparisons', async () => {
  const res = await harness.fixtures.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`,
  );
  const names = res.rows.map((r) => r.table_name);
  assert.ok(names.includes('ai_practice_sessions'));
  assert.ok(names.includes('ai_practice_attempts'));
  assert.ok(names.includes('ai_practice_attempt_audio'));
  assert.ok(names.includes('ai_practice_listening_audio'));
  assert.ok(names.includes('ai_practice_review_cards'));
  assert.ok(names.includes('ai_practice_review_logs'));
  assert.ok(names.includes('ai_consents'));
  assert.ok(names.includes('placement_writing_comparisons'));
  assert.deepEqual(names, expectedPublicTables);
});

test('warmup gate, RBAC, Reading masking/completion reveal, IELTS rubric fallback, and 3-attempt Writing revision lifecycle', async () => {
  const mentor = await harness.createActor('teacher', 'Teacher Linh');
  const student = await harness.createActor('student', 'Student An');
  const outsiderStudent = await harness.createActor('student', 'Outsider Bình');

  const enrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    courseTitle: 'IELTS Academic Mastery',
    onboardingPolicy: 'diagnostic_required',
  });
  const foreignEnrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: outsiderStudent.id,
    courseTitle: 'General Workplace English',
    onboardingPolicy: 'flexible',
  });
  const closedEnrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    courseTitle: 'Closed English Track',
    onboardingPolicy: 'flexible',
    status: 'closed',
  });

  // 1. Onboarding gate during awaiting_diagnostic: only diagnostic_warmup allowed; weakest_skills empty
  const warmupRecs = await harness.practiceService.getRecommendations(student, enrollmentId);
  assert.equal(warmupRecs.ai_enabled, true);
  assert.equal(warmupRecs.practice_access, 'diagnostic_warmup');
  assert.deepEqual(warmupRecs.weakest_skills, []);
  assert.ok(warmupRecs.recommendations.every((r) => r.mode === 'diagnostic_warmup'));

  await assert.rejects(
    harness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'reading', mode: 'skill_practice' },
      randomUUID(),
    ),
    errCode('ONBOARDING_REQUIRED'),
  );
  await assert.rejects(
    harness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'writing', mode: 'error_drill' },
      randomUUID(),
    ),
    errCode('ONBOARDING_REQUIRED'),
  );

  // RBAC: mentor (teacher) cannot access learner self-practice; outsider student gets 404
  await assert.rejects(
    harness.practiceService.getRecommendations(mentor, enrollmentId),
    errCode('FORBIDDEN'),
  );
  await assert.rejects(
    harness.practiceService.getRecommendations(outsiderStudent, enrollmentId),
    errCode('NOT_FOUND'),
  );
  await assert.rejects(
    harness.practiceService.createSession(
      student,
      { enrollment_id: closedEnrollmentId, skill: 'reading', mode: 'skill_practice' },
      randomUUID(),
    ),
    errCode('ENROLLMENT_CLOSED'),
  );

  // Missing Idempotency-Key -> 422 IDEMPOTENCY_KEY_REQUIRED
  await assert.rejects(
    harness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'reading', mode: 'diagnostic_warmup' },
      undefined,
    ),
    errCode('IDEMPOTENCY_KEY_REQUIRED'),
  );

  // 2. Create Reading diagnostic_warmup session + test idempotency replay
  const createKey = randomUUID();
  const createdReading1 = await harness.practiceService.createSession(
    student,
    {
      enrollment_id: enrollmentId,
      skill: 'reading',
      mode: 'diagnostic_warmup',
      difficulty_band: 'foundation',
    },
    createKey,
  );
  assert.equal(createdReading1.status, 201);
  assert.equal(createdReading1.body.status, 'queued');
  assert.equal(createdReading1.body.prompt_payload, null);

  const createdReadingReplay = await harness.practiceService.createSession(
    student,
    {
      enrollment_id: enrollmentId,
      skill: 'reading',
      mode: 'diagnostic_warmup',
      difficulty_band: 'foundation',
    },
    createKey,
  );
  assert.equal(createdReadingReplay.body.id, createdReading1.body.id);

  const readyReading = await harness.waitForSessionReady(student, createdReading1.body.id);
  assert.equal(readyReading.status, 'ready');
  assert.equal(readyReading.prompt_payload?.skill, 'reading');
  const maskedQuestions = readyReading.prompt_payload.questions;
  assert.ok(maskedQuestions.length >= 4);
  for (const q of maskedQuestions) {
    assert.equal(q.correct_option, undefined);
    assert.equal(q.explanation, undefined);
  }

  // Outsider student gets 404 NOT_FOUND on session detail / attempt / complete
  await assert.rejects(
    harness.practiceService.getSession(outsiderStudent, readyReading.id),
    errCode('NOT_FOUND'),
  );
  await assert.rejects(
    harness.practiceService.submitAttempt(
      outsiderStudent,
      readyReading.id,
      {
        answers: maskedQuestions.map((q) => ({ question_id: q.question_id, selected_option: 'A' })),
      },
      randomUUID(),
    ),
    errCode('NOT_FOUND'),
  );

  // 3. Submit Reading Attempt 1 (all 'D' -> mixed score, deterministic grading, wrong keys masked)
  const att1Key = randomUUID();
  const readingAttempt1 = await harness.practiceService.submitAttempt(
    student,
    readyReading.id,
    {
      answers: maskedQuestions.map((q) => ({ question_id: q.question_id, selected_option: 'D' })),
    },
    att1Key,
  );
  assert.equal(readingAttempt1.status, 201);
  assert.equal(readingAttempt1.body.attempt.grading_mode, 'deterministic');
  assert.equal(readingAttempt1.body.attempt.status, 'succeeded');
  assert.equal(readingAttempt1.body.attempt.ai_feedback_payload?.kind, 'reading_feedback');

  // Replay attempt idempotency returns same attempt id
  const readingAttempt1Replay = await harness.practiceService.submitAttempt(
    student,
    readyReading.id,
    {
      answers: maskedQuestions.map((q) => ({ question_id: q.question_id, selected_option: 'D' })),
    },
    att1Key,
  );
  assert.equal(readingAttempt1Replay.body.attempt.id, readingAttempt1.body.attempt.id);

  // In-progress session still conceals correct_option on prompt_payload
  const inProgressReading = await harness.practiceService.getSession(student, readyReading.id);
  assert.equal(inProgressReading.status, 'in_progress');
  if (inProgressReading.prompt_payload?.skill === 'reading') {
    for (const q of inProgressReading.prompt_payload.questions) {
      assert.equal(q.correct_option, undefined);
    }
  }

  // Complete session -> reveals correct_option & explanation; subsequent submission rejected with 409 INVALID_STATE
  const completedReading = await harness.practiceService.completeSession(
    student,
    readyReading.id,
    randomUUID(),
  );
  assert.equal(completedReading.body.status, 'completed');
  assert.equal(completedReading.body.prompt_payload?.skill, 'reading');
  if (completedReading.body.prompt_payload?.skill === 'reading') {
    for (const q of completedReading.body.prompt_payload.questions) {
      assert.ok(['A', 'B', 'C', 'D'].includes(q.correct_option ?? ''));
      assert.ok((q.explanation ?? '').length > 0);
    }
  }
  await assert.rejects(
    harness.practiceService.submitAttempt(
      student,
      readyReading.id,
      {
        answers: maskedQuestions.map((q) => ({ question_id: q.question_id, selected_option: 'A' })),
      },
      randomUUID(),
    ),
    errCode('INVALID_STATE'),
  );

  // 4. Transition enrollment to 'ready' using internal-v1 assessment + published plan + lesson error
  const legacyAssessment = await harness.assessments.create(mentor, {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: [
      { skill: 'listening', score: 65, rationale: 'Good comprehension baseline' },
      { skill: 'speaking', score: 60, rationale: 'Clear pronunciation' },
      { skill: 'reading', score: 70, rationale: 'Accurate main idea retrieval' },
      { skill: 'writing', score: 45, rationale: 'Needs paragraph cohesion practice' },
    ],
    comment: 'Baseline legacy diagnostic',
  });
  await harness.assessments.publish(
    mentor,
    legacyAssessment.id,
    { version: legacyAssessment.version },
    randomUUID(),
  );

  const foreignPlan = await harness.plans.create(mentor, foreignEnrollmentId, {
    goal: 'Foreign student goal',
    items: [
      {
        skill: 'writing',
        objective: 'Write clear emails',
        target_score: 75,
        target_date: null,
        goal_requirement: null,
      },
    ],
    base_plan_id: null,
    base_version: 0,
  });
  await harness.plans.publish(
    mentor,
    foreignPlan.id,
    { version: foreignPlan.version },
    randomUUID(),
  );
  const foreignGoalId = foreignPlan.items[0]?.id;
  assert.ok(foreignGoalId);

  const plan = await harness.plans.create(mentor, enrollmentId, {
    goal: 'Reach IELTS Academic 7.0 overall',
    items: [
      {
        skill: 'writing',
        objective: 'Write coherent Task 2 essays with clear topic sentences',
        target_score: 7.0,
        target_date: '2026-12-20',
        goal_requirement: null,
      },
      {
        skill: 'reading',
        objective: 'Identify writer claims and inference accurately',
        target_score: 7.5,
        target_date: '2026-12-25',
        goal_requirement: null,
      },
    ],
    base_plan_id: null,
    base_version: 0,
  });
  await harness.plans.publish(mentor, plan.id, { version: plan.version }, randomUUID());
  const writingGoalId = plan.items[0]?.id;
  assert.ok(writingGoalId);

  const lessonErrorId = await harness.seedLessonError({
    enrollmentId,
    teacherId: mentor.id,
    category: 'grammar',
    learnerExpression: 'People uses public transport more',
    correctedExpression: 'People use public transport more',
    explanation: 'Subject-verb agreement with plural noun "people".',
  });

  // Recommendations now reflect ready status + fallback from internal-v1 -> ielts-academic-v1 + weakest_skills
  const fullRecs = await harness.practiceService.getRecommendations(student, enrollmentId);
  assert.equal(fullRecs.practice_access, 'full');
  assert.equal(fullRecs.resolved_rubric.version, 'ielts-academic-v1');
  assert.ok(fullRecs.weakest_skills.length > 0);
  assert.equal(fullRecs.weakest_skills[0]?.skill, 'writing');
  assert.ok(fullRecs.recommendations.some((r) => r.mode === 'error_drill'));
  assert.ok(fullRecs.recommendations.some((r) => r.mode === 'goal_rehearsal'));

  // Foreign focus_goal_id rejected with 404/422
  await assert.rejects(
    harness.practiceService.createSession(
      student,
      {
        enrollment_id: enrollmentId,
        skill: 'writing',
        mode: 'goal_rehearsal',
        focus_goal_id: foreignGoalId,
      },
      randomUUID(),
    ),
    (err: unknown) => err instanceof AppError && (err.status === 404 || err.status === 422),
  );

  // 5. Create Writing session linked to writingGoalId & lessonErrorId -> 3 attempts -> 4th blocked
  const writingSessionRes = await harness.practiceService.createSession(
    student,
    {
      enrollment_id: enrollmentId,
      skill: 'writing',
      mode: 'goal_rehearsal',
      difficulty_band: 'core',
      writing_task_type: 'ielts_writing_task2',
      focus_goal_id: writingGoalId,
      source_lesson_error_id: lessonErrorId,
    },
    randomUUID(),
  );
  const readyWriting = await harness.waitForSessionReady(student, writingSessionRes.body.id);
  assert.equal(readyWriting.status, 'ready');
  assert.equal(readyWriting.rubric_version, 'ielts-academic-v1');
  assert.equal(readyWriting.rubric_criteria.length, 4);
  assert.equal(readyWriting.prompt_payload?.skill, 'writing');

  const essay1 = 'i think public transport is good. Cities need buses.';
  const att1 = await harness.practiceService.submitAttempt(
    student,
    readyWriting.id,
    { essay_text: essay1 },
    randomUUID(),
  );
  assert.equal(att1.status, 201);
  assert.equal(att1.body.attempt.status, 'queued');
  const graded1 = await harness.waitForAttemptTerminal(student, readyWriting.id, 1);
  assert.equal(graded1.attempt.status, 'succeeded');
  assert.equal(graded1.attempt.grading_mode, 'ai_rubric');
  assert.equal(graded1.attempt.ai_feedback_payload?.kind, 'writing_feedback');
  if (graded1.attempt.ai_feedback_payload?.kind === 'writing_feedback') {
    assert.equal(graded1.attempt.ai_feedback_payload.criterion_scores.length, 4);
    assert.equal(graded1.attempt.ai_feedback_payload.delta_from_previous, null);
    for (const c of graded1.attempt.ai_feedback_payload.criterion_scores) {
      assert.ok(essay1.includes(c.evidence_quote));
    }
  }

  const essay2 =
    'Investing in reliable electric buses and commuter rail reduces urban congestion substantially. ' +
    'For example, cities that expand dedicated bus lanes often see shorter commute times and lower air pollution within five years. ' +
    'In addition, affordable transit allows students and workers from outer districts to reach schools and workplaces more equitably. ' +
    'Therefore, municipal budgets should prioritize clean public transport alongside pedestrian-friendly streets.';
  await harness.practiceService.submitAttempt(
    student,
    readyWriting.id,
    { essay_text: essay2 },
    randomUUID(),
  );
  const graded2 = await harness.waitForAttemptTerminal(student, readyWriting.id, 2);
  assert.equal(graded2.attempt.status, 'succeeded');
  if (graded2.attempt.ai_feedback_payload?.kind === 'writing_feedback') {
    assert.equal(
      graded2.attempt.ai_feedback_payload.previous_score,
      graded1.attempt.overall_band_estimate,
    );
    assert.notEqual(graded2.attempt.ai_feedback_payload.delta_from_previous, null);
    assert.ok(
      (graded2.attempt.overall_band_estimate ?? 0) > (graded1.attempt.overall_band_estimate ?? 0),
    );
  }

  const essay3 = `${essay2} Consequently, long-term environmental benefits outweigh initial construction costs.`;
  await harness.practiceService.submitAttempt(
    student,
    readyWriting.id,
    { essay_text: essay3 },
    randomUUID(),
  );
  const graded3 = await harness.waitForAttemptTerminal(student, readyWriting.id, 3);
  assert.equal(graded3.attempt.status, 'succeeded');

  // 4th attempt rejected with 409 MAX_ATTEMPTS_REACHED
  await assert.rejects(
    harness.practiceService.submitAttempt(
      student,
      readyWriting.id,
      { essay_text: essay3 },
      randomUUID(),
    ),
    errCode('MAX_ATTEMPTS_REACHED'),
  );

  // List sessions pagination returns student's sessions only
  const listed = await harness.practiceService.listSessions(student, {
    enrollment_id: enrollmentId,
    limit: 10,
  });
  assert.equal(listed.items.length, 2);
});

test('enforces daily learner rate limit (429), AI_ENABLED=false (503), and live provider failure without silent fallback', async () => {
  const limitedHarness = createHarness({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
    AI_LEARNER_DAILY_LIMIT: '2',
  });
  try {
    const mentor = await limitedHarness.createActor('teacher');
    const student = await limitedHarness.createActor('student');
    const enrollmentId = await limitedHarness.seedEnrollment({
      mentorId: mentor.id,
      studentId: student.id,
      onboardingPolicy: 'flexible',
    });

    const s1 = await limitedHarness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'reading', mode: 'skill_practice' },
      randomUUID(),
    );
    const s2 = await limitedHarness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'writing', mode: 'skill_practice' },
      randomUUID(),
    );
    await limitedHarness.waitForSessionReady(student, s1.body.id);
    await limitedHarness.waitForSessionReady(student, s2.body.id);

    const recs = await limitedHarness.practiceService.getRecommendations(student, enrollmentId);
    assert.equal(recs.daily_limit, 2);
    assert.equal(recs.daily_used, 2);

    await assert.rejects(
      limitedHarness.practiceService.createSession(
        student,
        { enrollment_id: enrollmentId, skill: 'reading', mode: 'skill_practice' },
        randomUUID(),
      ),
      errCode('AI_DAILY_LIMIT'),
    );
  } finally {
    await limitedHarness.close();
  }

  const disabledHarness = createHarness({
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'fixture',
  });
  try {
    const mentor = await disabledHarness.createActor('teacher');
    const student = await disabledHarness.createActor('student');
    const enrollmentId = await disabledHarness.seedEnrollment({
      mentorId: mentor.id,
      studentId: student.id,
      onboardingPolicy: 'flexible',
    });

    const recs = await disabledHarness.practiceService.getRecommendations(student, enrollmentId);
    assert.equal(recs.ai_enabled, false);
    assert.equal(recs.execution_mode, 'disabled');
    assert.ok(recs.recommendations.every((r) => r.runnable === false));

    await assert.rejects(
      disabledHarness.practiceService.createSession(
        student,
        { enrollment_id: enrollmentId, skill: 'reading', mode: 'skill_practice' },
        randomUUID(),
      ),
      errCode('AI_DISABLED'),
    );
  } finally {
    await disabledHarness.close();
  }

  const failingFetch: typeof fetch = async () =>
    new Response('upstream unavailable', { status: 503 });
  const liveFailHarness = createHarness(
    {
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: 'https://api.example.invalid/v1/chat/completions',
      AI_API_KEY: 'sk-live-test-key-1234',
      AI_MODEL: 'gpt-4o-mini',
    },
    failingFetch,
  );
  try {
    const mentor = await liveFailHarness.createActor('teacher');
    const student = await liveFailHarness.createActor('student');
    const enrollmentId = await liveFailHarness.seedEnrollment({
      mentorId: mentor.id,
      studentId: student.id,
      onboardingPolicy: 'flexible',
    });

    const created = await liveFailHarness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'reading', mode: 'skill_practice' },
      randomUUID(),
    );
    const terminal = await liveFailHarness.waitForSessionReady(student, created.body.id);
    assert.equal(terminal.status, 'failed');
    assert.equal(terminal.error_code, 'AI_PROVIDER_ERROR');
    assert.equal(terminal.prompt_payload, null);
  } finally {
    await liveFailHarness.close();
  }
});

test('Listening audio_script masking/reveal, Speaking Tier 1 3/4 partial rubric grading, and Leitner review deck lifecycle (including AI_ENABLED=false)', async () => {
  const mentor = await harness.createActor('teacher', 'Teacher Minh');
  const student = await harness.createActor('student', 'Student Hà');
  const outsider = await harness.createActor('student', 'Outsider Nam');

  const enrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    courseTitle: 'IELTS Academic 4-Skill Mastery',
    onboardingPolicy: 'flexible',
  });

  const lessonErrorId = await harness.seedLessonError({
    enrollmentId,
    teacherId: mentor.id,
    category: 'fluency',
    learnerExpression: 'Uh I think that city traffic very bad',
    correctedExpression: 'I believe urban traffic congestion has worsened significantly',
    explanation: 'Use complete clause structure and academic verb phrase.',
  });

  // 1. Listening Tier 1: audio_script and answer key hidden pre-submit, revealed after deterministic grading
  const listenCreated = await harness.practiceService.createSession(
    student,
    {
      enrollment_id: enrollmentId,
      skill: 'listening',
      mode: 'skill_practice',
      difficulty_band: 'core',
    },
    randomUUID(),
  );
  const readyListening = await harness.waitForSessionReady(student, listenCreated.body.id);
  assert.equal(readyListening.status, 'ready');
  assert.equal(readyListening.prompt_payload?.skill, 'listening');
  if (readyListening.prompt_payload?.skill === 'listening') {
    assert.equal(readyListening.prompt_payload.audio_script, undefined);
    assert.ok(readyListening.prompt_payload.segments.length >= 4);
    for (const q of readyListening.prompt_payload.questions) {
      assert.equal(q.correct_option, undefined);
      assert.equal(q.explanation, undefined);
    }
  }

  const listenQuestions =
    readyListening.prompt_payload?.skill === 'listening'
      ? readyListening.prompt_payload.questions
      : [];
  const listenAttempt1 = await harness.practiceService.submitAttempt(
    student,
    readyListening.id,
    {
      answers: listenQuestions.map((q) => ({ question_id: q.question_id, selected_option: 'B' })),
    },
    randomUUID(),
  );
  assert.equal(listenAttempt1.status, 201);
  assert.equal(listenAttempt1.body.attempt.grading_mode, 'deterministic');
  assert.equal(listenAttempt1.body.attempt.status, 'succeeded');
  const listenFb1 = listenAttempt1.body.attempt.ai_feedback_payload;
  assert.ok(listenFb1 && listenFb1.kind === 'listening_feedback');
  // Anti-cheat: wrong answers on Attempt 1 (in_progress) MUST keep audio_script and ALL wrong answer keys masked!
  assert.equal(listenFb1.audio_script, null);
  const wrongListenResults1 = listenFb1.question_results.filter((r) => !r.is_correct);
  assert.ok(
    wrongListenResults1.length >= 1,
    'Expected at least one incorrect Listening question on Attempt 1',
  );
  assert.ok(
    wrongListenResults1.every((r) => r.correct_option === null),
    'Every incorrect Listening question must hide correct_option before completion',
  );
  const listenPrompt1 = listenAttempt1.body.session.prompt_payload;
  assert.ok(listenPrompt1 && listenPrompt1.skill === 'listening');
  assert.equal(listenPrompt1.audio_script, undefined);
  // Leitner deck MUST NOT leak Listening answer keys while session is still in_progress
  const cardsBeforeComplete = await harness.practiceService.listReviewCards(student, {
    enrollment_id: enrollmentId,
    skill: 'listening',
    limit: 20,
  });
  assert.equal(cardsBeforeComplete.items.length, 0);

  // Completing Listening session unlocks transcript, full answer keys, AND syncs comprehension Leitner cards
  const completedListening = await harness.practiceService.completeSession(
    student,
    readyListening.id,
    randomUUID(),
  );
  assert.equal(completedListening.status, 200);
  assert.equal(completedListening.body.status, 'completed');
  const completedPrompt = completedListening.body.prompt_payload;
  assert.ok(completedPrompt && completedPrompt.skill === 'listening');
  assert.ok((completedPrompt.audio_script ?? '').length > 40);
  for (const q of completedPrompt.questions) {
    assert.ok(['A', 'B', 'C', 'D'].includes(q.correct_option ?? ''));
  }
  const listeningCardsAfterComplete = await harness.practiceService.listReviewCards(student, {
    enrollment_id: enrollmentId,
    skill: 'listening',
    limit: 20,
  });
  assert.ok(listeningCardsAfterComplete.items.length >= 1);
  assert.ok(listeningCardsAfterComplete.items.every((c) => c.category === 'comprehension'));

  // 2. Speaking Tier 1: ai_partial_rubric evaluates 3/4 criteria and omits pronunciation
  const speakCreated = await harness.practiceService.createSession(
    student,
    {
      enrollment_id: enrollmentId,
      skill: 'speaking',
      mode: 'error_drill',
      difficulty_band: 'core',
      speaking_part_kind: 'part2_cue_card',
      source_lesson_error_id: lessonErrorId,
    },
    randomUUID(),
  );
  const readySpeaking = await harness.waitForSessionReady(student, speakCreated.body.id);
  assert.equal(readySpeaking.status, 'ready');
  assert.equal(readySpeaking.prompt_payload?.skill, 'speaking');
  assert.equal(readySpeaking.rubric_version, 'ielts-academic-v1');

  const transcript1 = 'i think time management is good. I use calendar every day.';
  const speakSub1 = await harness.practiceService.submitAttempt(
    student,
    readySpeaking.id,
    {
      transcript_text: transcript1,
      input_modality: 'typed_fallback',
      duration_seconds: 75,
    },
    randomUUID(),
  );
  assert.equal(speakSub1.status, 201);
  const speakGraded1 = await harness.waitForAttemptTerminal(student, readySpeaking.id, 1);
  assert.equal(speakGraded1.attempt.status, 'succeeded');
  assert.equal(speakGraded1.attempt.grading_mode, 'ai_partial_rubric');
  assert.equal(speakGraded1.attempt.criteria_evaluated?.length, 3);
  assert.deepEqual(speakGraded1.attempt.criteria_omitted, ['pronunciation']);
  assert.equal(speakGraded1.attempt.ai_feedback_payload?.kind, 'speaking_feedback');
  if (speakGraded1.attempt.ai_feedback_payload?.kind === 'speaking_feedback') {
    assert.equal(speakGraded1.attempt.ai_feedback_payload.pronunciation_evaluated, false);
    assert.ok(
      (speakGraded1.attempt.ai_feedback_payload.pronunciation_disclaimer ?? '').includes('Phát âm'),
    );
    assert.equal(speakGraded1.attempt.ai_feedback_payload.criterion_scores.length, 3);
  }

  // 2nd Speaking attempt computes delta_from_previous
  const transcript2 =
    'A practical skill I developed at university is structured time-blocking for complex projects. ' +
    'For instance, I divide each morning into two focused intervals and silence all chat alerts. ' +
    'As a result, I can complete analytical reports accurately while maintaining a balanced schedule.';
  await harness.practiceService.submitAttempt(
    student,
    readySpeaking.id,
    {
      transcript_text: transcript2,
      input_modality: 'speech_recognition',
      duration_seconds: 110,
    },
    randomUUID(),
  );
  const speakGraded2 = await harness.waitForAttemptTerminal(student, readySpeaking.id, 2);
  assert.equal(speakGraded2.attempt.status, 'succeeded');
  if (speakGraded2.attempt.ai_feedback_payload?.kind === 'speaking_feedback') {
    assert.equal(
      speakGraded2.attempt.ai_feedback_payload.previous_score,
      speakGraded1.attempt.overall_band_estimate,
    );
    assert.notEqual(speakGraded2.attempt.ai_feedback_payload.delta_from_previous, null);
  }

  // 3. Leitner Review Deck syncs lesson_error + ai_practice_error and supports Box 1..5 transitions
  const cardsPage = await harness.practiceService.listReviewCards(student, {
    enrollment_id: enrollmentId,
    limit: 20,
  });
  assert.ok(cardsPage.items.length >= 2);
  assert.ok(cardsPage.items.some((c) => c.source_type === 'lesson_error'));
  assert.ok(cardsPage.items.some((c) => c.source_type === 'ai_practice_error'));
  assert.ok(cardsPage.summary.due_count >= 2);

  // Outsider cannot list or review student's cards
  await assert.rejects(
    harness.practiceService.listReviewCards(outsider, {
      enrollment_id: enrollmentId,
      limit: 10,
    }),
    errCode('NOT_FOUND'),
  );

  const targetCard = cardsPage.items[0];
  assert.ok(targetCard);
  await assert.rejects(
    harness.practiceService.reviewCard(outsider, targetCard.id, { rating: 'good' }, randomUUID()),
    errCode('NOT_FOUND'),
  );

  // Review card with FSRS-6: new -> good (learning, box 2) -> again (stays learning, resets step, lapses=0) -> 2×good + 8×easy (stability >= 30, box 5, mastered)
  const r1 = await harness.practiceService.reviewCard(
    student,
    targetCard.id,
    { rating: 'good' },
    randomUUID(),
  );
  assert.equal(r1.body.previous_box, 1);
  assert.equal(r1.body.next_box, 2);
  assert.equal(r1.body.fsrs_state, 'learning');
  assert.ok(r1.body.fsrs_stability >= 2);
  assert.ok(r1.body.interval_minutes >= 1);

  const rLapse = await harness.practiceService.reviewCard(
    student,
    targetCard.id,
    { rating: 'again' },
    randomUUID(),
  );
  assert.equal(rLapse.body.next_box, 1);
  assert.equal(rLapse.body.fsrs_state, 'learning');
  assert.equal(rLapse.body.card.lapses, 0);

  for (let i = 0; i < 10; i += 1) {
    await harness.practiceService.reviewCard(
      student,
      targetCard.id,
      { rating: i >= 2 ? 'easy' : 'good' },
      randomUUID(),
    );
  }

  const finalCheck = await harness.practiceService.listReviewCards(student, {
    enrollment_id: enrollmentId,
    limit: 20,
    sort: 'due_asc',
  });
  const reviewedTarget = finalCheck.items.find((c) => c.id === targetCard.id);
  assert.ok(reviewedTarget);
  assert.equal(reviewedTarget.fsrs_state, 'review');
  assert.equal(reviewedTarget.status, 'mastered');
  assert.ok(reviewedTarget.fsrs_stability >= 30);
  assert.ok(reviewedTarget.interval_previews.easy.interval_days >= 1);
  assert.ok(finalCheck.summary.fsrs_counts.review_count >= 1);

  // 4. Verify FSRS review deck still works offline when AI_ENABLED=false
  const offlineHarness = createHarness({
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'disabled',
  });
  try {
    const offlineList = await offlineHarness.practiceService.listReviewCards(student, {
      enrollment_id: enrollmentId,
      limit: 20,
    });
    assert.ok(offlineList.items.length >= 2);
    const secondCard = offlineList.items.find((c) => c.id !== targetCard.id);
    assert.ok(secondCard);
    const offlineReviewed = await offlineHarness.practiceService.reviewCard(
      student,
      secondCard.id,
      { rating: 'hard' },
      randomUUID(),
    );
    assert.equal(offlineReviewed.body.next_box, 1);
    assert.equal(offlineReviewed.body.fsrs_state, 'learning');
  } finally {
    await offlineHarness.close();
  }

  // 5. TeachingContext includes read-only recent_practice_summary (including recent_sessions) for mentor without mutating official assessments
  const contextForMentor = await harness.teachingContext.get(mentor, enrollmentId);
  assert.equal(contextForMentor.recent_practice_summary.total_sessions, 2);
  assert.equal(contextForMentor.recent_practice_summary.completed_sessions, 1);
  assert.ok(contextForMentor.recent_practice_summary.mastered_review_count >= 1);
  assert.equal(contextForMentor.recent_practice_summary.skill_breakdown.length, 2);
  assert.equal(contextForMentor.recent_practice_summary.recent_sessions.length, 2);
  assert.ok(
    contextForMentor.recent_practice_summary.recent_sessions.some(
      (s) => s.skill === 'listening' && s.status === 'completed' && s.attempts_count === 1,
    ),
  );
  assert.ok(
    contextForMentor.recent_practice_summary.recent_sessions.some(
      (s) => s.skill === 'speaking' && s.attempts_count === 2,
    ),
  );
  const speakingSummary = contextForMentor.recent_practice_summary.skill_breakdown.find(
    (s) => s.skill === 'speaking',
  );
  assert.ok(speakingSummary);
  assert.equal(speakingSummary.session_count, 1);
  assert.equal(speakingSummary.latest_band_estimate, speakGraded2.attempt.overall_band_estimate);
  assert.ok(contextForMentor.recent_practice_summary.recurring_error_categories.length >= 1);
});

function buildIntegrationToneWav(
  durationSeconds: number,
  sampleRate = 8000,
  amplitude = 8000,
): Buffer {
  const numSamples = Math.round(sampleRate * durationSeconds);
  const pcm = Buffer.alloc(numSamples * 2);
  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude);
    pcm.writeInt16LE(sample, i * 2);
  }
  return wrapPcm16LeToWavBuffer(pcm, sampleRate, 1);
}

function buildIntegrationOggOpus(durationSeconds: number, preSkip = 312): Buffer {
  const opusHead = Buffer.alloc(19);
  opusHead.write('OpusHead', 0, 'ascii');
  opusHead[8] = 1;
  opusHead[9] = 1;
  opusHead.writeUInt16LE(preSkip, 10);
  opusHead.writeUInt32LE(48000, 12);
  const page1 = Buffer.alloc(27 + 1 + opusHead.byteLength);
  page1.write('OggS', 0, 'ascii');
  page1[5] = 0x02;
  page1.writeBigInt64LE(0n, 6);
  page1[26] = 1;
  page1[27] = opusHead.byteLength;
  opusHead.copy(page1, 28);
  const audioPacket = Buffer.from([0x78, 0x01, 0x02, 0x03]);
  const page2 = Buffer.alloc(27 + 1 + audioPacket.byteLength);
  page2.write('OggS', 0, 'ascii');
  page2[5] = 0x04;
  page2.writeBigInt64LE(BigInt(Math.round(durationSeconds * 48000) + preSkip), 6);
  page2[26] = 1;
  page2[27] = audioPacket.byteLength;
  audioPacket.copy(page2, 28);
  return Buffer.concat([page1, page2]);
}

test('Tier 2 Server Audio (AI_AUDIO_MODE=provider_audio) enforces pre-upload RBAC, real container/silence/duration checks, live Gemini multimodal audio + TTS synthesis & cache', async () => {
  const mentor = await harness.createActor('teacher');
  const student = await harness.createActor('student');
  const enrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    courseTitle: 'IELTS Audio Track',
    onboardingPolicy: 'flexible',
  });

  const speakBrowserSession = await harness.practiceService.createSession(
    student,
    { enrollment_id: enrollmentId, skill: 'speaking', mode: 'skill_practice' },
    randomUUID(),
  );
  const readyBrowserSpeak = await harness.waitForSessionReady(student, speakBrowserSession.body.id);

  // M1/M2: In default browser_only mode, assertCanUploadAudioAttempt & submitAudioAttempt reject BEFORE reading body
  await assert.rejects(
    harness.practiceService.assertCanUploadAudioAttempt(
      student,
      readyBrowserSpeak.id,
      randomUUID(),
    ),
    errCode('AUDIO_MODE_DISABLED'),
  );
  await assert.rejects(
    harness.practiceService.assertCanUploadAudioAttempt(mentor, readyBrowserSpeak.id, randomUUID()),
    errCode('FORBIDDEN'),
  );
  // M2: Non-multipart JSON requests are rejected with 415 UNSUPPORTED_MEDIA_TYPE
  await assert.rejects(
    parseAudioAttemptRequest(
      { headers: { 'content-type': 'application/json' }, body: {} } as unknown as Request,
      {} as Response,
      102400,
    ),
    (err: unknown) =>
      err instanceof AppError && err.status === 415 && err.code === 'UNSUPPORTED_MEDIA_TYPE',
  );

  // 1. Validation & fixture audio flow
  const validWav = buildIntegrationToneWav(3);
  const silentWav = buildIntegrationToneWav(2, 8000, 0);
  const overlongOgg = buildIntegrationOggOpus(185);

  const audioHarness = createHarness({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
    AI_AUDIO_MODE: 'provider_audio',
    AI_MAX_AUDIO_BYTES: '102400',
  });
  try {
    // M1: Teacher rejected on pre-upload check even in provider_audio mode
    await assert.rejects(
      audioHarness.practiceService.assertCanUploadAudioAttempt(
        mentor,
        readyBrowserSpeak.id,
        randomUUID(),
      ),
      errCode('FORBIDDEN'),
    );
    await audioHarness.practiceService.assertCanUploadAudioAttempt(
      student,
      readyBrowserSpeak.id,
      randomUUID(),
    );

    // Real binary rejections: > max bytes (413), spoofed MIME (422), silent WAV (422 AUDIO_SILENT), >180s real container duration (422)
    await assert.rejects(
      audioHarness.practiceService.submitAudioAttempt(
        student,
        readyBrowserSpeak.id,
        {
          buffer: Buffer.alloc(102401, 1),
          mimeType: 'audio/wav',
        },
        randomUUID(),
      ),
      errCode('PAYLOAD_TOO_LARGE'),
    );

    await assert.rejects(
      audioHarness.practiceService.submitAudioAttempt(
        student,
        readyBrowserSpeak.id,
        {
          buffer: Buffer.from('not-an-audio-file'),
          mimeType: 'audio/webm',
        },
        randomUUID(),
      ),
      errCode('INVALID_AUDIO_FORMAT'),
    );

    await assert.rejects(
      audioHarness.practiceService.submitAudioAttempt(
        student,
        readyBrowserSpeak.id,
        {
          buffer: silentWav,
          mimeType: 'audio/wav',
        },
        randomUUID(),
      ),
      errCode('AUDIO_SILENT'),
    );

    await assert.rejects(
      audioHarness.practiceService.submitAudioAttempt(
        student,
        readyBrowserSpeak.id,
        {
          buffer: overlongOgg,
          mimeType: 'audio/ogg',
        },
        randomUUID(),
      ),
      errCode('AUDIO_DURATION_EXCEEDED'),
    );

    // Valid WAV upload without client transcript stores null (never fabricates a fake essay) and deletes ephemeral audio after grading
    const audioSub = await audioHarness.practiceService.submitAudioAttempt(
      student,
      readyBrowserSpeak.id,
      {
        buffer: validWav,
        mimeType: 'audio/wav',
      },
      randomUUID(),
    );
    assert.equal(audioSub.status, 201);
    assert.equal(audioSub.body.attempt.grading_mode, 'ai_rubric');
    assert.equal(audioSub.body.attempt.transcript_text, null);

    const gradedAudio = await audioHarness.waitForAttemptTerminal(student, readyBrowserSpeak.id, 1);
    assert.equal(gradedAudio.attempt.status, 'succeeded');
    assert.equal(gradedAudio.attempt.grading_mode, 'ai_rubric');
    assert.equal(gradedAudio.attempt.criteria_evaluated?.length, 4);
    assert.ok(gradedAudio.attempt.criteria_evaluated?.includes('pronunciation'));
    assert.deepEqual(gradedAudio.attempt.criteria_omitted, []);
    // Ephemeral audio row must be scrubbed immediately upon completion
    const remainingAudio = await harness.fixtures.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ai_practice_attempt_audio WHERE attempt_id=$1`,
      [gradedAudio.attempt.id],
    );
    assert.equal(Number(remainingAudio.rows[0]?.count ?? 0), 0);

    // Fixture Listening audio returns real 2s WAV whose duration matches its actual header
    const listenCreated = await audioHarness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
      randomUUID(),
    );
    const readyListening = await audioHarness.waitForSessionReady(student, listenCreated.body.id);
    const synthAudio = await audioHarness.practiceService.getListeningAudio(
      student,
      readyListening.id,
    );
    assert.equal(synthAudio.session_id, readyListening.id);
    assert.equal(synthAudio.mime_type, 'audio/wav');
    assert.equal(synthAudio.provider_name, 'deterministic_fixture');
    assert.equal(synthAudio.duration_seconds, 2);
    const wavBytes = Buffer.from(synthAudio.audio_base64, 'base64');
    assert.equal(wavBytes.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(wavBytes.subarray(8, 12).toString('ascii'), 'WAVE');
    assert.ok(!JSON.stringify(synthAudio).includes('42 participants'));
  } finally {
    await audioHarness.close();
  }

  // 2. Live Gemini Multimodal Audio Grading + Live Gemini TTS Synthesis & DB Cache + Fail-Closed verification
  const capturedRequests: Array<{ url: string; body: Record<string, unknown> }> = [];
  const spokenVerbatim =
    'I practice spoken English every morning by recording short two-minute summaries of workplace meetings.';
  // Build 3 seconds of genuine 24kHz 16-bit mono PCM for Gemini TTS mock response
  const ttsSampleRate = 24000;
  const ttsPcm = Buffer.alloc(ttsSampleRate * 3 * 2);
  for (let i = 0; i < ttsSampleRate * 3; i += 1) {
    ttsPcm.writeInt16LE(
      Math.round(Math.sin((2 * Math.PI * 360 * i) / ttsSampleRate) * 7000),
      i * 2,
    );
  }
  let failNextTts = false;

  const mockGeminiFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const rawBody = typeof init?.body === 'string' ? init.body : '{}';
    const parsedBody = JSON.parse(rawBody) as Record<string, unknown>;
    capturedRequests.push({ url, body: parsedBody });

    const genConfig = parsedBody['generationConfig'] as Record<string, unknown> | undefined;
    const modalities = Array.isArray(genConfig?.['responseModalities'])
      ? (genConfig['responseModalities'] as string[])
      : [];

    if (modalities.includes('AUDIO')) {
      if (failNextTts) {
        return new Response(JSON.stringify({ error: { message: 'upstream unavailable' } }), {
          status: 503,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: {
                      mimeType: 'audio/L16;codec=pcm;rate=24000',
                      data: ttsPcm.toString('base64'),
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }

    // Multimodal Speaking grading response with verbatim transcribed_text + 4/4 IELTS criteria
    const feedbackJson = {
      transcribed_text: spokenVerbatim,
      criterion_scores: [
        {
          criterion_code: 'fluency_and_coherence',
          title: 'Fluency and Coherence',
          score: 7.0,
          rationale: 'Trình bày mạch lạc, liên kết ý tốt.',
          evidence_quote: 'I practice spoken English every morning',
        },
        {
          criterion_code: 'lexical_resource',
          title: 'Lexical Resource',
          score: 6.5,
          rationale: 'Dùng từ vựng tự nhiên trong bối cảnh công việc.',
          evidence_quote: 'two-minute summaries of workplace meetings',
        },
        {
          criterion_code: 'grammatical_range_and_accuracy',
          title: 'Grammatical Range and Accuracy',
          score: 6.5,
          rationale: 'Cấu trúc câu chính xác với mệnh đề gerund.',
          evidence_quote: 'by recording short two-minute summaries',
        },
        {
          criterion_code: 'pronunciation',
          title: 'Pronunciation',
          score: 7.0,
          rationale: 'Phát âm rõ ràng từ tín hiệu âm thanh gốc, trọng âm tự nhiên.',
          evidence_quote: 'spoken English every morning',
        },
      ],
      strengths: ['Giọng nói rõ ràng và giữ nhịp độ ổn định.'],
      errors: [],
      next_steps: ['Bổ sung thêm ví dụ cụ thể từ dự án gần đây.'],
      overall_comment: 'Bài nói đạt mức tốt trên cả 4 tiêu chí bao gồm Phát âm.',
    };
    return new Response(
      JSON.stringify({
        candidates: [{ content: { parts: [{ text: JSON.stringify(feedbackJson) }] } }],
        usageMetadata: { promptTokenCount: 240, candidatesTokenCount: 180 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  };

  const liveAudioHarness = createHarness(
    {
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'gemini_rest',
      AI_API_URL: 'https://generativelanguage.googleapis.com',
      AI_API_KEY: 'test-gemini-live-audio-key',
      AI_MODEL: 'gemini-2.5-flash',
      AI_TTS_MODEL: 'gemini-2.5-flash-preview-tts',
      AI_TTS_VOICE: 'Kore',
      AI_AUDIO_MODE: 'provider_audio',
    },
    mockGeminiFetch,
  );

  try {
    // Reuse readyBrowserSpeak (attempt 2/3) with real WAV audio in live Gemini multimodal mode
    const liveSpeakSub = await liveAudioHarness.practiceService.submitAudioAttempt(
      student,
      readyBrowserSpeak.id,
      {
        buffer: validWav,
        mimeType: 'audio/wav',
      },
      randomUUID(),
    );
    assert.equal(liveSpeakSub.status, 201);
    const liveSpeakDone = await liveAudioHarness.waitForAttemptTerminal(
      student,
      readyBrowserSpeak.id,
      2,
    );
    assert.equal(liveSpeakDone.attempt.status, 'succeeded');
    assert.equal(liveSpeakDone.attempt.provider_name, 'gemini_rest');
    assert.equal(liveSpeakDone.attempt.grading_mode, 'ai_rubric');
    assert.equal(liveSpeakDone.attempt.transcript_text, spokenVerbatim);
    assert.equal(liveSpeakDone.attempt.criteria_evaluated?.length, 4);
    assert.ok(liveSpeakDone.attempt.criteria_evaluated?.includes('pronunciation'));
    assert.deepEqual(liveSpeakDone.attempt.criteria_omitted, []);

    // Verify Gemini ACTUALLY received inlineData with exact base64 WAV bytes (fixes C1 & C2)
    assert.equal(capturedRequests.length, 1);
    const geminiContents = capturedRequests[0]?.body['contents'] as Array<{
      parts: Array<Record<string, unknown>>;
    }>;
    const inlineAudioPart = geminiContents?.[0]?.parts.find((p) => 'inlineData' in p);
    assert.ok(inlineAudioPart, 'Gemini request must include inlineData audio part');
    const inlineData = inlineAudioPart['inlineData'] as { mimeType: string; data: string };
    assert.equal(inlineData.mimeType, 'audio/wav');
    assert.equal(inlineData.data, validWav.toString('base64'));

    // Ephemeral audio scrubbed after live grading too
    const liveAudioLeft = await harness.fixtures.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM ai_practice_attempt_audio WHERE attempt_id=$1`,
      [liveSpeakDone.attempt.id],
    );
    assert.equal(Number(liveAudioLeft.rows[0]?.count ?? 0), 0);

    // Create a fresh listening session in fixture harness, then synthesize its audio via LIVE Gemini TTS!
    const liveListenSeed = await harness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
      randomUUID(),
    );
    const readyLiveListen = await harness.waitForSessionReady(student, liveListenSeed.body.id);

    const ttsResult1 = await liveAudioHarness.practiceService.getListeningAudio(
      student,
      readyLiveListen.id,
    );
    assert.equal(ttsResult1.provider_name, 'gemini_rest');
    assert.equal(ttsResult1.mime_type, 'audio/wav');
    assert.equal(ttsResult1.duration_seconds, 3);
    assert.equal(capturedRequests.length, 2);
    assert.ok(capturedRequests[1]?.url.includes('gemini-2.5-flash-preview-tts:generateContent'));
    // Verify Gemini 2-speaker Listening dialogue used multiSpeakerVoiceConfig
    const ttsGenCfg = capturedRequests[1]?.body['generationConfig'] as
      Record<string, unknown> | undefined;
    const ttsSpeechCfg = ttsGenCfg?.['speechConfig'] as Record<string, unknown> | undefined;
    assert.ok(
      ttsSpeechCfg?.['multiSpeakerVoiceConfig'],
      'Live Gemini TTS must use multiSpeakerVoiceConfig for 2-speaker listening dialogues',
    );
    const liveWavBytes = Buffer.from(ttsResult1.audio_base64, 'base64');
    assert.equal(liveWavBytes.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(liveWavBytes.subarray(8, 12).toString('ascii'), 'WAVE');
    assert.ok(!JSON.stringify(ttsResult1).includes('42 participants'));

    // Second request serves from ai_practice_listening_audio DB cache (no extra TTS call)
    const ttsResult2 = await liveAudioHarness.practiceService.getListeningAudio(
      student,
      readyLiveListen.id,
    );
    assert.equal(capturedRequests.length, 2);
    assert.equal(ttsResult2.audio_base64, ttsResult1.audio_base64);

    // Live TTS fail-closed on upstream 503 (never falls back to fixture tone!)
    const failListenSeed = await harness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
      randomUUID(),
    );
    const readyFailListen = await harness.waitForSessionReady(student, failListenSeed.body.id);
    failNextTts = true;
    await assert.rejects(
      liveAudioHarness.practiceService.getListeningAudio(student, readyFailListen.id),
      (err: unknown) =>
        err instanceof AppError && err.status === 502 && err.code === 'AI_PROVIDER_ERROR',
    );
  } finally {
    await liveAudioHarness.close();
  }
});

test('provider_audio zero-leak Listening, live OpenAI audio MIME pre-validation & multi-speaker TTS, and session expiration audio purge', async () => {
  const mentor = await harness.createActor('teacher', 'Teacher Minh');
  const student = await harness.createActor('student', 'Student Trang');

  const enrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    courseTitle: 'IELTS Critical Guard Track',
    onboardingPolicy: 'flexible',
  });

  // 1. provider_audio Listening zero-leak pre-completion vs full reveal after completeSession
  const providerAudioHarness = createHarness({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
    AI_AUDIO_MODE: 'provider_audio',
  });
  try {
    const listenCreate = await providerAudioHarness.practiceService.createSession(
      student,
      {
        enrollment_id: enrollmentId,
        skill: 'listening',
        mode: 'skill_practice',
        difficulty_band: 'foundation',
      },
      randomUUID(),
    );
    const readyListen = await providerAudioHarness.waitForSessionReady(
      student,
      listenCreate.body.id,
    );
    assert.equal(readyListen.prompt_payload?.skill, 'listening');
    if (readyListen.prompt_payload?.skill === 'listening') {
      // Zero transcript words leaked over wire in provider_audio mode!
      assert.deepEqual(readyListen.prompt_payload.segments, []);
      assert.ok((readyListen.prompt_payload.segment_count ?? 0) >= 4);
      assert.equal(readyListen.prompt_payload.audio_script, undefined);
      assert.equal(JSON.stringify(readyListen.prompt_payload).includes('42 participants'), false);
    }

    // Cache listening audio in DB so we can verify expiration purge on another session
    await providerAudioHarness.practiceService.getListeningAudio(student, readyListen.id);
    const cachedCount1 = await harness.fixtures.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM ai_practice_listening_audio WHERE session_id=$1',
      [readyListen.id],
    );
    assert.equal(Number(cachedCount1.rows[0]?.count ?? 0), 1);

    // 2. Expire session in DB (backdate expires_at) -> getListeningAudio rejects 409, recoverPendingWork marks 'expired' & purges cached WAV
    const pastExpiry = new Date(providerAudioHarness.clock.now().getTime() - 60_000);
    await harness.fixtures.query('UPDATE ai_practice_sessions SET expires_at=$2 WHERE id=$1', [
      readyListen.id,
      pastExpiry,
    ]);
    await assert.rejects(
      providerAudioHarness.practiceService.getListeningAudio(student, readyListen.id),
      errCode('INVALID_STATE'),
    );

    await providerAudioHarness.practiceWorker.recoverPendingWork();
    const expiredSession = await providerAudioHarness.practiceService.getSession(
      student,
      readyListen.id,
    );
    assert.equal(expiredSession.status, 'expired');
    assert.equal(expiredSession.prompt_payload, null);
    const cachedAfterPurge = await harness.fixtures.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM ai_practice_listening_audio WHERE session_id=$1',
      [readyListen.id],
    );
    assert.equal(Number(cachedAfterPurge.rows[0]?.count ?? 0), 0);

    // Completed session must stay 'completed' even if expires_at passes
    const keepSeed = await providerAudioHarness.practiceService.createSession(
      student,
      {
        enrollment_id: enrollmentId,
        skill: 'listening',
        mode: 'skill_practice',
        difficulty_band: 'core',
      },
      randomUUID(),
    );
    const keepReady = await providerAudioHarness.waitForSessionReady(student, keepSeed.body.id);
    const keepQs =
      keepReady.prompt_payload?.skill === 'listening' ? keepReady.prompt_payload.questions : [];
    await providerAudioHarness.practiceService.submitAttempt(
      student,
      keepReady.id,
      { answers: keepQs.map((q) => ({ question_id: q.question_id, selected_option: 'A' })) },
      randomUUID(),
    );
    await providerAudioHarness.practiceService.completeSession(student, keepReady.id, randomUUID());
    await harness.fixtures.query('UPDATE ai_practice_sessions SET expires_at=$2 WHERE id=$1', [
      keepReady.id,
      pastExpiry,
    ]);
    await providerAudioHarness.practiceWorker.recoverPendingWork();
    const stillCompleted = await providerAudioHarness.practiceService.getSession(
      student,
      keepReady.id,
    );
    assert.equal(stillCompleted.status, 'completed');
    assert.equal(stillCompleted.prompt_payload?.skill, 'listening');
    if (stillCompleted.prompt_payload?.skill === 'listening') {
      assert.ok((stillCompleted.prompt_payload.audio_script ?? '').length > 40);
      assert.ok(stillCompleted.prompt_payload.segments.length >= 4);
    }
  } finally {
    await providerAudioHarness.close();
  }

  // 3. Live OpenAI provider: supported_audio_mimes = ['audio/wav','audio/mpeg'], rejects WebM upfront with 422, multi-speaker TTS stitches WAV
  const openAiVoices: string[] = [];
  const segWav = buildIntegrationToneWav(1, 16000, 7000);
  const mockOpenAiFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const body = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
    if (url.includes('/v1/audio/speech')) {
      openAiVoices.push(String(body['voice'] ?? ''));
      return new Response(new Uint8Array(segWav), {
        status: 200,
        headers: { 'Content-Type': 'audio/wav' },
      });
    }
    return new Response(JSON.stringify({ error: 'unexpected endpoint' }), { status: 500 });
  };

  // Seed ready speaking and listening sessions via fixture harness first
  const speakSeed = await harness.practiceService.createSession(
    student,
    { enrollment_id: enrollmentId, skill: 'speaking', mode: 'skill_practice' },
    randomUUID(),
  );
  const readySpeak = await harness.waitForSessionReady(student, speakSeed.body.id);

  const listenSeed = await harness.practiceService.createSession(
    student,
    { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
    randomUUID(),
  );
  const readyListenForTts = await harness.waitForSessionReady(student, listenSeed.body.id);

  const openAiHarness = createHarness(
    {
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: 'https://api.openai.com/v1/chat/completions',
      AI_API_KEY: 'test-openai-live-key',
      AI_MODEL: 'gpt-4o-audio-preview',
      AI_TTS_MODEL: 'gpt-4o-mini-tts',
      AI_TTS_VOICE: 'alloy',
      AI_AUDIO_MODE: 'provider_audio',
    },
    mockOpenAiFetch,
  );
  try {
    const recs = await openAiHarness.practiceService.getRecommendations(student, enrollmentId);
    assert.deepEqual(recs.supported_audio_mimes, ['audio/wav', 'audio/mpeg']);

    // Build a valid 10s WebM buffer (accepted by Gemini, rejected upfront by live OpenAI)
    const ebmlSize = (n: number) => Buffer.from([0x80 | n]);
    const ebml = (idBytes: number[], payload: Buffer) =>
      Buffer.concat([Buffer.from(idBytes), ebmlSize(payload.byteLength), payload]);
    const tsScale = Buffer.alloc(4);
    tsScale.writeUInt32BE(1_000_000, 0);
    const dur = Buffer.alloc(4);
    dur.writeFloatBE(10_000, 0);
    const validWebm = Buffer.concat([
      ebml([0x1a, 0x45, 0xdf, 0xa3], ebml([0x42, 0x82], Buffer.from('webm'))),
      ebml(
        [0x18, 0x53, 0x80, 0x67],
        ebml(
          [0x15, 0x49, 0xa9, 0x66],
          Buffer.concat([ebml([0x2a, 0xd7, 0xb1], tsScale), ebml([0x44, 0x89], dur)]),
        ),
      ),
    ]);

    await assert.rejects(
      openAiHarness.practiceService.submitAudioAttempt(
        student,
        readySpeak.id,
        { buffer: validWebm, mimeType: 'audio/webm' },
        randomUUID(),
      ),
      errCode('INVALID_AUDIO_FORMAT'),
    );
    // Ensure NO attempt row was created for the rejected WebM upload
    const attemptsCount = await harness.fixtures.query<{ count: string }>(
      'SELECT COUNT(*)::text AS count FROM ai_practice_attempts WHERE session_id=$1',
      [readySpeak.id],
    );
    assert.equal(Number(attemptsCount.rows[0]?.count ?? 0), 0);

    // Multi-speaker OpenAI Listening TTS calls distinct voices & stitches valid WAV
    const openAiTts = await openAiHarness.practiceService.getListeningAudio(
      student,
      readyListenForTts.id,
    );
    assert.equal(openAiTts.provider_name, 'openai_compatible');
    assert.equal(openAiTts.mime_type, 'audio/wav');
    assert.ok(
      new Set(openAiVoices).size >= 2,
      'OpenAI multi-speaker TTS must use >= 2 distinct voices',
    );
    assert.ok(openAiTts.duration_seconds >= 6);
  } finally {
    await openAiHarness.close();
  }
});

test('objective Leitner sync skips resolved retries and deduplicates across attempts; 100% score auto-completes; expired sessions fail closed on read, complete, and audio upload preflight', async () => {
  const mentor = await harness.createActor('teacher', 'Teacher Khoi');
  const student = await harness.createActor('student', 'Student Hanh');

  const enrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    courseTitle: 'IELTS Closed-Loop Integrity Track',
    onboardingPolicy: 'flexible',
  });

  // 1. Listening Attempt 1 wrong -> Attempt 2 100% correct -> auto-completes immediately AND listReviewCards creates ZERO stale cards!
  const s1Create = await harness.practiceService.createSession(
    student,
    { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
    randomUUID(),
  );
  const s1Ready = await harness.waitForSessionReady(student, s1Create.body.id);
  const rawStored = (
    await harness.fixtures.query<{
      prompt_payload: {
        questions: Array<{ question_id: string; correct_option: 'A' | 'B' | 'C' | 'D' }>;
      };
    }>('SELECT prompt_payload FROM ai_practice_sessions WHERE id=$1', [s1Ready.id])
  ).rows[0];
  assert.ok(rawStored);
  const storedQs = rawStored.prompt_payload.questions;
  const wrongAnswers = storedQs.map((q) => ({
    question_id: q.question_id,
    selected_option: (q.correct_option === 'A' ? 'B' : 'A') as 'A' | 'B' | 'C' | 'D',
  }));
  const perfectAnswers = storedQs.map((q) => ({
    question_id: q.question_id,
    selected_option: q.correct_option,
  }));

  const s1Att1 = await harness.practiceService.submitAttempt(
    student,
    s1Ready.id,
    { answers: wrongAnswers },
    randomUUID(),
  );
  assert.equal(s1Att1.body.session.status, 'in_progress');

  const s1Att2 = await harness.practiceService.submitAttempt(
    student,
    s1Ready.id,
    { answers: perfectAnswers },
    randomUUID(),
  );
  // 100% score immediately transitions session to 'completed' and keeps prompt_payload consistent with attempt feedback!
  assert.equal(s1Att2.body.session.status, 'completed');
  assert.equal(s1Att2.body.session.prompt_payload?.skill, 'listening');
  if (s1Att2.body.session.prompt_payload?.skill === 'listening') {
    assert.ok((s1Att2.body.session.prompt_payload.audio_script ?? '').length > 40);
  }
  await assert.rejects(
    harness.practiceService.submitAttempt(
      student,
      s1Ready.id,
      { answers: wrongAnswers },
      randomUUID(),
    ),
    errCode('INVALID_STATE'),
  );

  // Syncing review deck after mastering on Attempt 2 MUST NOT create bogus cards from Attempt 1!
  const cardsAfterMastery = await harness.practiceService.listReviewCards(student, {
    enrollment_id: enrollmentId,
    skill: 'listening',
    limit: 50,
  });
  assert.equal(
    cardsAfterMastery.items.length,
    0,
    'Resolved Attempt 1 mistakes must not leak into Leitner deck after 100% Attempt 2 completion',
  );

  // 2. Repeated wrong answers across Attempts 1, 2, 3 (auto-completes on Attempt 3) -> listReviewCards produces ONLY Attempt 3's cards (ZERO duplicates across retries!)
  const s2Create = await harness.practiceService.createSession(
    student,
    { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
    randomUUID(),
  );
  const s2Ready = await harness.waitForSessionReady(student, s2Create.body.id);
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const res = await harness.practiceService.submitAttempt(
      student,
      s2Ready.id,
      { answers: wrongAnswers },
      randomUUID(),
    );
    assert.equal(res.body.session.status, attempt === 3 ? 'completed' : 'in_progress');
  }
  const cardsAfter3Wrong = await harness.practiceService.listReviewCards(student, {
    enrollment_id: enrollmentId,
    skill: 'listening',
    limit: 50,
  });
  // Exactly 4 questions missed on final Attempt 3 -> exactly 4 cards (NOT 12 duplicates!)
  assert.equal(cardsAfter3Wrong.items.length, storedQs.length);
  const cardsSecondSync = await harness.practiceService.listReviewCards(student, {
    enrollment_id: enrollmentId,
    skill: 'listening',
    limit: 50,
  });
  assert.equal(cardsSecondSync.items.length, storedQs.length);

  // 3. Expired in_progress session fails closed on getSession, completeSession, TeachingContext, and Speaking audio preflight BEFORE sweeper runs
  const providerHarness = createHarness({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
    AI_AUDIO_MODE: 'provider_audio',
  });
  try {
    const expListenCreate = await providerHarness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
      randomUUID(),
    );
    const expListen = await providerHarness.waitForSessionReady(student, expListenCreate.body.id);
    await providerHarness.practiceService.submitAttempt(
      student,
      expListen.id,
      { answers: wrongAnswers },
      randomUUID(),
    );

    const expSpeakCreate = await providerHarness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'speaking', mode: 'skill_practice' },
      randomUUID(),
    );
    const expSpeak = await providerHarness.waitForSessionReady(student, expSpeakCreate.body.id);

    const pastExpiry = new Date(providerHarness.clock.now().getTime() - 120_000);
    await harness.fixtures.query(
      'UPDATE ai_practice_sessions SET expires_at=$2 WHERE id IN ($1,$3)',
      [expListen.id, pastExpiry, expSpeak.id],
    );

    // Before expireStaleSessions runs: getSession immediately hides prompt and reports 'expired',
    // AND listSessions filters consistently by effective status BEFORE pagination!
    const expView = await providerHarness.practiceService.getSession(student, expListen.id);
    assert.equal(expView.status, 'expired');
    assert.equal(expView.prompt_payload, null);
    const listedInProgress = await providerHarness.practiceService.listSessions(student, {
      enrollment_id: enrollmentId,
      status: 'in_progress',
      limit: 20,
    });
    assert.equal(
      listedInProgress.items.some((s) => s.id === expListen.id),
      false,
    );
    const listedExpired = await providerHarness.practiceService.listSessions(student, {
      enrollment_id: enrollmentId,
      status: 'expired',
      limit: 20,
    });
    assert.equal(
      listedExpired.items.some((s) => s.id === expListen.id),
      true,
    );

    // completeSession MUST reject expired in_progress session (cannot revive!)
    await assert.rejects(
      providerHarness.practiceService.completeSession(student, expListen.id, randomUUID()),
      errCode('INVALID_STATE'),
    );

    // assertCanUploadAudioAttempt MUST reject expired speaking session before buffering upload
    await assert.rejects(
      providerHarness.practiceService.assertCanUploadAudioAttempt(
        student,
        expSpeak.id,
        randomUUID(),
      ),
      errCode('INVALID_STATE'),
    );

    // Teacher TeachingContext immediately reflects 'expired' status
    const ctx = await harness.teachingContext.get(mentor, enrollmentId);
    const expRecent = ctx.recent_practice_summary.recent_sessions.find(
      (s) => s.id === expListen.id,
    );
    assert.ok(expRecent);
    assert.equal(expRecent.status, 'expired');
  } finally {
    await providerHarness.close();
  }
});

test('SEC-002, SEC-008 & SEC-015: TTS coalescing/eligibility, pre-upload guards, session lease claiming, and early audio cleanup', async () => {
  const mentor = await harness.createActor('teacher', 'Sec Practice Mentor');
  const student = await harness.createActor('student', 'Sec Practice Student');
  const enrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    onboardingPolicy: 'flexible',
  });

  const secHarness = createHarness({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
    AI_AUDIO_MODE: 'provider_audio',
    AI_MAX_AUDIO_BYTES: '102400',
  });

  try {
    // 1. SEC-002: Concurrent getListeningAudio calls coalesce into a single TTS provider call
    const listenRes = await secHarness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
      randomUUID(),
    );
    const readyListen = await secHarness.waitForSessionReady(student, listenRes.body.id);

    let ttsCalls = 0;
    const origTts = secHarness.providers.synthesizeListeningAudio.bind(secHarness.providers);
    secHarness.providers.synthesizeListeningAudio = async (params) => {
      ttsCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 40));
      return origTts(params);
    };
    const [audioA, audioB] = await Promise.all([
      secHarness.practiceService.getListeningAudio(student, readyListen.id),
      secHarness.practiceService.getListeningAudio(student, readyListen.id),
    ]);
    assert.equal(ttsCalls, 1);
    assert.equal(audioA.audio_base64, audioB.audio_base64);
    secHarness.providers.synthesizeListeningAudio = origTts;

    // 2. SEC-002: Expired listening session rejects uncached TTS synthesis
    const expiredRes = await secHarness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
      randomUUID(),
    );
    const readyExpired = await secHarness.waitForSessionReady(student, expiredRes.body.id);
    const expiredAt = new Date(secHarness.clock.now().getTime() - 3_600_000);
    await harness.fixtures.query(`UPDATE ai_practice_sessions SET expires_at = $2 WHERE id=$1`, [
      readyExpired.id,
      expiredAt,
    ]);
    await assert.rejects(
      secHarness.practiceService.getListeningAudio(student, readyExpired.id),
      errCode('INVALID_STATE'),
    );

    // 3. SEC-008: assertCanUploadAudioAttempt rejects missing/invalid Idempotency-Key & completed session before body read
    const speakRes = await secHarness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'speaking', mode: 'skill_practice' },
      randomUUID(),
    );
    const readySpeak = await secHarness.waitForSessionReady(student, speakRes.body.id);

    await assert.rejects(
      secHarness.practiceService.assertCanUploadAudioAttempt(student, readySpeak.id, undefined),
      errCode('IDEMPOTENCY_KEY_REQUIRED'),
    );
    await assert.rejects(
      secHarness.practiceService.assertCanUploadAudioAttempt(student, readySpeak.id, 'not-a-uuid'),
      errCode('IDEMPOTENCY_KEY_REQUIRED'),
    );

    // 3b. SEC-008: Preflight guard allows idempotent retries with the same key while attempt is queued/running
    const replayKey = randomUUID();
    const validSpeakWav = buildIntegrationToneWav(2);
    const firstUpload = await secHarness.practiceService.submitAudioAttempt(
      student,
      readySpeak.id,
      { buffer: validSpeakWav, mimeType: 'audio/wav' },
      replayKey,
    );
    assert.equal(firstUpload.status, 201);
    await secHarness.practiceService.assertCanUploadAudioAttempt(student, readySpeak.id, replayKey);
    const replayedUpload = await secHarness.practiceService.submitAudioAttempt(
      student,
      readySpeak.id,
      { buffer: validSpeakWav, mimeType: 'audio/wav' },
      replayKey,
    );
    assert.equal(replayedUpload.status, 201);
    assert.equal(replayedUpload.body.attempt.id, firstUpload.body.attempt.id);
    await secHarness.waitForAttemptTerminal(student, readySpeak.id, 1);

    // 4. SEC-008: claimQueuedSession prevents concurrent double-claiming of the same queued session
    const queuedSessionId = randomUUID();
    await harness.fixtures.query(
      `INSERT INTO ai_practice_sessions(
         id,enrollment_id,student_id,skill,mode,rubric_version,topic_title,difficulty_band,
         prompt_payload,status,provider_name,model_name,prompt_version,source_context_hash
       ) VALUES($1,$2,$3,'reading','skill_practice','general-comm-v1','Lease test','core','{}'::jsonb,'queued','deterministic_fixture','fixture','v1','hash')`,
      [queuedSessionId, enrollmentId, student.id],
    );
    const firstClaim = await secHarness.practiceRepo.claimQueuedSession(
      secHarness.db,
      queuedSessionId,
      60,
    );
    const secondClaim = await secHarness.practiceRepo.claimQueuedSession(
      secHarness.db,
      queuedSessionId,
      60,
    );
    assert.ok(firstClaim);
    assert.equal(secondClaim, null);

    // 5. SEC-015: Early attempt failure (corrupted prompt_payload) deletes ephemeral audio bytes
    const validWav = buildIntegrationToneWav(2);
    const attemptId = randomUUID();
    await harness.fixtures.query(
      `UPDATE ai_practice_sessions SET prompt_payload = '{"corrupted":true}'::jsonb WHERE id=$1`,
      [readySpeak.id],
    );
    await secHarness.practiceRepo.insertAttempt(secHarness.db, {
      id: attemptId,
      session_id: readySpeak.id,
      attempt_number: 2,
      submission_payload: {
        transcript_text: null,
        input_modality: 'audio_upload',
        duration_seconds: 2,
        audio_mime_type: 'audio/wav',
        audio_byte_length: validWav.byteLength,
        original_char_count: 0,
        truncated: false,
      },
      transcript_text: null,
      ai_feedback_payload: null,
      rubric_version: readySpeak.rubric_version,
      criteria_evaluated: null,
      criteria_omitted: null,
      overall_band_estimate: null,
      grading_mode: 'ai_rubric',
      status: 'queued',
      provider_name: null,
      model_name: null,
      error_code: null,
      created_at: secHarness.clock.now(),
      completed_at: null,
    });
    await secHarness.practiceRepo.insertAttemptAudio(secHarness.db, {
      attempt_id: attemptId,
      mime_type: 'audio/wav',
      audio_bytes: validWav,
      duration_seconds: 2,
      audio_sha256: '0'.repeat(64),
    });

    await secHarness.practiceWorker.processAttempt(attemptId);
    const failedAttempt = await secHarness.practiceRepo.findAttemptById(secHarness.db, attemptId);
    assert.equal(failedAttempt?.status, 'failed');
    const audioRemaining = await secHarness.practiceRepo.findAttemptAudio(secHarness.db, attemptId);
    assert.equal(audioRemaining, null);

    // 6. SEC-002: Closed enrollment rejects uncached TTS synthesis
    const closedListenRes = await secHarness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
      randomUUID(),
    );
    const closedListen = await secHarness.waitForSessionReady(student, closedListenRes.body.id);
    await harness.fixtures.query(`UPDATE enrollments SET status='closed' WHERE id=$1`, [
      enrollmentId,
    ]);
    await assert.rejects(
      secHarness.practiceService.getListeningAudio(student, closedListen.id),
      errCode('ENROLLMENT_CLOSED'),
    );
  } finally {
    await secHarness.close();
  }
});
