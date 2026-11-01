import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

export interface ImprovementRow {
  id: string;
  baseline_observation_id: string;
  reason: string;
  version: number;
  created_at: string;
  criterion_id: string;
  criterion_label: string;
  competency_code: string;
  plan_id: string;
  enrollment_id: string;
  student_id: string;
  plan_status: string;
  after_observation_id: string | null;
  result: 'improved' | 'not_improved' | 'cancelled' | null;
  closure_reason: string | null;
  closure_at: Date | null;
  mentor_id: string | null;
}
export interface ImprovementTaskRow {
  cycle_id: string;
  phase: 'practice' | 'reassessment';
  assignment_id: string;
  content_id: string;
  title: string;
  due_at: Date;
  submission_id: string | null;
  submission_version: number | null;
  reviewed: boolean;
}
const CYCLE_SELECT = `SELECT x.id,x.baseline_observation_id,x.reason,x.version,
 to_char(x.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
 c.id AS criterion_id,c.label AS criterion_label,c.competency_code,c.plan_id,p.enrollment_id,e.student_id,p.status AS plan_status,
 close.after_observation_id,close.result,close.reason AS closure_reason,close.created_at AS closure_at,close.mentor_id
 FROM learning_improvement_cycles x JOIN criterion_observations o ON o.id=x.baseline_observation_id
 JOIN learning_criteria c ON c.id=o.criterion_id JOIN learning_plans p ON p.id=c.plan_id
 JOIN enrollments e ON e.id=p.enrollment_id LEFT JOIN learning_improvement_closures close ON close.cycle_id=x.id`;
@Injectable()
export class ImprovementRepository {
  async find(sql: SqlClient, id: string, lock = false) {
    if (lock)
      await sql.query('SELECT id FROM learning_improvement_cycles WHERE id=$1 FOR UPDATE', [id]);
    return (await sql.query<ImprovementRow>(`${CYCLE_SELECT} WHERE x.id=$1`, [id])).rows[0];
  }
  async list(
    sql: SqlClient,
    enrollmentId: string,
    limit: number,
    after: { created_at: string; id: string } | null,
  ) {
    return (
      await sql.query<ImprovementRow>(
        `${CYCLE_SELECT} WHERE p.enrollment_id=$1
      AND ($2::timestamptz IS NULL OR (x.created_at,x.id)<($2,$3::uuid))
      ORDER BY x.created_at DESC,x.id DESC LIMIT $4`,
        [enrollmentId, after?.created_at ?? null, after?.id ?? null, limit],
      )
    ).rows;
  }
  async tasks(sql: SqlClient, ids: readonly string[]) {
    return (
      await sql.query<ImprovementTaskRow>(
        `SELECT t.cycle_id,t.phase,t.assignment_id,t.content_id,a.title,a.due_at,
      s.id AS submission_id,s.version AS submission_version,(s.reviewed_at IS NOT NULL) AS reviewed
      FROM learning_improvement_tasks t JOIN assignments a ON a.id=t.assignment_id
      LEFT JOIN submissions s ON s.assignment_id=a.id WHERE t.cycle_id=ANY($1::uuid[])
      ORDER BY t.cycle_id,t.phase`,
        [ids],
      )
    ).rows;
  }
  async hasOpen(sql: SqlClient, criterionId: string) {
    return (
      (
        await sql.query(
          `SELECT x.id FROM learning_improvement_cycles x
      JOIN criterion_observations o ON o.id=x.baseline_observation_id
      WHERE o.criterion_id=$1 AND NOT EXISTS(SELECT 1 FROM learning_improvement_closures c WHERE c.cycle_id=x.id) LIMIT 1`,
          [criterionId],
        )
      ).rowCount === 1
    );
  }
  async exposure(sql: SqlClient, studentId: string) {
    return (
      await sql.query<{ text: string }>(
        `SELECT content.prompt AS text FROM practice_items i
      JOIN learning_error_details d ON d.id=i.error_id JOIN enrollments e ON e.id=d.enrollment_id
      JOIN learning_content content ON content.id=i.content_id WHERE e.student_id=$1
      UNION SELECT content.prompt FROM learning_recommendations r JOIN learning_plans p ON p.id=r.base_plan_id
      JOIN enrollments e ON e.id=p.enrollment_id JOIN learning_content content ON content.id=r.content_id
      WHERE e.student_id=$1 AND r.status='approved'
      UNION SELECT content.prompt FROM learning_improvement_tasks t JOIN assignments a ON a.id=t.assignment_id
      JOIN enrollments e ON e.id=a.enrollment_id JOIN learning_content content ON content.id=t.content_id WHERE e.student_id=$1
      UNION SELECT a.instructions FROM assignments a JOIN enrollments e ON e.id=a.enrollment_id WHERE e.student_id=$1`,
        [studentId],
      )
    ).rows.map((r) => r.text);
  }
  async candidates(sql: SqlClient, code: string, after: { created_at: string; id: string } | null) {
    return (
      await sql.query<{
        id: string;
        title: string;
        prompt: string;
        options: string[];
        estimated_minutes: number;
        version: number;
        created_at: string;
      }>(
        `SELECT id,title,prompt,options,estimated_minutes,version,
      to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
      FROM learning_content WHERE competency_code=$1 AND status='published' AND support_level='independent'
      AND ($2::timestamptz IS NULL OR (created_at,id)<($2,$3::uuid)) ORDER BY created_at DESC,id DESC`,
        [code, after?.created_at ?? null, after?.id ?? null],
      )
    ).rows;
  }
  async lockTasks(sql: SqlClient, id: string) {
    await sql.query(
      `SELECT a.id FROM assignments a JOIN learning_improvement_tasks t ON t.assignment_id=a.id
      WHERE t.cycle_id=$1 ORDER BY a.id FOR SHARE OF a`,
      [id],
    );
    await sql.query(
      `SELECT s.id FROM submissions s JOIN learning_improvement_tasks t ON t.assignment_id=s.assignment_id
      WHERE t.cycle_id=$1 ORDER BY s.id FOR SHARE OF s`,
      [id],
    );
  }
  async practiceEvidence(sql: SqlClient, id: string) {
    return (
      await sql.query<{ source_version: number }>(
        `SELECT s.version AS source_version FROM submissions s
      JOIN learning_improvement_tasks t ON t.assignment_id=s.assignment_id WHERE t.cycle_id=$1
      AND t.phase='practice' AND s.reviewed_at IS NOT NULL`,
        [id],
      )
    ).rows[0];
  }
  async releaseSnapshot(sql: SqlClient, id: string) {
    return (
      await sql.query<{ practice_version: number }>(
        "SELECT practice_version FROM learning_improvement_tasks WHERE cycle_id=$1 AND phase='reassessment'",
        [id],
      )
    ).rows[0];
  }
  async close(
    sql: SqlClient,
    id: string,
    after: string | null,
    result: string,
    reason: string,
    mentor: string,
    now: Date,
  ) {
    await sql.query(
      `INSERT INTO learning_improvement_closures(cycle_id,after_observation_id,result,reason,mentor_id,created_at)
      VALUES($1,$2,$3,$4,$5,$6)`,
      [id, after, result, reason, mentor, now],
    );
    await this.advance(sql, id);
  }
  async advance(sql: SqlClient, id: string) {
    await sql.query('UPDATE learning_improvement_cycles SET version=version+1 WHERE id=$1', [id]);
  }
}
