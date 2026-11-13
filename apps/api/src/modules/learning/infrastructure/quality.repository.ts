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
  pending_overdue: number;
  feedback_count: number;
  feedback_students: number;
  average_satisfaction: number | null;
  average_content_fit: number | null;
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
}
