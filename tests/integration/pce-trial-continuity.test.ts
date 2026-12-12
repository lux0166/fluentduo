import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  paymentOrderOutput,
  webhookReceiptOutput,
} from '../../apps/api/src/modules/billing/billing.dto';
import { PceAsyncTriggerService } from '../../apps/api/src/modules/pce/application/pce-async-trigger.service';
import { objectBody, testApp } from '../helpers/test-app';

const requestPath = '/api/v1/student/enrollment-request';
const catalogPath = '/api/v1/student/catalog';
const write = () => ({ 'idempotency-key': randomUUID() });

test('trial-to-paid PCE transfer waits for payment settlement, migrates framework+packages+plans atomically, scopes roadmap by enrollment_id, and keeps rejected modules recoverable', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());
  // Use an isolated month so learner_retention_cohorts assertions are independent of earlier tests
  ctx.clock.instant = new Date('2027-03-15T02:00:00Z');

  // Admin-created student (ZERO admission_requests rows) must still be eligible for self-enrollment
  const studentActor = await ctx.actor('student');
  const otherStudentActor = await ctx.actor('student');
  const teacherActor = await ctx.actor('teacher');
  const studentClient = await ctx.client(studentActor);
  const otherStudentClient = await ctx.client(otherStudentActor);
  const teacherClient = await ctx.client(teacherActor);

  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET default_meeting_url = $1,
         headline = $2,
         specialties = $3,
         is_listed_publicly = TRUE
     WHERE user_id = $4`,
    [
      'https://meet.google.com/pce-trial-continuity',
      'Chuyên luyện giao tiếp công việc A2–B1',
      'Business English, A2, phỏng vấn',
      teacherActor.id,
    ],
  );

  const start = new Date(ctx.clock.now().getTime() + 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at)
     VALUES($1,$2,$3,$4)`,
    [randomUUID(), teacherActor.id, start, end],
  );

  // Verify GET /api/v1/teachers returns headline and specialties
  const teachersRes = await studentClient.request('GET', '/api/v1/teachers?first_purchase=true');
  assert.equal(teachersRes.status, 200, JSON.stringify(teachersRes.body));
  const teacherItems = objectBody(teachersRes.body).items as Array<Record<string, unknown>>;
  const matchedTeacher = teacherItems.find((row) => row.id === teacherActor.id);
  assert.ok(matchedTeacher, 'expected teacher with meeting room in first_purchase list');
  assert.equal(matchedTeacher.headline, 'Chuyên luyện giao tiếp công việc A2–B1');
  assert.equal(matchedTeacher.specialties, 'Business English, A2, phỏng vấn');

  // Legacy 0 VND course with 8 units in DB must STILL hard-cap complimentary trial grant to 1 credit
  const trialCourseId = randomUUID();
  const paidCourseId = randomUUID();
  const nonTrialPaidCourseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id,code,title,package_units,price_vnd,is_trial_eligible,active) VALUES
       ($1,$4,'Học thử 1-1 miễn phí',8,0,TRUE,TRUE),
       ($2,$5,'Giao tiếp công việc 1-1',12,3600000,FALSE,TRUE),
       ($3,$6,'IELTS chuyên sâu không học thử',12,4800000,FALSE,TRUE)`,
    [
      trialCourseId,
      paidCourseId,
      nonTrialPaidCourseId,
      'TRIAL-' + randomUUID().slice(0, 6),
      'PAID-' + randomUUID().slice(0, 6),
      'NO-TRIAL-' + randomUUID().slice(0, 6),
    ],
  );

  // Review Focus #1: Direct API bypass requesting trial on non-trial paid course -> 409 ENROLLMENT_COURSE_UNAVAILABLE
  const bypassRes = await studentClient.request(
    'POST',
    requestPath,
    {
      course_id: nonTrialPaidCourseId,
      mentor_id: teacherActor.id,
      request_kind: 'trial',
    },
    write(),
  );
  assert.equal(bypassRes.status, 409, JSON.stringify(bypassRes.body));
  assert.equal(objectBody(bypassRes.body).code, 'ENROLLMENT_COURSE_UNAVAILABLE');

  // Step 1: Admin-created student (no admission_requests row) enrolls in complimentary trial -> 201 + exactly 1 credit
  const trialRes = await studentClient.request(
    'POST',
    requestPath,
    {
      course_id: trialCourseId,
      mentor_id: teacherActor.id,
      request_kind: 'trial',
    },
    write(),
  );
  assert.equal(trialRes.status, 201, JSON.stringify(trialRes.body));
  const trialEnrollmentId = String(objectBody(trialRes.body).enrollment_id);
  assert.ok(trialEnrollmentId);
  // M-P2-03: Stage 2 runs asynchronously so enrollment creation returns immediately; drain before asserting generated modules.
  await ctx.app.get(PceAsyncTriggerService).drain();

  const trialLedger = await studentClient.request(
    'GET',
    `/api/v1/enrollments/${trialEnrollmentId}/credit-ledger`,
  );
  assert.equal(trialLedger.status, 200);
  assert.equal(
    (objectBody(trialLedger.body).totals as Record<string, unknown>).available,
    1,
    'free trial credit grant must be hard-capped to 1 unit even if course.package_units = 8',
  );

  const afterTrialFrameworks = await ctx.fixtures.query<{
    id: string;
    enrollment_id: string | null;
  }>(
    `SELECT id, enrollment_id FROM curriculum_frameworks
     WHERE student_id = $1 AND status <> 'superseded'`,
    [studentActor.id],
  );
  assert.equal(afterTrialFrameworks.rows.length, 1);
  const trialFw = afterTrialFrameworks.rows[0];
  assert.ok(trialFw);
  const frameworkId = trialFw.id;
  assert.equal(trialFw.enrollment_id, trialEnrollmentId);

  const modulesAfterTrial = await ctx.fixtures.query<{ id: string; version: number }>(
    `SELECT id, version FROM curriculum_modules WHERE framework_id = $1 ORDER BY module_index ASC`,
    [frameworkId],
  );
  assert.ok(modulesAfterTrial.rows.length >= 1, 'expected Stage 2 Module 1 after trial enrollment');
  const module1 = modulesAfterTrial.rows[0];
  assert.ok(module1);
  const trialModuleCount = modulesAfterTrial.rows.length;

  // Review Focus #5: Teacher rejects Module 1 -> stays visible in review queue with review_status='rejected' & review_note, then regenerates back to pending_review
  const rejectNote = 'Cần bổ sung hội thoại đặt lịch họp và từ vựng email';
  const rejectRes = await teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/modules/${module1.id}/review`,
    {
      action: 'reject',
      version: module1.version,
      review_note: rejectNote,
    },
  );
  assert.equal(rejectRes.status, 200, JSON.stringify(rejectRes.body));
  const rejectedMod = objectBody(rejectRes.body).module as Record<string, unknown>;
  assert.equal(rejectedMod.status, 'outlined');

  const queueAfterReject = objectBody(
    (await teacherClient.request('GET', '/api/v1/teacher/pce/review-queue')).body,
  );
  const rejectedQueueItem = (queueAfterReject.items as Array<Record<string, unknown>>).find(
    (entry) => (entry.module as Record<string, unknown>).id === module1.id,
  );
  assert.ok(rejectedQueueItem, 'rejected module must remain visible in teacher review queue');
  assert.equal(rejectedQueueItem.review_status, 'rejected');
  assert.equal(rejectedQueueItem.review_note, rejectNote);
  assert.equal(rejectedQueueItem.can_regenerate, true);

  const regenRes = await teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/modules/${module1.id}/regenerate`,
    {
      version: Number(rejectedMod.version),
      review_note: 'Tạo lại với 2 tình huống gọi điện và viết email ngắn',
    },
  );
  assert.equal(regenRes.status, 200, JSON.stringify(regenRes.body));
  const regeneratedMod = objectBody(regenRes.body).module as Record<string, unknown>;
  assert.equal(regeneratedMod.status, 'pending_review');

  const queueAfterRegen = objectBody(
    (await teacherClient.request('GET', '/api/v1/teacher/pce/review-queue')).body,
  );
  const regenQueueItem = (queueAfterRegen.items as Array<Record<string, unknown>>).find(
    (entry) => (entry.module as Record<string, unknown>).id === module1.id,
  );
  assert.ok(regenQueueItem);
  assert.equal(regenQueueItem.review_status, 'pending_review');

  // Re-reject without a note on a later clock tick -> must NOT leak stale rejectNote from cycle 1!
  ctx.clock.instant = new Date(ctx.clock.now().getTime() + 60_000);
  const secondRejectRes = await teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/modules/${module1.id}/review`,
    {
      action: 'reject',
      version: Number(regeneratedMod.version),
    },
  );
  assert.equal(secondRejectRes.status, 200, JSON.stringify(secondRejectRes.body));
  const secondRejectedMod = objectBody(secondRejectRes.body).module as Record<string, unknown>;
  const queueAfterSecondReject = objectBody(
    (await teacherClient.request('GET', '/api/v1/teacher/pce/review-queue')).body,
  );
  const secondRejectedQueueItem = (
    queueAfterSecondReject.items as Array<Record<string, unknown>>
  ).find((entry) => (entry.module as Record<string, unknown>).id === module1.id);
  assert.ok(secondRejectedQueueItem);
  assert.equal(secondRejectedQueueItem.review_status, 'rejected');
  assert.equal(
    secondRejectedQueueItem.review_note,
    null,
    'second rejection without note must not surface stale note from earlier cycle',
  );

  // Regenerate once more so teacher can approve cleanly
  const regenRes2 = await teacherClient.request(
    'POST',
    `/api/v1/teacher/pce/modules/${module1.id}/regenerate`,
    {
      version: Number(secondRejectedMod.version),
      review_note: 'Hoàn thiện bài học cuối trước khi phê duyệt',
    },
  );
  assert.equal(regenRes2.status, 200, JSON.stringify(regenRes2.body));
  const regeneratedMod2 = objectBody(regenRes2.body).module as Record<string, unknown>;
  assert.equal(regeneratedMod2.status, 'pending_review');

  // Teacher approves regenerated Module 1 -> creates published learning_plans + synced_plan_id on trialEnrollmentId
  const approveRes = await teacherClient.request(
    'PATCH',
    `/api/v1/teacher/pce/modules/${module1.id}/review`,
    {
      action: 'approve',
      version: Number(regeneratedMod2.version),
    },
  );
  assert.equal(approveRes.status, 200, JSON.stringify(approveRes.body));
  const syncedPlanId = String(objectBody(approveRes.body).synced_plan_id);
  assert.ok(syncedPlanId);

  // Step 2: Student creates an UNPAID paid upgrade enrollment — MUST NOT strip trial framework/packages/plans yet!
  const paidRes = await studentClient.request(
    'POST',
    requestPath,
    {
      course_id: paidCourseId,
      mentor_id: teacherActor.id,
      request_kind: 'upgrade',
    },
    write(),
  );
  assert.equal(paidRes.status, 201, JSON.stringify(paidRes.body));
  const paidEnrollmentId = String(objectBody(paidRes.body).enrollment_id);
  assert.ok(paidEnrollmentId);
  assert.notEqual(paidEnrollmentId, trialEnrollmentId);

  // Review Focus #4 (before payment): framework, packages, and learning_plans remain on trialEnrollmentId
  const prePayFrameworks = await ctx.fixtures.query<{ id: string; enrollment_id: string | null }>(
    `SELECT id, enrollment_id FROM curriculum_frameworks WHERE student_id = $1 AND status <> 'superseded'`,
    [studentActor.id],
  );
  assert.equal(prePayFrameworks.rows.length, 1);
  assert.equal(prePayFrameworks.rows[0]?.id, frameworkId);
  assert.equal(
    prePayFrameworks.rows[0]?.enrollment_id,
    trialEnrollmentId,
    'unpaid upgrade checkout must leave curriculum_framework on active trial enrollment',
  );

  const prePayPlans = await ctx.fixtures.query<{ enrollment_id: string }>(
    `SELECT enrollment_id FROM learning_plans WHERE id = $1`,
    [syncedPlanId],
  );
  assert.equal(prePayPlans.rows[0]?.enrollment_id, trialEnrollmentId);

  const prePayPackagesOnTrial = await ctx.fixtures.query<{ id: string }>(
    `SELECT id FROM learning_packages WHERE framework_id = $1 AND enrollment_id = $2`,
    [frameworkId, trialEnrollmentId],
  );
  assert.ok(prePayPackagesOnTrial.rows.length >= 1);

  // ?enrollment_id= scoping: trial enrollment returns roadmap; unpaid paid enrollment returns null; cross-student returns 404
  const trialRoadmapRes = await studentClient.request(
    'GET',
    `/api/v1/student/pce/roadmap?enrollment_id=${trialEnrollmentId}`,
  );
  assert.equal(trialRoadmapRes.status, 200);
  assert.equal(
    (objectBody(trialRoadmapRes.body).framework as Record<string, unknown>).id,
    frameworkId,
  );
  assert.equal((objectBody(trialRoadmapRes.body).modules as unknown[]).length, 1);

  const unpaidRoadmapRes = await studentClient.request(
    'GET',
    `/api/v1/student/pce/roadmap?enrollment_id=${paidEnrollmentId}`,
  );
  assert.equal(unpaidRoadmapRes.status, 200);
  assert.equal(objectBody(unpaidRoadmapRes.body).framework, null);

  const idorRoadmapRes = await otherStudentClient.request(
    'GET',
    `/api/v1/student/pce/roadmap?enrollment_id=${trialEnrollmentId}`,
  );
  assert.equal(idorRoadmapRes.status, 404);

  const malformedEnrollmentIdRes = await studentClient.request(
    'GET',
    '/api/v1/student/pce/roadmap?enrollment_id=not-a-uuid',
  );
  assert.equal(malformedEnrollmentIdRes.status, 422);

  // Complimentary trial payment uses ctx.clock.now() (2027-03-15); verify trial alone NEVER creates a paid cohort row
  const cohortTrialOnly = await ctx.fixtures.query(
    `SELECT cohort_size, renewed_students FROM learner_retention_cohorts WHERE cohort_month = '2027-03'`,
  );
  assert.equal(
    cohortTrialOnly.rows.length,
    0,
    'complimentary 0 VND trial alone must not appear in learner_retention_cohorts',
  );

  // Step 3: Settle VietQR payment on paidEnrollmentId -> atomic transfer of framework, packages, AND learning_plans
  const orderRes = await studentClient.request(
    'POST',
    '/api/v1/payment-orders',
    { enrollment_id: paidEnrollmentId, credit_units: 12 },
    write(),
  );
  assert.equal(orderRes.status, 201, JSON.stringify(orderRes.body));
  const order = paymentOrderOutput.parse(orderRes.body);

  const webhookRaw = JSON.stringify({
    provider_tx_id: `TX-${randomUUID()}`,
    account_number: ctx.config.env.BILLING_BANK_ACCOUNT,
    transfer_direction: 'in',
    currency: 'VND',
    amount_vnd: order.amount_vnd,
    transfer_content: order.order_code,
    occurred_at: ctx.clock.now().toISOString(),
  });
  const webhookSecret = ctx.config.env.BILLING_WEBHOOK_SECRET ?? 'fluentduo-sandbox-webhook-secret';
  const signature =
    'sha256=' + createHmac('sha256', webhookSecret).update(webhookRaw).digest('hex');
  const webhookRes = await fetch(
    ctx.base + '/api/v1/billing/webhooks/' + ctx.config.env.BILLING_WEBHOOK_PROVIDER,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-webhook-signature': signature },
      body: webhookRaw,
      signal: AbortSignal.timeout(10_000),
    },
  );
  assert.equal(webhookRes.status, 200);
  const receipt = webhookReceiptOutput.parse(await webhookRes.json());
  assert.equal(receipt.status, 'matched');

  // Verify atomic migration of framework + packages + plans (0 orphaned on trialEnrollmentId)
  const postPayFrameworks = await ctx.fixtures.query<{ id: string; enrollment_id: string | null }>(
    `SELECT id, enrollment_id FROM curriculum_frameworks WHERE student_id = $1 AND status <> 'superseded'`,
    [studentActor.id],
  );
  assert.equal(postPayFrameworks.rows.length, 1);
  assert.equal(postPayFrameworks.rows[0]?.id, frameworkId);
  assert.equal(postPayFrameworks.rows[0]?.enrollment_id, paidEnrollmentId);

  const postPayTrialPackages = await ctx.fixtures.query<{ id: string }>(
    `SELECT id FROM learning_packages WHERE framework_id = $1 AND enrollment_id = $2`,
    [frameworkId, trialEnrollmentId],
  );
  assert.equal(
    postPayTrialPackages.rows.length,
    0,
    '0 learning_packages should remain orphaned on the old trial enrollment',
  );
  const postPayPaidPackages = await ctx.fixtures.query<{ id: string }>(
    `SELECT id FROM learning_packages WHERE framework_id = $1 AND enrollment_id = $2`,
    [frameworkId, paidEnrollmentId],
  );
  assert.ok(postPayPaidPackages.rows.length >= 1);

  const postPayTrialPlans = await ctx.fixtures.query<{ id: string }>(
    `SELECT id FROM learning_plans WHERE enrollment_id = $1`,
    [trialEnrollmentId],
  );
  assert.equal(
    postPayTrialPlans.rows.length,
    0,
    '0 learning_plans should remain orphaned on the old trial enrollment',
  );
  const postPayPaidPlans = await ctx.fixtures.query<{ id: string; status: string }>(
    `SELECT id, status FROM learning_plans WHERE enrollment_id = $1`,
    [paidEnrollmentId],
  );
  assert.equal(postPayPaidPlans.rows.length, 1);
  assert.equal(postPayPaidPlans.rows[0]?.id, syncedPlanId);
  assert.equal(postPayPaidPlans.rows[0]?.status, 'published');

  const modulesAfterPaid = await ctx.fixtures.query<{ id: string }>(
    `SELECT id FROM curriculum_modules WHERE framework_id = $1`,
    [frameworkId],
  );
  assert.equal(modulesAfterPaid.rows.length, trialModuleCount);

  const paidRoadmapRes = await studentClient.request(
    'GET',
    `/api/v1/student/pce/roadmap?enrollment_id=${paidEnrollmentId}`,
  );
  assert.equal(paidRoadmapRes.status, 200);
  assert.equal(
    (objectBody(paidRoadmapRes.body).framework as Record<string, unknown>).id,
    frameworkId,
  );
  assert.equal((objectBody(paidRoadmapRes.body).modules as unknown[]).length, 1);

  // Review Focus #3: learner_retention_cohorts excludes complimentary (0 VND) trial credit
  // Student has 1 complimentary trial payment + 1 paid VietQR payment in 2027-03 -> cohort_size = 1, renewed_students = 0!
  const cohortAfterFirstPaid = await ctx.fixtures.query<{
    cohort_size: number;
    renewed_students: number;
    total_cohort_revenue_vnd: string;
  }>(
    `SELECT cohort_size, renewed_students, total_cohort_revenue_vnd::text
     FROM learner_retention_cohorts
     WHERE cohort_month = '2027-03'`,
  );
  assert.equal(cohortAfterFirstPaid.rows.length, 1);
  assert.equal(cohortAfterFirstPaid.rows[0]?.cohort_size, 1);
  assert.equal(
    cohortAfterFirstPaid.rows[0]?.renewed_students,
    0,
    'first-time paid buyer after complimentary trial must not be counted as renewed_students',
  );
  assert.equal(Number(cohortAfterFirstPaid.rows[0]?.total_cohort_revenue_vnd), order.amount_vnd);

  // Confirming a genuine 2nd paid payment for the same student moves renewed_students from 0 -> 1
  const secondOrderRes = await studentClient.request(
    'POST',
    '/api/v1/payment-orders',
    { enrollment_id: paidEnrollmentId, credit_units: 4 },
    write(),
  );
  assert.equal(secondOrderRes.status, 201, JSON.stringify(secondOrderRes.body));
  const secondOrder = paymentOrderOutput.parse(secondOrderRes.body);
  const webhookRaw2 = JSON.stringify({
    provider_tx_id: `TX-${randomUUID()}`,
    account_number: ctx.config.env.BILLING_BANK_ACCOUNT,
    transfer_direction: 'in',
    currency: 'VND',
    amount_vnd: secondOrder.amount_vnd,
    transfer_content: secondOrder.order_code,
    occurred_at: ctx.clock.now().toISOString(),
  });
  const sig2 = 'sha256=' + createHmac('sha256', webhookSecret).update(webhookRaw2).digest('hex');
  const webhookRes2 = await fetch(
    ctx.base + '/api/v1/billing/webhooks/' + ctx.config.env.BILLING_WEBHOOK_PROVIDER,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-webhook-signature': sig2 },
      body: webhookRaw2,
      signal: AbortSignal.timeout(10_000),
    },
  );
  assert.equal(webhookRes2.status, 200);
  assert.equal(webhookReceiptOutput.parse(await webhookRes2.json()).status, 'matched');

  const cohortAfterSecondPaid = await ctx.fixtures.query<{
    cohort_size: number;
    renewed_students: number;
    total_cohort_revenue_vnd: string;
  }>(
    `SELECT cohort_size, renewed_students, total_cohort_revenue_vnd::text
     FROM learner_retention_cohorts
     WHERE cohort_month = '2027-03'`,
  );
  assert.equal(cohortAfterSecondPaid.rows[0]?.cohort_size, 1);
  assert.equal(cohortAfterSecondPaid.rows[0]?.renewed_students, 1);
  assert.equal(
    Number(cohortAfterSecondPaid.rows[0]?.total_cohort_revenue_vnd),
    order.amount_vnd + secondOrder.amount_vnd,
  );
});

