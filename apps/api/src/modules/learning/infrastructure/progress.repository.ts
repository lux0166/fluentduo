import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

@Injectable()
export class ProgressRepository {
  async totals(sql: SqlClient, enrollmentId: string) {
    const lessons = (
      await sql.query<{ completed: number; no_show: number; cancelled: number; scheduled: number }>(
        `SELECT count(*) FILTER (WHERE status='completed')::int AS completed,count(*) FILTER (WHERE status='no_show')::int AS no_show,count(*) FILTER (WHERE status='cancelled')::int AS cancelled,count(*) FILTER (WHERE status='scheduled')::int AS scheduled FROM lessons WHERE enrollment_id=$1`,
        [enrollmentId],
      )
    ).rows[0];
    const assignments = (
      await sql.query<{ assigned: number; submitted: number; reviewed: number }>(
        `SELECT count(*)::int AS assigned,count(s.id)::int AS submitted,count(s.reviewed_at)::int AS reviewed FROM assignments a LEFT JOIN submissions s ON s.assignment_id=a.id WHERE a.enrollment_id=$1`,
        [enrollmentId],
      )
    ).rows[0];
    return { lessons, assignments };
  }
}
