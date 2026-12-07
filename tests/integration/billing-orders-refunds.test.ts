import { strict as assert } from 'node:assert';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, valueId } from '../helpers/test-app';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { BillingWorkerService } from '../../apps/api/src/modules/billing/billing-worker.service';
import {
  creditBalance,
  detailedCreditBalance,
} from '../../apps/api/src/modules/billing/billing.public';
import { verifyEmvQrCrc } from '../../apps/api/src/modules/billing/payment.policy';
import {
  creditLotsOutput,
  paymentOrderOutput,
  paymentOrderQuoteOutput,
  refundQuoteOutput,
  refundWithBalanceOutput,
  webhookEventOutput,
  webhookReceiptOutput,
} from '../../apps/api/src/modules/billing/billing.dto';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

function webhookSecret(): string {
  return ctx.config.env.BILLING_WEBHOOK_SECRET ?? 'fluentduo-sandbox-webhook-secret';
}

function signWebhookBody(payload: unknown, secret = webhookSecret()): { raw: string; sig: string } {
  const raw = JSON.stringify(payload);
  const sig = `sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`;
  return { raw, sig };
}

async function postWebhook(
  provider: string,
  payload: unknown,
  signature?: string,
): Promise<{ status: number; body: unknown }> {
  const raw = JSON.stringify(payload);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (signature !== undefined) headers['x-webhook-signature'] = signature;
  const res = await fetch(`${ctx.base}/api/v1/billing/webhooks/${provider}`, {
    method: 'POST',
    headers,
    body: raw,
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function createCourseAndEnrollment(
  adminClient: Awaited<ReturnType<typeof ctx.client>>,
  studentId: string,
  teacherId: string,
  packageUnits = 8,
  priceVnd = 2_400_000,
) {
  const course = await adminClient.request('POST', '/api/v1/courses', {
    code: `BIL-${randomUUID().slice(0, 12)}`,
    title: 'Billing Integration Course',
    package_units: packageUnits,
    price_vnd: priceVnd,
  });
  assert.equal(course.status, 201, JSON.stringify(course.body));
  const enrollment = await adminClient.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: studentId,
      mentor_id: teacherId,
      course_id: valueId(course.body),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollment.status, 201, JSON.stringify(enrollment.body));
  return valueId(enrollment.body);
}

test('H1–H3: VietQR order creation, server VND pricing, expiry, signed webhook matching & idempotent deduplication', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const stranger = await ctx.actor('student');

  const a = await ctx.client(admin);
  const s = await ctx.client(student);
  const o = await ctx.client(stranger);

  const enrollmentId = await createCourseAndEnrollment(a, student.id, teacher.id, 3, 1_000_000);

  const quotePath = `/api/v1/enrollments/${enrollmentId}/payment-order-quote`;
  const quoted = await s.request('GET', quotePath + '?credit_units=1');
  assert.equal(quoted.status, 200);
  const quote = paymentOrderQuoteOutput.parse(quoted.body);
  assert.equal(quote.amount_vnd, 333_333);
  assert.equal(quote.available, true);
  assert.equal(quote.credit_units, 1);
  assert.equal(quote.can_choose_credit_units, true);
  assert.equal((await s.request('GET', quotePath + '?credit_units=0')).status, 422);
  assert.equal((await o.request('GET', quotePath)).status, 404);

  // Zero-price course cannot create payment orders
  const freeEnrollmentId = await createCourseAndEnrollment(a, student.id, teacher.id, 1, 0);
  const freeQuote = await s.request(
    'GET',
    `/api/v1/enrollments/${freeEnrollmentId}/payment-order-quote`,
  );
  assert.equal(freeQuote.status, 200);
  assert.equal(paymentOrderQuoteOutput.parse(freeQuote.body).available, false);
  assert.equal(paymentOrderQuoteOutput.parse(freeQuote.body).amount_vnd, null);
  const freeOrder = await s.request(
    'POST',
    '/api/v1/payment-orders',
    { enrollment_id: freeEnrollmentId, credit_units: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(freeOrder.status, 422);

  // Student creates VietQR payment order (1 of 3 units at 1,000,000 => 333,333 VND)
  const orderKey = randomUUID();
  const created = await s.request(
    'POST',
    '/api/v1/payment-orders',
    { enrollment_id: enrollmentId, credit_units: 1 },
    { 'Idempotency-Key': orderKey },
  );
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const order = paymentOrderOutput.parse(created.body);
  assert.equal(order.amount_vnd, 333_333);
  assert.equal(order.status, 'pending');
  assert.match(order.order_code, /^FD[A-Z0-9]{12}$/);
  assert.equal(verifyEmvQrCrc(order.qr_payload), true);

  // Idempotent replay returns exact same order
  const replay = await s.request(
    'POST',
    '/api/v1/payment-orders',
    { enrollment_id: enrollmentId, credit_units: 1 },
    { 'Idempotency-Key': orderKey },
  );
  assert.equal(replay.status, 201);
  assert.equal(valueId(replay.body), order.id);

  // Stranger cannot inspect or cancel student order (IDOR -> 404)
  assert.equal((await o.request('GET', `/api/v1/payment-orders/${order.id}`)).status, 404);

  // Invalid webhook signature fails 401 BEFORE DB touch
  const txId = `TX-${randomUUID()}`;
  const webhookPayload = {
    provider_tx_id: txId,
    account_number: ctx.config.env.BILLING_BANK_ACCOUNT,
    transfer_direction: 'in' as const,
    currency: 'VND',
    amount_vnd: order.amount_vnd,
    transfer_content: `MBVCB ${order.order_code} hoc phi`,
    occurred_at: '2026-10-24T00:05:00.000Z',
  };
  const badSig = await postWebhook(
    ctx.config.env.BILLING_WEBHOOK_PROVIDER,
    webhookPayload,
    'sha256=' + 'a'.repeat(64),
  );
  assert.equal(badSig.status, 401);
  const eventsAfterBadSig = await ctx.db.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM payment_webhook_events WHERE provider_tx_id=$1`,
    [txId],
  );
  assert.equal(eventsAfterBadSig.rows[0]?.n, 0);

  // Concurrent duplicate signed webhooks: matched once, duplicate=true, zero double-grant
  const { sig } = signWebhookBody(webhookPayload);
  const [r1, r2, r3] = await Promise.all([
    postWebhook(ctx.config.env.BILLING_WEBHOOK_PROVIDER, webhookPayload, sig),
    postWebhook(ctx.config.env.BILLING_WEBHOOK_PROVIDER, webhookPayload, sig),
    postWebhook(ctx.config.env.BILLING_WEBHOOK_PROVIDER, webhookPayload, sig),
  ]);
  for (const r of [r1, r2, r3]) {
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const parsed = webhookReceiptOutput.parse(r.body);
    assert.equal(parsed.status, 'matched');
    assert.equal(parsed.order_id, order.id);
  }
  const receipts = [r1, r2, r3].map((r) => webhookReceiptOutput.parse(r.body));
  assert.equal(receipts.filter((r) => !r.duplicate).length, 1);
  assert.equal(receipts.filter((r) => r.duplicate).length, 2);

  // Balance & order status reflect automatic settlement
  const fetchedOrder = paymentOrderOutput.parse(
    (await s.request('GET', `/api/v1/payment-orders/${order.id}`)).body,
  );
  assert.equal(fetchedOrder.status, 'paid');
  assert.ok(fetchedOrder.payment_id);
  assert.deepEqual(await creditBalance(ctx.db, enrollmentId), {
    available: 1,
    reserved: 0,
    consumed: 0,
  });

  // Expiry reflection & cancellation guard when Clock advances past expires_at
  const expOrderRes = await s.request(
    'POST',
    '/api/v1/payment-orders',
    { enrollment_id: enrollmentId, credit_units: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(expOrderRes.status, 201);
  const expOrder = paymentOrderOutput.parse(expOrderRes.body);
  ctx.clock.instant = new Date(Date.parse(expOrder.expires_at) + 1000);
  const expiredRead = paymentOrderOutput.parse(
    (await s.request('GET', `/api/v1/payment-orders/${expOrder.id}`)).body,
  );
  assert.equal(expiredRead.status, 'expired');
  const cancelExpired = await s.request(
    'POST',
    `/api/v1/payment-orders/${expOrder.id}/cancellations`,
    { version: expOrder.version, reason: 'Cancel after expiry' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cancelExpired.status, 409);
});

test('H3–H4: Exception queue classification, manual admin reconciliation/ignore & startup worker recovery', async () => {
  ctx.clock.instant = new Date('2026-10-24T01:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(admin);
  const s = await ctx.client(student);
  const enrollmentId = await createCourseAndEnrollment(a, student.id, teacher.id, 4, 2_000_000);

  const order1 = paymentOrderOutput.parse(
    (
      await s.request(
        'POST',
        '/api/v1/payment-orders',
        { enrollment_id: enrollmentId, credit_units: 2 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  const order2 = paymentOrderOutput.parse(
    (
      await s.request(
        'POST',
        '/api/v1/payment-orders',
        { enrollment_id: enrollmentId, credit_units: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );

  // Student cannot access admin webhook queue
  assert.equal((await s.request('GET', '/api/v1/billing/webhook-events')).status, 403);

  // 1) Missing order code -> needs_review ORDER_CODE_NOT_FOUND
  const missingPayload = {
    provider_tx_id: `TX-MISS-${randomUUID()}`,
    account_number: ctx.config.env.BILLING_BANK_ACCOUNT,
    transfer_direction: 'in' as const,
    currency: 'VND',
    amount_vnd: order1.amount_vnd,
    transfer_content: 'Chuyen khoan hoc phi tieng Anh',
    occurred_at: '2026-10-24T01:05:00.000Z',
  };
  const missingRes = await postWebhook(
    ctx.config.env.BILLING_WEBHOOK_PROVIDER,
    missingPayload,
    signWebhookBody(missingPayload).sig,
  );
  assert.equal(missingRes.status, 200);
  const missingReceipt = webhookReceiptOutput.parse(missingRes.body);
  assert.equal(missingReceipt.status, 'needs_review');
  assert.equal(missingReceipt.exception_code, 'ORDER_CODE_NOT_FOUND');

  // 2) Ambiguous order codes -> needs_review AMBIGUOUS_ORDER_CODE
  const ambigPayload = {
    provider_tx_id: `TX-AMB-${randomUUID()}`,
    account_number: ctx.config.env.BILLING_BANK_ACCOUNT,
    transfer_direction: 'in' as const,
    currency: 'VND',
    amount_vnd: order1.amount_vnd,
    transfer_content: `${order1.order_code} ${order2.order_code}`,
    occurred_at: '2026-10-24T01:05:00.000Z',
  };
  const ambigRes = await postWebhook(
    ctx.config.env.BILLING_WEBHOOK_PROVIDER,
    ambigPayload,
    signWebhookBody(ambigPayload).sig,
  );
  assert.equal(webhookReceiptOutput.parse(ambigRes.body).exception_code, 'AMBIGUOUS_ORDER_CODE');

  // 3) Amount mismatch -> needs_review AMOUNT_MISMATCH
  const mismatchPayload = {
    provider_tx_id: `TX-AMT-${randomUUID()}`,
    account_number: ctx.config.env.BILLING_BANK_ACCOUNT,
    transfer_direction: 'in' as const,
    currency: 'VND',
    amount_vnd: order2.amount_vnd + 10_000,
    transfer_content: order2.order_code,
    occurred_at: '2026-10-24T01:05:00.000Z',
  };
  const mismatchRes = await postWebhook(
    ctx.config.env.BILLING_WEBHOOK_PROVIDER,
    mismatchPayload,
    signWebhookBody(mismatchPayload).sig,
  );
  assert.equal(webhookReceiptOutput.parse(mismatchRes.body).exception_code, 'AMOUNT_MISMATCH');

  // Admin reconciles the missing-code event to order1 -> grants 2 units
  const queue = z
    .object({ items: z.array(webhookEventOutput), next_cursor: z.string().nullable() })
    .parse((await a.request('GET', '/api/v1/billing/webhook-events?status=needs_review')).body);
  const missingEvent = queue.items.find((e) => e.id === missingReceipt.id);
  assert.ok(missingEvent);
  const reconciled = await a.request(
    'POST',
    `/api/v1/billing/webhook-events/${missingEvent.id}/resolutions`,
    {
      action: 'reconcile',
      order_id: order1.id,
      version: missingEvent.version,
      reason: 'Matched bank statement manually',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(reconciled.status, 200, JSON.stringify(reconciled.body));
  assert.equal(webhookEventOutput.parse(reconciled.body).status, 'reconciled');
  assert.deepEqual(await creditBalance(ctx.db, enrollmentId), {
    available: 2,
    reserved: 0,
    consumed: 0,
  });

  // Admin ignores the ambiguous event
  const ambigEvent = queue.items.find((e) => e.id === webhookReceiptOutput.parse(ambigRes.body).id);
  assert.ok(ambigEvent);
  const ignored = await a.request(
    'POST',
    `/api/v1/billing/webhook-events/${ambigEvent.id}/resolutions`,
    { action: 'ignore', version: ambigEvent.version, reason: 'Duplicate manual transfer' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(ignored.status, 200);
  assert.equal(webhookEventOutput.parse(ignored.body).status, 'ignored');

  // Worker recovers a stranded 'received' event safely
  const strandedId = randomUUID();
  const strandedTx = `TX-WORK-${randomUUID()}`;
  await ctx.fixtures.query(
    `INSERT INTO payment_webhook_events (
       id, provider, account_number, provider_tx_id, amount_vnd, transfer_content,
       occurred_at, raw_payload, status, verification_mode
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'received','sandbox_fixture')`,
    [
      strandedId,
      ctx.config.env.BILLING_WEBHOOK_PROVIDER,
      ctx.config.env.BILLING_BANK_ACCOUNT,
      strandedTx,
      order2.amount_vnd,
      order2.order_code,
      '2026-10-24T01:06:00.000Z',
      JSON.stringify({ transfer_direction: 'in', currency: 'VND' }),
    ],
  );
  const worker = ctx.app.get(BillingWorkerService);
  const recoveredCount = await worker.recoverPendingEvents();
  assert.ok(recoveredCount >= 1);
  assert.deepEqual(await creditBalance(ctx.db, enrollmentId), {
    available: 3,
    reserved: 0,
    consumed: 0,
  });
});

test('F1–F3: legacy lot block + verification, FIFO pro-rata refunds, holds, uncertain-transfer & settlement race', async () => {
  ctx.clock.instant = new Date('2026-10-24T02:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(admin);
  const s = await ctx.client(student);
  const enrollmentId = await createCourseAndEnrollment(a, student.id, teacher.id, 3, 1_000_000);

  // Confirm a legacy payment and insert a legacy_unreconciled lot (simulating 0015 backfill)
  const billing = ctx.app.get(BillingService);
  const legacyPayment = await billing.create(
    admin,
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1_000_000,
      credit_units: 3,
      method: 'cash',
      reference: `LEGACY-${randomUUID()}`,
    },
    randomUUID(),
  );
  const legacyPaymentId = valueId(legacyPayment.body);
  await billing.action(
    admin,
    legacyPaymentId,
    { version: 1, reason: 'Cash receipt' },
    'confirm',
    randomUUID(),
  );
  // Replace the newly minted confirmed lot via migrator fixture to simulate a pre-0021 legacy backfill
  // (guard_payment_credit_lot_update intentionally forbids downgrading confirmed_payment via UPDATE).
  const removedLot = (
    await ctx.fixtures.query<{
      id: string;
      enrollment_id: string;
      total_units: number;
      remaining_units: number;
      held_units: number;
      refunded_units: number;
      amount_vnd: string;
      created_at: Date;
    }>(
      `DELETE FROM payment_credit_lots
       WHERE payment_id=$1
       RETURNING id, enrollment_id, total_units, remaining_units, held_units, refunded_units, amount_vnd, created_at`,
      [legacyPaymentId],
    )
  ).rows[0];
  assert.ok(removedLot);
  await ctx.fixtures.query(
    `INSERT INTO payment_credit_lots (
       id, payment_id, enrollment_id, total_units, remaining_units, held_units, refunded_units, amount_vnd, lot_source, created_at
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'legacy_unreconciled',$9)`,
    [
      removedLot.id,
      legacyPaymentId,
      removedLot.enrollment_id,
      removedLot.total_units,
      removedLot.remaining_units,
      removedLot.held_units,
      removedLot.refunded_units,
      removedLot.amount_vnd,
      removedLot.created_at,
    ],
  );

  // Quote reports legacy_blocked=true; refund creation throws 409 LEGACY_LOT_RECONCILIATION_REQUIRED
  const studentBank = {
    bank_bin: '970436',
    bank_name: 'Vietcombank',
    bank_account_number: '0123456789',
    bank_account_holder: 'NGUYEN VAN HOC VIEN',
  };
  const blockedQuote = refundQuoteOutput.parse(
    (await s.request('GET', `/api/v1/enrollments/${enrollmentId}/refund-quote?units=2`)).body,
  );
  assert.equal(blockedQuote.legacy_blocked, true);
  assert.deepEqual(blockedQuote.blocking_payment_ids, [legacyPaymentId]);
  const blockedReq = await s.request(
    'POST',
    '/api/v1/refund-requests',
    {
      enrollment_id: enrollmentId,
      units: 2,
      reason: 'Request while legacy blocked',
      ...studentBank,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(blockedReq.status, 409);
  assert.equal(
    z.object({ code: z.string() }).parse(blockedReq.body).code,
    'LEGACY_LOT_RECONCILIATION_REQUIRED',
  );

  // Admin verifies the legacy lot -> unblocks FIFO refunds
  const verifiedRes = await a.request(
    'POST',
    `/api/v1/payment-records/${legacyPaymentId}/lot-verifications`,
    { version: 2, reason: 'Verified legacy cash ledger' },
  );
  assert.equal(verifiedRes.status, 200, JSON.stringify(verifiedRes.body));

  // Add second confirmed lot (2 units @ 800,000 VND)
  ctx.clock.instant = new Date('2026-10-24T02:05:00.000Z');
  const secondPay = await billing.create(
    admin,
    {
      enrollment_id: enrollmentId,
      amount_vnd: 800_000,
      credit_units: 2,
      method: 'bank_transfer',
      reference: `SECOND-${randomUUID()}`,
    },
    randomUUID(),
  );
  await billing.action(
    admin,
    valueId(secondPay.body),
    { version: 1, reason: 'Second lot receipt' },
    'confirm',
    randomUUID(),
  );

  // Quote for 4 units across 3-unit (1,000,000) + 2-unit (800,000) => 1,000,000 + 400,000 = 1,400,000
  const quote4 = refundQuoteOutput.parse(
    (await s.request('GET', `/api/v1/enrollments/${enrollmentId}/refund-quote?units=4`)).body,
  );
  assert.equal(quote4.legacy_blocked, false);
  assert.equal(quote4.amount_vnd, 1_400_000);
  assert.equal(quote4.allocations.length, 2);

  // Student refund request without bank payout account fails 422 VALIDATION_FAILED
  const missingBankRes = await s.request(
    'POST',
    '/api/v1/refund-requests',
    { enrollment_id: enrollmentId, units: 1, reason: 'Missing bank fields' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(missingBankRes.status, 422, JSON.stringify(missingBankRes.body));
  assert.equal(z.object({ code: z.string() }).parse(missingBankRes.body).code, 'VALIDATION_FAILED');

  // Student submits refund for 2 units from Lot 1 (floor(1,000,000*2/3) = 666,666 VND)
  const r1Res = await s.request(
    'POST',
    '/api/v1/refund-requests',
    { enrollment_id: enrollmentId, units: 2, reason: 'Schedule change', ...studentBank },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(r1Res.status, 201, JSON.stringify(r1Res.body));
  const r1 = refundWithBalanceOutput.parse(r1Res.body);
  assert.equal(r1.amount_vnd, 666_666);
  assert.equal(r1.bank_bin, studentBank.bank_bin);
  assert.equal(r1.bank_name, studentBank.bank_name);
  assert.equal(r1.bank_account_number, studentBank.bank_account_number);
  assert.equal(r1.bank_account_holder, studentBank.bank_account_holder);
  assert.deepEqual(r1.balance, {
    available: 3,
    lesson_reserved: 0,
    refund_held: 2,
    consumed: 0,
    refunded: 0,
  });

  // Closing enrollment while refund is held is rejected (409 ACTIVE_LESSONS)
  const closeBlocked = await a.request('PATCH', `/api/v1/enrollments/${enrollmentId}`, {
    status: 'closed',
    version: 1,
    reason: 'Attempt close while refund held',
  });
  assert.equal(closeBlocked.status, 409);

  // Admin approves -> marks uncertain-transfer (hold preserved!) -> settles with payout_reference
  const approved = refundWithBalanceOutput.parse(
    (
      await a.request(
        'POST',
        `/api/v1/refund-requests/${r1.id}/approvals`,
        { version: r1.version, reason: 'Approved by finance' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(approved.status, 'approved');
  const uncertain = refundWithBalanceOutput.parse(
    (
      await a.request('POST', `/api/v1/refund-requests/${r1.id}/uncertain-transfers`, {
        version: approved.version,
        reason: 'Bank transfer timeout, awaiting trace',
      })
    ).body,
  );
  assert.equal(uncertain.status, 'reconciliation_required');
  assert.equal(uncertain.balance.refund_held, 2);

  const payoutRef = `PAYOUT-${randomUUID()}`;
  const settled = refundWithBalanceOutput.parse(
    (
      await a.request(
        'POST',
        `/api/v1/refund-requests/${r1.id}/settlements`,
        {
          version: uncertain.version,
          payout_reference: payoutRef,
          reason: 'Bank confirmed payout',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(settled.status, 'paid');
  assert.equal(settled.bank_name, studentBank.bank_name);
  assert.equal(settled.bank_account_number, studentBank.bank_account_number);
  assert.equal(settled.bank_account_holder, studentBank.bank_account_holder);
  assert.deepEqual(settled.balance, {
    available: 3,
    lesson_reserved: 0,
    refund_held: 0,
    consumed: 0,
    refunded: 2,
  });

  // Admin (billing.manage) can still create a refund on behalf of student without bank fields
  const adminCreatedRes = await a.request(
    'POST',
    '/api/v1/refund-requests',
    { enrollment_id: enrollmentId, units: 1, reason: 'Admin-created refund without bank fields' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(adminCreatedRes.status, 201, JSON.stringify(adminCreatedRes.body));
  const adminCreated = refundWithBalanceOutput.parse(adminCreatedRes.body);
  assert.equal(adminCreated.bank_name, null);
  assert.equal(adminCreated.bank_account_number, null);
  assert.equal(adminCreated.bank_account_holder, null);
  const adminCancelled = await a.request(
    'POST',
    `/api/v1/refund-requests/${adminCreated.id}/cancellations`,
    { version: adminCreated.version, reason: 'Release admin test hold' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(adminCancelled.status, 200);

  // Remaining 1 unit of Lot 1 gives exact 333,334 VND (so 666,666 + 333,334 = 1,000,000 VND!)
  const r2 = refundWithBalanceOutput.parse(
    (
      await s.request(
        'POST',
        '/api/v1/refund-requests',
        {
          enrollment_id: enrollmentId,
          units: 1,
          reason: 'Remaining unit of lot 1',
          ...studentBank,
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(r2.amount_vnd, 333_334);

  // Student cancels r2 -> releases hold back to available = 3
  const cancelled = refundWithBalanceOutput.parse(
    (
      await s.request(
        'POST',
        `/api/v1/refund-requests/${r2.id}/cancellations`,
        { version: r2.version, reason: 'Keep studying' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(cancelled.status, 'cancelled');
  assert.deepEqual(await detailedCreditBalance(ctx.db, enrollmentId), {
    available: 3,
    lesson_reserved: 0,
    refund_held: 0,
    consumed: 0,
    refunded: 2,
  });

  // Concurrent refund race for all 3 remaining units: only 1 succeeds!
  const [race1, race2] = await Promise.all([
    s.request(
      'POST',
      '/api/v1/refund-requests',
      { enrollment_id: enrollmentId, units: 3, reason: 'Race A', ...studentBank },
      { 'Idempotency-Key': randomUUID() },
    ),
    s.request(
      'POST',
      '/api/v1/refund-requests',
      { enrollment_id: enrollmentId, units: 3, reason: 'Race B', ...studentBank },
      { 'Idempotency-Key': randomUUID() },
    ),
  ]);
  const statuses = [race1.status, race2.status].sort((x, y) => x - y);
  assert.deepEqual(statuses, [201, 409]);

  // Verify credit lots endpoint
  const lotsView = creditLotsOutput.parse(
    (await s.request('GET', `/api/v1/enrollments/${enrollmentId}/credit-lots`)).body,
  );
  assert.equal(lotsView.legacy_blocked, false);
  assert.equal(lotsView.lots.length, 2);
  assert.equal(lotsView.lots[0]?.payment_version, 2);

  // Verify credit ledger preserves backward-compatible totals while exposing detailed_totals
  const ledgerRes = await s.request(
    'GET',
    `/api/v1/enrollments/${enrollmentId}/credit-ledger?limit=1`,
  );
  assert.equal(ledgerRes.status, 200);
  const ledgerBody = ledgerRes.body as Record<string, unknown>;
  assert.deepEqual(ledgerBody.totals, { available: 0, reserved: 3, consumed: 0 });
  assert.deepEqual(ledgerBody.detailed_totals, {
    available: 0,
    lesson_reserved: 0,
    refund_held: 3,
    consumed: 0,
    refunded: 2,
  });
});
