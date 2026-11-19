import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { DatabaseError, Pool } from 'pg';
import { AiPracticeService } from '../../apps/api/src/modules/ai/application/ai-practice.service';
import { AiPracticeWorkerService } from '../../apps/api/src/modules/ai/application/ai-practice-worker.service';
import { AiService } from '../../apps/api/src/modules/ai/application/ai.service';
import { AiWorkerService } from '../../apps/api/src/modules/ai/application/ai-worker.service';
import { AiPracticeRepository } from '../../apps/api/src/modules/ai/infrastructure/ai-practice.repository';
import { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { AiRepository } from '../../apps/api/src/modules/ai/infrastructure/ai.repository';
import { PaymentOrdersRepository } from '../../apps/api/src/modules/billing/payment-orders.repository';
import { PaymentOrdersService } from '../../apps/api/src/modules/billing/payment-orders.service';
import { RefundsRepository } from '../../apps/api/src/modules/billing/refunds.repository';
import { RefundsService } from '../../apps/api/src/modules/billing/refunds.service';
import { AssessmentsService } from '../../apps/api/src/modules/learning/application/assessments.service';
import { PlansService } from '../../apps/api/src/modules/learning/application/plans.service';
import { AssessmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assessments.repository';
import { PlansRepository } from '../../apps/api/src/modules/learning/infrastructure/plans.repository';
import { RubricsRepository } from '../../apps/api/src/modules/learning/infrastructure/rubrics.repository';
import { StageProgressRepository } from '../../apps/api/src/modules/learning/infrastructure/stage-progress.repository';
import type { Actor, Role } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Database } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';

class TestClock extends Clock {
  instant = new Date('2026-11-19T12:00:00Z');
  override now(): Date {
    return new Date(this.instant);
  }
}

const pgCode = (code: string) => (error: unknown) =>
  error instanceof DatabaseError && error.code === code;

const errCode = (code: string) => (error: unknown) =>
  error instanceof AppError && error.code === code;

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
    APP_ORIGIN: 'https://invariants-test.example.invalid',
    CSRF_SECRET: randomUUID() + randomUUID(),
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
    ...envOverrides,
  });

  const db = new Database(config);
  const fixtures = new Pool({ connectionString: migrator, max: 4 });
  const pagination = new Pagination(config);
  const idem = new Idempotency(db);
  const aiRepo = new AiRepository();
  const practiceRepo = new AiPracticeRepository();
  const providers = new AiProviderRegistry(config, fetchImpl);
  const aiWorker = new AiWorkerService(db, aiRepo, providers);
  const aiService = new AiService(db, config, clock, pagination, idem, aiRepo, providers, aiWorker);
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
  const assessmentsRepo = new AssessmentsRepository();
  const rubricsRepo = new RubricsRepository();
  const plansRepo = new PlansRepository();
  const stageProgressRepo = new StageProgressRepository();
  const assessments = new AssessmentsService(
    db,
    clock,
    assessmentsRepo,
    idem,
    pagination,
    rubricsRepo,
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
  const paymentOrders = new PaymentOrdersService(
    db,
    pagination,
    idem,
    clock,
    config,
    new PaymentOrdersRepository(),
  );
  const refunds = new RefundsService(db, pagination, idem, clock, new RefundsRepository());

  async function createActor(role: Role, displayName = `Inv ${role}`): Promise<Actor> {
    const id = randomUUID();
    const email = `inv-${role}-${id}@example.invalid`;
    await fixtures.query(
      'INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)',
      [id, email, 'integration-hash', displayName],
    );
    await fixtures.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [id, role]);
    if (role === 'student') {
      await fixtures.query(
        'INSERT INTO student_profiles(user_id,contact,target_description) VALUES($1,$2,$3)',
        [id, '0901000222', 'Reach IELTS 7.5 overall.'],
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

  async function seedEnrollment(
    mentorId: string,
    studentId: string,
    status: 'active' | 'paused' | 'closed' = 'active',
  ): Promise<string> {
    const courseId = randomUUID();
    const enrollmentId = randomUUID();
    await fixtures.query(
      `INSERT INTO courses(id,code,title,package_units,price_vnd,onboarding_policy)
       VALUES($1,$2,$3,10,4000000,'flexible')`,
      [courseId, `INV-${courseId.slice(0, 8)}`, 'IELTS Academic Invariants'],
    );
    await fixtures.query(
      `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd,onboarding_policy_snapshot,status)
       VALUES($1,$2,$3,$4,'IELTS Academic Invariants',10,4000000,'flexible',$5)`,
      [enrollmentId, studentId, mentorId, courseId, status],
    );
    return enrollmentId;
  }

  async function seedConfirmedPaymentWithLot(
    enrollmentId: string,
    adminId: string,
    units = 4,
    amountVnd = 1600000,
    lotSource: 'confirmed_payment' | 'legacy_unreconciled' = 'confirmed_payment',
  ): Promise<{ paymentId: string; lotId: string }> {
    const paymentId = randomUUID();
    const lotId = randomUUID();
    await fixtures.query(
      `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmation_source,confirmed_by,confirmed_at)
       VALUES($1,$2,$3,$4,'bank_transfer',$5,'confirmed','manual_admin',$6,CURRENT_TIMESTAMP)`,
      [paymentId, enrollmentId, amountVnd, units, `PAY-INV-${paymentId.slice(0, 8)}`, adminId],
    );
    await fixtures.query(
      `INSERT INTO payment_credit_lots(id,payment_id,enrollment_id,total_units,remaining_units,held_units,refunded_units,amount_vnd,lot_source)
       VALUES($1,$2,$3,$4,$4,0,0,$5,$6)`,
      [lotId, paymentId, enrollmentId, units, amountVnd, lotSource],
    );
    await fixtures.query(
      `INSERT INTO credit_movements(id,payment_id,actor_id,created_at)
       VALUES($1,$2,$3,CURRENT_TIMESTAMP)`,
      [randomUUID(), paymentId, adminId],
    );
    return { paymentId, lotId };
  }

  async function waitForJobTerminal(actor: Actor, jobId: string) {
    for (let i = 0; i < 80; i++) {
      const current = await aiService.getJob(actor, jobId);
      if (current.status !== 'queued' && current.status !== 'running') {
        return current;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for ai_job ${jobId}`);
  }

  async function waitForPracticeSessionReady(actor: Actor, sessionId: string) {
    for (let i = 0; i < 80; i++) {
      const current = await practiceService.getSession(actor, sessionId);
      if (current.status !== 'queued') {
        return current;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for practice session ${sessionId}`);
  }

  async function waitForPracticeAttemptTerminal(
    actor: Actor,
    sessionId: string,
    attemptId: string,
  ) {
    for (let i = 0; i < 80; i++) {
      const current = await practiceService.getSession(actor, sessionId);
      const attempt = current.attempts.find((a) => a.id === attemptId);
      if (attempt && attempt.status !== 'queued' && attempt.status !== 'running') {
        return attempt;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    throw new Error(`Timed out waiting for practice attempt ${attemptId}`);
  }

  return {
    clock,
    config,
    db,
    fixtures,
    aiRepo,
    practiceRepo,
    providers,
    aiWorker,
    aiService,
    practiceWorker,
    practiceService,
    assessments,
    plans,
    paymentOrders,
    refunds,
    createActor,
    seedEnrollment,
    seedConfirmedPaymentWithLot,
    waitForJobTerminal,
    waitForPracticeSessionReady,
    waitForPracticeAttemptTerminal,
    async close() {
      await aiWorker.onModuleDestroy();
      await practiceWorker.onModuleDestroy();
      await idem.onModuleDestroy();
      await db.onApplicationShutdown();
      await fixtures.end();
    },
  };
}

let harness: ReturnType<typeof createHarness>;

before(() => {
  harness = createHarness();
});

after(async () => {
  if (harness) await harness.close();
});

test('Rubric DB triggers block direct-skill criterion scores, mixed tasks, identity mutation, incomplete/mismatched publish, and published mutations', async () => {
  const mentor = await harness.createActor('teacher', 'Rubric Mentor');
  const student = await harness.createActor('student', 'Rubric Student');
  const enrollmentId = await harness.seedEnrollment(mentor.id, student.id);

  // 1. Direct-skill rubric ('internal-v1') rejects criterion scores at DB level
  const directDraft = await harness.assessments.create(mentor, {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: [
      { skill: 'listening', score: 70, rationale: 'ok' },
      { skill: 'speaking', score: 70, rationale: 'ok' },
      { skill: 'reading', score: 70, rationale: 'ok' },
      { skill: 'writing', score: 70, rationale: 'ok' },
    ],
    comment: 'Internal direct draft',
  });
  const anyCriterion = (
    await harness.fixtures.query<{ id: string }>(
      `SELECT id FROM rubric_criteria WHERE rubric_version='ielts-academic-v1' LIMIT 1`,
    )
  ).rows[0];
  assert.ok(anyCriterion);
  await assert.rejects(
    harness.fixtures.query(
      `INSERT INTO assessment_criterion_scores(assessment_id,criterion_id,score,rationale)
       VALUES($1,$2,6.5,'bypass')`,
      [directDraft.id, anyCriterion.id],
    ),
    pgCode('23514'),
  );

  // 2. Analytic rubric ('ielts-academic-v1') triggers
  const ieltsCriteria = (
    await harness.fixtures.query<{
      id: string;
      skill: string;
      task_code: string;
      criterion_code: string;
    }>(
      `SELECT id, skill, task_code, criterion_code
       FROM rubric_criteria
       WHERE rubric_version='ielts-academic-v1'
       ORDER BY skill, task_code, display_order`,
    )
  ).rows;

  const task1Writing = ieltsCriteria.find(
    (c) => c.skill === 'writing' && c.task_code === 'ielts_writing_task1',
  );
  const task2All = ieltsCriteria.filter((c) => c.task_code !== 'ielts_writing_task1');
  const task2Writing = task2All.filter((c) => c.skill === 'writing');
  assert.ok(task1Writing);
  assert.ok(task2Writing.length >= 2);

  // Create draft with Task 2 criteria only
  const ieltsDraft = await harness.assessments.create(mentor, {
    enrollment_id: enrollmentId,
    rubric_version: 'ielts-academic-v1',
    scores: [],
    criterion_scores: task2All.map((c) => ({
      criterion_id: c.id,
      score: 6.5,
      rationale: 'Baseline 6.5',
    })),
    comment: 'IELTS draft',
  });

  // 2a. Mixing Task 1 writing criterion onto Task 2 writing draft -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `INSERT INTO assessment_criterion_scores(assessment_id,criterion_id,score,rationale)
       VALUES($1,$2,6.5,'mixed task bypass')`,
      [ieltsDraft.id, task1Writing.id],
    ),
    pgCode('23514'),
  );

  // 2b. Criterion identity lock on draft UPDATE -> 23514
  const firstCriterion = task2Writing[0];
  const secondCriterion = task2Writing[1];
  assert.ok(firstCriterion && secondCriterion);
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE assessment_criterion_scores SET criterion_id=$3
       WHERE assessment_id=$1 AND criterion_id=$2`,
      [ieltsDraft.id, firstCriterion.id, task1Writing.id],
    ),
    pgCode('23514'),
  );

  // 2c. Publishing with tampered/mismatched skill score -> 23514
  await harness.fixtures.query(
    `UPDATE assessment_scores SET score=9.0 WHERE assessment_id=$1 AND skill='writing'`,
    [ieltsDraft.id],
  );
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE assessments SET status='published', published_at=CURRENT_TIMESTAMP WHERE id=$1`,
      [ieltsDraft.id],
    ),
    pgCode('23514'),
  );
  // Restore valid writing aggregate score
  await harness.fixtures.query(
    `UPDATE assessment_scores SET score=6.5 WHERE assessment_id=$1 AND skill='writing'`,
    [ieltsDraft.id],
  );

  // 2d. Publishing with incomplete criteria (delete 1 criterion score) -> 23514
  await harness.fixtures.query(
    `DELETE FROM assessment_criterion_scores WHERE assessment_id=$1 AND criterion_id=$2`,
    [ieltsDraft.id, firstCriterion.id],
  );
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE assessments SET status='published', published_at=CURRENT_TIMESTAMP WHERE id=$1`,
      [ieltsDraft.id],
    ),
    pgCode('23514'),
  );
  // Re-insert the deleted criterion score
  await harness.fixtures.query(
    `INSERT INTO assessment_criterion_scores(assessment_id,criterion_id,score,rationale)
     VALUES($1,$2,6.5,'Restored 6.5')`,
    [ieltsDraft.id, firstCriterion.id],
  );

  // 2e. Valid publish succeeds cleanly!
  const published = await harness.assessments.publish(
    mentor,
    ieltsDraft.id,
    { version: ieltsDraft.version },
    randomUUID(),
  );
  assert.equal(published.status, 200);

  // 2f. Published criterion scores are strictly immutable (UPDATE & DELETE -> 23514)
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE assessment_criterion_scores SET score=8.0 WHERE assessment_id=$1 AND criterion_id=$2`,
      [ieltsDraft.id, firstCriterion.id],
    ),
    pgCode('23514'),
  );
  await assert.rejects(
    harness.fixtures.query(
      `DELETE FROM assessment_criterion_scores WHERE assessment_id=$1 AND criterion_id=$2`,
      [ieltsDraft.id, firstCriterion.id],
    ),
    pgCode('23514'),
  );

  // 2g. Published assessment cannot downgrade to draft or change rubric_version -> 23514
  await assert.rejects(
    harness.fixtures.query(`UPDATE assessments SET status='draft' WHERE id=$1`, [ieltsDraft.id]),
    pgCode('23514'),
  );
  await assert.rejects(
    harness.fixtures.query(`UPDATE assessments SET rubric_version='internal-v1' WHERE id=$1`, [
      ieltsDraft.id,
    ]),
    pgCode('23514'),
  );
});

test('Billing, payment orders, webhooks, credit lots, and refunds enforce deep DB triggers against direct SQL tampering', async () => {
  const admin = await harness.createActor('admin', 'Billing Admin');
  const mentor = await harness.createActor('teacher', 'Billing Mentor');
  const student = await harness.createActor('student', 'Billing Student');

  const closedEnrollmentId = await harness.seedEnrollment(mentor.id, student.id, 'closed');
  const enrollmentId = await harness.seedEnrollment(mentor.id, student.id, 'active');

  // 1. Payment order on closed enrollment -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `INSERT INTO payment_orders(id,enrollment_id,created_by,provider,order_code,bank_bin,account_number,account_name,amount_vnd,credit_units,status,expires_at)
       VALUES($1,$2,$3,'vietqr_sandbox',$4,'970422','0000123456789','FLUENTDUO',400000,1,'pending',CURRENT_TIMESTAMP + INTERVAL '1 hour')`,
      [
        randomUUID(),
        closedEnrollmentId,
        admin.id,
        `FD${randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()}`,
      ],
    ),
    pgCode('23514'),
  );

  // 2. Payment order created via service
  const orderRes = await harness.paymentOrders.create(
    student,
    { enrollment_id: enrollmentId, credit_units: 2 },
    randomUUID(),
  );
  assert.equal(orderRes.status, 201);
  const orderId = (orderRes.body as { id: string; amount_vnd: number; order_code: string }).id;
  const orderAmount = (orderRes.body as { amount_vnd: number }).amount_vnd;

  // 2a. Tampering with snapshot amount_vnd -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE payment_orders SET amount_vnd=$2, version=version+1 WHERE id=$1`,
      [orderId, orderAmount + 1000],
    ),
    pgCode('23514'),
  );

  // 2b. Marking order paid with a pending (unconfirmed) payment -> 23514
  const pendingPayId = randomUUID();
  await harness.fixtures.query(
    `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status)
     VALUES($1,$2,$3,2,'bank_transfer',$4,'pending')`,
    [pendingPayId, enrollmentId, orderAmount, `PEND-${pendingPayId.slice(0, 8)}`],
  );
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE payment_orders SET status='paid', payment_id=$2, paid_at=CURRENT_TIMESTAMP, version=version+1 WHERE id=$1`,
      [orderId, pendingPayId],
    ),
    pgCode('23514'),
  );

  // 2c. Confirm payment + mark order paid cleanly, then prove terminal order & confirmed payment immutability
  const { paymentId: confirmedPayId, lotId } = await harness.seedConfirmedPaymentWithLot(
    enrollmentId,
    admin.id,
    2,
    orderAmount,
  );
  await harness.fixtures.query(
    `UPDATE payment_orders SET status='paid', payment_id=$2, paid_at=CURRENT_TIMESTAMP, version=version+1 WHERE id=$1`,
    [orderId, confirmedPayId],
  );
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE payment_orders SET status='cancelled', cancelled_at=CURRENT_TIMESTAMP, version=version+1 WHERE id=$1`,
      [orderId],
    ),
    pgCode('23514'),
  );
  await assert.rejects(
    harness.fixtures.query(`UPDATE payment_records SET amount_vnd=$2 WHERE id=$1`, [
      confirmedPayId,
      orderAmount + 500,
    ]),
    pgCode('23514'),
  );

  // 3. Webhook evidence immutability & state machine
  const webhookId = randomUUID();
  await harness.fixtures.query(
    `INSERT INTO payment_webhook_events(id,provider,account_number,provider_tx_id,amount_vnd,transfer_content,occurred_at,raw_payload,status,verification_mode)
     VALUES($1,'vietqr_sandbox','0000123456789',$2,$3,'FDTEST',CURRENT_TIMESTAMP,'{"raw":true}'::jsonb,'received','sandbox_fixture')`,
    [webhookId, `TX-${webhookId.slice(0, 8)}`, orderAmount],
  );
  // Raw payload tampering -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE payment_webhook_events SET raw_payload='{"tampered":true}'::jsonb, version=version+1 WHERE id=$1`,
      [webhookId],
    ),
    pgCode('23514'),
  );
  // Matching with unconfirmed payment -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE payment_webhook_events SET status='matched', order_id=$2, payment_id=$3, version=version+1 WHERE id=$1`,
      [webhookId, orderId, pendingPayId],
    ),
    pgCode('23514'),
  );
  // Matching with confirmed payment succeeds, then terminal matched -> ignored blocked (23514)
  await harness.fixtures.query(
    `UPDATE payment_webhook_events SET status='matched', order_id=$2, payment_id=$3, version=version+1 WHERE id=$1`,
    [webhookId, orderId, confirmedPayId],
  );
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE payment_webhook_events SET status='ignored', reconciled_by=$2, reconciled_at=CURRENT_TIMESTAMP, reconciliation_note='tamper', version=version+1 WHERE id=$1`,
      [webhookId, admin.id],
    ),
    pgCode('23514'),
  );

  // 4. Credit lot deep invariants
  // 4a. Unit conservation violation -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE payment_credit_lots SET remaining_units=remaining_units-1 WHERE id=$1`,
      [lotId],
    ),
    pgCode('23514'),
  );
  // 4b. Snapshot field mutation (total_units) -> 23514
  await assert.rejects(
    harness.fixtures.query(`UPDATE payment_credit_lots SET total_units=99 WHERE id=$1`, [lotId]),
    pgCode('23514'),
  );
  // 4c. Downgrading confirmed_payment -> legacy_unreconciled -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE payment_credit_lots SET lot_source='legacy_unreconciled' WHERE id=$1`,
      [lotId],
    ),
    pgCode('23514'),
  );

  // 5. Refund request & allocation & credit movement invariants
  // 5a. Inserting refund request with more units than available -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `INSERT INTO refund_requests(id,enrollment_id,requested_by,units,amount_vnd,reason,status)
       VALUES($1,$2,$3,99,9900000,'over-refund','pending')`,
      [randomUUID(), enrollmentId, student.id],
    ),
    pgCode('23514'),
  );

  // 5b. Inserting credit_movements(refund_action='hold') WITHOUT matching allocations -> 23514
  const manualRefundId = randomUUID();
  await harness.fixtures.query(
    `INSERT INTO refund_requests(id,enrollment_id,requested_by,units,amount_vnd,reason,status)
     VALUES($1,$2,$3,1,400000,'manual-check','pending')`,
    [manualRefundId, enrollmentId, student.id],
  );
  await assert.rejects(
    harness.fixtures.query(
      `INSERT INTO credit_movements(id,refund_id,refund_action,actor_id)
       VALUES($1,$2,'hold',$3)`,
      [randomUUID(), manualRefundId, admin.id],
    ),
    pgCode('23514'),
  );

  // 5c. Over-allocating beyond refund_requests.units -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `INSERT INTO refund_request_allocations(refund_id,lot_id,units,amount_vnd)
       VALUES($1,$2,2,800000)`,
      [manualRefundId, lotId],
    ),
    pgCode('23514'),
  );

  // 5d. Allocating from a legacy_unreconciled lot -> 23514
  const { lotId: legacyLotId } = await harness.seedConfirmedPaymentWithLot(
    enrollmentId,
    admin.id,
    1,
    400000,
    'legacy_unreconciled',
  );
  await assert.rejects(
    harness.fixtures.query(
      `INSERT INTO refund_request_allocations(refund_id,lot_id,units,amount_vnd)
       VALUES($1,$2,1,400000)`,
      [manualRefundId, legacyLotId],
    ),
    pgCode('23514'),
  );

  // 5e. Illegal refund status transition pending -> paid -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE refund_requests SET status='paid', paid_by=$2, paid_at=CURRENT_TIMESTAMP, payout_reference='BYPASS-1', version=version+1 WHERE id=$1`,
      [manualRefundId, admin.id],
    ),
    pgCode('23514'),
  );
  // 5f. Snapshot mutation (amount_vnd) -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE refund_requests SET amount_vnd=999999, version=version+1 WHERE id=$1`,
      [manualRefundId],
    ),
    pgCode('23514'),
  );

  // Clean up manualRefund by cancelling cleanly so we can run a full service refund lifecycle on a clean enrollment
  await harness.fixtures.query(
    `UPDATE refund_requests SET status='cancelled', review_note='cleanup', version=version+1 WHERE id=$1`,
    [manualRefundId],
  );

  // 6. Full valid refund lifecycle via RefundsService -> settle paid -> prove immutability of allocations, paid refund, and monotonic refunded_units
  const cleanEnrollmentId = await harness.seedEnrollment(mentor.id, student.id, 'active');
  const { lotId: cleanLotId } = await harness.seedConfirmedPaymentWithLot(
    cleanEnrollmentId,
    admin.id,
    3,
    1200000,
  );
  const createdRefund = await harness.refunds.create(
    student,
    { enrollment_id: cleanEnrollmentId, units: 1, reason: 'Schedule change' },
    randomUUID(),
  );
  assert.equal(createdRefund.status, 201);
  const refundId = (createdRefund.body as { id: string }).id;

  const approved = await harness.refunds.approve(
    admin,
    refundId,
    { version: 1, reason: 'Approved refund' },
    randomUUID(),
  );
  assert.equal(approved.status, 200);

  const settled = await harness.refunds.settle(
    admin,
    refundId,
    { version: 2, payout_reference: `PAYOUT-${refundId.slice(0, 8)}`, reason: 'Bank payout sent' },
    randomUUID(),
  );
  assert.equal(settled.status, 200);

  // Allocation UPDATE/DELETE blocked -> 23514
  await assert.rejects(
    harness.fixtures.query(`UPDATE refund_request_allocations SET units=2 WHERE refund_id=$1`, [
      refundId,
    ]),
    pgCode('23514'),
  );
  await assert.rejects(
    harness.fixtures.query(`DELETE FROM refund_request_allocations WHERE refund_id=$1`, [refundId]),
    pgCode('23514'),
  );
  // Paid refund cannot transition further -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE refund_requests SET status='rejected', review_note='undo', version=version+1 WHERE id=$1`,
      [refundId],
    ),
    pgCode('23514'),
  );
  // Monotonic refunded_units cannot decrease -> 23514
  await assert.rejects(
    harness.fixtures.query(
      `UPDATE payment_credit_lots SET refunded_units=refunded_units-1, remaining_units=remaining_units+1 WHERE id=$1`,
      [cleanLotId],
    ),
    pgCode('23514'),
  );
});

