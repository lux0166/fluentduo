import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ApiError } from '../src/api';
import {
  billingErrorMessage,
  gatewaySubmitLabel,
  hasRenderableVietQrDetails,
  isVietQrGateway,
  resolveEnabledGateways,
  type PaymentOrder,
} from '../src/billing-types';
import { VietQrCard } from '../src/billing-orders';

function makeOrder(overrides: Partial<PaymentOrder> = {}): PaymentOrder {
  return {
    id: '55555555-5555-4555-8555-555555555555',
    enrollment_id: '33333333-3333-4333-8333-333333333333',
    created_by: '11111111-1111-4111-8111-111111111111',
    provider: 'vietqr_sepay',
    gateway_provider: 'vietqr_sepay',
    checkout_url: null,
    voucher_code: null,
    discount_vnd: 0,
    order_code: 'FD4Q5DOZV4974Y',
    bank_bin: '970436',
    account_number: '1029384756',
    account_name: 'CONG TY TNHH FLUENTDUO',
    amount_vnd: 4_800_000,
    credit_units: 16,
    status: 'pending',
    can_cancel: true,
    payment_id: null,
    qr_payload:
      '00020101021238540010A00000072701240006970436011010293847560208QRIBFTTA5303704540748000005802VN62180814FD4Q5DOZV4974Y6304ABCD',
    transfer_content: 'FD4Q5DOZV4974Y',
    expires_at: '2026-12-13T02:00:00.000Z',
    paid_at: null,
    cancelled_at: null,
    version: 1,
    created_at: '2026-12-13T01:30:00.000Z',
    ...overrides,
  };
}

test('UAT-01: billing-types maps disabled/unconfigured errors, resolves enabled gateways, and matches dynamic submit labels', () => {
  const fallback = () => 'fallback';
  assert.notEqual(
    billingErrorMessage(new ApiError('BILLING_COLLECTION_DISABLED', 503), fallback),
    'fallback',
  );
  assert.notEqual(
    billingErrorMessage(new ApiError('BILLING_BANK_NOT_CONFIGURED', 503), fallback),
    'fallback',
  );
  assert.notEqual(
    billingErrorMessage(new ApiError('GATEWAY_NOT_ENABLED', 503), fallback),
    'fallback',
  );

  assert.deepEqual(
    resolveEnabledGateways({ collection_enabled: false, available_gateways: ['vietqr_sepay'] }),
    { collectionEnabled: false, gateways: [] },
  );
  assert.deepEqual(resolveEnabledGateways({ collection_enabled: true, available_gateways: [] }), {
    collectionEnabled: true,
    gateways: [],
  });
  assert.deepEqual(
    resolveEnabledGateways({ collection_enabled: true, available_gateways: ['vietqr_sepay'] }),
    { collectionEnabled: true, gateways: ['vietqr_sepay'] },
  );
  assert.deepEqual(
    resolveEnabledGateways({
      collection_enabled: true,
      available_gateways: ['vietqr_sandbox', 'vnpay', 'momo', 'stripe'],
    }),
    { collectionEnabled: true, gateways: ['vietqr_sandbox', 'vnpay', 'momo', 'stripe'] },
  );
  // Legacy mock without available_gateways never invents unconfigured VNPay/MoMo/Stripe
  assert.deepEqual(resolveEnabledGateways({ blocked_code: null }), {
    collectionEnabled: true,
    gateways: ['vietqr_sepay'],
  });

  assert.equal(isVietQrGateway('vietqr_sepay'), true);
  assert.equal(isVietQrGateway('vietqr_sandbox'), true);
  assert.equal(isVietQrGateway('vnpay'), false);

  assert.equal(gatewaySubmitLabel('vietqr_sepay', false), 'Tạo mã VietQR thanh toán');
  assert.equal(gatewaySubmitLabel('vietqr_sepay', true), 'Đang tạo mã…');
  assert.equal(gatewaySubmitLabel('vnpay', false), 'Thanh toán qua VNPay');
  assert.equal(gatewaySubmitLabel('momo', false), 'Thanh toán qua Ví MoMo');
  assert.equal(gatewaySubmitLabel('stripe', false), 'Thanh toán qua Stripe');
  assert.equal(gatewaySubmitLabel('vnpay', true), 'Đang tạo liên kết…');

  assert.equal(hasRenderableVietQrDetails(makeOrder()), true);
  assert.equal(
    hasRenderableVietQrDetails(
      makeOrder({
        gateway_provider: 'vnpay',
        provider: 'vnpay',
        checkout_url: 'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?x=1',
      }),
    ),
    false,
  );
  assert.equal(
    hasRenderableVietQrDetails(makeOrder({ qr_payload: '', account_number: '', bank_bin: '' })),
    false,
  );
});

