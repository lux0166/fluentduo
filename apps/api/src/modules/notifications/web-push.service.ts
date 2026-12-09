import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import webpush from 'web-push';
import type { Actor } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import { AppError } from '../../shared/errors/app-error';

export interface PushSubscriptionItem {
  id: string;
  endpoint: string;
  created_at: string;
}

export interface StoredPushSubscription {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface WebPushPayload {
  title: string;
  body: string;
  url?: string | undefined;
  tag?: string | undefined;
}

export type WebPushSender = (
  subscription: StoredPushSubscription,
  payloadJson: string,
) => Promise<void>;

export const WEB_PUSH_SENDER = Symbol('WEB_PUSH_SENDER');

@Injectable()
export class WebPushService {
  private readonly logger = new Logger(WebPushService.name);
  private vapidInitialized = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
    @Optional() @Inject(Clock) private readonly clock: Clock = new Clock(),
    @Optional() @Inject(WEB_PUSH_SENDER) private readonly customSender?: WebPushSender,
  ) {}

  isConfigured(): boolean {
    if (this.customSender) return true;
    return Boolean(
      this.config?.env.VAPID_PUBLIC_KEY &&
      this.config?.env.VAPID_PRIVATE_KEY &&
      this.config?.env.VAPID_SUBJECT,
    );
  }

  getPublicKey(): string | null {
    return this.config?.env.VAPID_PUBLIC_KEY ?? null;
  }

  private ensureVapidConfigured(): boolean {
    if (this.customSender) return true;
    const publicKey = this.config?.env.VAPID_PUBLIC_KEY;
    const privateKey = this.config?.env.VAPID_PRIVATE_KEY;
    const subject = this.config?.env.VAPID_SUBJECT;
    if (!publicKey || !privateKey || !subject) return false;
    if (!this.vapidInitialized) {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      this.vapidInitialized = true;
    }
    return true;
  }

  async sendToUser(
    userId: string,
    payload: WebPushPayload,
  ): Promise<{ attempted: number; delivered: number; pruned: number }> {
    if (!userId || !this.ensureVapidConfigured()) {
      return { attempted: 0, delivered: 0, pruned: 0 };
    }

    const { rows } = await this.db.query<StoredPushSubscription>(
      `SELECT id, endpoint, p256dh, auth
       FROM web_push_subscriptions
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [userId],
    );
    if (rows.length === 0) {
      return { attempted: 0, delivered: 0, pruned: 0 };
    }

    const bodyJson = JSON.stringify({
      title: payload.title,
      body: payload.body,
      url: payload.url ?? '/',
      tag: payload.tag ?? undefined,
    });

    let delivered = 0;
    let pruned = 0;
    for (const sub of rows) {
      try {
        if (this.customSender) {
          await this.customSender(sub, bodyJson);
        } else {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: {
                p256dh: sub.p256dh,
                auth: sub.auth,
              },
            },
            bodyJson,
            { TTL: 900 },
          );
        }
        delivered += 1;
      } catch (error) {
        const statusCode =
          error && typeof error === 'object' && 'statusCode' in error
            ? Number((error as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          await this.db
            .query(`DELETE FROM web_push_subscriptions WHERE id = $1`, [sub.id])
            .catch(() => undefined);
          pruned += 1;
          this.logger.warn(
            `Pruned expired Web Push subscription id=${sub.id} status=${statusCode}`,
          );
        } else {
          this.logger.warn(
            `Web Push send failed for subscription id=${sub.id} status=${statusCode || 'unknown'}`,
          );
        }
      }
    }

    return { attempted: rows.length, delivered, pruned };
  }

  async list(actor: Actor): Promise<{
    vapid_public_key: string | null;
    items: PushSubscriptionItem[];
  }> {
    const { rows } = await this.db.query<PushSubscriptionItem>(
      `SELECT id,
              endpoint,
              to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
       FROM web_push_subscriptions
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 50`,
      [actor.id],
    );
    return {
      vapid_public_key: this.getPublicKey(),
      items: rows,
    };
  }

  async subscribe(
    actor: Actor,
    input: { endpoint: string; p256dh: string; auth: string },
  ): Promise<PushSubscriptionItem> {
    const { rows } = await this.db.query<PushSubscriptionItem>(
      `INSERT INTO web_push_subscriptions (id, user_id, endpoint, p256dh, auth, created_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (endpoint) DO UPDATE
       SET user_id = EXCLUDED.user_id,
           p256dh = EXCLUDED.p256dh,
           auth = EXCLUDED.auth
       RETURNING id,
                 endpoint,
                 to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`,
      [randomUUID(), actor.id, input.endpoint, input.p256dh, input.auth, this.clock.now()],
    );
    const created = rows[0];
    if (!created) throw new AppError(500, 'INTERNAL_ERROR');
    return created;
  }

  async unsubscribe(actor: Actor, subscriptionId: string): Promise<void> {
    const res = await this.db.query(
      `DELETE FROM web_push_subscriptions WHERE id = $1 AND user_id = $2`,
      [subscriptionId, actor.id],
    );
    if (res.rowCount !== 1) {
      throw new AppError(404, 'NOT_FOUND');
    }
  }
}
