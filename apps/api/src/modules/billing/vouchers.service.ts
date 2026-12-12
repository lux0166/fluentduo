import { randomBytes, randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { DatabaseError } from 'pg';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  requireAnyPermission,
  requirePermission,
} from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { enrollmentFor } from '../academics/academics.public';
import { appendAudit } from '../audit/audit.public';
import { deliverNotificationAndEmail } from '../notifications/notifications.public';
import type {
  promoVoucherCreateInput,
  promoVoucherOutput,
  promoVoucherQuery,
  promoVoucherUpdateInput,
  referralApplyInput,
  referralSummaryOutput,
  voucherValidationInput,
  voucherValidationOutput,
} from './billing.dto';
import {
  computeOrderAmountVnd,
  computeVoucherDiscountVnd,
  validateVoucherEligibility,
} from './payment.policy';

export interface PromoVoucherRow {
  id: string;
  code: string;
  discount_type: 'percent' | 'fixed_vnd';
  discount_value: number;
  max_discount_vnd: number | null;
  min_order_vnd: number;
  max_uses: number | null;
  used_count: number;
  valid_from: string;
  valid_until: string | null;
  course_id: string | null;
  active: boolean;
  version: number;
  created_at: string;
  updated_at: string;
}

const iso = (col: string, alias: string) =>
  `to_char(${col} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const VOUCHER_COLUMNS = `
  id, code, discount_type, discount_value, max_discount_vnd, min_order_vnd,
  max_uses, used_count,
  ${iso('valid_from', 'valid_from')},
  ${iso('valid_until', 'valid_until')},
  course_id, active, version,
  ${iso('created_at', 'created_at')},
  ${iso('updated_at', 'updated_at')}
