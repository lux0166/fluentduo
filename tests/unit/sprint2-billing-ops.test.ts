import { strict as assert } from 'node:assert';
import { createHmac } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import { parse } from '../../apps/api/src/bootstrap/input';
import { coursePatch } from '../../apps/api/src/modules/academics/academics.dto';
import {
  demoCardCheckoutInput,
  demoCardCheckoutOutput,
  paymentOrderOutput,
} from '../../apps/api/src/modules/billing/billing.dto';
import {
  evaluateDemoCardPayment,
  normalizeWebhookPayload,
  verifySePayApiKey,
} from '../../apps/api/src/modules/billing/payment.policy';
import { PaymentOrdersService } from '../../apps/api/src/modules/billing/payment-orders.service';
import { WebhookReconciliationService } from '../../apps/api/src/modules/billing/webhook-reconciliation.service';
import { AvailabilityRepository } from '../../apps/api/src/modules/scheduling/availability.repository';
import { LessonStateService } from '../../apps/api/src/modules/scheduling/lesson-state.service';
import { lessonQuery } from '../../apps/api/src/modules/scheduling/scheduling.dto';
import { checkCompletionTime } from '../../apps/api/src/modules/scheduling/scheduling.policy';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

const appError = (status: number, code: string) => (err: unknown) =>
  err instanceof AppError && err.status === status && err.code === code;

test('F2.1: SePay Authorization Apikey verification is timing-safe and strict', () => {
  const secret = 'sepay-live-secret-value-at-least-32-chars';
  assert.equal(verifySePayApiKey(`Apikey ${secret}`, secret), true);
  assert.equal(verifySePayApiKey(`  apikey   ${secret}  `, secret), true);
  assert.equal(verifySePayApiKey(`Bearer ${secret}`, secret), false);
  assert.equal(verifySePayApiKey(`Apikey ${secret}x`, secret), false);
  assert.equal(verifySePayApiKey('Apikey wrong-secret', secret), false);
  assert.equal(verifySePayApiKey(undefined, secret), false);
  assert.equal(verifySePayApiKey([`Apikey ${secret}`], secret), false);
  assert.equal(verifySePayApiKey(`Apikey ${secret}`, ''), false);
});

test('F2.1: WebhookReconciliationService accepts both SePay Apikey and legacy HMAC for vietqr_sepay, rejects wrong/missing auth', () => {
  const secret = 'a-strong-sepay-webhook-secret-32-chars-plus';
  const sepayConfig = new AppConfig({
    NODE_ENV: 'production',
    DATABASE_URL: 'postgresql://app:secret@db.internal:5432/fluentduo',
    APP_ORIGIN: 'https://fluentduo.example.com',
    CSRF_SECRET: 'prod-csrf-secret-value-at-least-32-chars-long',
    TRUST_PROXY_HOPS: '1',
    BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
    BILLING_WEBHOOK_SECRET: secret,
  });
  const svc = new WebhookReconciliationService(
    null as never,
    null as never,
    null as never,
    null as never,
    sepayConfig,
    null as never,
  );
  const rawBody = Buffer.from('{"id":92704}');
  const hmacSig = `sha256=${createHmac('sha256', secret).update(rawBody).digest('hex')}`;

  assert.equal(svc.authenticateWebhook('vietqr_sepay', rawBody, hmacSig, undefined), 'live_hmac');
  assert.equal(
    svc.authenticateWebhook('vietqr_sepay', rawBody, undefined, `Apikey ${secret}`),
    'live_hmac',
  );

  assert.throws(
    () => svc.authenticateWebhook('vietqr_sepay', rawBody, undefined, 'Apikey wrong-key'),
    appError(401, 'INVALID_WEBHOOK_SIGNATURE'),
  );
  assert.throws(
    () => svc.authenticateWebhook('vietqr_sepay', rawBody, undefined),
    appError(401, 'INVALID_WEBHOOK_SIGNATURE'),
  );

  const sandboxConfig = new AppConfig({
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
    APP_ORIGIN: 'https://sandbox.example.com',
    CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
    BILLING_WEBHOOK_PROVIDER: 'vietqr_sandbox',
    BILLING_WEBHOOK_SECRET: secret,
  });
  const sandboxSvc = new WebhookReconciliationService(
    null as never,
    null as never,
    null as never,
    null as never,
    sandboxConfig,
    null as never,
  );
  assert.throws(
    () => sandboxSvc.authenticateWebhook('vietqr_sandbox', rawBody, undefined, `Apikey ${secret}`),
    appError(401, 'INVALID_WEBHOOK_SIGNATURE'),
  );
});

