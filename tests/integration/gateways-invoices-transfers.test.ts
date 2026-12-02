import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { testApp, valueId } from '../helpers/test-app';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { creditBalance } from '../../apps/api/src/modules/billing/billing.public';
import { CreditExpiryWorkerService } from '../../apps/api/src/modules/billing/credit-expiry-worker.service';
import {
  creditTransferOutput,
  paymentOrderOutput,
  webhookReceiptOutput,
} from '../../apps/api/src/modules/billing/billing.dto';
import {
  signMoMoIpnPayload,
  signStripeWebhookPayload,
  signVnPayParams,
} from '../../apps/api/src/modules/billing/gateways/payment-gateway.adapter';

const VNPAY_SECRET = 'vnpay-integration-secret-32-chars-minimum';
const MOMO_SECRET = 'momo-integration-secret-32-chars-minimum';
const STRIPE_SECRET = 'stripe-integration-secret-32-chars-minimum';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp(process.env, {
    VNPAY_TMN_CODE: 'FLUENT01',
    VNPAY_HASH_SECRET: VNPAY_SECRET,
    MOMO_PARTNER_CODE: 'MOMO01',
    MOMO_ACCESS_KEY: 'MOMOACCESS01',
    MOMO_SECRET_KEY: MOMO_SECRET,
    STRIPE_SECRET_KEY: 'sk_test_fixture',
    STRIPE_WEBHOOK_SECRET: STRIPE_SECRET,
  });
});

after(async () => {
  if (ctx) await ctx.close();
});

