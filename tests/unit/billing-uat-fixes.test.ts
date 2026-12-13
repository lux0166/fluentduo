import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import {
  AppConfig,
  SANDBOX_BILLING_BANK_ACCOUNT,
} from '../../apps/api/src/shared/config/app-config';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import type { Pagination } from '../../apps/api/src/shared/database/pagination';
import {
  paymentOrderOutput,
  paymentOrderQuoteOutput,
} from '../../apps/api/src/modules/billing/billing.dto';
import {
  GatewayAdapterRegistry,
  MoMoGatewayAdapter,
  StripeGatewayAdapter,
  VnPayGatewayAdapter,
} from '../../apps/api/src/modules/billing/gateways/payment-gateway.adapter';
import {
  PaymentOrdersService,
  toPaymentOrderDto,
} from '../../apps/api/src/modules/billing/payment-orders.service';
import type {
  PaymentOrderRow,
  PaymentOrdersRepository,
} from '../../apps/api/src/modules/billing/payment-orders.repository';
import {
  buildInvoicePdfBuffer,
  extractInvoicePdfActualText,
  formatIssuedDateVi,
  formatIssuedTimestampVi,
  formatVndLabel,
} from '../../apps/api/src/modules/billing/invoices.service';

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const MENTOR_ID = '22222222-2222-4222-8222-222222222222';
const ENROLLMENT_ID = '33333333-3333-4333-8333-333333333333';
const COURSE_ID = '44444444-4444-4444-8444-444444444444';
const ORDER_ID = '55555555-5555-4555-8555-555555555555';

const studentActor: Actor = {
  id: STUDENT_ID,
  roles: ['student'],
  permissions: [],
  display_name: 'Nguyễn Minh Anh',
  email: 'student@audit.invalid',
  must_change_password: false,
  session_id: '66666666-6666-4666-8666-666666666666',
  csrf_token_hash: '0'.repeat(64),
};

class FixedClock extends Clock {
  override now(): Date {
    return new Date('2026-12-13T01:28:19.389Z');
  }
}

const prodBaseEnv: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://app:secret@db.internal:5432/fluentduo',
  APP_ORIGIN: 'https://www.fluentduo.tech',
  CSRF_SECRET: 'prod-csrf-secret-value-at-least-32-chars-long',
  TRUST_PROXY_HOPS: '1',
  BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
  BILLING_WEBHOOK_SECRET: 'a-strong-production-webhook-secret-32-chars-plus',
};

const devBaseEnv: NodeJS.ProcessEnv = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
  APP_ORIGIN: 'https://localhost:3000',
  CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
};

function makeFakeDbForEnrollment(status: 'active' | 'closed' = 'active'): Database {
  const query: SqlClient['query'] = async <T extends object = Record<string, unknown>>(
    sql: string,
  ) => {
    if (sql.includes('FROM enrollments')) {
      return {
        rows: [
          {
            id: ENROLLMENT_ID,
            student_id: STUDENT_ID,
            mentor_id: MENTOR_ID,
            course_id: COURSE_ID,
            agreed_price_vnd: 4_800_000,
            package_units_snapshot: 16,
            status,
            onboarding_status: 'not_applicable',
            onboarding_policy_snapshot: 'flexible',
            version: 1,
          } as unknown as T,
        ],
        rowCount: 1,
      };
    }
    return { rows: [], rowCount: 0 };
  };
  return {
    query,
    transaction: async <T>(work: (tx: Transaction) => Promise<T>) =>
      work({ query } as unknown as Transaction),
  } as unknown as Database;
}

function makeFakeIdem(db: Database, onExecute?: () => void): Idempotency {
  return {
    execute: async <T>(
      _actor: Actor,
      _route: string,
      _key: unknown,
      _input: unknown,
      work: (tx: Transaction) => Promise<{ status: number; body: T }>,
    ) => {
      onExecute?.();
      return db.transaction(work);
    },
  } as unknown as Idempotency;
}

function makeFakeRepo(captured: Array<Record<string, unknown>> = []): PaymentOrdersRepository {
  return {
    create: async (_tx: SqlClient, input: Record<string, unknown>) => {
      captured.push(input);
      return {
        id: ORDER_ID,
        enrollment_id: String(input.enrollment_id),
        created_by: String(input.created_by),
        provider: String(input.provider),
        gateway_provider: input.gateway_provider as PaymentOrderRow['gateway_provider'],
        checkout_url: (input.checkout_url as string | null) ?? null,
        voucher_code: (input.voucher_code as string | null) ?? null,
        discount_vnd: Number(input.discount_vnd ?? 0),
        order_code: String(input.order_code ?? 'FD1234567890AB'),
        bank_bin: String(input.bank_bin),
        account_number: String(input.account_number),
        account_name: String(input.account_name),
        amount_vnd: Number(input.amount_vnd),
        credit_units: Number(input.credit_units),
        status: 'pending',
        payment_id: null,
        expires_at: (input.expires_at as Date).toISOString(),
        paid_at: null,
        cancelled_at: null,
        version: 1,
        created_at: (input.created_at as Date).toISOString(),
      } satisfies PaymentOrderRow;
    },
  } as unknown as PaymentOrdersRepository;
}