test('F2.1: SePay camelCase payload normalizes VN +07:00 timestamp and defaults currency to VND while preserving snake_case', () => {
  const sepayBody = {
    id: 92704,
    gateway: 'Vietcombank',
    transactionDate: '2026-10-24 08:30:15',
    accountNumber: '0000123456789',
    code: null,
    content: 'MBVCB.12345 FDABC123456789',
    transferType: 'in',
    transferAmount: 1200000,
    accumulated: 19077000,
    subAccount: null,
    referenceCode: 'MBVCB.3278907687',
    description: '',
  };
  const normalized = normalizeWebhookPayload('vietqr_sepay', sepayBody);
  assert.deepEqual(normalized.input, {
    provider_tx_id: '92704',
    account_number: '0000123456789',
    transfer_direction: 'in',
    currency: 'VND',
    amount_vnd: 1200000,
    transfer_content: 'MBVCB.12345 FDABC123456789',
    occurred_at: '2026-10-24T01:30:15.000Z',
  });
  assert.equal(normalized.rawObject.transfer_direction, 'in');
  assert.equal(normalized.rawObject.currency, 'VND');
  assert.equal(normalized.rawObject.gateway, 'Vietcombank');

  const legacyBody = {
    provider_tx_id: 'TX-LEGACY-1',
    account_number: '0000123456789',
    transfer_direction: 'in',
    currency: 'VND',
    amount_vnd: 600000,
    transfer_content: 'FDLEGACY123456',
    occurred_at: '2026-10-24T01:30:15.000Z',
  };
  assert.equal(
    normalizeWebhookPayload('vietqr_sepay', legacyBody).input.provider_tx_id,
    'TX-LEGACY-1',
  );
  assert.equal(
    normalizeWebhookPayload('vietqr_sandbox', legacyBody).input.provider_tx_id,
    'TX-LEGACY-1',
  );

  assert.throws(
    () =>
      normalizeWebhookPayload('vietqr_sepay', {
        ...sepayBody,
        transactionDate: '2026-02-31 08:30:15',
      }),
    appError(422, 'VALIDATION_FAILED'),
  );
});

