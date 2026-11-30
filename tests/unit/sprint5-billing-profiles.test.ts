import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { parse } from '../../apps/api/src/bootstrap/input';
import {
  adminTeacherProfilePatch,
  studentPatch,
} from '../../apps/api/src/modules/academics/academics.dto';
import { paymentInput } from '../../apps/api/src/modules/billing/billing.dto';
import { BillingWorkerService } from '../../apps/api/src/modules/billing/billing-worker.service';
import { computeProRataLotRefundVnd } from '../../apps/api/src/modules/billing/payment.policy';
import { computeEstimatedPayoutVnd } from '../../apps/api/src/modules/learning/presentation/teacher-dashboard.contract';

test('F5.1 paymentInput enforces complimentary=0 VND and paid>0 VND', () => {
  const enrollmentId = randomUUID();
  const complimentary = parse(paymentInput, {
    enrollment_id: enrollmentId,
    amount_vnd: 0,
    credit_units: 2,
    method: 'complimentary',
    reference: 'GIFT-2026-01',
  });
  assert.equal(complimentary.method, 'complimentary');
  assert.equal(complimentary.amount_vnd, 0);

  assert.throws(
    () =>
      parse(paymentInput, {
        enrollment_id: enrollmentId,
        amount_vnd: 100000,
        credit_units: 2,
        method: 'complimentary',
        reference: 'GIFT-NONZERO',
      }),
    /VALIDATION_FAILED/,
  );

  for (const method of ['cash', 'bank_transfer'] as const) {
    assert.throws(
      () =>
        parse(paymentInput, {
          enrollment_id: enrollmentId,
          amount_vnd: 0,
          credit_units: 2,
          method,
          reference: `ZERO-${method}`,
        }),
      /VALIDATION_FAILED/,
    );
  }

  assert.equal(computeProRataLotRefundVnd(0, 2, 0, 2), 0);
});

test('F5.2 BillingWorkerService runs both stale-order expiry and recovery and clears interval on destroy', async () => {
  const calls: string[] = [];
  const worker = new BillingWorkerService(
    {} as never,
    {
      findPendingReceivedIds: async () => {
        calls.push('recover');
        return [];
      },
    } as never,
    {
      reconcileEvent: async () => ({ status: 'ignored' }),
    } as never,
    {
      expireStaleOrders: async (_db: unknown, now: Date) => {
        assert.ok(now instanceof Date);
        calls.push('expire');
        return 2;
      },
    } as never,
    {
      now: () => new Date('2026-12-01T00:00:00Z'),
    } as never,
    {
      env: { NODE_ENV: 'development', BILLING_WORKER_INTERVAL_MS: 60_000 },
    } as never,
  );

  const result = await worker.runTick();
  assert.deepEqual(calls, ['expire', 'recover']);
  assert.equal(result.expiredOrders, 2);
  assert.equal(result.recoveredEvents, 0);

  await worker.onModuleInit();
  worker.onModuleDestroy();
});

test('F5.3 studentPatch, adminTeacherProfilePatch and payout helper enforce structured validation', () => {
  const validStudent = parse(studentPatch, {
    version: 1,
    cefr_target: 'B2',
    target_deadline: '2026-12-31',
    preferred_skills: ['speaking', 'listening'],
  });
  assert.equal(validStudent.cefr_target, 'B2');
  assert.equal(validStudent.target_deadline, '2026-12-31');
  assert.deepEqual(validStudent.preferred_skills, ['speaking', 'listening']);

  assert.throws(() => parse(studentPatch, { version: 1, cefr_target: 'D1' }), /VALIDATION_FAILED/);
  assert.throws(
    () => parse(studentPatch, { version: 1, preferred_skills: ['cooking'] }),
    /VALIDATION_FAILED/,
  );

  const validTeacher = parse(adminTeacherProfilePatch, {
    version: 2,
    bio: 'Giảng viên IELTS',
    specialties: 'IELTS Speaking, Business',
    experience_years: 5,
    profile_url: 'https://linkedin.com/in/gv-minh',
    hourly_rate_vnd: 250000,
  });
  assert.equal(validTeacher.hourly_rate_vnd, 250000);
  assert.equal(validTeacher.experience_years, 5);

  assert.throws(
    () => parse(adminTeacherProfilePatch, { version: 2, hourly_rate_vnd: -1 }),
    /VALIDATION_FAILED/,
  );
  assert.throws(
    () => parse(adminTeacherProfilePatch, { version: 2, profile_url: 'http://example.com/cv' }),
    /VALIDATION_FAILED/,
  );

  assert.equal(computeEstimatedPayoutVnd(4, null), null);
  assert.equal(computeEstimatedPayoutVnd(4.5, 200000), 900000);
});
