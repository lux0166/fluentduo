import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { AppError, required } from '../../shared/errors/app-error';

export interface CreditBalance {
  available: number;
  reserved: number;
  consumed: number;
}

export interface DetailedCreditBalance {
  available: number;
  lesson_reserved: number;
  refund_held: number;
  consumed: number;
  refunded: number;
}

export async function creditBalance(sql: SqlClient, enrollmentId: string): Promise<CreditBalance> {
  return required(
    (
      await sql.query<CreditBalance>(
        `SELECT COALESCE(SUM(available_delta),0)::int AS available,COALESCE(SUM(reserved_delta),0)::int AS reserved,COALESCE(SUM(consumed_delta),0)::int AS consumed FROM credit_entries WHERE enrollment_id=$1`,
        [enrollmentId],
      )
    ).rows[0],
  );
}

export async function detailedCreditBalance(
  sql: SqlClient,
  enrollmentId: string,
): Promise<DetailedCreditBalance> {
  return required(
    (
      await sql.query<DetailedCreditBalance>(
        `SELECT
           COALESCE(ledger.available, 0)::int AS available,
           COALESCE(ledger.lesson_reserved, 0)::int AS lesson_reserved,
           COALESCE(ledger.refund_held, 0)::int AS refund_held,
           COALESCE(ledger.consumed, 0)::int AS consumed,
           COALESCE(lots.refunded, 0)::int AS refunded
         FROM (
           SELECT
             SUM(available_delta) AS available,
             SUM(CASE WHEN lesson_id IS NOT NULL THEN reserved_delta ELSE 0 END) AS lesson_reserved,
             SUM(CASE WHEN refund_id IS NOT NULL THEN reserved_delta ELSE 0 END) AS refund_held,
             SUM(consumed_delta) AS consumed
           FROM credit_ledger_details
           WHERE enrollment_id = $1
         ) ledger
         CROSS JOIN (
           SELECT SUM(refunded_units) AS refunded
           FROM payment_credit_lots
           WHERE enrollment_id = $1
         ) lots`,
        [enrollmentId],
      )
    ).rows[0],
  );
}

export async function reserveCredit(
  tx: SqlClient,
  actor: Actor,
  enrollmentId: string,
  lessonId: string,
): Promise<CreditBalance> {
  const balance = await creditBalance(tx, enrollmentId);
  if (balance.available < 1) throw new AppError(409, 'INSUFFICIENT_CREDITS');
  await tx.query(`INSERT INTO credit_movements(id,lesson_id,actor_id) VALUES($1,$2,$3)`, [
    randomUUID(),
    lessonId,
    actor.id,
  ]);
  return creditBalance(tx, enrollmentId);
}

export async function settleCredit(
  tx: SqlClient,
  actor: Actor,
  enrollmentId: string,
  lessonId: string,
  kind: 'release' | 'consume',
): Promise<CreditBalance> {
  const reserved = await tx.query(
    `SELECT id FROM credit_entries WHERE lesson_id=$1 AND kind='reserve'`,
    [lessonId],
  );
  if (!reserved.rowCount) throw new AppError(409, 'MISSING_RESERVATION');
  await tx.query(
    `INSERT INTO credit_movements(id,lesson_id,settlement_kind,actor_id) VALUES($1,$2,$3,$4)`,
    [randomUUID(), lessonId, kind, actor.id],
  );
  return creditBalance(tx, enrollmentId);
}

export const PCE_PAYMENT_SETTLED_TRIGGER = Symbol('PCE_PAYMENT_SETTLED_TRIGGER');

export interface PaidEnrollmentPceTrigger {
  onPaidEnrollmentSettled(
    enrollmentId: string,
    studentId?: string,
  ): Promise<{ transferred: boolean; hasModules: boolean }>;
}

export async function grantDisputeCredit(
  tx: SqlClient,
  actor: Actor,
  enrollmentId: string,
  disputeId: string,
  action: 'dispute_refund' | 'admin_compensation',
): Promise<CreditBalance> {
  await tx.query(
    `INSERT INTO credit_movements(id,dispute_id,dispute_action,actor_id) VALUES($1,$2,$3,$4)`,
    [randomUUID(), disputeId, action, actor.id],
  );
  return creditBalance(tx, enrollmentId);
}