test('F2.2: evaluateDemoCardPayment enforces allowlisted demo cards, CVV rules, and expiry', () => {
  const now = new Date('2026-10-24T00:00:00.000Z');
  assert.deepEqual(
    evaluateDemoCardPayment(
      {
        cardNumber: '4242 4242 4242 4242',
        cardholderName: 'NGUYEN VAN DEMO',
        expiry: '12/29',
        cvv: '123',
      },
      now,
    ),
    { outcome: 'approved', last4: '4242' },
  );
  assert.deepEqual(
    evaluateDemoCardPayment(
      {
        cardNumber: '4000-0000-0000-0002',
        cardholderName: 'NGUYEN VAN DEMO',
        expiry: '12/29',
        cvv: '123',
      },
      now,
    ),
    { outcome: 'declined', last4: '0002' },
  );
  assert.deepEqual(
    evaluateDemoCardPayment(
      {
        cardNumber: '4242424242424242',
        cardholderName: 'NGUYEN VAN DEMO',
        expiry: '12/29',
        cvv: '000',
      },
      now,
    ),
    { outcome: 'declined', last4: '4242' },
  );
  assert.deepEqual(
    evaluateDemoCardPayment(
      {
        cardNumber: '4000 0000 0000 0099',
        cardholderName: 'NGUYEN VAN DEMO',
        expiry: '12/29',
        cvv: '999',
      },
      now,
    ),
    { outcome: 'amount_mismatch', last4: '0099' },
  );

  assert.throws(
    () =>
      evaluateDemoCardPayment(
        {
          cardNumber: '4111 1111 1111 1111',
          cardholderName: 'REAL CARD HOLDER',
          expiry: '12/29',
          cvv: '123',
        },
        now,
      ),
    appError(422, 'DEMO_CARD_UNSUPPORTED'),
  );
  assert.throws(
    () =>
      evaluateDemoCardPayment(
        {
          cardNumber: '4242 4242 4242 4242',
          cardholderName: 'NGUYEN VAN DEMO',
          expiry: '09/26',
          cvv: '123',
        },
        now,
      ),
    appError(422, 'DEMO_CARD_EXPIRED'),
  );
  assert.throws(
    () =>
      evaluateDemoCardPayment(
        {
          cardNumber: '4242 4242 4242 4242',
          cardholderName: 'NGUYEN VAN DEMO',
          expiry: '12/29',
          cvv: '12',
        },
        now,
      ),
    appError(422, 'INVALID_DEMO_CVV'),
  );
});

test('F2.2: PaymentOrdersService.demoCheckout returns 404 in production or vietqr_sepay and keeps 6-arg constructor compatibility', () => {
  for (const schema of [demoCardCheckoutInput, demoCardCheckoutOutput, paymentOrderOutput]) {
    assert.equal(typeof z.toJSONSchema(schema, { target: 'openapi-3.0' }), 'object');
  }

  const studentActor = {
    id: '00000000-0000-4000-8000-000000000101',
    roles: ['student' as const],
    permissions: [],
    display_name: 'Student',
    email: 'student@example.invalid',
    must_change_password: false,
    session_id: '00000000-0000-4000-8000-000000000102',
    csrf_token_hash: '0'.repeat(64),
  };
  const payload = {
    version: 1,
    card_number: '4242 4242 4242 4242',
    cardholder_name: 'NGUYEN VAN DEMO',
    expiry: '12/29',
    cvv: '123',
  };

  const sixArgSvc = new PaymentOrdersService(
    null as never,
    null as never,
    null as never,
    null as never,
    new AppConfig({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
      APP_ORIGIN: 'https://sandbox.example.com',
      CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
      BILLING_WEBHOOK_PROVIDER: 'vietqr_sandbox',
    }),
    null as never,
  );
  assert.throws(
    () =>
      sixArgSvc.demoCheckout(studentActor, '00000000-0000-4000-8000-000000000201', payload, 'k1'),
    appError(404, 'NOT_FOUND'),
  );

  const prodSvc = new PaymentOrdersService(
    null as never,
    null as never,
    null as never,
    null as never,
    new AppConfig({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://app:secret@db.internal:5432/fluentduo',
      APP_ORIGIN: 'https://fluentduo.example.com',
      CSRF_SECRET: 'prod-csrf-secret-value-at-least-32-chars-long',
      TRUST_PROXY_HOPS: '1',
      BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
      BILLING_WEBHOOK_SECRET: 'a-strong-sepay-webhook-secret-32-chars-plus',
    }),
    null as never,
    new AvailabilityRepository(),
    {} as never,
  );
  assert.throws(
    () => prodSvc.demoCheckout(studentActor, '00000000-0000-4000-8000-000000000201', payload, 'k2'),
    appError(404, 'NOT_FOUND'),
  );

  const devSepaySvc = new PaymentOrdersService(
    null as never,
    null as never,
    null as never,
    null as never,
    new AppConfig({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgresql://app:secret@127.0.0.1:5432/fluentduo',
      APP_ORIGIN: 'https://sandbox.example.com',
      CSRF_SECRET: 'dev-csrf-secret-value-at-least-32-chars-long',
      BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
      BILLING_WEBHOOK_SECRET: 'a-strong-sepay-webhook-secret-32-chars-plus',
    }),
    null as never,
    new AvailabilityRepository(),
    {} as never,
  );
  assert.throws(
    () =>
      devSepaySvc.demoCheckout(studentActor, '00000000-0000-4000-8000-000000000201', payload, 'k3'),
    appError(404, 'NOT_FOUND'),
  );
});