test('Per-enrollment ai_consents (default=required + revocation staleness + Leitner offline) and immutable ai_proposal_decisions', async () => {
  const strictHarness = createHarness({
    AI_CONSENT_DEFAULT: 'required',
    AI_AUDIO_MODE: 'provider_audio',
  });
  try {
    const mentor = await strictHarness.createActor('teacher', 'Consent Mentor');
    const student = await strictHarness.createActor('student', 'Consent Student');
    const outsiderStudent = await strictHarness.createActor('student', 'Outsider Student');
    const enrollmentId = await strictHarness.seedEnrollment(mentor.id, student.id);

    // Seed a lesson error so Leitner review deck has a card to review offline
    const lessonId = randomUUID();
    const availabilityId = randomUUID();
    const lessonStart = new Date('2026-11-18T08:00:00Z');
    const lessonEnd = new Date('2026-11-18T09:00:00Z');
    await strictHarness.fixtures.query(
      `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at)
       VALUES($1,$2,$3,$4)`,
      [availabilityId, mentor.id, lessonStart, lessonEnd],
    );
    await strictHarness.fixtures.query(
      `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind,ended_at)
       VALUES($1,$2,$3,$4,'completed','diagnostic',CURRENT_TIMESTAMP)`,
      [lessonId, enrollmentId, availabilityId, lessonStart],
    );
    await strictHarness.fixtures.query(
      `INSERT INTO lesson_notes(lesson_id,summary,strengths,improvements)
       VALUES($1,'Grammar review','Clear effort','Practice past tense')`,
      [lessonId],
    );
    await strictHarness.fixtures.query(
      `INSERT INTO lesson_error_items(id,lesson_id,sequence_no,category,learner_expression,corrected_expression,explanation)
       VALUES($1,$2,1,'grammar','He go to work yesterday','He went to work yesterday','Use past simple went')`,
      [randomUUID(), lessonId],
    );

    // DB trigger: ai_consents rejects wrong student_id -> 23514
    await assert.rejects(
      strictHarness.fixtures.query(
        `INSERT INTO ai_consents(enrollment_id,student_id,allowed,version,updated_by)
         VALUES($1,$2,TRUE,1,$2)`,
        [enrollmentId, outsiderStudent.id],
      ),
      pgCode('23514'),
    );

    // Initial state under AI_CONSENT_DEFAULT=required
    const initialConsent = await strictHarness.aiService.getConsent(student, enrollmentId);
    assert.equal(initialConsent.allowed, false);
    assert.equal(initialConsent.explicitly_set, false);
    assert.equal(initialConsent.version, 0);
    assert.equal(initialConsent.default_policy, 'required');

    // Mentor can read consent status, outsider student cannot
    assert.equal((await strictHarness.aiService.getConsent(mentor, enrollmentId)).allowed, false);
    await assert.rejects(
      strictHarness.aiService.getConsent(outsiderStudent, enrollmentId),
      errCode('NOT_FOUND'),
    );

    // Both Teacher AI and Learner AI are blocked with 409 AI_CONSENT_REQUIRED
    await assert.rejects(
      strictHarness.aiService.createJob(
        mentor,
        { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId, focus_skill: 'writing' },
        randomUUID(),
      ),
      errCode('AI_CONSENT_REQUIRED'),
    );
    await assert.rejects(
      strictHarness.practiceService.createSession(
        student,
        { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
        randomUUID(),
      ),
      errCode('AI_CONSENT_REQUIRED'),
    );
    const blockedRecs = await strictHarness.practiceService.getRecommendations(
      student,
      enrollmentId,
    );
    assert.equal(blockedRecs.ai_consent_allowed, false);
    assert.equal(blockedRecs.ai_consent_version, 0);
    assert.ok(
      blockedRecs.recommendations.every(
        (r) => !r.runnable && r.availability_status === 'consent_required',
      ),
    );

    // Teacher cannot mutate consent (403); outsider student cannot (404)
    await assert.rejects(
      strictHarness.aiService.setConsent(
        mentor,
        enrollmentId,
        { allowed: true, version: 0 },
        randomUUID(),
      ),
      errCode('FORBIDDEN'),
    );
    await assert.rejects(
      strictHarness.aiService.setConsent(
        outsiderStudent,
        enrollmentId,
        { allowed: true, version: 0 },
        randomUUID(),
      ),
      errCode('NOT_FOUND'),
    );

    // Student opts in (version 0 -> 1)
    const optedIn = await strictHarness.aiService.setConsent(
      student,
      enrollmentId,
      { allowed: true, version: 0 },
      randomUUID(),
    );
    assert.equal(optedIn.status, 200);
    assert.equal(optedIn.body.allowed, true);
    assert.equal(optedIn.body.version, 1);

    // Stale version rejected with 409 VERSION_CONFLICT
    await assert.rejects(
      strictHarness.aiService.setConsent(
        student,
        enrollmentId,
        { allowed: false, version: 0 },
        randomUUID(),
      ),
      errCode('VERSION_CONFLICT'),
    );

    // Teacher job #1 succeeds and teacher accepts it -> verify ai_proposal_decisions DB immutability & UNIQUE(job_id)
    const job1 = await strictHarness.aiService.createJob(
      mentor,
      { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId, focus_skill: 'writing' },
      randomUUID(),
    );
    assert.equal(job1.status, 201);
    assert.equal(job1.body.input_payload.source_snapshot.consent_version, 1);
    const done1 = await strictHarness.waitForJobTerminal(mentor, job1.body.id);
    assert.equal(done1.status, 'succeeded');

    const decided = await strictHarness.aiService.decideJob(
      mentor,
      job1.body.id,
      { decision: 'rejected', reason: 'Keep manual task' },
      randomUUID(),
    );
    assert.equal(decided.status, 200);

    // Direct SQL UPDATE/DELETE on ai_proposal_decisions -> 23514; duplicate job_id -> 23505
    await assert.rejects(
      strictHarness.fixtures.query(
        `UPDATE ai_proposal_decisions SET reason='tampered' WHERE job_id=$1`,
        [job1.body.id],
      ),
      pgCode('23514'),
    );
    await assert.rejects(
      strictHarness.fixtures.query(`DELETE FROM ai_proposal_decisions WHERE job_id=$1`, [
        job1.body.id,
      ]),
      pgCode('23514'),
    );
    await assert.rejects(
      strictHarness.fixtures.query(
        `INSERT INTO ai_proposal_decisions(id,job_id,decided_by,decision,reason)
         VALUES($1,$2,$3,'rejected','duplicate')`,
        [randomUUID(), job1.body.id, mentor.id],
      ),
      pgCode('23505'),
    );

    // Teacher job #2 succeeds (undecided) + Student listening session becomes ready
    const job2 = await strictHarness.aiService.createJob(
      mentor,
      { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId, focus_skill: 'speaking' },
      randomUUID(),
    );
    const done2 = await strictHarness.waitForJobTerminal(mentor, job2.body.id);
    assert.equal(done2.status, 'succeeded');

    const listeningSession = await strictHarness.practiceService.createSession(
      student,
      { enrollment_id: enrollmentId, skill: 'listening', mode: 'skill_practice' },
      randomUUID(),
    );
    await strictHarness.waitForPracticeSessionReady(student, listeningSession.body.id);

    // Student revokes consent (version 1 -> 2)
    const revoked = await strictHarness.aiService.setConsent(
      student,
      enrollmentId,
      { allowed: false, version: 1 },
      randomUUID(),
    );
    assert.equal(revoked.body.allowed, false);
    assert.equal(revoked.body.version, 2);

    // Undecided job #2 is atomically marked stale with error_code='AI_CONSENT_REQUIRED'
    const job2After = await strictHarness.aiService.getJob(mentor, job2.body.id);
    assert.equal(job2After.status, 'stale');
    assert.equal(job2After.error_code, 'AI_CONSENT_REQUIRED');

    // Deciding stale/revoked job #2 is rejected with 409 AI_CONSENT_REQUIRED
    await assert.rejects(
      strictHarness.aiService.decideJob(
        mentor,
        job2.body.id,
        { decision: 'accepted', reason: '' },
        randomUUID(),
      ),
      errCode('AI_CONSENT_REQUIRED'),
    );

    // Listening TTS audio synthesis and new practice sessions are blocked with 409 AI_CONSENT_REQUIRED
    await assert.rejects(
      strictHarness.practiceService.getListeningAudio(student, listeningSession.body.id),
      errCode('AI_CONSENT_REQUIRED'),
    );
    await assert.rejects(
      strictHarness.practiceService.createSession(
        student,
        { enrollment_id: enrollmentId, skill: 'writing', mode: 'skill_practice' },
        randomUUID(),
      ),
      errCode('AI_CONSENT_REQUIRED'),
    );

    // Offline Leitner review deck STILL WORKS when AI consent is revoked!
    const deck = await strictHarness.practiceService.listReviewCards(student, {
      enrollment_id: enrollmentId,
      limit: 20,
    });
    assert.ok(deck.items.length >= 1);
    const firstCard = deck.items[0];
    assert.ok(firstCard);
    const reviewed = await strictHarness.practiceService.reviewCard(
      student,
      firstCard.id,
      { rating: 'good' },
      randomUUID(),
    );
    assert.equal(reviewed.status, 200);
    assert.equal(reviewed.body.next_box, 2);
  } finally {
    await strictHarness.close();
  }
});

test('Worker lease takeover, zombie-write fencing, and bounded 1-retry recovery for ai_jobs and ai_practice_attempts', async () => {
  // 1. Direct lease takeover + zombie-write fencing + attempt_count CHECK <= 2 on ai_jobs
  const mentor = await harness.createActor('teacher', 'Lease Mentor');
  const student = await harness.createActor('student', 'Lease Student');
  const enrollmentId = await harness.seedEnrollment(mentor.id, student.id);

  // Hold automatic enqueue so we control claims deterministically
  const origEnqueue = harness.aiWorker.enqueue.bind(harness.aiWorker);
  harness.aiWorker.enqueue = () => {};
  let jobId = '';
  try {
    const created = await harness.aiService.createJob(
      mentor,
      { task_kind: 'assignment_suggestion', enrollment_id: enrollmentId, focus_skill: 'reading' },
      randomUUID(),
    );
    jobId = created.body.id;

    // Worker 1 claims the job (attempt_count=1)
    const claim1 = await harness.aiRepo.claimQueuedJob(harness.db, jobId, 60);
    assert.ok(claim1);
    assert.equal(claim1.job.attempt_count, 1);

    // Worker 2 cannot claim while lease is still active
    const blockedClaim = await harness.aiRepo.claimQueuedJob(harness.db, jobId, 60);
    assert.equal(blockedClaim, null);

    // Expire lease in DB -> Worker 2 takes over cleanly (attempt_count=2)
    await harness.fixtures.query(
      `UPDATE ai_jobs SET lease_until=CURRENT_TIMESTAMP - INTERVAL '5 seconds' WHERE id=$1`,
      [jobId],
    );
    const claim2 = await harness.aiRepo.claimQueuedJob(harness.db, jobId, 60);
    assert.ok(claim2);
    assert.equal(claim2.job.attempt_count, 2);
    assert.notEqual(claim2.leaseToken, claim1.leaseToken);

    const sampleOutput = {
      task_kind: 'assignment_suggestion' as const,
      title: 'Reading practice',
      instructions: 'Read and answer.',
      skill: 'reading' as const,
      writing_task_type: null,
      suggested_due_days: 3,
      linked_goal_item_ids: [],
      rationale: 'Lease test',
      usage: { input_tokens: 10, output_tokens: 10, latency_ms: 1 },
    };

    // Zombie Worker 1 with stale leaseToken CANNOT overwrite the job!
    const zombieWrite = await harness.aiRepo.markSucceeded(
      harness.db,
      jobId,
      'deterministic_fixture',
      'fluentduo-fixture-v1',
      sampleOutput,
      claim1.leaseToken,
    );
    assert.equal(zombieWrite, false);

    // Active Worker 2 with valid leaseToken succeeds!
    const validWrite = await harness.aiRepo.markSucceeded(
      harness.db,
      jobId,
      'deterministic_fixture',
      'fluentduo-fixture-v1',
      sampleOutput,
      claim2.leaseToken,
    );
    assert.equal(validWrite, true);

    // DB CHECK blocks attempt_count = 3 -> 23514
    await assert.rejects(
      harness.fixtures.query(`UPDATE ai_jobs SET attempt_count=3 WHERE id=$1`, [jobId]),
      pgCode('23514'),
    );
  } finally {
    harness.aiWorker.enqueue = origEnqueue;
  }

  // 2. Transient 503 on attempt 1 -> retries once and succeeds on attempt 2 (ai_jobs)
  let callCount = 0;
  const flakyFetch: typeof fetch = async () => {
    callCount += 1;
    if (callCount === 1) {
      return new Response(JSON.stringify({ error: 'transient outage' }), { status: 503 });
    }
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                task_kind: 'assignment_suggestion',
                title: 'Focused Reading Drill',
                instructions: 'Read the passage and summarize the three main arguments.',
                skill: 'reading',
                writing_task_type: null,
                suggested_due_days: 4,
                linked_goal_item_ids: [],
                rationale: 'Targets reading comprehension accuracy.',
              }),
            },
          },
        ],
        usage: { prompt_tokens: 40, completion_tokens: 60 },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } },
    );
  };

  const retryHarness = createHarness(
    {
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: 'https://retry-test.example.invalid/v1/chat/completions',
      AI_API_KEY: 'sk-retry-test-key-1234',
      AI_MODEL: 'gpt-4o-mini',
    },
    flakyFetch,
  );
  try {
    const rMentor = await retryHarness.createActor('teacher', 'Retry Mentor');
    const rStudent = await retryHarness.createActor('student', 'Retry Student');
    const rEnrollmentId = await retryHarness.seedEnrollment(rMentor.id, rStudent.id);

    const created = await retryHarness.aiService.createJob(
      rMentor,
      { task_kind: 'assignment_suggestion', enrollment_id: rEnrollmentId, focus_skill: 'reading' },
      randomUUID(),
    );
    const finished = await retryHarness.waitForJobTerminal(rMentor, created.body.id);
    assert.equal(finished.status, 'succeeded');
    assert.equal(finished.attempt_count, 2);
    assert.equal(callCount, 2);
  } finally {
    await retryHarness.close();
  }

  // 3. Learner ai_practice_attempts lease takeover, zombie-write fencing, and retry_count <= 2 CHECK
  const sessionRes = await harness.practiceService.createSession(
    student,
    { enrollment_id: enrollmentId, skill: 'writing', mode: 'skill_practice' },
    randomUUID(),
  );
  await harness.waitForPracticeSessionReady(student, sessionRes.body.id);

  const origEnqueueAttempt = harness.practiceWorker.enqueueAttempt.bind(harness.practiceWorker);
  harness.practiceWorker.enqueueAttempt = () => {};
  try {
    const submitted = await harness.practiceService.submitAttempt(
      student,
      sessionRes.body.id,
      {
        essay_text:
          'Modern remote work allows employees to save commuting time and balance personal responsibilities effectively while collaborating online.',
      },
      randomUUID(),
    );
    const attemptId = submitted.body.attempt.id;

    const aClaim1 = await harness.practiceRepo.claimQueuedAttempt(harness.db, attemptId, 60);
    assert.ok(aClaim1);
    assert.equal(aClaim1.attempt.retry_count, 1);

    // Active lease blocks concurrent claim
    assert.equal(await harness.practiceRepo.claimQueuedAttempt(harness.db, attemptId, 60), null);

    // Expire lease -> second worker claims (retry_count = 2)
    await harness.fixtures.query(
      `UPDATE ai_practice_attempts SET lease_until=CURRENT_TIMESTAMP - INTERVAL '5 seconds' WHERE id=$1`,
      [attemptId],
    );
    const aClaim2 = await harness.practiceRepo.claimQueuedAttempt(harness.db, attemptId, 60);
    assert.ok(aClaim2);
    assert.equal(aClaim2.attempt.retry_count, 2);
    assert.notEqual(aClaim2.leaseToken, aClaim1.leaseToken);

    // Zombie worker with stale leaseToken cannot mark failed!
    assert.equal(
      await harness.practiceRepo.markAttemptFailed(
        harness.db,
        attemptId,
        'AI_PROVIDER_ERROR',
        harness.clock.now(),
        aClaim1.leaseToken,
      ),
      false,
    );

    // Active worker with valid leaseToken succeeds in marking failed cleanly
    assert.equal(
      await harness.practiceRepo.markAttemptFailed(
        harness.db,
        attemptId,
        'AI_PROVIDER_ERROR',
        harness.clock.now(),
        aClaim2.leaseToken,
      ),
      true,
    );

    // DB CHECK blocks retry_count = 3 -> 23514
    await assert.rejects(
      harness.fixtures.query(`UPDATE ai_practice_attempts SET retry_count=3 WHERE id=$1`, [
        attemptId,
      ]),
      pgCode('23514'),
    );
  } finally {
    harness.practiceWorker.enqueueAttempt = origEnqueueAttempt;
  }
});