test('UAT-01: AppConfig wires BILLING_COLLECTION_ENABLED and strips fake VietQR bank fallbacks in production', () => {
  const devDefault = new AppConfig(devBaseEnv);
  assert.equal(devDefault.env.BILLING_COLLECTION_ENABLED, true);
  assert.equal(devDefault.env.BILLING_BANK_BIN, '970422');
  assert.equal(devDefault.env.BILLING_BANK_ACCOUNT, '0000123456789');
  assert.equal(devDefault.env.BILLING_BANK_ACCOUNT_NAME, 'FLUENTDUO EDUCATION');

  const prodDisabled = new AppConfig({
    ...prodBaseEnv,
    BILLING_COLLECTION_ENABLED: 'false',
  });
  assert.equal(prodDisabled.env.BILLING_COLLECTION_ENABLED, false);
  assert.equal(prodDisabled.env.BILLING_BANK_BIN, undefined);
  assert.equal(prodDisabled.env.BILLING_BANK_ACCOUNT, undefined);
  assert.equal(prodDisabled.env.BILLING_BANK_ACCOUNT_NAME, undefined);

  const prodDefault = new AppConfig(prodBaseEnv);
  assert.equal(prodDefault.env.BILLING_COLLECTION_ENABLED, true);
  assert.equal(prodDefault.env.BILLING_BANK_BIN, undefined);
  assert.equal(prodDefault.env.BILLING_BANK_ACCOUNT, undefined);
  assert.equal(prodDefault.env.BILLING_BANK_ACCOUNT_NAME, undefined);

  // Production refuses placeholder sandbox account 0000123456789 even if explicitly passed
  assert.throws(
    () =>
      new AppConfig({
        ...prodBaseEnv,
        BILLING_BANK_BIN: '970422',
        BILLING_BANK_ACCOUNT: SANDBOX_BILLING_BANK_ACCOUNT,
        BILLING_BANK_ACCOUNT_NAME: 'FLUENTDUO EDUCATION',
      }),
    /BILLING_BANK_ACCOUNT/,
  );

  // Production accepts explicit real bank configuration
  const prodRealBank = new AppConfig({
    ...prodBaseEnv,
    BILLING_BANK_BIN: '970436',
    BILLING_BANK_ACCOUNT: '1029384756',
    BILLING_BANK_ACCOUNT_NAME: 'CONG TY TNHH FLUENTDUO',
  });
  assert.equal(prodRealBank.env.BILLING_BANK_BIN, '970436');
  assert.equal(prodRealBank.env.BILLING_BANK_ACCOUNT, '1029384756');
  assert.equal(prodRealBank.env.BILLING_BANK_ACCOUNT_NAME, 'CONG TY TNHH FLUENTDUO');
});

