import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DatabaseError } from 'pg';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission } from '../../shared/authorization/actor';
import { required } from '../../shared/errors/app-error';
import { generateOrderCode } from './payment.policy';
import type { GatewayProvider } from './payment.policy';

export type PaymentOrderStatus = 'pending' | 'paid' | 'expired' | 'cancelled';

export interface PaymentOrderRow {
  id: string;
  enrollment_id: string;
  created_by: string;
  provider: string;
  gateway_provider: GatewayProvider;
  checkout_url: string | null;
  voucher_code: string | null;
  discount_vnd: number;
  order_code: string;
  bank_bin: string;
  account_number: string;
  account_name: string;
  amount_vnd: number;
  credit_units: number;
  status: PaymentOrderStatus;
  payment_id: string | null;
  expires_at: string;
  paid_at: string | null;
  cancelled_at: string | null;
  version: number;
  created_at: string;
}

const iso = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const selectColumns = (nowParam: string) => `
  o.id,
  o.enrollment_id,
  o.created_by,
  o.provider,
  o.gateway_provider,
  o.checkout_url,
  o.voucher_code,
  o.discount_vnd,
  o.order_code,
  o.bank_bin,
  o.account_number,
  o.account_name,
  o.amount_vnd,
  o.credit_units,
  CASE WHEN o.status = 'pending' AND o.expires_at <= ${nowParam} THEN 'expired' ELSE o.status END AS status,
  o.payment_id,
  ${iso('o.expires_at', 'expires_at')},
  ${iso('o.paid_at', 'paid_at')},
  ${iso('o.cancelled_at', 'cancelled_at')},
  o.version,
  ${iso('o.created_at', 'created_at')}
`;

