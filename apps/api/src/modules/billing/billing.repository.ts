import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { isAdmin } from '../../shared/authorization/actor';
import { containsPattern } from '../../shared/database/search';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { enrollmentFor } from '../academics/academics.public';
import { appendAudit } from '../audit/audit.public';
import { creditBalance } from './billing.public';
import type { paymentAction, paymentInput } from './billing.dto';

export interface Payment {
  id: string;
  enrollment_id: string;
  amount_vnd: number;
  credit_units: number;
  method: 'cash' | 'bank_transfer';
  reference: string;
  status: 'pending' | 'confirmed' | 'voided';
  confirmed_by: string | null;
  confirmed_at: Date | null;
  version: number;
  created_at: Date;
}
export const PAYMENT_COLUMNS =
  'id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at,version,created_at';
interface PaymentRead extends Omit<Payment, 'created_at'> {
  created_at: string;
  student_display_name: string;
  course_title_snapshot: string;
}
@Injectable()
export class BillingRepository {
  async list(
    sql: SqlClient,
    actor: Actor,
    input: {
      enrollment_id?: string | undefined;
      status?: Payment['status'] | undefined;
      q?: string | undefined;
      limit: number;
    },
    cursor: { created_at: string; id: string } | null,
  ) {
    return (
      await sql.query<PaymentRead>(
        `SELECT ${PAYMENT_COLUMNS.split(',')
          .map((column) =>
            column === 'created_at'
              ? `to_char(p.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`
              : `p.${column}`,
          )
          .join(',')},student.display_name AS student_display_name,e.course_title_snapshot
       FROM payment_records p JOIN enrollments e ON e.id=p.enrollment_id JOIN users student ON student.id=e.student_id
       WHERE ($1 OR e.student_id=$2) AND ($3::uuid IS NULL OR p.enrollment_id=$3)
         AND ($4::timestamptz IS NULL OR (p.created_at,p.id)<($4::timestamptz,$5::uuid))
         AND ($7::text IS NULL OR p.status=$7)
         AND ($8::text IS NULL OR p.reference ILIKE $8 OR student.display_name ILIKE $8 OR e.course_title_snapshot ILIKE $8 OR p.id::text ILIKE $8)
       ORDER BY p.created_at DESC,p.id DESC LIMIT $6`,
        [
          isAdmin(actor),
          actor.id,
          input.enrollment_id ?? null,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          input.limit + 1,
          input.status ?? null,
          containsPattern(input.q),
        ],
      )
    ).rows;
  }
  async create(tx: SqlClient, actor: Actor, input: z.infer<typeof paymentInput>): Promise<Payment> {
    const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'billing', true);
    if (enrollment.status === 'closed') throw new AppError(409, 'INVALID_STATE');
    const row = required(
      (
        await tx.query<Payment>(
          `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference) VALUES($1,$2,$3,$4,$5,$6) RETURNING ${PAYMENT_COLUMNS}`,
          [
            randomUUID(),
            enrollment.id,
            input.amount_vnd,
            input.credit_units,
            input.method,
            input.reference,
          ],
        )
      ).rows[0],
    );
    await appendAudit(tx, actor, 'payment.created', 'payment', row.id);
    return row;
  }
  async action(
    tx: SqlClient,
    actor: Actor,
    paymentId: string,
    input: z.infer<typeof paymentAction>,
    action: 'confirm' | 'void',
  ) {
    const info = required(
      (
        await tx.query<{ enrollment_id: string }>(
          'SELECT enrollment_id FROM payment_records WHERE id=$1',
          [paymentId],
        )
      ).rows[0],
    );
    await enrollmentFor(tx, actor, info.enrollment_id, 'billing', true);
    const payment = required(
      (
        await tx.query<Payment>(
          `SELECT ${PAYMENT_COLUMNS} FROM payment_records WHERE id=$1 FOR UPDATE`,
          [paymentId],
        )
      ).rows[0],
    );
    checkVersion(payment.version, input.version);
    if (payment.status !== 'pending') throw new AppError(409, 'INVALID_STATE');
    const updated = required(
      (
        await tx.query<Payment>(
          `UPDATE payment_records SET status=$2,confirmed_by=$3,confirmed_at=CASE WHEN $2='confirmed' THEN CURRENT_TIMESTAMP ELSE NULL END,version=version+1 WHERE id=$1 RETURNING ${PAYMENT_COLUMNS}`,
          [
            payment.id,
            action === 'confirm' ? 'confirmed' : 'voided',
            action === 'confirm' ? actor.id : null,
          ],
        )
      ).rows[0],
    );
    if (action === 'confirm')
      await tx.query(`INSERT INTO credit_movements(id,payment_id,actor_id) VALUES($1,$2,$3)`, [
        randomUUID(),
        payment.id,
        actor.id,
      ]);
    await appendAudit(
      tx,
      actor,
      action === 'confirm' ? 'payment.confirmed' : 'payment.voided',
      'payment',
      payment.id,
      { reason: input.reason },
    );
    return { ...updated, credits: await creditBalance(tx, payment.enrollment_id) };
  }
}
