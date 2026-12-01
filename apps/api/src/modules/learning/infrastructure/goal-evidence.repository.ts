import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { Skill } from '../domain/learning-policy';
import type { EvidenceKind } from '../presentation/goal-evidence.contract';
import type { StoredPlanItem } from './plans.repository';

export type ActivityKind = 'lesson' | 'assignment';
export interface GoalReference extends StoredPlanItem {
  plan_id: string;
  plan_revision: number;
}
export interface Goal extends GoalReference {
  enrollment_id: string;
  published_at: Date | null;
}
export interface EvidenceSource {
  id: string;
  enrollment_id: string;
  owner_id: string;
  version: number | null;
  ready: boolean;
  excerpt: string;
  score: number | null;
  title: string;
  attempt_no?: number | null;
  source_rubric_version?: string | null;
  source_unit_label?: string | null;
  answer_text?: string;
  feedback?: string | null;
  content_r2_key?: string | null;
  feedback_r2_key?: string | null;
}
export interface Evidence {
  id: string;
  item_id: string;
  source_kind: EvidenceKind;
  source_id: string;
  activity_id: string;
  source_version: number;
  submission_attempt_no: number | null;
  source_excerpt: string;
  source_score: number | null;
  source_rubric_version: string | null;
  source_unit_label: string | null;
  attainment: 'needs_practice' | 'with_support' | 'independent';
  comment: string;
  recorded_by: string;
  recorded_by_name: string;
  created_at: string;
}
const references = `i.id,i.sequence_no,i.skill,i.objective,i.target_score::float8 AS target_score,
 to_char(i.target_date,'YYYY-MM-DD') AS target_date,l.source_item_id,p.id AS plan_id,p.revision AS plan_revision`;
const evidenceColumns = `e.id,e.item_id,CASE WHEN e.lesson_id IS NOT NULL THEN 'lesson' WHEN e.submission_id IS NOT NULL THEN 'submission' ELSE 'assessment' END AS source_kind,
 COALESCE(e.lesson_id,e.submission_id,e.assessment_id) AS source_id,COALESCE(e.lesson_id,s.assignment_id,e.assessment_id) AS activity_id,
 (SELECT CASE WHEN a.imported THEN NULL ELSE a.attempt_no END FROM submission_attempt_reviews r JOIN submission_attempts a ON a.id=r.attempt_id WHERE a.submission_id=e.submission_id AND r.source_version=e.source_version LIMIT 1) AS submission_attempt_no,
 e.source_version,e.source_excerpt,e.source_score::float8 AS source_score,a_src.rubric_version AS source_rubric_version,rd_src.unit_label AS source_unit_label,e.attainment,e.comment,e.recorded_by,u.display_name AS recorded_by_name,
 to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`;
const ancestry = `WITH RECURSIVE ancestry AS (
 SELECT $1::uuid AS item_id,0 AS depth UNION ALL SELECT l.source_item_id,a.depth+1 FROM ancestry a JOIN learning_item_lineage l ON l.item_id=a.item_id
)`;
const activityTable = {
  lesson: ['lesson_learning_goals', 'lesson_id', 'lessons'],
  assignment: ['assignment_learning_goals', 'assignment_id', 'assignments'],
} as const;

