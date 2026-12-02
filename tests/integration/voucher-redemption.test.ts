import { strict as assert } from 'node:assert';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { testApp, valueId } from '../helpers/test-app';
import { detailedCreditBalance } from '../../apps/api/src/modules/billing/billing.public';
import {
  paymentOrderOutput,
  paymentOrderQuoteOutput,
  promoVoucherOutput,
  referralApplyOutput,
  referralSummaryOutput,
  refundQuoteOutput,
  refundWithBalanceOutput,
  voucherValidationOutput,
  webhookReceiptOutput,
} from '../../apps/api/src/modules/billing/billing.dto';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

function signWebhookBody(payload: unknown): string {
  const secret = ctx.config.env.BILLING_WEBHOOK_SECRET ?? 'fluentduo-sandbox-webhook-secret';
  return `sha256=${createHmac('sha256', secret).update(JSON.stringify(payload)).digest('hex')}`;
}

async function createCourseAndEnrollment(
  adminClient: Awaited<ReturnType<typeof ctx.client>>,
  studentId: string,
  teacherId: string,
  packageUnits = 4,
  priceVnd = 1_200_000,
) {
  const course = await adminClient.request('POST', '/api/v1/courses', {
    code: `VCH-${randomUUID().slice(0, 10)}`,
    title: 'Voucher Test Course',
    package_units: packageUnits,
    price_vnd: priceVnd,
  });
  assert.equal(course.status, 201, JSON.stringify(course.body));
  const courseId = valueId(course.body);
  const enrollment = await adminClient.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: studentId,
      mentor_id: teacherId,
      course_id: courseId,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollment.status, 201, JSON.stringify(enrollment.body));
  return { courseId, enrollmentId: valueId(enrollment.body) };
}

