import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DatabaseError } from 'pg';
import type { SqlClient } from '../../../shared/database/database';
import type { Skill } from '../../learning/learning.public';
import type {
  AiAppliedPayload,
  AiDecisionKind,
  AiDecisionView,
  AiJobOutputPayload,
  AiJobStatus,
  AiJobView,
  AiTaskKind,
  SanitizedAiContext,
  WritingTaskType,
} from '../ai.dto';
import type {
  RawAssignmentInput,
  RawGoalEvidenceInput,
  RawPlanSnapshotInput,
  RawRubricCriterion,
  RawRubricMeta,
  RawSubmissionInput,
} from '../domain/context-sanitizer';

export interface EnrollmentAiRow {
  id: string;
  student_id: string;
  mentor_id: string;
  status: 'active' | 'paused' | 'closed';
  target_description: string;
}

export interface AiConsentRow {
  enrollment_id: string;
  student_id: string;
  allowed: boolean;
  version: number;
  updated_by: string;
  updated_at: string;
}

export interface AssignmentAiRow extends RawAssignmentInput {
  enrollment_id: string;
  teacher_id: string;
  lesson_id: string | null;
  focus_skill: Skill | null;
  content_r2_key?: string | null;
  content_sha256?: string | null;
}

export interface SubmissionAiRow extends RawSubmissionInput {
  assignment_id: string;
  score: number | null;
  content_r2_key?: string | null;
  content_sha256?: string | null;
  feedback_r2_key?: string | null;
}

export interface PlanStateRow {
  id: string;
  enrollment_id: string;
  revision: number;
  version: number;
  status: 'draft' | 'published' | 'retired';
  goal: string;
}

interface AiJobJoinedRow {
  id: string;
  enrollment_id: string;
  requested_by: string;
  task_kind: AiTaskKind;
  context_hash: string;
  status: AiJobStatus;
  provider: string;
  model: string;
  input_payload: SanitizedAiContext;
  output_payload: AiJobOutputPayload | null;
  error_code: string | null;
  error_message: string | null;
  attempt_count: number;
  started_at: string | null;
  finished_at: string | null;
  version: number;
  created_at: string;
  updated_at: string;
  decision_id: string | null;
  decision_decided_by: string | null;
  decision_kind: AiDecisionKind | null;
  decision_target_entity_type: string | null;
  decision_target_entity_id: string | null;
  decision_applied_payload: AiAppliedPayload | null;
  decision_reason: string | null;
  decision_created_at: string | null;
  student_display_name?: string | null;
  course_title_snapshot?: string | null;
}

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const JOB_SELECT_COLUMNS = `j.id,j.enrollment_id,j.requested_by,j.task_kind,j.context_hash,j.status,j.provider,j.model,j.input_payload,j.output_payload,j.error_code,j.error_message,j.attempt_count,${TS('j.started_at', 'started_at')},${TS('j.finished_at', 'finished_at')},j.version,${TS('j.created_at', 'created_at')},${TS('j.updated_at', 'updated_at')}`;

const DECISION_LATERAL_COLUMNS = `d.id AS decision_id,d.decided_by AS decision_decided_by,d.decision AS decision_kind,d.target_entity_type AS decision_target_entity_type,d.target_entity_id AS decision_target_entity_id,d.applied_payload AS decision_applied_payload,d.reason AS decision_reason,${TS('d.created_at', 'decision_created_at')}`;

function mapJobRow(row: AiJobJoinedRow): AiJobView {
  const decision: AiDecisionView | null =
    row.decision_id && row.decision_decided_by && row.decision_kind && row.decision_created_at
      ? {
          id: row.decision_id,
          job_id: row.id,
          decided_by: row.decision_decided_by,
          decision: row.decision_kind,
          target_entity_type: row.decision_target_entity_type,
          target_entity_id: row.decision_target_entity_id,
          applied_payload: row.decision_applied_payload,
          reason: row.decision_reason ?? '',
          created_at: row.decision_created_at,
        }
      : null;

  return {
    id: row.id,
    enrollment_id: row.enrollment_id,
    requested_by: row.requested_by,
    task_kind: row.task_kind,
    context_hash: row.context_hash,
    status: row.status,
    provider: row.provider,
    model: row.model,
    input_payload: row.input_payload,
    output_payload: row.output_payload,
    error_code: row.error_code,
    error_message: row.error_message,
    attempt_count: row.attempt_count,
    started_at: row.started_at,
    finished_at: row.finished_at,
    version: row.version,
    created_at: row.created_at,
    updated_at: row.updated_at,
    decision,
    ...(row.student_display_name ? { student_display_name: row.student_display_name } : {}),
    ...(row.course_title_snapshot ? { course_title_snapshot: row.course_title_snapshot } : {}),
  };
}

