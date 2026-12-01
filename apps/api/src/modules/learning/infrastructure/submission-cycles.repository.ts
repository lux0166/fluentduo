import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

export interface Attempt {
  id: string;
  submission_id: string;
  attempt_no: number;
  source_version: number;
  answer_text: string;
  answer_url: string | null;
  content_r2_key?: string | null;
  content_sha256?: string | null;
  created_at: string;
  imported: boolean;
}
export interface AttemptReview {
  id: string;
  attempt_id: string;
  source_version: number;
  reviewer_id: string;
  reviewer_name: string;
  score: number;
  feedback: string;
  feedback_r2_key?: string | null;
  created_at: string;
  imported: boolean;
  review_count?: number;
}
export interface Revision {
  id: string;
  submission_id: string;
  attempt_id: string;
  attempt_no: number;
  review_id: string;
  request_no: number;
  requested_by: string;
  requested_by_name: string;
  instructions: string;
  due_at: Date;
  created_at: string;
  status: 'open' | 'expired' | 'fulfilled' | 'cancelled';
  fulfilled_attempt_id: string | null;
  cancellation_reason: string | null;
}
const attemptColumns = `a.id,a.submission_id,a.attempt_no,a.source_version,a.answer_text,a.answer_url,a.content_r2_key,a.content_sha256,to_char(a.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,a.imported`;
const reviewColumns = `r.id,r.attempt_id,r.source_version,r.reviewer_id,u.display_name AS reviewer_name,r.score::float8 AS score,r.feedback,r.feedback_r2_key,to_char(r.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,r.imported`;
const revisionColumns = `q.id,a.submission_id,a.id AS attempt_id,a.attempt_no,q.review_id,q.request_no,q.requested_by,u.display_name AS requested_by_name,q.instructions,q.due_at,
 to_char(q.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
 CASE WHEN f.request_id IS NOT NULL THEN 'fulfilled' WHEN c.request_id IS NOT NULL THEN 'cancelled' WHEN q.due_at<=$2 THEN 'expired' ELSE 'open' END AS status,
 f.attempt_id AS fulfilled_attempt_id,c.reason AS cancellation_reason`;
const revisionFrom = `FROM submission_revision_requests q JOIN submission_attempt_reviews r ON r.id=q.review_id JOIN submission_attempts a ON a.id=r.attempt_id
 JOIN users u ON u.id=q.requested_by LEFT JOIN submission_revision_fulfillments f ON f.request_id=q.id LEFT JOIN submission_revision_cancellations c ON c.request_id=q.id`;
@Injectable()
export class SubmissionCyclesRepository {
  async latestAttempt(sql: SqlClient, submissionId: string) {
    return (
      (
        await sql.query<Attempt>(
          `SELECT ${attemptColumns} FROM submission_attempts a WHERE a.submission_id=$1 ORDER BY a.attempt_no DESC LIMIT 1`,
          [submissionId],
        )
      ).rows[0] ?? null
    );
  }
  async attempt(sql: SqlClient, id: string) {
    return (
      (
        await sql.query<Attempt>(
          `SELECT ${attemptColumns} FROM submission_attempts a WHERE a.id=$1`,
          [id],
        )
      ).rows[0] ?? null
    );
  }
  async attempts(sql: SqlClient, submissionId: string, limit: number, beforeId?: string) {
    return (
      await sql.query<Attempt>(
        `SELECT ${attemptColumns} FROM submission_attempts a WHERE a.submission_id=$1 AND ($2::uuid IS NULL OR a.attempt_no<(SELECT attempt_no FROM submission_attempts WHERE id=$2 AND submission_id=$1)) ORDER BY a.attempt_no DESC LIMIT $3`,
        [submissionId, beforeId ?? null, limit],
      )
    ).rows;
  }
  async reviews(sql: SqlClient, attemptId: string, limit: number, beforeId?: string) {
    return (
      await sql.query<AttemptReview>(
        `SELECT ${reviewColumns} FROM submission_attempt_reviews r JOIN users u ON u.id=r.reviewer_id WHERE r.attempt_id=$1 AND ($2::uuid IS NULL OR r.source_version<(SELECT source_version FROM submission_attempt_reviews WHERE id=$2 AND attempt_id=$1)) ORDER BY r.source_version DESC LIMIT $3`,
        [attemptId, beforeId ?? null, limit],
      )
    ).rows;
  }
  async latestReviews(sql: SqlClient, attemptIds: string[]) {
    return (
      await sql.query<AttemptReview>(
        `SELECT DISTINCT ON(r.attempt_id) ${reviewColumns},count(*) OVER(PARTITION BY r.attempt_id)::int AS review_count FROM submission_attempt_reviews r JOIN users u ON u.id=r.reviewer_id WHERE r.attempt_id=ANY($1::uuid[]) ORDER BY r.attempt_id,r.source_version DESC`,
        [attemptIds],
      )
    ).rows;
  }
  async revision(sql: SqlClient, id: string, now: Date) {
    return (
      (
        await sql.query<Revision>(`SELECT ${revisionColumns} ${revisionFrom} WHERE q.id=$1`, [
          id,
          now,
        ])
      ).rows[0] ?? null
    );
  }
  async latestRevisions(sql: SqlClient, attemptIds: string[], now: Date) {
    return (
      await sql.query<Revision>(
        `SELECT DISTINCT ON(a.id) ${revisionColumns} ${revisionFrom} WHERE a.id=ANY($1::uuid[]) ORDER BY a.id,q.request_no DESC`,
        [attemptIds, now],
      )
    ).rows;
  }
  async revisions(
    sql: SqlClient,
    submissionId: string,
    now: Date,
    limit: number,
    beforeId?: string,
  ) {
    return (
      await sql.query<Revision>(
        `SELECT ${revisionColumns} ${revisionFrom} WHERE a.submission_id=$1 AND ($3::uuid IS NULL OR q.request_no<(SELECT request_no FROM submission_revision_requests WHERE id=$3)) ORDER BY q.request_no DESC LIMIT $4`,
        [submissionId, now, beforeId ?? null, limit],
      )
    ).rows;
  }
  async createRevision(
    sql: SqlClient,
    submissionId: string,
    reviewId: string,
    actorId: string,
    instructions: string,
    due: Date,
    now: Date,
  ) {
    const id = randomUUID();
    await sql.query(
      `INSERT INTO submission_revision_requests(id,review_id,request_no,requested_by,instructions,due_at,created_at)
      SELECT $1,$2,COALESCE(MAX(q.request_no),0)+1,$3,$4,$5,$6 FROM submission_revision_requests q JOIN submission_attempt_reviews r ON r.id=q.review_id JOIN submission_attempts a ON a.id=r.attempt_id WHERE a.submission_id=$7`,
      [id, reviewId, actorId, instructions, due, now, submissionId],
    );
    return id;
  }
  async fulfill(sql: SqlClient, requestId: string, attemptId: string) {
    await sql.query(
      'INSERT INTO submission_revision_fulfillments(request_id,attempt_id) VALUES($1,$2)',
      [requestId, attemptId],
    );
  }
  async cancel(sql: SqlClient, id: string, actorId: string, reason: string, now: Date) {
    await sql.query(
      'INSERT INTO submission_revision_cancellations(request_id,cancelled_by,reason,created_at) VALUES($1,$2,$3,$4)',
      [id, actorId, reason, now],
    );
  }
}
