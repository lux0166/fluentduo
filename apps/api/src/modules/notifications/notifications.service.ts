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
import {
  EmailOutboxRepository,
  enqueueEmailOutboxRow,
  isEmailCategoryEnabled,
} from './infrastructure/email-outbox.repository';
import { EmailOutboxService } from './email-outbox.service';
import {
  buildEveningStudyReminderEmail,
  EVENING_REMINDER_MIN_VN_HOUR,
  evaluateEveningStudyReminderEligibility,
  getVietnamDateAndHour,
  getVietnamDayUtcBounds,
} from './evening-study-reminder.policy';
import { NotificationsRepository } from './infrastructure/notifications.repository';
import { WebPushService } from './web-push.service';

const DELIVERY_BATCH_SIZE = 100;
const DELIVERY_INTERVAL_MS = 60_000;

function resolveRoleScopedActionUrl(actor: Actor, actionUrl: string | null): string | null {
  if (!actionUrl) return null;
  if (
    actionUrl.startsWith('/student/') ||
    actionUrl.startsWith('/teacher/') ||
    actionUrl.startsWith('/admin/')
  ) {
    return actionUrl;
  }
  const isStudent = actor.roles.includes('student');
  const isTeacher = actor.roles.includes('teacher');
  const isAdmin = actor.roles.includes('admin');
  if (actionUrl.startsWith('/lich-hoc/')) {
    const lessonId = actionUrl.slice('/lich-hoc/'.length);
    if (isStudent) return `/student/lich-hoc/${lessonId}`;
    if (isTeacher) return `/teacher/buoi-hoc/${lessonId}`;
    if (isAdmin) return `/admin/buoi-hoc/${lessonId}`;
  }
  if (actionUrl.startsWith('/bai-tap')) {
    if (isStudent) return `/student${actionUrl}`;
    if (isTeacher) return '/teacher/bai-tap';
    if (isAdmin) return `/admin${actionUrl}`;
  }
  if (actionUrl.startsWith('/tin-nhan')) {
    if (isStudent) return `/student${actionUrl}`;
    if (isTeacher) return `/teacher${actionUrl}`;
  }
  if (actionUrl.startsWith('/ho-tro')) {
    if (isStudent) return `/student${actionUrl}`;
    if (isTeacher) return `/teacher${actionUrl}`;
    if (isAdmin) return '/admin/ho-tro';
  }
  if (actionUrl === '/thong-bao') {
    if (isStudent) return '/student/thong-bao';
    if (isTeacher) return '/teacher/thong-bao';
    if (isAdmin) return '/admin/thong-bao';
  }
  return actionUrl;
}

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
    @Optional() @Inject(WebPushService) private readonly webPush?: WebPushService,
    @Optional() @Inject(EmailOutboxService) private readonly emailOutbox?: EmailOutboxService,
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
      if (typeof this.repo.listEveningStudyReminderCandidates === 'function') {
        await this.dispatchConditionalEveningStudyReminders();
      }
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown';
      this.logger.error(`Notification delivery failed: ${reason}`);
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
    return {
      ...page,
      items: page.items.map((item) => ({
        ...item,
        action_url: resolveRoleScopedActionUrl(actor, item.action_url ?? null),
      })),
      ...(unread !== undefined && { unread_count: unread }),
    };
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
    const enqueuedOutboxIds: string[] = [];
    const deliveredEvents: Array<{
      id: string;
      user_id: string;
      lesson_id: string | null;
      title: string;
      body: string;
      action_url: string | null;
      entity_type: string | null;
      entity_id: string | null;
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
        lesson_id: string | null;
        dedupe_key: string;
        title: string;
        body: string;
        action_url: string | null;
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
            body: claimed.body,
            action_url: claimed.action_url ?? null,
            entity_type: claimed.entity_type ?? null,
            entity_id: claimed.entity_id ?? null,
          });
          if (claimed.dedupe_key.includes(':reminder:')) {
            deliveredReminders.push({
              id: claimed.id,
              user_id: claimed.user_id,
              lesson_id: claimed.lesson_id,
              dedupe_key: claimed.dedupe_key,
              title: claimed.title,
              body: claimed.body,
              action_url: claimed.action_url ?? null,
            });
          }
        }
      }
      if (deliveredReminders.length > 0) {
        const emailsByUserId = await this.repo.recipientEmails(
          tx,
          deliveredReminders.map((item) => item.user_id),
        );
        const prefCache = new Map<string, boolean>();
        for (const item of deliveredReminders) {
          const to = emailsByUserId.get(item.user_id);
          if (!to) continue;
          let bookingEnabled = prefCache.get(item.user_id);
          if (bookingEnabled === undefined) {
            bookingEnabled = await isEmailCategoryEnabled(tx, item.user_id, 'booking');
            prefCache.set(item.user_id, bookingEnabled);
          }
          if (!bookingEnabled) continue;
          const queued = await enqueueEmailOutboxRow(tx, {
            userId: item.user_id,
            toEmail: to,
            templateKey: 'lesson.reminder',
            subject: item.title,
            payload: {
              title: item.title,
              body: item.body,
              ...(item.lesson_id ? { lesson_id: item.lesson_id } : {}),
              ...(item.action_url ? { action_url: item.action_url } : {}),
            },
            dedupeKey: item.dedupe_key,
            now,
          });
          if (queued.id && queued.inserted) {
            enqueuedOutboxIds.push(queued.id);
          }
        }
      }
      return { delivered, cancelled };
    });
    if (deliveredEvents.length > 0) {
      for (const item of deliveredEvents) {
        if (this.realtime) {
          await this.realtime.publishAfterCommit(item.user_id, 'notification.created', {
            notification_id: item.id,
            lesson_id: item.lesson_id,
            title: item.title,
            body: item.body.slice(0, 240),
            action_url: item.action_url,
            entity_type: item.entity_type,
            entity_id: item.entity_id,
          });
        }
        if (this.webPush?.isConfigured()) {
          await this.webPush
            .sendToUser(item.user_id, {
              title: item.title,
              body: item.body,
              url: item.action_url ?? undefined,
              tag: item.id,
            })
            .catch(() => undefined);
        }
      }
    }
    if (emailEnv && enqueuedOutboxIds.length > 0) {
      const dispatcher =
        this.emailOutbox ??
        new EmailOutboxService(this.db, this.clock, this.pagination, this.outboxRepo, this.config);
      for (const outboxId of enqueuedOutboxIds) {
        await dispatcher.processById(outboxId).catch(() => undefined);
      }
    }
    return summary;
  }

  async dispatchConditionalEveningStudyReminders(nowOverride?: Date): Promise<{
    checked: number;
    eligible: number;
    queued: number;
    skipped_before_19h: boolean;
  }> {
    const now = nowOverride ?? this.clock.now();
    const { dateKey: todayDateKey, hour: vnHour } = getVietnamDateAndHour(now);
    if (vnHour < EVENING_REMINDER_MIN_VN_HOUR) {
      return { checked: 0, eligible: 0, queued: 0, skipped_before_19h: true };
    }

    const { dayStartIso, dayEndExclusiveIso } = getVietnamDayUtcBounds(todayDateKey);
    const outbox =
      this.emailOutbox ??
      new EmailOutboxService(this.db, this.clock, this.pagination, this.outboxRepo, this.config);

    const enqueuedOutboxIds: string[] = [];
    const summary = await this.db.transaction(async (tx) => {
      const candidates = await this.repo.listEveningStudyReminderCandidates(
        tx,
        todayDateKey,
        dayStartIso,
        dayEndExclusiveIso,
        DELIVERY_BATCH_SIZE,
      );
      let eligible = 0;
      let queued = 0;

      for (const candidate of candidates) {
        const verdict = evaluateEveningStudyReminderEligibility({
          now,
          eveningReminderEnabled: candidate.evening_reminder_enabled,
          lastEveningReminderDate: candidate.last_evening_reminder_date,
          todayActivityCount: candidate.today_activity_count,
          hasEmail: Boolean(candidate.email && candidate.email.trim()),
        });
        if (!verdict.eligible) {
          continue;
        }
        eligible += 1;

        const claimed = await this.repo.markEveningReminderSent(
          tx,
          candidate.user_id,
          todayDateKey,
        );
        if (!claimed) {
          continue;
        }

        const emailContent = buildEveningStudyReminderEmail({
          userId: candidate.user_id,
          displayName: candidate.display_name,
          dailyStudyMinutes: candidate.daily_study_minutes,
          todayDateKey,
        });
        const result = await outbox.enqueue(tx, {
          userId: candidate.user_id,
          toEmail: candidate.email,
          templateKey: 'study.evening_reminder',
          subject: emailContent.subject,
          payload: {
            title: emailContent.title,
            body: emailContent.body,
            action_url: emailContent.actionUrl,
            daily_study_minutes: candidate.daily_study_minutes,
            date: todayDateKey,
          },
          dedupeKey: emailContent.dedupeKey,
          category: 'learning',
        });
        if (result.enqueued) {
          queued += 1;
          if (result.id) {
            enqueuedOutboxIds.push(result.id);
          }
        }
      }

      return {
        checked: candidates.length,
        eligible,
        queued,
        skipped_before_19h: false,
      };
    });

    if (
      this.config &&
      this.config.env.SIGNUP_EMAIL_TRANSPORT !== 'disabled' &&
      enqueuedOutboxIds.length > 0
    ) {
      for (const outboxId of enqueuedOutboxIds) {
        await outbox.processById(outboxId).catch(() => undefined);
      }
    }

    return summary;
  }
}
