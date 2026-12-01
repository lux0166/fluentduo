import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { enrollmentFor } from '../academics/academics.public';
import { appendAudit } from '../audit/audit.public';
import { deliverNotificationAndEmail } from '../notifications/notifications.public';
import { creditBalance } from './billing.public';
import type { paymentAction, paymentInput } from './billing.dto';

export interface Payment {
  id: string;
  enrollment_id: string;
  amount_vnd: number;
  credit_units: number;
  method: 'cash' | 'bank_transfer' | 'complimentary';
  reference: string;
  status: 'pending' | 'confirmed' | 'voided';
  confirmed_by: string | null;
  confirmed_at: Date | null;
  version: number;
  created_at: Date;
}
export const PAYMENT_COLUMNS =
  'id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at,version,created_at';
@Injectable()
export class BillingRepository {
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
    const enrollment = await enrollmentFor(tx, actor, info.enrollment_id, 'billing', true);
    const payment = required(
      (
        await tx.query<Payment>(
          `SELECT ${PAYMENT_COLUMNS} FROM payment_records WHERE id=$1 FOR UPDATE`,
          [paymentId],
        )
      ).rows[0],
    );
    checkVersion(payment.version, input.version);
    if (payment.status !== 'pending' || (action === 'confirm' && enrollment.status === 'closed'))
      throw new AppError(409, 'INVALID_STATE');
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
    if (action === 'confirm') {
      await tx.query(`INSERT INTO credit_movements(id,payment_id,actor_id) VALUES($1,$2,$3)`, [
        randomUUID(),
        payment.id,
        actor.id,
      ]);
      await tx.query(
        `INSERT INTO payment_credit_lots(id,payment_id,enrollment_id,total_units,remaining_units,held_units,refunded_units,amount_vnd,lot_source)
         VALUES($1,$2,$3,$4,$4,0,0,$5,'confirmed_payment')`,
        [randomUUID(), payment.id, payment.enrollment_id, updated.credit_units, updated.amount_vnd],
      );
      await deliverNotificationAndEmail(tx, {
        userId: enrollment.student_id,
        dedupeKey: `payment:${payment.id}:confirmed:${enrollment.student_id}`,
        title: 'Đã xác nhận học phí',
        body: `Khoản thanh toán ${updated.credit_units} buổi học đã được xác nhận và cộng vào số buổi còn lại của bạn.`,
        templateKey: 'payment.confirmed',
        category: 'billing',
        payload: {
          payment_id: payment.id,
          credit_units: updated.credit_units,
          amount_vnd: updated.amount_vnd,
        },
        now: updated.confirmed_at ?? new Date(),
      });
    }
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
