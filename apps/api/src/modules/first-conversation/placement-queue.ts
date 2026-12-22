import { livePlacementEnabled } from '../../shared/config/placement-canary';
import type { AppConfig } from '../../shared/config/app-config';
import type { SqlClient } from '../../shared/database/database';
import { AppError } from '../../shared/errors/app-error';

export function workerEnabled(config: AppConfig) {
  const env = config.env;
  return (
    env.PLACEMENT_WORKER_ENABLED &&
    (env.NODE_ENV !== 'production' || livePlacementEnabled(env)) &&
    env.FIRST_CONVERSATION_ENABLED &&
    env.FIRST_CONVERSATION_ASSESSMENT_ENABLED
  );
}

// The immutable submission keys writing and reading. A preview follows changes
// to the assessment projection, including a newly scored writing result.
export async function enqueuePlacement(sql: SqlClient, attemptId?: string, roster?: string[]) {
  await sql.query(
    `
 INSERT INTO placement_jobs(attempt_id,kind,input_revision,rater_slot)
 SELECT p.id,w.kind,w.rev,w.slot
 FROM placement_attempts p
 JOIN placement_submissions s ON s.attempt_id=p.id
 JOIN first_conversation_assessments a ON a.active_attempt_id=p.id AND a.student_id=p.student_id
 CROSS JOIN LATERAL (VALUES
 ('rate_reading_before',s.input_revision,'A'),
 ('rate_reading_before',s.input_revision,'B'),
 ('stage1_preview',a.evidence_revision,'system')
 ) w(kind,rev,slot)
 WHERE ($1::uuid IS NULL OR p.id=$1) AND ($2::uuid[] IS NULL OR p.student_id=ANY($2)) AND p.state='submitted' AND p.revision=s.input_revision+1
 AND NOT EXISTS(SELECT 1 FROM placement_decisions d WHERE d.attempt_id=p.id AND d.status='confirmed')
 AND NOT EXISTS(SELECT 1 FROM placement_jobs j WHERE j.attempt_id=p.id AND j.kind=w.kind
 AND j.input_revision=w.rev AND j.rater_slot=w.slot)
 ORDER BY p.created_at,p.id,w.kind,w.slot LIMIT 60
 ON CONFLICT DO NOTHING`,
    [attemptId ?? null, roster ?? null],
  );
}

// A classroom observation changes the review revision but not the immutable writing
// submission. Only the writing job can follow these revisions. Existing decisions
// without the two-skill verification scope still fence every job.
export function eligibleEvidence(kind: 'j.kind' | '$5') {
  return `((p.revision=s.input_revision+1 AND NOT EXISTS(
   SELECT 1 FROM placement_decisions d WHERE d.attempt_id=p.id AND d.status='confirmed'))
 OR (${kind}='grade_writing' AND p.revision>s.input_revision+1
   AND EXISTS(SELECT 1 FROM placement_observations o WHERE o.attempt_id=p.id AND o.revision=p.revision)
   AND NOT EXISTS(SELECT 1 FROM placement_decisions d WHERE d.attempt_id=p.id AND d.status='confirmed'
     AND (d.recommendation->>'scope' IS DISTINCT FROM 'reading_speaking' OR d.evidence_version<>p.revision))))`;
}

// Caller already holds the current student's assessment row. Concurrent retries
// collapse into the same row, without replacing a live lease or a scored result.
export async function retryWriting(sql: SqlClient, id: string) {
  const row = (
    await sql.query<{ state: string }>(
      `SELECT j.state FROM placement_jobs j
 JOIN placement_submissions s ON s.attempt_id=j.attempt_id AND s.input_revision=j.input_revision
 JOIN placement_attempts p ON p.id=s.attempt_id
 WHERE j.attempt_id=$1 AND j.kind='grade_writing' AND j.rater_slot='system'
 AND p.state='submitted' AND ${eligibleEvidence('j.kind')}
 FOR UPDATE OF j`,
      [id],
    )
  ).rows[0];
  if (!row || row.state === 'done') throw new AppError(409, 'INVALID_STATE');
  if (row.state === 'pending') return;
  await sql.query(
    `UPDATE placement_jobs SET state='pending',run_after=now(),
 tries=CASE WHEN state='failed' OR tries>=4 THEN 0 ELSE tries END,last_error_code=NULL,
 lease_until=NULL,lease_token=NULL
 WHERE attempt_id=$1 AND kind='grade_writing' AND rater_slot='system' AND (state IN ('retryable','failed') OR (state='running' AND lease_until<=now()))`,
    [id],
  );
}
