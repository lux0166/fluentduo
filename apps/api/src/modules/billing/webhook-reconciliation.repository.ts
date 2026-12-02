import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../shared/database/database';
import { required } from '../../shared/errors/app-error';

export type WebhookEventStatus = 'received' | 'matched' | 'needs_review' | 'reconciled' | 'ignored';

export interface WebhookEventRow {
  id: string;
  provider: string;
  account_number: string;
  provider_tx_id: string;
  amount_vnd: number;
  transfer_content: string;
  occurred_at: string;
  raw_payload: Record<string, unknown>;
  status: WebhookEventStatus;
  verification_mode: 'live_hmac' | 'sandbox_fixture';
  exception_code: string | null;
  order_id: string | null;
  payment_id: string | null;
  reconciled_by: string | null;
  reconciled_at: string | null;
  reconciliation_note: string | null;
  version: number;
  received_at: string;
}

export interface CreditLotRow {
  id: string;
  payment_id: string;
  enrollment_id: string;
  total_units: number;
  remaining_units: number;
  held_units: number;
  refunded_units: number;
  expired_units: number;
  transferred_units: number;
  expires_at: string | null;
  amount_vnd: number;
  lot_source: 'confirmed_payment' | 'legacy_unreconciled';
  payment_reference: string;
  payment_method: 'cash' | 'bank_transfer' | 'complimentary';
  confirmation_source: 'manual_admin' | 'webhook_auto' | 'reconcile_admin';
  payment_version: number;
  created_at: string;
}

const iso = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const WEBHOOK_COLUMNS = `
  id,
  provider,
  account_number,
  provider_tx_id,
  amount_vnd,
  transfer_content,
  ${iso('occurred_at', 'occurred_at')},
  raw_payload,
  status,
  verification_mode,
  exception_code,
  order_id,
  payment_id,
  reconciled_by,
  ${iso('reconciled_at', 'reconciled_at')},
  reconciliation_note,
  version,
  ${iso('received_at', 'received_at')}
`;

@Injectable()
export class WebhookReconciliationRepository {
  async insertInboxEvent(
    sql: SqlClient,
    input: {
      provider: string;
      account_number: string;
      provider_tx_id: string;
      amount_vnd: number;
      transfer_content: string;
      occurred_at: string;
      raw_payload: Record<string, unknown>;
      verification_mode: 'live_hmac' | 'sandbox_fixture';
    },
  ): Promise<{ inserted: boolean; event: WebhookEventRow }> {
    const inserted = (
      await sql.query<WebhookEventRow>(
        `INSERT INTO payment_webhook_events (
           id, provider, account_number, provider_tx_id, amount_vnd, transfer_content,
           occurred_at, raw_payload, status, verification_mode
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'received',$9)
         ON CONFLICT (provider, account_number, provider_tx_id) DO NOTHING
         RETURNING ${WEBHOOK_COLUMNS}`,
        [
          randomUUID(),
          input.provider,
          input.account_number,
          input.provider_tx_id,
          input.amount_vnd,
          input.transfer_content,
          input.occurred_at,
          JSON.stringify(input.raw_payload),
          input.verification_mode,
        ],
      )
    ).rows[0];
    if (inserted) {
      return { inserted: true, event: inserted };
    }
    const existing = required(
      (
        await sql.query<WebhookEventRow>(
          `SELECT ${WEBHOOK_COLUMNS}
           FROM payment_webhook_events
           WHERE provider=$1 AND account_number=$2 AND provider_tx_id=$3`,
          [input.provider, input.account_number, input.provider_tx_id],
        )
      ).rows[0],
    );
    return { inserted: false, event: existing };
  }

  async lockReceivedForWorker(
    tx: SqlClient,
    eventId: string,
    skipLocked = true,
  ): Promise<WebhookEventRow | undefined> {
    if (skipLocked) {
      return (
        await tx.query<WebhookEventRow>(
          `SELECT ${WEBHOOK_COLUMNS}
           FROM payment_webhook_events
           WHERE id=$1 AND status='received'
           FOR UPDATE SKIP LOCKED`,
          [eventId],
        )
      ).rows[0];
    }
    return (
      await tx.query<WebhookEventRow>(
        `SELECT ${WEBHOOK_COLUMNS}
         FROM payment_webhook_events
         WHERE id=$1
         FOR UPDATE`,
        [eventId],
      )
    ).rows[0];
  }

