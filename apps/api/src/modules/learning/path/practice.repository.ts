import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { ErrorInput } from './practice.contract';
import type { DuePracticeItem, GoalAssignment } from './practice.policy';
import { LEARNING_ERROR_SOURCE_VALID_SQL } from './path-access';
export interface LearningError {
  id: string;
  enrollment_id: string;
  submission_id: string | null;
  lesson_id: string | null;
  source_version: number;
  competency_code: string;
  excerpt: string;
  correction: string;
  author_id: string;
  status: 'active' | 'archived';
  version: number;
  created_at: string;
}
export interface ErrorRead {
  id: string;
  source_kind: 'submission' | 'lesson';
  source_id: string;
  source_version: number;
  competency_code: string;
  excerpt: string;
  correction: string;
  status: 'active' | 'archived';
  version: number;
  created_at: string;
  source_valid: boolean;
  item_id: string;
  content_id: string;
}
export interface PracticeItem {
  id: string;
  error_id: string;
  content_id: string;
  enrollment_id: string;
  source_version: number;
  submission_id: string | null;
  lesson_id: string | null;
  error_status: 'active' | 'archived';
  content_status: 'draft' | 'published' | 'retired';
  prompt: string;
  options: string[];
  correct_index: number;
  explanation: string;
  title: string;
  estimated_minutes: number;
  stage: number;
  next_due_at: Date;
  last_attempt_id: string | null;
  review_version: number;
}
@Injectable()
export class PracticeRepository {
  async goalAssignments(sql: SqlClient, enrollmentId: string, now: Date) {
    return (
      await sql.query<GoalAssignment>(
        `SELECT a.id AS assignment_id,a.title,a.due_at,c.estimated_minutes
       FROM learning_recommendations r JOIN assignments a ON a.id=r.assignment_id
       JOIN learning_content c ON c.id=r.content_id
       WHERE a.enrollment_id=$1 AND r.kind='task' AND r.status='approved'
         AND c.status='published' AND a.due_at>$2
         AND NOT EXISTS(SELECT 1 FROM submissions s WHERE s.assignment_id=a.id)
         AND NOT EXISTS(
           SELECT 1 FROM practice_items p JOIN learning_error_details e ON e.id=p.error_id
           JOIN practice_reviews pr ON pr.item_id=p.id
           WHERE e.enrollment_id=a.enrollment_id AND p.content_id=c.id
             AND e.status='active' AND pr.next_due_at<=$2 AND ${LEARNING_ERROR_SOURCE_VALID_SQL}
         )
       ORDER BY a.due_at,a.id`,
        [enrollmentId, now],
      )
    ).rows;
  }
  async error(sql: SqlClient, id: string, lock = false) {
    if (lock) await sql.query('SELECT id FROM learning_errors WHERE id=$1 FOR UPDATE', [id]);
    return (
      await sql.query<LearningError>(
        `SELECT id,enrollment_id,submission_id,lesson_id,source_version,competency_code,excerpt,correction,author_id,status,version,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at FROM learning_error_details WHERE id=$1`,
        [id],
      )
    ).rows[0];
  }
  async createError(sql: SqlClient, actorId: string, input: ErrorInput, now: Date) {
    const id = randomUUID(),
      itemId = randomUUID();
    await sql.query(
      `INSERT INTO learning_errors(id,submission_id,lesson_id,source_version,competency_code,excerpt,correction,author_id,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        id,
        input.source_kind === 'submission' ? input.source_id : null,
        input.source_kind === 'lesson' ? input.source_id : null,
        input.source_version,
        input.competency_code,
        input.excerpt,
        input.correction,
        actorId,
        now,
      ],
    );
    await sql.query(
      'INSERT INTO practice_items(id,error_id,content_id,assigned_by,created_at) VALUES($1,$2,$3,$4,$5)',
      [itemId, id, input.content_id, actorId, now],
    );
    await sql.query('INSERT INTO practice_reviews(item_id,stage,next_due_at) VALUES($1,0,$2)', [
      itemId,
      now,
    ]);
    return { id, item_id: itemId };
  }
  async archive(sql: SqlClient, id: string) {
    await sql.query("UPDATE learning_errors SET status='archived',version=version+1 WHERE id=$1", [
      id,
    ]);
  }
  async listErrors(
    sql: SqlClient,
    enrollmentId: string,
    limit: number,
    cursor: { id: string; created_at: string } | null,
  ) {
    return (
      await sql.query<ErrorRead>(
        `SELECT e.id,CASE WHEN e.submission_id IS NULL THEN 'lesson' ELSE 'submission' END AS source_kind,
      COALESCE(e.submission_id,e.lesson_id) AS source_id,e.source_version,e.competency_code,e.excerpt,e.correction,e.status,e.version,
      to_char(e.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,${LEARNING_ERROR_SOURCE_VALID_SQL} AS source_valid,p.id AS item_id,p.content_id
      FROM learning_error_details e JOIN practice_items p ON p.error_id=e.id WHERE e.enrollment_id=$1
      AND($2::timestamptz IS NULL OR(e.created_at,e.id)<($2,$3::uuid)) ORDER BY e.created_at DESC,e.id DESC LIMIT $4`,
        [enrollmentId, cursor?.created_at ?? null, cursor?.id ?? null, limit],
      )
    ).rows;
  }
  async item(sql: SqlClient, id: string, lock = false) {
    if (lock) {
      // Enrollment serializes writers; the immutable item needs no UPDATE privilege.
      await sql.query('SELECT item_id FROM practice_reviews WHERE item_id=$1 FOR UPDATE', [id]);
    }
    return (
      await sql.query<PracticeItem>(
        `SELECT p.id,p.error_id,p.content_id,e.enrollment_id,e.submission_id,e.lesson_id,e.source_version,e.status AS error_status,
      c.status AS content_status,c.prompt,c.options,c.correct_index,c.explanation,c.title,c.estimated_minutes,r.stage,r.next_due_at,r.last_attempt_id,r.version AS review_version
      FROM practice_items p JOIN learning_error_details e ON e.id=p.error_id JOIN learning_content c ON c.id=p.content_id JOIN practice_reviews r ON r.item_id=p.id WHERE p.id=$1`,
        [id],
      )
    ).rows[0];
  }
  async latestAttempt(sql: SqlClient, id: string) {
    return (
      (
        await sql.query<{ id: string; correct: boolean; created_at: Date }>(
          'SELECT a.id,a.correct,a.created_at FROM practice_reviews r JOIN practice_attempts a ON a.id=r.last_attempt_id WHERE r.item_id=$1',
          [id],
        )
      ).rows[0] ?? null
    );
  }
  async attempt(
    sql: SqlClient,
    itemId: string,
    answerIndex: number,
    correct: boolean,
    stage: number,
    due: Date,
    now: Date,
  ) {
    const id = randomUUID();
    await sql.query(
      "INSERT INTO practice_attempts(id,item_id,answer_index,correct,policy_version,created_at) VALUES($1,$2,$3,$4,'review-v1',$5)",
      [id, itemId, answerIndex, correct, now],
    );
    await sql.query(
      'UPDATE practice_reviews SET stage=$2,next_due_at=$3,last_attempt_id=$4,version=version+1 WHERE item_id=$1',
      [itemId, stage, due, id],
    );
    return id;
  }
  async due(sql: SqlClient, enrollmentId: string, now: Date) {
    return (
      await sql.query<DuePracticeItem>(
        `SELECT p.id AS item_id,c.title,c.estimated_minutes,r.next_due_at FROM practice_items p
      JOIN learning_error_details e ON e.id=p.error_id JOIN learning_content c ON c.id=p.content_id JOIN practice_reviews r ON r.item_id=p.id
      WHERE e.enrollment_id=$1 AND e.status='active' AND c.status='published' AND r.next_due_at<=$2 AND ${LEARNING_ERROR_SOURCE_VALID_SQL}
      ORDER BY r.next_due_at,p.id`,
        [enrollmentId, now],
      )
    ).rows;
  }
}
