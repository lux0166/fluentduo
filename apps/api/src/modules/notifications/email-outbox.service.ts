import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requireAnyPermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, required } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import {
  EmailOutboxRepository,
  type EmailOutboxRow,
  type OutboxEmailCategory,
  type OutboxStatus,
} from './infrastructure/email-outbox.repository';
import {
  OutboxDeliveryError,
  sendOutboxEmail,
  type OutboxEmailMessage,
  type OutboxSendResult,
} from './notification-email';

export const OUTBOX_BACKOFF_MS = [
  60_000,
  5 * 60_000,
  15 * 60_000,
  60 * 60_000,
  4 * 60 * 60_000,
] as const;

export const OUTBOX_MAX_ATTEMPTS = 5;
const OUTBOX_POLL_INTERVAL_MS = 30_000;
const OUTBOX_BATCH_SIZE = 50;

export const EMAIL_OUTBOX_SENDER = Symbol('EMAIL_OUTBOX_SENDER');
export type OutboxSender = (message: OutboxEmailMessage) => Promise<OutboxSendResult>;

export function computeOutboxBackoffMs(attemptNumber: number): number {
  if (attemptNumber <= 1) return OUTBOX_BACKOFF_MS[0];
  const index = Math.min(attemptNumber - 1, OUTBOX_BACKOFF_MS.length - 1);
  return OUTBOX_BACKOFF_MS[index] ?? OUTBOX_BACKOFF_MS[4];
}

export interface EnqueueEmailInput {
  userId?: string | null | undefined;
  toEmail: string;
  templateKey: string;
  subject: string;
  payload?: Record<string, unknown> | undefined;
  dedupeKey?: string | null | undefined;
  category: OutboxEmailCategory;
  bypassPrefs?: boolean | undefined;
}

export interface EnqueueEmailResult {
  id: string | null;
  enqueued: boolean;
  skippedByPreference: boolean;
}

function safeErrorCode(error: unknown): string {
  if (error instanceof OutboxDeliveryError) return error.safeCode;
  if (error instanceof Error && /^[A-Z0-9_]{2,64}$/.test(error.message)) return error.message;
  return 'EMAIL_DELIVERY_FAILED';
}

