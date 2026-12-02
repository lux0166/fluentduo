import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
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

@Injectable()
export class WebPushService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
    @Optional() @Inject(Clock) private readonly clock: Clock = new Clock(),
  ) {}

  isConfigured(): boolean {
    return Boolean(this.config?.env.VAPID_PUBLIC_KEY && this.config?.env.VAPID_PRIVATE_KEY);
  }

  getPublicKey(): string | null {
    return this.config?.env.VAPID_PUBLIC_KEY ?? null;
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
