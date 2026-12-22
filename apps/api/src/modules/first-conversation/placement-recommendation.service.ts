import {
  publicPlacement,
  livePlacementEnabled,
  invitedPlacement,
} from '../../shared/config/placement-canary';
import { admitsPlacement, isolatedPlacementQa } from './placement-start.policy';
import { Inject, Injectable } from '@nestjs/common';
import { AppConfig } from '../../shared/config/app-config';
import type { SqlClient } from '../../shared/database/database';
import { AppError } from '../../shared/errors/app-error';
import {
  buildSkillProfile,
  canPublish,
  catalog,
  officeGoal,
  proposeNextTask,
  type ClassroomEvidence,
  type DecisionRef,
  type Recommendation,
} from '../pce/domain/placement-evidence.policy';

interface Snapshot {
  attemptId: string | null;
  revision: number;
  decisionId: string | null;
  recommendation: Recommendation;
}
type DraftTable = 'curriculum_modules' | 'learning_plans';

@Injectable()
export class PlacementRecommendationService {
  constructor(@Inject(AppConfig) private readonly config: AppConfig) {}
  enabled() {
    const env = this.config.env;
    return (
      (env.NODE_ENV !== 'production' || isolatedPlacementQa(env) || livePlacementEnabled(env)) &&
      env.PLACEMENT_EVIDENCE_ENABLED &&
      env.PLACEMENT_PILOT_ENABLED &&
      env.FIRST_CONVERSATION_ENABLED &&
      env.FIRST_CONVERSATION_ASSESSMENT_ENABLED
    );
  }

  async invitedLesson(
    sql: SqlClient,
    lessonId: string,
    actor: { id: string; roles: readonly string[] },
  ) {
    const env = this.config.env;
    if (!invitedPlacement(env) && !publicPlacement(env)) return false;
    const row = (
      await sql.query<{ student_id: string; teacher_id: string }>(
        `SELECT e.student_id, COALESCE(l.substitute_teacher_id,a.teacher_id) teacher_id
    FROM lessons l JOIN enrollments e ON e.id=l.enrollment_id
    JOIN teacher_availabilities a ON a.id=l.availability_id
    WHERE l.id=$1 AND l.status IN ('scheduled','completed')
    AND NOT EXISTS(SELECT 1 FROM lessons earlier WHERE earlier.enrollment_id=l.enrollment_id
    AND earlier.status IN ('scheduled','completed') AND (earlier.starts_at,earlier.id)<(l.starts_at,l.id))`,
        [lessonId],
      )
    ).rows[0];
    return (
      !!row &&
      row.student_id !== row.teacher_id &&
      (publicPlacement(env) ||
        (env.PLACEMENT_STUDENT_IDS.includes(row.student_id) &&
          env.PLACEMENT_TEACHER_IDS.includes(row.teacher_id))) &&
      ((actor.id === row.student_id && actor.roles.includes('student')) ||
        (actor.id === row.teacher_id && actor.roles.includes('teacher')))
    );
  }