test('F11: atomic voucher race (max_uses=1 -> 1 succeeds + 1 409 VOUCHER_EXHAUSTED) and FIFO refund uses post-discount amount_vnd', async () => {
  ctx.clock.instant = new Date('2026-11-01T08:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student1 = await ctx.actor('student');
  const student2 = await ctx.actor('student');

  const a = await ctx.client(admin);
  const s1 = await ctx.client(student1);
  const s2 = await ctx.client(student2);

  const { enrollmentId: e1 } = await createCourseAndEnrollment(
    a,
    student1.id,
    teacher.id,
    4,
    1_200_000,
  );
  const { enrollmentId: e2 } = await createCourseAndEnrollment(
    a,
    student2.id,
    teacher.id,
    4,
    1_200_000,
  );

  // Admin creates a max_uses=1 25% discount voucher
  const voucherCode = `RACE${randomUUID().slice(0, 6).toUpperCase()}`;
  const createdVoucher = await a.request(
    'POST',
    '/api/v1/admin/vouchers',
    {
      code: voucherCode,
      discount_type: 'percent',
      discount_value: 25,
      min_order_vnd: 500_000,
      max_uses: 1,
      valid_from: '2026-11-01T00:00:00.000Z',
      valid_until: '2026-11-10T00:00:00.000Z',
      active: true,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(createdVoucher.status, 201, JSON.stringify(createdVoucher.body));
  const voucher = promoVoucherOutput.parse(createdVoucher.body);
  assert.equal(voucher.used_count, 0);

  // Student 1 validates voucher & checks quote preview
  const validateRes = await s1.request('POST', '/api/v1/vouchers/validate', {
    code: voucherCode.toLowerCase(),
    enrollment_id: e1,
    credit_units: 4,
  });
  assert.equal(validateRes.status, 200, JSON.stringify(validateRes.body));
  const validated = voucherValidationOutput.parse(validateRes.body);
  assert.equal(validated.valid, true);
  assert.equal(validated.gross_amount_vnd, 1_200_000);
  assert.equal(validated.discount_vnd, 300_000);
  assert.equal(validated.final_amount_vnd, 900_000);

  const quotedRes = await s1.request(
    'GET',
    `/api/v1/enrollments/${e1}/payment-order-quote?credit_units=4&voucher_code=${voucherCode}`,
  );
  assert.equal(quotedRes.status, 200, JSON.stringify(quotedRes.body));
  const quote = paymentOrderQuoteOutput.parse(quotedRes.body);
  assert.equal(quote.amount_vnd, 900_000);
  assert.equal(quote.discount_vnd, 300_000);

  // Two concurrent requests racing for the single remaining voucher slot
  const [race1, race2] = await Promise.all([
    s1.request(
      'POST',
      '/api/v1/payment-orders',
      { enrollment_id: e1, credit_units: 4, voucher_code: voucherCode },
      { 'Idempotency-Key': randomUUID() },
    ),
    s2.request(
      'POST',
      '/api/v1/payment-orders',
      { enrollment_id: e2, credit_units: 4, voucher_code: voucherCode },
      { 'Idempotency-Key': randomUUID() },
    ),
  ]);

  const statuses = [race1.status, race2.status].sort((x, y) => x - y);
  assert.deepEqual(statuses, [201, 409], JSON.stringify([race1.body, race2.body]));

  const winner = race1.status === 201 ? race1 : race2;
  const loser = race1.status === 409 ? race1 : race2;
  const winnerEnrollmentId = race1.status === 201 ? e1 : e2;
  const winnerClient = race1.status === 201 ? s1 : s2;

  assert.equal((loser.body as { code?: string }).code, 'VOUCHER_EXHAUSTED');

  const order = paymentOrderOutput.parse(winner.body);
  assert.equal(order.voucher_code, voucherCode);
  assert.equal(order.discount_vnd, 300_000);
  assert.equal(order.amount_vnd, 900_000);

  // Verify DB state: used_count = 1 and exactly 1 voucher_redemptions row
  const dbVoucher = await ctx.db.query<{ used_count: number }>(
    'SELECT used_count FROM promo_vouchers WHERE id=$1',
    [voucher.id],
  );
  assert.equal(dbVoucher.rows[0]?.used_count, 1);
  const redemptions = await ctx.db.query<{ n: number }>(
    'SELECT COUNT(*)::int AS n FROM voucher_redemptions WHERE voucher_id=$1',
    [voucher.id],
  );
  assert.equal(redemptions.rows[0]?.n, 1);

  // Settle the winning order via webhook for 900,000 VND (NOT 1,200,000 VND)
  const webhookPayload = {
    provider_tx_id: `TX-VCH-${randomUUID()}`,
    account_number: order.account_number,
    transfer_direction: 'in' as const,
    currency: 'VND',
    amount_vnd: 900_000,
    transfer_content: `THANH TOAN ${order.order_code}`,
    occurred_at: '2026-11-01T08:05:00.000Z',
  };
  const whRes = await fetch(
    `${ctx.base}/api/v1/billing/webhooks/${ctx.config.env.BILLING_WEBHOOK_PROVIDER}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-signature': signWebhookBody(webhookPayload),
      },
      body: JSON.stringify(webhookPayload),
    },
  );
  assert.equal(whRes.status, 200);
  const receipt = webhookReceiptOutput.parse(await whRes.json());
  assert.equal(receipt.status, 'matched');

  // Verify credit lot stores post-discount 900,000 VND and FIFO refund quotes 450,000 for 2 of 4 units
  const refundQuoteRes = await winnerClient.request(
    'GET',
    `/api/v1/enrollments/${winnerEnrollmentId}/refund-quote?units=2`,
  );
  assert.equal(refundQuoteRes.status, 200);
  const refundQuote = refundQuoteOutput.parse(refundQuoteRes.body);
  assert.equal(refundQuote.amount_vnd, 450_000);

  const refundCreate = await winnerClient.request(
    'POST',
    '/api/v1/refund-requests',
    {
      enrollment_id: winnerEnrollmentId,
      units: 2,
      reason: 'Need schedule change',
      bank_name: 'MB Bank',
      bank_account_number: '0123456789',
      bank_account_holder: 'STUDENT WINNER',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(refundCreate.status, 201, JSON.stringify(refundCreate.body));
  const createdRefund = refundWithBalanceOutput.parse(refundCreate.body);
  assert.equal(createdRefund.amount_vnd, 450_000);
  assert.deepEqual(await detailedCreditBalance(ctx.db, winnerEnrollmentId), {
    available: 2,
    lesson_reserved: 0,
    refund_held: 2,
    consumed: 0,
    refunded: 0,
  });

  // Admin can list and deactivate vouchers (version incremented by redemption)
  const listed = await a.request('GET', '/api/v1/admin/vouchers');
  assert.equal(listed.status, 200);
  const patched = await a.request('PATCH', `/api/v1/admin/vouchers/${voucher.id}`, {
    version: voucher.version + 1,
    active: false,
  });
  assert.equal(patched.status, 200);
  assert.equal(promoVoucherOutput.parse(patched.body).active, false);
});

test('F11: referral code lifecycle rewards referrer when referred student completes first payment', async () => {
  ctx.clock.instant = new Date('2026-11-02T09:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const referrer = await ctx.actor('student');
  const referred = await ctx.actor('student');

  const a = await ctx.client(admin);
  const r1 = await ctx.client(referrer);
  const r2 = await ctx.client(referred);

  const summary1 = referralSummaryOutput.parse(
    (await r1.request('GET', '/api/v1/referrals/me')).body,
  );
  assert.ok(summary1.code.length >= 4);

  // Self-referral blocked
  const selfApply = await r1.request(
    'POST',
    '/api/v1/referrals/apply',
    { code: summary1.code },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(selfApply.status, 422);

  // Referred student applies referrer code
  const applyRes = await r2.request(
    'POST',
    '/api/v1/referrals/apply',
    { code: summary1.code },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(applyRes.status, 201, JSON.stringify(applyRes.body));
  const applied = referralApplyOutput.parse(applyRes.body);
  assert.equal(applied.status, 'pending');

  // Referred student pays first order
  const { enrollmentId } = await createCourseAndEnrollment(
    a,
    referred.id,
    teacher.id,
    4,
    1_200_000,
  );
  const order = paymentOrderOutput.parse(
    (
      await r2.request(
        'POST',
        '/api/v1/payment-orders',
        { enrollment_id: enrollmentId, credit_units: 4 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );

  const whPayload = {
    provider_tx_id: `TX-REF-${randomUUID()}`,
    account_number: order.account_number,
    transfer_direction: 'in' as const,
    currency: 'VND',
    amount_vnd: order.amount_vnd,
    transfer_content: order.order_code,
    occurred_at: '2026-11-02T09:05:00.000Z',
  };
  const whRes = await fetch(
    `${ctx.base}/api/v1/billing/webhooks/${ctx.config.env.BILLING_WEBHOOK_PROVIDER}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-signature': signWebhookBody(whPayload),
      },
      body: JSON.stringify(whPayload),
    },
  );
  assert.equal(whRes.status, 200);

  // Referrer now sees rewarded status and a reward voucher code
  const summaryAfter = referralSummaryOutput.parse(
    (await r1.request('GET', '/api/v1/referrals/me')).body,
  );
  assert.equal(summaryAfter.rewarded_count, 1);
  assert.equal(summaryAfter.rewards[0]?.status, 'rewarded');
  assert.ok(summaryAfter.rewards[0]?.reward_voucher_code);
});
