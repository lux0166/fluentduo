import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { StageProgress, StageRow } from '../domain/stage-model';
@Injectable()
export class StageProgressRepository {
  async list(sql: SqlClient, planId: string) {
    return (
      await sql.query<StageRow>(
        `SELECT i.id AS item_id,i.sequence_no,i.objective,to_char(i.target_date,'YYYY-MM-DD') AS target_date,
      COALESCE(p.status,'not_started') AS status,COALESCE(p.reason,'') AS reason,p.updated_by,p.updated_at,COALESCE(p.version,0) AS version
      FROM learning_plan_items i LEFT JOIN learning_stage_progress p ON p.item_id=i.id
      WHERE i.plan_id=$1 ORDER BY i.sequence_no`,
        [planId],
      )
    ).rows;
  }
  async put(
    sql: SqlClient,
    itemId: string,
    status: StageProgress['status'],
    reason: string,
    actorId: string,
    now: Date,
  ) {
    return (
      await sql.query<StageProgress>(
        `INSERT INTO learning_stage_progress(item_id,status,reason,updated_by,updated_at,version) VALUES($1,$2,$3,$4,$5,1)
      ON CONFLICT(item_id) DO UPDATE SET status=$2,reason=$3,updated_by=$4,updated_at=$5,version=learning_stage_progress.version+1
      RETURNING item_id,status,reason,updated_by,updated_at,version`,
        [itemId, status, reason, actorId, now],
      )
    ).rows[0];
  }
  async summaryContext(sql: SqlClient, enrollmentId: string, planId: string, revision: number) {
    const row = (
      await sql.query<{ prior_completed_count: number; has_skill_gap: boolean }>(
        `SELECT
          (
            SELECT COUNT(*)::int
            FROM learning_stage_progress sp
            JOIN learning_plan_items i ON i.id = sp.item_id
            JOIN learning_plans p ON p.id = i.plan_id
            WHERE p.enrollment_id = $1
              AND p.revision < $2
              AND p.published_at IS NOT NULL
              AND sp.status = 'completed'
          ) AS prior_completed_count,
          EXISTS (
            SELECT 1
            FROM learning_plan_items i
            LEFT JOIN learning_stage_progress sp ON sp.item_id = i.id
            JOIN LATERAL (
              SELECT e.attainment
              FROM learning_goal_evidence e
              WHERE e.item_id = i.id
              ORDER BY e.created_at DESC, e.id DESC
              LIMIT 1
            ) latest_ev ON true
            WHERE i.plan_id = $3
              AND COALESCE(sp.status, 'not_started') <> 'completed'
              AND latest_ev.attainment IN ('needs_practice', 'with_support')
          ) AS has_skill_gap`,
        [enrollmentId, revision, planId],
      )
    ).rows[0];
    return {
      priorCompletedCount: row?.prior_completed_count ?? 0,
      hasSkillGap: Boolean(row?.has_skill_gap),
    };
  }
}