test('UAT-01: GatewayAdapterRegistry never emits sandbox or fabricated VNPay/MoMo/Stripe URLs in production or without credentials', () => {
  const sampleReq = {
    orderId: 'FDORDER123456',
    orderCode: 'FDORDER123456',
    amountVnd: 1_200_000,
    creditUnits: 4,
    expiresAt: new Date('2026-12-13T02:00:00.000Z'),
    appOrigin: 'https://www.fluentduo.tech',
  };

  // Production: even when env vars are set, sandbox/fabricated checkout URLs must NEVER be emitted
  const prodConfigWithCreds = new AppConfig({
    ...prodBaseEnv,
    VNPAY_TMN_CODE: 'REALTMN',
    VNPAY_HASH_SECRET: 'real-vnpay-hash-secret-32-chars-min',
    MOMO_PARTNER_CODE: 'REALMOMO',
    MOMO_ACCESS_KEY: 'REALACCESS',
    MOMO_SECRET_KEY: 'real-momo-secret-key-32-chars-min',
    STRIPE_SECRET_KEY: 'stripe-fixture-key-prod-unit',
    STRIPE_WEBHOOK_SECRET: 'stripe-fixture-webhook-32-chars-min',
  });
  const prodRegistry = new GatewayAdapterRegistry(prodConfigWithCreds);
  assert.deepEqual(prodRegistry.listEnabledExternalGateways(), []);
  for (const provider of ['vnpay', 'momo', 'stripe'] as const) {
    assert.equal(prodRegistry.isGatewayCheckoutEnabled(provider), false);
    assert.equal(prodRegistry.getAdapter(provider)?.buildCheckoutUrl(sampleReq), null);
  }

  // Dev without credentials: gateways are NOT enabled and return null
  const devNoCredsRegistry = new GatewayAdapterRegistry(new AppConfig(devBaseEnv));
  assert.deepEqual(devNoCredsRegistry.listEnabledExternalGateways(), []);
  for (const provider of ['vnpay', 'momo', 'stripe'] as const) {
    assert.equal(devNoCredsRegistry.isGatewayCheckoutEnabled(provider), false);
    assert.equal(devNoCredsRegistry.getAdapter(provider)?.buildCheckoutUrl(sampleReq), null);
  }

  // Direct adapters with isProduction=true return null
  assert.equal(
    new VnPayGatewayAdapter({
      tmnCode: 'X',
      hashSecret: '1234567890123456',
      isProduction: true,
    }).buildCheckoutUrl(sampleReq),
    null,
  );
  assert.equal(
    new MoMoGatewayAdapter({
      partnerCode: 'X',
      accessKey: 'Y',
      secretKey: '1234567890123456',
      isProduction: true,
    }).buildCheckoutUrl(sampleReq),
    null,
  );
  assert.equal(
    new StripeGatewayAdapter({
      secretKey: 'stripe-fixture-key-1',
      webhookSecret: 'stripe-fixture-webhook-123456',
      isProduction: true,
    }).buildCheckoutUrl(sampleReq),
    null,
  );

  // Dev with explicit credentials: enabled for non-prod testing
  const devWithCredsRegistry = new GatewayAdapterRegistry(
    new AppConfig({
      ...devBaseEnv,
      VNPAY_TMN_CODE: 'FLUENT01',
      VNPAY_HASH_SECRET: 'vnpay-test-secret-32-chars-minimum',
      MOMO_PARTNER_CODE: 'MOMO01',
      MOMO_ACCESS_KEY: 'ACCESS01',
      MOMO_SECRET_KEY: 'momo-test-secret-32-chars-minimum',
      STRIPE_SECRET_KEY: 'stripe-fixture-key-dev',
      STRIPE_WEBHOOK_SECRET: 'stripe-test-secret-32-chars-minimum',
    }),
  );
  assert.deepEqual(devWithCredsRegistry.listEnabledExternalGateways(), ['vnpay', 'momo', 'stripe']);
  assert.ok(
    devWithCredsRegistry
      .getAdapter('vnpay')
      ?.buildCheckoutUrl(sampleReq)
      ?.includes('vnp_SecureHash='),
  );
});

test('UAT-01: PaymentOrdersService blocks order creation and reports collection_enabled=false when BILLING_COLLECTION_ENABLED=false', async () => {
  const db = makeFakeDbForEnrollment('active');
  let idemCalled = false;
  const config = new AppConfig({
    ...prodBaseEnv,
    BILLING_COLLECTION_ENABLED: 'false',
  });
  const service = new PaymentOrdersService(
    db,
    {} as Pagination,
    makeFakeIdem(db, () => {
      idemCalled = true;
    }),
    new FixedClock(),
    config,
    makeFakeRepo(),
    undefined,
    undefined,
    { getVietQrBankConfig: async () => ({}), getSchedulingPolicy: async () => undefined } as never,
    undefined,
    new GatewayAdapterRegistry(config),
  );

  const quote = paymentOrderQuoteOutput.parse(await service.quote(studentActor, ENROLLMENT_ID));
  assert.equal(quote.collection_enabled, false);
  assert.deepEqual(quote.available_gateways, []);
  assert.equal(quote.available, false);
  assert.equal(quote.can_choose_credit_units, false);
  assert.equal(quote.blocked_code, 'BILLING_COLLECTION_DISABLED');

  await assert.rejects(
    async () =>
      service.create(studentActor, { enrollment_id: ENROLLMENT_ID, credit_units: 4 }, 'idem-1'),
    (err: unknown) =>
      err instanceof AppError && err.status === 503 && err.code === 'BILLING_COLLECTION_DISABLED',
  );
  assert.equal(idemCalled, false);
});

