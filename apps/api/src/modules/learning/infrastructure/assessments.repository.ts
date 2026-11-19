import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { SkillScore } from '../domain/learning-policy';
import type { CriterionScoreDetail, CriterionScoreInput } from '../domain/rubrics';

export interface Assessment {
  id: string;
  enrollment_id: string;
  lesson_id: string | null;
  assessor_id: string;
  rubric_version: string;
  status: 'draft' | 'published';
  assessed_at: Date;
  published_at: Date | null;
  supersedes_id: string | null;
  correction_reason: string | null;
  comment: string;
  version: number;
  created_at: string;
}
const COLUMNS = `id,enrollment_id,lesson_id,assessor_id,rubric_version,status,assessed_at,published_at,supersedes_id,correction_reason,comment,version,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`;
@Injectable()
export class AssessmentsRepository {
  async find(sql: SqlClient, id: string, lock = false) {
    if (lock) await sql.query('SELECT id FROM assessments WHERE id=$1 FOR UPDATE', [id]);
    return (
      (await sql.query<Assessment>(`SELECT ${COLUMNS} FROM assessment_details WHERE id=$1`, [id]))
        .rows[0] ?? null
    );
  }
  async scores(sql: SqlClient, id: string): Promise<SkillScore[]> {
    return (await this.scoresFor(sql, [id])).get(id) ?? [];
  }
  async scoresFor(sql: SqlClient, ids: readonly string[]): Promise<Map<string, SkillScore[]>> {
    const grouped = new Map<string, SkillScore[]>();
    if (!ids.length) return grouped;
    const rows = await sql.query<SkillScore & { assessment_id: string }>(
      `SELECT assessment_id,skill,score::float8 AS score,rationale FROM assessment_scores WHERE assessment_id=ANY($1::uuid[]) ORDER BY assessment_id,skill`,
      [ids],
    );
    for (const { assessment_id, ...score } of rows.rows) {
      const scores = grouped.get(assessment_id) ?? [];
      scores.push(score);
      grouped.set(assessment_id, scores);
    }
    return grouped;
  }
  async replaceScores(sql: SqlClient, id: string, scores: readonly SkillScore[]) {
    await sql.query('DELETE FROM assessment_scores WHERE assessment_id=$1', [id]);
    for (const score of scores)
      await sql.query(
        'INSERT INTO assessment_scores (assessment_id,skill,score,rationale) VALUES ($1,$2,$3,$4)',
        [id, score.skill, score.score, score.rationale],
      );
  }
  async criterionScores(sql: SqlClient, id: string): Promise<CriterionScoreDetail[]> {
    return (await this.criterionScoresFor(sql, [id])).get(id) ?? [];
  }
  async criterionScoresFor(
    sql: SqlClient,
    ids: readonly string[],
  ): Promise<Map<string, CriterionScoreDetail[]>> {
    const grouped = new Map<string, CriterionScoreDetail[]>();
    if (!ids.length) return grouped;
    const rows = await sql.query<CriterionScoreDetail & { assessment_id: string }>(
      `SELECT acs.assessment_id,
              acs.criterion_id,
              rc.skill,
              rc.task_code,
              rc.criterion_code,
              rc.title,
              acs.score::float8 AS score,
              acs.rationale
       FROM assessment_criterion_scores acs
       JOIN rubric_criteria rc ON rc.id = acs.criterion_id
       WHERE acs.assessment_id = ANY($1::uuid[])
       ORDER BY acs.assessment_id,
         CASE rc.skill
           WHEN 'listening' THEN 1
           WHEN 'speaking' THEN 2
           WHEN 'reading' THEN 3
           WHEN 'writing' THEN 4
           ELSE 5
         END,
         rc.display_order`,
      [ids],
    );
    for (const { assessment_id, ...item } of rows.rows) {
      const list = grouped.get(assessment_id) ?? [];
      list.push(item);
      grouped.set(assessment_id, list);
    }
    return grouped;
  }
  async replaceCriterionScores(sql: SqlClient, id: string, scores: readonly CriterionScoreInput[]) {
    await sql.query('DELETE FROM assessment_criterion_scores WHERE assessment_id=$1', [id]);
    for (const item of scores) {
      await sql.query(
        'INSERT INTO assessment_criterion_scores (assessment_id,criterion_id,score,rationale) VALUES ($1,$2,$3,$4)',
        [id, item.criterion_id, item.score, item.rationale],
      );
    }
  }
  async create(
    sql: SqlClient,
    data: {
      enrollment_id: string;
      lesson_id: string | null;
      assessor_id: string;
      rubric_version: string;
      assessed_at: Date;
      comment: string;
      supersedes_id?: string;
      correction_reason?: string;
    },
  ) {
    const assessmentId = randomUUID();
    await sql.query(
      `INSERT INTO assessments (id,enrollment_id,assessor_id,rubric_version,assessed_at,comment) VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        assessmentId,
        data.enrollment_id,
        data.assessor_id,
        data.rubric_version,
        data.assessed_at,
        data.comment,
      ],
    );
    if (data.lesson_id)
      await sql.query('INSERT INTO assessment_lessons(assessment_id,lesson_id) VALUES($1,$2)', [
        assessmentId,
        data.lesson_id,
      ]);
    if (data.supersedes_id)
      await sql.query(
        'INSERT INTO assessment_corrections(assessment_id,supersedes_id,reason) VALUES($1,$2,$3)',
        [assessmentId, data.supersedes_id, data.correction_reason],
      );
    return assessmentId;
  }
  async edit(sql: SqlClient, id: string, assessorId: string, comment: string) {
    await sql.query(
      'UPDATE assessments SET assessor_id=$2,comment=$3,version=version+1 WHERE id=$1',
      [id, assessorId, comment],
    );
  }
  async publish(sql: SqlClient, id: string, assessorId: string, now: Date) {
    await sql.query(
      "UPDATE assessments SET assessor_id=$2,status='published',published_at=$3,version=version+1 WHERE id=$1",
      [id, assessorId, now],
    );
  }
  async hasSuccessor(sql: SqlClient, id: string, publishedOnly = false) {
    return (
      (
        await sql.query<{ id: string }>(
          `SELECT id FROM assessment_details WHERE supersedes_id=$1 ${publishedOnly ? "AND status='published'" : ''}`,
          [id],
        )
      ).rows.length > 0
    );
  }
  async list(
    sql: SqlClient,
    enrollmentId: string,
    includeDrafts: boolean,
    limit: number,
    before: string | null,
    beforeId: string | null,
  ) {
    return (
      await sql.query<Assessment>(
        `SELECT ${COLUMNS} FROM assessment_details WHERE enrollment_id=$1 AND ($2 OR status='published') AND ($3::timestamptz IS NULL OR (created_at,id)<($3,$4::uuid)) ORDER BY created_at DESC,id DESC LIMIT $5`,
        [enrollmentId, includeDrafts, before, beforeId, limit],
      )
    ).rows;
  }
  async effective(sql: SqlClient, enrollmentId: string, rubric: string) {
    return (
      await sql.query<Assessment>(
        `SELECT ${COLUMNS} FROM assessment_details a WHERE a.enrollment_id=$1 AND a.rubric_version=$2 AND a.status='published' AND NOT EXISTS (SELECT 1 FROM assessment_details replacement WHERE replacement.supersedes_id=a.id AND replacement.status='published') ORDER BY a.assessed_at,a.id`,
        [enrollmentId, rubric],
      )
    ).rows;
  }
  async latestActiveRubricVersion(sql: SqlClient, enrollmentId: string): Promise<string | null> {
    return (
      (
        await sql.query<{ rubric_version: string }>(
          `SELECT a.rubric_version
           FROM assessment_details a
           JOIN rubric_definitions d ON d.version=a.rubric_version
           WHERE a.enrollment_id=$1 AND a.status='published' AND d.active=TRUE
             AND NOT EXISTS (SELECT 1 FROM assessment_details r WHERE r.supersedes_id=a.id AND r.status='published')
           ORDER BY a.assessed_at DESC,a.id DESC LIMIT 1`,
          [enrollmentId],
        )
      ).rows[0]?.rubric_version ?? null
    );
  }
}