  async findById(
    sql: SqlClient,
    eventId: string,
    lock = false,
  ): Promise<WebhookEventRow | undefined> {
    return (
      await sql.query<WebhookEventRow>(
        `SELECT ${WEBHOOK_COLUMNS}
         FROM payment_webhook_events
         WHERE id=$1${lock ? ' FOR UPDATE' : ''}`,
        [eventId],
      )
    ).rows[0];
  }

  async findOrderRefByCode(
    sql: SqlClient,
    orderCode: string,
  ): Promise<{ id: string; enrollment_id: string } | undefined> {
    return (
      await sql.query<{ id: string; enrollment_id: string }>(
        `SELECT id, enrollment_id
         FROM payment_orders
         WHERE order_code=$1`,
        [orderCode],
      )
    ).rows[0];
  }

  async findOrderRefById(
    sql: SqlClient,
    orderId: string,
  ): Promise<{ id: string; enrollment_id: string } | undefined> {
    return (
      await sql.query<{ id: string; enrollment_id: string }>(
        `SELECT id, enrollment_id
         FROM payment_orders
         WHERE id=$1`,
        [orderId],
      )
    ).rows[0];
  }

  async findOrderByIdForUpdate(
    tx: SqlClient,
    orderId: string,
  ): Promise<
    | {
        id: string;
        enrollment_id: string;
        amount_vnd: number;
        credit_units: number;
        status: 'pending' | 'paid' | 'expired' | 'cancelled';
        expires_at: Date;
      }
    | undefined
  > {
    return (
      await tx.query<{
        id: string;
        enrollment_id: string;
        amount_vnd: number;
        credit_units: number;
        status: 'pending' | 'paid' | 'expired' | 'cancelled';
        expires_at: Date;
      }>(
        `SELECT id, enrollment_id, amount_vnd, credit_units, status, expires_at
         FROM payment_orders
         WHERE id=$1
         FOR UPDATE`,
        [orderId],
      )
    ).rows[0];
  }

  async lockEnrollmentStatus(
    tx: SqlClient,
    enrollmentId: string,
  ): Promise<{ id: string; status: 'active' | 'paused' | 'closed' } | undefined> {
    return (
      await tx.query<{ id: string; status: 'active' | 'paused' | 'closed' }>(
        `SELECT id, status FROM enrollments WHERE id=$1 FOR UPDATE`,
        [enrollmentId],
      )
    ).rows[0];
  }

  async markNeedsReview(
    tx: SqlClient,
    eventId: string,
    orderId: string | null,
    exceptionCode: string,
  ): Promise<WebhookEventRow> {
    return required(
      (
        await tx.query<WebhookEventRow>(
          `UPDATE payment_webhook_events
           SET status='needs_review', order_id=$2, exception_code=$3, version=version+1
           WHERE id=$1
           RETURNING ${WEBHOOK_COLUMNS}`,
          [eventId, orderId, exceptionCode],
        )
      ).rows[0],
    );
  }

  async createConfirmedPaymentAndGrant(
    tx: SqlClient,
    input: {
      enrollment_id: string;
      amount_vnd: number;
      credit_units: number;
      reference: string;
      confirmation_source: 'webhook_auto' | 'reconcile_admin';
      confirmed_by: string | null;
      confirmed_at: Date;
    },
  ): Promise<string> {
    const paymentId = randomUUID();
    await tx.query(
      `INSERT INTO payment_records (
         id, enrollment_id, amount_vnd, credit_units, method, reference,
         status, confirmation_source, confirmed_by, confirmed_at, created_at
       ) VALUES ($1,$2,$3,$4,'bank_transfer',$5,'confirmed',$6,$7,$8,$8)`,
      [
        paymentId,
        input.enrollment_id,
        input.amount_vnd,
        input.credit_units,
        input.reference,
        input.confirmation_source,
        input.confirmed_by,
        input.confirmed_at,
      ],
    );
    const validityRow = (
      await tx.query<{ credit_validity_days: number | null }>(
        `SELECT c.credit_validity_days
         FROM enrollments e
         JOIN courses c ON c.id = e.course_id
         WHERE e.id = $1`,
        [input.enrollment_id],
      )
    ).rows[0];
    const expiresAt =
      validityRow?.credit_validity_days != null
        ? new Date(input.confirmed_at.getTime() + validityRow.credit_validity_days * 86_400_000)
        : null;
    await tx.query(
      `INSERT INTO payment_credit_lots (
         id, payment_id, enrollment_id, total_units, remaining_units,
         held_units, refunded_units, amount_vnd, lot_source, expires_at, created_at
       ) VALUES ($1,$2,$3,$4,$4,0,0,$5,'confirmed_payment',$6,$7)`,
      [
        randomUUID(),
        paymentId,
        input.enrollment_id,
        input.credit_units,
        input.amount_vnd,
        expiresAt,
        input.confirmed_at,
      ],
    );
    await tx.query(
      `INSERT INTO credit_movements (id, payment_id, actor_id, created_at)
       VALUES ($1,$2,$3,$4)`,
      [randomUUID(), paymentId, input.confirmed_by, input.confirmed_at],
    );
    return paymentId;
  }