@Injectable()
export class PaymentOrdersRepository {
  async create(
    tx: SqlClient,
    input: {
      enrollment_id: string;
      created_by: string;
      provider: string;
      gateway_provider: GatewayProvider;
      checkout_url?: string | null | undefined;
      voucher_code?: string | null | undefined;
      discount_vnd?: number | undefined;
      order_code?: string | undefined;
      bank_bin: string;
      account_number: string;
      account_name: string;
      amount_vnd: number;
      credit_units: number;
      expires_at: Date;
      created_at: Date;
    },
  ): Promise<PaymentOrderRow> {
    for (let attempt = 0; attempt < 6; attempt++) {
      const orderCode =
        attempt === 0 && input.order_code ? input.order_code : generateOrderCode(12);
      await tx.query('SAVEPOINT payment_order_code');
      try {
        const row = required(
          (
            await tx.query<PaymentOrderRow>(
              `INSERT INTO payment_orders (
                 id, enrollment_id, created_by, provider, gateway_provider, checkout_url,
                 voucher_code, discount_vnd, order_code, bank_bin,
                 account_number, account_name, amount_vnd, credit_units, status, expires_at, created_at
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'pending',$15,$16)
               RETURNING
                 id, enrollment_id, created_by, provider, gateway_provider, checkout_url,
                 voucher_code, discount_vnd, order_code, bank_bin,
                 account_number, account_name, amount_vnd, credit_units, status, payment_id,
                 ${iso('expires_at', 'expires_at')},
                 ${iso('paid_at', 'paid_at')},
                 ${iso('cancelled_at', 'cancelled_at')},
                 version,
                 ${iso('created_at', 'created_at')}`,
              [
                randomUUID(),
                input.enrollment_id,
                input.created_by,
                input.provider,
                input.gateway_provider,
                input.checkout_url ?? null,
                input.voucher_code ?? null,
                input.discount_vnd ?? 0,
                orderCode,
                input.bank_bin,
                input.account_number,
                input.account_name,
                input.amount_vnd,
                input.credit_units,
                input.expires_at,
                input.created_at,
              ],
            )
          ).rows[0],
        );
        await tx.query('RELEASE SAVEPOINT payment_order_code');
        return row;
      } catch (error) {
        await tx.query('ROLLBACK TO SAVEPOINT payment_order_code');
        if (
          error instanceof DatabaseError &&
          error.code === '23505' &&
          (error.constraint ?? '').includes('order_code') &&
          attempt < 5
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new Error('Failed to generate unique payment order code');
  }

  async findEnrollmentId(sql: SqlClient, orderId: string): Promise<string> {
    const row = required(
      (
        await sql.query<{ enrollment_id: string }>(
          'SELECT enrollment_id FROM payment_orders WHERE id=$1',
          [orderId],
        )
      ).rows[0],
    );
    return row.enrollment_id;
  }

  async findById(
    sql: SqlClient,
    orderId: string,
    now: Date,
    lock = false,
  ): Promise<PaymentOrderRow | undefined> {
    return (
      await sql.query<PaymentOrderRow>(
        `SELECT ${selectColumns('$2')} FROM payment_orders o WHERE o.id=$1${lock ? ' FOR UPDATE' : ''}`,
        [orderId, now],
      )
    ).rows[0];
  }

  async markCancelled(tx: SqlClient, orderId: string, cancelledAt: Date): Promise<PaymentOrderRow> {
    return required(
      (
        await tx.query<PaymentOrderRow>(
          `UPDATE payment_orders
           SET status='cancelled', cancelled_at=$2, version=version+1
           WHERE id=$1
           RETURNING
             id, enrollment_id, created_by, provider, gateway_provider, checkout_url,
             voucher_code, discount_vnd, order_code, bank_bin,
             account_number, account_name, amount_vnd, credit_units, status, payment_id,
             ${iso('expires_at', 'expires_at')},
             ${iso('paid_at', 'paid_at')},
             ${iso('cancelled_at', 'cancelled_at')},
             version,
             ${iso('created_at', 'created_at')}`,
          [orderId, cancelledAt],
        )
      ).rows[0],
    );
  }

  async list(
    sql: SqlClient,
    actor: Actor,
    filters: {
      enrollment_id?: string | undefined;
      status?: PaymentOrderStatus | undefined;
      cursor_created_at?: string | null;
      cursor_id?: string | null;
      limit: number;
      now: Date;
    },
  ): Promise<Array<PaymentOrderRow & { enrollment_student_id: string }>> {
    return (
      await sql.query<PaymentOrderRow & { enrollment_student_id: string }>(
        `SELECT ${selectColumns('$7')}, e.student_id AS enrollment_student_id
         FROM payment_orders o
         JOIN enrollments e ON e.id = o.enrollment_id
         WHERE ($1 OR e.student_id = $2)
           AND ($3::uuid IS NULL OR o.enrollment_id = $3)
           AND ($4::text IS NULL OR (CASE WHEN o.status = 'pending' AND o.expires_at <= $7 THEN 'expired' ELSE o.status END) = $4)
           AND ($5::timestamptz IS NULL OR (o.created_at, o.id) < ($5::timestamptz, $6::uuid))
         ORDER BY o.created_at DESC, o.id DESC
         LIMIT $8`,
        [
          isAdminWithAnyPermission(
            actor,
            'billing.view',
            'billing.manage',
            'billing.refunds.approve',
          ),
          actor.id,
          filters.enrollment_id ?? null,
          filters.status ?? null,
          filters.cursor_created_at ?? null,
          filters.cursor_id ?? null,
          filters.now,
          filters.limit + 1,
        ],
      )
    ).rows;
  }

  async expireStaleOrders(sql: SqlClient, now: Date): Promise<number> {
    const result = await sql.query<{ count: number }>(
      `WITH expired_orders AS (
         UPDATE payment_orders
         SET status = 'expired', version = version + 1
         WHERE status = 'pending' AND expires_at <= $1
         RETURNING id
       ),
       released_redemptions AS (
         UPDATE voucher_redemptions vr
         SET released_at = $1
         FROM payment_orders po
         WHERE vr.order_id = po.id
           AND vr.released_at IS NULL
           AND (po.id IN (SELECT id FROM expired_orders) OR po.status IN ('cancelled', 'expired'))
         RETURNING vr.voucher_id
       ),
       decrement_counts AS (
         SELECT voucher_id, COUNT(*)::int AS cnt
         FROM released_redemptions
         GROUP BY voucher_id
       ),
       updated_vouchers AS (
         UPDATE promo_vouchers pv
         SET used_count = GREATEST(0, pv.used_count - dc.cnt),
             version = pv.version + 1,
             updated_at = $1
         FROM decrement_counts dc
         WHERE pv.id = dc.voucher_id
         RETURNING pv.id
       )
       SELECT COUNT(*)::int AS count FROM expired_orders`,
      [now],
    );
    return Number(result.rows[0]?.count ?? 0);
  }
}
