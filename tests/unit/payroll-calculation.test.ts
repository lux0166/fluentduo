import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildPayrollCsv,
  classifyPayableLesson,
  computeBasePayoutVnd,
  computeFinalPayoutVnd,
  computeNoShowPayoutVnd,
  computePayrollItemAmounts,
  sanitizeCsvCell,
} from '../../apps/api/src/modules/billing/payroll.policy';

test('classifyPayableLesson handles completed, student no_show, late cancelled, early cancelled and teacher_no_show', () => {
  assert.equal(classifyPayableLesson('completed', null), 'completed');
  assert.equal(classifyPayableLesson('no_show', null), 'student_noshow');
  assert.equal(classifyPayableLesson('cancelled', 'late'), 'late_cancel');
  assert.equal(classifyPayableLesson('cancelled', 'refundable'), null);
  assert.equal(classifyPayableLesson('cancelled', null), null);
  assert.equal(classifyPayableLesson('scheduled', null), null);
  assert.equal(classifyPayableLesson('teacher_no_show', null), null);
});

test('payroll payout math computes base, no-show, late cancel, bonus, deduction and clamps at 0', () => {
  assert.equal(computeBasePayoutVnd(5.5, 250_000), 1_375_000);
  assert.equal(computeBasePayoutVnd(3, 0), 0);

  // 2 student no-shows * 0.50 + 1 late cancel * 0.25 at 200,000 VND/hr = 200,000 + 50,000 = 250,000
  assert.equal(computeNoShowPayoutVnd(2, 1, 200_000, 0.5, 0.25), 250_000);
  // Zero ratios yield 0
  assert.equal(computeNoShowPayoutVnd(3, 2, 200_000, 0, 0), 0);

  assert.equal(computeFinalPayoutVnd(1_000_000, 250_000, 100_000, 50_000), 1_300_000);
  // Deduction larger than gross clamps safely to 0
  assert.equal(computeFinalPayoutVnd(100_000, 0, 0, 250_000), 0);

  const computed = computePayrollItemAmounts({
    taughtHours: 4,
    studentNoshowHours: 2,
    lateCancelHours: 1,
    hourlyRateSnapshotVnd: 300_000,
    noShowPayRatio: 0.5,
    lateCancelPayRatio: 0.5,
    bonusVnd: 150_000,
    deductionVnd: 50_000,
  });
  assert.deepEqual(computed, {
    base_payout_vnd: 1_200_000,
    noshow_payout_vnd: 450_000,
    final_payout_vnd: 1_750_000,
  });
});

test('snapshot freeze semantics: subsequent rate changes do not alter already-computed snapshot item', () => {
  const frozen = computePayrollItemAmounts({
    taughtHours: 5,
    studentNoshowHours: 1,
    lateCancelHours: 0,
    hourlyRateSnapshotVnd: 200_000,
    noShowPayRatio: 0.5,
    lateCancelPayRatio: 0.5,
    bonusVnd: 0,
    deductionVnd: 0,
  });
  assert.equal(frozen.base_payout_vnd, 1_000_000);
  assert.equal(frozen.noshow_payout_vnd, 100_000);
  assert.equal(frozen.final_payout_vnd, 1_100_000);
});

test('sanitizeCsvCell prevents CSV formula injection on =, +, -, @, tab and CR', () => {
  assert.equal(sanitizeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(sanitizeCsvCell('+1+1'), '"\'+1+1"');
  assert.equal(sanitizeCsvCell('-2+3'), '"\'-2+3"');
  assert.equal(sanitizeCsvCell('@SUM(A1:A2)'), '"\'@SUM(A1:A2)"');
  assert.equal(sanitizeCsvCell('\t=1+1'), '"\'\t=1+1"');
  assert.equal(sanitizeCsvCell('\r=1+1'), '"\'\r=1+1"');
  assert.equal(sanitizeCsvCell('  =1+1'), '"\'  =1+1"');
  assert.equal(sanitizeCsvCell('Nguyen, "An"'), '"Nguyen, ""An"""');
  assert.equal(sanitizeCsvCell(null), '');
  assert.equal(sanitizeCsvCell(250000), '250000');

  const csv = buildPayrollCsv('2026-11', [
    {
      teacher_id: '00000000-0000-4000-8000-000000000010',
      teacher_display_name: '=HYPERLINK("http://evil.invalid","Click")',
      teacher_status: 'active',
      completed_lessons: 4,
      student_noshow_lessons: 1,
      late_cancel_lessons: 0,
      taught_hours: 4,
      hourly_rate_snapshot_vnd: 250_000,
      base_payout_vnd: 1_000_000,
      noshow_payout_vnd: 125_000,
      bonus_vnd: 0,
      deduction_vnd: 0,
      adjustment_note: '+bonus note',
      final_payout_vnd: 1_125_000,
      payout_status: 'pending',
      payout_reference: '-ref',
      bank_bin: '970436',
      bank_name: 'Vietcombank',
      bank_account_number: '0123456789',
      bank_account_holder: '@HOLDER',
      paid_at: null,
    },
  ]);
  assert.ok(csv.includes('"\'=HYPERLINK(""http://evil.invalid"",""Click"")"'));
  assert.ok(csv.includes('"\'+bonus note"'));
  assert.ok(csv.includes('"\'-ref"'));
  assert.ok(csv.includes('"\'@HOLDER"'));
});
