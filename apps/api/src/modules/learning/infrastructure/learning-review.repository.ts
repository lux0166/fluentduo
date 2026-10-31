import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import { ATTENTION_RESOURCE_LIMIT } from '../domain/learning-review';
import type { ResourceCount } from '../domain/learning-review';

@Injectable()
export class LearningReviewRepository {
  async workload(sql: SqlClient, enrollmentId: string, now: Date) {
    const rows = (
      await sql.query<{
        kind: 'overdue_assignments' | 'awaiting_review';
        id: string;
        total_count: number;
      }>(
        `WITH work AS (
      SELECT a.id,a.due_at,s.id AS submission_id,s.reviewed_at
      FROM assignments a LEFT JOIN submissions s ON s.assignment_id=a.id WHERE a.enrollment_id=$1
    ), pending AS (
      SELECT 'overdue_assignments' AS kind,id,due_at FROM work WHERE submission_id IS NULL AND due_at<=$2
      UNION ALL
      SELECT 'awaiting_review' AS kind,id,due_at FROM work WHERE submission_id IS NOT NULL AND reviewed_at IS NULL
    ), ranked AS (
      SELECT kind,id,due_at,(count(*) OVER(PARTITION BY kind))::int AS total_count,
        row_number() OVER(PARTITION BY kind ORDER BY due_at,id) AS position FROM pending
    ) SELECT kind,id,total_count FROM ranked WHERE position<=$3 ORDER BY kind,due_at,id`,
        [enrollmentId, now, ATTENTION_RESOURCE_LIMIT],
      )
    ).rows;
    const result: { overdue_assignments: ResourceCount; awaiting_review: ResourceCount } = {
      overdue_assignments: { count: 0, resource_ids: [] },
      awaiting_review: { count: 0, resource_ids: [] },
    };
    for (const row of rows) {
      result[row.kind].count = row.total_count;
      result[row.kind].resource_ids.push(row.id);
    }
    return result;
  }
}
