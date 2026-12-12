import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import { appendAudit } from '../audit/audit.public';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import { EmailOutboxService } from '../notifications/email-outbox.service';
import { enqueueEmailOutboxRow } from '../notifications/infrastructure/email-outbox.repository';
import {
  deliverAdminNotification,
  deliverNotification,
  formatLessonTimeForTimezone,
  formatVietnamLessonTime,
  recipientTimezone,
} from '../notifications/notifications.public';

const OVERDUE_POLL_INTERVAL_MS = 15 * 60 * 1000;
const OVERDUE_REMIND_AFTER_MS = 2 * 60 * 60 * 1000;
const OVERDUE_ESCALATE_AFTER_MS = 24 * 60 * 60 * 1000;
const OVERDUE_BATCH_SIZE = 50;

interface OverdueReminderCandidate {
  id: string;
  teacher_id: string;
  starts_at: Date;
  ends_at: Date;
  teacher_email: string;
  student_name: string;
}

interface OverdueEscalationCandidate {
  id: string;
  starts_at: Date;
  teacher_name: string;
  student_name: string;
}

@Injectable()
export class OverdueLessonEscalationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OverdueLessonEscalationService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private destroyed = false;
  private running = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
    @Optional() @Inject(EmailOutboxService) private readonly outbox?: EmailOutboxService,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
  ) {}

  onModuleInit(): void {
    if (this.destroyed || this.config?.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      void this.tick();
    }, OVERDUE_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private async tick(): Promise<void> {
    if (this.destroyed || this.running) return;
    this.running = true;
    try {
      await this.runSweep();
    } catch {
      this.logger.warn('Overdue lesson escalation sweep skipped or deferred');
    } finally {
      this.running = false;
    }
  }

  async runSweep(): Promise<{ reminded: number; escalated: number }> {
    if (this.destroyed) return { reminded: 0, escalated: 0 };
    let reminded = 0;
    let escalated = 0;

    for (;;) {
      if (this.destroyed) break;
      const count = await this.remindBatch();
      reminded += count;
      if (count < OVERDUE_BATCH_SIZE) break;
    }

    for (;;) {
      if (this.destroyed) break;
      const count = await this.escalateBatch();
      escalated += count;
      if (count < OVERDUE_BATCH_SIZE) break;
    }

    return { reminded, escalated };
  }

  private async remindBatch(): Promise<number> {
    const now = this.clock.now();
    const policy = await this.platformSettings?.getOverduePolicy();
    const reminderHours = policy?.reminderHours ?? 2;
    const remindMs = policy ? reminderHours * 60 * 60 * 1000 : OVERDUE_REMIND_AFTER_MS;
    const cutoff = new Date(now.getTime() - remindMs);
    return this.db.transaction(async (tx) => {
      const candidates = (
        await tx.query<OverdueReminderCandidate>(
          `SELECT ld.id, ld.teacher_id, ld.starts_at, ld.ends_at,
                  t.email AS teacher_email, s.display_name AS student_name
           FROM lessons l
           JOIN lesson_details ld ON ld.id = l.id
           JOIN users t ON t.id = ld.teacher_id
           JOIN users s ON s.id = ld.student_id
           WHERE l.status = 'scheduled'
             AND l.overdue_reminded_at IS NULL
             AND ld.ends_at <= $1
           ORDER BY ld.ends_at ASC, ld.id ASC
           LIMIT $2
           FOR UPDATE OF l SKIP LOCKED`,
          [cutoff, OVERDUE_BATCH_SIZE],
        )
      ).rows;

      let count = 0;
      for (const row of candidates) {
        const claimed = await tx.query(
          `UPDATE lessons
           SET overdue_reminded_at = $2
           WHERE id = $1 AND status = 'scheduled' AND overdue_reminded_at IS NULL`,
          [row.id, now],
        );
        if (claimed.rowCount !== 1) continue;

        const teacherTz = await recipientTimezone(tx, row.teacher_id, 'teacher');
        const lessonTime = formatLessonTimeForTimezone(row.starts_at, teacherTz);
        const title = 'Nhắc nhở chốt điểm danh buổi học quá hạn';
        const body = `Buổi học lúc ${lessonTime} với học viên ${row.student_name} đã kết thúc hơn ${reminderHours} giờ nhưng chưa được chốt trạng thái.`;
        const dedupeKey = `lesson:${row.id}:overdue_reminder:${row.teacher_id}`;

        await deliverNotification(tx, {
          userId: row.teacher_id,
          lessonId: row.id,
          dedupeKey,
          title,
          body,
          actionUrl: `/teacher/buoi-hoc/${row.id}`,
          entityType: 'lesson',
          entityId: row.id,
          now,
        });

        const emailPayload = {
          title,
          body,
          lesson_id: row.id,
          action_url: `/teacher/buoi-hoc/${row.id}`,
          starts_at: row.starts_at.toISOString(),
          ends_at: row.ends_at.toISOString(),
        };
        if (this.outbox) {
          await this.outbox.enqueue(tx, {
            userId: row.teacher_id,
            toEmail: row.teacher_email,
            templateKey: 'lesson.overdue_reminder',
            subject: title,
            payload: emailPayload,
            dedupeKey: `email:${dedupeKey}`,
            category: 'booking',
          });
        } else {
          await enqueueEmailOutboxRow(tx, {
            userId: row.teacher_id,
            toEmail: row.teacher_email,
            templateKey: 'lesson.overdue_reminder',
            subject: title,
            payload: emailPayload,
            dedupeKey: `email:${dedupeKey}`,
            now,
          });
        }
        count += 1;
      }
      return count;
    });
  }

  private async escalateBatch(): Promise<number> {
    const now = this.clock.now();
    const policy = await this.platformSettings?.getOverduePolicy();
    const escalationHours = policy?.escalationHours ?? 24;
    const escalateMs = policy ? escalationHours * 60 * 60 * 1000 : OVERDUE_ESCALATE_AFTER_MS;
    const cutoff = new Date(now.getTime() - escalateMs);
    return this.db.transaction(async (tx) => {
      const candidates = (
        await tx.query<OverdueEscalationCandidate>(
          `SELECT ld.id, ld.starts_at,
                  t.display_name AS teacher_name, s.display_name AS student_name
           FROM lessons l
           JOIN lesson_details ld ON ld.id = l.id
           JOIN users t ON t.id = ld.teacher_id
           JOIN users s ON s.id = ld.student_id
           WHERE l.status = 'scheduled'
             AND l.overdue_escalated_at IS NULL
             AND ld.ends_at <= $1
           ORDER BY ld.ends_at ASC, ld.id ASC
           LIMIT $2
           FOR UPDATE OF l SKIP LOCKED`,
          [cutoff, OVERDUE_BATCH_SIZE],
        )
      ).rows;

      let count = 0;
      for (const row of candidates) {
        const claimed = await tx.query(
          `UPDATE lessons
           SET overdue_escalated_at = $2
           WHERE id = $1 AND status = 'scheduled' AND overdue_escalated_at IS NULL`,
          [row.id, now],
        );
        if (claimed.rowCount !== 1) continue;

        const lessonTime = formatVietnamLessonTime(row.starts_at);
        await deliverAdminNotification(tx, {
          lessonId: row.id,
          dedupePrefix: `lesson:${row.id}:overdue_escalated`,
          title: 'Cảnh báo buổi học quá hạn chưa chốt điểm danh',
          body: `Buổi học lúc ${lessonTime} của giáo viên ${row.teacher_name} và học viên ${row.student_name} đã quá giờ kết thúc hơn ${escalationHours} giờ nhưng chưa được hoàn tất.`,
          now,
          permissions: ['scheduling.view', 'scheduling.manage'],
          actionUrl: `/admin/buoi-hoc/${row.id}`,
          entityType: 'lesson',
          entityId: row.id,
        });
        await appendAudit(tx, null, 'lesson.overdue_escalated', 'lesson', row.id, {
          status: 'scheduled',
        });
        count += 1;
      }
      return count;
    });
  }
}