  async markOrderPaid(
    tx: SqlClient,
    orderId: string,
    paymentId: string,
    paidAt: Date,
  ): Promise<void> {
    await tx.query(
      `UPDATE payment_orders
       SET status='paid', payment_id=$2, paid_at=$3, version=version+1
       WHERE id=$1`,
      [orderId, paymentId, paidAt],
    );
  }

  async markWebhookMatched(
    tx: SqlClient,
    eventId: string,
    orderId: string,
    paymentId: string,
  ): Promise<WebhookEventRow> {
    return required(
      (
        await tx.query<WebhookEventRow>(
          `UPDATE payment_webhook_events
           SET status='matched', order_id=$2, payment_id=$3, exception_code=NULL, version=version+1
           WHERE id=$1
           RETURNING ${WEBHOOK_COLUMNS}`,
          [eventId, orderId, paymentId],
        )
      ).rows[0],
    );
  }

  async markWebhookReconciled(
    tx: SqlClient,
    eventId: string,
    orderId: string,
    paymentId: string,
    actorId: string,
    reconciledAt: Date,
    note: string,
  ): Promise<WebhookEventRow> {
    return required(
      (
        await tx.query<WebhookEventRow>(
          `UPDATE payment_webhook_events
           SET status='reconciled', order_id=$2, payment_id=$3, reconciled_by=$4,
               reconciled_at=$5, reconciliation_note=$6, exception_code=NULL, version=version+1
           WHERE id=$1
           RETURNING ${WEBHOOK_COLUMNS}`,
          [eventId, orderId, paymentId, actorId, reconciledAt, note],
        )
      ).rows[0],
    );
  }

  async markWebhookIgnored(
    tx: SqlClient,
    eventId: string,
    actorId: string,
    reconciledAt: Date,
    note: string,
  ): Promise<WebhookEventRow> {
    return required(
      (
        await tx.query<WebhookEventRow>(
          `UPDATE payment_webhook_events
           SET status='ignored', reconciled_by=$2, reconciled_at=$3,
               reconciliation_note=$4, version=version+1
           WHERE id=$1
           RETURNING ${WEBHOOK_COLUMNS}`,
          [eventId, actorId, reconciledAt, note],
        )
      ).rows[0],
    );
  }

  async listEvents(
    sql: SqlClient,
    filters: {
      status?: WebhookEventStatus | undefined;
      cursor_received_at?: string | null;
      cursor_id?: string | null;
      limit: number;
    },
  ): Promise<WebhookEventRow[]> {
    return (
      await sql.query<WebhookEventRow>(
        `SELECT ${WEBHOOK_COLUMNS}
         FROM payment_webhook_events
         WHERE ($1::text IS NULL OR status=$1)
           AND ($2::timestamptz IS NULL OR (received_at, id) < ($2::timestamptz, $3::uuid))
         ORDER BY received_at DESC, id DESC
         LIMIT $4`,
        [
          filters.status ?? null,
          filters.cursor_received_at ?? null,
          filters.cursor_id ?? null,
          filters.limit + 1,
        ],
      )
    ).rows;
  }

  async findPendingReceivedIds(sql: SqlClient, limit = 50): Promise<string[]> {
    return (
      await sql.query<{ id: string }>(
        `SELECT id
         FROM payment_webhook_events
         WHERE status='received'
         ORDER BY received_at ASC, id ASC
         LIMIT $1`,
        [limit],
      )
    ).rows.map((row) => row.id);
  }

  async findPaymentMeta(
    sql: SqlClient,
    paymentId: string,
  ): Promise<{ enrollment_id: string } | undefined> {
    return (
      await sql.query<{ enrollment_id: string }>(
        'SELECT enrollment_id FROM payment_records WHERE id=$1',
        [paymentId],
      )
    ).rows[0];
  }