test('hasUsedTrial distinguishes paid 2-unit courses from complimentary trials, Admin course validation rejects 0 VND != 1 unit, and completed entry assessment avoids diagnostic_required double-gating', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());

  const adminActor = await ctx.actor('admin');
  const teacherActor = await ctx.actor('teacher');
  const paid2UnitStudent = await ctx.actor('student');
  const assessedStudent = await ctx.actor('student');
  const unassessedStudent = await ctx.actor('student');

  const adminClient = await ctx.client(adminActor);
  const paid2Client = await ctx.client(paid2UnitStudent);
  const assessedClient = await ctx.client(assessedStudent);
  const unassessedClient = await ctx.client(unassessedStudent);

  // Admin course validation: 0 VND with package_units != 1 rejected with 422 on create & patch
  const badFreeCreate = await adminClient.request('POST', '/api/v1/courses', {
    code: 'BAD-FREE-' + randomUUID().slice(0, 6),
    title: 'Invalid 8-session free trial',
    package_units: 8,
    price_vnd: 0,
    is_trial_eligible: true,
  });
  assert.equal(badFreeCreate.status, 422, JSON.stringify(badFreeCreate.body));

  const goodFreeCreate = await adminClient.request('POST', '/api/v1/courses', {
    code: 'GOOD-FREE-' + randomUUID().slice(0, 6),
    title: 'Học thử 1 buổi miễn phí',
    package_units: 1,
    price_vnd: 0,
    is_trial_eligible: true,
  });
  assert.equal(goodFreeCreate.status, 201, JSON.stringify(goodFreeCreate.body));
  const goodFreeId = String(objectBody(goodFreeCreate.body).id);

  const badFreePatch = await adminClient.request('PATCH', `/api/v1/courses/${goodFreeId}`, {
    package_units: 4,
    version: 1,
    reason: 'Attempt invalid free 4-unit patch',
  });
  assert.equal(badFreePatch.status, 422, JSON.stringify(badFreePatch.body));

  // Dead /api/v1/exams/placement-test endpoint is removed -> 404
  const deadPlacement = await paid2Client.request('GET', '/api/v1/exams/placement-test');
  assert.equal(deadPlacement.status, 404);

  // Prepare mentor + availability
  await ctx.fixtures.query(
    `UPDATE teacher_profiles SET default_meeting_url = 'https://meet.google.com/plan1-check', is_listed_publicly = TRUE WHERE user_id = $1`,
    [teacherActor.id],
  );
  const start = new Date(ctx.clock.now().getTime() + 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)`,
    [randomUUID(), teacherActor.id, start, end],
  );

  // Review Focus #2: Student with a paid 2-unit standard course STILL has trial_used = false and can claim 1 complimentary trial
  const paid2UnitCourseId = randomUUID();
  const paidTrialEligibleCourseId = randomUUID();
  const diagnosticCourseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id,code,title,package_units,price_vnd,onboarding_policy,is_trial_eligible,active) VALUES
       ($1,$4,'Gói tăng tốc 2 buổi (trả phí)',2,500000,'flexible',FALSE,TRUE),
       ($2,$5,'IELTS Intensive (hỗ trợ học thử)',12,4800000,'flexible',TRUE,TRUE),
       ($3,$6,'IELTS Academic Diagnostic',12,4200000,'diagnostic_required',TRUE,TRUE)`,
    [
      paid2UnitCourseId,
      paidTrialEligibleCourseId,
      diagnosticCourseId,
      'MINI2-' + randomUUID().slice(0, 6),
      'IELTS-PRO-' + randomUUID().slice(0, 6),
      'DIAG-' + randomUUID().slice(0, 6),
    ],
  );

  const std2Res = await paid2Client.request(
    'POST',
    requestPath,
    {
      course_id: paid2UnitCourseId,
      mentor_id: teacherActor.id,
      request_kind: 'standard',
    },
    write(),
  );
  assert.equal(std2Res.status, 201, JSON.stringify(std2Res.body));

  const catalogAfterPaid2 = objectBody((await paid2Client.request('GET', catalogPath)).body);
  assert.equal(
    catalogAfterPaid2.trial_used,
    false,
    'paid 2-unit standard enrollment must NOT mark trial_used = true',
  );

  // Now claim 1 complimentary trial on a non-TRIAL code paid course flagged is_trial_eligible = TRUE
  const claimTrialRes = await paid2Client.request(
    'POST',
    requestPath,
    {
      course_id: paidTrialEligibleCourseId,
      mentor_id: teacherActor.id,
      request_kind: 'trial',
    },
    write(),
  );
  assert.equal(claimTrialRes.status, 201, JSON.stringify(claimTrialRes.body));

  const catalogAfterRealTrial = objectBody((await paid2Client.request('GET', catalogPath)).body);
  assert.equal(catalogAfterRealTrial.trial_used, true);

  const secondTrialBlocked = await paid2Client.request(
    'POST',
    requestPath,
    {
      course_id: goodFreeId,
      mentor_id: teacherActor.id,
      request_kind: 'trial',
    },
    write(),
  );
  assert.equal(secondTrialBlocked.status, 409);
  assert.equal(objectBody(secondTrialBlocked.body).code, 'TRIAL_ALREADY_USED');

  // Task 1.2: Completed entry assessment avoids diagnostic_required double-gating on self-enrollment
  await ctx.fixtures.query(
    `INSERT INTO first_conversation_sessions(student_id, admission_id, step, offer_pending, answers)
     VALUES ($1, NULL, 'portrait', FALSE, '{"goal":"ielts"}'::jsonb)`,
    [assessedStudent.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO first_conversation_assessments(student_id, blueprint, evidence_revision, listening_result)
     VALUES ($1, 'quick-check-v1', 1, '{"gist":2,"details":2}'::jsonb)`,
    [assessedStudent.id],
  );

  const assessedEnrollRes = await assessedClient.request(
    'POST',
    requestPath,
    {
      course_id: diagnosticCourseId,
      mentor_id: teacherActor.id,
      request_kind: 'trial',
    },
    write(),
  );
  assert.equal(assessedEnrollRes.status, 201, JSON.stringify(assessedEnrollRes.body));
  const assessedEnrollmentId = String(objectBody(assessedEnrollRes.body).enrollment_id);
  const assessedEnrollment = objectBody(
    (await assessedClient.request('GET', `/api/v1/enrollments/${assessedEnrollmentId}`)).body,
  );
  assert.equal(
    assessedEnrollment.onboarding_status,
    'ready',
    'student with completed entry assessment must NOT be re-gated into awaiting_diagnostic',
  );

  // Control: student WITHOUT entry assessment self-enrolling in diagnostic_required course still starts awaiting_diagnostic
  const unassessedEnrollRes = await unassessedClient.request(
    'POST',
    requestPath,
    {
      course_id: diagnosticCourseId,
      mentor_id: teacherActor.id,
      request_kind: 'trial',
    },
    write(),
  );
  assert.equal(unassessedEnrollRes.status, 201, JSON.stringify(unassessedEnrollRes.body));
  const unassessedEnrollmentId = String(objectBody(unassessedEnrollRes.body).enrollment_id);
  const unassessedEnrollment = objectBody(
    (await unassessedClient.request('GET', `/api/v1/enrollments/${unassessedEnrollmentId}`)).body,
  );
  assert.equal(unassessedEnrollment.onboarding_status, 'awaiting_diagnostic');
});

test('manual admin payment confirmation triggers atomic trial-to-paid PCE transfer and 2nd deferred standard course bootstraps its own framework on settlement', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());

  const adminActor = await ctx.actor('admin');
  const studentActor = await ctx.actor('student');
  const teacherActor = await ctx.actor('teacher');
  const adminClient = await ctx.client(adminActor);
  const studentClient = await ctx.client(studentActor);

  await ctx.fixtures.query(
    `UPDATE teacher_profiles SET default_meeting_url = 'https://meet.google.com/manual-confirm-pce', is_listed_publicly = TRUE WHERE user_id = $1`,
    [teacherActor.id],
  );
  const start = new Date(ctx.clock.now().getTime() + 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)`,
    [randomUUID(), teacherActor.id, start, end],
  );

  const trialCourseId = randomUUID();
  const paidCourse1Id = randomUUID();
  const paidCourse2Id = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id,code,title,package_units,price_vnd,is_trial_eligible,active) VALUES
       ($1,$4,'Học thử 1 buổi',1,0,TRUE,TRUE),
       ($2,$5,'Khóa trả phí 1',8,2400000,FALSE,TRUE),
       ($3,$6,'Khóa trả phí 2',8,2800000,FALSE,TRUE)`,
    [
      trialCourseId,
      paidCourse1Id,
      paidCourse2Id,
      'TR1-' + randomUUID().slice(0, 6),
      'PD1-' + randomUUID().slice(0, 6),
      'PD2-' + randomUUID().slice(0, 6),
    ],
  );

  // 1. Student claims free trial -> PCE framework created on trialEnrollmentId
  const trialRes = await studentClient.request(
    'POST',
    requestPath,
    { course_id: trialCourseId, mentor_id: teacherActor.id, request_kind: 'trial' },
    write(),
  );
  assert.equal(trialRes.status, 201, JSON.stringify(trialRes.body));
  const trialEnrollmentId = String(objectBody(trialRes.body).enrollment_id);
  await ctx.app.get(PceAsyncTriggerService).drain();

  // 2. Student creates TWO unpaid checkouts while trial is active: Course 1 ('upgrade') + Course 2 ('standard')
  const paid1Res = await studentClient.request(
    'POST',
    requestPath,
    { course_id: paidCourse1Id, mentor_id: teacherActor.id, request_kind: 'upgrade' },
    write(),
  );
  assert.equal(paid1Res.status, 201, JSON.stringify(paid1Res.body));
  const paid1EnrollmentId = String(objectBody(paid1Res.body).enrollment_id);

  const paid2Res = await studentClient.request(
    'POST',
    requestPath,
    { course_id: paidCourse2Id, mentor_id: teacherActor.id, request_kind: 'standard' },
    write(),
  );
  assert.equal(paid2Res.status, 201, JSON.stringify(paid2Res.body));
  const paid2EnrollmentId = String(objectBody(paid2Res.body).enrollment_id);

  // Neither unpaid enrollment has a framework yet; trial framework remains intact on trialEnrollmentId
  const beforeFws = await ctx.fixtures.query<{ id: string; enrollment_id: string | null }>(
    `SELECT id, enrollment_id FROM curriculum_frameworks WHERE student_id = $1 AND status <> 'superseded'`,
    [studentActor.id],
  );
  assert.equal(beforeFws.rows.length, 1);
  const trialFwId = beforeFws.rows[0]?.id;
  assert.equal(beforeFws.rows[0]?.enrollment_id, trialEnrollmentId);

  // 3. Admin confirms manual payment for paid1EnrollmentId -> trial framework transfers atomically to paid1EnrollmentId
  const p1Create = await adminClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: paid1EnrollmentId,
      amount_vnd: 2_400_000,
      credit_units: 8,
      method: 'bank_transfer',
      reference: `MAN1-${randomUUID().slice(0, 8)}`,
    },
    write(),
  );
  assert.equal(p1Create.status, 201, JSON.stringify(p1Create.body));
  const p1Confirm = await adminClient.request(
    'POST',
    `/api/v1/payment-records/${String(objectBody(p1Create.body).id)}/confirmations`,
    { version: 1, reason: 'Admin manual confirm Course 1' },
    write(),
  );
  assert.equal(p1Confirm.status, 200, JSON.stringify(p1Confirm.body));

  const paid1Roadmap = objectBody(
    (
      await studentClient.request(
        'GET',
        `/api/v1/student/pce/roadmap?enrollment_id=${paid1EnrollmentId}`,
      )
    ).body,
  );
  assert.equal((paid1Roadmap.framework as Record<string, unknown>).id, trialFwId);

  // 4. Admin confirms manual payment for paid2EnrollmentId ('standard') -> bootstraps its own distinct PCE framework
  const p2Create = await adminClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: paid2EnrollmentId,
      amount_vnd: 2_800_000,
      credit_units: 8,
      method: 'bank_transfer',
      reference: `MAN2-${randomUUID().slice(0, 8)}`,
    },
    write(),
  );
  assert.equal(p2Create.status, 201, JSON.stringify(p2Create.body));
  const p2Confirm = await adminClient.request(
    'POST',
    `/api/v1/payment-records/${String(objectBody(p2Create.body).id)}/confirmations`,
    { version: 1, reason: 'Admin manual confirm Course 2' },
    write(),
  );
  assert.equal(p2Confirm.status, 200, JSON.stringify(p2Confirm.body));
  await ctx.app.get(PceAsyncTriggerService).drain();

  const paid2Roadmap = objectBody(
    (
      await studentClient.request(
        'GET',
        `/api/v1/student/pce/roadmap?enrollment_id=${paid2EnrollmentId}`,
      )
    ).body,
  );
  const paid2Fw = paid2Roadmap.framework as Record<string, unknown> | null;
  assert.ok(paid2Fw, '2nd paid standard course must bootstrap its own PCE framework on payment');
  assert.notEqual(paid2Fw.id, trialFwId);
});
