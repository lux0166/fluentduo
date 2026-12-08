import assert from 'node:assert/strict';
import test from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import type { Database, SqlClient, Transaction } from '../../apps/api/src/shared/database/database';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import type { Pagination } from '../../apps/api/src/shared/database/pagination';
import { computeFifoRefundPlan } from '../../apps/api/src/modules/billing/payment.policy';
import { PaymentOrdersRepository } from '../../apps/api/src/modules/billing/payment-orders.repository';
import { RefundsService } from '../../apps/api/src/modules/billing/refunds.service';
import type { RefundsRepository } from '../../apps/api/src/modules/billing/refunds.repository';
import {
  VouchersService,
  releaseVoucherRedemptionForOrderInTx,
  rewardReferrerOnFirstPaymentInTx,
} from '../../apps/api/src/modules/billing/vouchers.service';
import { DashboardService } from '../../apps/api/src/modules/admin/dashboard.service';

class FixedClock extends Clock {
  override now(): Date {
    return new Date('2026-12-06T09:00:00.000Z');
  }
}

const STUDENT_ID = '11111111-1111-4111-8111-111111111111';
const REFERRER_ID = '22222222-2222-4222-8222-222222222222';
const ENROLLMENT_ID = '33333333-3333-4333-8333-333333333333';
const PAYMENT_ID = '44444444-4444-4444-8444-444444444444';
const ORDER_ID = '55555555-5555-4555-8555-555555555555';

const studentActor: Actor = {
  id: STUDENT_ID,
  roles: ['student'],
  permissions: [],
  display_name: 'Hoc Vien',
  email: 'student@test.invalid',
  must_change_password: false,
  session_id: '66666666-6666-4666-8666-666666666666',
  csrf_token_hash: '0'.repeat(64),
};

const adminActor: Actor = {
  id: '77777777-7777-4777-8777-777777777777',
  roles: ['admin'],
  permissions: ['dashboard.view', 'billing.view', 'scheduling.view', 'admissions.view'],
  display_name: 'Admin',
  email: 'admin@test.invalid',
  must_change_password: false,
  session_id: '88888888-8888-4888-8888-888888888888',
  csrf_token_hash: '0'.repeat(64),
};

