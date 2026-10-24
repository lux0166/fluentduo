import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { AppError, required } from '../../shared/errors/app-error';

export interface CreditBalance {
  available: number;
  reserved: number;
  consumed: number;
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
export async function reserveCredit(
  tx: SqlClient,
  actor: Actor,
  enrollmentId: string,
  lessonId: string,
): Promise<CreditBalance> {
  const balance = await creditBalance(tx, enrollmentId);
  if (balance.available < 1) throw new AppError(409, 'INSUFFICIENT_CREDITS');
  await tx.query(
    `INSERT INTO credit_entries(id,enrollment_id,lesson_id,kind,available_delta,reserved_delta,consumed_delta,actor_id) VALUES($1,$2,$3,'reserve',-1,1,0,$4)`,
    [randomUUID(), enrollmentId, lessonId, actor.id],
  );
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
    `INSERT INTO credit_entries(id,enrollment_id,lesson_id,kind,available_delta,reserved_delta,consumed_delta,actor_id) VALUES($1,$2,$3,$4,$5,-1,$6,$7)`,
    [
      randomUUID(),
      enrollmentId,
      lessonId,
      kind,
      kind === 'release' ? 1 : 0,
      kind === 'consume' ? 1 : 0,
      actor.id,
    ],
  );
  return creditBalance(tx, enrollmentId);
}
