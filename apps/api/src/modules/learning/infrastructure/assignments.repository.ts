import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { Skill } from '../domain/learning-policy';

export interface Assignment {
  submission_state:
    'not_submitted' | 'submitted' | 'reviewed' | 'revision_requested' | 'revision_expired';
  action_due_at: Date;
  id: string;
  enrollment_id: string;
  lesson_id: string | null;
  teacher_id: string;
  focus_skill: Skill | null;
  title: string;
  instructions: string;
  content_r2_key?: string | null;
  content_sha256?: string | null;
  due_at: Date;
  version: number;
  created_at: string;
  template_id?: string | null | undefined;
}
export interface SubmissionRecordMeta {
  id: string;
  assignment_id: string;
  submitted_at: Date | null;
  reviewed_at: Date | null;
  version: number;
}
export interface Submission {
  id: string;
  assignment_id: string;
  student_id: string;
  answer_text: string;
  answer_url: string | null;
  content_r2_key?: string | null;
  content_sha256?: string | null;
  submitted_at: Date;
  reviewer_id: string | null;
  reviewed_at: Date | null;
  score: number | null;
  feedback: string | null;
  feedback_r2_key?: string | null;
  version: number;
  attempt_no: number;
  revision_request_id: string | null;
  revision_instructions: string | null;
  revision_due_at: Date | null;
}
const columns = (
  now: string,
) => `a.id,a.enrollment_id,a.lesson_id,a.teacher_id,a.title,a.instructions,a.content_r2_key,a.content_sha256,a.due_at,a.version,to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,a.template_id,
  COALESCE(a.focus_skill,(SELECT CASE WHEN COUNT(DISTINCT i.skill)=1 THEN MIN(i.skill) ELSE NULL END FROM assignment_learning_goals g JOIN learning_plan_items i ON i.id=g.item_id WHERE g.assignment_id=a.id)) AS focus_skill,
  CASE WHEN s.id IS NULL THEN 'not_submitted' WHEN s.revision_request_id IS NOT NULL THEN CASE WHEN s.revision_due_at>COALESCE(${now}::timestamptz,CURRENT_TIMESTAMP) THEN 'revision_requested' ELSE 'revision_expired' END WHEN s.reviewed_at IS NOT NULL THEN 'reviewed' ELSE 'submitted' END AS submission_state,
  COALESCE(s.revision_due_at,a.due_at) AS action_due_at`;
const assignmentFrom =
  'FROM assignment_details a LEFT JOIN submission_details s ON s.assignment_id=a.id';
const SUB_COLUMNS =
  'id,assignment_id,student_id,answer_text,answer_url,content_r2_key,content_sha256,submitted_at,reviewer_id,reviewed_at,score::float8 AS score,feedback,feedback_r2_key,version,attempt_no,revision_request_id,revision_instructions,revision_due_at';
