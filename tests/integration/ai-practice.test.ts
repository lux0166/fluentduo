import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import { AiPracticeWorkerService } from '../../apps/api/src/modules/ai/application/ai-practice-worker.service';
import { AiPracticeService } from '../../apps/api/src/modules/ai/application/ai-practice.service';
import { AiPracticeRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-practice.repository';
import { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { AssessmentsService } from '../../apps/api/src/modules/learning/application/assessments.service';
import { PlansService } from '../../apps/api/src/modules/learning/application/plans.service';
import { TeachingContextService } from '../../apps/api/src/modules/learning/application/teaching-context.service';
import { AssessmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assessments.repository';
import { PlansRepository } from '../../apps/api/src/modules/learning/infrastructure/plans.repository';
import { RubricsRepository } from '../../apps/api/src/modules/learning/infrastructure/rubrics.repository';
import { StageProgressRepository } from '../../apps/api/src/modules/learning/infrastructure/stage-progress.repository';
import { TeachingContextRepository } from '../../apps/api/src/modules/learning/infrastructure/teaching-context.repository';
import type { Actor, Role } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Database } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';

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

test('0023 schema creates 62 public tables including the 3 ai_practice tables', async () => {
  const res = await harness.fixtures.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name`,
  );
  const names = res.rows.map((r) => r.table_name);
  assert.ok(names.includes('ai_practice_sessions'));
  assert.ok(names.includes('ai_practice_attempts'));
  assert.ok(names.includes('ai_practice_review_cards'));
  assert.equal(names.length, 62);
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
      errCode('RATE_LIMITED'),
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
  assert.equal(listenAttempt1.body.attempt.ai_feedback_payload?.kind, 'listening_feedback');
  if (listenAttempt1.body.attempt.ai_feedback_payload?.kind === 'listening_feedback') {
    assert.ok(listenAttempt1.body.attempt.ai_feedback_payload.audio_script.length > 40);
  }
  if (listenAttempt1.body.session.prompt_payload?.skill === 'listening') {
    assert.ok((listenAttempt1.body.session.prompt_payload.audio_script ?? '').length > 40);
  }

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

  // Review Box 1 -> good -> Box 2 -> again -> Box 1 -> good (2) -> good (3) -> good (4) -> good (5) -> good (mastered)
  const r1 = await harness.practiceService.reviewCard(
    student,
    targetCard.id,
    { rating: 'good' },
    randomUUID(),
  );
  assert.equal(r1.body.previous_box, 1);
  assert.equal(r1.body.next_box, 2);
  assert.equal(r1.body.interval_days, 1);

  const rLapse = await harness.practiceService.reviewCard(
    student,
    targetCard.id,
    { rating: 'again' },
    randomUUID(),
  );
  assert.equal(rLapse.body.next_box, 1);
  assert.equal(rLapse.body.card.lapses, 1);

  for (const expectedBox of [2, 3, 4, 5]) {
    const step = await harness.practiceService.reviewCard(
      student,
      targetCard.id,
      { rating: 'good' },
      randomUUID(),
    );
    assert.equal(step.body.next_box, expectedBox);
    assert.equal(step.body.card.status, 'active');
  }

  const masteredStep = await harness.practiceService.reviewCard(
    student,
    targetCard.id,
    { rating: 'good' },
    randomUUID(),
  );
  assert.equal(masteredStep.body.next_box, 5);
  assert.equal(masteredStep.body.card.status, 'mastered');
  assert.ok(masteredStep.body.summary.mastered_count >= 1);

  // 4. Verify Leitner review deck still works offline when AI_ENABLED=false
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
    assert.equal(offlineReviewed.body.interval_days, 1);
  } finally {
    await offlineHarness.close();
  }

  // 5. TeachingContext includes read-only recent_practice_summary for mentor without mutating official assessments
  const contextForMentor = await harness.teachingContext.get(mentor, enrollmentId);
  assert.equal(contextForMentor.recent_practice_summary.total_sessions, 2);
  assert.ok(contextForMentor.recent_practice_summary.mastered_review_count >= 1);
  assert.equal(contextForMentor.recent_practice_summary.skill_breakdown.length, 2);
  const speakingSummary = contextForMentor.recent_practice_summary.skill_breakdown.find(
    (s) => s.skill === 'speaking',
  );
  assert.ok(speakingSummary);
  assert.equal(speakingSummary.session_count, 1);
  assert.equal(speakingSummary.latest_band_estimate, speakGraded2.attempt.overall_band_estimate);
  assert.ok(contextForMentor.recent_practice_summary.recurring_error_categories.length >= 1);
});

test('Tier 2 Server Audio (AI_AUDIO_MODE=provider_audio) enforces MIME/size/duration bounds, grades 4/4 Speaking criteria, and serves Listening WAV audio without script leak', async () => {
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

  // In default browser_only mode, submitAudioAttempt and getListeningAudio reject with 409 AUDIO_MODE_DISABLED
  await assert.rejects(
    harness.practiceService.submitAudioAttempt(
      student,
      readyBrowserSpeak.id,
      {
        buffer: Buffer.from('fake-webm-audio'),
        mimeType: 'audio/webm',
        durationSeconds: 45,
      },
      randomUUID(),
    ),
    errCode('AUDIO_MODE_DISABLED'),
  );

  const audioHarness = createHarness({
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
    AI_AUDIO_MODE: 'provider_audio',
    AI_MAX_AUDIO_BYTES: '102400',
  });
  try {
    // 1. Validation rejections: > max bytes (413), bad MIME (422), > 180s duration (422)
    await assert.rejects(
      audioHarness.practiceService.submitAudioAttempt(
        student,
        readyBrowserSpeak.id,
        {
          buffer: Buffer.alloc(102401, 1),
          mimeType: 'audio/webm',
          durationSeconds: 60,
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
          mimeType: 'text/plain',
          durationSeconds: 60,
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
          buffer: Buffer.from('valid-audio-bytes'),
          mimeType: 'audio/ogg',
          durationSeconds: 185,
        },
        randomUUID(),
      ),
      errCode('AUDIO_DURATION_EXCEEDED'),
    );

    // 2. Valid audio attempt grades all 4 Speaking criteria including pronunciation
    const audioSub = await audioHarness.practiceService.submitAudioAttempt(
      student,
      readyBrowserSpeak.id,
      {
        buffer: Buffer.from('RIFF-simulated-webm-opus-voice-recording'),
        mimeType: 'audio/webm;codecs=opus',
        durationSeconds: 95,
      },
      randomUUID(),
    );
    assert.equal(audioSub.status, 201);
    assert.equal(audioSub.body.attempt.grading_mode, 'ai_rubric');

    const gradedAudio = await audioHarness.waitForAttemptTerminal(student, readyBrowserSpeak.id, 1);
    assert.equal(gradedAudio.attempt.status, 'succeeded');
    assert.equal(gradedAudio.attempt.grading_mode, 'ai_rubric');
    assert.equal(gradedAudio.attempt.criteria_evaluated?.length, 4);
    assert.ok(gradedAudio.attempt.criteria_evaluated?.includes('pronunciation'));
    assert.deepEqual(gradedAudio.attempt.criteria_omitted, []);
    if (gradedAudio.attempt.ai_feedback_payload?.kind === 'speaking_feedback') {
      assert.equal(gradedAudio.attempt.ai_feedback_payload.pronunciation_evaluated, true);
      assert.equal(gradedAudio.attempt.ai_feedback_payload.pronunciation_disclaimer, null);
      assert.equal(gradedAudio.attempt.ai_feedback_payload.criterion_scores.length, 4);
    }

    // 3. Listening session audio synthesis returns valid WAV without leaking audio_script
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
    const wavBytes = Buffer.from(synthAudio.audio_base64, 'base64');
    assert.equal(wavBytes.subarray(0, 4).toString('ascii'), 'RIFF');
    assert.equal(wavBytes.subarray(8, 12).toString('ascii'), 'WAVE');
    assert.ok(!JSON.stringify(synthAudio).includes('42 participants'));
  } finally {
    await audioHarness.close();
  }
});
