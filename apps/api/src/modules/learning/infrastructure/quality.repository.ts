import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
export interface Feedback {
  lesson_id: string;
  satisfaction: number;
  content_fit: number;
  comment: string;
  created_at: Date;
}
interface QualityTotals {
  completed: number;
  no_show: number;
  cancelled: number;
  student_cancelled: number;
  pending_overdue: number;
  feedback_count: number;
  feedback_students: number;
  average_satisfaction: number | null;
  average_content_fit: number | null;
}
export interface QualityOverviewRow extends QualityTotals {
  teacher_id: string;
  display_name: string;
}
export interface FeedbackInboxRow {
  lesson_id: string;
  teacher_id: string;
  teacher_name: string;
  student_id: string;
  student_name: string;
  satisfaction: number;
  content_fit: number;
  comment: string;
  created_at: string;
}
@Injectable()
export class QualityRepository {
  async feedback(sql: SqlClient, lessonId: string) {
    return (
      await sql.query<Feedback>(
        'SELECT lesson_id,satisfaction,content_fit,comment,created_at FROM lesson_feedback WHERE lesson_id=$1',
        [lessonId],
      )
    ).rows[0];
  }
  async create(
    sql: SqlClient,
    lessonId: string,
    satisfaction: number,
    contentFit: number,
    comment: string,
    now: Date,
  ) {
    return (
      await sql.query<Feedback>(
        `INSERT INTO lesson_feedback(lesson_id,satisfaction,content_fit,comment,created_at)
    VALUES($1,$2,$3,$4,$5) RETURNING lesson_id,satisfaction,content_fit,comment,created_at`,
        [lessonId, satisfaction, contentFit, comment, now],
      )
    ).rows[0];
  }
  async teacherExists(sql: SqlClient, teacherId: string, lock?: 'FOR SHARE' | 'FOR NO KEY UPDATE') {
    return (
      (
        await sql.query(`SELECT user_id FROM teacher_profiles WHERE user_id=$1 ${lock ?? ''}`, [
          teacherId,
        ])
      ).rowCount === 1
    );
  }
  async totals(
    sql: SqlClient,
    teacherId: string,
    from: string,
    to: string,
    now: Date,
    cutoff: Date,
  ) {
    return (
      await sql.query<QualityTotals>(
        `SELECT
      COUNT(*) FILTER(WHERE l.status='completed')::int AS completed,
      COUNT(*) FILTER(WHERE l.status='no_show')::int AS no_show,
      COUNT(*) FILTER(WHERE l.status='cancelled')::int AS cancelled,
      COUNT(*) FILTER(WHERE l.status='cancelled' AND l.cancelled_by=l.student_id)::int AS student_cancelled,
      COUNT(*) FILTER(WHERE l.status='scheduled')::int AS pending_overdue,
      COUNT(f.lesson_id) FILTER(WHERE l.status='completed')::int AS feedback_count,
      COUNT(DISTINCT l.student_id) FILTER(WHERE f.lesson_id IS NOT NULL AND l.status='completed')::int AS feedback_students,
      AVG(f.satisfaction) FILTER(WHERE l.status='completed')::float8 AS average_satisfaction,
      AVG(f.content_fit) FILTER(WHERE l.status='completed')::float8 AS average_content_fit
      FROM lesson_details l LEFT JOIN lesson_feedback f ON f.lesson_id=l.id AND f.created_at<=$5
      WHERE l.teacher_id=$1 AND l.student_id<>l.teacher_id AND l.starts_at>=$2 AND l.starts_at<$3 AND l.ends_at<=$4`,
        [teacherId, from, to, now, cutoff],
      )
    ).rows[0];
  }
  async overview(
    sql: SqlClient,
    from: string,
    to: string,
    now: Date,
  ): Promise<QualityOverviewRow[]> {
    return (
      await sql.query<QualityOverviewRow>(
        `SELECT
           u.id AS teacher_id,
           u.display_name,
           COUNT(l.id) FILTER(WHERE l.status='completed')::int AS completed,
           COUNT(l.id) FILTER(WHERE l.status='no_show')::int AS no_show,
           COUNT(l.id) FILTER(WHERE l.status='cancelled')::int AS cancelled,
           COUNT(l.id) FILTER(WHERE l.status='cancelled' AND l.cancelled_by=l.student_id)::int AS student_cancelled,
           COUNT(l.id) FILTER(WHERE l.status='scheduled')::int AS pending_overdue,
           COUNT(f.lesson_id) FILTER(WHERE l.status='completed')::int AS feedback_count,
           COUNT(DISTINCT l.student_id) FILTER(WHERE f.lesson_id IS NOT NULL AND l.status='completed')::int AS feedback_students,
           AVG(f.satisfaction) FILTER(WHERE l.status='completed')::float8 AS average_satisfaction,
           AVG(f.content_fit) FILTER(WHERE l.status='completed')::float8 AS average_content_fit
         FROM teacher_profiles tp
         JOIN users u ON u.id = tp.user_id
         LEFT JOIN lesson_details l
           ON l.teacher_id = u.id
          AND l.student_id <> l.teacher_id
          AND l.starts_at >= $1
          AND l.starts_at < $2
          AND l.ends_at <= $3
         LEFT JOIN lesson_feedback f ON f.lesson_id = l.id AND f.created_at <= $3
         WHERE u.status = 'active'
           AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'teacher')
         GROUP BY u.id, u.display_name
         ORDER BY u.display_name ASC, u.id ASC`,
        [from, to, now],
      )
    ).rows;
  }
  async feedbackInbox(
    sql: SqlClient,
    filters: {
      teacherId?: string | undefined;
      maxRating?: number | undefined;
      from?: string | undefined;
      to?: string | undefined;
      cursorCreatedAt?: string | null;
      cursorId?: string | null;
      limit: number;
    },
  ): Promise<Array<FeedbackInboxRow & { id: string }>> {
    return (
      await sql.query<FeedbackInboxRow & { id: string }>(
        `SELECT f.lesson_id AS id,
                f.lesson_id,
                l.teacher_id,
                t.display_name AS teacher_name,
                l.student_id,
                s.display_name AS student_name,
                f.satisfaction,
                f.content_fit,
                f.comment,
                to_char(f.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
         FROM lesson_feedback f
         JOIN lesson_details l ON l.id = f.lesson_id
         JOIN users t ON t.id = l.teacher_id
         JOIN users s ON s.id = l.student_id
         WHERE ($1::uuid IS NULL OR l.teacher_id = $1)
           AND ($2::int IS NULL OR LEAST(f.satisfaction, f.content_fit) <= $2)
           AND ($3::timestamptz IS NULL OR f.created_at >= $3)
           AND ($4::timestamptz IS NULL OR f.created_at < $4)
           AND ($5::timestamptz IS NULL OR (f.created_at, f.lesson_id) < ($5::timestamptz, $6::uuid))
         ORDER BY f.created_at DESC, f.lesson_id DESC
         LIMIT $7`,
        [
          filters.teacherId ?? null,
          filters.maxRating ?? null,
          filters.from ?? null,
          filters.to ?? null,
          filters.cursorCreatedAt ?? null,
          filters.cursorId ?? null,
          filters.limit,
        ],
      )
    ).rows;
  }
}