`;

const REFERRAL_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateReferralCode(): string {
  const bytes = randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += REFERRAL_ALPHABET[(bytes[i] ?? 0) % REFERRAL_ALPHABET.length] ?? 'A';
  }
  return `FDREF${suffix}`;
}

export interface ReferralRewardPolicy {
  discount_vnd: number;
  min_order_vnd: number;
  valid_days: number;
}

export const DEFAULT_REFERRAL_REWARD_POLICY: ReferralRewardPolicy = {
  discount_vnd: 100_000,
  min_order_vnd: 200_000,
  valid_days: 90,
};

export function resolveReferralRewardPolicy(config?: AppConfig): ReferralRewardPolicy {
  if (!config) return { ...DEFAULT_REFERRAL_REWARD_POLICY };
  return {
    discount_vnd: config.env.REFERRAL_REWARD_VND,
    min_order_vnd: config.env.REFERRAL_MIN_ORDER_VND,
    valid_days: config.env.REFERRAL_VALID_DAYS,
  };
}

function formatVndLabel(amountVnd: number): string {
  return `${new Intl.NumberFormat('vi-VN').format(amountVnd)} VND`;
}

@Injectable()
export class VouchersService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
  ) {}

  async listVouchers(actor: Actor, input: z.infer<typeof promoVoucherQuery>) {
    requireAnyPermission(actor, 'billing.view', 'billing.manage', 'billing.refunds.approve');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const scope = `vouchers:${actor.id}:${input.active ?? ''}:${input.q ?? ''}`;
      const cursor = this.pages.read(input.cursor, scope);
      const activeFilter = input.active === undefined ? null : input.active === 'true';
      const search = input.q ? `%${input.q.toUpperCase()}%` : null;
      const rows = (
        await tx.query<PromoVoucherRow>(
          `SELECT ${VOUCHER_COLUMNS}
           FROM promo_vouchers
           WHERE ($1::boolean IS NULL OR active = $1)
             AND ($2::text IS NULL OR code LIKE $2)
             AND ($3::timestamptz IS NULL OR (created_at, id) < ($3::timestamptz, $4::uuid))
           ORDER BY created_at DESC, id DESC
           LIMIT $5`,
          [activeFilter, search, cursor?.created_at ?? null, cursor?.id ?? null, input.limit + 1],
        )
      ).rows;
      return this.pages.page(rows, input.limit, scope);
    });
  }

  createVoucher(actor: Actor, input: z.infer<typeof promoVoucherCreateInput>, key: unknown) {
    requirePermission(actor, 'billing.manage');
    return this.idem.execute(
      actor,
      'POST /admin/vouchers',
      key,
      input,
      async (tx) => {
        const now = this.clock.now();
        const validFrom = input.valid_from ? new Date(input.valid_from) : now;
        const validUntil = input.valid_until ? new Date(input.valid_until) : null;
        if (input.course_id) {
          const course = await tx.query('SELECT id FROM courses WHERE id=$1', [input.course_id]);
          if (!course.rowCount) throw new AppError(404, 'NOT_FOUND');
        }
        try {
          const row = required(
            (
              await tx.query<PromoVoucherRow>(
                `INSERT INTO promo_vouchers (
                   id, code, discount_type, discount_value, max_discount_vnd, min_order_vnd,
                   max_uses, valid_from, valid_until, course_id, active, created_by, created_at, updated_at
                 ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13)
                 RETURNING ${VOUCHER_COLUMNS}`,
                [
                  randomUUID(),
                  input.code.trim().toUpperCase(),
                  input.discount_type,
                  input.discount_value,
                  input.max_discount_vnd ?? null,
                  input.min_order_vnd,
                  input.max_uses ?? null,
                  validFrom,
                  validUntil,
                  input.course_id ?? null,
                  input.active,
                  actor.id,
                  now,
                ],
              )
            ).rows[0],
          );
          await appendAudit(tx, actor, 'voucher.created', 'promo_voucher', row.id, {
            code: row.code,
            version: row.version,
          });
          return { status: 201, body: row };
        } catch (error) {
          if (error instanceof DatabaseError && error.code === '23505') {
            throw new AppError(409, 'VOUCHER_CODE_EXISTS');
          }
          throw error;
        }
      },
      () => requirePermission(actor, 'billing.manage'),
    );
  }

  async updateVoucher(
    actor: Actor,
    voucherId: string,
    input: z.infer<typeof promoVoucherUpdateInput>,
  ): Promise<z.infer<typeof promoVoucherOutput>> {
    requirePermission(actor, 'billing.manage');
    return this.db.transaction(async (tx) => {
      const current = required(
        (
          await tx.query<PromoVoucherRow>(
            `SELECT ${VOUCHER_COLUMNS} FROM promo_vouchers WHERE id=$1 FOR UPDATE`,
            [voucherId],
          )
        ).rows[0],
      );
      checkVersion(current.version, input.version);
      const nextMaxUses = input.max_uses !== undefined ? input.max_uses : current.max_uses;
      if (nextMaxUses !== null && nextMaxUses < current.used_count) {
        throw new AppError(422, 'VALIDATION_FAILED');
      }
      const nextValidUntil =
        input.valid_until !== undefined ? input.valid_until : current.valid_until;
      if (nextValidUntil && Date.parse(nextValidUntil) <= Date.parse(current.valid_from)) {
        throw new AppError(422, 'VALIDATION_FAILED');
      }
      const now = this.clock.now();
      const updated = required(
        (
          await tx.query<PromoVoucherRow>(
            `UPDATE promo_vouchers
             SET active = COALESCE($2, active),
                 max_uses = CASE WHEN $3::boolean THEN $4 ELSE max_uses END,
                 valid_until = CASE WHEN $5::boolean THEN $6 ELSE valid_until END,
                 min_order_vnd = COALESCE($7, min_order_vnd),
                 max_discount_vnd = CASE WHEN $8::boolean THEN $9 ELSE max_discount_vnd END,
                 version = version + 1,
                 updated_at = $10
             WHERE id = $1
             RETURNING ${VOUCHER_COLUMNS}`,
            [
              voucherId,
              input.active ?? null,
              input.max_uses !== undefined,
              input.max_uses ?? null,
              input.valid_until !== undefined,
              input.valid_until ? new Date(input.valid_until) : null,
              input.min_order_vnd ?? null,
              input.max_discount_vnd !== undefined,
              input.max_discount_vnd ?? null,
              now,
            ],
          )
        ).rows[0],
      );
      await appendAudit(tx, actor, 'voucher.updated', 'promo_voucher', updated.id, {
        version: updated.version,
        active: updated.active,
      });
      return updated;
    });
  }

  async validateForOrder(
    actor: Actor,
    input: z.infer<typeof voucherValidationInput>,
  ): Promise<z.infer<typeof voucherValidationOutput>> {
    if (
      !isAdminWithAnyPermission(
        actor,
        'billing.view',
        'billing.manage',
        'billing.refunds.approve',
      ) &&
      !actor.roles.includes('student')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const enrollment = await enrollmentFor(this.db, actor, input.enrollment_id, 'billing');
    const grossAmountVnd = computeOrderAmountVnd(
      enrollment.agreed_price_vnd,
      enrollment.package_units_snapshot,
      input.credit_units,
    );
    return this.previewDiscount(this.db, {
      code: input.code,
      courseId: enrollment.course_id,
      grossAmountVnd,
      now: this.clock.now(),
    });
  }

  async previewDiscount(
    sql: SqlClient,
    params: { code: string; courseId: string; grossAmountVnd: number; now: Date },
  ): Promise<z.infer<typeof voucherValidationOutput>> {
    const normalizedCode = params.code.trim().toUpperCase();
    const voucher = (
      await sql.query<PromoVoucherRow>(
        `SELECT ${VOUCHER_COLUMNS} FROM promo_vouchers WHERE code = $1`,
        [normalizedCode],
      )
    ).rows[0];
    if (!voucher) {
      return {
        valid: false,
        code: normalizedCode,
        discount_type: null,
        discount_value: null,
        max_discount_vnd: null,
        gross_amount_vnd: params.grossAmountVnd,
        discount_vnd: 0,
        final_amount_vnd: params.grossAmountVnd,
        blocked_code: 'VOUCHER_NOT_FOUND',
      };
    }
    const eligibility = validateVoucherEligibility(voucher, {
      now: params.now,
      courseId: params.courseId,
      grossAmountVnd: params.grossAmountVnd,
    });
    if (!eligibility.valid) {
      return {
        valid: false,
        code: voucher.code,
        discount_type: voucher.discount_type,
        discount_value: voucher.discount_value,
        max_discount_vnd: voucher.max_discount_vnd,
        gross_amount_vnd: params.grossAmountVnd,
        discount_vnd: 0,
        final_amount_vnd: params.grossAmountVnd,
        blocked_code: eligibility.reason_code,
      };
    }
    const pricing = computeVoucherDiscountVnd(params.grossAmountVnd, voucher);
    return {
      valid: true,
      code: voucher.code,
      discount_type: voucher.discount_type,
      discount_value: voucher.discount_value,
      max_discount_vnd: voucher.max_discount_vnd,
      gross_amount_vnd: params.grossAmountVnd,
      discount_vnd: pricing.discount_vnd,
      final_amount_vnd: pricing.final_amount_vnd,
      blocked_code: null,
    };
  }

  /** Atomically claims 1 use of a promo voucher inside an order creation transaction. */
  async claimVoucherInTx(
    tx: SqlClient,
    params: {
      code: string;
      courseId: string;
      grossAmountVnd: number;
      now: Date;
    },
  ): Promise<{ voucher: PromoVoucherRow; discount_vnd: number; final_amount_vnd: number }> {
    const normalizedCode = params.code.trim().toUpperCase();
    const claimed = (
      await tx.query<PromoVoucherRow>(
        `UPDATE promo_vouchers
         SET used_count = used_count + 1,
             version = version + 1,
             updated_at = $2
         WHERE code = $1
           AND active = TRUE
           AND valid_from <= $2
           AND (valid_until IS NULL OR valid_until > $2)
           AND (course_id IS NULL OR course_id = $3)
           AND min_order_vnd <= $4
           AND (max_uses IS NULL OR used_count < max_uses)
         RETURNING ${VOUCHER_COLUMNS}`,
        [normalizedCode, params.now, params.courseId, params.grossAmountVnd],
      )
    ).rows[0];

    if (!claimed) {
      const existing = (
        await tx.query<PromoVoucherRow>(
          `SELECT ${VOUCHER_COLUMNS} FROM promo_vouchers WHERE code = $1`,
          [normalizedCode],
        )
      ).rows[0];
      if (!existing) {
        throw new AppError(404, 'VOUCHER_NOT_FOUND');
      }
      const check = validateVoucherEligibility(existing, {
        now: params.now,
        courseId: params.courseId,
        grossAmountVnd: params.grossAmountVnd,
      });
      throw new AppError(409, check.valid ? 'VOUCHER_EXHAUSTED' : check.reason_code);
    }

    const pricing = computeVoucherDiscountVnd(params.grossAmountVnd, claimed);
    return {
      voucher: claimed,
      discount_vnd: pricing.discount_vnd,
      final_amount_vnd: pricing.final_amount_vnd,
    };
  }

  async recordRedemptionInTx(
    tx: SqlClient,
    params: {
      voucherId: string;
      orderId: string;
      studentId: string;
      discountVnd: number;
      now: Date;
    },
  ): Promise<void> {
    await tx.query(
      `INSERT INTO voucher_redemptions (id, voucher_id, order_id, student_id, discount_vnd, created_at)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        randomUUID(),
        params.voucherId,
        params.orderId,
        params.studentId,
        params.discountVnd,
        params.now,
      ],
    );
  }

  /** Idempotently releases an unreleased voucher redemption when its order is cancelled or expired. */
  async releaseRedemptionForOrderInTx(tx: SqlClient, orderId: string, now: Date): Promise<boolean> {
    return releaseVoucherRedemptionForOrderInTx(tx, orderId, now);
  }

  async getMyReferrals(actor: Actor): Promise<z.infer<typeof referralSummaryOutput>> {
    if (!actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      let codeRow = (
        await tx.query<{ id: string; code: string }>(
          'SELECT id, code FROM referral_codes WHERE student_id = $1',
          [actor.id],
        )
      ).rows[0];

      if (!codeRow) {
        const now = this.clock.now();
        for (let attempt = 0; attempt < 6; attempt++) {
          const candidate = generateReferralCode();
          await tx.query('SAVEPOINT ref_code_gen');
          try {
            codeRow = (
              await tx.query<{ id: string; code: string }>(
                `INSERT INTO referral_codes (id, student_id, code, created_at)
                 VALUES ($1,$2,$3,$4)
                 ON CONFLICT (student_id) DO UPDATE SET code = referral_codes.code
                 RETURNING id, code`,
                [randomUUID(), actor.id, candidate, now],
              )
            ).rows[0];
            await tx.query('RELEASE SAVEPOINT ref_code_gen');
            break;
          } catch (error) {
            await tx.query('ROLLBACK TO SAVEPOINT ref_code_gen');
            if (error instanceof DatabaseError && error.code === '23505' && attempt < 5) {
              continue;
            }
            throw error;
          }
        }
      }
      const myCode = required(codeRow);

      const appliedRow = (
        await tx.query<{ code: string }>(
          `SELECT rc.code
           FROM referral_rewards rr
           JOIN referral_codes rc ON rc.id = rr.referral_code_id
           WHERE rr.referred_student_id = $1`,
          [actor.id],
        )
      ).rows[0];

      const rewards = (
        await tx.query<{
          id: string;
          referred_student_id: string;
          referred_display_name: string;
          status: 'pending' | 'rewarded' | 'cancelled';
          reward_voucher_code: string | null;
          reward_credit_units: number;
          rewarded_at: string | null;
          created_at: string;
        }>(
          `SELECT
             rr.id,
             rr.referred_student_id,
             u.display_name AS referred_display_name,
             rr.status,
             pv.code AS reward_voucher_code,
             rr.reward_credit_units,
             ${iso('rr.rewarded_at', 'rewarded_at')},
             ${iso('rr.created_at', 'created_at')}
           FROM referral_rewards rr
           JOIN users u ON u.id = rr.referred_student_id
           LEFT JOIN promo_vouchers pv ON pv.id = rr.reward_voucher_id
           WHERE rr.referrer_student_id = $1
           ORDER BY rr.created_at DESC, rr.id DESC`,
          [actor.id],
        )
      ).rows;

      return {
        code: myCode.code,
        applied_referral_code: appliedRow?.code ?? null,
        referral_count: rewards.length,
        rewarded_count: rewards.filter((r) => r.status === 'rewarded').length,
        reward_policy: resolveReferralRewardPolicy(this.config),
        rewards,
      };
    });
  }

  applyReferralCode(actor: Actor, input: z.infer<typeof referralApplyInput>, key: unknown) {
    if (!actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.idem.execute(
      actor,
      'POST /referrals/apply',
      key,
      input,
      async (tx) => {
        const refCode = (
          await tx.query<{ id: string; student_id: string; code: string }>(
            'SELECT id, student_id, code FROM referral_codes WHERE code = $1',
            [input.code.trim().toUpperCase()],
          )
        ).rows[0];
        if (!refCode) {
          throw new AppError(404, 'REFERRAL_CODE_NOT_FOUND');
        }
        if (refCode.student_id === actor.id) {
          throw new AppError(422, 'SELF_REFERRAL_NOT_ALLOWED');
        }
        const existingReward = await tx.query(
          'SELECT id FROM referral_rewards WHERE referred_student_id = $1',
          [actor.id],
        );
        if (existingReward.rowCount) {
          throw new AppError(409, 'REFERRAL_ALREADY_APPLIED');
        }
        const priorPaid = await tx.query(
          `SELECT 1
           FROM payment_records p
           JOIN enrollments e ON e.id = p.enrollment_id
           WHERE e.student_id = $1
             AND p.status = 'confirmed'
             AND p.method <> 'complimentary'
             AND p.amount_vnd > 0
           LIMIT 1`,
          [actor.id],
        );
        if (priorPaid.rowCount) {
          throw new AppError(409, 'REFERRAL_FIRST_PAYMENT_ALREADY_COMPLETED');
        }

        const now = this.clock.now();
        const created = required(
          (
            await tx.query<{
              id: string;
              status: 'pending' | 'rewarded' | 'cancelled';
              reward_credit_units: number;
              created_at: string;
            }>(
              `INSERT INTO referral_rewards (
                 id, referral_code_id, referrer_student_id, referred_student_id,
                 status, reward_credit_units, created_at
               ) VALUES ($1,$2,$3,$4,'pending',1,$5)
               RETURNING id, status, reward_credit_units, ${iso('created_at', 'created_at')}`,
              [randomUUID(), refCode.id, refCode.student_id, actor.id, now],
            )
          ).rows[0],
        );
        await appendAudit(tx, actor, 'referral.applied', 'referral_reward', created.id, {
          referral_code: refCode.code,
          referrer_student_id: refCode.student_id,
        });
        return {
          status: 201,
          body: {
            id: created.id,
            referral_code: refCode.code,
            status: created.status,
            reward_credit_units: created.reward_credit_units,
            created_at: created.created_at,
          },
        };
      },
      () => {
        if (!actor.roles.includes('student')) throw new AppError(403, 'FORBIDDEN');
      },
    );
  }
}

