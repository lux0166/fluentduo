import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  computeLotDisplayAllocations,
  formatPaymentReferenceLabel,
  isFreeTrialBillingEnrollment,
} from '../src/billing-types';

test('V3-01: isFreeTrialBillingEnrollment detects 0 VND trial enrollments and ignores paid enrollments', () => {
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: 0 }), true);
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: 2_400_000 }), false);
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: null }), false);
  assert.equal(isFreeTrialBillingEnrollment({ agreed_price_vnd: undefined }), false);
});

test('V3-01: formatPaymentReferenceLabel masks internal TRIAL UUID codes and preserves normal payment codes', () => {
  assert.equal(
    formatPaymentReferenceLabel('TRIAL-9c0c1234-5678-4abc-9def-0123456789ab'),
    'Gói học thử 1-1 miễn phí',
  );
  assert.equal(formatPaymentReferenceLabel('trial-abc123'), 'Gói học thử 1-1 miễn phí');
  assert.equal(formatPaymentReferenceLabel('VQR-2026-00042'), 'VQR-2026-00042');
  assert.equal(formatPaymentReferenceLabel('  '), 'Không có mã tham chiếu');
  assert.equal(formatPaymentReferenceLabel(null), 'Không có mã tham chiếu');
});

test('V3-01: computeLotDisplayAllocations subtracts consumed and lesson_reserved FIFO across lots', () => {
  const trialAlloc = computeLotDisplayAllocations(
    [{ id: 'lot-trial', remaining_units: 1, held_units: 0 }],
    { consumed: 0, lesson_reserved: 1 },
  );
  assert.deepEqual(trialAlloc.get('lot-trial'), {
    available: 0,
    reserved: 1,
    consumed: 0,
    held: 0,
  });

  const multiAlloc = computeLotDisplayAllocations(
    [
      { id: 'lot-1', remaining_units: 4, held_units: 0 },
      { id: 'lot-2', remaining_units: 6, held_units: 1 },
    ],
    { consumed: 5, lesson_reserved: 2 },
  );
  assert.deepEqual(multiAlloc.get('lot-1'), {
    available: 0,
    reserved: 0,
    consumed: 4,
    held: 0,
  });
  assert.deepEqual(multiAlloc.get('lot-2'), {
    available: 3,
    reserved: 2,
    consumed: 1,
    held: 1,
  });
});
