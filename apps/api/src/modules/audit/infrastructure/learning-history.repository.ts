import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

interface LearningHistoryRow {
  id: string;
  actor_id: string | null;
  actor_display_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  safe_metadata: unknown;
  created_at: string;
}
export interface LearningHistoryFilter {
  enrollment_id: string;
  actor_id: string;
  admin: boolean;
  from: string;
  to: string;
  entity_type?: string | undefined;
  entity_id?: string | undefined;
  actions: readonly string[];
}
@Injectable()
export class LearningHistoryRepository {
  async list(
    sql: SqlClient,
    filter: LearningHistoryFilter,
    limit: number,
    cursor: { id: string; created_at: string } | null,
  ) {
    // Read model only: resolve education resource ownership; never import or mutate another module's repository.
    return (
      await sql.query<LearningHistoryRow>(
        `WITH resources AS (
        SELECT 'lesson'::text AS entity_type,id FROM lessons WHERE enrollment_id=$1
        UNION ALL SELECT 'learning_plan',id FROM learning_plans WHERE enrollment_id=$1
        UNION ALL SELECT 'assessment',id FROM assessments WHERE enrollment_id=$1
        UNION ALL SELECT 'assignment',id FROM assignments WHERE enrollment_id=$1
        UNION ALL SELECT 'submission',s.id FROM submissions s JOIN assignments a ON a.id=s.assignment_id WHERE a.enrollment_id=$1
      )
      SELECT event.id,event.actor_id,actor.display_name AS actor_display_name,event.action,event.entity_type,event.entity_id,event.safe_metadata,
        to_char(event.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
      FROM audit_events event JOIN resources resource ON resource.entity_type=event.entity_type AND resource.id=event.entity_id
      LEFT JOIN users actor ON actor.id=event.actor_id
      WHERE event.created_at>=$2 AND event.created_at<$3
        AND ($4::text IS NULL OR event.entity_type=$4) AND ($5::uuid IS NULL OR event.entity_id=$5)
        AND ($6::timestamptz IS NULL OR (event.created_at,event.id)<($6,$7::uuid))
        AND event.action=ANY($8::text[])
        AND NOT (event.action='lesson.cancelled' AND EXISTS(SELECT 1 FROM lesson_reschedules lr WHERE lr.previous_lesson_id=event.entity_id))
        AND EXISTS(SELECT 1 FROM enrollments scope WHERE scope.id=$1 AND ($9 OR scope.mentor_id=$10))
      ORDER BY event.created_at DESC,event.id DESC LIMIT $11`,
        [
          filter.enrollment_id,
          filter.from,
          filter.to,
          filter.entity_type ?? null,
          filter.entity_id ?? null,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          filter.actions,
          filter.admin,
          filter.actor_id,
          limit,
        ],
      )
    ).rows;
  }
}