  async lockPaymentForVerification(tx: SqlClient, paymentId: string) {
    return (
      await tx.query<{
        id: string;
        enrollment_id: string;
        amount_vnd: number;
        credit_units: number;
        method: 'cash' | 'bank_transfer' | 'complimentary';
        reference: string;
        status: 'pending' | 'confirmed' | 'voided';
        confirmation_source: 'manual_admin' | 'webhook_auto' | 'reconcile_admin';
        confirmed_at: Date | null;
        created_at: Date;
        version: number;
      }>(
        `SELECT id, enrollment_id, amount_vnd, credit_units, method, reference, status,
                confirmation_source, confirmed_at, created_at, version
         FROM payment_records
         WHERE id=$1
         FOR UPDATE`,
        [paymentId],
      )
    ).rows[0];
  }

  async findLotByPaymentId(tx: SqlClient, paymentId: string) {
    return (
      await tx.query<{
        id: string;
        lot_source: 'confirmed_payment' | 'legacy_unreconciled';
      }>(
        `SELECT id, lot_source
         FROM payment_credit_lots
         WHERE payment_id=$1
         FOR UPDATE`,
        [paymentId],
      )
    ).rows[0];
  }

  async verifyLot(tx: SqlClient, lotId: string): Promise<CreditLotRow> {
    return required(
      (
        await tx.query<CreditLotRow>(
          `WITH updated AS (
             UPDATE payment_credit_lots
             SET lot_source='confirmed_payment'
             WHERE id=$1
             RETURNING id, payment_id, enrollment_id, total_units, remaining_units,
                       held_units, refunded_units, expired_units, transferred_units,
                       expires_at, amount_vnd, lot_source, created_at
           )
           SELECT
             u.id, u.payment_id, u.enrollment_id, u.total_units, u.remaining_units,
             u.held_units, u.refunded_units, u.expired_units, u.transferred_units,
             ${iso('u.expires_at', 'expires_at')},
             u.amount_vnd, u.lot_source,
             p.reference AS payment_reference, p.method AS payment_method,
             p.confirmation_source, p.version AS payment_version,
             ${iso('u.created_at', 'created_at')}
           FROM updated u
           JOIN payment_records p ON p.id = u.payment_id`,
          [lotId],
        )
      ).rows[0],
    );
  }

  async insertVerifiedLot(
    tx: SqlClient,
    payment: {
      id: string;
      enrollment_id: string;
      credit_units: number;
      amount_vnd: number;
      confirmed_at: Date;
    },
  ): Promise<CreditLotRow> {
    const lotId = randomUUID();
    const validityRow = (
      await tx.query<{ credit_validity_days: number | null }>(
        `SELECT c.credit_validity_days
         FROM enrollments e
         JOIN courses c ON c.id = e.course_id
         WHERE e.id = $1`,
        [payment.enrollment_id],
      )
    ).rows[0];
    const expiresAt =
      validityRow?.credit_validity_days != null
        ? new Date(payment.confirmed_at.getTime() + validityRow.credit_validity_days * 86_400_000)
        : null;
    return required(
      (
        await tx.query<CreditLotRow>(
          `WITH inserted AS (
             INSERT INTO payment_credit_lots (
               id, payment_id, enrollment_id, total_units, remaining_units,
               held_units, refunded_units, amount_vnd, lot_source, expires_at, created_at
             ) VALUES ($1,$2,$3,$4,$4,0,0,$5,'confirmed_payment',$6,$7)
             RETURNING id, payment_id, enrollment_id, total_units, remaining_units,
                       held_units, refunded_units, expired_units, transferred_units,
                       expires_at, amount_vnd, lot_source, created_at
           )
           SELECT
             i.id, i.payment_id, i.enrollment_id, i.total_units, i.remaining_units,
             i.held_units, i.refunded_units, i.expired_units, i.transferred_units,
             ${iso('i.expires_at', 'expires_at')},
             i.amount_vnd, i.lot_source,
             p.reference AS payment_reference, p.method AS payment_method,
             p.confirmation_source, p.version AS payment_version,
             ${iso('i.created_at', 'created_at')}
           FROM inserted i
           JOIN payment_records p ON p.id = i.payment_id`,
          [
            lotId,
            payment.id,
            payment.enrollment_id,
            payment.credit_units,
            payment.amount_vnd,
            expiresAt,
            payment.confirmed_at,
          ],
        )
      ).rows[0],
    );
  }
}
