import { strict as assert } from 'node:assert';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import {
  buildVietQrPayload,
  computeFifoRefundPlan,
  computeOrderAmountVnd,
  computeProRataLotRefundVnd,
  crc16Ccitt,
  extractDistinctOrderCodes,
  generateOrderCode,
  parseEmvQrTlv,
  verifyEmvQrCrc,
  verifyWebhookSignature,
} from '../../apps/api/src/modules/billing/payment.policy';
import type { FifoLotInput } from '../../apps/api/src/modules/billing/payment.policy';
import {
  creditLotsOutput,
  lotVerificationInput,
  paymentOrderCancelInput,
  paymentOrderInput,
  paymentOrderOutput,
  paymentOrderQuery,
  refundActionInput,
  refundCreateInput,
  refundQuery,
  refundQuoteOutput,
  refundQuoteQuery,
  refundRequestOutput,
  refundSettlementInput,
  refundWithBalanceOutput,
  webhookEventOutput,
  webhookEventQuery,
  webhookPayloadInput,
  webhookReceiptOutput,
  webhookResolutionInput,
} from '../../apps/api/src/modules/billing/billing.dto';
import { generateQrMatrix } from '../../apps/web/src/billing-types';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { WebhookReconciliationService } from '../../apps/api/src/modules/billing/webhook-reconciliation.service';

const fails = (code: string) => (error: unknown) =>
  error instanceof AppError && error.code === code;

test('CRC16-CCITT matches standard test vector and EMVCo VietQR Napas247 payload structure', () => {
  assert.equal(crc16Ccitt('123456789'), '29B1');

  const payload = buildVietQrPayload({
    bankBin: '970422',
    accountNumber: '0000123456789',
    amountVnd: 1200000,
    orderCode: 'FDABC123456789',
  });
  assert.equal(verifyEmvQrCrc(payload), true);

  const tampered = `${payload.slice(0, -1)}${payload.endsWith('0') ? '1' : '0'}`;
  assert.equal(verifyEmvQrCrc(tampered), false);

  const top = parseEmvQrTlv(payload);
  const byTag = new Map(top.map((node) => [node.tag, node.value]));
  assert.equal(byTag.get('00'), '01');
  assert.equal(byTag.get('01'), '12');
  assert.equal(byTag.get('53'), '704');
  assert.equal(byTag.get('54'), '1200000');
  assert.equal(byTag.get('58'), 'VN');
  assert.equal(byTag.get('63')?.length, 4);

  const napas = new Map(parseEmvQrTlv(byTag.get('38') ?? '').map((node) => [node.tag, node.value]));
  assert.equal(napas.get('00'), 'A000000727');
  assert.equal(napas.get('02'), 'QRIBFTTA');

  const bank = new Map(parseEmvQrTlv(napas.get('01') ?? '').map((node) => [node.tag, node.value]));
  assert.equal(bank.get('00'), '970422');
  assert.equal(bank.get('01'), '0000123456789');

  const additional = new Map(
    parseEmvQrTlv(byTag.get('62') ?? '').map((node) => [node.tag, node.value]),
  );
  assert.equal(additional.get('08'), 'FDABC123456789');
});

test('server VND order calculation and unique order_code generation enforce bounds', () => {
  assert.equal(computeOrderAmountVnd(1_000_000, 3, 1), 333_333);
  assert.equal(computeOrderAmountVnd(1_000_000, 3, 2), 666_667);
  assert.equal(computeOrderAmountVnd(2_400_000, 8, 4), 1_200_000);
  assert.throws(() => computeOrderAmountVnd(0, 8, 1), fails('INVALID_ORDER_AMOUNT'));
  assert.throws(() => computeOrderAmountVnd(1, 10, 1), fails('INVALID_ORDER_AMOUNT'));

  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const code = generateOrderCode();
    assert.match(code, /^FD[A-Z0-9]{12}$/);
    seen.add(code);
  }
  assert.equal(seen.size, 200);
});

test('timing-safe HMAC-SHA256 webhook signature verification rejects tampering and invalid headers', () => {
  const secret = 'fluentduo-sandbox-webhook-secret';
  const body = Buffer.from(
    JSON.stringify({
      provider_tx_id: 'TX-001',
      account_number: '0000123456789',
      transfer_direction: 'in',
      currency: 'VND',
      amount_vnd: 1200000,
      transfer_content: 'Thanh toan FDABC123456789',
      occurred_at: '2026-10-24T01:00:00.000Z',
    }),
  );
  const digest = createHmac('sha256', secret).update(body).digest('hex');

  assert.equal(verifyWebhookSignature(body, `sha256=${digest}`, secret), true);
  assert.equal(verifyWebhookSignature(body, `SHA256=${digest.toUpperCase()}`, secret), true);
  assert.equal(verifyWebhookSignature(body, digest, secret), false);
  assert.equal(verifyWebhookSignature(body, undefined, secret), false);
  assert.equal(verifyWebhookSignature(body, ['sha256=' + digest], secret), false);
  assert.equal(verifyWebhookSignature(body, `sha256=${'0'.repeat(64)}`, secret), false);
  assert.equal(
    verifyWebhookSignature(Buffer.from(body.toString() + ' '), `sha256=${digest}`, secret),
    false,
  );
  assert.equal(verifyWebhookSignature(body, `sha256=${digest}`, ''), false);
});