test('F2.3: checkCompletionTime allows no_show at starts_at + 15m while keeping attended at ends_at', () => {
  const startsAt = new Date('2026-10-25T10:00:00.000Z');
  const endsAt = new Date('2026-10-25T11:00:00.000Z');

  assert.throws(
    () => checkCompletionTime('no_show', startsAt, endsAt, new Date('2026-10-25T10:14:59.000Z')),
    appError(409, 'TOO_EARLY'),
  );
  checkCompletionTime('no_show', startsAt, endsAt, new Date('2026-10-25T10:15:00.000Z'));

  assert.throws(
    () => checkCompletionTime('attended', startsAt, endsAt, new Date('2026-10-25T10:15:00.000Z')),
    appError(409, 'TOO_EARLY'),
  );
  assert.throws(
    () => checkCompletionTime('attended', startsAt, endsAt, new Date('2026-10-25T10:59:59.000Z')),
    appError(409, 'TOO_EARLY'),
  );
  checkCompletionTime('attended', startsAt, endsAt, endsAt);
});

test('F2.3: LessonStateService.complete allows Admin with scheduling.manage and rejects scheduling.view-only admin', async () => {
  const adminManage = {
    id: '00000000-0000-4000-8000-000000000301',
    roles: ['admin' as const],
    permissions: ['scheduling.manage' as const],
    display_name: 'Admin Ops',
    email: 'admin-ops@example.invalid',
    must_change_password: false,
    session_id: '00000000-0000-4000-8000-000000000302',
    csrf_token_hash: '0'.repeat(64),
  };
  const adminViewOnly = {
    ...adminManage,
    id: '00000000-0000-4000-8000-000000000303',
    permissions: ['scheduling.view' as const],
  };

  let reachedIdem = false;
  const svc = new LessonStateService(
    {} as never,
    {
      execute: async () => {
        reachedIdem = true;
        return { status: 200, body: {} };
      },
    } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
  );

  assert.throws(
    () =>
      svc.complete(
        adminViewOnly,
        '00000000-0000-4000-8000-000000000310',
        { attendance: 'attended', summary: 'Overdue closeout', version: 1 },
        'k-view',
      ),
    appError(403, 'FORBIDDEN'),
  );

  await svc.complete(
    adminManage,
    '00000000-0000-4000-8000-000000000310',
    { attendance: 'attended', summary: 'Overdue closeout', version: 1 },
    'k-manage',
  );
  assert.equal(reachedIdem, true);
});

test('F2.3: lessonQuery accepts enrollment_id and coursePatch accepts title, package_units, price_vnd', () => {
  const enrollmentId = '00000000-0000-4000-8000-000000000401';
  const parsedLessons = parse(lessonQuery, {
    from: '2026-10-24T00:00:00Z',
    to: '2026-10-31T00:00:00Z',
    enrollment_id: enrollmentId,
  });
  assert.equal(parsedLessons.enrollment_id, enrollmentId);

  const parsedCourse = parse(coursePatch, {
    title: 'IELTS Intensive 2027',
    package_units: 16,
    price_vnd: 4_800_000,
    version: 1,
    reason: 'Updated curriculum pricing for new cohorts',
  });
  assert.equal(parsedCourse.title, 'IELTS Intensive 2027');
  assert.equal(parsedCourse.package_units, 16);
  assert.equal(parsedCourse.price_vnd, 4_800_000);

  assert.throws(
    () => parse(coursePatch, { version: 1, reason: 'No fields' }),
    appError(422, 'VALIDATION_FAILED'),
  );
});