async function createCourseAndEnrollment(
  adminClient: Awaited<ReturnType<typeof ctx.client>>,
  studentId: string,
  teacherId: string,
  opts: { packageUnits?: number; priceVnd?: number; creditValidityDays?: number | null } = {},
) {
  const course = await adminClient.request('POST', '/api/v1/courses', {
    code: `GW-${randomUUID().slice(0, 10)}`,
    title: 'Gateway & Credit Course',
    package_units: opts.packageUnits ?? 4,
    price_vnd: opts.priceVnd ?? 1_200_000,
    ...(opts.creditValidityDays !== undefined
      ? { credit_validity_days: opts.creditValidityDays }
      : {}),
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

test('F11: VNPay/MoMo/Stripe gateway checkout_url, HMAC fail vs pass, idempotent webhooks, and PDF invoice generation', async () => {
  ctx.clock.instant = new Date('2026-11-05T10:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const stranger = await ctx.actor('student');

  const a = await ctx.client(admin);
  const s = await ctx.client(student);
  const o = await ctx.client(stranger);

  const enrollmentId = await createCourseAndEnrollment(a, student.id, teacher.id, {
    packageUnits: 4,
    priceVnd: 1_200_000,
  });

  // 1. VNPay order + invalid vs valid HMAC webhook
  const vnpayOrder = paymentOrderOutput.parse(
    (
      await s.request(
        'POST',
        '/api/v1/payment-orders',
        { enrollment_id: enrollmentId, credit_units: 2, gateway_provider: 'vnpay' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(vnpayOrder.gateway_provider, 'vnpay');
  assert.ok(vnpayOrder.checkout_url?.startsWith('https://'));

  const vnpPayload: Record<string, string> = {
    vnp_TxnRef: vnpayOrder.order_code,
    vnp_Amount: String(vnpayOrder.amount_vnd * 100),
    vnp_TransactionNo: `VNP-${randomUUID().slice(0, 8)}`,
    vnp_ResponseCode: '00',
    vnp_PayDate: '20261105170500',
    vnp_SecureHash: '',
  };
  vnpPayload.vnp_SecureHash = '0'.repeat(128);

  const vnpFail = await fetch(`${ctx.base}/api/v1/billing/webhooks/vnpay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vnpPayload),
  });
  assert.equal(vnpFail.status, 401);

  vnpPayload.vnp_SecureHash = signVnPayParams(vnpPayload, VNPAY_SECRET);
  const vnpOk = await fetch(`${ctx.base}/api/v1/billing/webhooks/vnpay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vnpPayload),
  });
  assert.equal(vnpOk.status, 200);
  const vnpReceipt = webhookReceiptOutput.parse(await vnpOk.json());
  assert.equal(vnpReceipt.status, 'matched');
  assert.ok(vnpReceipt.payment_id);

  // Duplicate webhook is idempotent
  const vnpDup = await fetch(`${ctx.base}/api/v1/billing/webhooks/vnpay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(vnpPayload),
  });
  assert.equal(vnpDup.status, 200);
  assert.equal(webhookReceiptOutput.parse(await vnpDup.json()).duplicate, true);

  // 2. MoMo order + webhook
  const momoOrder = paymentOrderOutput.parse(
    (
      await s.request(
        'POST',
        '/api/v1/payment-orders',
        { enrollment_id: enrollmentId, credit_units: 1, gateway_provider: 'momo' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(momoOrder.gateway_provider, 'momo');
  assert.ok(momoOrder.checkout_url?.startsWith('https://'));

  const momoUnsigned = {
    partnerCode: 'MOMO01',
    orderId: momoOrder.order_code,
    requestId: randomUUID(),
    amount: momoOrder.amount_vnd,
    orderInfo: `Thanh toan ${momoOrder.order_code}`,
    orderType: 'momo_wallet',
    transId: Math.floor(Math.random() * 1_000_000_000) + 1000,
    resultCode: 0,
    message: 'Successful.',
    payType: 'qr',
    responseTime: Date.parse('2026-11-05T10:10:00.000Z'),
    extraData: '',
  };
  const momoFail = await fetch(`${ctx.base}/api/v1/billing/webhooks/momo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...momoUnsigned, signature: 'bad-sig' }),
  });
  assert.equal(momoFail.status, 401);

  const momoOk = await fetch(`${ctx.base}/api/v1/billing/webhooks/momo`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...momoUnsigned,
      signature: signMoMoIpnPayload(momoUnsigned, 'MOMOACCESS01', MOMO_SECRET),
    }),
  });
  assert.equal(momoOk.status, 200);
  assert.equal(webhookReceiptOutput.parse(await momoOk.json()).status, 'matched');

  // 3. Stripe order + webhook
  const stripeOrder = paymentOrderOutput.parse(
    (
      await s.request(
        'POST',
        '/api/v1/payment-orders',
        { enrollment_id: enrollmentId, credit_units: 1, gateway_provider: 'stripe' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).body,
  );
  assert.equal(stripeOrder.gateway_provider, 'stripe');
  assert.ok(stripeOrder.checkout_url?.startsWith('https://'));

  const stripePayload = JSON.stringify({
    id: `evt_${randomUUID().slice(0, 12)}`,
    type: 'checkout.session.completed',
    created: Math.floor(Date.parse('2026-11-05T10:15:00.000Z') / 1000),
    data: {
      object: {
        id: `cs_${randomUUID().slice(0, 12)}`,
        amount_total: stripeOrder.amount_vnd,
        currency: 'vnd',
        client_reference_id: stripeOrder.order_code,
      },
    },
  });
  const stripeFail = await fetch(`${ctx.base}/api/v1/billing/webhooks/stripe`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'stripe-signature': 't=1762337700,v1=' + 'b'.repeat(64),
    },
    body: stripePayload,
  });
  assert.equal(stripeFail.status, 401);

  const stripeOk = await fetch(`${ctx.base}/api/v1/billing/webhooks/stripe`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'stripe-signature': signStripeWebhookPayload(stripePayload, STRIPE_SECRET, 1762337700),
    },
    body: stripePayload,
  });
  assert.equal(stripeOk.status, 200);
  assert.equal(webhookReceiptOutput.parse(await stripeOk.json()).status, 'matched');

  // Balance should reflect all 3 settled orders (2 + 1 + 1 = 4 units)
  assert.deepEqual(await creditBalance(ctx.db, enrollmentId), {
    available: 4,
    reserved: 0,
    consumed: 0,
  });

  // 4. PDF Invoice endpoint
  assert.ok(vnpReceipt.payment_id);
  const paymentId = vnpReceipt.payment_id;
  assert.equal(
    (await o.request('GET', `/api/v1/payment-records/${paymentId}/invoice.pdf`)).status,
    404,
  );

  const pdfPass = `TestPdf-${randomUUID()}-aA1`;
  await ctx.fixtures.query('UPDATE users SET password_hash=$2 WHERE id=$1', [
    student.id,
    await new PasswordHasher().hash(pdfPass),
  ]);
  const csrfRes = await fetch(`${ctx.base}/api/v1/auth/csrf`);
  const csrfCookie = csrfRes.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const { csrf_token } = (await csrfRes.json()) as { csrf_token: string };
  const loginRes = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: ctx.config.env.APP_ORIGIN,
      Cookie: csrfCookie,
      'X-CSRF-Token': csrf_token,
    },
    body: JSON.stringify({ email: student.email, password: pdfPass }),
  });
  assert.equal(loginRes.status, 201);
  const sessionCookie = loginRes.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');

  const pdfRes = await fetch(`${ctx.base}/api/v1/payment-records/${paymentId}/invoice.pdf`, {
    headers: { Cookie: sessionCookie },
  });
  assert.equal(pdfRes.status, 200);
  assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
  const pdfBuf = Buffer.from(await pdfRes.arrayBuffer());
  assert.ok(pdfBuf.toString('latin1').startsWith('%PDF-1.4'));
  assert.ok(pdfBuf.toString('latin1').trimEnd().endsWith('%%EOF'));

  const invoiceRow = await ctx.db.query<{ invoice_number: string }>(
    'SELECT invoice_number FROM payment_invoices WHERE payment_id=$1',
    [paymentId],
  );
  assert.equal(invoiceRow.rowCount, 1);
});

