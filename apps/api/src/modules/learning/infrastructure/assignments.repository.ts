import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

export interface Assignment {
  id: string;
  enrollment_id: string;
  lesson_id: string | null;
  teacher_id: string;
  title: string;
  instructions: string;
  due_at: Date;
  version: number;
  created_at: string;
}
export interface Submission {
  id: string;
  assignment_id: string;
  student_id: string;
  answer_text: string;
  answer_url: string | null;
  submitted_at: Date;
  reviewer_id: string | null;
  reviewed_at: Date | null;
  score: number | null;
  feedback: string | null;
  version: number;
}
const COLUMNS = `id,enrollment_id,lesson_id,teacher_id,title,instructions,due_at,version,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`;
const SUB_COLUMNS =
  'id,assignment_id,student_id,answer_text,answer_url,submitted_at,reviewer_id,reviewed_at,score::float8 AS score,feedback,version';
@Injectable()
export class AssignmentsRepository {
  async find(sql: SqlClient, id: string, lock = false) {
    if (lock) await sql.query('SELECT id FROM assignments WHERE id=$1 FOR UPDATE', [id]);
    return (
      (await sql.query<Assignment>(`SELECT ${COLUMNS} FROM assignment_details WHERE id=$1`, [id]))
        .rows[0] ?? null
    );
  }
  async list(
    sql: SqlClient,
    enrollmentId: string,
    limit: number,
    before: string | null,
    beforeId: string | null,
    teacherId: string | null = null,
  ) {
    return (
      await sql.query<Assignment>(
        `SELECT ${COLUMNS} FROM assignment_details WHERE enrollment_id=$1 AND ($2::timestamptz IS NULL OR (created_at,id)<($2,$3::uuid)) AND ($5::uuid IS NULL OR teacher_id=$5) ORDER BY created_at DESC,id DESC LIMIT $4`,
        [enrollmentId, before, beforeId, limit, teacherId],
      )
    ).rows;
  }
  async hasOwned(sql: SqlClient, enrollmentId: string, teacherId: string): Promise<boolean> {
    return (
      (
        await sql.query(
          'SELECT id FROM assignments WHERE enrollment_id=$1 AND teacher_id=$2 LIMIT 1',
          [enrollmentId, teacherId],
        )
      ).rowCount === 1
    );
  }
  async create(
    sql: SqlClient,
    data: {
      enrollment_id: string;
      lesson_id?: string | undefined;
      title: string;
      instructions: string;
      due_at: string;
    },
    actorId: string,
    now: Date,
  ) {
    const id = randomUUID();
    await sql.query(
      'INSERT INTO assignments (id,enrollment_id,teacher_id,title,instructions,due_at,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)',
      [id, data.enrollment_id, actorId, data.title, data.instructions, data.due_at, now],
    );
    if (data.lesson_id)
      await sql.query('INSERT INTO assignment_lessons(assignment_id,lesson_id) VALUES($1,$2)', [
        id,
        data.lesson_id,
      ]);
    return id;
  }
  async submission(sql: SqlClient, assignmentId: string, lock = false) {
    if (lock)
      await sql.query('SELECT id FROM submissions WHERE assignment_id=$1 FOR UPDATE', [
        assignmentId,
      ]);
    return (
      (
        await sql.query<Submission>(
          `SELECT ${SUB_COLUMNS} FROM submission_details WHERE assignment_id=$1`,
          [assignmentId],
        )
      ).rows[0] ?? null
    );
  }
  async submissionById(sql: SqlClient, id: string) {
    return (
      (
        await sql.query<Submission>(`SELECT ${SUB_COLUMNS} FROM submission_details WHERE id=$1`, [
          id,
        ])
      ).rows[0] ?? null
    );
  }
  async submit(
    sql: SqlClient,
    assignmentId: string,
    answer: string,
    url: string | null,
    now: Date,
    existing: Submission | null,
  ) {
    if (existing)
      await sql.query(
        'UPDATE submissions SET answer_text=$2,answer_url=$3,submitted_at=$4,version=version+1 WHERE id=$1',
        [existing.id, answer, url, now],
      );
    else
      await sql.query(
        'INSERT INTO submissions (id,assignment_id,answer_text,answer_url,submitted_at) VALUES ($1,$2,$3,$4,$5)',
        [randomUUID(), assignmentId, answer, url, now],
      );
  }
  async review(
    sql: SqlClient,
    id: string,
    actorId: string,
    score: number,
    feedback: string,
    now: Date,
  ) {
    await sql.query(
      'UPDATE submissions SET reviewer_id=$2,score=$3,feedback=$4,reviewed_at=$5,version=version+1 WHERE id=$1',
      [id, actorId, score, feedback, now],
    );
  }
}