  // Include trial evidence only on an approved upgrade. Out-of-scope rows cannot
  // satisfy the two-skill requirement even if they belong to the same student.
  async load(
    sql: SqlClient,
    student: string,
    enrollment?: string,
    lock = false,
  ): Promise<Snapshot | null> {
    if (!this.enabled()) return null;
    if (this.config.env.NODE_ENV === 'production' && !admitsPlacement(this.config.env, student))
      return null;
    const active = (
      await sql.query<{ active_attempt_id: string | null }>(
        `SELECT active_attempt_id FROM first_conversation_assessments WHERE student_id=$1 ${lock ? 'FOR SHARE' : ''}`,
        [student],
      )
    ).rows[0]?.active_attempt_id;
    const lessons = (
      await sql.query<{ id: string; attempt_id: string; own: boolean; valid: boolean }>(
        `SELECT l.id,o.attempt_id,l.enrollment_id=$2 AS own,l.status IN ('scheduled','completed') AS valid
 FROM placement_observations o JOIN lessons l ON l.id=o.lesson_id JOIN enrollments e ON e.id=l.enrollment_id
 WHERE e.student_id=$1 AND ($2::uuid IS NULL OR e.id=$2 OR (l.status='completed'
 AND EXISTS(SELECT 1 FROM enrollment_requests t JOIN enrollment_requests u ON t.student_id=u.student_id
 WHERE t.enrollment_id=e.id AND t.request_kind='trial' AND t.status='approved'
 AND u.enrollment_id=$2 AND u.request_kind='upgrade' AND u.status='approved')))
 ORDER BY own DESC,l.starts_at DESC ${lock ? 'FOR SHARE OF l,e' : ''}`,
        [student, enrollment ?? null],
      )
    ).rows;
    const valid = lessons.filter((l) => l.valid);
    const id = valid.find((l) => l.own)?.attempt_id ?? active ?? valid[0]?.attempt_id;
    if (!id && !lessons.length && !this.config.env.PLACEMENT_STUDENT_IDS.includes(student))
      return null;
    const attempt = id
      ? (
          await sql.query<{ revision: number; source: string; state: string }>(
            `SELECT revision,source,state FROM placement_attempts WHERE id=$1 AND student_id=$2 ${lock ? 'FOR SHARE' : ''}`,
            [id, student],
          )
        ).rows[0]
      : undefined;
    if (id && !attempt) throw new AppError(409, 'VERSION_CONFLICT');
    const revision = attempt?.revision ?? 0;
    const lessonIds = valid.filter((row) => row.attempt_id === id).map((row) => row.id);
    const rows = id
      ? (
          await sql.query<ClassroomEvidence>(
            `SELECT o.id,o.skill,o.phase,(o.result->>'completed')::boolean completed,
 (o.result->>'correct')::int correct,(o.result->>'total')::int total FROM placement_observations o
 WHERE o.attempt_id=$1 AND o.lesson_id=ANY($2::uuid[]) AND o.revision<=$3
 AND o.skill IN ('reading','speaking') AND NOT EXISTS(SELECT 1 FROM placement_observations c WHERE c.replaces_id=o.id)
 ORDER BY o.revision`,
            [id, lessonIds, revision],
          )
        ).rows
      : [];
    const decision = id
      ? ((
          await sql.query<DecisionRef>(
            `SELECT id,status,evidence_version,reviewer_id FROM placement_decisions
 WHERE attempt_id=$1 AND evidence_version=$2 AND status='confirmed'
 AND recommendation->>'scope'='reading_speaking' AND recommendation->>'lesson_id'=ANY($3::text[])
 AND recommendation->'observation_ids'=to_jsonb($4::text[])`,
            [id, revision, lessonIds, rows.map((r) => r.id)],
          )
        ).rows[0] ?? null)
      : null;
    const profile = buildSkillProfile(rows);
    const complete = [profile.reading, profile.speaking].every(
      (s) => s.independent !== null && (attempt?.source !== 'direct' || s.transfer !== null),
    );
    const verified =
      complete &&
      canPublish(decision, revision) &&
      (!active || active === id) &&
      (attempt?.source === 'direct'
        ? attempt.state === 'closed'
        : attempt?.state === 'submitted' && id === active);
    const recommendation = await proposeNextTask(profile, officeGoal, catalog);
    return {
      attemptId: id ?? null,
      revision,
      decisionId: verified && decision ? decision.id : null,
      recommendation,
    };
  }

  async recheck(
    sql: SqlClient,
    student: string,
    enrollment: string | undefined,
    prior: Snapshot | null,
  ) {
    const latest = await this.load(sql, student, enrollment, true);
    if (
      prior?.attemptId !== latest?.attemptId ||
      prior?.revision !== latest?.revision ||
      prior?.decisionId !== latest?.decisionId ||
      prior?.recommendation.task_id !== latest?.recommendation.task_id
    )
      throw new AppError(409, 'VERSION_CONFLICT');
  }

  async stampPlan(sql: SqlClient, student: string, enrollment: string, id: string) {
    const current = await this.load(sql, student, enrollment, true);
    // A manual plan with no attempt yet has no pilot evidence to preserve.
    if (current?.attemptId)
      await sql.query(
        "UPDATE learning_plans SET placement_review_required=TRUE,placement_decision_id=$2 WHERE id=$1 AND status='draft'",
        [id, current.decisionId],
      );
  }

  async authorizePublication(
    sql: SqlClient,
    student: string,
    enrollment: string,
    table: DraftTable,
    id: string,
  ) {
    const current = await this.load(sql, student, enrollment, true);
    const draft = (
      await sql.query<{ placement_decision_id: string | null; placement_review_required: boolean }>(
        `SELECT placement_decision_id,placement_review_required FROM ${table} WHERE id=$1 FOR SHARE`,
        [id],
      )
    ).rows[0];
    const stamp = draft?.placement_decision_id;
    if (!current && !stamp && !draft?.placement_review_required) return;
    if (!current?.decisionId || current.decisionId !== stamp)
      throw new AppError(409, 'VERSION_CONFLICT');
    return { id: stamp, recommendation: current.recommendation };
  }
}
