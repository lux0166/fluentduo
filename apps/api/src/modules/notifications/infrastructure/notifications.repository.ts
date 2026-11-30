import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

export type NotificationCategory = 'lesson_reminder' | 'spaced_review' | 'alert' | 'general';

export interface Notification {
  id: string;
  lesson_id: string | null;
  title: string;
  body: string;
  due_at: Date;
  status: 'pending' | 'delivered' | 'read' | 'cancelled';
  delivered_at: Date | null;
  read_at: Date | null;
  created_at: string;
  category: NotificationCategory;
}
interface NotificationRow extends Omit<Notification, 'category'> {
  dedupe_key: string;
}
export function deriveNotificationCategory(
  dedupeKey: string,
  lessonId: string | null,
): NotificationCategory {
  if (dedupeKey.includes(':spaced_24h:')) return 'spaced_review';
  if (
    dedupeKey.includes(':low_fit_alert:') ||
    dedupeKey.includes(':low_quality_alert:') ||
    dedupeKey.includes(':rescheduled:') ||
    dedupeKey.includes(':cancel') ||
    dedupeKey.includes(':overdue') ||
    dedupeKey.includes(':alert')
  ) {
    return 'alert';
  }
  if (dedupeKey.includes(':reminder:') || lessonId !== null) return 'lesson_reminder';
  return 'general';
}
export interface DueNotification {
  id: string;
  lesson_id: string | null;
  dedupe_key: string;
}
export interface ClaimedNotification extends DueNotification {
  user_id: string;
  title: string;
  body: string;
}
const COLUMNS = `id,lesson_id,dedupe_key,title,body,due_at,status,delivered_at,read_at,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`;
@Injectable()
export class NotificationsRepository {
  async countUnread(sql: SqlClient, userId: string) {
    const { rows } = await sql.query<{ unread: number }>(
      "SELECT COUNT(*)::int AS unread FROM notifications WHERE user_id=$1 AND status='delivered'",
      [userId],
    );
    return rows[0]?.unread ?? 0;
  }
  async list(
    sql: SqlClient,
    userId: string,
    limit: number,
    cursor: { id: string; created_at: string } | null,
  ): Promise<Notification[]> {
    const { rows } = await sql.query<NotificationRow>(
      `SELECT ${COLUMNS} FROM notifications WHERE user_id=$1 AND status IN ('delivered','read') AND ($2::timestamptz IS NULL OR (created_at,id)<($2,$3::uuid)) ORDER BY created_at DESC,id DESC LIMIT $4`,
      [userId, cursor?.created_at ?? null, cursor?.id ?? null, limit],
    );
    return rows.map(({ dedupe_key, ...rest }) => ({
      ...rest,
      category: deriveNotificationCategory(dedupe_key, rest.lesson_id),
    }));
  }
  async markRead(sql: SqlClient, userId: string, id: string, now: Date) {
    return (
      (
        await sql.query(
          `UPDATE notifications SET status='read',read_at=COALESCE(read_at,$3) WHERE id=$1 AND user_id=$2 AND status IN ('delivered','read')`,
          [id, userId, now],
        )
      ).rowCount === 1
    );
  }
  async candidates(sql: SqlClient, now: Date, limit: number) {
    return (
      await sql.query<DueNotification>(
        `SELECT id,lesson_id,dedupe_key FROM notifications WHERE status='pending' AND due_at<=$1 ORDER BY due_at,id LIMIT $2`,
        [now, limit],
      )
    ).rows;
  }
  async lockLesson(sql: SqlClient, id: string) {
    return (
      (
        await sql.query<{ status: string; starts_at: Date; enrollment_status: string }>(
          'SELECT l.status,l.starts_at,e.status AS enrollment_status FROM lessons l JOIN enrollments e ON e.id=l.enrollment_id WHERE l.id=$1 FOR UPDATE OF l SKIP LOCKED',
          [id],
        )
      ).rows[0] ?? null
    );
  }
  async claim(sql: SqlClient, id: string, now: Date) {
    return (
      (
        await sql.query<ClaimedNotification>(
          `SELECT id,user_id,lesson_id,dedupe_key,title,body FROM notifications WHERE id=$1 AND status='pending' AND due_at<=$2 FOR UPDATE SKIP LOCKED`,
          [id, now],
        )
      ).rows[0] ?? null
    );
  }
  async recipientEmails(sql: SqlClient, userIds: readonly string[]): Promise<Map<string, string>> {
    const uniqueIds = [...new Set(userIds)];
    if (!uniqueIds.length) return new Map();
    const { rows } = await sql.query<{ id: string; email: string }>(
      'SELECT id,email FROM users WHERE id=ANY($1::uuid[])',
      [uniqueIds],
    );
    return new Map(rows.map((row) => [row.id, row.email]));
  }
  async deliver(sql: SqlClient, id: string, now: Date) {
    await sql.query(
      "UPDATE notifications SET status='delivered',delivered_at=$2 WHERE id=$1 AND status='pending'",
      [id, now],
    );
  }
  async cancel(sql: SqlClient, id: string) {
    await sql.query(
      "UPDATE notifications SET status='cancelled' WHERE id=$1 AND status='pending'",
      [id],
    );
  }
}
