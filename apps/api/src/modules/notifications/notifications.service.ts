import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { Clock } from '../../shared/clock/clock';
import { AppError } from '../../shared/errors/app-error';
import { NotificationsRepository } from './infrastructure/notifications.repository';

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
  async deliverDue(): Promise<{ delivered: number; cancelled: number }> {
    return this.db.transaction(async (tx) => {
      const now = this.clock.now();
      const candidates = await this.repo.candidates(tx, now, DELIVERY_BATCH_SIZE);
      candidates.sort(
        (left, right) =>
          (left.lesson_id ?? '').localeCompare(right.lesson_id ?? '') ||
          left.id.localeCompare(right.id),
      );
      let delivered = 0;
      let cancelled = 0;
      for (const candidate of candidates) {
        // Lesson is locked before its notification, matching cancellation's lock order.
        const lesson = candidate.lesson_id
          ? await this.repo.lockLesson(tx, candidate.lesson_id)
          : null;
        if (candidate.lesson_id && !lesson) continue;
        const claimed = await this.repo.claim(tx, candidate.id, now);
        if (!claimed) continue;
        const isSpaced24h = claimed.dedupe_key.includes(':spaced_24h:');
        const isLowFitAlert = claimed.dedupe_key.includes(':low_fit_alert:');
        const shouldCancel = isSpaced24h
          ? !lesson ||
            lesson.status !== 'completed' ||
            lesson.enrollment_status === 'paused' ||
            lesson.enrollment_status === 'closed'
          : isLowFitAlert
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
        }
      }
      return { delivered, cancelled };
    });
  }
}