test('UAT-01: PaymentOrdersService in production rejects VietQR without real bank config and accepts real platform_settings bank while rejecting VNPay/MoMo/Stripe', async () => {
  const db = makeFakeDbForEnrollment('active');
  const config = new AppConfig(prodBaseEnv);
  const registry = new GatewayAdapterRegistry(config);

  // 1. Production with empty platform_settings.vietqr_bank_config and no BILLING_BANK_* env vars
  const unconfiguredService = new PaymentOrdersService(
    db,
    {} as Pagination,
    makeFakeIdem(db),
    new FixedClock(),
    config,
    makeFakeRepo(),
    undefined,
    undefined,
    { getVietQrBankConfig: async () => ({}), getSchedulingPolicy: async () => undefined } as never,
    undefined,
    registry,
  );

  const unconfiguredQuote = paymentOrderQuoteOutput.parse(
    await unconfiguredService.quote(studentActor, ENROLLMENT_ID),
  );
  assert.equal(unconfiguredQuote.collection_enabled, true);
  assert.deepEqual(unconfiguredQuote.available_gateways, []);
  assert.equal(unconfiguredQuote.available, false);
  assert.equal(unconfiguredQuote.can_choose_credit_units, false);
  assert.equal(unconfiguredQuote.blocked_code, 'BILLING_BANK_NOT_CONFIGURED');

  await assert.rejects(
    () =>
      unconfiguredService.create(
        studentActor,
        { enrollment_id: ENROLLMENT_ID, credit_units: 4 },
        'idem-unconfigured',
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 503 && err.code === 'BILLING_BANK_NOT_CONFIGURED',
  );

  // 2. Production with fake placeholder 0000123456789 in platform_settings must also be rejected
  const placeholderService = new PaymentOrdersService(
    db,
    {} as Pagination,
    makeFakeIdem(db),
    new FixedClock(),
    config,
    makeFakeRepo(),
    undefined,
    undefined,
    {
      getVietQrBankConfig: async () => ({
        bank_bin: '970422',
        bank_account: '0000123456789',
        bank_account_name: 'FLUENTDUO EDUCATION',
      }),
      getSchedulingPolicy: async () => undefined,
    } as never,
    undefined,
    registry,
  );
  await assert.rejects(
    () =>
      placeholderService.create(
        studentActor,
        { enrollment_id: ENROLLMENT_ID, credit_units: 4 },
        'idem-placeholder',
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 503 && err.code === 'BILLING_BANK_NOT_CONFIGURED',
  );

  // 3. Production with real platform_settings bank config enables ONLY vietqr_sepay and rejects vnpay/momo/stripe
  const createdRows: Array<Record<string, unknown>> = [];
  const configuredService = new PaymentOrdersService(
    db,
    {} as Pagination,
    makeFakeIdem(db),
    new FixedClock(),
    config,
    makeFakeRepo(createdRows),
    undefined,
    undefined,
    {
      getVietQrBankConfig: async () => ({
        bank_bin: '970436',
        bank_account: '1029384756',
        bank_account_name: 'CONG TY TNHH FLUENTDUO',
      }),
      getSchedulingPolicy: async () => undefined,
    } as never,
    undefined,
    registry,
  );

  const configuredQuote = paymentOrderQuoteOutput.parse(
    await configuredService.quote(studentActor, ENROLLMENT_ID),
  );
  assert.equal(configuredQuote.collection_enabled, true);
  assert.deepEqual(configuredQuote.available_gateways, ['vietqr_sepay']);
  assert.equal(configuredQuote.available, true);
  assert.equal(configuredQuote.amount_vnd, 1_200_000);

  for (const blockedGateway of ['vnpay', 'momo', 'stripe'] as const) {
    await assert.rejects(
      () =>
        configuredService.create(
          studentActor,
          { enrollment_id: ENROLLMENT_ID, credit_units: 4, gateway_provider: blockedGateway },
          `idem-${blockedGateway}`,
        ),
      (err: unknown) =>
        err instanceof AppError && err.status === 503 && err.code === 'GATEWAY_NOT_ENABLED',
    );
  }

  const created = await configuredService.create(
    studentActor,
    { enrollment_id: ENROLLMENT_ID, credit_units: 4 },
    'idem-vietqr-ok',
  );
  assert.equal(created.status, 201);
  const createdBody = paymentOrderOutput.parse(created.body);
  assert.equal(createdBody.gateway_provider, 'vietqr_sepay');
  assert.equal(createdBody.bank_bin, '970436');
  assert.equal(createdBody.account_number, '1029384756');
  assert.equal(createdBody.account_name, 'CONG TY TNHH FLUENTDUO');
  assert.ok(createdBody.qr_payload.includes('1029384756'));
  assert.equal(createdRows.length, 1);

  // Verify OpenAPI 3.0 serialization for updated quote schema
  assert.equal(typeof z.toJSONSchema(paymentOrderQuoteOutput, { target: 'openapi-3.0' }), 'object');
});

test('UAT-01: toPaymentOrderDto omits VietQR bank/QR details on non-VietQR orders and strips placeholder account in production', () => {
  const baseRow: PaymentOrderRow = {
    id: ORDER_ID,
    enrollment_id: ENROLLMENT_ID,
    created_by: STUDENT_ID,
    provider: 'vnpay',
    gateway_provider: 'vnpay',
    checkout_url: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=FDTEST123456',
    voucher_code: null,
    discount_vnd: 0,
    order_code: 'FDTEST12345678',
    bank_bin: '970422',
    account_number: '0000123456789',
    account_name: 'FLUENTDUO EDUCATION',
    amount_vnd: 1_200_000,
    credit_units: 4,
    status: 'pending',
    payment_id: null,
    expires_at: '2026-12-13T02:00:00.000Z',
    paid_at: null,
    cancelled_at: null,
    version: 1,
    created_at: '2026-12-13T01:30:00.000Z',
  };

  const nonVietQrDto = toPaymentOrderDto(baseRow, true, false, false);
  assert.equal(nonVietQrDto.qr_payload, '');
  assert.equal(nonVietQrDto.bank_bin, '');
  assert.equal(nonVietQrDto.account_number, '');
  assert.equal(nonVietQrDto.account_name, '');

  const prodFakeBankDto = toPaymentOrderDto(
    {
      ...baseRow,
      provider: 'vietqr_sepay',
      gateway_provider: 'vietqr_sepay',
      checkout_url: null,
    },
    true,
    false,
    true,
  );
  assert.equal(prodFakeBankDto.qr_payload, '');
  assert.equal(prodFakeBankDto.bank_bin, '');
  assert.equal(prodFakeBankDto.account_number, '');
  assert.equal(prodFakeBankDto.account_name, '');
});

test('UAT-15: Invoice PDF formats issued date & footer timestamp in Asia/Ho_Chi_Minh (GMT+7) and VND with Vietnamese dot grouping', () => {
  // 2026-12-12T18:28:19.389000Z is 2026-12-13 01:28:19 GMT+7 (must NOT show yesterday 12/12/2026)
  assert.equal(formatIssuedDateVi('2026-12-12T18:28:19.389000Z'), '13/12/2026');
  assert.equal(formatIssuedDateVi('2026-12-12T17:00:00.000000Z'), '13/12/2026');
  assert.equal(
    formatIssuedTimestampVi('2026-12-13T01:28:19.389000Z'),
    '13/12/2026 08:28:19 (GMT+7)',
  );
  assert.equal(
    formatIssuedTimestampVi('2026-12-12T17:05:09.123456Z'),
    '13/12/2026 00:05:09 (GMT+7)',
  );
  assert.equal(formatVndLabel(4_800_000), '4.800.000 VND');
  assert.equal(formatVndLabel(900_000), '900.000 VND');
  assert.equal(formatVndLabel(0), '0 VND');

  const pdf = buildInvoicePdfBuffer({
    invoiceNumber: 'INV-20261213-33333333',
    issuedAt: '2026-12-12T18:28:19.389000Z',
    buyerName: 'Nguyễn Minh Anh',
    courseTitle: 'Tiếng Anh Công Việc 1-1',
    creditUnits: 16,
    grossAmountVnd: 5_000_000,
    discountVnd: 200_000,
    paidAmountVnd: 4_800_000,
    voucherCode: 'TET2027',
    paymentMethod: 'bank_transfer',
    paymentReference: 'WEBHOOK:vietqr_sepay:TX999',
  });

  const joinedText = extractInvoicePdfActualText(pdf).join('\n');
  assert.ok(
    joinedText.includes('Ngày lập: 13/12/2026'),
    `Expected GMT+7 date, got:\n${joinedText}`,
  );
  assert.ok(joinedText.includes('4.800.000 VND'), `Expected dot-grouped VND, got:\n${joinedText}`);
  assert.ok(joinedText.includes('5.000.000 VND'));
  assert.ok(joinedText.includes('-200.000 VND'));
  assert.ok(!joinedText.includes('4,800,000 VND'), 'Must not use US comma grouping');
  assert.ok(
    joinedText.includes('13/12/2026 01:28:19 (GMT+7)'),
    `Expected GMT+7 footer timestamp, got:\n${joinedText}`,
  );
  assert.ok(
    !joinedText.includes('2026-12-12T18:28:19.389000Z') && !joinedText.includes('.389000Z'),
    `Must not print raw UTC microsecond timestamp, got:\n${joinedText}`,
  );
});
