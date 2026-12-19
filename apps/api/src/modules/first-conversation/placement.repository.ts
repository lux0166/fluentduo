import { DatabaseError } from 'pg';
import type { Transaction } from '../../shared/database/database';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import type { TaskScore } from './placement-task.policy';

export interface SubmissionRef {
  attempt_id: string;
  input_revision: number;
  submitted_at: Date;
}

/** The service resolves the student, frozen form and objective result on the server. */
export interface PlacementSubmission {
  studentId: string;
  snapshotHash: string;
  formSnapshot: object;
  responses: Readonly<Record<string, string>>;
  writingDrafts: { task1: string; task2: string };
  objectiveResult: object;
  /** Validated per task by the scoring policy, including minimum word count. */
  writingEligible?: boolean;
}

/** Caller owns the transaction, including updates to the legacy assessment projection. */
export async function saveSubmission(
  tx: Transaction,
  attemptId: string,
  revision: number,
  payload: PlacementSubmission,
): Promise<SubmissionRef> {
  const attempt = required(
    (
      await tx.query<{
        state: string;
        revision: number;
        snapshot_hash: string;
      }>(
        `SELECT state, revision, snapshot_hash FROM placement_attempts
      WHERE id=$1 AND student_id=$2 AND source IN ('ai','bank') FOR UPDATE`,
        [attemptId, payload.studentId],
      )
    ).rows[0],
  );

  if (attempt.snapshot_hash !== payload.snapshotHash) throw new AppError(409, 'VERSION_CONFLICT');
  const input = [
    attemptId,
    revision,
    JSON.stringify(payload.formSnapshot),
    JSON.stringify(payload.responses),
    JSON.stringify(payload.writingDrafts),
  ];
  // Compare the submitted input, not a recomputed result or a transient HTTP replay key.
  if (attempt.state !== 'open') {
    const replay = await tx.query<SubmissionRef>(
      `SELECT attempt_id, input_revision, submitted_at FROM placement_submissions
        WHERE attempt_id=$1 AND input_revision=$2 AND form_snapshot=$3::jsonb
          AND responses=$4::jsonb AND writing_drafts=$5::jsonb`,
      input,
    );
    if (!replay.rows[0]) throw new AppError(409, 'VERSION_CONFLICT');
    return replay.rows[0];
  }

  checkVersion(attempt.revision, revision);
  const saved = required(
    (
      await tx.query<SubmissionRef>(
        `INSERT INTO placement_submissions
       (attempt_id, input_revision, form_snapshot, responses, writing_drafts, objective_result)
     VALUES ($1,$2,$3,$4,$5,$6)
     RETURNING attempt_id, input_revision, submitted_at`,
        [...input, JSON.stringify(payload.objectiveResult)],
      )
    ).rows[0],
  );
  await tx.query(
    `UPDATE placement_attempts SET state='submitted', submitted_at=CURRENT_TIMESTAMP, revision=revision+1
      WHERE id=$1`,
    [attemptId],
  );
  if (
    payload.writingEligible ??
    (payload.writingDrafts.task1.trim() || payload.writingDrafts.task2.trim())
  ) {
    await tx.query(
      `INSERT INTO placement_jobs (attempt_id, kind, input_revision, rater_slot)
       VALUES ($1,'grade_writing',$2,'system')`,
      [attemptId, revision],
    );
  }
  return saved;
}

export interface PlacementObservation {
  attemptId: string;
  /** Taken from the authenticated teacher, never from the HTTP body. */
  teacherId: string;
  expectedRevision: number;
  skill: 'reading' | 'speaking' | 'listening' | 'writing';
  taskVersion: string;
  phase: 'independent' | 'assisted' | 'transfer';
  result: TaskScore;
  support: readonly string[];
  replacesId?: string;
}

const observationConflicts = new Set([
  'placement_lesson_attempt',
  'placement_current_attempt',
  'placement_correction_scope',
  'placement_one_correction',
]);

export async function appendObservation(
  tx: Transaction,
  lessonId: string,
  observation: PlacementObservation,
): Promise<number> {
  const { attemptId, teacherId, expectedRevision } = observation;
  // Lock all sources of lesson_details ownership while capturing a new immutable observation.
  const attempt = required(
    (
      await tx.query<{ revision: number }>(
        `SELECT p.revision
       FROM placement_attempts p
       JOIN enrollments e ON e.student_id=p.student_id
       JOIN lessons l ON l.enrollment_id=e.id
       JOIN teacher_availabilities a ON a.id=l.availability_id
      WHERE p.id=$1 AND l.id=$2 AND COALESCE(l.substitute_teacher_id,a.teacher_id)=$3
        AND l.status IN ('scheduled','completed') AND p.state <> 'closed'
      FOR UPDATE OF p FOR SHARE OF l,e,a`,
        [attemptId, lessonId, teacherId],
      )
    ).rows[0],
  );
  checkVersion(attempt.revision, expectedRevision);
  const revision = attempt.revision + 1;
  try {
    await tx.query(
      `INSERT INTO placement_observations
       (attempt_id,lesson_id,teacher_id,skill,task_version,phase,result,support,revision,replaces_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        attemptId,
        lessonId,
        teacherId,
        observation.skill,
        observation.taskVersion,
        observation.phase,
        JSON.stringify(observation.result),
        JSON.stringify(observation.support),
        revision,
        observation.replacesId ?? null,
      ],
    );
  } catch (error) {
    if (error instanceof DatabaseError && observationConflicts.has(error.constraint ?? '')) {
      throw new AppError(409, 'VERSION_CONFLICT');
    }
    throw error;
  }
  await tx.query('UPDATE placement_attempts SET revision=$2 WHERE id=$1', [attemptId, revision]);
  return revision;
}
