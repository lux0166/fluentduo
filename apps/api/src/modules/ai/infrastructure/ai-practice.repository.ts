import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { OnboardingPolicy, OnboardingStatus } from '../../academics/onboarding.policy';
import { ENROLLMENT_COLUMNS, ONBOARDING_STATUS_SQL } from '../../academics/academics.public';
import type { RubricCriterion, RubricMetadata, Skill } from '../../learning/learning.public';
import type { AiProviderName } from '../ai.dto';
import type {
  DifficultyBand,
  PracticeAttemptStatus,
  PracticeFeedbackPayload,
  PracticeGradingMode,
  PracticeMode,
  PracticeSessionStatus,
  PracticeSubmissionPayload,
} from '../ai-practice.dto';

export interface EnrollmentPracticeRow {
  id: string;
  student_id: string;
  mentor_id: string;
  course_id: string;
  course_title_snapshot: string;
  course_code: string;
  status: 'active' | 'paused' | 'closed';
  onboarding_policy_snapshot: OnboardingPolicy;
  onboarding_status: OnboardingStatus;
  target_description: string;
}

export interface PracticeSessionRow {
  id: string;
  enrollment_id: string;
  student_id: string;
  skill: Skill;
  mode: PracticeMode;
  rubric_version: string;
  topic_title: string;
  focus_goal_id: string | null;
  source_lesson_error_id: string | null;
  source_takeaway_id: string | null;
  difficulty_band: DifficultyBand;
  prompt_payload: unknown;
  status: PracticeSessionStatus;
  provider_name: AiProviderName;
  model_name: string;
  prompt_version: string;
  source_context_hash: string;
  error_code: string | null;
  version: number;
  created_at: string;
  expires_at: string | null;
}

export interface PracticeAttemptRow {
  id: string;
  session_id: string;
  attempt_number: number;
  submission_payload: PracticeSubmissionPayload;
  transcript_text: string | null;
  ai_feedback_payload: PracticeFeedbackPayload | null;
  rubric_version: string | null;
  criteria_evaluated: string[] | null;
  criteria_omitted: string[] | null;
  overall_band_estimate: number | null;
  grading_mode: PracticeGradingMode;
  status: PracticeAttemptStatus;
  provider_name: string | null;
  model_name: string | null;
  error_code: string | null;
  created_at: string;
  completed_at: string | null;
}

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

const SESSION_COLUMNS = `s.id,s.enrollment_id,s.student_id,s.skill,s.mode,s.rubric_version,s.topic_title,s.focus_goal_id,s.source_lesson_error_id,s.source_takeaway_id,s.difficulty_band,s.prompt_payload,s.status,s.provider_name,s.model_name,s.prompt_version,s.source_context_hash,s.error_code,s.version,${TS('s.created_at', 'created_at')},${TS('s.expires_at', 'expires_at')}`;

const ATTEMPT_COLUMNS = `a.id,a.session_id,a.attempt_number,a.submission_payload,a.transcript_text,a.ai_feedback_payload,a.rubric_version,a.criteria_evaluated,a.criteria_omitted,a.overall_band_estimate::float8 AS overall_band_estimate,a.grading_mode,a.status,a.provider_name,a.model_name,a.error_code,${TS('a.created_at', 'created_at')},${TS('a.completed_at', 'completed_at')}`;

