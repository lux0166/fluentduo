import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { GoalRequirement } from '../domain/rubrics';
import type { StageProgress, StageRow } from '../domain/stage-model';

interface RawStageRow extends Omit<StageRow, 'goal_requirement'> {
  min_evidence_count: number | null;
  required_attainment: GoalRequirement['required_attainment'] | null;
}

@Injectable()
export class StageProgressRepository {
  async list(sql: SqlClient, planId: string): Promise<StageRow[]> {
    const rows = (
      await sql.query<RawStageRow>(
        `WITH RECURSIVE plan_items AS (
          SELECT i.id AS root_item_id, i.id AS item_id
          FROM learning_plan_items i
          WHERE i.plan_id = $1
          UNION
          SELECT pi.root_item_id, l.source_item_id AS item_id
          FROM plan_items pi
          JOIN learning_item_lineage l ON l.item_id = pi.item_id
        ),
        evidence_counts AS (
          SELECT pi.root_item_id,
                 COUNT(*) FILTER (
                   WHERE r.item_id IS NULL
                     OR (r.required_attainment = 'independent' AND e.attainment = 'independent')
                     OR (r.required_attainment = 'with_support' AND e.attainment IN ('with_support', 'independent'))
                 )::int AS qualifying_evidence_count
          FROM plan_items pi
          JOIN learning_goal_evidence e ON e.item_id = pi.item_id
          LEFT JOIN learning_goal_requirements r ON r.item_id = pi.root_item_id
          GROUP BY pi.root_item_id
        )
        SELECT i.id AS item_id, i.sequence_no, i.objective,
               to_char(i.target_date, 'YYYY-MM-DD') AS target_date,
               COALESCE(p.status, 'not_started') AS status,
               COALESCE(p.reason, '') AS reason,
               p.updated_by, p.updated_at,
               COALESCE(p.version, 0) AS version,
               r.min_evidence_count,
               r.required_attainment,
               COALESCE(ec.qualifying_evidence_count, 0) AS qualifying_evidence_count
        FROM learning_plan_items i
        LEFT JOIN learning_stage_progress p ON p.item_id = i.id
        LEFT JOIN learning_goal_requirements r ON r.item_id = i.id
        LEFT JOIN evidence_counts ec ON ec.root_item_id = i.id
        WHERE i.plan_id = $1
        ORDER BY i.sequence_no`,
        [planId],
      )
    ).rows;
    return rows.map(({ min_evidence_count, required_attainment, ...rest }) => ({
      ...rest,
      goal_requirement:
        min_evidence_count !== null && required_attainment !== null
          ? { min_evidence_count, required_attainment }
          : null,
    }));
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
        `WITH RECURSIVE plan_items AS (
          SELECT i.id AS root_item_id, i.id AS item_id
          FROM learning_plan_items i
          WHERE i.plan_id = $3
          UNION
          SELECT pi.root_item_id, l.source_item_id AS item_id
          FROM plan_items pi
          JOIN learning_item_lineage l ON l.item_id = pi.item_id
          WHERE NOT EXISTS (
            SELECT 1
            FROM learning_item_lineage sibling_l
            JOIN learning_plan_items sibling_i ON sibling_i.id = sibling_l.item_id
            JOIN learning_plan_items cur_i ON cur_i.id = pi.item_id
            WHERE sibling_l.source_item_id = l.source_item_id
              AND sibling_i.plan_id = cur_i.plan_id
              AND sibling_l.item_id <> pi.item_id
          )
        )
        SELECT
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
            LEFT JOIN learning_goal_requirements r ON r.item_id = i.id
            JOIN LATERAL (
              SELECT e.attainment
              FROM plan_items pi
              JOIN learning_goal_evidence e ON e.item_id = pi.item_id
              WHERE pi.root_item_id = i.id
              ORDER BY e.created_at DESC, e.id DESC
              LIMIT 1
            ) latest_ev ON true
            WHERE i.plan_id = $3
              AND COALESCE(sp.status, 'not_started') <> 'completed'
              AND (
                latest_ev.attainment = 'needs_practice'
                OR (
                  latest_ev.attainment = 'with_support'
                  AND COALESCE(r.required_attainment, 'independent') = 'independent'
                )
              )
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