test('BUG-08: applyReferralCode and rewardReferrerOnFirstPaymentInTx ignore complimentary / 0 VND payments', async () => {
  const capturedQueries: Array<{ sql: string; params: readonly unknown[] | undefined }> = [];

  const sqlClient: SqlClient = {
    query: async <T extends object = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[],
    ) => {
      capturedQueries.push({ sql, params });
      if (sql.includes('FROM referral_codes')) {
        return {
          rows: [{ id: 'rc-1', student_id: REFERRER_ID, code: 'FRIEND10' } as unknown as T],
          rowCount: 1,
        };
      }
      if (sql.includes('FROM referral_rewards')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('FROM payment_records p')) {
        // Confirm SQL filters out complimentary and 0 VND payments
        assert.match(sql, /p\.method\s*<>\s*'complimentary'/i);
        assert.match(sql, /p\.amount_vnd\s*>\s*0/i);
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('INSERT INTO referral_rewards')) {
        return {
          rows: [
            {
              id: 'rr-1',
              status: 'pending',
              reward_credit_units: 1,
              created_at: '2026-12-06T09:00:00.000000Z',
            } as unknown as T,
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const fakeIdem = {
    execute: async <T>(
      _actor: Actor,
      _route: string,
      _key: unknown,
      _input: unknown,
      work: (tx: Transaction) => Promise<{ status: number; body: T }>,
    ) => work(sqlClient as unknown as Transaction),
  } as unknown as Idempotency;

  const vouchersService = new VouchersService(
    {
      query: sqlClient.query,
      transaction: async (fn: (tx: Transaction) => unknown) =>
        fn(sqlClient as unknown as Transaction),
    } as unknown as Database,
    {} as Pagination,
    fakeIdem,
    new FixedClock(),
  );

  const applied = await vouchersService.applyReferralCode(
    studentActor,
    { code: 'FRIEND10' },
    'idem-1',
  );
  assert.equal(applied.status, 201);

  // rewardReferrerOnFirstPaymentInTx MUST skip complimentary & 0 VND payments
  let insertedRewardVoucher = false;
  const compTx: SqlClient = {
    query: async <T extends object = Record<string, unknown>>(sql: string) => {
      if (sql.includes('SELECT method, amount_vnd FROM payment_records')) {
        return { rows: [{ method: 'complimentary', amount_vnd: 0 } as unknown as T], rowCount: 1 };
      }
      if (sql.includes('INSERT INTO promo_vouchers')) {
        insertedRewardVoucher = true;
      }
      return { rows: [], rowCount: 0 };
    },
  };
  await rewardReferrerOnFirstPaymentInTx(compTx, {
    enrollmentId: ENROLLMENT_ID,
    paymentId: PAYMENT_ID,
    now: new Date('2026-12-06T09:00:00.000Z'),
  });
  assert.equal(
    insertedRewardVoucher,
    false,
    'Complimentary 0 VND payment must never reward referrer',
  );
});

test('BUG-22: computeFifoRefundPlan excludes complimentary/0-VND lots while preserving FIFO lesson usage, and RefundsService rejects 0 VND refunds', async () => {
  // Case 1: Only complimentary lot -> 0 refundable units
  const onlyComp = computeFifoRefundPlan(
    [
      {
        id: 'lot-comp',
        payment_id: 'pay-comp',
        total_units: 1,
        remaining_units: 1,
        held_units: 0,
        refunded_units: 0,
        amount_vnd: 0,
        payment_method: 'complimentary',
        lot_source: 'confirmed_payment',
        created_at: '2026-12-01T00:00:00Z',
      },
    ],
    0,
    1,
  );
  assert.equal(onlyComp.max_refundable_units, 0);
  assert.equal(onlyComp.sufficient, false);
  assert.equal(onlyComp.amount_vnd, 0);

  // Case 2: Trial complimentary lot (1u, 0 VND) then paid lot (4u, 800,000 VND); 1 lesson consumed
  const trialThenPaid = computeFifoRefundPlan(
    [
      {
        id: 'lot-trial',
        payment_id: 'pay-trial',
        total_units: 1,
        remaining_units: 1,
        held_units: 0,
        refunded_units: 0,
        amount_vnd: 0,
        payment_method: 'complimentary',
        lot_source: 'confirmed_payment',
        created_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 'lot-paid',
        payment_id: 'pay-paid',
        total_units: 4,
        remaining_units: 4,
        held_units: 0,
        refunded_units: 0,
        amount_vnd: 800_000,
        payment_method: 'bank_transfer',
        lot_source: 'confirmed_payment',
        created_at: '2026-12-02T00:00:00Z',
      },
    ],
    1,
    4,
  );
  assert.equal(trialThenPaid.max_refundable_units, 4);
  assert.equal(trialThenPaid.sufficient, true);
  assert.equal(trialThenPaid.amount_vnd, 800_000);
  assert.equal(trialThenPaid.allocations.length, 1);
  assert.equal(trialThenPaid.allocations[0]?.lot_id, 'lot-paid');

  // Case 3: Unconsumed complimentary lot cannot be refunded alongside paid lot
  const mixedUnused = computeFifoRefundPlan(
    [
      {
        id: 'lot-paid',
        payment_id: 'pay-paid',
        total_units: 4,
        remaining_units: 4,
        held_units: 0,
        refunded_units: 0,
        amount_vnd: 800_000,
        payment_method: 'bank_transfer',
        lot_source: 'confirmed_payment',
        created_at: '2026-12-01T00:00:00Z',
      },
      {
        id: 'lot-comp',
        payment_id: 'pay-comp',
        total_units: 1,
        remaining_units: 1,
        held_units: 0,
        refunded_units: 0,
        amount_vnd: 0,
        payment_method: 'complimentary',
        lot_source: 'confirmed_payment',
        created_at: '2026-12-02T00:00:00Z',
      },
    ],
    0,
    5,
  );
  assert.equal(mixedUnused.max_refundable_units, 4);
  assert.equal(mixedUnused.sufficient, false);

  // RefundsService.create rejects when amount_vnd <= 0 (e.g. complimentary lot only)
  const sqlClient: SqlClient = {
    query: async <T extends object = Record<string, unknown>>(sql: string) => {
      if (sql.includes('FROM enrollments')) {
        return {
          rows: [{ id: ENROLLMENT_ID, student_id: STUDENT_ID, status: 'active' } as unknown as T],
          rowCount: 1,
        };
      }
      return {
        rows: [
          {
            available: 1,
            lesson_reserved: 0,
            refund_held: 0,
            consumed: 0,
            refunded: 0,
            expired: 0,
            transferred: 0,
          } as unknown as T,
        ],
        rowCount: 1,
      };
    },
  };
  const fakeRepo = {
    listLotsForEnrollment: async () => [
      {
        id: 'lot-comp',
        payment_id: 'pay-comp',
        enrollment_id: ENROLLMENT_ID,
        total_units: 1,
        remaining_units: 1,
        held_units: 0,
        refunded_units: 0,
        expired_units: 0,
        transferred_units: 0,
        expires_at: null,
        amount_vnd: 0,
        lot_source: 'confirmed_payment',
        payment_reference: 'TRIAL-1',
        payment_method: 'complimentary',
        confirmation_source: 'manual_admin',
        payment_version: 1,
        created_at: '2026-12-01T00:00:00Z',
      },
    ],
    findConfirmedPaymentsWithoutLots: async () => [],
    allocatedVndByLot: async () => new Map(),
  } as unknown as RefundsRepository;
  const fakeIdem = {
    execute: async <T>(
      _actor: Actor,
      _route: string,
      _key: unknown,
      _input: unknown,
      work: (tx: Transaction) => Promise<{ status: number; body: T }>,
    ) => work(sqlClient as unknown as Transaction),
  } as unknown as Idempotency;
  const refundsService = new RefundsService(
    {
      query: sqlClient.query,
      transaction: async (fn: (tx: Transaction) => unknown) =>
        fn(sqlClient as unknown as Transaction),
    } as unknown as Database,
    {} as Pagination,
    fakeIdem,
    new FixedClock(),
    fakeRepo,
  );

  await assert.rejects(
    () =>
      refundsService.create(
        studentActor,
        {
          enrollment_id: ENROLLMENT_ID,
          units: 1,
          reason: 'Thử hoàn buổi miễn phí',
          bank_name: 'Vietcombank',
          bank_account_number: '1234567890',
          bank_account_holder: 'NGUYEN VAN A',
        },
        'idem-ref-1',
      ),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'INSUFFICIENT_CREDITS',
  );
});

test('BUG-09: claimVoucherInTx looks up normalizedCode, and voucher release on cancel/expire uses idempotent UPDATE without DELETE', async () => {
  const seenParams: Array<readonly unknown[] | undefined> = [];
  const voucherTx: SqlClient = {
    query: async <T extends object = Record<string, unknown>>(
      sql: string,
      params?: readonly unknown[],
    ) => {
      seenParams.push(params);
      if (sql.includes('UPDATE promo_vouchers')) {
        return { rows: [], rowCount: 0 };
      }
      if (sql.includes('SELECT') && sql.includes('FROM promo_vouchers')) {
        assert.equal(
          params?.[0],
          'WELCOME20',
          'Must look up normalizedCode instead of raw params.code',
        );
        return {
          rows: [
            {
              id: 'v1',
              code: 'WELCOME20',
              discount_type: 'percent',
              discount_value: 20,
              max_discount_vnd: null,
              min_order_vnd: 0,
              max_uses: 1,
              used_count: 1,
              valid_from: '2026-01-01T00:00:00Z',
              valid_until: null,
              course_id: null,
              active: true,
              version: 1,
              created_by: null,
              created_at: '2026-01-01T00:00:00Z',
              updated_at: '2026-01-01T00:00:00Z',
            } as unknown as T,
          ],
          rowCount: 1,
        };
      }
      return { rows: [], rowCount: 0 };
    },
  };

  const vouchersService = new VouchersService(
    {} as Database,
    {} as Pagination,
    {} as Idempotency,
    new FixedClock(),
  );
  await assert.rejects(
    () =>
      vouchersService.claimVoucherInTx(voucherTx, {
        code: '  welcome20 ',
        courseId: 'c1',
        grossAmountVnd: 500_000,
        now: new Date('2026-12-06T09:00:00Z'),
      }),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'VOUCHER_EXHAUSTED',
  );

  // Release on cancel uses UPDATE voucher_redemptions SET released_at = $2 WHERE ... AND released_at IS NULL (never DELETE)
  let releaseSql = '';
  const releaseTx: SqlClient = {
    query: async <T extends object = Record<string, unknown>>(sql: string) => {
      releaseSql = sql;
      return { rows: [{ id: 'v1' } as unknown as T], rowCount: 1 };
    },
  };
  const released = await releaseVoucherRedemptionForOrderInTx(
    releaseTx,
    ORDER_ID,
    new Date('2026-12-06T09:00:00Z'),
  );
  assert.equal(released, true);
  assert.ok(!/\bDELETE\b/i.test(releaseSql), 'Must never issue DELETE on voucher_redemptions');
  assert.match(releaseSql, /released_at\s+IS\s+NULL/i);
  assert.match(releaseSql, /GREATEST\(0,\s*pv\.used_count\s*-\s*1\)/i);

  // expireStaleOrders atomically releases voucher_redemptions and decrements promo_vouchers without DELETE
  let expireSql = '';
  const ordersRepo = new PaymentOrdersRepository();
  const expiredCount = await ordersRepo.expireStaleOrders(
    {
      query: async <T extends object = Record<string, unknown>>(sql: string) => {
        expireSql = sql;
        return { rows: [{ count: 2 } as unknown as T], rowCount: 1 };
      },
    },
    new Date('2026-12-06T09:00:00Z'),
  );
  assert.equal(expiredCount, 2);
  assert.ok(
    !/\bDELETE\b/i.test(expireSql),
    'expireStaleOrders must never DELETE voucher_redemptions',
  );
  assert.match(expireSql, /UPDATE\s+voucher_redemptions/i);
  assert.match(expireSql, /UPDATE\s+promo_vouchers/i);
  assert.match(expireSql, /GREATEST\(0,\s*pv\.used_count\s*-\s*dc\.cnt\)/i);
});

test('BUG-15: DashboardService excludes complimentary and 0 VND payments from receipts and previous_period receipts', async () => {
  let dashboardSql = '';
  const db = {
    async transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T> {
      const tx: SqlClient = {
        query: async <R extends object = Record<string, unknown>>(sql: string) => {
          if (sql.includes('daily_receipts')) {
            dashboardSql = sql;
            return {
              rows: [
                {
                  data: {
                    counts: {
                      active_students: 1,
                      active_teachers: 1,
                      active_enrollments: 1,
                      active_courses: 1,
                    },
                    receipts: { amount_vnd: 500000, count: 1 },
                    refunds: { amount_vnd: 0, count: 0 },
                    previous_period: {
                      from: '2026-11-01',
                      to: '2026-11-30',
                      receipts: { amount_vnd: 0, count: 0 },
                      refunds: { amount_vnd: 0, count: 0 },
                    },
                    lessons_summary: { completed: 0, scheduled: 0, no_show: 0, cancelled: 0 },
                    series: [],
                    bank_exceptions: 0,
                    pending_refunds: { count: 0, items: [] },
                    lessons_today: { count: 0, items: [] },
                    overdue_lessons: { count: 0, items: [] },
                    pending_payments: { count: 0, items: [] },
                    admissions: { pending: 0, needs_information: 0 },
                    low_credits: { count: 0, items: [] },
                  },
                } as unknown as R,
              ],
              rowCount: 1,
            };
          }
          if (sql.includes('FROM users u JOIN user_roles')) {
            return {
              rows: [
                {
                  id: adminActor.id,
                  can_view_billing: true,
                  can_view_scheduling: true,
                  can_view_admissions: true,
                } as unknown as R,
              ],
              rowCount: 1,
            };
          }
          return { rows: [], rowCount: 0 };
        },
      };
      return work(tx as unknown as Transaction);
    },
  } as unknown as Database;

  const service = new DashboardService(db, new FixedClock());
  await service.overview(adminActor, { from: '2026-12-01', to: '2026-12-06' });
  const matches =
    dashboardSql.match(/method\s*<>\s*'complimentary'\s+AND\s+amount_vnd\s*>\s*0/gi) ?? [];
  assert.equal(
    matches.length,
    3,
    'daily_receipts, receipts, and previous_period.receipts must all exclude complimentary/0 VND rows',
  );
});