test('order code extraction finds single distinct code and flags ambiguous or missing codes', () => {
  assert.deepEqual(extractDistinctOrderCodes('MBVCB.9981.FDABC1234567.CT'), ['FDABC1234567']);
  assert.deepEqual(extractDistinctOrderCodes('fdabc1234567 fdabc1234567'), ['FDABC1234567']);
  assert.deepEqual(extractDistinctOrderCodes('FDABC1234567 va FDXYZ9876543'), [
    'FDABC1234567',
    'FDXYZ9876543',
  ]);
  assert.deepEqual(extractDistinctOrderCodes('Chuyen khoan hoc phi'), []);
  assert.deepEqual(extractDistinctOrderCodes('XFDABC12345678'), []);
});

test('FIFO credit allocation and cumulative pro-rata rounding never over-refund by even 1 VND', () => {
  assert.equal(computeProRataLotRefundVnd(1_000_000, 3, 0, 1), 333_333);
  assert.equal(computeProRataLotRefundVnd(1_000_000, 3, 1, 1), 333_333);
  assert.equal(computeProRataLotRefundVnd(1_000_000, 3, 2, 1), 333_334);

  const lot1: FifoLotInput = {
    id: 'lot-1',
    payment_id: 'pay-1',
    total_units: 3,
    remaining_units: 3,
    held_units: 0,
    refunded_units: 0,
    amount_vnd: 1_000_000,
    lot_source: 'confirmed_payment',
    created_at: '2026-10-01T00:00:00Z',
  };
  const lot2: FifoLotInput = {
    id: 'lot-2',
    payment_id: 'pay-2',
    total_units: 4,
    remaining_units: 4,
    held_units: 0,
    refunded_units: 0,
    amount_vnd: 1_200_000,
    lot_source: 'confirmed_payment',
    created_at: '2026-10-02T00:00:00Z',
  };

  // 2 units consumed/reserved from lot1 -> lot1 has 1 unit left (the 3rd unit: 333,334 VND), lot2 has 4 units (300,000 VND each)
  const plan = computeFifoRefundPlan([lot1, lot2], 2, 3);
  assert.equal(plan.max_refundable_units, 5);
  assert.equal(plan.sufficient, true);
  assert.equal(plan.legacy_blocked, false);
  assert.deepEqual(
    plan.allocations.map((a) => ({ lot_id: a.lot_id, units: a.units, amount_vnd: a.amount_vnd })),
    [
      { lot_id: 'lot-1', units: 1, amount_vnd: 333_334 },
      { lot_id: 'lot-2', units: 2, amount_vnd: 600_000 },
    ],
  );
  assert.equal(plan.amount_vnd, 933_334);

  // Sequential 1-unit refunds across a 1,000,000 VND / 3-unit lot sum to exact 1,000,000 VND
  let runningLot: FifoLotInput = { ...lot1 };
  let totalRefunded = 0;
  for (let i = 0; i < 3; i++) {
    const step = computeFifoRefundPlan([runningLot], 0, 1);
    assert.equal(step.sufficient, true);
    totalRefunded += step.amount_vnd;
    runningLot = {
      ...runningLot,
      remaining_units: runningLot.remaining_units - 1,
      refunded_units: runningLot.refunded_units + 1,
      allocated_vnd: (runningLot.allocated_vnd ?? 0) + step.amount_vnd,
    };
  }
  assert.equal(totalRefunded, 1_000_000);

  // Even after an out-of-order hold cancellation, allocated_vnd cap prevents exceeding lot.amount_vnd
  const capped = computeFifoRefundPlan(
    [
      {
        id: 'lot-small',
        payment_id: 'pay-small',
        total_units: 3,
        remaining_units: 1,
        held_units: 2,
        refunded_units: 0,
        amount_vnd: 10,
        lot_source: 'confirmed_payment',
        created_at: '2026-10-03T00:00:00Z',
        allocated_vnd: 7,
      },
    ],
    0,
    1,
  );
  assert.equal(capped.amount_vnd, 3);
});

