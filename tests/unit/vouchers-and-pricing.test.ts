import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  computeFifoRefundPlan,
  computeVoucherDiscountVnd,
  validateVoucherEligibility,
} from '../../apps/api/src/modules/billing/payment.policy';
import { buildInvoicePdfBuffer } from '../../apps/api/src/modules/billing/invoices.service';
import {
  MoMoGatewayAdapter,
  StripeGatewayAdapter,
  VnPayGatewayAdapter,
  signMoMoIpnPayload,
  signStripeWebhookPayload,
  signVnPayParams,
} from '../../apps/api/src/modules/billing/gateways/payment-gateway.adapter';

test('computeVoucherDiscountVnd handles percent, max_discount_vnd cap, fixed_vnd, and >=1 VND floor', () => {
  assert.deepEqual(
    computeVoucherDiscountVnd(1_200_000, {
      discount_type: 'percent',
      discount_value: 25,
      max_discount_vnd: null,
    }),
    { discount_vnd: 300_000, final_amount_vnd: 900_000 },
  );

  assert.deepEqual(
    computeVoucherDiscountVnd(2_000_000, {
      discount_type: 'percent',
      discount_value: 25,
      max_discount_vnd: 250_000,
    }),
    { discount_vnd: 250_000, final_amount_vnd: 1_750_000 },
  );

  assert.deepEqual(
    computeVoucherDiscountVnd(1_000_000, {
      discount_type: 'fixed_vnd',
      discount_value: 150_000,
      max_discount_vnd: null,
    }),
    { discount_vnd: 150_000, final_amount_vnd: 850_000 },
  );

  // Never drops below 1 VND for payment_orders CHECK (amount_vnd > 0)
  assert.deepEqual(
    computeVoucherDiscountVnd(50_000, {
      discount_type: 'fixed_vnd',
      discount_value: 100_000,
      max_discount_vnd: null,
    }),
    { discount_vnd: 49_999, final_amount_vnd: 1 },
  );
});

test('validateVoucherEligibility enforces active, window, course scope, min order, and max uses', () => {
  const now = new Date('2026-11-01T12:00:00.000Z');
  const baseVoucher = {
    active: true,
    valid_from: new Date('2026-11-01T00:00:00.000Z'),
    valid_until: new Date('2026-11-10T00:00:00.000Z'),
    course_id: null as string | null,
    min_order_vnd: 500_000,
    max_uses: 10 as number | null,
    used_count: 3,
  };

  assert.deepEqual(
    validateVoucherEligibility(baseVoucher, {
      now,
      courseId: 'course-1',
      grossAmountVnd: 1_000_000,
    }),
    { valid: true },
  );

  assert.deepEqual(
    validateVoucherEligibility(
      { ...baseVoucher, active: false },
      { now, courseId: 'course-1', grossAmountVnd: 1_000_000 },
    ),
    { valid: false, reason_code: 'VOUCHER_INACTIVE' },
  );

  assert.deepEqual(
    validateVoucherEligibility(
      { ...baseVoucher, valid_from: new Date('2026-11-02T00:00:00.000Z') },
      { now, courseId: 'course-1', grossAmountVnd: 1_000_000 },
    ),
    { valid: false, reason_code: 'VOUCHER_NOT_STARTED' },
  );

  assert.deepEqual(
    validateVoucherEligibility(
      { ...baseVoucher, valid_until: new Date('2026-11-01T12:00:00.000Z') },
      { now, courseId: 'course-1', grossAmountVnd: 1_000_000 },
    ),
    { valid: false, reason_code: 'VOUCHER_EXPIRED' },
  );

  assert.deepEqual(
    validateVoucherEligibility(
      { ...baseVoucher, course_id: 'course-2' },
      { now, courseId: 'course-1', grossAmountVnd: 1_000_000 },
    ),
    { valid: false, reason_code: 'VOUCHER_COURSE_MISMATCH' },
  );

  assert.deepEqual(
    validateVoucherEligibility(baseVoucher, {
      now,
      courseId: 'course-1',
      grossAmountVnd: 499_999,
    }),
    { valid: false, reason_code: 'VOUCHER_MIN_ORDER_NOT_MET' },
  );

  assert.deepEqual(
    validateVoucherEligibility(
      { ...baseVoucher, max_uses: 3, used_count: 3 },
      { now, courseId: 'course-1', grossAmountVnd: 1_000_000 },
    ),
    { valid: false, reason_code: 'VOUCHER_EXHAUSTED' },
  );
});

test('computeFifoRefundPlan preserves pro-rata VND math when lots have expired_units or transferred_units', () => {
  const plan = computeFifoRefundPlan(
    [
      {
        id: 'lot-1',
        payment_id: 'pay-1',
        total_units: 4,
        remaining_units: 2,
        held_units: 0,
        refunded_units: 0,
        expired_units: 1,
        transferred_units: 1,
        amount_vnd: 900_000,
        lot_source: 'confirmed_payment',
        created_at: '2026-10-01T00:00:00.000Z',
      },
    ],
    1,
    1,
  );
  assert.equal(plan.max_refundable_units, 1);
  assert.equal(plan.sufficient, true);
  assert.equal(plan.amount_vnd, 225_000);
});