function toOutboxView(row: EmailOutboxRow) {
  return {
    id: row.id,
    user_id: row.user_id,
    to_email: row.to_email,
    template_key: row.template_key,
    subject: row.subject,
    status: row.status,
    attempts: row.attempts,
    max_attempts: row.max_attempts,
    next_attempt_at: row.next_attempt_at,
    last_error: row.last_error,
    dedupe_key: row.dedupe_key,
    provider_message_id: row.provider_message_id,
    sent_at: row.sent_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

@Injectable()
export class EmailOutboxService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailOutboxService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private destroyed = false;
  private running = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pagination: Pagination,
    @Inject(EmailOutboxRepository) private readonly repo: EmailOutboxRepository,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
    @Optional() @Inject(EMAIL_OUTBOX_SENDER) private readonly customSender?: OutboxSender,
  ) {}

  onModuleInit(): void {
    if (this.destroyed || this.config?.env.NODE_ENV === 'test') return;
    if (this.config && this.config.env.SIGNUP_EMAIL_TRANSPORT === 'disabled') return;
    this.timer = setInterval(() => {
      void this.tick();
    }, OUTBOX_POLL_INTERVAL_MS);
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
      await this.processBatch();
    } catch {
      this.logger.warn('Email outbox batch skipped or deferred');
    } finally {
      this.running = false;
    }
  }

  async enqueue(sql: SqlClient, input: EnqueueEmailInput): Promise<EnqueueEmailResult> {
    const bypass = input.bypassPrefs ?? false;
    if (!bypass && input.userId) {
      const enabled = await this.repo.isCategoryEnabled(sql, input.userId, input.category);
      if (!enabled) {
        return { id: null, enqueued: false, skippedByPreference: true };
      }
    }
    const result = await this.repo.enqueue(sql, {
      userId: input.userId ?? null,
      toEmail: input.toEmail,
      templateKey: input.templateKey,
      subject: input.subject,
      payload: input.payload,
      dedupeKey: input.dedupeKey ?? null,
      maxAttempts: OUTBOX_MAX_ATTEMPTS,
      now: this.clock.now(),
    });
    return { id: result.id, enqueued: result.inserted, skippedByPreference: false };
  }

  private resolveSender(): OutboxSender | null {
    if (this.customSender) return this.customSender;
    const env = this.config?.env;
    if (env && env.SIGNUP_EMAIL_TRANSPORT !== 'disabled') {
      return (msg) => sendOutboxEmail(env, msg);
    }
    return null;
  }

  private async deliverClaimedRows(
    claimedRows: EmailOutboxRow[],
    sender: OutboxSender,
  ): Promise<{ claimed: number; sent: number; failed: number; deadLettered: number }> {
    if (claimedRows.length === 0) {
      return { claimed: 0, sent: 0, failed: 0, deadLettered: 0 };
    }

    let sent = 0;
    let failed = 0;
    let deadLettered = 0;

    for (const row of claimedRows) {
      if (this.destroyed) break;
      const attemptNow = this.clock.now();
      try {
        const res = await sender({
          outboxId: row.id,
          dedupeKey: row.dedupe_key,
          to: row.to_email,
          templateKey: row.template_key,
          subject: row.subject,
          payload: row.payload_jsonb ?? {},
        });
        await this.db.transaction((tx) =>
          this.repo.markSent(tx, row.id, res.providerMessageId, attemptNow),
        );
        sent++;
      } catch (error) {
        const nextAttempts = row.attempts + 1;
        const isDeadLetter = nextAttempts >= row.max_attempts;
        const nextStatus: 'failed' | 'dead_letter' = isDeadLetter ? 'dead_letter' : 'failed';
        const nextAttemptAt = isDeadLetter
          ? attemptNow
          : new Date(attemptNow.getTime() + computeOutboxBackoffMs(nextAttempts));
        const lastError = safeErrorCode(error);
        await this.db.transaction((tx) =>
          this.repo.markFailed(tx, row.id, {
            attempts: nextAttempts,
            status: nextStatus,
            nextAttemptAt,
            lastError,
            now: attemptNow,
          }),
        );
        if (isDeadLetter) {
          deadLettered++;
        } else {
          failed++;
        }
      }
    }

    return { claimed: claimedRows.length, sent, failed, deadLettered };
  }

  async processById(
    id: string,
  ): Promise<{ claimed: number; sent: number; failed: number; deadLettered: number }> {
    if (this.destroyed) {
      return { claimed: 0, sent: 0, failed: 0, deadLettered: 0 };
    }
    const sender = this.resolveSender();
    if (!sender) {
      return { claimed: 0, sent: 0, failed: 0, deadLettered: 0 };
    }
    const now = this.clock.now();
    const row = await this.db.transaction((tx) => this.repo.claimById(tx, id, now));
    return this.deliverClaimedRows(row ? [row] : [], sender);
  }

  async processBatch(
    limit = OUTBOX_BATCH_SIZE,
  ): Promise<{ claimed: number; sent: number; failed: number; deadLettered: number }> {
    if (this.destroyed) {
      return { claimed: 0, sent: 0, failed: 0, deadLettered: 0 };
    }
    const sender = this.resolveSender();
    if (!sender) {
      return { claimed: 0, sent: 0, failed: 0, deadLettered: 0 };
    }
    const now = this.clock.now();
    const claimedRows = await this.db.transaction((tx) => this.repo.claimBatch(tx, now, limit));
    return this.deliverClaimedRows(claimedRows, sender);
  }

  async listAdmin(
    actor: Actor,
    input: { status?: OutboxStatus | undefined; limit: number; cursor?: string | undefined },
  ) {
    requireAnyPermission(actor, 'audit.view', 'users.manage');
    const scope = `admin-email-outbox:${input.status ?? 'all'}`;
    const cursor = this.pagination.read(input.cursor, scope);
    const rows = await this.repo.list(this.db, {
      status: input.status,
      limit: input.limit + 1,
      cursorCreatedAt: cursor?.created_at ?? null,
      cursorId: cursor?.id ?? null,
    });
    const paged = this.pagination.page(rows, input.limit, scope);
    return {
      items: paged.items.map(toOutboxView),
      next_cursor: paged.next_cursor,
    };
  }

  async retryAdmin(actor: Actor, id: string) {
    requireAnyPermission(actor, 'audit.view', 'users.manage');
    return this.db.transaction(async (tx) => {
      const existing = required(await this.repo.findById(tx, id, true));
      if (existing.status !== 'failed' && existing.status !== 'dead_letter') {
        throw new AppError(409, 'INVALID_STATE');
      }
      const now = this.clock.now();
      const updated = required(await this.repo.retry(tx, id, now));
      await appendAudit(tx, actor, 'email_outbox.retried', 'email_outbox', id, {
        previous_status: existing.status,
        status: updated.status,
      });
      return toOutboxView(updated);
    });
  }
}
