import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { requireAnyPermission, requirePermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { appendAudit } from '../audit/audit.public';
import { deliverNotificationAndEmail } from '../notifications/notifications.public';
import type { creditTransferCreateInput, creditTransferQuery } from './billing.dto';
import { detailedCreditBalance } from './billing.public';
import { computeProRataLotRefundVnd } from './payment.policy';
import { RefundsRepository } from './refunds.repository';

interface TransferRow {
  id: string;
  student_id: string;
  from_enrollment_id: string;
  to_enrollment_id: string;
  units: number;
  amount_vnd: number;
  reason: string;
  actor_id: string;
  created_at: string;
}

const iso = (col: string, alias: string) =>
  `to_char(${col} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

@Injectable()
export class CreditTransfersService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(RefundsRepository) private readonly refundsRepo: RefundsRepository,
  ) {}

  transfer(actor: Actor, input: z.infer<typeof creditTransferCreateInput>, key: unknown) {
    requirePermission(actor, 'billing.manage');
    return this.idem.execute(
      actor,
      'POST /admin/credits/transfers',
      key,
      input,
      async (tx) => {
        // Lock enrollments in deterministic UUID order to prevent AB-BA deadlocks
        const lockedEnrollments = (
          await tx.query<{
            id: string;
            student_id: string;
            status: 'active' | 'paused' | 'closed';
            course_title_snapshot: string;
          }>(
            `SELECT id, student_id, status, course_title_snapshot
             FROM enrollments
             WHERE id IN ($1, $2)
             ORDER BY id ASC
             FOR UPDATE`,
            [input.from_enrollment_id, input.to_enrollment_id],
          )
        ).rows;
        const fromEnrollment = lockedEnrollments.find((e) => e.id === input.from_enrollment_id);
        const toEnrollment = lockedEnrollments.find((e) => e.id === input.to_enrollment_id);
        if (!fromEnrollment || !toEnrollment) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (fromEnrollment.student_id !== toEnrollment.student_id) {
          throw new AppError(409, 'CREDIT_TRANSFER_STUDENT_MISMATCH');
        }
        if (toEnrollment.status === 'closed' || fromEnrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }

        const lots = await this.refundsRepo.listLotsForEnrollment(tx, fromEnrollment.id, true);
        const balance = await detailedCreditBalance(tx, fromEnrollment.id);
        let remainingLessonUse = Math.max(0, balance.consumed + balance.lesson_reserved);

        const allocations: Array<{ lot_id: string; units: number; amount_vnd: number }> = [];
        let remainingToTake = input.units;
        let totalAmountVnd = 0;

        for (const lot of lots) {
          const lessonUsedInLot = Math.min(lot.remaining_units, remainingLessonUse);
          remainingLessonUse -= lessonUsedInLot;
          if (lot.lot_source !== 'confirmed_payment') continue;
          const transferableInLot = Math.max(0, lot.remaining_units - lessonUsedInLot);
          if (transferableInLot <= 0 || remainingToTake <= 0) continue;

          const take = Math.min(transferableInLot, remainingToTake);
          const usedBefore =
            lessonUsedInLot +
            lot.held_units +
            lot.refunded_units +
            (lot.expired_units ?? 0) +
            (lot.transferred_units ?? 0);
          const amountVnd = computeProRataLotRefundVnd(
            lot.amount_vnd,
            lot.total_units,
            usedBefore,
            take,
          );
          allocations.push({ lot_id: lot.id, units: take, amount_vnd: amountVnd });
          totalAmountVnd += amountVnd;
          remainingToTake -= take;
        }

        if (remainingToTake > 0 || balance.available < input.units) {
          throw new AppError(409, 'INSUFFICIENT_CREDITS');
        }

        const now = this.clock.now();
        const transferRow = required(
          (
            await tx.query<TransferRow>(
              `INSERT INTO credit_transfers (
                 id, student_id, from_enrollment_id, to_enrollment_id,
                 units, amount_vnd, reason, actor_id, created_at
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
               RETURNING id, student_id, from_enrollment_id, to_enrollment_id,
                 units, amount_vnd, reason, actor_id, ${iso('created_at', 'created_at')}`,
              [
                randomUUID(),
                fromEnrollment.student_id,
                fromEnrollment.id,
                toEnrollment.id,
                input.units,
                totalAmountVnd,
                input.reason,
                actor.id,
                now,
              ],
            )
          ).rows[0],
        );

        for (const alloc of allocations) {
          await tx.query(
            `INSERT INTO credit_transfer_allocations (transfer_id, lot_id, units, amount_vnd)
             VALUES ($1,$2,$3,$4)`,
            [transferRow.id, alloc.lot_id, alloc.units, alloc.amount_vnd],
          );
          await tx.query(
            `UPDATE payment_credit_lots
             SET remaining_units = remaining_units - $2,
                 transferred_units = transferred_units + $2
             WHERE id = $1`,
            [alloc.lot_id, alloc.units],
          );
        }

        await tx.query(
          `INSERT INTO credit_movements (id, transfer_id, transfer_direction, actor_id, created_at)
           VALUES ($1,$2,'out',$3,$4), ($5,$2,'in',$3,$4)`,
          [randomUUID(), transferRow.id, actor.id, now, randomUUID()],
        );

        await appendAudit(tx, actor, 'credit.transferred', 'credit_transfer', transferRow.id, {
          from_enrollment_id: fromEnrollment.id,
          to_enrollment_id: toEnrollment.id,
          units: input.units,
          amount_vnd: totalAmountVnd,
          reason: input.reason,
        });

        await deliverNotificationAndEmail(tx, {
          userId: fromEnrollment.student_id,
          dedupeKey: `credit_transfer:${transferRow.id}:${fromEnrollment.student_id}`,
          title: 'Đã chuyển buổi học giữa các hồ sơ',
          body: `${input.units} buổi học đã được chuyển từ "${fromEnrollment.course_title_snapshot}" sang "${toEnrollment.course_title_snapshot}".`,
          templateKey: 'credit.transferred',
          category: 'billing',
          actionUrl: `/student/hoc-phi?ho-so=${toEnrollment.id}`,
          entityType: 'enrollment',
          entityId: toEnrollment.id,
          payload: {
            transfer_id: transferRow.id,
            from_enrollment_id: fromEnrollment.id,
            to_enrollment_id: toEnrollment.id,
            units: input.units,
          },
          now,
        });

        return {
          status: 201,
          body: {
            ...transferRow,
            allocations,
          },
        };
      },
      () => requirePermission(actor, 'billing.manage'),
    );
  }

  async list(actor: Actor, input: z.infer<typeof creditTransferQuery>) {
    requireAnyPermission(actor, 'billing.view', 'billing.manage', 'billing.refunds.approve');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const scope = `credit_transfers:${actor.id}:${input.student_id ?? ''}:${input.enrollment_id ?? ''}`;
      const cursor = this.pages.read(input.cursor, scope);
      const rows = (
        await tx.query<TransferRow>(
          `SELECT id, student_id, from_enrollment_id, to_enrollment_id,
                  units, amount_vnd, reason, actor_id, ${iso('created_at', 'created_at')}
           FROM credit_transfers
           WHERE ($1::uuid IS NULL OR student_id = $1)
             AND ($2::uuid IS NULL OR from_enrollment_id = $2 OR to_enrollment_id = $2)
             AND ($3::timestamptz IS NULL OR (created_at, id) < ($3::timestamptz, $4::uuid))
           ORDER BY created_at DESC, id DESC
           LIMIT $5`,
          [
            input.student_id ?? null,
            input.enrollment_id ?? null,
            cursor?.created_at ?? null,
            cursor?.id ?? null,
            input.limit + 1,
          ],
        )
      ).rows;
      const paged = this.pages.page(rows, input.limit, scope);
      const ids = paged.items.map((r) => r.id);
      const allocMap = new Map<
        string,
        Array<{ lot_id: string; units: number; amount_vnd: number }>
      >();
      if (ids.length > 0) {
        const allocs = (
          await tx.query<{
            transfer_id: string;
            lot_id: string;
            units: number;
            amount_vnd: number;
          }>(
            `SELECT transfer_id, lot_id, units, amount_vnd
             FROM credit_transfer_allocations
             WHERE transfer_id = ANY($1::uuid[])`,
            [ids],
          )
        ).rows;
        for (const a of allocs) {
          const list = allocMap.get(a.transfer_id) ?? [];
          list.push({ lot_id: a.lot_id, units: a.units, amount_vnd: a.amount_vnd });
          allocMap.set(a.transfer_id, list);
        }
      }
      return {
        next_cursor: paged.next_cursor,
        items: paged.items.map((item) => ({
          ...item,
          allocations: allocMap.get(item.id) ?? [],
        })),
      };
    });
  }
}