test('UAT-01: VietQrCard hides fake VietQR/bank details for non-VietQR or unconfigured orders and renders QR for valid VietQR orders', () => {
  // Valid VietQR order renders QR SVG + bank transfer rows + nowrap amount
  const validHtml = renderToStaticMarkup(createElement(VietQrCard, { order: makeOrder() }));
  assert.ok(validHtml.includes('Mã VietQR cho lệnh FD4Q5DOZV4974Y'));
  assert.ok(validHtml.includes('1029384756'));
  assert.ok(validHtml.includes('whitespace-nowrap'));

  // Non-VietQR (VNPay) order NEVER displays VietQR SVG or bank transfer account details
  const vnpayHtml = renderToStaticMarkup(
    createElement(VietQrCard, {
      order: makeOrder({
        provider: 'vnpay',
        gateway_provider: 'vnpay',
        checkout_url:
          'https://sandbox.vnpayment.vn/paymentv2/vpcpay.html?vnp_TxnRef=FD9Y0UROAKP310',
        bank_bin: '970422',
        account_number: '0000123456789',
        account_name: 'FLUENTDUO EDUCATION',
      }),
    }),
  );
  assert.ok(!vnpayHtml.includes('Mã VietQR cho lệnh'));
  assert.ok(!vnpayHtml.includes('0000123456789'));
  assert.ok(!vnpayHtml.includes('MB Bank'));
  assert.ok(!vnpayHtml.includes('Số tài khoản'));
  assert.ok(vnpayHtml.includes('Mở cổng thanh toán VNPay'));

  // Disabled / stripped VietQR order NEVER crashes or displays bank account details
  const strippedHtml = renderToStaticMarkup(
    createElement(VietQrCard, {
      order: makeOrder({
        qr_payload: '',
        bank_bin: '',
        account_number: '',
        account_name: '',
      }),
    }),
  );
  assert.ok(!strippedHtml.includes('Mã VietQR cho lệnh'));
  assert.ok(!strippedHtml.includes('Số tài khoản'));
});

test('UAT-01 & UAT-08: learner-billing.tsx and billing-orders.tsx render only enabled gateways, dynamic submit CTA, and responsive mobile rows with nowrap VND', () => {
  const srcDir = path.join(import.meta.dirname, '..', 'src');
  const learnerBilling = readFileSync(path.join(srcDir, 'learner-billing.tsx'), 'utf8');
  const billingOrders = readFileSync(path.join(srcDir, 'billing-orders.tsx'), 'utf8');

  for (const [name, content] of [
    ['learner-billing.tsx', learnerBilling],
    ['billing-orders.tsx', billingOrders],
  ] as const) {
    assert.doesNotMatch(
      content,
      /<option value="vnpay">/,
      `${name} must not hardcode VNPay gateway option unconditionally`,
    );
    assert.doesNotMatch(
      content,
      /<option value="momo">/,
      `${name} must not hardcode MoMo gateway option unconditionally`,
    );
    assert.doesNotMatch(
      content,
      /<option value="stripe">/,
      `${name} must not hardcode Stripe gateway option unconditionally`,
    );
    assert.match(
      content,
      /gatewaySubmitLabel\(/,
      `${name} must compute submit CTA label dynamically via gatewaySubmitLabel`,
    );
    assert.match(
      content,
      /resolveEnabledGateways\(/,
      `${name} must filter gateways from server availability via resolveEnabledGateways`,
    );
    assert.match(
      content,
      /flex-col[\s\S]*?sm:flex-row/,
      `${name} must stack billing list rows cleanly on mobile (390px)`,
    );
  }

  // UAT-08: VND amounts in Giao dịch ghi nhận & Lệnh VietQR must have whitespace-nowrap and no breakable "· {formatVnd(" span
  assert.doesNotMatch(
    learnerBilling,
    /<span>\s*·\s*\{formatVnd\(order\.amount_vnd\)\}/,
    'Lệnh VietQR must not leave a breakable middle dot before the VND amount',
  );
  assert.match(
    learnerBilling,
    /whitespace-nowrap[^>]*>\s*\{formatVnd\(record\.amount_vnd\)\}/,
    'Giao dịch ghi nhận must keep VND amounts on one line with whitespace-nowrap',
  );
  assert.match(
    learnerBilling,
    /whitespace-nowrap[^>]*>\s*\{formatVnd\(order\.amount_vnd\)\}/,
    'Lệnh VietQR must keep VND amounts on one line with whitespace-nowrap',
  );
});
