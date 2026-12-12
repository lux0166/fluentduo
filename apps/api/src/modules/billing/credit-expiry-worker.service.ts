import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import { deliverNotificationAndEmail } from '../notifications/notifications.public';
import { expirePastDueCreditLotsInTx } from './billing.public';
import { RefundsRepository } from './refunds.repository';

const DAY_MS = 86_400_000;
const EXPIRY_SWEEP_INTERVAL_MS = 6 * 3_600_000;
const VIETNAM_OFFSET_MS = 7 * 3_600_000;

function formatVietnamExpiryDate(date: Date): string {
  const iso = new Date(date.getTime() + VIETNAM_OFFSET_MS).toISOString().slice(0, 10);
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

@Injectable()
export class CreditExpiryWorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CreditExpiryWorkerService.name);
  private destroyed = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private tickInFlight:
    Promise<{ reminded14d: number; reminded3d: number; expiredLots: number }> | undefined;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Optional()
    @Inject(RefundsRepository)
    private readonly _refundsRepo: RefundsRepository = new RefundsRepository(),
    @Optional()
    @Inject(Clock)
    private readonly clock: Clock = new Clock(),
    @Optional()
    @Inject(AppConfig)
    private readonly config?: AppConfig,
  ) {
    void this._refundsRepo;
  }

  onModuleInit(): void {
    if (
      this.destroyed ||
      this.config?.env.NODE_ENV === 'test' ||
      this.config?.env.BILLING_WORKER_INTERVAL_MS === 0
    ) {
      return;
    }
    this.timer = setInterval(() => {
      void this.runTickSafely();
    }, EXPIRY_SWEEP_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private async runTickSafely(): Promise<void> {
    try {
      await this.runTick();
    } catch {
      this.logger.warn('Credit expiry worker tick skipped or deferred');
    }
  }

  runTick(): Promise<{ reminded14d: number; reminded3d: number; expiredLots: number }> {
    if (this.tickInFlight) return this.tickInFlight;
    const run = this.executeTick().finally(() => {
      if (this.tickInFlight === run) {
        this.tickInFlight = undefined;
      }
    });
    this.tickInFlight = run;
    return run;
  }

  private async executeTick(): Promise<{
    reminded14d: number;
    reminded3d: number;
    expiredLots: number;
  }> {
    if (this.destroyed) return { reminded14d: 0, reminded3d: 0, expiredLots: 0 };
    const now = this.clock.now();
    const in14Days = new Date(now.getTime() + 14 * DAY_MS);
    const in3Days = new Date(now.getTime() + 3 * DAY_MS);

    let reminded14d = 0;
    let reminded3d = 0;
    let expiredLots = 0;

    // 1. Send 14-day and 3-day upcoming expiry reminders
    const reminderCandidates = (
      await this.db.query<{
        lot_id: string;
        enrollment_id: string;
        student_id: string;
        course_title: string;
        expires_at: Date;
        expiry_reminded_14d_at: Date | null;
        expiry_reminded_3d_at: Date | null;
      }>(
        `SELECT l.id AS lot_id, l.enrollment_id, e.student_id,
                e.course_title_snapshot AS course_title,
                l.expires_at, l.expiry_reminded_14d_at, l.expiry_reminded_3d_at
         FROM payment_credit_lots l
         JOIN enrollments e ON e.id = l.enrollment_id
         WHERE l.expires_at IS NOT NULL
           AND e.status <> 'paused'
           AND l.expires_at > $1
           AND l.expires_at <= $2
           AND l.remaining_units > 0
           AND (
             l.expiry_reminded_14d_at IS NULL
             OR (l.expires_at <= $3 AND l.expiry_reminded_3d_at IS NULL)
           )
         ORDER BY l.expires_at ASC, l.id ASC
         LIMIT 100`,
        [now, in14Days, in3Days],
      )
    ).rows;

    for (const candidate of reminderCandidates) {
      if (this.destroyed) break;
      await this.db.transaction(async (tx) => {
        const lot = (
          await tx.query<{
            id: string;
            remaining_units: number;
            expires_at: Date;
            expiry_reminded_14d_at: Date | null;
            expiry_reminded_3d_at: Date | null;
          }>(
            `SELECT id, remaining_units, expires_at, expiry_reminded_14d_at, expiry_reminded_3d_at
             FROM payment_credit_lots
             WHERE id = $1
             FOR UPDATE SKIP LOCKED`,
            [candidate.lot_id],
          )
        ).rows[0];
        if (!lot || lot.remaining_units <= 0 || lot.expires_at <= now) return;

        const expiryLabel = formatVietnamExpiryDate(lot.expires_at);
        const isWithin3d = lot.expires_at <= in3Days;
        if (isWithin3d && !lot.expiry_reminded_3d_at) {
          await tx.query(
            `UPDATE payment_credit_lots
             SET expiry_reminded_3d_at = $2,
                 expiry_reminded_14d_at = COALESCE(expiry_reminded_14d_at, $2)
             WHERE id = $1`,
            [lot.id, now],
          );
          await deliverNotificationAndEmail(tx, {
            userId: candidate.student_id,
            dedupeKey: `credit_lot:${lot.id}:expiry_3d:${candidate.student_id}`,
            title: 'Buổi học sắp hết hạn trong 3 ngày',
            body: `Gói buổi học khóa "${candidate.course_title}" sẽ hết hạn vào ngày ${expiryLabel}. Hãy đặt lịch học sớm để không bị mất buổi.`,
            templateKey: 'credit.expiry_reminder_3d',
            category: 'billing',
            actionUrl: `/student/hoc-phi?ho-so=${candidate.enrollment_id}`,
            entityType: 'enrollment',
            entityId: candidate.enrollment_id,
            payload: { lot_id: lot.id, expires_at: lot.expires_at.toISOString() },
            now,
          });
          reminded3d += 1;
        } else if (!lot.expiry_reminded_14d_at) {
          await tx.query(
            'UPDATE payment_credit_lots SET expiry_reminded_14d_at = $2 WHERE id = $1',
            [lot.id, now],
          );
          await deliverNotificationAndEmail(tx, {
            userId: candidate.student_id,
            dedupeKey: `credit_lot:${lot.id}:expiry_14d:${candidate.student_id}`,
            title: 'Nhắc hạn sử dụng buổi học (còn 14 ngày)',
            body: `Gói buổi học khóa "${candidate.course_title}" sẽ hết hạn vào ngày ${expiryLabel}.`,
            templateKey: 'credit.expiry_reminder_14d',
            category: 'billing',
            actionUrl: `/student/hoc-phi?ho-so=${candidate.enrollment_id}`,
            entityType: 'enrollment',
            entityId: candidate.enrollment_id,
            payload: { lot_id: lot.id, expires_at: lot.expires_at.toISOString() },
            now,
          });
          reminded14d += 1;
        }
      });
    }

    // 2. Expire past-due lots (allocating consumed/reserved lessons FIFO first; skip paused enrollments)
    const dueEnrollments = (
      await this.db.query<{ enrollment_id: string }>(
        `SELECT DISTINCT l.enrollment_id
         FROM payment_credit_lots l
         JOIN enrollments e ON e.id = l.enrollment_id
         WHERE l.expires_at IS NOT NULL
           AND l.expires_at <= $1
           AND l.remaining_units > 0
           AND e.status <> 'paused'
         LIMIT 100`,
        [now],
      )
    ).rows;

    for (const row of dueEnrollments) {
      if (this.destroyed) break;
      await this.db.transaction(async (tx) => {
        expiredLots += await expirePastDueCreditLotsInTx(tx, row.enrollment_id, now);
      });
    }

    return { reminded14d, reminded3d, expiredLots };
  }
}
