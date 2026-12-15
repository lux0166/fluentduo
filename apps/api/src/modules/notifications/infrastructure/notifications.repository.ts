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
  action_url: string | null;
  entity_type: string | null;
  entity_id: string | null;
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
  if (
    dedupeKey.includes(':reminder:') ||
    dedupeKey.includes(':preclass_15m:') ||
    lessonId !== null
  ) {
    return 'lesson_reminder';
  }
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
  action_url: string | null;
  entity_type: string | null;
  entity_id: string | null;
}

export interface EveningStudyReminderCandidate {
  user_id: string;
  email: string;
  display_name: string;
  daily_study_minutes: number;
  evening_reminder_enabled: boolean;
  last_evening_reminder_date: string | null;
  today_activity_count: number;
}
const COLUMNS = `id,lesson_id,dedupe_key,title,body,due_at,status,delivered_at,read_at,action_url,entity_type,entity_id,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`;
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
  async markAllRead(sql: SqlClient, userId: string, now: Date): Promise<number> {
    const res = await sql.query(
      `UPDATE notifications
       SET status='read', read_at=COALESCE(read_at,$2)
       WHERE user_id=$1 AND status='delivered'`,
      [userId, now],
    );
    return res.rowCount ?? 0;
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
    // FOR SHARE serializes with lesson state mutations (FOR UPDATE / UPDATE) while remaining
    // compatible with PostgreSQL FOR KEY SHARE FK locks from concurrent child writes (e.g. async PCE jobs).
    return (
      (
        await sql.query<{ status: string; starts_at: Date; enrollment_status: string }>(
          'SELECT l.status,l.starts_at,e.status AS enrollment_status FROM lessons l JOIN enrollments e ON e.id=l.enrollment_id WHERE l.id=$1 FOR SHARE OF l SKIP LOCKED',
          [id],
        )
      ).rows[0] ?? null
    );
  }
  async claim(sql: SqlClient, id: string, now: Date) {
    return (
      (
        await sql.query<ClaimedNotification>(
          `SELECT id,user_id,lesson_id,dedupe_key,title,body,action_url,entity_type,entity_id FROM notifications WHERE id=$1 AND status='pending' AND due_at<=$2 FOR UPDATE SKIP LOCKED`,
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
  async enqueueDueReassessmentReminders(sql: SqlClient, today: string, now: Date): Promise<number> {
    const res = await sql.query(
      `WITH due_targets AS (
         SELECT c.id AS checkpoint_id,
                e.mentor_id AS user_id,
                u.display_name AS student_name,
                c.reason
         FROM reassessment_checkpoints c
         JOIN enrollments e ON e.id = c.enrollment_id
         JOIN users u ON u.id = e.student_id
         JOIN users m ON m.id = e.mentor_id
         LEFT JOIN reassessment_checkpoint_outcomes o ON o.checkpoint_id = c.id
         LEFT JOIN reassessment_checkpoint_cancellations x ON x.checkpoint_id = c.id
         LEFT JOIN LATERAL (
           SELECT COUNT(*)::int AS total_completed
           FROM lessons l
           WHERE l.enrollment_id = c.enrollment_id AND l.status = 'completed'
         ) lc ON TRUE
         WHERE e.status = 'active'
           AND e.student_id <> e.mentor_id
           AND m.status = 'active'
           AND o.assessment_id IS NULL
           AND x.reason IS NULL
           AND (
             (c.trigger_kind = 'date' AND to_char(c.due_date, 'YYYY-MM-DD') <= $1)
             OR (
               c.trigger_kind = 'completed_lessons'
               AND COALESCE(lc.total_completed, 0) - c.baseline_completed_count >= c.completed_lessons
             )
           )
       )
       INSERT INTO notifications (id, user_id, dedupe_key, title, body, due_at)
       SELECT gen_random_uuid(),
              user_id,
              'reassessment:' || checkpoint_id || ':due:' || user_id,
              'Đến hạn đánh giá lại: ' || student_name,
              'Mốc đánh giá lại cho học viên ' || student_name || ' đã đến hạn (' || reason || ').',
              $2
       FROM due_targets
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [today, now],
    );
    return res.rowCount ?? 0;
  }

  async listEveningStudyReminderCandidates(
    sql: SqlClient,
    todayDateKey: string,
    dayStartIso: string,
    dayEndExclusiveIso: string,
    limit = 100,
  ): Promise<EveningStudyReminderCandidate[]> {
    return (
      await sql.query<EveningStudyReminderCandidate>(
        `SELECT sp.user_id,
                u.email,
                u.display_name,
                sp.daily_study_minutes,
                sp.evening_reminder_enabled,
                to_char(sp.last_evening_reminder_date, 'YYYY-MM-DD') AS last_evening_reminder_date,
                (
                  SELECT COUNT(*)::int
                  FROM (
                    SELECT 1 FROM lessons l
                    JOIN enrollments e ON e.id = l.enrollment_id
                    WHERE e.student_id = sp.user_id
                      AND l.status = 'completed'
                      AND l.ended_at >= $2::timestamptz
                      AND l.ended_at < $3::timestamptz
                    UNION ALL
                    SELECT 1 FROM submission_attempts sa
                    JOIN submissions s ON s.id = sa.submission_id
                    JOIN assignments a ON a.id = s.assignment_id
                    JOIN enrollments e ON e.id = a.enrollment_id
                    WHERE e.student_id = sp.user_id
                      AND sa.created_at >= $2::timestamptz
                      AND sa.created_at < $3::timestamptz
                    UNION ALL
                    SELECT 1 FROM ai_practice_attempts pa
                    JOIN ai_practice_sessions ps ON ps.id = pa.session_id
                    WHERE ps.student_id = sp.user_id
                      AND pa.status = 'succeeded'
                      AND COALESCE(pa.completed_at, pa.created_at) >= $2::timestamptz
                      AND COALESCE(pa.completed_at, pa.created_at) < $3::timestamptz
                    UNION ALL
                    SELECT 1 FROM ai_practice_review_logs rl
                    WHERE rl.student_id = sp.user_id
                      AND rl.reviewed_at >= $2::timestamptz
                      AND rl.reviewed_at < $3::timestamptz
                    UNION ALL
                    SELECT 1 FROM exam_attempts ea
                    WHERE ea.student_id = sp.user_id
                      AND ea.status IN ('submitted', 'graded')
                      AND COALESCE(ea.submitted_at, ea.started_at) >= $2::timestamptz
                      AND COALESCE(ea.submitted_at, ea.started_at) < $3::timestamptz
                    UNION ALL
                    SELECT 1 FROM ai_practice_conversations ac
                    WHERE ac.student_id = sp.user_id
                      AND (ac.status = 'completed' OR ac.turn_count >= 2)
                      AND COALESCE(ac.completed_at, ac.created_at) >= $2::timestamptz
                      AND COALESCE(ac.completed_at, ac.created_at) < $3::timestamptz
                    UNION ALL
                    SELECT 1 FROM ai_phrase_practice_progress pp
                    WHERE pp.student_id = sp.user_id
                      AND pp.updated_at >= $2::timestamptz
                      AND pp.updated_at < $3::timestamptz
                      AND CARDINALITY(pp.completed_steps) > 0
                    UNION ALL
                    SELECT 1 FROM ai_video_shadowing_progress vp
                    WHERE vp.student_id = sp.user_id
                      AND vp.updated_at >= $2::timestamptz
                      AND vp.updated_at < $3::timestamptz
                      AND vp.completed_segments > 0
                  ) AS today_act
                ) AS today_activity_count
         FROM student_profiles sp
         JOIN users u ON u.id = sp.user_id
         WHERE u.status = 'active'
           AND sp.evening_reminder_enabled = TRUE
           AND (
             sp.last_evening_reminder_date IS NULL
             OR to_char(sp.last_evening_reminder_date, 'YYYY-MM-DD') <> $1
           )
           AND EXISTS (
             SELECT 1 FROM enrollments e
             WHERE e.student_id = sp.user_id AND e.status = 'active'
           )
         ORDER BY sp.user_id ASC
         LIMIT $4`,
        [todayDateKey, dayStartIso, dayEndExclusiveIso, limit],
      )
    ).rows;
  }

  async markEveningReminderSent(
    sql: SqlClient,
    studentId: string,
    todayDateKey: string,
  ): Promise<boolean> {
    const res = await sql.query(
      `UPDATE student_profiles
       SET last_evening_reminder_date = $2::date
       WHERE user_id = $1
         AND (
           last_evening_reminder_date IS NULL
           OR last_evening_reminder_date <> $2::date
         )`,
      [studentId, todayDateKey],
    );
    return (res.rowCount ?? 0) === 1;
  }
}