test('F11: admin credit transfer between same student enrollments and CreditExpiryWorker reminders/expiry', async () => {
  ctx.clock.instant = new Date('2026-11-01T00:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const otherStudent = await ctx.actor('student');

  const a = await ctx.client(admin);

  const enrollmentA = await createCourseAndEnrollment(a, student.id, teacher.id, {
    packageUnits: 4,
    priceVnd: 1_200_000,
    creditValidityDays: 30,
  });
  const enrollmentB = await createCourseAndEnrollment(a, student.id, teacher.id, {
    packageUnits: 4,
    priceVnd: 1_200_000,
    creditValidityDays: 30,
  });
  const enrollmentOther = await createCourseAndEnrollment(a, otherStudent.id, teacher.id, {
    packageUnits: 4,
    priceVnd: 1_200_000,
  });

  // Admin records and confirms a 4-unit payment on Enrollment A
  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentA,
      amount_vnd: 1_200_000,
      credit_units: 4,
      method: 'bank_transfer',
      reference: `XFER-PAY-${randomUUID().slice(0, 8)}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const paymentId = valueId(payRes.body);
  const confirmRes = await a.request(
    'POST',
    `/api/v1/payment-records/${paymentId}/confirmations`,
    { version: 1, reason: 'Confirmed for transfer test' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmRes.status, 200);

  // Cross-student transfer rejected
  const crossStudent = await a.request(
    'POST',
    '/api/v1/admin/credits/transfers',
    {
      from_enrollment_id: enrollmentA,
      to_enrollment_id: enrollmentOther,
      units: 1,
      reason: 'Cross student should fail',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(crossStudent.status, 409);

  // Transfer 2 units from Enrollment A to Enrollment B
  const transferRes = await a.request(
    'POST',
    '/api/v1/admin/credits/transfers',
    {
      from_enrollment_id: enrollmentA,
      to_enrollment_id: enrollmentB,
      units: 2,
      reason: 'Student switched course track',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(transferRes.status, 201, JSON.stringify(transferRes.body));
  const transfer = creditTransferOutput.parse(transferRes.body);
  assert.equal(transfer.units, 2);

  assert.deepEqual(await creditBalance(ctx.db, enrollmentA), {
    available: 2,
    reserved: 0,
    consumed: 0,
  });
  assert.deepEqual(await creditBalance(ctx.db, enrollmentB), {
    available: 2,
    reserved: 0,
    consumed: 0,
  });

  // Expiry worker: lot expires at 2026-12-01T00:00:00.000Z (30 days after 2026-11-01)
  const expiryWorker = ctx.app.get(CreditExpiryWorkerService);

  // At 14 days before expiry (2026-11-17T01:00:00Z): sends 14d reminder
  ctx.clock.instant = new Date('2026-11-17T01:00:00.000Z');
  const tick14 = await expiryWorker.runTick();
  assert.ok(tick14.reminded14d >= 1);
  // Running again doesn't duplicate 14d reminder
  const tick14Dup = await expiryWorker.runTick();
  assert.equal(tick14Dup.reminded14d, 0);

  // At 3 days before expiry (2026-11-28T01:00:00Z): sends 3d reminder
  ctx.clock.instant = new Date('2026-11-28T01:00:00.000Z');
  const tick3 = await expiryWorker.runTick();
  assert.ok(tick3.reminded3d >= 1);

  // Past expiry (2026-12-01T00:05:00Z): expires remaining 2 unused units on Enrollment A
  ctx.clock.instant = new Date('2026-12-01T00:05:00.000Z');
  const tickExpire = await expiryWorker.runTick();
  assert.ok(tickExpire.expiredLots >= 1);
  assert.deepEqual(await creditBalance(ctx.db, enrollmentA), {
    available: 0,
    reserved: 0,
    consumed: 0,
  });
});
