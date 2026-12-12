import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { AppError, required } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import { deliverNotificationAndEmail } from '../notifications/notifications.public';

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

export async function expirePastDueCreditLotsInTx(
  tx: SqlClient,
  enrollmentId: string,
  now: Date,
): Promise<number> {
  const enrollmentRow = (
    await tx.query<{
      id: string;
      student_id: string;
      course_title_snapshot: string;
      status: string;
    }>(
      `SELECT id, student_id, course_title_snapshot, status
       FROM enrollments
       WHERE id = $1
       FOR UPDATE`,
      [enrollmentId],
    )
  ).rows[0];
  if (!enrollmentRow || enrollmentRow.status === 'paused') {
    return 0;
  }

  const hasPastDue = await tx.query(
    `SELECT 1
     FROM payment_credit_lots
     WHERE enrollment_id = $1
       AND expires_at IS NOT NULL
       AND expires_at <= $2
       AND remaining_units > 0
     LIMIT 1`,
    [enrollmentId, now],
  );
  if (!hasPastDue.rowCount) {
    return 0;
  }

  const lots = (
    await tx.query<{
      id: string;
      remaining_units: number;
      expires_at: Date | null;
    }>(
      `SELECT id, remaining_units, expires_at
       FROM payment_credit_lots
       WHERE enrollment_id = $1
         AND remaining_units > 0
       ORDER BY expires_at ASC NULLS LAST, created_at ASC, id ASC
       FOR UPDATE`,
      [enrollmentId],
    )
  ).rows;
  if (!lots.length) return 0;

  const balance = await detailedCreditBalance(tx, enrollmentId);
  let remainingLessonUse = Math.max(0, balance.consumed + balance.lesson_reserved);
  let remainingAvailable = balance.available;
  let expiredLots = 0;

  for (const lot of lots) {
    const lessonUsedInLot = Math.min(lot.remaining_units, remainingLessonUse);
    remainingLessonUse -= lessonUsedInLot;
    const unusedUnits = Math.max(0, lot.remaining_units - lessonUsedInLot);
    if (!lot.expires_at) continue;
    const expiresAt = new Date(lot.expires_at);
    if (expiresAt > now) continue;

    if (unusedUnits > 0 && remainingAvailable >= unusedUnits) {
      remainingAvailable -= unusedUnits;
      const expiryId = randomUUID();
      await tx.query(
        `INSERT INTO credit_lot_expiries (id, lot_id, enrollment_id, units, expired_at)
         VALUES ($1,$2,$3,$4,$5)`,
        [expiryId, lot.id, enrollmentId, unusedUnits, now],
      );
      await tx.query(
        `UPDATE payment_credit_lots
         SET remaining_units = remaining_units - $2,
             expired_units = expired_units + $2
         WHERE id = $1`,
        [lot.id, unusedUnits],
      );
      await tx.query(
        `INSERT INTO credit_movements (id, expiry_id, actor_id, created_at)
         VALUES ($1,$2,NULL,$3)`,
        [randomUUID(), expiryId, now],
      );
      await appendAudit(tx, null, 'credit.expired', 'payment_credit_lot', lot.id, {
        enrollment_id: enrollmentId,
        units: unusedUnits,
        expires_at: expiresAt.toISOString(),
      });
      await deliverNotificationAndEmail(tx, {
        userId: enrollmentRow.student_id,
        dedupeKey: `credit_lot:${lot.id}:expired:${expiryId}:${enrollmentRow.student_id}`,
        title: 'Gói buổi học đã hết hạn',
        body: `${unusedUnits} buổi học chưa sử dụng của khóa "${enrollmentRow.course_title_snapshot}" đã hết hạn sử dụng.`,
        templateKey: 'credit.expired',
        category: 'billing',
        actionUrl: `/student/hoc-phi?ho-so=${enrollmentId}`,
        entityType: 'enrollment',
        entityId: enrollmentId,
        payload: { lot_id: lot.id, expired_units: unusedUnits },
        now,
      });
      expiredLots += 1;
    }
  }

  return expiredLots;
}

export async function reserveCredit(
  tx: SqlClient,
  actor: Actor,
  enrollmentId: string,
  lessonId: string,
  now: Date = new Date(),
): Promise<CreditBalance> {
  await expirePastDueCreditLotsInTx(tx, enrollmentId, now);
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
  now: Date = new Date(),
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
  if (kind === 'release') {
    await expirePastDueCreditLotsInTx(tx, enrollmentId, now);
  }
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
