import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DatabaseError } from 'pg';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission } from '../../shared/authorization/actor';
import { AppError, required } from '../../shared/errors/app-error';
import type { CreditLotRow } from './webhook-reconciliation.repository';

export type RefundStatus =
  'pending' | 'approved' | 'reconciliation_required' | 'rejected' | 'cancelled' | 'paid';

export interface RefundAllocationRow {
  refund_id: string;
  lot_id: string;
  payment_id: string;
  units: number;
  amount_vnd: number;
}

export interface RefundRequestRow {
  id: string;
  enrollment_id: string;
  requested_by: string;
  units: number;
  amount_vnd: number;
  reason: string;
  status: RefundStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  review_note: string | null;
  paid_by: string | null;
  paid_at: string | null;
  payout_reference: string | null;
  bank_bin: string | null;
  bank_name: string | null;
  bank_account_number: string | null;
  bank_account_holder: string | null;
  version: number;
  created_at: string;
  student_display_name?: string;
}

const iso = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const REFUND_COLUMNS = `
  r.id,
  r.enrollment_id,
  r.requested_by,
  r.units,
  r.amount_vnd,
  r.reason,
  r.status,
  r.reviewed_by,
  ${iso('r.reviewed_at', 'reviewed_at')},
  r.review_note,
  r.paid_by,
  ${iso('r.paid_at', 'paid_at')},
  r.payout_reference,
  r.bank_bin,
  r.bank_name,
  r.bank_account_number,
  r.bank_account_holder,
  r.version,
  ${iso('r.created_at', 'created_at')}
`;

