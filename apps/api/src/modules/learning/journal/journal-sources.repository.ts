import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import { containsPattern } from '../../../shared/database/search';
import { AppError } from '../../../shared/errors/app-error';
import type { Lesson } from '../../scheduling/scheduling.public';
import { LEARNING_ERROR_SOURCE_VALID_SQL, lockEvidence } from '../path/path-access';
import type { JournalSource, SourceQuery } from './journal.contract';

interface Candidate extends JournalSource {
  created_at: string;
}
type Cursor = { id: string; created_at: string } | null;
const time = (column: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
@Injectable()
export class JournalSourcesRepository {
  async list(
    sql: SqlClient,
    lesson: Lesson,
    teacherId: string,
    mentor: boolean,
    input: SourceQuery,
    cursor: Cursor,
  ) {
    const values: unknown[] = [
      lesson.enrollment_id,
      containsPattern(input.q),
      cursor?.created_at ?? null,
      cursor?.id ?? null,
      input.limit + 1,
    ];
    if (input.kind === 'criterion')
      return (
        await sql.query<Candidate>(
          `SELECT c.id,'criterion'::text AS kind,c.label,p.version,TRUE AS is_current,${time('p.created_at')} AS created_at
      FROM learning_criteria c JOIN learning_plans p ON p.id=c.plan_id WHERE p.enrollment_id=$1 AND p.status='published'
      AND ($2::text IS NULL OR c.label ILIKE $2) AND ($3::timestamptz IS NULL OR (p.created_at,c.id)<($3::timestamptz,$4::uuid))
      ORDER BY p.created_at DESC,c.id DESC LIMIT $5`,
          values,
        )
      ).rows;
    if (input.kind === 'error')
      return (
        await sql.query<Candidate>(
          `SELECT e.id,'error'::text AS kind,e.excerpt AS label,e.version,TRUE AS is_current,${time('e.created_at')} AS created_at
      FROM learning_error_details e WHERE e.enrollment_id=$1 AND e.status='active' AND ${LEARNING_ERROR_SOURCE_VALID_SQL}
      AND ($2::text IS NULL OR e.excerpt ILIKE $2) AND ($3::timestamptz IS NULL OR (e.created_at,e.id)<($3::timestamptz,$4::uuid))
      ORDER BY e.created_at DESC,e.id DESC LIMIT $5`,
          values,
        )
      ).rows;
    return (
      await sql.query<Candidate>(
        `SELECT a.id,'assignment'::text AS kind,a.title AS label,a.version,TRUE AS is_current,${time('a.created_at')} AS created_at
      FROM assignment_details a WHERE a.enrollment_id=$1 AND ($6 OR (a.teacher_id=$7 AND a.lesson_id=$8))
      AND ($2::text IS NULL OR a.title ILIKE $2) AND ($3::timestamptz IS NULL OR (a.created_at,a.id)<($3::timestamptz,$4::uuid))
      ORDER BY a.created_at DESC,a.id DESC LIMIT $5`,
        [...values, mentor, teacherId, lesson.id],
      )
    ).rows;
  }
  async resolve(
    sql: SqlClient,
    lesson: Lesson,
    teacherId: string,
    mentor: boolean,
    ref: Pick<JournalSource, 'kind' | 'id' | 'version'>,
  ): Promise<JournalSource> {
    let row: { id: string; version: number; label: string } | undefined;
    if (ref.kind === 'criterion') {
      row = (
        await sql.query<{ id: string; version: number; label: string }>(
          `SELECT c.id,p.version,c.label FROM learning_criteria c JOIN learning_plans p ON p.id=c.plan_id WHERE c.id=$1 AND p.enrollment_id=$2 AND p.status='published' FOR SHARE OF p`,
          [ref.id, lesson.enrollment_id],
        )
      ).rows[0];
    } else if (ref.kind === 'error') {
      await sql.query(
        'SELECT base.id FROM learning_errors base JOIN learning_error_details detail ON detail.id=base.id WHERE base.id=$1 AND detail.enrollment_id=$2 FOR SHARE OF base',
        [ref.id, lesson.enrollment_id],
      );
      const source = (
        await sql.query<{ submission_id: string | null; lesson_id: string | null }>(
          `SELECT submission_id,lesson_id FROM learning_error_details WHERE id=$1 AND enrollment_id=$2`,
          [ref.id, lesson.enrollment_id],
        )
      ).rows[0];
      if (source?.submission_id) await lockEvidence(sql, 'submission', source.submission_id);
      else if (source?.lesson_id) await lockEvidence(sql, 'lesson', source.lesson_id);
      row = (
        await sql.query<{ id: string; version: number; label: string }>(
          `SELECT e.id,e.version,e.excerpt AS label FROM learning_error_details e WHERE e.id=$1 AND e.enrollment_id=$2 AND e.status='active' AND ${LEARNING_ERROR_SOURCE_VALID_SQL}`,
          [ref.id, lesson.enrollment_id],
        )
      ).rows[0];
    } else {
      await sql.query(
        'SELECT base.id FROM assignments base JOIN assignment_details detail ON detail.id=base.id WHERE base.id=$1 AND detail.enrollment_id=$2 AND ($3 OR (detail.teacher_id=$4 AND detail.lesson_id=$5)) FOR SHARE OF base',
        [ref.id, lesson.enrollment_id, mentor, teacherId, lesson.id],
      );
      row = (
        await sql.query<{ id: string; version: number; label: string }>(
          `SELECT id,version,title AS label FROM assignment_details WHERE id=$1 AND enrollment_id=$2 AND ($3 OR (teacher_id=$4 AND lesson_id=$5))`,
          [ref.id, lesson.enrollment_id, mentor, teacherId, lesson.id],
        )
      ).rows[0];
    }
    if (!row || row.version !== ref.version) throw new AppError(409, 'STALE_LEARNING_SOURCE');
    return { ...row, kind: ref.kind, is_current: true };
  }
}