@Injectable()
export class AiRepository {
  async findEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    lockMode: 'none' | 'share' | 'update' = 'none',
  ): Promise<EnrollmentAiRow | null> {
    const lockClause =
      lockMode === 'update' ? ' FOR UPDATE OF e' : lockMode === 'share' ? ' FOR SHARE OF e' : '';
    return (
      (
        await sql.query<EnrollmentAiRow>(
          `SELECT e.id,e.student_id,e.mentor_id,e.status,COALESCE(sp.target_description,'') AS target_description
           FROM enrollments e
           LEFT JOIN student_profiles sp ON sp.user_id=e.student_id
           WHERE e.id=$1${lockClause}`,
          [enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async lockTeacherQuotaScope(sql: SqlClient, teacherId: string): Promise<void> {
    await sql.query('SELECT user_id FROM teacher_profiles WHERE user_id=$1 FOR UPDATE', [
      teacherId,
    ]);
  }

  async countUserJobsSince(sql: SqlClient, userId: string, sinceIso: string): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM ai_jobs WHERE requested_by=$1 AND created_at>=$2::timestamptz',
        [userId, sinceIso],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async findRubric(
    sql: SqlClient,
    version: string,
    activeOnly = true,
  ): Promise<RawRubricMeta | null> {
    return (
      (
        await sql.query<RawRubricMeta>(
          `SELECT version,program,title,scale_min::float8 AS scale_min,scale_max::float8 AS scale_max,step::float8 AS step,unit_label,aggregation_rule
           FROM rubric_definitions
           WHERE version=$1 AND (NOT $2 OR active=TRUE)`,
          [version, activeOnly],
        )
      ).rows[0] ?? null
    );
  }

  async latestAssessmentRubricVersion(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<string | null> {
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

  async listRubricCriteria(
    sql: SqlClient,
    rubricVersion: string,
    skill: Skill | null,
    taskCode: string | null,
  ): Promise<RawRubricCriterion[]> {
    return (
      await sql.query<RawRubricCriterion>(
        `SELECT criterion_code,title,description
         FROM rubric_criteria
         WHERE rubric_version=$1
           AND ($2::text IS NULL OR skill=$2)
           AND ($3::text IS NULL OR task_code=$3)
         ORDER BY skill,task_code,display_order`,
        [rubricVersion, skill, taskCode],
      )
    ).rows;
  }

  async findPlan(
    sql: SqlClient,
    enrollmentId: string,
    planId?: string,
    lockMode: 'none' | 'share' | 'update' = 'none',
  ): Promise<PlanStateRow | null> {
    const lockClause =
      lockMode === 'update' ? ' FOR UPDATE' : lockMode === 'share' ? ' FOR SHARE' : '';
    if (planId) {
      return (
        (
          await sql.query<PlanStateRow>(
            `SELECT id,enrollment_id,revision,version,status,goal FROM learning_plans WHERE id=$1 AND enrollment_id=$2${lockClause}`,
            [planId, enrollmentId],
          )
        ).rows[0] ?? null
      );
    }
    return (
      (
        await sql.query<PlanStateRow>(
          `SELECT id,enrollment_id,revision,version,status,goal FROM learning_plans WHERE enrollment_id=$1 AND status='published' LIMIT 1${lockClause}`,
          [enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async findPlanById(
    sql: SqlClient,
    planId: string,
    lockMode: 'none' | 'share' | 'update' = 'none',
  ): Promise<PlanStateRow | null> {
    const lockClause =
      lockMode === 'update' ? ' FOR UPDATE' : lockMode === 'share' ? ' FOR SHARE' : '';
    return (
      (
        await sql.query<PlanStateRow>(
          `SELECT id,enrollment_id,revision,version,status,goal FROM learning_plans WHERE id=$1${lockClause}`,
          [planId],
        )
      ).rows[0] ?? null
    );
  }

  async loadPlanSnapshot(sql: SqlClient, plan: PlanStateRow): Promise<RawPlanSnapshotInput> {
    const items = (
      await sql.query<{
        item_id: string;
        skill: Skill;
        objective: string;
        target_score: number | null;
        target_date: string | null;
        stage_status: 'not_started' | 'in_progress' | 'completed';
        min_evidence_count: number | null;
        required_attainment: 'with_support' | 'independent' | null;
      }>(
        `SELECT i.id AS item_id,i.skill,i.objective,i.target_score::float8 AS target_score,
                to_char(i.target_date,'YYYY-MM-DD') AS target_date,
                COALESCE(sp.status,'not_started') AS stage_status,
                gr.min_evidence_count,gr.required_attainment
         FROM learning_plan_items i
         LEFT JOIN learning_stage_progress sp ON sp.item_id=i.id
         LEFT JOIN learning_goal_requirements gr ON gr.item_id=i.id
         WHERE i.plan_id=$1
         ORDER BY i.sequence_no`,
        [plan.id],
      )
    ).rows;

    return {
      plan_id: plan.id,
      revision: plan.revision,
      version: plan.version,
      status: plan.status,
      goal: plan.goal,
      items: items.map((row) => ({
        item_id: row.item_id,
        skill: row.skill,
        objective: row.objective,
        target_score: row.target_score,
        target_date: row.target_date,
        stage_status: row.stage_status,
        goal_requirement:
          row.min_evidence_count !== null && row.required_attainment !== null
            ? {
                min_evidence_count: row.min_evidence_count,
                required_attainment: row.required_attainment,
              }
            : null,
      })),
    };
  }

  async listGoalEvidenceExcerpts(
    sql: SqlClient,
    planId: string,
    limit = 15,
  ): Promise<RawGoalEvidenceInput[]> {
    return (
      await sql.query<RawGoalEvidenceInput>(
        `SELECT e.item_id,e.attainment,
                CASE WHEN e.lesson_id IS NOT NULL THEN 'lesson'
                     WHEN e.submission_id IS NOT NULL THEN 'submission'
                     ELSE 'assessment' END AS source_kind,
                e.source_excerpt,e.comment
         FROM learning_goal_evidence e
         JOIN learning_plan_items i ON i.id=e.item_id
         WHERE i.plan_id=$1
         ORDER BY e.created_at DESC,e.id DESC
         LIMIT $2`,
        [planId, limit],
      )
    ).rows;
  }

  async findAssignment(
    sql: SqlClient,
    assignmentId: string,
    writingTaskType: WritingTaskType | null = null,
    chartContext: string | null = null,
    lockMode: 'none' | 'share' | 'update' = 'none',
  ): Promise<AssignmentAiRow | null> {
    if (lockMode === 'update') {
      await sql.query('SELECT id FROM assignments WHERE id=$1 FOR UPDATE', [assignmentId]);
    } else if (lockMode === 'share') {
      await sql.query('SELECT id FROM assignments WHERE id=$1 FOR SHARE', [assignmentId]);
    }
    const row = (
      await sql.query<{
        id: string;
        enrollment_id: string;
        lesson_id: string | null;
        teacher_id: string;
        focus_skill: Skill | null;
        title: string;
        instructions: string;
        content_r2_key: string | null;
        content_sha256: string | null;
      }>(
        `SELECT a.id,a.enrollment_id,a.lesson_id,a.teacher_id,
                COALESCE(a.focus_skill,(SELECT CASE WHEN COUNT(DISTINCT i.skill)=1 THEN MIN(i.skill) ELSE NULL END FROM assignment_learning_goals g JOIN learning_plan_items i ON i.id=g.item_id WHERE g.assignment_id=a.id)) AS focus_skill,
                a.title,a.instructions,a.content_r2_key,a.content_sha256
         FROM assignment_details a WHERE a.id=$1`,
        [assignmentId],
      )
    ).rows[0];
    if (!row) return null;
    return {
      ...row,
      writing_task_type: writingTaskType,
      chart_context: chartContext,
    };
  }

  async hasOwnedAssignmentInEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    teacherId: string,
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          'SELECT id FROM assignments WHERE enrollment_id=$1 AND teacher_id=$2 LIMIT 1',
          [enrollmentId, teacherId],
        )
      ).rowCount === 1
    );
  }

  async findSubmissionForAssignment(
    sql: SqlClient,
    assignmentId: string,
    mentorId: string,
    lockMode: 'none' | 'share' | 'update' = 'none',
  ): Promise<SubmissionAiRow | null> {
    if (lockMode === 'update') {
      await sql.query('SELECT id FROM submissions WHERE assignment_id=$1 FOR UPDATE', [
        assignmentId,
      ]);
    } else if (lockMode === 'share') {
      await sql.query('SELECT id FROM submissions WHERE assignment_id=$1 FOR SHARE', [
        assignmentId,
      ]);
    }
    const row = (
      await sql.query<{
        id: string;
        assignment_id: string;
        version: number;
        attempt_no: number;
        answer_text: string;
        content_r2_key: string | null;
        content_sha256: string | null;
        reviewed_at: Date | null;
        score: number | null;
      }>(
        'SELECT id,assignment_id,version,attempt_no,answer_text,content_r2_key,content_sha256,reviewed_at,score::float8 AS score FROM submission_details WHERE assignment_id=$1',
        [assignmentId],
      )
    ).rows[0];
    if (!row) return null;
    return {
      ...row,
      mentor_id: mentorId,
    };
  }

  async findSubmissionById(
    sql: SqlClient,
    submissionId: string,
    mentorId: string,
    lockMode: 'none' | 'share' | 'update' = 'none',
  ): Promise<SubmissionAiRow | null> {
    if (lockMode === 'update') {
      await sql.query('SELECT id FROM submissions WHERE id=$1 FOR UPDATE', [submissionId]);
    } else if (lockMode === 'share') {
      await sql.query('SELECT id FROM submissions WHERE id=$1 FOR SHARE', [submissionId]);
    }
    const row = (
      await sql.query<{
        id: string;
        assignment_id: string;
        version: number;
        attempt_no: number;
        answer_text: string;
        content_r2_key: string | null;
        content_sha256: string | null;
        reviewed_at: Date | null;
        score: number | null;
      }>(
        'SELECT id,assignment_id,version,attempt_no,answer_text,content_r2_key,content_sha256,reviewed_at,score::float8 AS score FROM submission_details WHERE id=$1',
        [submissionId],
      )
    ).rows[0];
    if (!row) return null;
    return {
      ...row,
      mentor_id: mentorId,
    };
  }

  async verifyLessonInEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    lessonId: string,
  ): Promise<boolean> {
    return (
      (
        await sql.query('SELECT id FROM lessons WHERE id=$1 AND enrollment_id=$2 FOR SHARE', [
          lessonId,
          enrollmentId,
        ])
      ).rowCount === 1
    );
  }

  async insertOrGetActiveJob(
    sql: SqlClient,
    data: {
      id: string;
      enrollment_id: string;
      requested_by: string;
      task_kind: AiTaskKind;
      context_hash: string;
      provider: string;
      model: string;
      input_payload: SanitizedAiContext;
    },
  ): Promise<{ created: boolean; job: AiJobView }> {
    await sql.query('SAVEPOINT ai_job_insert');
    try {
      await sql.query(
        `INSERT INTO ai_jobs (
           id,enrollment_id,requested_by,task_kind,context_hash,status,provider,model,input_payload
         ) VALUES ($1,$2,$3,$4,$5,'queued',$6,$7,$8::jsonb)`,
        [
          data.id,
          data.enrollment_id,
          data.requested_by,
          data.task_kind,
          data.context_hash,
          data.provider,
          data.model,
          JSON.stringify(data.input_payload),
        ],
      );
      await sql.query('RELEASE SAVEPOINT ai_job_insert');
      const created = await this.findJob(sql, data.id);
      if (!created) throw new Error('Inserted ai_job disappeared');
      return { created: true, job: created };
    } catch (error) {
      if (error instanceof DatabaseError && error.code === '23505') {
        await sql.query('ROLLBACK TO SAVEPOINT ai_job_insert');
        const active = await this.findActiveJobByHash(
          sql,
          data.enrollment_id,
          data.task_kind,
          data.context_hash,
        );
        if (active) {
          return { created: false, job: active };
        }
      }
      throw error;
    }
  }

  async findActiveJobByHash(
    sql: SqlClient,
    enrollmentId: string,
    taskKind: AiTaskKind,
    contextHash: string,
  ): Promise<AiJobView | null> {
    const row = (
      await sql.query<AiJobJoinedRow>(
        `SELECT ${JOB_SELECT_COLUMNS},${DECISION_LATERAL_COLUMNS}
         FROM ai_jobs j
         LEFT JOIN LATERAL (
           SELECT id,decided_by,decision,target_entity_type,target_entity_id,applied_payload,reason,created_at
           FROM ai_proposal_decisions WHERE job_id=j.id ORDER BY created_at DESC,id DESC LIMIT 1
         ) d ON TRUE
         WHERE j.enrollment_id=$1 AND j.task_kind=$2 AND j.context_hash=$3 AND j.status IN ('queued','running')
         LIMIT 1`,
        [enrollmentId, taskKind, contextHash],
      )
    ).rows[0];
    return row ? mapJobRow(row) : null;
  }

  async findJob(sql: SqlClient, jobId: string, lock = false): Promise<AiJobView | null> {
    if (lock) {
      await sql.query('SELECT id FROM ai_jobs WHERE id=$1 FOR UPDATE', [jobId]);
    }
    const row = (
      await sql.query<AiJobJoinedRow>(
        `SELECT ${JOB_SELECT_COLUMNS},${DECISION_LATERAL_COLUMNS},s.display_name AS student_display_name,e.course_title_snapshot
         FROM ai_jobs j
         JOIN enrollments e ON e.id=j.enrollment_id
         JOIN users s ON s.id=e.student_id
         LEFT JOIN LATERAL (
           SELECT id,decided_by,decision,target_entity_type,target_entity_id,applied_payload,reason,created_at
           FROM ai_proposal_decisions WHERE job_id=j.id ORDER BY created_at DESC,id DESC LIMIT 1
         ) d ON TRUE
         WHERE j.id=$1`,
        [jobId],
      )
    ).rows[0];
    return row ? mapJobRow(row) : null;
  }

  async listJobs(
    sql: SqlClient,
    filter: {
      actor_id: string;
      admin: boolean;
      enrollment_id?: string | undefined;
      assignment_id?: string | undefined;
      task_kind?: AiTaskKind | undefined;
      status?: AiJobStatus | undefined;
    },
    limit: number,
    before: { id: string; created_at: string } | null,
  ): Promise<AiJobView[]> {
    const rows = (
      await sql.query<AiJobJoinedRow>(
        `SELECT ${JOB_SELECT_COLUMNS},${DECISION_LATERAL_COLUMNS},CASE WHEN $5 THEN s.display_name ELSE NULL END AS student_display_name,CASE WHEN $5 THEN e.course_title_snapshot ELSE NULL END AS course_title_snapshot
         FROM ai_jobs j
         JOIN enrollments e ON e.id=j.enrollment_id
         JOIN users s ON s.id=e.student_id
         LEFT JOIN LATERAL (
           SELECT id,decided_by,decision,target_entity_type,target_entity_id,applied_payload,reason,created_at
           FROM ai_proposal_decisions WHERE job_id=j.id ORDER BY created_at DESC,id DESC LIMIT 1
         ) d ON TRUE
         WHERE ($1::uuid IS NULL OR j.enrollment_id=$1)
           AND ($2::text IS NULL OR (j.task_kind='writing_review' AND (j.input_payload->'assignment'->>'id')=$2))
           AND ($3::text IS NULL OR j.task_kind=$3)
           AND ($4::text IS NULL OR j.status=$4)
           AND ($5 OR (e.student_id<>$6 AND (e.mentor_id=$6 OR (
             j.task_kind='writing_review'
             AND EXISTS (
               SELECT 1 FROM assignments a
               WHERE a.id::text=(j.input_payload->'assignment'->>'id') AND a.teacher_id=$6
             )
           ))))
           AND ($7::timestamptz IS NULL OR (j.created_at,j.id)<($7::timestamptz,$8::uuid))
         ORDER BY j.created_at DESC,j.id DESC
         LIMIT $9`,
        [
          filter.enrollment_id ?? null,
          filter.assignment_id ?? null,
          filter.task_kind ?? null,
          filter.status ?? null,
          filter.admin,
          filter.actor_id,
          before?.created_at ?? null,
          before?.id ?? null,
          limit,
        ],
      )
    ).rows;
    return rows.map(mapJobRow);
  }

  async findAiConsent(
    sql: SqlClient,
    enrollmentId: string,
    lockMode: 'none' | 'share' | 'update' = 'none',
  ): Promise<AiConsentRow | null> {
    const lock = lockMode === 'update' ? ' FOR UPDATE' : lockMode === 'share' ? ' FOR SHARE' : '';
    return (
      (
        await sql.query<AiConsentRow>(
          `SELECT enrollment_id,student_id,allowed,version,updated_by,${TS('updated_at', 'updated_at')}
           FROM ai_consents
           WHERE enrollment_id=$1${lock}`,
          [enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async upsertAiConsent(
    sql: SqlClient,
    data: {
      enrollment_id: string;
      student_id: string;
      allowed: boolean;
      updated_by: string;
      updated_at: Date;
    },
  ): Promise<AiConsentRow> {
    const row = (
      await sql.query<AiConsentRow>(
        `INSERT INTO ai_consents (enrollment_id,student_id,allowed,version,updated_by,updated_at)
         VALUES ($1,$2,$3,1,$4,$5)
         ON CONFLICT (enrollment_id) DO UPDATE
           SET allowed=EXCLUDED.allowed,
               version=ai_consents.version+1,
               updated_by=EXCLUDED.updated_by,
               updated_at=EXCLUDED.updated_at
         RETURNING enrollment_id,student_id,allowed,version,updated_by,${TS('updated_at', 'updated_at')}`,
        [data.enrollment_id, data.student_id, data.allowed, data.updated_by, data.updated_at],
      )
    ).rows[0];
    if (!row) throw new Error('Upserted ai_consents row missing');
    return row;
  }

  async markUndecidedJobsStaleForEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    errorMessage: string,
  ): Promise<number> {
    const res = await sql.query(
      `UPDATE ai_jobs j
       SET status='stale',error_code='AI_CONSENT_REQUIRED',error_message=$2,
           lease_token=NULL,lease_until=NULL,
           finished_at=COALESCE(j.finished_at,CURRENT_TIMESTAMP),
           updated_at=CURRENT_TIMESTAMP,version=j.version+1
       WHERE j.enrollment_id=$1
         AND j.status IN ('queued','running','succeeded')
         AND NOT EXISTS (SELECT 1 FROM ai_proposal_decisions d WHERE d.job_id=j.id)`,
      [enrollmentId, errorMessage],
    );
    return res.rowCount ?? 0;
  }

  async failPendingPracticeWorkForEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    errorCode: string,
    now: Date,
  ): Promise<{ failedSessions: number; failedAttempts: number }> {
    const sessionsRes = await sql.query(
      `UPDATE ai_practice_sessions
       SET status='failed',error_code=$2,version=version+1
       WHERE enrollment_id=$1 AND status='queued'`,
      [enrollmentId, errorCode],
    );
    const attemptsRes = await sql.query<{ count: number }>(
      `WITH failed_attempts AS (
         UPDATE ai_practice_attempts a
         SET status='failed',grading_mode='failed',error_code=$2,
             lease_token=NULL,lease_until=NULL,completed_at=$3
         FROM ai_practice_sessions s
         WHERE a.session_id=s.id
           AND s.enrollment_id=$1
           AND a.status IN ('queued','running')
         RETURNING a.id
       ),
       deleted_audio AS (
         DELETE FROM ai_practice_attempt_audio
         WHERE attempt_id IN (SELECT id FROM failed_attempts)
       )
       SELECT COUNT(*)::int AS count FROM failed_attempts`,
      [enrollmentId, errorCode, now],
    );
    await sql.query(
      `UPDATE ai_practice_conversations
       SET status='abandoned',completed_at=$2,version=version+1
       WHERE enrollment_id=$1 AND status='active'`,
      [enrollmentId, now],
    );
    return {
      failedSessions: sessionsRes.rowCount ?? 0,
      failedAttempts: attemptsRes.rows[0]?.count ?? 0,
    };
  }

  async claimQueuedJob(
    sql: SqlClient,
    jobId: string,
    leaseSeconds = 60,
  ): Promise<{ job: AiJobView; leaseToken: string } | null> {
    const leaseToken = randomUUID();
    const claimed = (
      await sql.query<{ id: string }>(
        `UPDATE ai_jobs
         SET status='running',attempt_count=attempt_count+1,
             lease_token=$2,lease_until=CURRENT_TIMESTAMP + ($3 || ' seconds')::interval,
             started_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP,version=version+1
         WHERE id=$1
           AND attempt_count < 2
           AND (status='queued' OR (status='running' AND lease_until IS NOT NULL AND lease_until <= CURRENT_TIMESTAMP))
         RETURNING id`,
        [jobId, leaseToken, String(leaseSeconds)],
      )
    ).rows[0];
    if (!claimed) return null;
    const job = await this.findJob(sql, claimed.id);
    if (!job) return null;
    return { job, leaseToken };
  }

  async requeueJobForRetry(
    sql: SqlClient,
    jobId: string,
    leaseToken: string,
    errorCode: string,
    errorMessage: string,
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_jobs
           SET status='queued',error_code=$3,error_message=$4,
               lease_token=NULL,lease_until=NULL,started_at=NULL,
               updated_at=CURRENT_TIMESTAMP,version=version+1
           WHERE id=$1 AND status='running' AND lease_token=$2 AND attempt_count < 2`,
          [jobId, leaseToken, errorCode, errorMessage.slice(0, 500)],
        )
      ).rowCount === 1
    );
  }

  async recoverInterruptedJobs(sql: SqlClient): Promise<string[]> {
    await sql.query(
      `UPDATE ai_jobs
       SET status='failed',error_code='AI_PROVIDER_ERROR',
           error_message='Job exceeded maximum attempts after interruption.',
           lease_token=NULL,lease_until=NULL,
           finished_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP,version=version+1
       WHERE status='running' AND attempt_count>=2 AND (lease_until IS NULL OR lease_until<=CURRENT_TIMESTAMP)`,
    );
    await sql.query(
      `UPDATE ai_jobs
       SET status='queued',lease_token=NULL,lease_until=NULL,started_at=NULL,
           updated_at=CURRENT_TIMESTAMP,version=version+1
       WHERE status='running' AND attempt_count<2 AND (lease_until IS NULL OR lease_until<=CURRENT_TIMESTAMP)`,
    );
    return (
      await sql.query<{ id: string }>(
        `SELECT id FROM ai_jobs WHERE status='queued' ORDER BY created_at ASC,id ASC LIMIT 50`,
      )
    ).rows.map((row) => row.id);
  }

  async markSucceeded(
    sql: SqlClient,
    jobId: string,
    provider: string,
    model: string,
    outputPayload: AiJobOutputPayload,
    leaseToken?: string,
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_jobs
           SET status='succeeded',provider=$2,model=$3,output_payload=$4::jsonb,
               error_code=NULL,error_message=NULL,lease_token=NULL,lease_until=NULL,
               finished_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP,version=version+1
           WHERE id=$1 AND status='running' AND ($5::uuid IS NULL OR lease_token=$5)`,
          [jobId, provider, model, JSON.stringify(outputPayload), leaseToken ?? null],
        )
      ).rowCount === 1
    );
  }

  async markFailed(
    sql: SqlClient,
    jobId: string,
    errorCode: string,
    errorMessage: string,
    fromStatuses: readonly AiJobStatus[] = ['running', 'queued'],
    leaseToken?: string,
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_jobs
           SET status='failed',error_code=$2,error_message=$3,
               lease_token=NULL,lease_until=NULL,
               finished_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP,version=version+1
           WHERE id=$1 AND status=ANY($4::text[]) AND ($5::uuid IS NULL OR lease_token=$5)`,
          [jobId, errorCode, errorMessage.slice(0, 500), fromStatuses, leaseToken ?? null],
        )
      ).rowCount === 1
    );
  }

  async markStale(
    sql: SqlClient,
    jobId: string,
    fromStatuses: readonly AiJobStatus[],
    errorMessage = 'Nguồn dữ liệu đã thay đổi nên gợi ý AI này không còn khớp.',
    leaseToken?: string,
    errorCode = 'STALE_AI_SOURCE',
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_jobs
           SET status='stale',error_code=$5,error_message=$2,
               lease_token=NULL,lease_until=NULL,
               finished_at=COALESCE(finished_at,CURRENT_TIMESTAMP),updated_at=CURRENT_TIMESTAMP,version=version+1
           WHERE id=$1 AND status=ANY($3::text[]) AND ($4::uuid IS NULL OR lease_token=$4)`,
          [jobId, errorMessage, fromStatuses, leaseToken ?? null, errorCode],
        )
      ).rowCount === 1
    );
  }

  async findDecisionByJobId(sql: SqlClient, jobId: string): Promise<AiDecisionView | null> {
    const row = (
      await sql.query<{
        id: string;
        job_id: string;
        decided_by: string;
        decision: AiDecisionKind;
        target_entity_type: string | null;
        target_entity_id: string | null;
        applied_payload: AiAppliedPayload | null;
        reason: string;
        created_at: string;
      }>(
        `SELECT id,job_id,decided_by,decision,target_entity_type,target_entity_id,applied_payload,reason,${TS('created_at', 'created_at')}
         FROM ai_proposal_decisions WHERE job_id=$1 LIMIT 1`,
        [jobId],
      )
    ).rows[0];
    return row ?? null;
  }

  async insertDecision(
    sql: SqlClient,
    data: {
      job_id: string;
      decided_by: string;
      decision: AiDecisionKind;
      target_entity_type: string | null;
      target_entity_id: string | null;
      applied_payload: AiAppliedPayload | null;
      reason: string;
      created_at: Date;
    },
  ): Promise<AiDecisionView> {
    const id = randomUUID();
    await sql.query(
      `INSERT INTO ai_proposal_decisions (
         id,job_id,decided_by,decision,target_entity_type,target_entity_id,applied_payload,reason,created_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)`,
      [
        id,
        data.job_id,
        data.decided_by,
        data.decision,
        data.target_entity_type,
        data.target_entity_id,
        data.applied_payload ? JSON.stringify(data.applied_payload) : null,
        data.reason,
        data.created_at,
      ],
    );
    const saved = await this.findDecisionByJobId(sql, data.job_id);
    if (!saved) throw new Error('Inserted ai_proposal_decisions row missing');
    return saved;
  }

  async filterPublishedGoalItemIds(
    sql: SqlClient,
    enrollmentId: string,
    itemIds: readonly string[],
  ): Promise<string[]> {
    if (!itemIds.length) return [];
    const rows = (
      await sql.query<{ id: string }>(
        `SELECT i.id
         FROM learning_plan_items i
         JOIN learning_plans p ON p.id=i.plan_id
         WHERE p.enrollment_id=$1 AND p.status='published' AND i.id=ANY($2::uuid[])`,
        [enrollmentId, itemIds],
      )
    ).rows;
    return rows.map((row) => row.id);
  }

  async createAssignmentFromProposal(
    sql: SqlClient,
    data: {
      id?: string;
      enrollment_id: string;
      teacher_id: string;
      focus_skill: Skill | null;
      title: string;
      instructions: string;
      content_r2_key?: string | null;
      content_sha256?: string | null;
      due_at: Date;
      lesson_id: string | null;
      linked_goal_item_ids: readonly string[];
      now: Date;
    },
  ) {
    const id = data.id ?? randomUUID();
    await sql.query(
      'INSERT INTO assignments (id,enrollment_id,teacher_id,focus_skill,title,instructions,due_at,created_at,content_r2_key,content_sha256) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [
        id,
        data.enrollment_id,
        data.teacher_id,
        data.focus_skill,
        data.title,
        data.instructions,
        data.due_at,
        data.now,
        data.content_r2_key ?? null,
        data.content_sha256 ?? null,
      ],
    );
    if (data.lesson_id) {
      await sql.query('INSERT INTO assignment_lessons(assignment_id,lesson_id) VALUES($1,$2)', [
        id,
        data.lesson_id,
      ]);
    }
    for (const itemId of new Set(data.linked_goal_item_ids)) {
      await sql.query(
        'INSERT INTO assignment_learning_goals(assignment_id,item_id) VALUES($1,$2)',
        [id, itemId],
      );
    }

    const row = (
      await sql.query<{
        submission_state:
          'not_submitted' | 'submitted' | 'reviewed' | 'revision_requested' | 'revision_expired';
        action_due_at: string;
        id: string;
        enrollment_id: string;
        lesson_id: string | null;
        teacher_id: string;
        focus_skill: Skill | null;
        title: string;
        instructions: string;
        due_at: string;
        version: number;
        created_at: string;
      }>(
        `SELECT a.id,a.enrollment_id,a.lesson_id,a.teacher_id,
                COALESCE(a.focus_skill,(SELECT CASE WHEN COUNT(DISTINCT i.skill)=1 THEN MIN(i.skill) ELSE NULL END FROM assignment_learning_goals g JOIN learning_plan_items i ON i.id=g.item_id WHERE g.assignment_id=a.id)) AS focus_skill,
                a.title,a.instructions,
                ${TS('a.due_at', 'due_at')},a.version,${TS('a.created_at', 'created_at')},
                'not_submitted'::text AS submission_state,
                ${TS('a.due_at', 'action_due_at')}
         FROM assignment_details a WHERE a.id=$1`,
        [id],
      )
    ).rows[0];
    if (!row) throw new Error('Created assignment missing');
    return row;
  }

  async createDraftPlanFromProposal(
    sql: SqlClient,
    data: {
      enrollment_id: string;
      author_id: string;
      goal: string;
      items: readonly {
        source_item_id: string | null;
        skill: Skill;
        objective: string;
        target_score: number | null;
        target_date: string | null;
        goal_requirement?: {
          min_evidence_count: number;
          required_attainment: 'with_support' | 'independent';
        } | null;
      }[];
    },
  ) {
    const maxRev =
      (
        await sql.query<{ max_rev: number }>(
          'SELECT COALESCE(MAX(revision),0)::int AS max_rev FROM learning_plans WHERE enrollment_id=$1',
          [data.enrollment_id],
        )
      ).rows[0]?.max_rev ?? 0;
    const revision = maxRev + 1;

    const sourceIds = data.items.flatMap((item) =>
      item.source_item_id ? [item.source_item_id] : [],
    );
    const sources = sourceIds.length
      ? (
          await sql.query<{
            id: string;
            enrollment_id: string;
            revision: number;
            skill: Skill;
            published_at: Date | null;
          }>(
            `SELECT i.id,p.enrollment_id,p.revision,i.skill,p.published_at
             FROM learning_plan_items i
             JOIN learning_plans p ON p.id=i.plan_id
             WHERE i.id=ANY($1::uuid[]) AND p.enrollment_id=$2`,
            [sourceIds, data.enrollment_id],
          )
        ).rows
      : [];

    const sourceMap = new Map(sources.map((row) => [row.id, row]));
    for (const item of data.items) {
      if (item.source_item_id) {
        const source = sourceMap.get(item.source_item_id);
        if (
          !source ||
          source.enrollment_id !== data.enrollment_id ||
          !source.published_at ||
          source.revision >= revision ||
          source.skill !== item.skill
        ) {
          return null;
        }
      }
    }

    const planId = randomUUID();
    await sql.query(
      'INSERT INTO learning_plans (id,enrollment_id,author_id,revision,goal) VALUES ($1,$2,$3,$4,$5)',
      [planId, data.enrollment_id, data.author_id, revision, data.goal],
    );

    const createdItems: Array<{
      id: string;
      sequence_no: number;
      skill: Skill;
      objective: string;
      source_item_id: string | null;
      target_score: number | null;
      target_date: string | null;
      goal_requirement: {
        min_evidence_count: number;
        required_attainment: 'with_support' | 'independent';
      } | null;
    }> = [];

    for (const [index, item] of data.items.entries()) {
      const itemId = randomUUID();
      const seq = index + 1;
      await sql.query(
        'INSERT INTO learning_plan_items (id,plan_id,sequence_no,skill,objective,target_score,target_date) VALUES ($1,$2,$3,$4,$5,$6,$7)',
        [itemId, planId, seq, item.skill, item.objective, item.target_score, item.target_date],
      );
      if (item.source_item_id) {
        await sql.query('INSERT INTO learning_item_lineage(item_id,source_item_id) VALUES($1,$2)', [
          itemId,
          item.source_item_id,
        ]);
      }
      if (item.goal_requirement) {
        await sql.query(
          'INSERT INTO learning_goal_requirements(item_id,min_evidence_count,required_attainment) VALUES($1,$2,$3)',
          [
            itemId,
            item.goal_requirement.min_evidence_count,
            item.goal_requirement.required_attainment,
          ],
        );
      }
      createdItems.push({
        id: itemId,
        sequence_no: seq,
        skill: item.skill,
        objective: item.objective,
        source_item_id: item.source_item_id,
        target_score: item.target_score,
        target_date: item.target_date,
        goal_requirement: item.goal_requirement ?? null,
      });
    }

    const row = (
      await sql.query<{
        id: string;
        enrollment_id: string;
        author_id: string;
        revision: number;
        goal: string;
        status: 'draft' | 'published' | 'retired';
        version: number;
        published_at: string | null;
        created_at: string;
      }>(
        `SELECT id,enrollment_id,author_id,revision,goal,status,version,${TS('published_at', 'published_at')},${TS('created_at', 'created_at')}
         FROM learning_plans WHERE id=$1`,
        [planId],
      )
    ).rows[0];
    if (!row) throw new Error('Created plan missing');
    return {
      ...row,
      items: createdItems,
    };
  }

  async reviewSubmissionFromProposal(
    sql: SqlClient,
    data: {
      submission_id: string;
      reviewer_id: string;
      score: number;
      feedback: string;
      feedback_r2_key?: string | null;
      now: Date;
    },
  ) {
    await sql.query(
      'UPDATE submissions SET reviewer_id=$2,score=$3,feedback=$4,feedback_r2_key=$5,reviewed_at=$6,version=version+1 WHERE id=$1',
      [
        data.submission_id,
        data.reviewer_id,
        data.score,
        data.feedback,
        data.feedback_r2_key ?? null,
        data.now,
      ],
    );
    const row = (
      await sql.query<{
        id: string;
        assignment_id: string;
        student_id: string;
        answer_text: string;
        answer_url: string | null;
        content_r2_key: string | null;
        submitted_at: string;
        attempt_no: number;
        revision_request_id: string | null;
        revision_instructions: string | null;
        revision_due_at: string | null;
        reviewer_id: string | null;
        reviewed_at: string | null;
        score: number | null;
        feedback: string | null;
        feedback_r2_key: string | null;
        version: number;
      }>(
        `SELECT id,assignment_id,student_id,answer_text,answer_url,content_r2_key,${TS('submitted_at', 'submitted_at')},
                attempt_no,revision_request_id,revision_instructions,${TS('revision_due_at', 'revision_due_at')},
                reviewer_id,${TS('reviewed_at', 'reviewed_at')},score::float8 AS score,feedback,feedback_r2_key,version
         FROM submission_details WHERE id=$1`,
        [data.submission_id],
      )
    ).rows[0];
    if (!row) throw new Error('Reviewed submission missing');
    return row;
  }
}