test('VNPay, MoMo, and Stripe gateway adapters verify valid signatures and reject tampered payloads via timingSafeEqual', () => {
  const secret = 'gateway-unit-test-secret-32-chars-minimum';
  const vnpay = new VnPayGatewayAdapter({ tmnCode: 'FLUENT01' });
  const vnpayBody: Record<string, string> = {
    vnp_TxnRef: 'FDVNPAY123456',
    vnp_Amount: '90000000',
    vnp_TransactionNo: '14555666',
    vnp_ResponseCode: '00',
    vnp_PayDate: '20261101140000',
  };
  vnpayBody.vnp_SecureHash = signVnPayParams(vnpayBody, secret);

  assert.equal(
    vnpay.verifyWebhookSignature({
      rawBody: Buffer.from(JSON.stringify(vnpayBody)),
      body: vnpayBody,
      headers: {},
      secret,
    }),
    true,
  );
  assert.equal(
    vnpay.verifyWebhookSignature({
      rawBody: Buffer.from(JSON.stringify({ ...vnpayBody, vnp_Amount: '100' })),
      body: { ...vnpayBody, vnp_Amount: '100' },
      headers: {},
      secret,
    }),
    false,
  );

  const momo = new MoMoGatewayAdapter({ partnerCode: 'MOMO01', accessKey: 'ACCESS01' });
  const momoUnsigned = {
    partnerCode: 'MOMO01',
    orderId: 'FDMOMO123456',
    requestId: 'REQ001',
    amount: 900_000,
    orderInfo: 'Thanh toan FDMOMO123456',
    orderType: 'momo_wallet',
    transId: 99887766,
    resultCode: 0,
    message: 'Successful.',
    payType: 'qr',
    responseTime: 1762005600000,
    extraData: '',
  };
  const momoSigned = {
    ...momoUnsigned,
    signature: signMoMoIpnPayload(momoUnsigned, 'ACCESS01', secret),
  };
  assert.equal(
    momo.verifyWebhookSignature({
      rawBody: Buffer.from(JSON.stringify(momoSigned)),
      body: momoSigned,
      headers: {},
      secret,
    }),
    true,
  );
  assert.equal(
    momo.verifyWebhookSignature({
      rawBody: Buffer.from(JSON.stringify({ ...momoSigned, amount: 1 })),
      body: { ...momoSigned, amount: 1 },
      headers: {},
      secret,
    }),
    false,
  );

  const stripe = new StripeGatewayAdapter();
  const stripeBody = JSON.stringify({
    id: 'evt_test_1',
    type: 'checkout.session.completed',
    created: 1762005600,
    data: {
      object: {
        id: 'cs_test_1',
        amount_total: 900_000,
        currency: 'vnd',
        client_reference_id: 'FDSTRIPE12345',
      },
    },
  });
  const stripeSig = signStripeWebhookPayload(stripeBody, secret, 1762005600);
  assert.equal(
    stripe.verifyWebhookSignature({
      rawBody: Buffer.from(stripeBody),
      body: JSON.parse(stripeBody),
      headers: { 'stripe-signature': stripeSig },
      secret,
    }),
    true,
  );
  assert.equal(
    stripe.verifyWebhookSignature({
      rawBody: Buffer.from(stripeBody.replace('900000', '100')),
      body: JSON.parse(stripeBody.replace('900000', '100')),
      headers: { 'stripe-signature': stripeSig },
      secret,
    }),
    false,
  );
});

test('buildInvoicePdfBuffer outputs a structurally valid %PDF-1.4 document without external dependencies', () => {
  const buf = buildInvoicePdfBuffer({
    invoiceNumber: 'INV-20261101-AB12CD',
    issuedAt: '2026-11-01T10:00:00.000Z',
    buyerName: 'Nguyen Van A',
    courseTitle: 'IELTS Intensive 1-on-1',
    creditUnits: 4,
    grossAmountVnd: 1_200_000,
    discountVnd: 300_000,
    paidAmountVnd: 900_000,
    voucherCode: 'SAVE25',
    paymentMethod: 'bank_transfer',
    paymentReference: 'WEBHOOK:vnpay:14555666',
  });
  const text = buf.toString('latin1');
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes('/Type /Catalog'));
  assert.ok(text.includes('/Type /Page'));
  assert.ok(text.includes('INV-20261101-AB12CD'));
  assert.ok(text.includes('900,000 VND'));
  assert.ok(text.includes('xref\n'));
  assert.ok(text.includes('startxref\n'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
});