/** Atomically & idempotently marks a voucher redemption released and decrements used_count. */
export async function releaseVoucherRedemptionForOrderInTx(
  tx: SqlClient,
  orderId: string,
  now: Date,
): Promise<boolean> {
  const res = await tx.query<{ id: string }>(
    `WITH released AS (
       UPDATE voucher_redemptions
       SET released_at = $2
       WHERE order_id = $1 AND released_at IS NULL
       RETURNING voucher_id
     )
     UPDATE promo_vouchers pv
     SET used_count = GREATEST(0, pv.used_count - 1),
         version = pv.version + 1,
         updated_at = $2
     FROM released r
     WHERE pv.id = r.voucher_id
     RETURNING pv.id`,
    [orderId, now],
  );
  return (res.rowCount ?? 0) > 0;
}

/** Issues a single-use reward voucher to the referrer when a referred student confirms their first paid payment. */
export async function rewardReferrerOnFirstPaymentInTx(
  tx: SqlClient,
  params: {
    enrollmentId: string;
    paymentId: string;
    now: Date;
    policy?: ReferralRewardPolicy;
  },
): Promise<void> {
  const rewardPolicy = params.policy ?? DEFAULT_REFERRAL_REWARD_POLICY;
  const paymentRow = (
    await tx.query<{ method: string; amount_vnd: number }>(
      'SELECT method, amount_vnd FROM payment_records WHERE id = $1',
      [params.paymentId],
    )
  ).rows[0];
  if (!paymentRow || paymentRow.method === 'complimentary' || Number(paymentRow.amount_vnd) <= 0) {
    return;
  }

  const enrollmentRow = (
    await tx.query<{ student_id: string }>('SELECT student_id FROM enrollments WHERE id=$1', [
      params.enrollmentId,
    ])
  ).rows[0];
  if (!enrollmentRow) return;

  const pending = (
    await tx.query<{ id: string; referrer_student_id: string }>(
      `SELECT id, referrer_student_id
       FROM referral_rewards
       WHERE referred_student_id = $1 AND status = 'pending'
       FOR UPDATE`,
      [enrollmentRow.student_id],
    )
  ).rows[0];
  if (!pending) return;

  const orderRow = (
    await tx.query<{ id: string }>('SELECT id FROM payment_orders WHERE payment_id = $1', [
      params.paymentId,
    ])
  ).rows[0];

  const voucherId = randomUUID();
  const rewardCode = `REF-${randomBytes(4).toString('hex').toUpperCase()}`;
  const validUntil = new Date(params.now.getTime() + rewardPolicy.valid_days * 86_400_000);
  await tx.query(
    `INSERT INTO promo_vouchers (
       id, code, discount_type, discount_value, min_order_vnd, max_uses,
       valid_from, valid_until, active, created_at, updated_at
     ) VALUES ($1,$2,'fixed_vnd',$3,$4,1,$5,$6,TRUE,$5,$5)`,
    [
      voucherId,
      rewardCode,
      rewardPolicy.discount_vnd,
      rewardPolicy.min_order_vnd,
      params.now,
      validUntil,
    ],
  );

  await tx.query(
    `UPDATE referral_rewards
     SET status = 'rewarded',
         reward_voucher_id = $2,
         qualifying_order_id = $3,
         qualifying_payment_id = $4,
         rewarded_at = $5
     WHERE id = $1`,
    [pending.id, voucherId, orderRow?.id ?? null, params.paymentId, params.now],
  );

  await deliverNotificationAndEmail(tx, {
    userId: pending.referrer_student_id,
    dedupeKey: `referral:${pending.id}:rewarded:${pending.referrer_student_id}`,
    title: 'Bạn nhận được mã ưu đãi giới thiệu bạn bè',
    body: `Người bạn giới thiệu đã hoàn tất thanh toán đầu tiên. Mã ưu đãi của bạn là ${rewardCode} (giảm ${formatVndLabel(rewardPolicy.discount_vnd)}).`,
    templateKey: 'referral.rewarded',
    category: 'billing',
    actionUrl: '/student/hoc-phi',
    payload: { referral_reward_id: pending.id, voucher_code: rewardCode },
    now: params.now,
  });
}