@Injectable()
export class AiPracticeRepository {
  async findEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    lockMode: 'none' | 'share' | 'update' = 'none',
  ): Promise<EnrollmentPracticeRow | null> {
    if (lockMode === 'update') {
      const locked = await sql.query<{ id: string }>(
        'SELECT id FROM enrollments WHERE id=$1 FOR UPDATE',
        [enrollmentId],
      );
      if (!locked.rowCount) return null;
    } else if (lockMode === 'share') {
      const locked = await sql.query<{ id: string }>(
        'SELECT id FROM enrollments WHERE id=$1 FOR SHARE',
        [enrollmentId],
      );
      if (!locked.rowCount) return null;
    }

    const row = (
      await sql.query<EnrollmentPracticeRow>(
        `SELECT ${ENROLLMENT_COLUMNS},
                c.code AS course_code,
                (${ONBOARDING_STATUS_SQL}) AS onboarding_status,
                COALESCE(sp.target_description,'') AS target_description
         FROM enrollments e
         JOIN courses c ON c.id=e.course_id
         LEFT JOIN student_profiles sp ON sp.user_id=e.student_id
         WHERE e.id=$1`,
        [enrollmentId],
      )
    ).rows[0];
    return row ?? null;
  }

  async lockStudentQuotaScope(sql: SqlClient, studentId: string): Promise<void> {
    await sql.query('SELECT user_id FROM student_profiles WHERE user_id=$1 FOR UPDATE', [
      studentId,
    ]);
  }

  async countStudentSessionsSince(
    sql: SqlClient,
    studentId: string,
    sinceIso: string,
  ): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        'SELECT COUNT(*)::int AS count FROM ai_practice_sessions WHERE student_id=$1 AND created_at>=$2::timestamptz',
        [studentId, sinceIso],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async countDueReviewCards(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
    asOfIso: string,
  ): Promise<number> {
    const row = (
      await sql.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM ai_practice_review_cards
         WHERE enrollment_id=$1 AND student_id=$2 AND status='active' AND due_at<=$3::timestamptz`,
        [enrollmentId, studentId, asOfIso],
      )
    ).rows[0];
    return row?.count ?? 0;
  }

  async findLatestAssessmentContext(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<{
    rubric_version: string | null;
    scores: Array<{
      skill: Skill;
      score: number;
      scale_min: number;
      scale_max: number;
      unit_label: string;
    }>;
  }> {
    const latest = (
      await sql.query<{
        id: string;
        rubric_version: string;
        scale_min: number;
        scale_max: number;
        unit_label: string;
      }>(
        `SELECT a.id,a.rubric_version,d.scale_min::float8 AS scale_min,d.scale_max::float8 AS scale_max,d.unit_label
         FROM assessment_details a
         JOIN rubric_definitions d ON d.version=a.rubric_version
         WHERE a.enrollment_id=$1 AND a.status='published'
           AND NOT EXISTS (SELECT 1 FROM assessment_details r WHERE r.supersedes_id=a.id AND r.status='published')
         ORDER BY a.assessed_at DESC,a.id DESC LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];

    if (!latest) {
      return { rubric_version: null, scores: [] };
    }

    const scoreRows = (
      await sql.query<{ skill: Skill; score: number }>(
        'SELECT skill,score::float8 AS score FROM assessment_scores WHERE assessment_id=$1 ORDER BY skill',
        [latest.id],
      )
    ).rows;

    return {
      rubric_version: latest.rubric_version,
      scores: scoreRows.map((row) => ({
        skill: row.skill,
        score: row.score,
        scale_min: latest.scale_min,
        scale_max: latest.scale_max,
        unit_label: latest.unit_label,
      })),
    };
  }

  async findPublishedPlanSummary(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<{
    plan_id: string;
    goal: string;
    incomplete_items: Array<{ id: string; skill: Skill; objective: string }>;
  } | null> {
    const plan = (
      await sql.query<{ id: string; goal: string }>(
        `SELECT id,goal FROM learning_plans WHERE enrollment_id=$1 AND status='published' LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];
    if (!plan) return null;

    const items = (
      await sql.query<{ id: string; skill: Skill; objective: string }>(
        `SELECT i.id,i.skill,i.objective
         FROM learning_plan_items i
         LEFT JOIN learning_stage_progress sp ON sp.item_id=i.id
         WHERE i.plan_id=$1 AND COALESCE(sp.status,'not_started') <> 'completed'
         ORDER BY i.sequence_no ASC`,
        [plan.id],
      )
    ).rows;

    return {
      plan_id: plan.id,
      goal: plan.goal,
      incomplete_items: items,
    };
  }

  async findLessonErrorSignals(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<{
    errorCountBySkill: Partial<Record<Skill, number>>;
    latestError: {
      id: string;
      category: string;
      learner_expression: string;
      corrected_expression: string;
      explanation: string;
    } | null;
    latestTakeaway: {
      id: string;
      phrase: string;
      usage_note: string;
    } | null;
  }> {
    const errorRows = (
      await sql.query<{
        id: string;
        category: string;
        learner_expression: string;
        corrected_expression: string;
        explanation: string;
      }>(
        `SELECT ei.id,ei.category,ei.learner_expression,ei.corrected_expression,ei.explanation
         FROM lesson_error_items ei
         JOIN lesson_notes ln ON ln.lesson_id=ei.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1
         ORDER BY ln.updated_at DESC,ei.sequence_no ASC
         LIMIT 50`,
        [enrollmentId],
      )
    ).rows;

    const counts: Partial<Record<Skill, number>> = {};
    for (const err of errorRows) {
      const mappedSkill: Skill =
        err.category === 'pronunciation' || err.category === 'fluency' ? 'speaking' : 'writing';
      counts[mappedSkill] = (counts[mappedSkill] ?? 0) + 1;
    }

    const takeawayRow = (
      await sql.query<{ id: string; phrase: string; usage_note: string }>(
        `SELECT lt.id,lt.phrase,lt.usage_note
         FROM lesson_takeaways lt
         JOIN lesson_notes ln ON ln.lesson_id=lt.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1
         ORDER BY ln.updated_at DESC,lt.sequence_no ASC
         LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];

    return {
      errorCountBySkill: counts,
      latestError: errorRows[0] ?? null,
      latestTakeaway: takeawayRow ?? null,
    };
  }

  async findRubricMetadata(sql: SqlClient, version: string): Promise<RubricMetadata | null> {
    return (
      (
        await sql.query<RubricMetadata>(
          `SELECT version,program,title,scale_min::float8 AS scale_min,scale_max::float8 AS scale_max,step::float8 AS step,unit_label,aggregation_rule,review_status
           FROM rubric_definitions
           WHERE version=$1`,
          [version],
        )
      ).rows[0] ?? null
    );
  }

  async findRubricsMetadataMap(
    sql: SqlClient,
    versions: readonly string[],
  ): Promise<Map<string, RubricMetadata>> {
    const map = new Map<string, RubricMetadata>();
    const unique = [...new Set(versions)];
    if (!unique.length) return map;
    const rows = (
      await sql.query<RubricMetadata>(
        `SELECT version,program,title,scale_min::float8 AS scale_min,scale_max::float8 AS scale_max,step::float8 AS step,unit_label,aggregation_rule,review_status
         FROM rubric_definitions
         WHERE version=ANY($1::text[])`,
        [unique],
      )
    ).rows;
    for (const row of rows) {
      map.set(row.version, row);
    }
    return map;
  }

  async listRubricCriteria(
    sql: SqlClient,
    rubricVersion: string,
    skill: Skill,
    taskCode: string | null = null,
  ): Promise<RubricCriterion[]> {
    return (
      await sql.query<RubricCriterion>(
        `SELECT id,rubric_version,skill,task_code,criterion_code,title,description,display_order,weight::float8 AS weight
         FROM rubric_criteria
         WHERE rubric_version=$1 AND skill=$2 AND ($3::text IS NULL OR task_code=$3)
         ORDER BY task_code ASC,display_order ASC`,
        [rubricVersion, skill, taskCode],
      )
    ).rows;
  }

  async findGoalItemInEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    goalItemId: string,
  ): Promise<{ id: string; skill: Skill; objective: string; plan_status: string } | null> {
    return (
      (
        await sql.query<{ id: string; skill: Skill; objective: string; plan_status: string }>(
          `SELECT i.id,i.skill,i.objective,p.status AS plan_status
           FROM learning_plan_items i
           JOIN learning_plans p ON p.id=i.plan_id
           WHERE i.id=$1 AND p.enrollment_id=$2`,
          [goalItemId, enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async findLessonErrorInEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    errorId: string,
  ): Promise<{
    id: string;
    category: string;
    learner_expression: string;
    corrected_expression: string;
    explanation: string;
  } | null> {
    return (
      (
        await sql.query<{
          id: string;
          category: string;
          learner_expression: string;
          corrected_expression: string;
          explanation: string;
        }>(
          `SELECT ei.id,ei.category,ei.learner_expression,ei.corrected_expression,ei.explanation
           FROM lesson_error_items ei
           JOIN lesson_notes ln ON ln.lesson_id=ei.lesson_id
           JOIN lessons l ON l.id=ln.lesson_id
           WHERE ei.id=$1 AND l.enrollment_id=$2`,
          [errorId, enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async findTakeawayInEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    takeawayId: string,
  ): Promise<{ id: string; phrase: string; usage_note: string } | null> {
    return (
      (
        await sql.query<{ id: string; phrase: string; usage_note: string }>(
          `SELECT lt.id,lt.phrase,lt.usage_note
           FROM lesson_takeaways lt
           JOIN lesson_notes ln ON ln.lesson_id=lt.lesson_id
           JOIN lessons l ON l.id=ln.lesson_id
           WHERE lt.id=$1 AND l.enrollment_id=$2`,
          [takeawayId, enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async insertSession(
    sql: SqlClient,
    data: {
      id: string;
      enrollment_id: string;
      student_id: string;
      skill: Skill;
      mode: PracticeMode;
      rubric_version: string;
      topic_title: string;
      focus_goal_id: string | null;
      source_lesson_error_id: string | null;
      source_takeaway_id: string | null;
      difficulty_band: DifficultyBand;
      prompt_payload: unknown;
      provider_name: AiProviderName;
      model_name: string;
      prompt_version: string;
      source_context_hash: string;
      created_at: Date;
      expires_at: Date;
    },
  ): Promise<PracticeSessionRow> {
    await sql.query(
      `INSERT INTO ai_practice_sessions (
         id,enrollment_id,student_id,skill,mode,rubric_version,topic_title,
         focus_goal_id,source_lesson_error_id,source_takeaway_id,difficulty_band,
         prompt_payload,status,provider_name,model_name,prompt_version,source_context_hash,
         created_at,expires_at
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,'queued',$13,$14,$15,$16,$17,$18)`,
      [
        data.id,
        data.enrollment_id,
        data.student_id,
        data.skill,
        data.mode,
        data.rubric_version,
        data.topic_title,
        data.focus_goal_id,
        data.source_lesson_error_id,
        data.source_takeaway_id,
        data.difficulty_band,
        JSON.stringify(data.prompt_payload),
        data.provider_name,
        data.model_name,
        data.prompt_version,
        data.source_context_hash,
        data.created_at,
        data.expires_at,
      ],
    );
    const created = await this.findSessionById(sql, data.id);
    if (!created) throw new Error('Inserted ai_practice_session missing');
    return created;
  }

  async findSessionById(
    sql: SqlClient,
    sessionId: string,
    lockMode: 'none' | 'update' = 'none',
  ): Promise<PracticeSessionRow | null> {
    const lockClause = lockMode === 'update' ? ' FOR UPDATE' : '';
    return (
      (
        await sql.query<PracticeSessionRow>(
          `SELECT ${SESSION_COLUMNS} FROM ai_practice_sessions s WHERE s.id=$1${lockClause}`,
          [sessionId],
        )
      ).rows[0] ?? null
    );
  }

  async listAttemptsForSessions(
    sql: SqlClient,
    sessionIds: readonly string[],
  ): Promise<Map<string, PracticeAttemptRow[]>> {
    const grouped = new Map<string, PracticeAttemptRow[]>();
    if (!sessionIds.length) return grouped;
    const rows = (
      await sql.query<PracticeAttemptRow>(
        `SELECT ${ATTEMPT_COLUMNS}
         FROM ai_practice_attempts a
         WHERE a.session_id=ANY($1::uuid[])
         ORDER BY a.session_id,a.attempt_number ASC`,
        [sessionIds],
      )
    ).rows;
    for (const row of rows) {
      const list = grouped.get(row.session_id) ?? [];
      list.push(row);
      grouped.set(row.session_id, list);
    }
    return grouped;
  }

  async listSessionsForStudent(
    sql: SqlClient,
    filter: {
      student_id: string;
      enrollment_id?: string | undefined;
      skill?: Skill | undefined;
      status?: PracticeSessionStatus | undefined;
    },
    limit: number,
    before: { id: string; created_at: string } | null,
  ): Promise<PracticeSessionRow[]> {
    return (
      await sql.query<PracticeSessionRow>(
        `SELECT ${SESSION_COLUMNS}
         FROM ai_practice_sessions s
         WHERE s.student_id=$1
           AND ($2::uuid IS NULL OR s.enrollment_id=$2)
           AND ($3::text IS NULL OR s.skill=$3)
           AND ($4::text IS NULL OR s.status=$4)
           AND ($5::timestamptz IS NULL OR (s.created_at,s.id)<($5::timestamptz,$6::uuid))
         ORDER BY s.created_at DESC,s.id DESC
         LIMIT $7`,
        [
          filter.student_id,
          filter.enrollment_id ?? null,
          filter.skill ?? null,
          filter.status ?? null,
          before?.created_at ?? null,
          before?.id ?? null,
          limit,
        ],
      )
    ).rows;
  }

  async markSessionReady(
    sql: SqlClient,
    sessionId: string,
    data: {
      topic_title: string;
      prompt_payload: unknown;
      provider_name: AiProviderName;
      model_name: string;
    },
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_practice_sessions
           SET status='ready',topic_title=$2,prompt_payload=$3::jsonb,provider_name=$4,model_name=$5,error_code=NULL,version=version+1
           WHERE id=$1 AND status='queued'`,
          [
            sessionId,
            data.topic_title.slice(0, 200),
            JSON.stringify(data.prompt_payload),
            data.provider_name,
            data.model_name,
          ],
        )
      ).rowCount === 1
    );
  }

  async markSessionFailed(sql: SqlClient, sessionId: string, errorCode: string): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_practice_sessions
           SET status='failed',error_code=$2,version=version+1
           WHERE id=$1 AND status='queued'`,
          [sessionId, errorCode],
        )
      ).rowCount === 1
    );
  }

  async updateSessionStatus(
    sql: SqlClient,
    sessionId: string,
    fromStatuses: readonly PracticeSessionStatus[],
    nextStatus: PracticeSessionStatus,
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_practice_sessions
           SET status=$3,version=version+1
           WHERE id=$1 AND status=ANY($2::text[])`,
          [sessionId, fromStatuses, nextStatus],
        )
      ).rowCount === 1
    );
  }

  async insertAttempt(
    sql: SqlClient,
    data: {
      id?: string;
      session_id: string;
      attempt_number: number;
      submission_payload: PracticeSubmissionPayload;
      transcript_text: string | null;
      ai_feedback_payload: PracticeFeedbackPayload | null;
      rubric_version: string;
      criteria_evaluated: string[] | null;
      criteria_omitted: string[] | null;
      overall_band_estimate: number | null;
      grading_mode: PracticeGradingMode;
      status: PracticeAttemptStatus;
      provider_name: string | null;
      model_name: string | null;
      error_code: string | null;
      created_at: Date;
      completed_at: Date | null;
    },
  ): Promise<PracticeAttemptRow> {
    const attemptId = data.id ?? randomUUID();
    await sql.query(
      `INSERT INTO ai_practice_attempts (
         id,session_id,attempt_number,submission_payload,transcript_text,ai_feedback_payload,
         rubric_version,criteria_evaluated,criteria_omitted,overall_band_estimate,
         grading_mode,status,provider_name,model_name,error_code,created_at,completed_at
       ) VALUES ($1,$2,$3,$4::jsonb,$5,$6::jsonb,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
      [
        attemptId,
        data.session_id,
        data.attempt_number,
        JSON.stringify(data.submission_payload),
        data.transcript_text,
        data.ai_feedback_payload ? JSON.stringify(data.ai_feedback_payload) : null,
        data.rubric_version,
        data.criteria_evaluated,
        data.criteria_omitted,
        data.overall_band_estimate,
        data.grading_mode,
        data.status,
        data.provider_name,
        data.model_name,
        data.error_code,
        data.created_at,
        data.completed_at,
      ],
    );
    const saved = await this.findAttemptById(sql, attemptId);
    if (!saved) throw new Error('Inserted ai_practice_attempt missing');
    return saved;
  }

  async findAttemptById(sql: SqlClient, attemptId: string): Promise<PracticeAttemptRow | null> {
    return (
      (
        await sql.query<PracticeAttemptRow>(
          `SELECT ${ATTEMPT_COLUMNS} FROM ai_practice_attempts a WHERE a.id=$1`,
          [attemptId],
        )
      ).rows[0] ?? null
    );
  }

  async claimQueuedAttempt(sql: SqlClient, attemptId: string): Promise<PracticeAttemptRow | null> {
    const claimed = (
      await sql.query<{ id: string }>(
        `UPDATE ai_practice_attempts
         SET status='running'
         WHERE id=$1 AND status='queued'
         RETURNING id`,
        [attemptId],
      )
    ).rows[0];
    if (!claimed) return null;
    return this.findAttemptById(sql, claimed.id);
  }

  async markAttemptSucceeded(
    sql: SqlClient,
    attemptId: string,
    data: {
      ai_feedback_payload: PracticeFeedbackPayload;
      criteria_evaluated: string[];
      criteria_omitted: string[];
      overall_band_estimate: number;
      grading_mode: PracticeGradingMode;
      provider_name: string;
      model_name: string;
      completed_at: Date;
    },
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_practice_attempts
           SET status='succeeded',ai_feedback_payload=$2::jsonb,criteria_evaluated=$3,criteria_omitted=$4,
               overall_band_estimate=$5,grading_mode=$6,provider_name=$7,model_name=$8,
               error_code=NULL,completed_at=$9
           WHERE id=$1 AND status='running'`,
          [
            attemptId,
            JSON.stringify(data.ai_feedback_payload),
            data.criteria_evaluated,
            data.criteria_omitted,
            data.overall_band_estimate,
            data.grading_mode,
            data.provider_name,
            data.model_name,
            data.completed_at,
          ],
        )
      ).rowCount === 1
    );
  }

  async markAttemptFailed(
    sql: SqlClient,
    attemptId: string,
    errorCode: string,
    completedAt: Date,
  ): Promise<boolean> {
    return (
      (
        await sql.query(
          `UPDATE ai_practice_attempts
           SET status='failed',grading_mode='failed',error_code=$2,completed_at=$3
           WHERE id=$1 AND status IN ('queued','running')`,
          [attemptId, errorCode, completedAt],
        )
      ).rowCount === 1
    );
  }

  async findPreviousSucceededScore(
    sql: SqlClient,
    sessionId: string,
    beforeAttemptNumber: number,
  ): Promise<number | null> {
    const row = (
      await sql.query<{ overall_band_estimate: number | null }>(
        `SELECT overall_band_estimate::float8 AS overall_band_estimate
         FROM ai_practice_attempts
         WHERE session_id=$1 AND attempt_number<$2 AND status='succeeded' AND overall_band_estimate IS NOT NULL
         ORDER BY attempt_number DESC LIMIT 1`,
        [sessionId, beforeAttemptNumber],
      )
    ).rows[0];
    return row?.overall_band_estimate ?? null;
  }

  async recoverInterruptedWork(sql: SqlClient): Promise<{
    sessionIds: string[];
    attemptIds: string[];
  }> {
    await sql.query(
      `UPDATE ai_practice_attempts
       SET status='queued'
       WHERE status='running'`,
    );
    const sessionRows = (
      await sql.query<{ id: string }>(
        `SELECT id FROM ai_practice_sessions WHERE status='queued' ORDER BY created_at ASC,id ASC LIMIT 50`,
      )
    ).rows;
    const attemptRows = (
      await sql.query<{ id: string }>(
        `SELECT id FROM ai_practice_attempts WHERE status='queued' ORDER BY created_at ASC,id ASC LIMIT 50`,
      )
    ).rows;
    return {
      sessionIds: sessionRows.map((r) => r.id),
      attemptIds: attemptRows.map((r) => r.id),
    };
  }
}
