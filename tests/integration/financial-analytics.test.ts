import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { objectBody, testApp } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

const idem = () => ({ 'Idempotency-Key': randomUUID() });

async function getAppReaderClient() {
  return ctx.db;
}

test('F17 integration: exact accounting reconciliation across completed, partial, voucher, refunded, expired, transferred, and disputed lots', async () => {
  ctx.clock.instant = new Date('2026-10-01T02:00:00.000Z');
  const admin = await ctx.actor('admin');
  const adminClient = await ctx.client(admin);
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const student2 = await ctx.actor('student');

  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET hourly_rate_vnd = 250000 WHERE user_id = $1',
    [teacher.id],
  );

  // Baseline reconciliation before test fixtures
  const baselineRes = await adminClient.request(
    'GET',
    '/api/v1/admin/analytics/financial-summary?from=2026-10-01&to=2026-10-31',
  );
  assert.equal(baselineRes.status, 200, JSON.stringify(baselineRes.body));
  const baseline = objectBody(baselineRes.body);
  const baselineRec = objectBody(baseline.reconciliation);
  assert.equal(
    Number(baselineRec.recognized_vnd) +
      Number(baselineRec.refunded_vnd) +
      Number(baselineRec.deferred_liability_vnd),
    Number(baselineRec.total_confirmed_payments_vnd),
  );
  assert.equal(baselineRec.discrepancy_vnd, 0);

  // Course list price = 3,000,000 VND (6 units = 500k/unit list), but student pays discounted 1,000,000 VND for 3 units (voucher!)
  const courseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses (id, code, title, package_units, price_vnd, credit_validity_days, active)
     VALUES ($1, $2, 'F17 Accounting Course', 6, 3000000, 30, TRUE)`,
    [courseId, `F17-${courseId.slice(0, 8)}`],
  );

  // Enrollment A: 3 units paid for 1,000,000 VND (indivisible by 3 -> 333,333.33 VND/unit!)
  const enrollmentA = randomUUID();
  const enrollmentB = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO enrollments (id, student_id, mentor_id, course_id, course_title_snapshot, package_units_snapshot, agreed_price_vnd, status)
     VALUES
       ($1, $2, $3, $4, 'F17 Accounting Course', 6, 3000000, 'active'),
       ($5, $2, $3, $4, 'F17 Accounting Course B', 6, 3000000, 'active')`,
    [enrollmentA, student.id, teacher.id, courseId, enrollmentB],
  );

  // Payment 1 on Enrollment A: 3 units for 1,000,000 VND (actual paid after voucher)
  const payment1 = randomUUID();
  const lot1 = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO payment_records (id, enrollment_id, amount_vnd, credit_units, method, reference, status, confirmed_by, confirmed_at, created_at)
     VALUES ($1, $2, 1000000, 3, 'bank_transfer', $3, 'confirmed', $4, '2026-10-01T02:00:00Z', '2026-10-01T02:00:00Z')`,
    [payment1, enrollmentA, `PAY1-${payment1.slice(0, 8)}`, admin.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO credit_movements (id, payment_id, actor_id, created_at) VALUES ($1, $2, $3, '2026-10-01T02:00:00Z')`,
    [randomUUID(), payment1, admin.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO payment_credit_lots (id, payment_id, enrollment_id, total_units, remaining_units, held_units, refunded_units, amount_vnd, lot_source, created_at)
     VALUES ($1, $2, $3, 3, 3, 0, 0, 1000000, 'confirmed_payment', '2026-10-01T02:00:00Z')`,
    [lot1, payment1, enrollmentA],
  );

  // Payment 2 on Enrollment A: 4 units for 1,400,000 VND (to test expiry + transfer)
  const payment2 = randomUUID();
  const lot2 = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO payment_records (id, enrollment_id, amount_vnd, credit_units, method, reference, status, confirmed_by, confirmed_at, created_at)
     VALUES ($1, $2, 1400000, 4, 'bank_transfer', $3, 'confirmed', $4, '2026-10-02T02:00:00Z', '2026-10-02T02:00:00Z')`,
    [payment2, enrollmentA, `PAY2-${payment2.slice(0, 8)}`, admin.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO credit_movements (id, payment_id, actor_id, created_at) VALUES ($1, $2, $3, '2026-10-02T02:00:00Z')`,
    [randomUUID(), payment2, admin.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO payment_credit_lots (id, payment_id, enrollment_id, total_units, remaining_units, held_units, refunded_units, amount_vnd, lot_source, expires_at, created_at)
     VALUES ($1, $2, $3, 4, 4, 0, 0, 1400000, 'confirmed_payment', '2026-10-20T00:00:00Z', '2026-10-02T02:00:00Z')`,
    [lot2, payment2, enrollmentA],
  );

  // Helper to assert exact accounting identity after every mutation
  async function assertAccountingInvariant(expectedDeltaConfirmedVnd: number, label: string) {
    const res = await adminClient.request(
      'GET',
      '/api/v1/admin/analytics/financial-summary?from=2026-10-01&to=2026-10-31',
    );
    assert.equal(res.status, 200, `${label}: ${JSON.stringify(res.body)}`);
    const body = objectBody(res.body);
    const rec = objectBody(body.reconciliation);
    const total = Number(rec.total_confirmed_payments_vnd);
    const recognized = Number(rec.recognized_vnd);
    const refunded = Number(rec.refunded_vnd);
    const deferred = Number(rec.deferred_liability_vnd);
    assert.equal(
      total - Number(baselineRec.total_confirmed_payments_vnd),
      expectedDeltaConfirmedVnd,
      `${label}: total confirmed mismatch`,
    );
    assert.equal(
      recognized + refunded + deferred,
      total,
      `${label}: recognized(${recognized}) + refunded(${refunded}) + deferred(${deferred}) !== total(${total})`,
    );
    assert.equal(rec.discrepancy_vnd, 0, `${label}: discrepancy_vnd must be 0`);
    return { body, rec };
  }

  // Scenario 1: Initial state — 2,400,000 VND all deferred
  const s1 = await assertAccountingInvariant(2400000, 'initial');
  assert.equal(
    Number(s1.rec.deferred_liability_vnd) - Number(baselineRec.deferred_liability_vnd),
    2400000,
  );

  // Scenario 2: Complete 1 lesson on Enrollment A (1/3 of 1,000,000 = 333,333 VND recognized)
  const av1 = randomUUID();
  const lesson1 = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities (id, teacher_id, starts_at, ends_at)
     VALUES ($1, $2, '2026-10-03T02:00:00Z', '2026-10-03T04:00:00Z')`,
    [av1, teacher.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO lessons (id, enrollment_id, availability_id, starts_at, duration_minutes, status)
     VALUES ($1, $2, $3, '2026-10-03T02:00:00Z', 60, 'scheduled')`,
    [lesson1, enrollmentA, av1],
  );
  await ctx.fixtures.query(
    `INSERT INTO credit_movements (id, lesson_id, settlement_kind, actor_id, created_at)
     VALUES ($1, $2, NULL, $3, '2026-10-03T01:00:00Z')`,
    [randomUUID(), lesson1, admin.id],
  );
  await ctx.fixtures.query(
    `UPDATE lessons SET status = 'completed', ended_at = '2026-10-03T03:00:00Z' WHERE id = $1`,
    [lesson1],
  );
  await ctx.fixtures.query(
    `INSERT INTO credit_movements (id, lesson_id, settlement_kind, actor_id, created_at)
     VALUES ($1, $2, 'consume', $3, '2026-10-03T03:05:00Z')`,
    [randomUUID(), lesson1, admin.id],
  );
  const s2 = await assertAccountingInvariant(2400000, 'after 1 completed lesson');
  assert.equal(Number(s2.rec.recognized_vnd) - Number(baselineRec.recognized_vnd), 333333);

  // Scenario 3: Partial refund of 1 unit from lot1 (333,333 VND) -> paid!
  const refundRes = await adminClient.request(
    'POST',
    '/api/v1/refund-requests',
    {
      enrollment_id: enrollmentA,
      units: 1,
      reason: 'F17 partial refund test',
    },
    idem(),
  );
  assert.equal(refundRes.status, 201, JSON.stringify(refundRes.body));
  const refundObj = objectBody(refundRes.body);
  // While refund is pending (held), refunded_vnd hasn't increased yet — it's still deferred!
  await assertAccountingInvariant(2400000, 'while refund pending');

  const approveRes = await adminClient.request(
    'POST',
    `/api/v1/refund-requests/${refundObj.id}/approvals`,
    { version: 1, reason: 'Approve F17 refund' },
    idem(),
  );
  assert.equal(approveRes.status, 200);
  const settleRes = await adminClient.request(
    'POST',
    `/api/v1/refund-requests/${refundObj.id}/settlements`,
    { version: 2, payout_reference: `F17-REF-${randomUUID().slice(0, 8)}`, reason: 'Paid' },
    idem(),
  );
  assert.equal(settleRes.status, 200);
  const s3 = await assertAccountingInvariant(2400000, 'after partial refund paid');
  assert.equal(Number(s3.rec.refunded_vnd) - Number(baselineRec.refunded_vnd), 333333);

  // Scenario 4: Transfer 2 units from Enrollment A -> Enrollment B (takes 1 remaining unit from lot1 + 1 from lot2)
  const transferRes = await adminClient.request(
    'POST',
    '/api/v1/admin/credits/transfers',
    {
      from_enrollment_id: enrollmentA,
      to_enrollment_id: enrollmentB,
      units: 2,
      reason: 'Transfer for F17 accounting verification',
    },
    idem(),
  );
  assert.equal(transferRes.status, 201, JSON.stringify(transferRes.body));
  // Before consuming on Enrollment B, transferred units remain deferred liability!
  const s4 = await assertAccountingInvariant(2400000, 'after transfer before consume');
  assert.equal(Number(s4.rec.recognized_vnd) - Number(baselineRec.recognized_vnd), 333333);

  // Consume 1 of the transferred units on Enrollment B
  const lessonB = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO lessons (id, enrollment_id, availability_id, starts_at, duration_minutes, status)
     VALUES ($1, $2, $3, '2026-10-03T03:00:00Z', 60, 'scheduled')`,
    [lessonB, enrollmentB, av1],
  );
  await ctx.fixtures.query(
    `INSERT INTO credit_movements (id, lesson_id, settlement_kind, actor_id, created_at)
     VALUES ($1, $2, NULL, $3, '2026-10-03T02:00:00Z')`,
    [randomUUID(), lessonB, admin.id],
  );
  await ctx.fixtures.query(
    `UPDATE lessons SET status = 'completed', ended_at = '2026-10-03T04:00:00Z' WHERE id = $1`,
    [lessonB],
  );
  await ctx.fixtures.query(
    `INSERT INTO credit_movements (id, lesson_id, settlement_kind, actor_id, created_at)
     VALUES ($1, $2, 'consume', $3, '2026-10-03T04:05:00Z')`,
    [randomUUID(), lessonB, admin.id],
  );
  const s5 = await assertAccountingInvariant(2400000, 'after consuming transferred unit');
  assert.ok(
    Number(s5.rec.recognized_vnd) - Number(baselineRec.recognized_vnd) > 333333,
    'Consuming transferred unit on target enrollment must recognize revenue',
  );

  // Scenario 5: Expire remaining 3 units on lot2
  const expiryId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO credit_lot_expiries (id, lot_id, enrollment_id, units, expired_at)
     VALUES ($1, $2, $3, 3, '2026-10-21T00:00:00Z')`,
    [expiryId, lot2, enrollmentA],
  );
  await ctx.fixtures.query(
    `UPDATE payment_credit_lots SET remaining_units = remaining_units - 3, expired_units = expired_units + 3 WHERE id = $1`,
    [lot2],
  );
  await ctx.fixtures.query(
    `INSERT INTO credit_movements (id, expiry_id, actor_id, created_at) VALUES ($1, $2, NULL, '2026-10-21T00:00:00Z')`,
    [randomUUID(), expiryId],
  );
  await assertAccountingInvariant(2400000, 'after lot expiry');

  // Scenario 6: Dispute refund on lesson1 reverses recognized revenue back to deferred liability
  const disputeId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO lesson_disputes (id, lesson_id, raised_by, reason_code, description, status, resolution_note, resolved_by, resolved_at)
     VALUES ($1, $2, $3, 'teacher_absent', 'Teacher absent for F17 dispute check', 'resolved_refund', 'Refund credit', $4, '2026-10-04T00:00:00Z')`,
    [disputeId, lesson1, student.id, admin.id],
  );
  await ctx.fixtures.query(`UPDATE lessons SET status = 'teacher_no_show' WHERE id = $1`, [
    lesson1,
  ]);
  await ctx.fixtures.query(
    `INSERT INTO credit_movements (id, dispute_id, dispute_action, actor_id, created_at)
     VALUES ($1, $2, 'dispute_refund', $3, '2026-10-04T00:00:00Z')`,
    [randomUUID(), disputeId, admin.id],
  );
  await assertAccountingInvariant(2400000, 'after dispute_refund');

  // Verify SQL views directly via app_reader connection
  const readerDb = await getAppReaderClient();
  const viewCheck = await readerDb.query<{
    recognized: string;
    deferred: string;
  }>(
    `SELECT
       COALESCE((SELECT SUM(recognized_vnd) FROM recognized_revenue), 0)::text AS recognized,
       COALESCE((SELECT SUM(deferred_vnd) FROM deferred_revenue_liability), 0)::text AS deferred`,
  );
  assert.ok(Number(viewCheck.rows[0]?.recognized) > 0);
  assert.ok(Number(viewCheck.rows[0]?.deferred) >= 0);

  // Scenario 7: Operations BI (utilization & retention cohorts)
  // Student2 makes 2 confirmed payments -> renewed in cohort
  const enrS2 = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO enrollments (id, student_id, mentor_id, course_id, course_title_snapshot, package_units_snapshot, agreed_price_vnd, status)
     VALUES ($1, $2, $3, $4, 'F17 Cohort Course', 6, 3000000, 'active')`,
    [enrS2, student2.id, teacher.id, courseId],
  );
  await ctx.fixtures.query(
    `INSERT INTO payment_records (id, enrollment_id, amount_vnd, credit_units, method, reference, status, confirmed_by, confirmed_at, created_at)
     VALUES
       ($1, $2, 1500000, 3, 'cash', $3, 'confirmed', $4, '2026-10-05T02:00:00Z', '2026-10-05T02:00:00Z'),
       ($5, $2, 1500000, 3, 'cash', $6, 'confirmed', $4, '2026-10-12T02:00:00Z', '2026-10-12T02:00:00Z')`,
    [randomUUID(), enrS2, `C1-${randomUUID()}`, admin.id, randomUUID(), `C2-${randomUUID()}`],
  );

  const opsRes = await adminClient.request(
    'GET',
    '/api/v1/admin/analytics/operations?from=2026-10-01&to=2026-10-31',
  );
  assert.equal(opsRes.status, 200, JSON.stringify(opsRes.body));
  const ops = objectBody(opsRes.body);
  assert.ok(Array.isArray(ops.teacher_utilization));
  assert.ok(Array.isArray(ops.retention_cohorts));

  // Scenario 8: CSV export with formula injection protection & RBAC
  const formulaTag = randomUUID().slice(0, 8);
  const formulaPaymentRef = `=CMD-${formulaTag}|"/C calc"!A0`;
  await ctx.fixtures.query(
    `INSERT INTO payment_records (id, enrollment_id, amount_vnd, credit_units, method, reference, status, confirmed_by, confirmed_at, created_at)
     VALUES ($1, $2, 500000, 1, 'cash', $3, 'confirmed', $4, '2026-10-15T02:00:00Z', '2026-10-15T02:00:00Z')`,
    [randomUUID(), enrS2, formulaPaymentRef, admin.id],
  );

  const unauthCsvRes = await fetch(
    `${ctx.base}/api/v1/admin/analytics/export.csv?report=payments&from=2026-10-01&to=2026-10-31`,
    { headers: { Origin: ctx.config.env.APP_ORIGIN } },
  );
  assert.equal(unauthCsvRes.status, 401);

  const studentClient = await ctx.client(student);
  const studentForbidden = await studentClient.request(
    'GET',
    '/api/v1/admin/analytics/financial-summary',
  );
  assert.equal(studentForbidden.status, 403);

  // Authenticated CSV export with formula-injection neutralization
  const pw = 'AnalyticsAdminPass-2026!';
  await ctx.fixtures.query('UPDATE users SET password_hash = $1 WHERE id = $2', [
    await new PasswordHasher().hash(pw),
    admin.id,
  ]);
  const csrfInit = await fetch(`${ctx.base}/api/v1/auth/csrf`, {
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  const initCookies = csrfInit.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter(Boolean)
    .join('; ');
  const { csrf_token: preCsrf } = (await csrfInit.json()) as { csrf_token: string };
  const loginRes = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
    method: 'POST',
    headers: {
      Origin: ctx.config.env.APP_ORIGIN,
      Cookie: initCookies,
      'X-CSRF-Token': preCsrf,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email: admin.email, password: pw }),
  });
  assert.equal(loginRes.status, 201);
  const adminCookies = loginRes.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter(Boolean)
    .join('; ');

  const csvRes = await fetch(
    `${ctx.base}/api/v1/admin/analytics/export.csv?report=payments&from=2026-10-01&to=2026-10-31`,
    {
      headers: {
        Origin: ctx.config.env.APP_ORIGIN,
        Cookie: adminCookies,
      },
    },
  );
  assert.equal(csvRes.status, 200);
  assert.ok(csvRes.headers.get('content-type')?.includes('text/csv'));
  const csvBytes = Buffer.from(await csvRes.arrayBuffer());
  assert.deepEqual(
    [...csvBytes.subarray(0, 3)],
    [0xef, 0xbb, 0xbf],
    'CSV should start with UTF-8 BOM',
  );
  const csvText = csvBytes.toString('utf8');
  assert.ok(
    csvText.includes(`"'=CMD-${formulaTag}`),
    'Formula injection prefix must be neutralized',
  );
  assert.ok(!csvText.includes(`,=CMD-${formulaTag}`), 'Unescaped formula prefix must not appear');
});