test('legacy unreconciled lots block FIFO refunds cleanly', () => {
  const plan = computeFifoRefundPlan(
    [
      {
        id: 'lot-legacy',
        payment_id: 'pay-legacy',
        total_units: 4,
        remaining_units: 4,
        held_units: 0,
        refunded_units: 0,
        amount_vnd: 1_000_000,
        lot_source: 'legacy_unreconciled',
        created_at: '2026-09-01T00:00:00Z',
      },
    ],
    0,
    2,
  );
  assert.equal(plan.legacy_blocked, true);
  assert.deepEqual(plan.legacy_payment_ids, ['pay-legacy']);
});

test('pure TypeScript QR matrix generator builds valid ISO-18004 geometry for VietQR payloads', () => {
  const payload = buildVietQrPayload({
    bankBin: '970422',
    accountNumber: '0000123456789',
    amountVnd: 1_500_000,
    orderCode: 'FD1234567890AB',
  });
  const matrix = generateQrMatrix(payload);
  const size = matrix.length;
  assert.ok(size >= 37 && (size - 17) % 4 === 0);
  assert.equal(matrix[0]?.length, size);
  // Deterministic
  assert.deepEqual(generateQrMatrix(payload), matrix);
  // Finder pattern centers & dark module
  assert.equal(matrix[3]?.[3], true);
  assert.equal(matrix[3]?.[size - 4], true);
  assert.equal(matrix[size - 4]?.[3], true);
  assert.equal(matrix[size - 8]?.[8], true);
  // Timing patterns alternate on row 6 / col 6
  assert.equal(matrix[6]?.[8], true);
  assert.equal(matrix[6]?.[9], false);
  assert.equal(matrix[8]?.[6], true);
  assert.equal(matrix[9]?.[6], false);
});

test('all billing DTO Zod schemas serialize cleanly to OpenAPI 3.0 JSON schemas', () => {
  const schemas = [
    paymentOrderInput,
    paymentOrderQuery,
    paymentOrderCancelInput,
    paymentOrderOutput,
    webhookPayloadInput,
    webhookEventQuery,
    webhookResolutionInput,
    webhookReceiptOutput,
    webhookEventOutput,
    lotVerificationInput,
    creditLotsOutput,
    refundQuoteQuery,
    refundQuoteOutput,
    refundCreateInput,
    refundQuery,
    refundActionInput,
    refundSettlementInput,
    refundRequestOutput,
    refundWithBalanceOutput,
  ];
  for (const schema of schemas) {
    const jsonSchema = z.toJSONSchema(schema, { target: 'openapi-3.0' });
    assert.equal(typeof jsonSchema, 'object');
  }
});

test('SEC-001: production config and webhook authentication refuse sandbox provider or weak/fallback secrets', () => {
  const prodBase: NodeJS.ProcessEnv = {
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://app:secret@db.internal:5432/fluentduo',
    APP_ORIGIN: 'https://fluentduo.example.com',
    CSRF_SECRET: 'prod-csrf-secret-value-at-least-32-chars-long',
    TRUST_PROXY_HOPS: '1',
  };

  assert.throws(() => new AppConfig({ ...prodBase }));
  assert.throws(
    () =>
      new AppConfig({
        ...prodBase,
        BILLING_WEBHOOK_PROVIDER: 'vietqr_sandbox',
        BILLING_WEBHOOK_SECRET: 'a-strong-production-webhook-secret-32-chars-plus',
      }),
  );
  assert.throws(
    () =>
      new AppConfig({
        ...prodBase,
        BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
        BILLING_WEBHOOK_SECRET: 'short-secret',
      }),
  );
  assert.throws(
    () =>
      new AppConfig({
        ...prodBase,
        BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
        BILLING_WEBHOOK_SECRET: 'fluentduo-sandbox-webhook-secret',
      }),
  );

  const webhookSecret = 'a-strong-production-webhook-secret-32-chars-plus';
  const validProd = new AppConfig({
    ...prodBase,
    BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
    BILLING_WEBHOOK_SECRET: webhookSecret,
  });
  assert.equal(validProd.env.BILLING_WEBHOOK_PROVIDER, 'vietqr_sepay');

  const svc = new WebhookReconciliationService(
    null as never,
    null as never,
    null as never,
    null as never,
    validProd,
    null as never,
  );
  const rawBody = Buffer.from('{}');
  const sig = `sha256=${createHmac('sha256', webhookSecret).update(rawBody).digest('hex')}`;
  assert.equal(svc.authenticateWebhook('vietqr_sepay', rawBody, sig), 'live_hmac');
  assert.throws(
    () => svc.authenticateWebhook('vietqr_sandbox', rawBody, sig),
    (err: unknown) => err instanceof AppError && err.status === 404 && err.code === 'NOT_FOUND',
  );
});
