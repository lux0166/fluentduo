import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { Clock } from '../../shared/clock/clock';
import { AppError, checkVersion } from '../../shared/errors/app-error';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
import { appendAudit } from '../audit/audit.public';
import { EmailOutboxRepository } from './infrastructure/email-outbox.repository';
import { NotificationsRepository } from './infrastructure/notifications.repository';
import { deliverNotificationEmail } from './notification-email';
import type { NotificationEmailMessage } from './notification-email';

const DELIVERY_BATCH_SIZE = 100;
const DELIVERY_INTERVAL_MS = 60_000;
@Injectable()
export class NotificationsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(NotificationsService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(NotificationsRepository) private readonly repo: NotificationsRepository,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
    @Optional()
    @Inject(EmailOutboxRepository)
    private readonly outboxRepo: EmailOutboxRepository = new EmailOutboxRepository(),
    @Optional() @Inject(RealtimeBusService) private readonly realtime?: RealtimeBusService,
  ) {}
  onModuleInit(): void {
    this.timer = setInterval(() => {
      void this.tick();
    }, DELIVERY_INTERVAL_MS);
    this.timer.unref();
  }
  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }
  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.deliverDue();
    } catch {
      this.logger.error('Notification delivery failed');
    } finally {
      this.running = false;
    }
  }
  async list(
    actor: Actor,
    input: { limit: number; cursor?: string | undefined },
    includeUnread = false,
  ) {
    const scope = `notifications:${actor.id}`;
    const cursor = this.pagination.read(input.cursor, scope);
    const [rows, unread] = await Promise.all([
      this.repo.list(this.db, actor.id, input.limit + 1, cursor),
      includeUnread ? this.repo.countUnread(this.db, actor.id) : undefined,
    ]);
    const page = this.pagination.page(rows, input.limit, scope);
    return { ...page, ...(unread !== undefined && { unread_count: unread }) };
  }
  async read(actor: Actor, id: string): Promise<void> {
    if (!(await this.repo.markRead(this.db, actor.id, id, this.clock.now())))
      throw new AppError(404, 'NOT_FOUND');
  }
  async readAll(actor: Actor): Promise<{ updated_count: number }> {
    const updatedCount = await this.repo.markAllRead(this.db, actor.id, this.clock.now());
    return { updated_count: updatedCount };
  }
  async getPreferences(actor: Actor) {
    const row = await this.outboxRepo.getPreferences(this.db, actor.id);
    if (!row) {
      return {
        user_id: actor.id,
        email_booking_enabled: true,
        email_billing_enabled: true,
        email_learning_enabled: true,
        email_marketing_enabled: false,
        version: 1,
        updated_at: null,
      };
    }
    return row;
  }
  async updatePreferences(
    actor: Actor,
    input: {
      email_booking_enabled?: boolean | undefined;
      email_billing_enabled?: boolean | undefined;
      email_learning_enabled?: boolean | undefined;
      email_marketing_enabled?: boolean | undefined;
      version: number;
    },
  ) {
    return this.db.transaction(async (tx) => {
      const now = this.clock.now();
      const current = await this.outboxRepo.ensureAndLockPreferences(tx, actor.id, now);
      checkVersion(current.version, input.version);
      const updated = await this.outboxRepo.updatePreferences(
        tx,
        actor.id,
        {
          email_booking_enabled: input.email_booking_enabled ?? current.email_booking_enabled,
          email_billing_enabled: input.email_billing_enabled ?? current.email_billing_enabled,
          email_learning_enabled: input.email_learning_enabled ?? current.email_learning_enabled,
          email_marketing_enabled: input.email_marketing_enabled ?? current.email_marketing_enabled,
        },
        now,
      );
      await appendAudit(
        tx,
        actor,
        'notification_preferences.updated',
        'notification_preferences',
        actor.id,
        {
          previous_version: current.version,
          version: updated.version,
        },
      );
      return updated;
    });
  }
  async deliverDue(): Promise<{ delivered: number; cancelled: number }> {
    const emailEnv =
      this.config && this.config.env.SIGNUP_EMAIL_TRANSPORT !== 'disabled' ? this.config.env : null;
    const outboundEmails: NotificationEmailMessage[] = [];
    const deliveredEvents: Array<{
      id: string;
      user_id: string;
      lesson_id: string | null;
      title: string;
    }> = [];
    const summary = await this.db.transaction(async (tx) => {
      const now = this.clock.now();
      const vnToday = new Date(now.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
      if (typeof this.repo.enqueueDueReassessmentReminders === 'function') {
        await this.repo.enqueueDueReassessmentReminders(tx, vnToday, now);
      }
      const candidates = await this.repo.candidates(tx, now, DELIVERY_BATCH_SIZE);
      candidates.sort(
        (left, right) =>
          (left.lesson_id ?? '').localeCompare(right.lesson_id ?? '') ||
          left.id.localeCompare(right.id),
      );
      let delivered = 0;
      let cancelled = 0;
      const deliveredReminders: Array<{
        id: string;
        user_id: string;
        dedupe_key: string;
        title: string;
        body: string;
      }> = [];
      for (const candidate of candidates) {
        // Lesson is locked before its notification, matching cancellation's lock order.
        const lesson = candidate.lesson_id
          ? await this.repo.lockLesson(tx, candidate.lesson_id)
          : null;
        if (candidate.lesson_id && !lesson) continue;
        const claimed = await this.repo.claim(tx, candidate.id, now);
        if (!claimed) continue;
        const isSpaced24h = claimed.dedupe_key.includes(':spaced_24h:');
        const isQualityAlert =
          claimed.dedupe_key.includes(':low_fit_alert:') ||
          claimed.dedupe_key.includes(':low_quality_alert:');
        const shouldCancel = isSpaced24h
          ? !lesson ||
            lesson.status !== 'completed' ||
            lesson.enrollment_status === 'paused' ||
            lesson.enrollment_status === 'closed'
          : isQualityAlert
            ? false
            : Boolean(
                lesson &&
                (lesson.status !== 'scheduled' || lesson.starts_at.getTime() <= now.getTime()),
              );
        if (shouldCancel) {
          await this.repo.cancel(tx, claimed.id);
          cancelled++;
        } else {
          await this.repo.deliver(tx, claimed.id, now);
          delivered++;
          deliveredEvents.push({
            id: claimed.id,
            user_id: claimed.user_id,
            lesson_id: claimed.lesson_id,
            title: claimed.title,
          });
          if (emailEnv && claimed.dedupe_key.includes(':reminder:')) {
            deliveredReminders.push({
              id: claimed.id,
              user_id: claimed.user_id,
              dedupe_key: claimed.dedupe_key,
              title: claimed.title,
              body: claimed.body,
            });
          }
        }
      }
      if (emailEnv && deliveredReminders.length > 0) {
        const emailsByUserId = await this.repo.recipientEmails(
          tx,
          deliveredReminders.map((item) => item.user_id),
        );
        for (const item of deliveredReminders) {
          const to = emailsByUserId.get(item.user_id);
          if (!to) continue;
          outboundEmails.push({
            notificationId: item.id,
            dedupeKey: item.dedupe_key,
            to,
            subject: item.title,
            text: item.body,
          });
        }
      }
      return { delivered, cancelled };
    });
    if (this.realtime && deliveredEvents.length > 0) {
      for (const item of deliveredEvents) {
        await this.realtime.publishAfterCommit(item.user_id, 'notification.created', {
          notification_id: item.id,
          lesson_id: item.lesson_id,
          title: item.title,
        });
      }
    }
    if (emailEnv && outboundEmails.length > 0) {
      for (const message of outboundEmails) {
        await deliverNotificationEmail(emailEnv, message);
      }
    }
    return summary;
  }
}
