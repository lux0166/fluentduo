import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import { studentPatch } from '../../apps/api/src/modules/academics/academics.dto';
import { AcademicsRepository } from '../../apps/api/src/modules/academics/academics.repository';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { studySummaryOutput } from '../../apps/api/src/modules/ai/ai-practice.dto';
import { computeActivityHeatmapWindow } from '../../apps/api/src/modules/ai/domain/study-loop-policy';
import { AiPracticeWorkerService } from '../../apps/api/src/modules/ai/application/ai-practice-worker.service';
import { AiPracticeService } from '../../apps/api/src/modules/ai/application/ai-practice.service';
import { AiPracticeRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-practice.repository';
import { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { AssessmentsService } from '../../apps/api/src/modules/learning/application/assessments.service';
import { PlansService } from '../../apps/api/src/modules/learning/application/plans.service';
import { AssessmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assessments.repository';
import { PlansRepository } from '../../apps/api/src/modules/learning/infrastructure/plans.repository';
import { RubricsRepository } from '../../apps/api/src/modules/learning/infrastructure/rubrics.repository';
import { StageProgressRepository } from '../../apps/api/src/modules/learning/infrastructure/stage-progress.repository';
import type { Actor, Role } from '../../apps/api/src/shared/authorization/actor';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Database } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import { parse } from '../../apps/api/src/bootstrap/input';
import { valueId, valueVersion } from '../helpers/test-app';

class TestClock extends Clock {
  instant = new Date('2026-11-24T08:00:00Z');
  override now(): Date {
    return new Date(this.instant);
  }
}

function createHarness(envOverrides: Record<string, string | undefined> = {}) {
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
    APP_ORIGIN: 'https://study-loop-int.example.invalid',
    CSRF_SECRET: randomUUID() + randomUUID(),
    ...envOverrides,
  });

  const db = new Database(config);
  const fixtures = new Pool({ connectionString: migrator, max: 4 });
  const pagination = new Pagination(config);
  const idem = new Idempotency(db);
  const academicsRepo = new AcademicsRepository(db, pagination);
  const academics = new AcademicsService(db, academicsRepo, idem);
  const practiceRepo = new AiPracticeRepository();
  const providers = new AiProviderRegistry(config);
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

  async function createActor(role: Role, displayName: string): Promise<Actor> {
    const id = randomUUID();
    const email = `sl-${role}-${id}@example.invalid`;
    await fixtures.query(
      'INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)',
      [id, email, 'integration-hash', displayName],
    );
    await fixtures.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [id, role]);
    if (role === 'student') {
      await fixtures.query(
        'INSERT INTO student_profiles(user_id,contact,target_description) VALUES($1,$2,$3)',
        [id, '0901222333', 'Reach IELTS 7.5 overall.'],
      );
    } else if (role === 'teacher') {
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
    onboardingPolicy?: 'flexible' | 'diagnostic_required';
    status?: 'active' | 'paused' | 'closed';
    credits?: number;
  }) {
    const courseId = randomUUID();
    const enrollmentId = randomUUID();
    const policy = options.onboardingPolicy ?? 'diagnostic_required';
    await fixtures.query(
      'INSERT INTO courses(id,code,title,package_units,price_vnd,onboarding_policy) VALUES($1,$2,$3,12,4800000,$4)',
      [courseId, `SL-${courseId.slice(0, 8)}`, 'IELTS Academic Track', policy],
    );
    await fixtures.query(
      'INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd,onboarding_policy_snapshot,status) VALUES($1,$2,$3,$4,$5,12,4800000,$6,$7)',
      [
        enrollmentId,
        options.studentId,
        options.mentorId,
        courseId,
        'IELTS Academic Track',
        policy,
        options.status ?? 'active',
      ],
    );
    if ((options.credits ?? 0) > 0) {
      const paymentId = randomUUID();
      await fixtures.query(
        `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at)
         VALUES($1,$2,4800000,$3,'bank_transfer',$4,'confirmed',$5,CURRENT_TIMESTAMP)`,
        [
          paymentId,
          enrollmentId,
          options.credits,
          `REF-${paymentId.slice(0, 8)}`,
          options.mentorId,
        ],
      );
      await fixtures.query(
        `INSERT INTO credit_movements(id,payment_id,actor_id) VALUES($1,$2,$3)`,
        [randomUUID(), paymentId, options.mentorId],
      );
      await fixtures.query(
        `INSERT INTO payment_credit_lots(id,payment_id,enrollment_id,total_units,remaining_units,held_units,refunded_units,amount_vnd,lot_source)
         VALUES($1,$2,$3,$4,$4,0,0,4800000,'confirmed_payment')`,
        [randomUUID(), paymentId, enrollmentId, options.credits],
      );
    }
    return enrollmentId;
  }

  async function waitForSessionReady(actor: Actor, sessionId: string) {
    for (let i = 0; i < 80; i += 1) {
      const current = await practiceService.getSession(actor, sessionId);
      if (current.status !== 'queued') return current;
      await new Promise((r) => setTimeout(r, 25));
    }
    throw new Error(`Timed out waiting for session ${sessionId}`);
  }

  return {
    clock,
    db,
    fixtures,
    academics,
    practiceRepo,
    practiceService,
    plans,
    assessments,
    createActor,
    seedEnrollment,
    waitForSessionReady,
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

test('student weekly goal, vocab CRUD/cap/dedupe, recall logging, and synced card immutability', async () => {
  const mentor = await harness.createActor('teacher', 'Mentor Hoa');
  const student = await harness.createActor('student', 'Learner Minh');
  const outsider = await harness.createActor('student', 'Outsider Lan');

  const enrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    onboardingPolicy: 'flexible',
    credits: 6,
  });
  const foreignEnrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: outsider.id,
    onboardingPolicy: 'flexible',
  });

  // 1. Weekly study goal validation & optimistic concurrency
  const beforeProfile = await harness.academics.student(student, student.id);
  assert.equal(beforeProfile.weekly_study_goal_days, 4);

  assert.throws(
    () => parse(studentPatch, { weekly_study_goal_days: 0, version: beforeProfile.version }),
    errCode('VALIDATION_FAILED'),
  );
  assert.throws(
    () => parse(studentPatch, { weekly_study_goal_days: 8, version: beforeProfile.version }),
    errCode('VALIDATION_FAILED'),
  );

  const patchedProfile = await harness.academics.patchStudent(
    student,
    student.id,
    parse(studentPatch, { weekly_study_goal_days: 6, version: beforeProfile.version }),
  );
  assert.equal(patchedProfile.weekly_study_goal_days, 6);
  assert.equal(patchedProfile.version, beforeProfile.version + 1);

  await assert.rejects(
    harness.academics.patchStudent(
      student,
      student.id,
      parse(studentPatch, { weekly_study_goal_days: 5, version: beforeProfile.version }),
    ),
    errCode('VERSION_CONFLICT'),
  );

  // 2. Seed published plan (v2) and retired plan (v1) to verify goal validation & inheritance
  const draftAssessment = await harness.assessments.create(mentor, {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    comment: 'Baseline assessment',
    scores: [
      { skill: 'listening', score: 65, rationale: '' },
      { skill: 'speaking', score: 60, rationale: '' },
      { skill: 'reading', score: 72, rationale: '' },
      { skill: 'writing', score: 58, rationale: '' },
    ],
  });
  await harness.assessments.publish(
    mentor,
    draftAssessment.id,
    { version: draftAssessment.version },
    randomUUID(),
  );

  const planV1 = await harness.plans.create(mentor, enrollmentId, {
    goal: 'Foundation v1',
    items: [
      {
        skill: 'speaking',
        objective: 'Old goal v1',
        target_score: 70,
        target_date: '2026-12-10',
        goal_requirement: null,
      },
    ],
    base_plan_id: null,
    base_version: 0,
  });
  const publishedV1 = await harness.plans.publish(
    mentor,
    planV1.id,
    { version: planV1.version },
    randomUUID(),
  );
  const retiredGoalId = planV1.items[0]?.id ?? '';

  const planV2 = await harness.plans.create(mentor, enrollmentId, {
    goal: 'Active v2',
    items: [
      {
        skill: 'speaking',
        objective: 'Use collocations for 50% growth',
        target_score: 75,
        target_date: '2026-12-20',
        goal_requirement: null,
      },
      {
        skill: 'writing',
        objective: 'Master underscore_style connectors',
        target_score: 72,
        target_date: '2026-12-25',
        goal_requirement: null,
      },
    ],
    base_plan_id: valueId(publishedV1.body),
    base_version: valueVersion(publishedV1.body),
  });
  await harness.plans.publish(mentor, planV2.id, { version: planV2.version }, randomUUID());
  const publishedGoalId = planV2.items[0]?.id ?? '';
  const secondGoalId = planV2.items[1]?.id ?? '';

  const foreignPlan = await harness.plans.create(mentor, foreignEnrollmentId, {
    goal: 'Foreign plan',
    items: [
      {
        skill: 'reading',
        objective: 'Foreign objective',
        target_score: null,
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
  const foreignGoalId = foreignPlan.items[0]?.id ?? '';

  // 3. Learner card creation MUST work even when AI is disabled & consent is off!
  const disabledAiHarness = createHarness({ AI_ENABLED: 'false' });
  try {
    await disabledAiHarness.fixtures.query(
      `INSERT INTO ai_consents(enrollment_id,student_id,allowed,version,updated_by)
       VALUES($1,$2,FALSE,1,$2)
       ON CONFLICT (enrollment_id) DO NOTHING`,
      [enrollmentId, student.id],
    );

    const createKey = randomUUID();
    const created1 = await disabledAiHarness.practiceService.createReviewCard(
      student,
      {
        enrollment_id: enrollmentId,
        skill: 'speaking',
        category: 'vocabulary',
        prompt_front: '  Carry   out  ',
        answer_back: 'Thực hiện / tiến hành nghiên cứu',
        example_sentence: 'We need to carry out the survey before Friday.',
        learning_plan_item_id: publishedGoalId,
      },
      createKey,
    );
    assert.equal(created1.status, 201);
    assert.equal(created1.body.card.source_type, 'learner_saved');
    assert.equal(created1.body.card.version, 1);
    assert.equal(created1.body.card.learning_plan_item_id, publishedGoalId);

    // Idempotency replay returns same card
    const replay = await disabledAiHarness.practiceService.createReviewCard(
      student,
      {
        enrollment_id: enrollmentId,
        skill: 'speaking',
        category: 'vocabulary',
        prompt_front: '  Carry   out  ',
        answer_back: 'Thực hiện / tiến hành nghiên cứu',
        example_sentence: 'We need to carry out the survey before Friday.',
        learning_plan_item_id: publishedGoalId,
      },
      createKey,
    );
    assert.equal(replay.body.card.id, created1.body.card.id);

    // Normalized duplicate rejected with 409 REVIEW_CARD_EXISTS
    await assert.rejects(
      disabledAiHarness.practiceService.createReviewCard(
        student,
        {
          enrollment_id: enrollmentId,
          skill: 'writing',
          category: 'vocabulary',
          prompt_front: 'carry out',
          answer_back: 'Khác nghĩa',
        },
        randomUUID(),
      ),
      errCode('REVIEW_CARD_EXISTS'),
    );

    // Foreign goal -> 404 NOT_FOUND; retired goal -> 422 GOAL_NOT_CURRENT
    await assert.rejects(
      disabledAiHarness.practiceService.createReviewCard(
        student,
        {
          enrollment_id: enrollmentId,
          skill: 'speaking',
          category: 'vocabulary',
          prompt_front: 'unique foreign test',
          answer_back: 'meaning',
          learning_plan_item_id: foreignGoalId,
        },
        randomUUID(),
      ),
      errCode('NOT_FOUND'),
    );
    await assert.rejects(
      disabledAiHarness.practiceService.createReviewCard(
        student,
        {
          enrollment_id: enrollmentId,
          skill: 'speaking',
          category: 'vocabulary',
          prompt_front: 'unique retired test',
          answer_back: 'meaning',
          learning_plan_item_id: retiredGoalId,
        },
        randomUUID(),
      ),
      errCode('GOAL_NOT_CURRENT'),
    );
  } finally {
    await disabledAiHarness.close();
  }

  // 4. Create card with literal % / _ characters + decoy cards to verify SQL ILIKE escaping
  const wildcardCard = await harness.practiceService.createReviewCard(
    student,
    {
      enrollment_id: enrollmentId,
      skill: 'writing',
      category: 'vocabulary',
      prompt_front: 'save 50% with _fast track',
      answer_back: 'tiết kiệm 50%',
      learning_plan_item_id: secondGoalId,
    },
    randomUUID(),
  );
  await harness.practiceService.createReviewCard(
    student,
    {
      enrollment_id: enrollmentId,
      skill: 'writing',
      category: 'vocabulary',
      prompt_front: 'save 50X later',
      answer_back: 'decoy percent',
    },
    randomUUID(),
  );
  await harness.practiceService.createReviewCard(
    student,
    {
      enrollment_id: enrollmentId,
      skill: 'writing',
      category: 'vocabulary',
      prompt_front: 'save with Xfast track',
      answer_back: 'decoy underscore',
    },
    randomUUID(),
  );

  // Sync a lesson_error tied to publishedGoalId via lesson_learning_goals
  const lessonId = randomUUID();
  const availId = randomUUID();
  const lessonStart = new Date('2026-11-23T02:00:00Z');
  const lessonEnd = new Date('2026-11-23T03:00:00Z');
  await harness.fixtures.query(
    'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
    [availId, mentor.id, lessonStart, lessonEnd],
  );
  await harness.fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind,ended_at)
     VALUES($1,$2,$3,$4,'completed','regular',$5)`,
    [lessonId, enrollmentId, availId, lessonStart, lessonEnd],
  );
  await harness.fixtures.query(
    `INSERT INTO lesson_learning_goals(lesson_id,item_id) VALUES($1,$2)`,
    [lessonId, publishedGoalId],
  );
  await harness.fixtures.query(
    `INSERT INTO lesson_notes(lesson_id,summary,strengths,improvements) VALUES($1,'Summary','Good','Tense')`,
    [lessonId],
  );
  await harness.fixtures.query(
    `INSERT INTO lesson_error_items(id,lesson_id,sequence_no,category,learner_expression,corrected_expression,explanation)
     VALUES($1,$2,1,'grammar','He go home','He went home','Use past tense')`,
    [randomUUID(), lessonId],
  );

  const filteredList = await harness.practiceService.listReviewCards(student, {
    enrollment_id: enrollmentId,
    source_type: 'learner_saved',
    q: '50%',
    limit: 20,
  });
  assert.equal(filteredList.items.length, 1);
  assert.equal(filteredList.items[0]?.id, wildcardCard.body.card.id);

  const underscoreFiltered = await harness.practiceService.listReviewCards(student, {
    enrollment_id: enrollmentId,
    source_type: 'learner_saved',
    q: '_fast',
    limit: 20,
  });
  assert.equal(underscoreFiltered.items.length, 1);
  assert.equal(underscoreFiltered.items[0]?.id, wildcardCard.body.card.id);

  // Inherited learning_plan_item_id on synced lesson_error
  const lessonSynced = await harness.practiceService.listReviewCards(student, {
    enrollment_id: enrollmentId,
    source_type: 'lesson_error',
    learning_plan_item_id: publishedGoalId,
    limit: 20,
  });
  assert.equal(lessonSynced.items.length, 1);
  const syncedCard = lessonSynced.items[0];
  assert.ok(syncedCard);

  // Synced card rejects content edit (422 CARD_TEXT_IMMUTABLE), allows archive/unarchive
  await assert.rejects(
    harness.practiceService.patchReviewCard(student, syncedCard.id, {
      prompt_front: 'Tampered',
      version: syncedCard.version,
    }),
    errCode('CARD_TEXT_IMMUTABLE'),
  );
  const archivedSynced = await harness.practiceService.patchReviewCard(student, syncedCard.id, {
    status: 'archived',
    version: syncedCard.version,
  });
  assert.equal(archivedSynced.card.status, 'archived');
  assert.equal(archivedSynced.card.version, syncedCard.version + 1);

  const restoredSynced = await harness.practiceService.patchReviewCard(student, syncedCard.id, {
    status: 'active',
    version: archivedSynced.card.version,
  });
  assert.equal(restoredSynced.card.status, 'active');

  // Explicitly clearing a synced card's goal must not be overwritten by subsequent sync runs
  const clearedSynced = await harness.practiceService.patchReviewCard(student, syncedCard.id, {
    learning_plan_item_id: null,
    version: restoredSynced.card.version,
  });
  assert.equal(clearedSynced.card.learning_plan_item_id, null);
  const relistedLessonSynced = await harness.practiceService.listReviewCards(student, {
    enrollment_id: enrollmentId,
    source_type: 'lesson_error',
    limit: 20,
  });
  const relistedCard = relistedLessonSynced.items.find((item) => item.id === syncedCard.id);
  assert.equal(relistedCard?.learning_plan_item_id, null);
  assert.equal(relistedCard?.version, clearedSynced.card.version);

  // Patch learner card + version conflict
  const patchedCard = await harness.practiceService.patchReviewCard(
    student,
    wildcardCard.body.card.id,
    {
      answer_back: 'tiết kiệm 50% thời gian tự học',
      version: wildcardCard.body.card.version,
    },
  );
  assert.equal(patchedCard.card.version, 2);
  await assert.rejects(
    harness.practiceService.patchReviewCard(student, wildcardCard.body.card.id, {
      answer_back: 'stale',
      version: 1,
    }),
    errCode('VERSION_CONFLICT'),
  );

  // 5. Active recall review logs into ai_practice_review_logs & updates Leitner box + version
  const reviewRes = await harness.practiceService.reviewCard(
    student,
    wildcardCard.body.card.id,
    { rating: 'good', recall_mode: 'cloze' },
    randomUUID(),
  );
  assert.equal(reviewRes.body.card.leitner_box, 2);
  assert.equal(reviewRes.body.card.version, 3);
  const logRow = (
    await harness.fixtures.query<{ recall_mode: string; rating: string; next_box: number }>(
      `SELECT recall_mode,rating,next_box FROM ai_practice_review_logs WHERE card_id=$1 ORDER BY reviewed_at DESC LIMIT 1`,
      [wildcardCard.body.card.id],
    )
  ).rows[0];
  assert.equal(logRow?.recall_mode, 'cloze');
  assert.equal(logRow?.rating, 'good');
  assert.equal(logRow?.next_box, 2);

  // Omitted recall_mode idempotency replay must not fail IDEMPOTENCY_MISMATCH and defaults log to 'flip'
  const omittedModeKey = randomUUID();
  const omittedFirst = await harness.practiceService.reviewCard(
    student,
    syncedCard.id,
    { rating: 'hard' },
    omittedModeKey,
  );
  const omittedReplay = await harness.practiceService.reviewCard(
    student,
    syncedCard.id,
    { rating: 'hard' },
    omittedModeKey,
  );
  assert.deepEqual(omittedReplay.body.card, omittedFirst.body.card);
  const omittedLogs = (
    await harness.fixtures.query<{ recall_mode: string; rating: string }>(
      `SELECT recall_mode,rating FROM ai_practice_review_logs WHERE card_id=$1`,
      [syncedCard.id],
    )
  ).rows;
  assert.equal(omittedLogs.length, 1);
  assert.equal(omittedLogs[0]?.recall_mode, 'flip');
  assert.equal(omittedLogs[0]?.rating, 'hard');

  // 6. Paused / closed enrollment rejects mutations; 500-card cap enforced
  await harness.fixtures.query(`UPDATE enrollments SET status='paused' WHERE id=$1`, [
    enrollmentId,
  ]);
  await assert.rejects(
    harness.practiceService.createReviewCard(
      student,
      {
        enrollment_id: enrollmentId,
        skill: 'reading',
        category: 'vocabulary',
        prompt_front: 'paused',
        answer_back: 'ok',
      },
      randomUUID(),
    ),
    errCode('INVALID_STATE'),
  );
  await harness.fixtures.query(`UPDATE enrollments SET status='closed' WHERE id=$1`, [
    enrollmentId,
  ]);
  await assert.rejects(
    harness.practiceService.createReviewCard(
      student,
      {
        enrollment_id: enrollmentId,
        skill: 'reading',
        category: 'vocabulary',
        prompt_front: 'closed',
        answer_back: 'ok',
      },
      randomUUID(),
    ),
    errCode('ENROLLMENT_CLOSED'),
  );

  // Cap check (500 learner_saved cards) on fresh active enrollment
  const capEnrollment = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    onboardingPolicy: 'flexible',
  });
  const seedIds = Array.from({ length: 500 }, () => randomUUID());
  const seedFronts = Array.from({ length: 500 }, (_, idx) => `bulk word ${idx}`);
  await harness.fixtures.query(
    `INSERT INTO ai_practice_review_cards(id,enrollment_id,student_id,source_type,source_id,skill,category,prompt_front,answer_back,status)
     SELECT t.id,$2,$3,'learner_saved',t.id,'reading','vocabulary',t.front,'meaning','active'
     FROM UNNEST($1::uuid[], $4::text[]) AS t(id, front)`,
    [seedIds, capEnrollment, student.id, seedFronts],
  );
  await assert.rejects(
    harness.practiceService.createReviewCard(
      student,
      {
        enrollment_id: capEnrollment,
        skill: 'reading',
        category: 'vocabulary',
        prompt_front: 'word 501',
        answer_back: 'overflow',
      },
      randomUUID(),
    ),
    errCode('REVIEW_CARD_LIMIT_REACHED'),
  );
});

test('getStudySummary is strictly read-only, computes VN streak/weekly goal, roadmap phases, and skill progress', async () => {
  const mentor = await harness.createActor('teacher', 'Mentor Linh');
  const student = await harness.createActor('student', 'Learner Vy');
  const outsider = await harness.createActor('student', 'Outsider Nam');

  const enrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    onboardingPolicy: 'diagnostic_required',
    credits: 5,
  });

  // Outsider student rejected with 404; assigned mentor can inspect study summary (M-P0-05) while unrelated teacher is rejected with 403
  await assert.rejects(
    harness.practiceService.getStudySummary(outsider, enrollmentId),
    errCode('NOT_FOUND'),
  );
  const mentorSummary = await harness.practiceService.getStudySummary(mentor, enrollmentId);
  assert.equal(mentorSummary.enrollment_id, enrollmentId);
  const unrelatedTeacher = await harness.createActor('teacher', 'Unrelated Teacher');
  await assert.rejects(
    harness.practiceService.getStudySummary(unrelatedTeacher, enrollmentId),
    errCode('FORBIDDEN'),
  );

  // Phase 1: awaiting_diagnostic -> daily plan points to diagnostic onboarding
  harness.clock.instant = new Date('2026-11-24T04:00:00Z'); // Tuesday 11:00 VN
  const phaseDiag = await harness.practiceService.getStudySummary(student, enrollmentId);
  assert.equal(phaseDiag.roadmap.phase, 'awaiting_diagnostic');
  assert.equal(phaseDiag.streak.current_streak_days, 0);
  assert.equal(phaseDiag.daily_plan.steps[0]?.kind, 'diagnostic_onboarding');

  // Complete diagnostic lesson yesterday (2026-11-23T08:00:00Z -> Mon VN) + publish assessment -> awaiting_plan
  const lessonId = randomUUID();
  const availId = randomUUID();
  const startDiag = new Date('2026-11-23T07:00:00Z');
  const endDiag = new Date('2026-11-23T08:00:00Z');
  await harness.fixtures.query(
    'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
    [availId, mentor.id, startDiag, endDiag],
  );
  await harness.fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind,ended_at)
     VALUES($1,$2,$3,$4,'completed','diagnostic',$5)`,
    [lessonId, enrollmentId, availId, startDiag, endDiag],
  );
  // Seed unsynced lesson error & takeaway to verify study-summary does NOT write review_cards
  await harness.fixtures.query(
    `INSERT INTO lesson_notes(lesson_id,summary,strengths,improvements) VALUES($1,'Diagnostic','Good','Articles')`,
    [lessonId],
  );
  await harness.fixtures.query(
    `INSERT INTO lesson_error_items(id,lesson_id,sequence_no,category,learner_expression,corrected_expression,explanation)
     VALUES($1,$2,1,'grammar','an university','a university','Article rule')`,
    [randomUUID(), lessonId],
  );

  const assessment = await harness.assessments.create(mentor, {
    enrollment_id: enrollmentId,
    lesson_id: lessonId,
    rubric_version: 'internal-v1',
    comment: 'Initial diagnostic',
    scores: [
      { skill: 'listening', score: 62, rationale: '' },
      { skill: 'speaking', score: 58, rationale: '' },
      { skill: 'reading', score: 70, rationale: '' },
      { skill: 'writing', score: 55, rationale: '' },
    ],
  });
  await harness.assessments.publish(
    mentor,
    assessment.id,
    { version: assessment.version },
    randomUUID(),
  );

  const phaseAwaitingPlan = await harness.practiceService.getStudySummary(student, enrollmentId);
  assert.equal(phaseAwaitingPlan.roadmap.phase, 'awaiting_plan');
  // Yesterday grace streak = 1 even before studying today
  assert.equal(phaseAwaitingPlan.streak.studied_today, false);
  assert.equal(phaseAwaitingPlan.streak.current_streak_days, 1);
  // Unsynced error is counted in due_count WITHOUT writing rows to ai_practice_review_cards
  assert.equal(phaseAwaitingPlan.vocab_deck.due_count, 1);
  const storedCardsCount = (
    await harness.fixtures.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM ai_practice_review_cards WHERE enrollment_id=$1`,
      [enrollmentId],
    )
  ).rows[0]?.count;
  assert.equal(storedCardsCount, 0);

  // Publish plan -> active_plan, plus submit AI reading session today to advance streak to 2 & record reading skill progress
  const plan = await harness.plans.create(mentor, enrollmentId, {
    goal: 'B2 Communication',
    items: [
      {
        skill: 'writing',
        objective: 'Correct article usage',
        target_score: 70,
        target_date: '2026-11-20',
        goal_requirement: null,
      },
      {
        skill: 'reading',
        objective: 'Skim main ideas',
        target_score: 75,
        target_date: '2026-12-20',
        goal_requirement: null,
      },
    ],
    base_plan_id: null,
    base_version: 0,
  });
  await harness.plans.publish(mentor, plan.id, { version: plan.version }, randomUUID());

  const readingSession = await harness.practiceService.createSession(
    student,
    {
      enrollment_id: enrollmentId,
      skill: 'reading',
      mode: 'skill_practice',
      focus_goal_id: plan.items[1]?.id,
    },
    randomUUID(),
  );
  const readyReading = await harness.waitForSessionReady(student, readingSession.body.id);
  const readingQuestions =
    readyReading.prompt_payload?.skill === 'reading' ? readyReading.prompt_payload.questions : [];
  await harness.practiceService.submitAttempt(
    student,
    readyReading.id,
    {
      answers: readingQuestions.map((q) => ({ question_id: q.question_id, selected_option: 'A' })),
    },
    randomUUID(),
  );

  // Seed historical >62-day 5-day streak in Sept 2026 -> longest_streak_days = 5 while current remains 2
  for (const day of [1, 2, 3, 4, 5]) {
    const histLessonId = randomUUID();
    const histAvailId = randomUUID();
    const histStart = new Date(`2026-09-0${day}T03:00:00Z`);
    const histEnd = new Date(`2026-09-0${day}T04:00:00Z`);
    await harness.fixtures.query(
      'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
      [histAvailId, mentor.id, histStart, histEnd],
    );
    await harness.fixtures.query(
      `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind,ended_at)
       VALUES($1,$2,$3,$4,'completed','regular',$5)`,
      [histLessonId, enrollmentId, histAvailId, histStart, histEnd],
    );
  }

  // Seed upcoming 48h lessons: already-prepped morning lesson must be skipped in favor of unprepared afternoon lesson
  const morningLessonId = randomUUID();
  const morningAvailId = randomUUID();
  const morningStart = new Date('2026-11-24T10:00:00Z');
  const morningEnd = new Date('2026-11-24T11:00:00Z');
  await harness.fixtures.query(
    'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
    [morningAvailId, mentor.id, morningStart, morningEnd],
  );
  await harness.fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind)
     VALUES($1,$2,$3,$4,'scheduled','regular')`,
    [morningLessonId, enrollmentId, morningAvailId, morningStart],
  );
  await harness.fixtures.query(
    `INSERT INTO lesson_agendas(lesson_id,focus_prompt,warmup_tasks,student_questions,updated_at)
     VALUES($1,'Practice articles','Review workbook','How should I avoid article slips?',$2)`,
    [morningLessonId, new Date('2026-11-24T02:00:00Z')],
  );

  const afternoonLessonId = randomUUID();
  const afternoonAvailId = randomUUID();
  const afternoonStart = new Date('2026-11-24T14:00:00Z');
  const afternoonEnd = new Date('2026-11-24T15:00:00Z');
  await harness.fixtures.query(
    'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
    [afternoonAvailId, mentor.id, afternoonStart, afternoonEnd],
  );
  await harness.fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind)
     VALUES($1,$2,$3,$4,'scheduled','regular')`,
    [afternoonLessonId, enrollmentId, afternoonAvailId, afternoonStart],
  );

  // Seed expired revision request (Nov 18-20, outside current streak & week) + active future unsubmitted assignment
  const expiredAssignId = randomUUID();
  const expiredSubId = randomUUID();
  await harness.fixtures.query(
    `INSERT INTO assignments(id,enrollment_id,teacher_id,title,instructions,focus_skill,due_at,created_at)
     VALUES($1,$2,$3,'Expired revision essay','Rewrite paragraphs','writing',$4,$5)`,
    [
      expiredAssignId,
      enrollmentId,
      mentor.id,
      new Date('2026-11-19T10:00:00Z'),
      new Date('2026-11-17T10:00:00Z'),
    ],
  );
  await harness.fixtures.query(
    `INSERT INTO submissions(id,assignment_id,answer_text,submitted_at,reviewer_id,reviewed_at,score,feedback,version)
     VALUES($1,$2,'Draft answer',$3,$4,$5,60,'Revise thesis',1)`,
    [
      expiredSubId,
      expiredAssignId,
      new Date('2026-11-18T09:00:00Z'),
      mentor.id,
      new Date('2026-11-18T12:00:00Z'),
    ],
  );
  const expiredReviewRow = (
    await harness.fixtures.query<{ id: string }>(
      `SELECT r.id
       FROM submission_attempt_reviews r
       JOIN submission_attempts a ON a.id=r.attempt_id
       WHERE a.submission_id=$1
       ORDER BY a.attempt_no DESC
       LIMIT 1`,
      [expiredSubId],
    )
  ).rows[0];
  assert.ok(expiredReviewRow);
  await harness.fixtures.query(
    `INSERT INTO submission_revision_requests(id,review_id,request_no,requested_by,instructions,due_at,created_at)
     VALUES($1,$2,1,$3,'Fix thesis before Nov 20',$4,$5)`,
    [
      randomUUID(),
      expiredReviewRow.id,
      mentor.id,
      new Date('2026-11-20T10:00:00Z'),
      new Date('2026-11-18T13:00:00Z'),
    ],
  );

  const activeAssignId = randomUUID();
  await harness.fixtures.query(
    `INSERT INTO assignments(id,enrollment_id,teacher_id,title,instructions,focus_skill,due_at,created_at)
     VALUES($1,$2,$3,'Active future reading task','Summarize article','reading',$4,$5)`,
    [
      activeAssignId,
      enrollmentId,
      mentor.id,
      new Date('2026-11-26T10:00:00Z'),
      new Date('2026-11-24T01:00:00Z'),
    ],
  );

  const activeSummary = await harness.practiceService.getStudySummary(student, enrollmentId);
  studySummaryOutput.parse(activeSummary);
  assert.equal(activeSummary.roadmap.phase, 'active_plan');
  assert.equal(activeSummary.roadmap.overdue_goals, 1);
  assert.equal(activeSummary.roadmap.focus_goal?.id, plan.items[0]?.id);
  assert.deepEqual(
    activeSummary.roadmap.goals?.map((goal) => ({
      id: goal.id,
      sequence_no: goal.sequence_no,
      skill: goal.skill,
      objective: goal.objective,
      status: goal.status,
      overdue: goal.overdue,
      target_date: goal.target_date,
    })),
    [
      {
        id: plan.items[0]?.id,
        sequence_no: 1,
        skill: 'writing',
        objective: 'Correct article usage',
        status: 'not_started',
        overdue: true,
        target_date: '2026-11-20',
      },
      {
        id: plan.items[1]?.id,
        sequence_no: 2,
        skill: 'reading',
        objective: 'Skim main ideas',
        status: 'not_started',
        overdue: false,
        target_date: '2026-12-20',
      },
    ],
  );
  assert.ok(activeSummary.activity_heatmap);
  assert.equal(activeSummary.activity_heatmap.length, 252);
  assert.equal(activeSummary.activity_heatmap[0]?.date, '2026-03-23');
  assert.equal(
    activeSummary.activity_heatmap[activeSummary.activity_heatmap.length - 1]?.date,
    '2026-11-29',
  );
  const heatmapByDate = new Map(
    activeSummary.activity_heatmap.map((day) => [day.date, day.activity_count]),
  );
  // Historical >62-day lessons must appear via SQL daily aggregation (beyond the 14-day instants window)
  for (const day of ['2026-09-01', '2026-09-02', '2026-09-03', '2026-09-04', '2026-09-05']) {
    assert.equal(heatmapByDate.get(day), 1);
  }
  assert.equal(heatmapByDate.get('2026-11-18'), 1);
  assert.equal(heatmapByDate.get('2026-11-23'), 1);
  assert.equal(heatmapByDate.get('2026-11-24'), 1);
  assert.equal(heatmapByDate.get('2026-11-25'), 0);
  const totalHeatmapActivities = activeSummary.activity_heatmap.reduce(
    (sum, day) => sum + day.activity_count,
    0,
  );
  assert.equal(totalHeatmapActivities, 8);
  assert.equal(activeSummary.streak.studied_today, true);
  assert.equal(activeSummary.streak.current_streak_days, 2);
  assert.equal(activeSummary.streak.longest_streak_days, 5);
  assert.equal(activeSummary.weekly_goal.active_days, 2);
  const lessonPrepStep = activeSummary.daily_plan.steps.find((s) => s.kind === 'lesson_prep');
  assert.ok(lessonPrepStep);
  const lessonPrepText = [
    lessonPrepStep.step_id,
    lessonPrepStep.title,
    lessonPrepStep.detail,
    lessonPrepStep.action_href,
  ].join(' ');
  assert.ok(lessonPrepText.includes(afternoonLessonId));
  assert.ok(!lessonPrepText.includes(morningLessonId));
  const assignmentStep = activeSummary.daily_plan.steps.find((s) => s.kind === 'homework_due');
  assert.ok(assignmentStep);
  const assignmentText = [
    assignmentStep.step_id,
    assignmentStep.title,
    assignmentStep.detail,
    assignmentStep.action_href,
  ].join(' ');
  assert.ok(
    assignmentText.includes('Active future reading task') ||
      assignmentText.includes(activeAssignId),
  );
  assert.ok(!assignmentText.includes('Expired revision essay'));
  assert.ok(!assignmentText.includes(expiredAssignId));
  const readingProgress = activeSummary.skill_progress.find((s) => s.skill === 'reading');
  assert.equal(readingProgress?.completed_attempts_count, 1);
  assert.equal(readingProgress?.baseline_score, 70);

  // Seed due reassessment checkpoint -> reassessment_due
  await harness.fixtures.query(
    `INSERT INTO reassessment_checkpoints(id,enrollment_id,baseline_assessment_id,plan_id,trigger_kind,due_date,baseline_completed_count,reason,created_by,created_at)
     VALUES($1,$2,$3,$4,'date','2026-11-24',6,'Checkpoint due today',$5,$6)`,
    [
      randomUUID(),
      enrollmentId,
      assessment.id,
      plan.id,
      mentor.id,
      new Date('2026-11-23T10:00:00Z'),
    ],
  );
  const reassSummary = await harness.practiceService.getStudySummary(student, enrollmentId);
  assert.equal(reassSummary.roadmap.phase, 'reassessment_due');
  assert.equal(reassSummary.roadmap.reassessment_due, true);
  assert.equal(reassSummary.daily_plan.steps[0]?.kind, 'reassessment_checkpoint');

  // Paused / closed enrollment phases return empty daily checklist
  await harness.fixtures.query(`UPDATE enrollments SET status='paused' WHERE id=$1`, [
    enrollmentId,
  ]);
  const pausedSummary = await harness.practiceService.getStudySummary(student, enrollmentId);
  assert.equal(pausedSummary.roadmap.phase, 'paused');
  assert.equal(pausedSummary.daily_plan.steps.length, 0);

  await harness.fixtures.query(`UPDATE enrollments SET status='closed' WHERE id=$1`, [
    enrollmentId,
  ]);
  const closedSummary = await harness.practiceService.getStudySummary(student, enrollmentId);
  assert.equal(closedSummary.roadmap.phase, 'closed');
  assert.equal(closedSummary.daily_plan.steps.length, 0);
});

test('listEnrollmentDailyActivityCounts bounds SQL to exact 36-week Asia/Ho_Chi_Minh window and sums all 4 tables', async () => {
  const mentor = await harness.createActor('teacher', 'Mentor Boundary');
  const student = await harness.createActor('student', 'Learner Boundary');
  const outsider = await harness.createActor('student', 'Outsider Boundary');

  const enrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: student.id,
    onboardingPolicy: 'flexible',
    credits: 4,
  });
  const foreignEnrollmentId = await harness.seedEnrollment({
    mentorId: mentor.id,
    studentId: outsider.id,
    onboardingPolicy: 'flexible',
    credits: 2,
  });

  // Tuesday 2026-11-24 11:00 VN -> 36-week Monday start is 2026-03-23 00:00+07 (2026-03-22T17:00:00Z)
  harness.clock.instant = new Date('2026-11-24T04:00:00Z');
  const heatmapWindow = computeActivityHeatmapWindow(harness.clock.instant, 36);
  assert.equal(heatmapWindow.startDate, '2026-03-23');
  assert.equal(heatmapWindow.sinceIso, '2026-03-22T17:00:00.000Z');
  assert.equal(heatmapWindow.untilExclusiveIso, '2026-11-24T17:00:00.000Z');

  async function seedLessonAt(
    targetEnrollmentId: string,
    endedAtIso: string,
    status: 'completed' | 'scheduled' | 'cancelled' = 'completed',
  ) {
    const endMs = Date.parse(endedAtIso);
    const startDate = new Date(endMs - 3600_000);
    const endDate = new Date(endMs);
    const availId = randomUUID();
    const lessonId = randomUUID();
    await harness.fixtures.query(
      'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
      [availId, mentor.id, startDate, endDate],
    );
    await harness.fixtures.query(
      `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind,cancellation_policy,cancellation_reason,cancelled_at,ended_at)
       VALUES($1,$2,$3,$4,$5,'regular',$6,$7,$8,$9)`,
      [
        lessonId,
        targetEnrollmentId,
        availId,
        startDate,
        status,
        status === 'cancelled' ? 'refundable' : null,
        status === 'cancelled' ? 'cancelled fixture' : null,
        status === 'cancelled' ? startDate : null,
        status === 'completed' ? endDate : null,
      ],
    );
  }

  // Exact Monday cutoff (2026-03-23 00:00:00+07) -> included on 2026-03-23
  await seedLessonAt(enrollmentId, '2026-03-22T17:00:00.000Z', 'completed');
  // Non-completed lessons inside window -> excluded
  await seedLessonAt(enrollmentId, '2026-11-20T08:00:00.000Z', 'scheduled');
  await seedLessonAt(enrollmentId, '2026-11-21T08:00:00.000Z', 'cancelled');
  // Exact UTC+7 midnight start of today: 2026-11-23T17:00:00Z = 2026-11-24 00:00:00+07 -> counts on 2026-11-24
  await seedLessonAt(enrollmentId, '2026-11-23T17:00:00.000Z', 'completed');
  // Future completed lesson (2032) -> excluded in SQL
  await seedLessonAt(enrollmentId, '2032-01-01T08:00:00.000Z', 'completed');
  // Foreign enrollment lesson on today -> must not leak
  await seedLessonAt(foreignEnrollmentId, '2026-11-24T03:00:00.000Z', 'completed');

  // Source 2: submission_attempts on 2026-11-24 VN
  const assignId = randomUUID();
  const subId = randomUUID();
  await harness.fixtures.query(
    `INSERT INTO assignments(id,enrollment_id,teacher_id,title,instructions,focus_skill,due_at,created_at)
     VALUES($1,$2,$3,'Boundary assignment','Write summary','writing',$4,$5)`,
    [
      assignId,
      enrollmentId,
      mentor.id,
      new Date('2026-11-26T10:00:00Z'),
      new Date('2026-11-23T10:00:00Z'),
    ],
  );
  await harness.fixtures.query(
    `INSERT INTO submissions(id,assignment_id,answer_text,submitted_at,version)
     VALUES($1,$2,'Submitted answer',$3,1)`,
    [subId, assignId, new Date('2026-11-24T01:00:00Z')],
  );

  // Source 3: succeeded AI practice attempt on 2026-11-24 VN
  const session = await harness.practiceService.createSession(
    student,
    { enrollment_id: enrollmentId, skill: 'reading', mode: 'skill_practice' },
    randomUUID(),
  );
  const ready = await harness.waitForSessionReady(student, session.body.id);
  const questions = ready.prompt_payload?.skill === 'reading' ? ready.prompt_payload.questions : [];
  await harness.practiceService.submitAttempt(
    student,
    ready.id,
    { answers: questions.map((q) => ({ question_id: q.question_id, selected_option: 'A' })) },
    randomUUID(),
  );

  // Source 4: review logs exercising 1-second boundaries around window start, UTC+7 midnight, and future cutoff
  const cardRes = await harness.practiceService.createReviewCard(
    student,
    {
      enrollment_id: enrollmentId,
      skill: 'reading',
      category: 'vocabulary',
      prompt_front: 'boundary phrase',
      answer_back: 'cụm từ kiểm thử biên',
    },
    randomUUID(),
  );
  const cardId = cardRes.body.card.id;
  for (const reviewedAtIso of [
    '2026-03-22T16:59:59.000Z', // 1s before Monday cutoff (2026-03-22 23:59:59+07) -> excluded in SQL
    '2026-11-23T16:59:59.000Z', // 2026-11-23 23:59:59+07 -> counts on 2026-11-23
    '2026-11-24T02:00:00.000Z', // 2026-11-24 09:00:00+07 -> counts on 2026-11-24
    '2026-11-24T16:59:59.000Z', // 2026-11-24 23:59:59+07 -> counts on 2026-11-24
    '2026-11-24T17:00:00.000Z', // 2026-11-25 00:00:00+07 -> future day -> excluded in SQL
  ]) {
    await harness.fixtures.query(
      `INSERT INTO ai_practice_review_logs(id,card_id,enrollment_id,student_id,rating,recall_mode,previous_box,next_box,interval_days,reviewed_at)
       VALUES($1,$2,$3,$4,'good','flip',1,2,1,$5)`,
      [randomUUID(), cardId, enrollmentId, student.id, new Date(reviewedAtIso)],
    );
  }

  // Direct SQL repository check via least-privilege runtime role: zero pre-window or future rows returned
  const sqlRows = await harness.db.transaction((tx) =>
    harness.practiceRepo.listEnrollmentDailyActivityCounts(
      tx,
      enrollmentId,
      student.id,
      heatmapWindow.sinceIso,
      heatmapWindow.untilExclusiveIso,
    ),
  );
  assert.deepEqual(sqlRows, [
    { date_key: '2026-03-23', activity_count: 1 },
    { date_key: '2026-11-23', activity_count: 1 },
    { date_key: '2026-11-24', activity_count: 5 },
  ]);

  // End-to-end service summary matches SQL aggregation identically across 252 days
  const summary = await harness.practiceService.getStudySummary(student, enrollmentId);
  studySummaryOutput.parse(summary);
  assert.equal(summary.activity_heatmap?.length, 252);
  const byDate = new Map(summary.activity_heatmap?.map((d) => [d.date, d.activity_count]));
  assert.equal(byDate.get('2026-03-23'), 1);
  assert.equal(byDate.get('2026-11-23'), 1);
  assert.equal(byDate.get('2026-11-24'), 5);
  assert.equal(byDate.get('2026-11-25'), 0);
  assert.equal(
    summary.activity_heatmap?.reduce((sum, d) => sum + d.activity_count, 0),
    7,
  );
});
