import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import { z } from 'zod';
import { AiService } from '../../apps/api/src/modules/ai/application/ai.service';
import { AiWorkerService } from '../../apps/api/src/modules/ai/application/ai-worker.service';
import { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { AiRepository } from '../../apps/api/src/modules/ai/infrastructure/ai.repository';
import { AiController } from '../../apps/api/src/modules/ai/presentation/ai.controller';
import { AssessmentsService } from '../../apps/api/src/modules/learning/application/assessments.service';
import { AssignmentsService } from '../../apps/api/src/modules/learning/application/assignments.service';
import { PlansService } from '../../apps/api/src/modules/learning/application/plans.service';
import { StageProgressService } from '../../apps/api/src/modules/learning/application/stage-progress.service';
import { AssessmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assessments.repository';
import { AssignmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assignments.repository';
import { PlansRepository } from '../../apps/api/src/modules/learning/infrastructure/plans.repository';
import { RubricsRepository } from '../../apps/api/src/modules/learning/infrastructure/rubrics.repository';
import { StageProgressRepository } from '../../apps/api/src/modules/learning/infrastructure/stage-progress.repository';
import { SubmissionCyclesRepository } from '../../apps/api/src/modules/learning/infrastructure/submission-cycles.repository';
import type { Actor, Role } from '../../apps/api/src/shared/authorization/actor';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Database } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';

class TestClock extends Clock {
  instant = new Date('2026-10-24T00:00:00Z');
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
    APP_ORIGIN: 'https://ai-integration.example.invalid',
    CSRF_SECRET: randomUUID() + randomUUID(),
    ...envOverrides,
  });

  const db = new Database(config);
  const fixtures = new Pool({ connectionString: migrator, max: 4 });
  const pagination = new Pagination(config);
  const idem = new Idempotency(db);
  const aiRepo = new AiRepository();
  const providers = new AiProviderRegistry(config, fetchImpl);
  const worker = new AiWorkerService(db, aiRepo, providers);
  const aiService = new AiService(db, config, clock, pagination, idem, aiRepo, providers, worker);
  const aiController = new AiController(aiService);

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
  const stageProgress = new StageProgressService(db, clock, plansRepo, stageProgressRepo);
  const assignments = new AssignmentsService(
    db,
    clock,
    new AssignmentsRepository(),
    pagination,
    new SubmissionCyclesRepository(),
  );

  async function createActor(role: Role, displayName = `Fixture ${role}`): Promise<Actor> {
    const id = randomUUID();
    const email = `ai-${role}-${id}@example.invalid`;
    await fixtures.query(
      'INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)',
      [id, email, 'integration-hash', displayName],
    );
    await fixtures.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [id, role]);
    if (role === 'student') {
      await fixtures.query(
        'INSERT INTO student_profiles(user_id,contact,target_description) VALUES($1,$2,$3)',
        [id, '0909888777', 'Đạt IELTS Writing 7.0 để du học.'],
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

  async function seedEnrollment(mentorId: string, studentId: string) {
    const courseId = randomUUID();
    const enrollmentId = randomUUID();
    await fixtures.query(
      'INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,8,3600000)',
      [courseId, `AI-${courseId.slice(0, 8)}`, 'IELTS Writing Intensive'],
    );
    await fixtures.query(
      'INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,$5,8,3600000)',
      [enrollmentId, studentId, mentorId, courseId, 'IELTS Writing Intensive'],
    );
    return enrollmentId;
  }

  async function waitForJobTerminal(actor: Actor, jobId: string) {
    for (let i = 0; i < 60; i++) {
      const current = await aiService.getJob(actor, jobId);
      if (current.status !== 'queued' && current.status !== 'running') {
        return current;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for job ${jobId}`);
  }

  return {
    clock,
    config,
    db,
    fixtures,
    aiRepo,
    worker,
    aiService,
    aiController,
    plans,
    assessments,
    stageProgress,
    assignments,
    createActor,
    seedEnrollment,
    waitForJobTerminal,
    async close() {
      await worker.onModuleDestroy();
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
  harness = createHarness({ AI_EXECUTION_MODE: 'fixture' });
});

after(async () => {
  if (harness) await harness.close();
});

test('AI workflows enforce RBAC, privacy minimization, idempotency, Task 1 chart_context, stale detection, and 0012 review snapshot', async () => {
  const admin = await harness.createActor('admin');
  const mentor = await harness.createActor('teacher', 'Mentor Lan');
  const coTeacher = await harness.createActor('teacher', 'CoTeacher Binh');
  const outsiderTeacher = await harness.createActor('teacher', 'Outsider Nam');
  const student = await harness.createActor('student', 'Student Ha');

  const enrollmentId = await harness.seedEnrollment(mentor.id, student.id);

  // Insert sensitive billing records to ensure AI never includes or leaks them
  await harness.fixtures.query(
    `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at)
     VALUES($1,$2,3600000,8,'bank_transfer',$3,'confirmed',$4,CURRENT_TIMESTAMP)`,
    [randomUUID(), enrollmentId, `PAY-${randomUUID()}`, admin.id],
  );
  await harness.fixtures.query(
    `INSERT INTO payment_orders(id,enrollment_id,created_by,provider,order_code,bank_bin,account_number,account_name,amount_vnd,credit_units,status,expires_at)
     VALUES($1,$2,$3,'vietqr_sandbox',$4,'970422','0000123456789','FLUENTDUO',3600000,8,'pending',CURRENT_TIMESTAMP + INTERVAL '1 hour')`,
    [
      randomUUID(),
      enrollmentId,
      admin.id,
      `FD${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`,
    ],
  );

  // Create & publish a learning plan
  const draftPlan = await harness.plans.create(mentor, enrollmentId, {
    goal: 'Improve IELTS Writing Task 1 & Task 2 coherence',
    items: [
      {
        skill: 'writing',
        objective: 'Write clear Task 1 trend overviews with accurate data comparisons',
        target_score: 7.0,
        target_date: '2026-12-15',
      },
      {
        skill: 'speaking',
        objective: 'Develop Part 3 extended explanations',
        target_score: 7.0,
        target_date: '2026-12-20',
      },
    ],
    base_plan_id: null,
    base_version: 0,
  });
  const planId = draftPlan.id;
  const planItemId = draftPlan.items[0]?.id;
  assert.ok(planItemId);
  await harness.plans.publish(mentor, planId, { version: 1 }, randomUUID());

  // RBAC: students receive 403 FORBIDDEN; outsider teachers receive 404 NOT_FOUND
  await assert.rejects(
    harness.aiService.createJob(
      student,
      { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId },
      randomUUID(),
    ),
    errCode('FORBIDDEN'),
  );
  await assert.rejects(
    harness.aiService.listJobs(student, { enrollment_id: enrollmentId, limit: 20 }),
    errCode('FORBIDDEN'),
  );
  await assert.rejects(
    harness.aiService.createJob(
      outsiderTeacher,
      { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId },
      randomUUID(),
    ),
    errCode('NOT_FOUND'),
  );

  // Missing Idempotency-Key -> 422 IDEMPOTENCY_KEY_REQUIRED
  await assert.rejects(
    harness.aiService.createJob(
      mentor,
      { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId },
      undefined,
    ),
    errCode('IDEMPOTENCY_KEY_REQUIRED'),
  );

  // Create assignment_suggestion job + idempotent replay
  const idemKey = randomUUID();
  const createdAssignJob = await harness.aiService.createJob(
    mentor,
    {
      task_kind: 'assignment_suggestion',
      enrollment_id: enrollmentId,
      focus_skill: 'writing',
    },
    idemKey,
  );
  assert.equal(createdAssignJob.status, 201);
  const assignJobId = createdAssignJob.body.id;

  const replayAssignJob = await harness.aiService.createJob(
    mentor,
    {
      task_kind: 'assignment_suggestion',
      enrollment_id: enrollmentId,
      focus_skill: 'writing',
    },
    idemKey,
  );
  assert.equal(replayAssignJob.body.id, assignJobId);

  // Privacy check on persisted input_payload
  const serializedInput = JSON.stringify(createdAssignJob.body.input_payload);
  for (const forbidden of [
    student.email,
    mentor.email,
    '0909888777',
    '3600000',
    'agreed_price_vnd',
    'payment_records',
    'payment_orders',
  ]) {
    assert.equal(serializedInput.includes(forbidden), false, `Input payload leaked ${forbidden}`);
  }

  const finishedAssignJob = await harness.waitForJobTerminal(mentor, assignJobId);
  assert.equal(finishedAssignJob.status, 'succeeded');
  assert.equal(finishedAssignJob.output_payload?.task_kind, 'assignment_suggestion');

  // Student CANNOT read succeeded AI job by ID; Admin CAN read it
  await assert.rejects(harness.aiService.getJob(student, assignJobId), errCode('FORBIDDEN'));
  assert.equal((await harness.aiService.getJob(admin, assignJobId)).id, assignJobId);

  // Approve assignment_suggestion with edits -> creates real assignment + goal link
  const assignDecision = await harness.aiService.decideJob(
    mentor,
    assignJobId,
    {
      decision: 'accepted_with_edits',
      reason: 'Tailored prompt and deadline.',
      assignment_edits: {
        title: 'Task 1 Energy Bar Chart Overview',
        instructions: 'Summarize the bar chart comparing energy sources in 2010 and 2020.',
        due_at: '2026-11-05T10:00:00Z',
        linked_goal_item_ids: [planItemId],
      },
    },
    randomUUID(),
  );
  const createdAssignmentId = z
    .object({ target_entity_id: z.uuid() })
    .parse(assignDecision.body).target_entity_id;

  // Duplicate decision rejected with 409 AI_DECISION_ALREADY_RECORDED
  await assert.rejects(
    harness.aiService.decideJob(
      mentor,
      assignJobId,
      { decision: 'rejected', reason: 'Duplicate attempt' },
      randomUUID(),
    ),
    errCode('AI_DECISION_ALREADY_RECORDED'),
  );

  // Student submits essay
  const essay =
    'Overall, renewable energy usage increased substantially between 2010 and 2020. ' +
    'Specifically, solar power climbed from 10% to 35% while coal declined steadily.';
  const submission = await harness.assignments.submit(student, createdAssignmentId, {
    answer_text: essay,
    answer_url: null,
    version: 0,
  });

  // IELTS Task 1 WITHOUT chart_context throws INSUFFICIENT_TASK_CONTEXT
  await assert.rejects(
    harness.aiService.createJob(
      mentor,
      {
        task_kind: 'writing_review',
        assignment_id: createdAssignmentId,
        rubric_version: 'ielts-academic-v1',
        writing_task_type: 'ielts_writing_task1',
      },
      randomUUID(),
    ),
    errCode('INSUFFICIENT_TASK_CONTEXT'),
  );

  // IELTS Task 1 WITH chart_context succeeds with verbatim quotes + band_score
  const reviewJobRes = await harness.aiService.createJob(
    mentor,
    {
      task_kind: 'writing_review',
      assignment_id: createdAssignmentId,
      rubric_version: 'ielts-academic-v1',
      writing_task_type: 'ielts_writing_task1',
      chart_context: 'Bar chart comparing solar (10%->35%) and coal (50%->20%) from 2010 to 2020.',
    },
    randomUUID(),
  );
  assert.equal(reviewJobRes.status, 201);
  const finishedReviewJob = await harness.waitForJobTerminal(mentor, reviewJobRes.body.id);
  assert.equal(finishedReviewJob.status, 'succeeded');
  assert.equal(finishedReviewJob.output_payload?.task_kind, 'writing_review');
  assert.ok(finishedReviewJob.output_payload.band_score !== null);
  for (const cs of finishedReviewJob.output_payload.criterion_scores) {
    assert.ok(essay.includes(cs.evidence_quote));
  }

  // Approve writing_review -> updates submissions & triggers 0012 submission_attempt_reviews snapshot
  await harness.aiService.decideJob(
    mentor,
    reviewJobRes.body.id,
    { decision: 'accepted', reason: '' },
    randomUUID(),
  );
  const snapshots = await harness.fixtures.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
     FROM submission_attempt_reviews r
     JOIN submission_attempts a ON a.id=r.attempt_id
     WHERE a.submission_id=$1`,
    [submission.body.id],
  );
  assert.equal(snapshots.rows[0]?.count, '1');

  // Plan adaptation suggestion -> creates DRAFT only (never auto-publishes!)
  const planJobRes = await harness.aiService.createJob(
    mentor,
    {
      task_kind: 'plan_adaptation_suggestion',
      enrollment_id: enrollmentId,
      plan_id: planId,
    },
    randomUUID(),
  );
  const finishedPlanJob = await harness.waitForJobTerminal(mentor, planJobRes.body.id);
  assert.equal(finishedPlanJob.status, 'succeeded');

  const planDecisionRes = await harness.aiService.decideJob(
    mentor,
    planJobRes.body.id,
    { decision: 'accepted', reason: '' },
    randomUUID(),
  );
  const createdPlan = z
    .object({
      created_plan: z.object({ id: z.uuid(), status: z.literal('draft'), revision: z.literal(2) }),
    })
    .parse(planDecisionRes.body).created_plan;
  assert.equal(createdPlan.status, 'draft');

  // Student still sees ONLY published revision 1
  const studentVisiblePlans = await harness.plans.list(student, enrollmentId);
  assert.deepEqual(
    studentVisiblePlans.items.map((p) => p.id),
    [planId],
  );

  // Co-teacher (assignment teacher, NOT mentor) authorization & stale detection
  const coAssignId = randomUUID();
  const coSubId = randomUUID();
  await harness.fixtures.query(
    `INSERT INTO assignments(id,enrollment_id,teacher_id,title,instructions,due_at,created_at)
     VALUES($1,$2,$3,'Co-teacher opinion essay','Explain one benefit of remote work.','2026-11-06T10:00:00Z','2026-10-24T00:00:00Z')`,
    [coAssignId, enrollmentId, coTeacher.id],
  );
  await harness.fixtures.query(
    `INSERT INTO submissions(id,assignment_id,answer_text,submitted_at)
     VALUES($1,$2,'Remote work reduces commuting stress and saves daily travel time for employees.','2026-10-24T01:00:00Z')`,
    [coSubId, coAssignId],
  );

  // Co-teacher blocked from assignment_suggestion / plan_adaptation_suggestion
  await assert.rejects(
    harness.aiService.createJob(
      coTeacher,
      { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId },
      randomUUID(),
    ),
    errCode('NOT_FOUND'),
  );

  // Co-teacher allowed on own assignment writing_review
  const coReviewJob = await harness.aiService.createJob(
    coTeacher,
    {
      task_kind: 'writing_review',
      assignment_id: coAssignId,
      rubric_version: 'general-comm-v1',
      writing_task_type: 'general_writing',
    },
    randomUUID(),
  );
  assert.equal(
    (await harness.waitForJobTerminal(coTeacher, coReviewJob.body.id)).status,
    'succeeded',
  );

  // Co-teacher list sees ONLY own writing_review
  const coList = await harness.aiService.listJobs(coTeacher, {
    enrollment_id: enrollmentId,
    limit: 20,
  });
  assert.deepEqual(
    coList.items.map((item) => item.id),
    [coReviewJob.body.id],
  );

  // Source drift: manual review updates submission -> AI decision returns 409 STALE_AI_SOURCE and persists status='stale'
  await harness.assignments.review(coTeacher, coSubId, {
    score: 82,
    feedback: 'Manual review before AI decision.',
    version: 1,
  });
  await assert.rejects(
    harness.aiService.decideJob(
      coTeacher,
      coReviewJob.body.id,
      { decision: 'accepted', reason: '' },
      randomUUID(),
    ),
    errCode('STALE_AI_SOURCE'),
  );
  assert.equal((await harness.aiService.getJob(coTeacher, coReviewJob.body.id)).status, 'stale');

  // Active dedupe (23505) returns existing active job (200) for same requester,
  // and throws 409 AI_JOB_ALREADY_ACTIVE when a different teacher targets the same active context
  const coAssign2Id = randomUUID();
  const coSub2Id = randomUUID();
  await harness.fixtures.query(
    `INSERT INTO assignments(id,enrollment_id,teacher_id,title,instructions,due_at,created_at)
     VALUES($1,$2,$3,'Second co-teacher essay','Write about teamwork in modern offices.','2026-11-07T10:00:00Z','2026-10-24T00:00:00Z')`,
    [coAssign2Id, enrollmentId, coTeacher.id],
  );
  await harness.fixtures.query(
    `INSERT INTO submissions(id,assignment_id,answer_text,submitted_at)
     VALUES($1,$2,'Teamwork helps groups divide complex tasks and learn from diverse perspectives.','2026-10-24T01:00:00Z')`,
    [coSub2Id, coAssign2Id],
  );
  // Hold worker enqueue briefly so both concurrent callers observe the in-flight active job deterministically
  const origEnqueue = harness.worker.enqueue.bind(harness.worker);
  const heldIds: string[] = [];
  harness.worker.enqueue = (id: string) => {
    heldIds.push(id);
  };
  let firstDedupeId = '';
  try {
    const firstCreate = await harness.aiService.createJob(
      coTeacher,
      {
        task_kind: 'writing_review',
        assignment_id: coAssign2Id,
        rubric_version: 'general-comm-v1',
        writing_task_type: 'general_writing',
      },
      randomUUID(),
    );
    assert.equal(firstCreate.status, 201);
    firstDedupeId = firstCreate.body.id;

    // Direct 23505 savepoint conflict verification on ai_jobs_active_dedupe_idx
    const conflictResult = await harness.db.transaction((tx) =>
      harness.aiRepo.insertOrGetActiveJob(tx, {
        id: randomUUID(),
        enrollment_id: enrollmentId,
        requested_by: coTeacher.id,
        task_kind: 'writing_review',
        context_hash: firstCreate.body.context_hash,
        provider: firstCreate.body.provider,
        model: firstCreate.body.model,
        input_payload: firstCreate.body.input_payload,
      }),
    );
    assert.equal(conflictResult.created, false);
    assert.equal(conflictResult.job.id, firstDedupeId);

    // Same requester gets existing active job (200)
    const sameRequester = await harness.aiService.createJob(
      coTeacher,
      {
        task_kind: 'writing_review',
        assignment_id: coAssign2Id,
        rubric_version: 'general-comm-v1',
        writing_task_type: 'general_writing',
      },
      randomUUID(),
    );
    assert.equal(sameRequester.status, 200);
    assert.equal(sameRequester.body.id, firstDedupeId);

    // Different authorized teacher gets 409 AI_JOB_ALREADY_ACTIVE
    await assert.rejects(
      harness.aiService.createJob(
        mentor,
        {
          task_kind: 'writing_review',
          assignment_id: coAssign2Id,
          rubric_version: 'general-comm-v1',
          writing_task_type: 'general_writing',
        },
        randomUUID(),
      ),
      errCode('AI_JOB_ALREADY_ACTIVE'),
    );
  } finally {
    harness.worker.enqueue = origEnqueue;
    for (const id of heldIds) origEnqueue(id);
  }
  assert.equal((await harness.waitForJobTerminal(coTeacher, firstDedupeId)).status, 'succeeded');

  // Rejection decision records reason cleanly in ai_proposal_decisions
  const rejectDecision = await harness.aiService.decideJob(
    coTeacher,
    firstDedupeId,
    { decision: 'rejected', reason: 'Teacher prefers manual grading on this essay.' },
    randomUUID(),
  );
  assert.equal(
    z
      .object({ decision: z.object({ decision: z.string(), reason: z.string() }) })
      .parse(rejectDecision.body).decision.decision,
    'rejected',
  );

  // Insert an interrupted 'running' job directly and verify worker recovery completes it
  const recoveryId = randomUUID();
  await harness.fixtures.query(
    `INSERT INTO ai_jobs(id,enrollment_id,requested_by,task_kind,context_hash,status,provider,model,input_payload,attempt_count,started_at)
     VALUES($1,$2,$3,'assignment_suggestion',$4,'running','deterministic_fixture','fluentduo-fixture-v1',$5::jsonb,1,CURRENT_TIMESTAMP)`,
    [
      recoveryId,
      enrollmentId,
      mentor.id,
      `recover-${randomUUID()}`,
      JSON.stringify(createdAssignJob.body.input_payload),
    ],
  );
  const recovered = await harness.worker.recoverPendingJobs();
  assert.ok(recovered >= 1);
  assert.equal((await harness.waitForJobTerminal(mentor, recoveryId)).status, 'succeeded');

  // Verify controller delegation works cleanly too
  const controllerList = await harness.aiController.list(
    { actor: mentor } as Parameters<typeof harness.aiController.list>[0],
    { enrollment_id: enrollmentId, limit: 20 },
  );
  assert.ok(controllerList.items.length >= 3);
});

test('daily quota (429), disabled mode (503), and live mode fail-closed (no fixture fallback)', async () => {
  // 1. Daily quota enforcement
  const quotaHarness = createHarness({ AI_EXECUTION_MODE: 'fixture', AI_DAILY_USER_LIMIT: '1' });
  try {
    const mentor = await quotaHarness.createActor('teacher');
    const student = await quotaHarness.createActor('student');
    const enrollmentId = await quotaHarness.seedEnrollment(mentor.id, student.id);

    const first = await quotaHarness.aiService.createJob(
      mentor,
      { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId, focus_skill: 'reading' },
      randomUUID(),
    );
    assert.equal(first.status, 201);
    await quotaHarness.waitForJobTerminal(mentor, first.body.id);

    await assert.rejects(
      quotaHarness.aiService.createJob(
        mentor,
        { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId, focus_skill: 'writing' },
        randomUUID(),
      ),
      errCode('AI_QUOTA_EXCEEDED'),
    );
  } finally {
    await quotaHarness.close();
  }

  // 2. Disabled mode rejects POST with 503 AI_DISABLED while GET reports disabled cleanly
  const disabledHarness = createHarness({ AI_ENABLED: 'false', AI_EXECUTION_MODE: 'disabled' });
  try {
    const mentor = await disabledHarness.createActor('teacher');
    const student = await disabledHarness.createActor('student');
    const enrollmentId = await disabledHarness.seedEnrollment(mentor.id, student.id);

    const list = await disabledHarness.aiService.listJobs(mentor, {
      enrollment_id: enrollmentId,
      limit: 20,
    });
    assert.equal(list.ai_enabled, false);
    assert.equal(list.execution_mode, 'disabled');

    await assert.rejects(
      disabledHarness.aiService.createJob(
        mentor,
        { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId },
        randomUUID(),
      ),
      errCode('AI_DISABLED'),
    );
  } finally {
    await disabledHarness.close();
  }

  // 3. Live mode fail-closed: upstream 503 marks job 'failed' ('AI_PROVIDER_ERROR'), NEVER falls back to fixture!
  const failingFetch: typeof fetch = async () =>
    new Response(JSON.stringify({ error: 'upstream outage' }), { status: 503 });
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
    const enrollmentId = await liveFailHarness.seedEnrollment(mentor.id, student.id);

    const created = await liveFailHarness.aiService.createJob(
      mentor,
      { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId },
      randomUUID(),
    );
    assert.equal(created.status, 201);
    const finished = await liveFailHarness.waitForJobTerminal(mentor, created.body.id);
    assert.equal(finished.status, 'failed');
    assert.equal(finished.error_code, 'AI_PROVIDER_ERROR');
    assert.equal(finished.output_payload, null);
  } finally {
    await liveFailHarness.close();
  }
});

test('AI plan_adaptation_suggestion scales within IELTS rubric bounds and rejects out-of-scale plan_edits', async () => {
  const mentor = await harness.createActor('teacher', 'IELTS Mentor');
  const student = await harness.createActor('student', 'IELTS Student');
  const enrollmentId = await harness.seedEnrollment(mentor.id, student.id);

  const criteriaRows = await harness.fixtures.query<{
    id: string;
    skill: string;
    task_code: string;
  }>(
    `SELECT id, skill, task_code
     FROM rubric_criteria
     WHERE rubric_version = 'ielts-academic-v1'
       AND task_code <> 'ielts_writing_task1'
     ORDER BY display_order`,
  );
  const assessment = await harness.assessments.create(mentor, {
    enrollment_id: enrollmentId,
    rubric_version: 'ielts-academic-v1',
    scores: [],
    criterion_scores: criteriaRows.rows.map((c) => ({
      criterion_id: c.id,
      score: 6.5,
      rationale: 'Meets IELTS band 6.5 baseline',
    })),
    comment: 'Baseline IELTS assessment',
  });
  await harness.assessments.publish(
    mentor,
    assessment.id,
    { version: assessment.version },
    randomUUID(),
  );

  const plan = await harness.plans.create(mentor, enrollmentId, {
    goal: 'Reach IELTS Writing 7.0 & Speaking 9.0',
    items: [
      {
        skill: 'writing',
        objective: 'Task 2 argumentation',
        target_score: 7.0,
        target_date: '2026-12-01',
        goal_requirement: null,
      },
      {
        skill: 'speaking',
        objective: 'Part 3 fluency',
        target_score: 9.0,
        target_date: '2026-12-10',
        goal_requirement: null,
      },
    ],
    base_plan_id: null,
    base_version: 0,
  });
  await harness.plans.publish(mentor, plan.id, { version: plan.version }, randomUUID());

  for (const item of plan.items) {
    await harness.stageProgress.put(mentor, plan.id, item.id, {
      status: 'completed',
      reason: 'Completed stage',
      version: 0,
    });
  }

  const createdJob = await harness.aiService.createJob(
    mentor,
    {
      task_kind: 'plan_adaptation_suggestion',
      enrollment_id: enrollmentId,
      plan_id: plan.id,
    },
    randomUUID(),
  );
  const finishedJob = await harness.waitForJobTerminal(mentor, createdJob.body.id);
  assert.equal(finishedJob.status, 'succeeded');

  const proposal = z
    .object({
      task_kind: z.literal('plan_adaptation_suggestion'),
      items: z.array(
        z.object({
          source_item_id: z.string().nullable(),
          skill: z.enum(['listening', 'speaking', 'reading', 'writing']),
          objective: z.string(),
          target_score: z.number().nullable(),
          target_date: z.string().nullable(),
          goal_requirement: z
            .object({
              min_evidence_count: z.number(),
              required_attainment: z.enum(['with_support', 'independent']),
            })
            .nullable()
            .optional(),
          change_reason: z.string(),
        }),
      ),
    })
    .parse(finishedJob.output_payload);
  assert.deepEqual(
    proposal.items.map((item) => item.target_score),
    [7.5, 9],
  );

  // Reject out-of-scale or invalid-step edits on IELTS enrollment
  await assert.rejects(
    harness.aiService.decideJob(
      mentor,
      createdJob.body.id,
      {
        decision: 'accepted_with_edits',
        reason: 'Invalid IELTS score test',
        plan_edits: {
          goal: 'Reach IELTS 75',
          items: [
            {
              source_item_id: null,
              skill: 'writing',
              objective: 'Invalid scale score',
              target_score: 75,
              target_date: '2026-12-20',
              goal_requirement: null,
            },
          ],
        },
      },
      randomUUID(),
    ),
    errCode('INVALID_TARGET_SCORE'),
  );

  await assert.rejects(
    harness.aiService.decideJob(
      mentor,
      createdJob.body.id,
      {
        decision: 'accepted_with_edits',
        reason: 'Invalid IELTS step test',
        plan_edits: {
          goal: 'Reach IELTS 6.3',
          items: [
            {
              source_item_id: null,
              skill: 'writing',
              objective: 'Invalid half-band step',
              target_score: 6.3,
              target_date: '2026-12-20',
              goal_requirement: null,
            },
          ],
        },
      },
      randomUUID(),
    ),
    errCode('INVALID_TARGET_SCORE'),
  );

  // Accept AI proposal -> draft created -> editable with PlansService.edit without scale errors
  const decision = await harness.aiService.decideJob(
    mentor,
    createdJob.body.id,
    { decision: 'accepted', reason: 'Approve IELTS next stage' },
    randomUUID(),
  );
  const createdPlanId = z.object({ created_plan: z.object({ id: z.uuid() }) }).parse(decision.body)
    .created_plan.id;

  const listAfter = await harness.plans.list(mentor, enrollmentId);
  const draft = listAfter.items.find((p) => p.id === createdPlanId);
  assert.ok(draft && draft.status === 'draft');

  const edited = await harness.plans.edit(mentor, draft.id, {
    version: draft.version,
    goal: 'IELTS next stage refined',
    items: draft.items.map((it) => ({
      skill: it.skill,
      objective: it.objective,
      target_score: it.target_score,
      target_date: it.target_date,
      goal_requirement: it.goal_requirement,
    })),
  });
  assert.equal(edited.goal, 'IELTS next stage refined');
  assert.deepEqual(
    edited.items.map((it) => it.target_score),
    [7.5, 9],
  );
});

test('AI writing_review rejects non-writing focus_skill assignments (speaking/listening/reading) while homework HTTPS answer_url persists', async () => {
  const mentor = await harness.createActor('teacher', 'Mentor SpeakingGuard');
  const student = await harness.createActor('student', 'Student SpeakingGuard');
  const enrollmentId = await harness.seedEnrollment(mentor.id, student.id);

  // Create Speaking assignment + submit with HTTPS answer_url (e.g. external recording link)
  const speakingAssignment = await harness.assignments.create(mentor, {
    enrollment_id: enrollmentId,
    focus_skill: 'speaking',
    title: 'IELTS Speaking Part 2 Voice Recording',
    instructions: 'Record a 2-minute cue card response and paste your link.',
    due_at: '2026-11-15T10:00:00Z',
  });
  const sub = await harness.assignments.submit(student, speakingAssignment.id, {
    answer_text: 'Attached is my 2-minute cue card recording on workplace collaboration.',
    answer_url: 'https://recordings.example.invalid/speaking-attempt-1',
    version: 0,
  });
  assert.equal(sub.body.answer_url, 'https://recordings.example.invalid/speaking-attempt-1');

  // AI writing_review MUST reject speaking/listening/reading assignments with 422 INVALID_RUBRIC_TASK_COMBINATION
  await assert.rejects(
    harness.aiService.createJob(
      mentor,
      {
        task_kind: 'writing_review',
        assignment_id: speakingAssignment.id,
        rubric_version: 'general-comm-v1',
        writing_task_type: 'general_writing',
      },
      randomUUID(),
    ),
    errCode('INVALID_RUBRIC_TASK_COMBINATION'),
  );

  // Assignment with NULL stored focus_skill and a single linked speaking goal MUST also be rejected
  const planDraft = await harness.plans.create(mentor, enrollmentId, {
    goal: 'Speaking Fluency Milestone',
    items: [
      {
        skill: 'speaking',
        objective: 'Deliver coherent 2-minute Part 2 responses',
        target_score: null,
        target_date: null,
        goal_requirement: null,
      },
    ],
    base_plan_id: null,
    base_version: 0,
  });
  await harness.plans.publish(mentor, planDraft.id, { version: planDraft.version }, randomUUID());
  const speakingGoalItemId = planDraft.items[0]?.id;
  assert.ok(speakingGoalItemId);
  const inferredSpeakingAssignment = await harness.assignments.create(mentor, {
    enrollment_id: enrollmentId,
    focus_skill: null,
    title: 'Goal-Linked Speaking Homework',
    instructions: 'Record a response aligned to your speaking plan item.',
    due_at: '2026-11-15T10:00:00Z',
  });
  await harness.fixtures.query(
    'INSERT INTO assignment_learning_goals(assignment_id,item_id) VALUES($1,$2)',
    [inferredSpeakingAssignment.id, speakingGoalItemId],
  );
  await harness.assignments.submit(student, inferredSpeakingAssignment.id, {
    answer_text: 'Submitted my goal-linked speaking recording transcript.',
    answer_url: null,
    version: 0,
  });
  await assert.rejects(
    harness.aiService.createJob(
      mentor,
      {
        task_kind: 'writing_review',
        assignment_id: inferredSpeakingAssignment.id,
        rubric_version: 'general-comm-v1',
        writing_task_type: 'general_writing',
      },
      randomUUID(),
    ),
    errCode('INVALID_RUBRIC_TASK_COMBINATION'),
  );

  // General (focus_skill = null, no single non-writing linked goal) and explicit writing assignments remain allowed
  const writingAssignment = await harness.assignments.create(mentor, {
    enrollment_id: enrollmentId,
    focus_skill: 'writing',
    title: 'General Email Writing',
    instructions: 'Write a short follow-up email to a project partner.',
    due_at: '2026-11-15T10:00:00Z',
  });
  await harness.assignments.submit(student, writingAssignment.id, {
    answer_text:
      'Thank you for the productive meeting today. I have attached the updated schedule for next week.',
    answer_url: null,
    version: 0,
  });
  const okJob = await harness.aiService.createJob(
    mentor,
    {
      task_kind: 'writing_review',
      assignment_id: writingAssignment.id,
      rubric_version: 'general-comm-v1',
      writing_task_type: 'general_writing',
    },
    randomUUID(),
  );
  assert.equal(okJob.status, 201);
});

test('SEC-009: POST /ai-jobs hides cross-enrollment assignment existence behind 404 before checking assignment linkage', async () => {
  const mentorA = await harness.createActor('teacher', 'Mentor A');
  const mentorB = await harness.createActor('teacher', 'Mentor B');
  const studentA = await harness.createActor('student', 'Student A');
  const studentB = await harness.createActor('student', 'Student B');

  const enrollmentA = await harness.seedEnrollment(mentorA.id, studentA.id);
  const enrollmentB = await harness.seedEnrollment(mentorB.id, studentB.id);

  const assignmentA = await harness.assignments.create(mentorA, {
    enrollment_id: enrollmentA,
    title: 'Private Task A',
    instructions: 'Write an essay on climate policy.',
    due_at: '2026-12-15T12:00:00Z',
  });

  // Mentor B trying Mentor A's enrollment_id + Mentor A's assignment_id -> 404 NOT_FOUND
  await assert.rejects(
    harness.aiService.createJob(
      mentorB,
      {
        task_kind: 'writing_review',
        enrollment_id: enrollmentA,
        assignment_id: assignmentA.id,
        writing_task_type: 'ielts_writing_task2',
      },
      randomUUID(),
    ),
    (err: unknown) => err instanceof AppError && err.status === 404 && err.code === 'NOT_FOUND',
  );

  // Mentor B trying their own enrollment_id + Mentor A's assignment_id -> 404 NOT_FOUND (never 422 oracle)
  await assert.rejects(
    harness.aiService.createJob(
      mentorB,
      {
        task_kind: 'writing_review',
        enrollment_id: enrollmentB,
        assignment_id: assignmentA.id,
        writing_task_type: 'ielts_writing_task2',
      },
      randomUUID(),
    ),
    (err: unknown) => err instanceof AppError && err.status === 404 && err.code === 'NOT_FOUND',
  );
});