@Injectable()
export class GoalEvidenceRepository {
  async goal(sql: SqlClient, itemId: string) {
    return (
      (
        await sql.query<Goal>(
          `SELECT ${references},p.enrollment_id,p.published_at FROM learning_plan_items i JOIN learning_plans p ON p.id=i.plan_id LEFT JOIN learning_item_lineage l ON l.item_id=i.id WHERE i.id=$1`,
          [itemId],
        )
      ).rows[0] ?? null
    );
  }
  async currentGoals(sql: SqlClient, enrollmentId: string) {
    return (
      await sql.query<GoalReference>(
        `SELECT ${references} FROM learning_plan_items i JOIN learning_plans p ON p.id=i.plan_id LEFT JOIN learning_item_lineage l ON l.item_id=i.id WHERE p.enrollment_id=$1 AND p.status='published' ORDER BY i.sequence_no LIMIT 100`,
        [enrollmentId],
      )
    ).rows;
  }
  async linked(sql: SqlClient, kind: ActivityKind, id: string) {
    const [table, column] = activityTable[kind];
    return (
      await sql.query<GoalReference>(
        `SELECT ${references} FROM ${table} g JOIN learning_plan_items i ON i.id=g.item_id JOIN learning_plans p ON p.id=i.plan_id LEFT JOIN learning_item_lineage l ON l.item_id=i.id WHERE g.${column}=$1 ORDER BY p.revision,i.sequence_no`,
        [id],
      )
    ).rows;
  }
  async hasLink(sql: SqlClient, kind: ActivityKind, id: string, itemId: string) {
    const [table, column] = activityTable[kind];
    return (
      (
        await sql.query(`SELECT item_id FROM ${table} WHERE ${column}=$1 AND item_id=$2`, [
          id,
          itemId,
        ])
      ).rowCount === 1
    );
  }
  async replaceLinks(sql: SqlClient, kind: ActivityKind, id: string, itemIds: string[]) {
    const [table, column, parent] = activityTable[kind];
    await sql.query(`DELETE FROM ${table} WHERE ${column}=$1 AND NOT(item_id=ANY($2::uuid[]))`, [
      id,
      itemIds,
    ]);
    // Existing links to a retired plan remain untouched; the insert guard checks only additions.
    for (const itemId of itemIds)
      if (!(await this.hasLink(sql, kind, id, itemId)))
        await sql.query(`INSERT INTO ${table}(${column},item_id) VALUES($1,$2)`, [id, itemId]);
    await sql.query(`UPDATE ${parent} SET version=version+1 WHERE id=$1`, [id]);
  }
  async activityEvidence(sql: SqlClient, kind: ActivityKind, id: string) {
    const predicate = kind === 'lesson' ? 'e.lesson_id=$1' : 's.assignment_id=$1';
    return (
      await sql.query<Evidence>(
        `SELECT ${evidenceColumns} FROM learning_goal_evidence e JOIN users u ON u.id=e.recorded_by LEFT JOIN submissions s ON s.id=e.submission_id LEFT JOIN assessments a_src ON a_src.id=e.assessment_id LEFT JOIN rubric_definitions rd_src ON rd_src.version=a_src.rubric_version WHERE ${predicate} ORDER BY e.source_version DESC,e.created_at DESC,e.id DESC`,
        [id],
      )
    ).rows;
  }
  async source(
    sql: SqlClient,
    kind: EvidenceKind,
    id: string,
    skill: Skill,
    lock = false,
  ): Promise<EvidenceSource | null> {
    if (kind === 'lesson') {
      if (lock) await sql.query('SELECT id FROM lessons WHERE id=$1 FOR UPDATE', [id]);
      return (
        (
          await sql.query<EvidenceSource>(
            `SELECT l.id,l.enrollment_id,l.teacher_id AS owner_id,n.version,
        (l.status='completed' AND n.lesson_id IS NOT NULL) AS ready,COALESCE(n.summary,'') AS excerpt,NULL::float8 AS score,COALESCE(n.summary,'') AS title
        FROM lesson_details l LEFT JOIN lesson_notes n ON n.lesson_id=l.id WHERE l.id=$1`,
            [id],
          )
        ).rows[0] ?? null
      );
    }
    if (kind === 'submission') {
      // Assignment writes/reviews use this same parent lock, including first submissions.
      if (lock)
        await sql.query(
          'SELECT a.id FROM assignments a JOIN submissions s ON s.assignment_id=a.id WHERE s.id=$1 FOR UPDATE OF a',
          [id],
        );
      return (
        (
          await sql.query<EvidenceSource>(
            `SELECT s.id,a.enrollment_id,a.teacher_id AS owner_id,s.version,(s.reviewed_at IS NOT NULL) AS ready,
        left(s.answer_text,3000)||E'\n'||left(COALESCE(s.feedback,''),1900) AS excerpt,
        s.answer_text,s.feedback,s.content_r2_key,s.feedback_r2_key,
        s.score::float8 AS score,a.title,(SELECT CASE WHEN a.imported THEN NULL ELSE a.attempt_no END FROM submission_attempts a WHERE a.submission_id=s.id ORDER BY a.attempt_no DESC LIMIT 1) AS attempt_no
        FROM submissions s JOIN assignments a ON a.id=s.assignment_id WHERE s.id=$1`,
            [id],
          )
        ).rows[0] ?? null
      );
    }
    if (lock) await sql.query('SELECT id FROM assessments WHERE id=$1 FOR UPDATE', [id]);
    return (
      (
        await sql.query<EvidenceSource>(
          `SELECT a.id,a.enrollment_id,a.assessor_id AS owner_id,a.version,
      (a.status='published' AND v.assessment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM assessment_details r WHERE r.supersedes_id=a.id AND r.status='published')) AS ready,
      left(a.comment,3000)||E'\n'||left(COALESCE(v.rationale,''),1900) AS excerpt,v.score::float8 AS score,a.comment AS title
      FROM assessments a LEFT JOIN assessment_scores v ON v.assessment_id=a.id AND v.skill=$2 WHERE a.id=$1`,
          [id, skill],
        )
      ).rows[0] ?? null
    );
  }
  async submissionAssignment(sql: SqlClient, submissionId: string) {
    return (
      await sql.query<{ assignment_id: string }>(
        'SELECT assignment_id FROM submissions WHERE id=$1',
        [submissionId],
      )
    ).rows[0]?.assignment_id;
  }
  async lineage(sql: SqlClient, itemId: string) {
    return (
      await sql.query<{ item_id: string; plan_id: string; revision: number; objective: string }>(
        `${ancestry} SELECT a.item_id,i.plan_id,p.revision,i.objective FROM ancestry a JOIN learning_plan_items i ON i.id=a.item_id JOIN learning_plans p ON p.id=i.plan_id ORDER BY a.depth LIMIT 101`,
        [itemId],
      )
    ).rows;
  }
  async list(
    sql: SqlClient,
    itemId: string,
    limit: number,
    before?: { id: string; created_at: string } | null,
  ) {
    return (
      await sql.query<Evidence>(
        `${ancestry} SELECT ${evidenceColumns} FROM learning_goal_evidence e JOIN ancestry a ON a.item_id=e.item_id JOIN users u ON u.id=e.recorded_by LEFT JOIN submissions s ON s.id=e.submission_id LEFT JOIN assessments a_src ON a_src.id=e.assessment_id LEFT JOIN rubric_definitions rd_src ON rd_src.version=a_src.rubric_version
      WHERE ($2::timestamptz IS NULL OR (e.created_at,e.id)<($2,$3::uuid)) ORDER BY e.created_at DESC,e.id DESC LIMIT $4`,
        [itemId, before?.created_at ?? null, before?.id ?? null, limit],
      )
    ).rows;
  }
  async find(sql: SqlClient, id: string) {
    return (
      (
        await sql.query<Evidence>(
          `SELECT ${evidenceColumns} FROM learning_goal_evidence e JOIN users u ON u.id=e.recorded_by LEFT JOIN submissions s ON s.id=e.submission_id LEFT JOIN assessments a_src ON a_src.id=e.assessment_id LEFT JOIN rubric_definitions rd_src ON rd_src.version=a_src.rubric_version WHERE e.id=$1`,
          [id],
        )
      ).rows[0] ?? null
    );
  }
  async insert(
    sql: SqlClient,
    id: string,
    itemId: string,
    kind: EvidenceKind,
    source: EvidenceSource,
    attainment: Evidence['attainment'],
    comment: string,
    actorId: string,
    now: Date,
  ) {
    const column = {
      lesson: 'lesson_id',
      submission: 'submission_id',
      assessment: 'assessment_id',
    }[kind];
    return (
      (
        await sql.query(
          `INSERT INTO learning_goal_evidence(id,item_id,${column},source_version,source_excerpt,source_score,attainment,comment,recorded_by,created_at)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING RETURNING id`,
          [
            id,
            itemId,
            source.id,
            source.version,
            source.excerpt,
            source.score,
            attainment,
            comment,
            actorId,
            now,
          ],
        )
      ).rowCount === 1
    );
  }
  async options(sql: SqlClient, goal: Goal, actorId: string, mentor: boolean) {
    return (
      await sql.query<{
        source_kind: EvidenceKind;
        source_id: string;
        source_version: number;
        title: string;
        source_excerpt: string;
        source_score: number | null;
        source_rubric_version: string | null;
        source_unit_label: string | null;
        submission_attempt_no: number | null;
      }>(
        `SELECT source_kind,source_id,source_version,title,source_excerpt,source_score,source_rubric_version,source_unit_label,submission_attempt_no FROM (
      SELECT 'lesson'::text AS source_kind,l.id AS source_id,n.version AS source_version,n.summary AS title,l.ended_at AS occurred_at,n.summary AS source_excerpt,NULL::float8 AS source_score,NULL::text AS source_rubric_version,NULL::text AS source_unit_label,NULL::int AS submission_attempt_no
       FROM lesson_learning_goals g JOIN lesson_details l ON l.id=g.lesson_id JOIN lesson_notes n ON n.lesson_id=l.id
       WHERE g.item_id=$1 AND l.status='completed' AND ($4 OR l.teacher_id=$3)
       AND NOT EXISTS(SELECT 1 FROM learning_goal_evidence e WHERE e.item_id=$1 AND e.lesson_id=l.id)
      UNION ALL SELECT 'submission',s.id,s.version,a.title,s.reviewed_at,left(s.answer_text,3000)||E'\n'||left(COALESCE(s.feedback,''),1900),s.score::float8,NULL::text,NULL::text,(SELECT CASE WHEN a.imported THEN NULL ELSE a.attempt_no END FROM submission_attempts a WHERE a.submission_id=s.id ORDER BY a.attempt_no DESC LIMIT 1) FROM assignment_learning_goals g JOIN assignments a ON a.id=g.assignment_id JOIN submissions s ON s.assignment_id=a.id
       WHERE g.item_id=$1 AND s.reviewed_at IS NOT NULL AND ($4 OR a.teacher_id=$3)
       AND NOT EXISTS(SELECT 1 FROM learning_goal_evidence e WHERE e.item_id=$1 AND e.submission_id=s.id AND e.source_version=s.version)
      UNION ALL SELECT 'assessment',a.id,a.version,a.comment,a.assessed_at,left(a.comment,3000)||E'\n'||left(COALESCE(v.rationale,''),1900),v.score::float8,a.rubric_version,rd.unit_label,NULL::int FROM assessments a JOIN rubric_definitions rd ON rd.version=a.rubric_version JOIN assessment_scores v ON v.assessment_id=a.id AND v.skill=$5
       WHERE $4 AND a.enrollment_id=$2 AND a.status='published' AND NOT EXISTS(SELECT 1 FROM assessment_details r WHERE r.supersedes_id=a.id AND r.status='published')
       AND NOT EXISTS(SELECT 1 FROM learning_goal_evidence e WHERE e.item_id=$1 AND e.assessment_id=a.id)
      ) sources ORDER BY occurred_at DESC,source_kind,source_id LIMIT 30`,
        [goal.id, goal.enrollment_id, actorId, mentor, goal.skill],
      )
    ).rows;
  }
}
