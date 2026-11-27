import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { isAdminWithAnyPermission } from '../../../shared/authorization/actor';
import type { Actor } from '../../../shared/authorization/actor';
import type { SqlClient } from '../../../shared/database/database';
import type { CheckpointInput } from '../presentation/learning-cycles.contract';

export interface CheckpointRow {
  id: string;
  enrollment_id: string;
  student_name: string;
  course_title: string;
  baseline_assessment_id: string;
  baseline_assessed_at: Date;
  rubric_version: string;
  plan_id: string | null;
  trigger_kind: 'date' | 'completed_lessons';
  due_date: string | null;
  completed_lessons: number | null;
  baseline_completed_count: number;
  total_completed: number;
  reason: string;
  created_at: string;
  status: 'upcoming' | 'due' | 'completed' | 'cancelled';
  completed_assessment_id: string | null;
  cancellation_reason: string | null;
  plan_revision: number | null;
  plan_goal: string | null;
  plan_total: number;
  plan_completed: number;
}
export interface ResolvedMeasurement {
  root: string;
  id: string;
  assessed_at: Date;
  rubric_version: string;
}
const checkpointQuery = `WITH base AS (
 SELECT c.id,c.enrollment_id,u.display_name AS student_name,e.course_title_snapshot AS course_title,c.baseline_assessment_id,b.assessed_at AS baseline_assessed_at,b.rubric_version,c.plan_id,
 c.trigger_kind,to_char(c.due_date,'YYYY-MM-DD') AS due_date,c.completed_lessons,c.baseline_completed_count,c.reason,
 to_char(c.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,c.created_at AS sort_time,
 o.assessment_id AS completed_assessment_id,x.reason AS cancellation_reason,
 p.revision AS plan_revision,p.goal AS plan_goal
 FROM reassessment_checkpoints c JOIN enrollments e ON e.id=c.enrollment_id JOIN users u ON u.id=e.student_id JOIN assessments b ON b.id=c.baseline_assessment_id
 LEFT JOIN learning_plans p ON p.id=c.plan_id LEFT JOIN reassessment_checkpoint_outcomes o ON o.checkpoint_id=c.id LEFT JOIN reassessment_checkpoint_cancellations x ON x.checkpoint_id=c.id
 WHERE ($1::uuid IS NULL OR c.enrollment_id=$1) AND ($2 OR ($3 AND e.mentor_id=$4 AND e.student_id<>$4) OR ($5 AND e.student_id=$4))
), lesson_counts AS (
 SELECT l.enrollment_id,count(*)::int AS total_completed
 FROM lessons l
 WHERE l.status='completed' AND l.enrollment_id IN (SELECT DISTINCT enrollment_id FROM base)
 GROUP BY l.enrollment_id
), plan_counts AS (
 SELECT i.plan_id,count(*)::int AS plan_total,count(*) FILTER (WHERE g.status='completed')::int AS plan_completed
 FROM learning_plan_items i LEFT JOIN learning_stage_progress g ON g.item_id=i.id
 WHERE i.plan_id IN (SELECT DISTINCT plan_id FROM base WHERE plan_id IS NOT NULL)
 GROUP BY i.plan_id
), states AS (
 SELECT base.*,COALESCE(lc.total_completed,0) AS total_completed,COALESCE(pc.plan_total,0) AS plan_total,COALESCE(pc.plan_completed,0) AS plan_completed,
 CASE WHEN completed_assessment_id IS NOT NULL THEN 'completed' WHEN cancellation_reason IS NOT NULL THEN 'cancelled'
 WHEN (trigger_kind='date' AND due_date<=$6) OR (trigger_kind='completed_lessons' AND COALESCE(lc.total_completed,0)-baseline_completed_count>=completed_lessons) THEN 'due' ELSE 'upcoming' END AS status
 FROM base LEFT JOIN lesson_counts lc ON lc.enrollment_id=base.enrollment_id LEFT JOIN plan_counts pc ON pc.plan_id=base.plan_id
)`;
@Injectable()
export class ReassessmentRepository {
  async list(
    sql: SqlClient,
    actor: Actor,
    enrollmentId: string | null,
    today: string,
    limit: number,
    before?: { id: string; created_at: string } | null,
    status?: string,
  ) {
    return (
      await sql.query<CheckpointRow>(
        `${checkpointQuery} SELECT * FROM states WHERE ($7::text IS NULL OR status=$7) AND ($8::timestamptz IS NULL OR (sort_time,id)<($8,$9::uuid)) ORDER BY sort_time DESC,id DESC LIMIT $10`,
        [
          enrollmentId,
          isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage'),
          actor.roles.includes('teacher'),
          actor.id,
          actor.roles.includes('student'),
          today,
          status ?? null,
          before?.created_at ?? null,
          before?.id ?? null,
          limit,
        ],
      )
    ).rows;
  }
  async get(sql: SqlClient, id: string, today: string) {
    return (
      (
        await sql.query<CheckpointRow>(`${checkpointQuery} SELECT * FROM states WHERE id=$7`, [
          null,
          true,
          false,
          null,
          false,
          today,
          id,
        ])
      ).rows[0] ?? null
    );
  }
  async completedCount(sql: SqlClient, enrollmentId: string) {
    return (
      (
        await sql.query<{ count: number }>(
          "SELECT count(*)::int AS count FROM lessons WHERE enrollment_id=$1 AND status='completed'",
          [enrollmentId],
        )
      ).rows[0]?.count ?? 0
    );
  }
  async options(sql: SqlClient, enrollmentId: string) {
    return (
      await sql.query<{ id: string; assessed_at: Date; rubric_version: string }>(
        `SELECT a.id,a.assessed_at,a.rubric_version FROM assessments a WHERE a.enrollment_id=$1 AND a.status='published' AND NOT EXISTS(SELECT 1 FROM assessment_corrections c WHERE c.assessment_id=a.id) ORDER BY a.assessed_at DESC,a.id DESC LIMIT 30`,
        [enrollmentId],
      )
    ).rows;
  }
  async resolved(sql: SqlClient, ids: string[]) {
    return (
      await sql.query<ResolvedMeasurement>(
        `WITH RECURSIVE versions AS (
 SELECT a.id AS root,a.id,0 AS depth FROM assessments a WHERE a.id=ANY($1::uuid[]) AND a.status='published'
 UNION ALL SELECT v.root,a.id,v.depth+1 FROM versions v JOIN assessment_corrections c ON c.supersedes_id=v.id JOIN assessments a ON a.id=c.assessment_id AND a.status='published'
 ) SELECT DISTINCT ON(v.root) v.root,a.id,a.assessed_at,a.rubric_version FROM versions v JOIN assessments a ON a.id=v.id ORDER BY v.root,v.depth DESC`,
        [ids],
      )
    ).rows;
  }
  async create(
    sql: SqlClient,
    enrollmentId: string,
    actorId: string,
    input: CheckpointInput,
    now: Date,
  ) {
    const id = randomUUID(),
      count = await this.completedCount(sql, enrollmentId);
    const plan = (
      await sql.query<{ id: string }>(
        "SELECT id FROM learning_plans WHERE enrollment_id=$1 AND status='published'",
        [enrollmentId],
      )
    ).rows[0];
    await sql.query(
      `INSERT INTO reassessment_checkpoints(id,enrollment_id,baseline_assessment_id,plan_id,trigger_kind,due_date,completed_lessons,baseline_completed_count,reason,created_by,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [
        id,
        enrollmentId,
        input.baseline_assessment_id,
        plan?.id ?? null,
        input.trigger_kind,
        input.due_date,
        input.completed_lessons,
        count,
        input.reason,
        actorId,
        now,
      ],
    );
    return id;
  }
  async complete(sql: SqlClient, id: string, assessmentId: string, actorId: string, now: Date) {
    await sql.query(
      'INSERT INTO reassessment_checkpoint_outcomes(checkpoint_id,assessment_id,recorded_by,created_at) VALUES($1,$2,$3,$4)',
      [id, assessmentId, actorId, now],
    );
  }
  async usedOutcome(sql: SqlClient, assessmentId: string) {
    return (
      (
        await sql.query(
          'SELECT checkpoint_id FROM reassessment_checkpoint_outcomes WHERE assessment_id=$1',
          [assessmentId],
        )
      ).rowCount !== 0
    );
  }
  async cancel(sql: SqlClient, id: string, actorId: string, reason: string, now: Date) {
    await sql.query(
      'INSERT INTO reassessment_checkpoint_cancellations(checkpoint_id,cancelled_by,reason,created_at) VALUES($1,$2,$3,$4)',
      [id, actorId, reason, now],
    );
  }
}
