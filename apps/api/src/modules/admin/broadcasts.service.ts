import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requirePermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import type { SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
import { appendAudit } from '../audit/audit.public';
import { OUTBOX_MAX_ATTEMPTS } from '../notifications/email-outbox.service';
import type {
  BroadcastAudience,
  BroadcastListQuery,
  BroadcastOutput,
  CreateBroadcastInput,
} from './broadcasts.contract';

interface RecipientRow {
  id: string;
  email: string;
}

interface BroadcastRow extends BroadcastOutput {
  created_at: string;
}

const BROADCAST_COLUMNS = `
  b.id,
  b.target_audience,
  b.title,
  b.body,
  b.send_email,
  b.recipient_count,
  b.created_by,
  u.display_name AS created_by_name,
  to_char(b.sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS sent_at,
  to_char(b.sent_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
`;

@Injectable()
export class BroadcastsService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pages: Pagination,
    @Optional() @Inject(RealtimeBusService) private readonly realtime?: RealtimeBusService,
  ) {}

  private async findRecipients(
    sql: SqlClient,
    audience: BroadcastAudience,
  ): Promise<RecipientRow[]> {
    if (audience === 'all') {
      return (
        await sql.query<RecipientRow>(
          `SELECT u.id, u.email
           FROM users u
           WHERE u.status = 'active'
           ORDER BY u.id ASC`,
        )
      ).rows;
    }
    const role = audience === 'students' ? 'student' : 'teacher';
    return (
      await sql.query<RecipientRow>(
        `SELECT DISTINCT u.id, u.email
         FROM users u
         JOIN user_roles r ON r.user_id = u.id
         WHERE u.status = 'active'
           AND r.role = $1
         ORDER BY u.id ASC`,
        [role],
      )
    ).rows;
  }

  private toOutput(row: BroadcastRow): BroadcastOutput {
    return {
      id: row.id,
      target_audience: row.target_audience,
      title: row.title,
      body: row.body,
      send_email: row.send_email,
      recipient_count: row.recipient_count,
      created_by: row.created_by,
      created_by_name: row.created_by_name,
      sent_at: row.sent_at,
    };
  }

  async list(actor: Actor, input: BroadcastListQuery) {
    requirePermission(actor, 'notifications.broadcast');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const scope = `admin-broadcasts:${actor.id}`;
      const cursor = this.pages.read(input.cursor, scope);
      const rows = (
        await tx.query<BroadcastRow>(
          `SELECT ${BROADCAST_COLUMNS}
           FROM admin_broadcasts b
           LEFT JOIN users u ON u.id = b.created_by
           WHERE ($1::timestamptz IS NULL OR (b.sent_at, b.id) < ($1::timestamptz, $2::uuid))
           ORDER BY b.sent_at DESC, b.id DESC
           LIMIT $3`,
          [cursor?.created_at ?? null, cursor?.id ?? null, input.limit + 1],
        )
      ).rows;
      const paged = this.pages.page(rows, input.limit, scope);
      return {
        items: paged.items.map((row) => this.toOutput(row)),
        next_cursor: paged.next_cursor,
      };
    });
  }

  async create(actor: Actor, input: CreateBroadcastInput, key: unknown) {
    requirePermission(actor, 'notifications.broadcast');
    const deliveredNotifs: Array<{ id: string; user_id: string; title: string }> = [];
    let createdBroadcastId: string | null = null;
    const result = await this.idem.execute(
      actor,
      'POST /admin/broadcasts',
      key,
      input,
      async (tx) => {
        const now = this.clock.now();
        const broadcastId = randomUUID();
        createdBroadcastId = broadcastId;
        const recipients = await this.findRecipients(tx, input.target_audience);

        await tx.query(
          `INSERT INTO admin_broadcasts (
             id, target_audience, title, body, send_email, recipient_count, created_by, sent_at
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
          [
            broadcastId,
            input.target_audience,
            input.title,
            input.body,
            input.send_email,
            recipients.length,
            actor.id,
            now,
          ],
        );

        if (recipients.length > 0) {
          const notifIds = recipients.map(() => randomUUID());
          const userIds = recipients.map((r) => r.id);
          const dedupeKeys = recipients.map((r) => `broadcast:${broadcastId}:${r.id}`);
          const insertedNotifs = await tx.query<{ id: string; user_id: string; title: string }>(
            `INSERT INTO notifications (
               id, user_id, lesson_id, dedupe_key, title, body, due_at, status, delivered_at, action_url, entity_type, entity_id
             )
             SELECT u.notif_id, u.user_id, NULL, u.dedupe_key, $4, $5, $6, 'delivered', $6, '/thong-bao', 'broadcast', $7
             FROM unnest($1::uuid[], $2::uuid[], $3::text[]) AS u(notif_id, user_id, dedupe_key)
             ON CONFLICT (dedupe_key) DO NOTHING
             RETURNING id, user_id, title`,
            [notifIds, userIds, dedupeKeys, input.title, input.body, now, broadcastId],
          );
          deliveredNotifs.push(...insertedNotifs.rows);

          if (input.send_email) {
            const outboxIds = recipients.map(() => randomUUID());
            const emails = recipients.map((r) => r.email);
            const emailDedupeKeys = recipients.map((r) => `email:broadcast:${broadcastId}:${r.id}`);
            const payloadJson = JSON.stringify({
              broadcast_id: broadcastId,
              target_audience: input.target_audience,
              title: input.title,
              body: input.body,
            });
            await tx.query(
              `INSERT INTO email_outbox (
                 id, user_id, to_email, template_key, subject, payload_jsonb,
                 status, attempts, max_attempts, next_attempt_at, dedupe_key, created_at, updated_at
               )
               SELECT e.outbox_id, e.user_id, e.to_email, 'admin.broadcast', $4, $5::jsonb,
                      'pending', 0, $6, $7, e.dedupe_key, $7, $7
               FROM unnest($1::uuid[], $2::uuid[], $3::text[], $8::text[])
                 AS e(outbox_id, user_id, to_email, dedupe_key)
               JOIN notification_preferences np ON np.user_id = e.user_id
               WHERE np.email_marketing_enabled = TRUE
               ON CONFLICT (dedupe_key) DO NOTHING`,
              [
                outboxIds,
                userIds,
                emails,
                input.title,
                payloadJson,
                OUTBOX_MAX_ATTEMPTS,
                now,
                emailDedupeKeys,
              ],
            );
          }
        }

        await appendAudit(tx, actor, 'admin_broadcast.sent', 'admin_broadcast', broadcastId, {
          target_audience: input.target_audience,
          send_email: input.send_email,
          recipient_count: recipients.length,
        });

        const created = required(
          (
            await tx.query<BroadcastRow>(
              `SELECT ${BROADCAST_COLUMNS}
               FROM admin_broadcasts b
               LEFT JOIN users u ON u.id = b.created_by
               WHERE b.id = $1`,
              [broadcastId],
            )
          ).rows[0],
        );
        return { status: 201, body: this.toOutput(created) };
      },
      async () => {
        requirePermission(actor, 'notifications.broadcast');
      },
    );
    if (this.realtime && deliveredNotifs.length > 0) {
      for (const notif of deliveredNotifs) {
        await this.realtime.publishAfterCommit(notif.user_id, 'notification.created', {
          notification_id: notif.id,
          lesson_id: null,
          title: notif.title,
          action_url: '/thong-bao',
          entity_type: 'broadcast',
          entity_id: createdBroadcastId,
        });
      }
    }
    return result;
  }
}
