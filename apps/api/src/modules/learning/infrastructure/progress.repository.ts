import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

@Injectable()
export class ProgressRepository {
  async totals(sql: SqlClient, enrollmentId: string) {
    const lessons = (
      await sql.query<{
        completed: number;
        no_show: number;
        cancelled: number;
        rescheduled: number;
        scheduled: number;
      }>(
        `SELECT
          count(*) FILTER (WHERE l.status='completed')::int AS completed,
          count(*) FILTER (WHERE l.status='no_show')::int AS no_show,
          count(*) FILTER (WHERE l.status='cancelled' AND r.previous_lesson_id IS NULL)::int AS cancelled,
          count(*) FILTER (WHERE r.previous_lesson_id IS NOT NULL)::int AS rescheduled,
          count(*) FILTER (WHERE l.status='scheduled')::int AS scheduled
        FROM lessons l
        LEFT JOIN lesson_reschedules r ON r.previous_lesson_id=l.id
        WHERE l.enrollment_id=$1`,
        [enrollmentId],
      )
    ).rows[0];
    const assignments = (
      await sql.query<{ assigned: number; submitted: number; reviewed: number }>(
        `SELECT count(*)::int AS assigned,count(s.submitted_at)::int AS submitted,count(s.reviewed_at)::int AS reviewed FROM assignments a LEFT JOIN submissions s ON s.assignment_id=a.id WHERE a.enrollment_id=$1 AND a.deleted_at IS NULL`,
        [enrollmentId],
      )
    ).rows[0];
    return { lessons, assignments };
  }
}