@Injectable()
export class AssignmentsRepository {
  async find(sql: SqlClient, id: string, lock = false, now?: Date) {
    if (lock) await sql.query('SELECT id FROM assignments WHERE id=$1 FOR UPDATE', [id]);
    return (
      (
        await sql.query<Assignment>(`SELECT ${columns('$2')} ${assignmentFrom} WHERE a.id=$1`, [
          id,
          now ?? null,
        ])
      ).rows[0] ?? null
    );
  }
  async list(
    sql: SqlClient,
    filter: {
      enrollmentId: string | null;
      teacherId: string | null;
      mentorOrTeacherId: string | null;
      lessonId: string | null;
      submissionState: Assignment['submission_state'] | null;
      focusSkill: Skill | null;
    },
    limit: number,
    before: string | null,
    beforeId: string | null,
    now?: Date,
  ) {
    return (
      await sql.query<Assignment>(
        `WITH base AS (
          SELECT ${columns('$6')}
          FROM assignment_details a
          JOIN enrollments e ON e.id = a.enrollment_id
          LEFT JOIN submission_details s ON s.assignment_id = a.id
          WHERE ($1::uuid IS NULL OR a.enrollment_id = $1)
            AND ($4::uuid IS NULL OR a.teacher_id = $4)
            AND ($5::uuid IS NULL OR (e.student_id <> $5 AND (a.teacher_id = $5 OR e.mentor_id = $5)))
            AND ($7::uuid IS NULL OR a.lesson_id = $7)
            AND ($2::timestamptz IS NULL OR (a.created_at, a.id) < ($2, $3::uuid))
        )
        SELECT * FROM base
        WHERE ($8::text IS NULL OR submission_state = $8)
          AND ($9::text IS NULL OR focus_skill = $9)
        ORDER BY created_at DESC, id DESC
        LIMIT $10`,
        [
          filter.enrollmentId,
          before,
          beforeId,
          filter.teacherId,
          filter.mentorOrTeacherId,
          now ?? null,
          filter.lessonId,
          filter.submissionState,
          filter.focusSkill,
          limit,
        ],
      )
    ).rows;
  }
  async hasOwned(sql: SqlClient, enrollmentId: string, teacherId: string): Promise<boolean> {
    return (
      (
        await sql.query(
          'SELECT id FROM assignments WHERE enrollment_id=$1 AND teacher_id=$2 AND deleted_at IS NULL LIMIT 1',
          [enrollmentId, teacherId],
        )
      ).rowCount === 1
    );
  }
  async derivedLessonSkill(sql: SqlClient, lessonId: string): Promise<Skill | null> {
    return (
      (
        await sql.query<{ skill: Skill | null }>(
          `SELECT CASE WHEN COUNT(DISTINCT i.skill)=1 THEN MIN(i.skill) ELSE NULL END AS skill
           FROM lesson_learning_goals g JOIN learning_plan_items i ON i.id=g.item_id WHERE g.lesson_id=$1`,
          [lessonId],
        )
      ).rows[0]?.skill ?? null
    );
  }
  async create(
    sql: SqlClient,
    data: {
      enrollment_id: string;
      lesson_id?: string | undefined;
      focus_skill?: Skill | null | undefined;
      title: string;
      instructions: string;
      content_r2_key?: string | null | undefined;
      content_sha256?: string | null | undefined;
      due_at: string;
      template_id?: string | null | undefined;
    },
    actorId: string,
    now: Date,
    explicitId?: string,
  ) {
    const id = explicitId ?? randomUUID();
    await sql.query(
      'INSERT INTO assignments (id,enrollment_id,teacher_id,title,instructions,focus_skill,due_at,created_at,content_r2_key,content_sha256,template_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
      [
        id,
        data.enrollment_id,
        actorId,
        data.title,
        data.instructions,
        data.focus_skill ?? null,
        data.due_at,
        now,
        data.content_r2_key ?? null,
        data.content_sha256 ?? null,
        data.template_id ?? null,
      ],
    );
    if (data.lesson_id)
      await sql.query('INSERT INTO assignment_lessons(assignment_id,lesson_id) VALUES($1,$2)', [
        id,
        data.lesson_id,
      ]);
    return id;
  }
  async update(
    sql: SqlClient,
    id: string,
    data: {
      title: string;
      instructions: string;
      content_r2_key: string | null;
      content_sha256: string | null;
      due_at: Date | string;
      focus_skill: Skill | null;
    },
  ): Promise<void> {
    await sql.query(
      `UPDATE assignments
       SET title=$2, instructions=$3, content_r2_key=$4, content_sha256=$5, due_at=$6, focus_skill=$7, version=version+1
       WHERE id=$1 AND deleted_at IS NULL`,
      [
        id,
        data.title,
        data.instructions,
        data.content_r2_key,
        data.content_sha256,
        data.due_at,
        data.focus_skill,
      ],
    );
  }
  async softDelete(sql: SqlClient, id: string, now: Date): Promise<boolean> {
    const res = await sql.query(
      'UPDATE assignments SET deleted_at=$2, version=version+1 WHERE id=$1 AND deleted_at IS NULL',
      [id, now],
    );
    return (res.rowCount ?? 0) === 1;
  }
  async submissionRecord(
    sql: SqlClient,
    assignmentId: string,
    lock = false,
  ): Promise<SubmissionRecordMeta | null> {
    return (
      (
        await sql.query<SubmissionRecordMeta>(
          `SELECT id, assignment_id, submitted_at, reviewed_at, version
           FROM submissions
           WHERE assignment_id=$1${lock ? ' FOR UPDATE' : ''}`,
          [assignmentId],
        )
      ).rows[0] ?? null
    );
  }
  async createDraftSubmission(
    sql: SqlClient,
    assignmentId: string,
    id = randomUUID(),
  ): Promise<SubmissionRecordMeta> {
    const row = (
      await sql.query<SubmissionRecordMeta>(
        `INSERT INTO submissions (id, assignment_id, answer_text, answer_url, submitted_at, version)
         VALUES ($1, $2, '', NULL, NULL, 1)
         RETURNING id, assignment_id, submitted_at, reviewed_at, version`,
        [id, assignmentId],
      )
    ).rows[0];
    if (!row) throw new Error('Draft submission row missing');
    return row;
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
    existing: Pick<Submission, 'id'> | null,
    revision = false,
    content?: { r2Key: string | null; sha256: string | null },
  ) {
    const r2Key = content?.r2Key ?? null;
    const sha256 = content?.sha256 ?? null;
    if (existing)
      await sql.query(
        `UPDATE submissions SET answer_text=$2,answer_url=$3,submitted_at=$4,content_r2_key=$5,content_sha256=$6,version=version+1${revision ? ',reviewer_id=NULL,reviewed_at=NULL,score=NULL,feedback=NULL,feedback_r2_key=NULL' : ''} WHERE id=$1`,
        [existing.id, answer, url, now, r2Key, sha256],
      );
    else
      await sql.query(
        'INSERT INTO submissions (id,assignment_id,answer_text,answer_url,submitted_at,content_r2_key,content_sha256) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [randomUUID(), assignmentId, answer, url, now, r2Key, sha256],
      );
  }
  async review(
    sql: SqlClient,
    id: string,
    actorId: string,
    score: number,
    feedback: string,
    now: Date,
    feedbackR2Key: string | null = null,
  ) {
    await sql.query(
      'UPDATE submissions SET reviewer_id=$2,score=$3,feedback=$4,feedback_r2_key=$5,reviewed_at=$6,version=version+1 WHERE id=$1',
      [id, actorId, score, feedback, feedbackR2Key, now],
    );
  }
}
