import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { SkillScore } from '../domain/learning-policy';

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
    return (
      (
        await sql.query<Assessment>(
          `SELECT ${COLUMNS} FROM assessments WHERE id=$1 ${lock ? 'FOR UPDATE' : ''}`,
          [id],
        )
      ).rows[0] ?? null
    );
  }
  async scores(sql: SqlClient, id: string): Promise<SkillScore[]> {
    return (
      await sql.query<SkillScore>(
        `SELECT skill,score::float8 AS score,rationale FROM assessment_scores WHERE assessment_id=$1 ORDER BY skill`,
        [id],
      )
    ).rows;
  }
  async replaceScores(sql: SqlClient, id: string, scores: readonly SkillScore[]) {
    await sql.query('DELETE FROM assessment_scores WHERE assessment_id=$1', [id]);
    for (const score of scores)
      await sql.query(
        'INSERT INTO assessment_scores (assessment_id,skill,score,rationale) VALUES ($1,$2,$3,$4)',
        [id, score.skill, score.score, score.rationale],
      );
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
      `INSERT INTO assessments (id,enrollment_id,lesson_id,assessor_id,rubric_version,assessed_at,comment,supersedes_id,correction_reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        assessmentId,
        data.enrollment_id,
        data.lesson_id,
        data.assessor_id,
        data.rubric_version,
        data.assessed_at,
        data.comment,
        data.supersedes_id ?? null,
        data.correction_reason ?? null,
      ],
    );
    return assessmentId;
  }
  async edit(sql: SqlClient, id: string, comment: string) {
    await sql.query('UPDATE assessments SET comment=$2,version=version+1 WHERE id=$1', [
      id,
      comment,
    ]);
  }
  async publish(sql: SqlClient, id: string, now: Date) {
    await sql.query(
      "UPDATE assessments SET status='published',published_at=$2,version=version+1 WHERE id=$1",
      [id, now],
    );
  }
  async hasSuccessor(sql: SqlClient, id: string, publishedOnly = false) {
    return (
      (
        await sql.query<{ id: string }>(
          `SELECT id FROM assessments WHERE supersedes_id=$1 ${publishedOnly ? "AND status='published'" : ''}`,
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
        `SELECT ${COLUMNS} FROM assessments WHERE enrollment_id=$1 AND ($2 OR status='published') AND ($3::timestamptz IS NULL OR (created_at,id)<($3,$4::uuid)) ORDER BY created_at DESC,id DESC LIMIT $5`,
        [enrollmentId, includeDrafts, before, beforeId, limit],
      )
    ).rows;
  }
  async effective(sql: SqlClient, enrollmentId: string, rubric: string) {
    return (
      await sql.query<Assessment>(
        `SELECT ${COLUMNS} FROM assessments a WHERE a.enrollment_id=$1 AND a.rubric_version=$2 AND a.status='published' AND NOT EXISTS (SELECT 1 FROM assessments replacement WHERE replacement.supersedes_id=a.id AND replacement.status='published') ORDER BY a.assessed_at,a.id`,
        [enrollmentId, rubric],
      )
    ).rows;
  }
}