@Injectable()
export class RefundsRepository {
  async listLotsForEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    lock = false,
  ): Promise<CreditLotRow[]> {
    return (
      await sql.query<CreditLotRow>(
        `SELECT
           l.id,
           l.payment_id,
           l.enrollment_id,
           l.total_units,
           l.remaining_units,
           l.held_units,
           l.refunded_units,
           l.expired_units,
           l.transferred_units,
           ${iso('l.expires_at', 'expires_at')},
           l.amount_vnd,
           l.lot_source,
           p.reference AS payment_reference,
           p.method AS payment_method,
           p.confirmation_source,
           p.version AS payment_version,
           ${iso('l.created_at', 'created_at')}
         FROM payment_credit_lots l
         JOIN payment_records p ON p.id = l.payment_id
         WHERE l.enrollment_id = $1
         ORDER BY l.created_at ASC, l.id ASC${lock ? ' FOR UPDATE OF l' : ''}`,
        [enrollmentId],
      )
    ).rows;
  }

  async findConfirmedPaymentsWithoutLots(sql: SqlClient, enrollmentId: string): Promise<string[]> {
    return (
      await sql.query<{ id: string }>(
        `SELECT p.id
         FROM payment_records p
         LEFT JOIN payment_credit_lots l ON l.payment_id = p.id
         WHERE p.enrollment_id = $1
           AND p.status = 'confirmed'
           AND p.method <> 'complimentary'
           AND p.amount_vnd > 0
           AND l.id IS NULL
         ORDER BY p.created_at ASC, p.id ASC`,
        [enrollmentId],
      )
    ).rows.map((row) => row.id);
  }

  async allocatedVndByLot(sql: SqlClient, enrollmentId: string): Promise<Map<string, number>> {
    const rows = (
      await sql.query<{ lot_id: string; allocated_vnd: number }>(
        `SELECT a.lot_id, COALESCE(SUM(a.amount_vnd), 0)::bigint AS allocated_vnd
         FROM refund_request_allocations a
         JOIN refund_requests r ON r.id = a.refund_id
         WHERE r.enrollment_id = $1 AND r.status NOT IN ('rejected', 'cancelled')
         GROUP BY a.lot_id`,
        [enrollmentId],
      )
    ).rows;
    return new Map(rows.map((row) => [row.lot_id, row.allocated_vnd]));
  }

  async createRefund(
    tx: SqlClient,
    input: {
      enrollment_id: string;
      requested_by: string;
      units: number;
      amount_vnd: number;
      reason: string;
      bank_bin: string | null;
      bank_name: string | null;
      bank_account_number: string | null;
      bank_account_holder: string | null;
      created_at: Date;
    },
  ): Promise<RefundRequestRow> {
    return required(
      (
        await tx.query<RefundRequestRow>(
          `INSERT INTO refund_requests (
             id, enrollment_id, requested_by, units, amount_vnd, reason,
             bank_bin, bank_name, bank_account_number, bank_account_holder, status, created_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'pending',$11)
           RETURNING
             id, enrollment_id, requested_by, units, amount_vnd, reason, status,
             reviewed_by, ${iso('reviewed_at', 'reviewed_at')}, review_note,
             paid_by, ${iso('paid_at', 'paid_at')}, payout_reference,
             bank_bin, bank_name, bank_account_number, bank_account_holder,
             version, ${iso('created_at', 'created_at')}`,
          [
            randomUUID(),
            input.enrollment_id,
            input.requested_by,
            input.units,
            input.amount_vnd,
            input.reason,
            input.bank_bin,
            input.bank_name,
            input.bank_account_number,
            input.bank_account_holder,
            input.created_at,
          ],
        )
      ).rows[0],
    );
  }

  async insertAllocationsAndHoldLots(
    tx: SqlClient,
    refundId: string,
    allocations: ReadonlyArray<{ lot_id: string; units: number; amount_vnd: number }>,
  ): Promise<void> {
    for (const allocation of allocations) {
      await tx.query(
        `INSERT INTO refund_request_allocations (refund_id, lot_id, units, amount_vnd)
         VALUES ($1,$2,$3,$4)`,
        [refundId, allocation.lot_id, allocation.units, allocation.amount_vnd],
      );
      await tx.query(
        `UPDATE payment_credit_lots
         SET remaining_units = remaining_units - $2,
             held_units = held_units + $2
         WHERE id = $1`,
        [allocation.lot_id, allocation.units],
      );
    }
  }

  async insertCreditMovement(
    tx: SqlClient,
    refundId: string,
    action: 'hold' | 'release' | 'paid',
    actorId: string,
    createdAt: Date,
  ): Promise<void> {
    await tx.query(
      `INSERT INTO credit_movements (id, refund_id, refund_action, actor_id, created_at)
       VALUES ($1,$2,$3,$4,$5)`,
      [randomUUID(), refundId, action, actorId, createdAt],
    );
  }

  async findEnrollmentId(sql: SqlClient, refundId: string): Promise<string> {
    return required(
      (
        await sql.query<{ enrollment_id: string }>(
          'SELECT enrollment_id FROM refund_requests WHERE id=$1',
          [refundId],
        )
      ).rows[0],
    ).enrollment_id;
  }

  async findById(
    sql: SqlClient,
    refundId: string,
    lock = false,
  ): Promise<RefundRequestRow | undefined> {
    return (
      await sql.query<RefundRequestRow>(
        `SELECT ${REFUND_COLUMNS} FROM refund_requests r WHERE r.id=$1${lock ? ' FOR UPDATE' : ''}`,
        [refundId],
      )
    ).rows[0];
  }

  async allocationsForRefunds(
    sql: SqlClient,
    refundIds: readonly string[],
  ): Promise<Map<string, RefundAllocationRow[]>> {
    if (refundIds.length === 0) return new Map();
    const rows = (
      await sql.query<RefundAllocationRow>(
        `SELECT a.refund_id, a.lot_id, l.payment_id, a.units, a.amount_vnd
         FROM refund_request_allocations a
         JOIN payment_credit_lots l ON l.id = a.lot_id
         WHERE a.refund_id = ANY($1::uuid[])
         ORDER BY l.created_at ASC, l.id ASC`,
        [refundIds],
      )
    ).rows;
    const grouped = new Map<string, RefundAllocationRow[]>();
    for (const row of rows) {
      const list = grouped.get(row.refund_id) ?? [];
      list.push(row);
      grouped.set(row.refund_id, list);
    }
    return grouped;
  }

  async releaseLotsForRefund(tx: SqlClient, refundId: string): Promise<RefundAllocationRow[]> {
    const allocations = (
      await tx.query<RefundAllocationRow>(
        `SELECT a.refund_id, a.lot_id, l.payment_id, a.units, a.amount_vnd
         FROM refund_request_allocations a
         JOIN payment_credit_lots l ON l.id = a.lot_id
         WHERE a.refund_id = $1
         ORDER BY l.created_at ASC, l.id ASC
         FOR UPDATE OF l`,
        [refundId],
      )
    ).rows;
    for (const alloc of allocations) {
      await tx.query(
        `UPDATE payment_credit_lots
         SET remaining_units = remaining_units + $2,
             held_units = held_units - $2
         WHERE id = $1`,
        [alloc.lot_id, alloc.units],
      );
    }
    return allocations;
  }

  async settleLotsForRefund(tx: SqlClient, refundId: string): Promise<RefundAllocationRow[]> {
    const allocations = (
      await tx.query<RefundAllocationRow>(
        `SELECT a.refund_id, a.lot_id, l.payment_id, a.units, a.amount_vnd
         FROM refund_request_allocations a
         JOIN payment_credit_lots l ON l.id = a.lot_id
         WHERE a.refund_id = $1
         ORDER BY l.created_at ASC, l.id ASC
         FOR UPDATE OF l`,
        [refundId],
      )
    ).rows;
    for (const alloc of allocations) {
      await tx.query(
        `UPDATE payment_credit_lots
         SET held_units = held_units - $2,
             refunded_units = refunded_units + $2
         WHERE id = $1`,
        [alloc.lot_id, alloc.units],
      );
    }
    return allocations;
  }

  async markCancelled(tx: SqlClient, refundId: string, note: string): Promise<RefundRequestRow> {
    return required(
      (
        await tx.query<RefundRequestRow>(
          `UPDATE refund_requests r
           SET status = 'cancelled',
               review_note = COALESCE(review_note, $2),
               version = version + 1
           WHERE r.id = $1
           RETURNING ${REFUND_COLUMNS}`,
          [refundId, note],
        )
      ).rows[0],
    );
  }

  async markApproved(
    tx: SqlClient,
    refundId: string,
    actorId: string,
    reviewedAt: Date,
    note: string,
  ): Promise<RefundRequestRow> {
    return required(
      (
        await tx.query<RefundRequestRow>(
          `UPDATE refund_requests r
           SET status = 'approved',
               reviewed_by = $2,
               reviewed_at = $3,
               review_note = $4,
               version = version + 1
           WHERE r.id = $1
           RETURNING ${REFUND_COLUMNS}`,
          [refundId, actorId, reviewedAt, note],
        )
      ).rows[0],
    );
  }

  async markReconciliationRequired(
    tx: SqlClient,
    refundId: string,
    actorId: string,
    reviewedAt: Date,
    note: string,
  ): Promise<RefundRequestRow> {
    return required(
      (
        await tx.query<RefundRequestRow>(
          `UPDATE refund_requests r
           SET status = 'reconciliation_required',
               reviewed_by = COALESCE(reviewed_by, $2),
               reviewed_at = COALESCE(reviewed_at, $3),
               review_note = $4,
               version = version + 1
           WHERE r.id = $1
           RETURNING ${REFUND_COLUMNS}`,
          [refundId, actorId, reviewedAt, note],
        )
      ).rows[0],
    );
  }

  async markRejected(
    tx: SqlClient,
    refundId: string,
    actorId: string,
    reviewedAt: Date,
    note: string,
  ): Promise<RefundRequestRow> {
    return required(
      (
        await tx.query<RefundRequestRow>(
          `UPDATE refund_requests r
           SET status = 'rejected',
               reviewed_by = $2,
               reviewed_at = $3,
               review_note = $4,
               version = version + 1
           WHERE r.id = $1
           RETURNING ${REFUND_COLUMNS}`,
          [refundId, actorId, reviewedAt, note],
        )
      ).rows[0],
    );
  }

  async markPaid(
    tx: SqlClient,
    refundId: string,
    actorId: string,
    paidAt: Date,
    payoutReference: string,
    note: string,
  ): Promise<RefundRequestRow> {
    try {
      return required(
        (
          await tx.query<RefundRequestRow>(
            `UPDATE refund_requests r
             SET status = 'paid',
                 reviewed_by = COALESCE(reviewed_by, $2),
                 reviewed_at = COALESCE(reviewed_at, $3),
                 review_note = COALESCE(review_note, $5),
                 paid_by = $2,
                 paid_at = $3,
                 payout_reference = $4,
                 version = version + 1
             WHERE r.id = $1
             RETURNING ${REFUND_COLUMNS}`,
            [refundId, actorId, paidAt, payoutReference, note],
          )
        ).rows[0],
      );
    } catch (error) {
      if (
        error instanceof DatabaseError &&
        error.code === '23505' &&
        (error.constraint ?? '').includes('payout_reference')
      ) {
        throw new AppError(409, 'PAYOUT_REFERENCE_EXISTS');
      }
      throw error;
    }
  }

  async list(
    sql: SqlClient,
    actor: Actor,
    filters: {
      enrollment_id?: string | undefined;
      status?: RefundStatus | undefined;
      cursor_created_at?: string | null;
      cursor_id?: string | null;
      limit: number;
    },
  ): Promise<RefundRequestRow[]> {
    const admin = isAdminWithAnyPermission(
      actor,
      'billing.view',
      'billing.manage',
      'billing.refunds.approve',
    );
    return (
      await sql.query<RefundRequestRow>(
        `SELECT ${REFUND_COLUMNS}, CASE WHEN $1 THEN s.display_name ELSE NULL END AS student_display_name
         FROM refund_requests r
         JOIN enrollments e ON e.id = r.enrollment_id
         JOIN users s ON s.id = e.student_id
         WHERE ($1 OR e.student_id = $2)
           AND ($3::uuid IS NULL OR r.enrollment_id = $3)
           AND ($4::text IS NULL OR r.status = $4)
           AND ($5::timestamptz IS NULL OR (r.created_at, r.id) < ($5::timestamptz, $6::uuid))
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT $7`,
        [
          admin,
          actor.id,
          filters.enrollment_id ?? null,
          filters.status ?? null,
          filters.cursor_created_at ?? null,
          filters.cursor_id ?? null,
          filters.limit + 1,
        ],
      )
    ).rows;
  }
}
