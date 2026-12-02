import { Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { isAdminWithAnyPermission } from '../../../shared/authorization/actor';
import type { SqlClient } from '../../../shared/database/database';
import type { AttainmentLevel, RubricMetadata, Skill } from '../../learning/learning.public';
import type { ReviewCardSourceType, ReviewCardStatus } from '../ai-practice.dto';
import type { FsrsState } from '../domain/fsrs-policy';
import type { KnowledgeGraphSignalsInput } from '../domain/knowledge-graph-policy';
import { resolveAnalyticRubricVersion } from '../domain/practice-policy';

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${alias}`;

export interface AuthorizedEnrollmentSummary {
  id: string;
  student_id: string;
  mentor_id: string;
  course_title_snapshot: string;
  course_code: string | null;
  target_description: string;
  learner_label: string;
}

@Injectable()
export class KnowledgeGraphRepository {
  async findAuthorizedEnrollment(
    sql: SqlClient,
    enrollmentId: string,
    actor: Actor,
  ): Promise<AuthorizedEnrollmentSummary | null> {
    const admin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const hasStudentRole = actor.roles.includes('student');
    const hasTeacherRole = actor.roles.includes('teacher');

    return (
      (
        await sql.query<AuthorizedEnrollmentSummary>(
          `SELECT e.id,e.student_id,e.mentor_id,e.course_title_snapshot,
                  c.code AS course_code,
                  COALESCE(sp.target_description,'') AS target_description,
                  u.display_name AS learner_label
           FROM enrollments e
           JOIN courses c ON c.id=e.course_id
           JOIN users u ON u.id=e.student_id
           LEFT JOIN student_profiles sp ON sp.user_id=e.student_id
           WHERE e.id=$1
             AND (
               $3
               OR ($4 AND e.student_id=$2)
               OR ($5 AND e.student_id<>$2 AND (
                 e.mentor_id=$2
                 OR EXISTS(SELECT 1 FROM lesson_details l WHERE l.enrollment_id=e.id AND l.teacher_id=$2 AND l.status='scheduled')
                 OR EXISTS(SELECT 1 FROM assignments a JOIN submissions b ON b.assignment_id=a.id
                   WHERE a.enrollment_id=e.id AND a.teacher_id=$2 AND a.deleted_at IS NULL AND b.submitted_at IS NOT NULL AND b.reviewed_at IS NULL)
               ))
             )`,
          [enrollmentId, actor.id, admin, hasStudentRole, hasTeacherRole],
        )
      ).rows[0] ?? null
    );
  }

  async findEnrollmentForAi(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<AuthorizedEnrollmentSummary | null> {
    return (
      (
        await sql.query<AuthorizedEnrollmentSummary>(
          `SELECT e.id,e.student_id,e.mentor_id,e.course_title_snapshot,
                  c.code AS course_code,
                  COALESCE(sp.target_description,'') AS target_description,
                  u.display_name AS learner_label
           FROM enrollments e
           JOIN courses c ON c.id=e.course_id
           JOIN users u ON u.id=e.student_id
           LEFT JOIN student_profiles sp ON sp.user_id=e.student_id
           WHERE e.id=$1`,
          [enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async loadSignals(
    sql: SqlClient,
    enrollment: AuthorizedEnrollmentSummary,
  ): Promise<KnowledgeGraphSignalsInput> {
    const latestAssessment = (
      await sql.query<{
        id: string;
        rubric_version: string;
      }>(
        `SELECT a.id,a.rubric_version
         FROM assessment_details a
         WHERE a.enrollment_id=$1 AND a.status='published'
           AND NOT EXISTS (
             SELECT 1 FROM assessment_details replacement
             WHERE replacement.supersedes_id=a.id AND replacement.status='published'
           )
         ORDER BY a.assessed_at DESC,a.id DESC LIMIT 1`,
        [enrollment.id],
      )
    ).rows[0];

    const planRow = (
      await sql.query<{ id: string; goal: string }>(
        `SELECT id,goal FROM learning_plans WHERE enrollment_id=$1 AND status='published' LIMIT 1`,
        [enrollment.id],
      )
    ).rows[0];

    const resolvedVersion = resolveAnalyticRubricVersion({
      latestAssessmentRubric: latestAssessment?.rubric_version ?? null,
      courseTitle: enrollment.course_title_snapshot,
      courseCode: enrollment.course_code,
      targetDescription: enrollment.target_description,
      planGoal: planRow?.goal ?? null,
    });

    const rubricRow = (
      await sql.query<
        Pick<RubricMetadata, 'version' | 'title' | 'scale_min' | 'scale_max' | 'unit_label'>
      >(
        `SELECT version,title,scale_min::float8 AS scale_min,scale_max::float8 AS scale_max,unit_label
           FROM rubric_definitions
           WHERE version=$1`,
        [latestAssessment?.rubric_version ?? resolvedVersion],
      )
    ).rows[0] ?? {
      version: 'general-comm-v1',
      title: 'General Communication v1',
      scale_min: 0,
      scale_max: 100,
      unit_label: 'điểm',
    };

    const skillScores = latestAssessment
      ? (
          await sql.query<{ skill: Skill; score: number; rationale: string }>(
            `SELECT skill,score::float8 AS score,COALESCE(rationale,'') AS rationale
             FROM assessment_scores
             WHERE assessment_id=$1
             ORDER BY skill`,
            [latestAssessment.id],
          )
        ).rows
      : [];

    const criterionScores = latestAssessment
      ? (
          await sql.query<{
            criterion_id: string;
            skill: Skill;
            task_code: string;
            criterion_code: string;
            title: string;
            score: number;
            rationale: string;
          }>(
            `SELECT s.criterion_id,c.skill,c.task_code,c.criterion_code,c.title,
                    s.score::float8 AS score,COALESCE(s.rationale,'') AS rationale
             FROM assessment_criterion_scores s
             JOIN rubric_criteria c ON c.id=s.criterion_id
             WHERE s.assessment_id=$1
             ORDER BY c.skill,c.display_order ASC`,
            [latestAssessment.id],
          )
        ).rows
      : [];

    const planItems = planRow
      ? (
          await sql.query<{
            id: string;
            skill: Skill;
            objective: string;
            target_score: number | null;
            target_date: string | null;
            stage_status: 'not_started' | 'in_progress' | 'completed';
            latest_attainment: AttainmentLevel | null;
            evidence_count: number;
          }>(
            `SELECT i.id,i.skill,i.objective,i.target_score::float8 AS target_score,
                    CASE WHEN i.target_date IS NULL THEN NULL ELSE to_char(i.target_date,'YYYY-MM-DD') END AS target_date,
                    COALESCE(sp.status,'not_started') AS stage_status,
                    (
                      SELECT ge.attainment
                      FROM learning_goal_evidence ge
                      WHERE ge.item_id=i.id
                      ORDER BY ge.created_at DESC,ge.id DESC
                      LIMIT 1
                    ) AS latest_attainment,
                    (
                      SELECT COUNT(*)::int FROM learning_goal_evidence ge WHERE ge.item_id=i.id
                    ) AS evidence_count
             FROM learning_plan_items i
             LEFT JOIN learning_stage_progress sp ON sp.item_id=i.id
             WHERE i.plan_id=$1
             ORDER BY i.sequence_no ASC
             LIMIT 30`,
            [planRow.id],
          )
        ).rows
      : [];

    const lessonErrors = (
      await sql.query<{
        id: string;
        lesson_id: string;
        category: 'pronunciation' | 'grammar' | 'vocabulary' | 'fluency';
        learner_expression: string;
        corrected_expression: string;
        explanation: string;
      }>(
        `SELECT ei.id,ei.lesson_id,ei.category,ei.learner_expression,ei.corrected_expression,ei.explanation
         FROM lesson_error_items ei
         JOIN lesson_notes ln ON ln.lesson_id=ei.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1 AND l.status='completed'
         ORDER BY l.starts_at DESC,ei.sequence_no ASC
         LIMIT 30`,
        [enrollment.id],
      )
    ).rows;

    const lessonTakeaways = (
      await sql.query<{
        id: string;
        lesson_id: string;
        phrase: string;
        usage_note: string;
      }>(
        `SELECT lt.id,lt.lesson_id,lt.phrase,lt.usage_note
         FROM lesson_takeaways lt
         JOIN lesson_notes ln ON ln.lesson_id=lt.lesson_id
         JOIN lessons l ON l.id=ln.lesson_id
         WHERE l.enrollment_id=$1 AND l.status='completed'
         ORDER BY l.starts_at DESC,lt.sequence_no ASC
         LIMIT 25`,
        [enrollment.id],
      )
    ).rows;

    const reviewCards = (
      await sql.query<{
        id: string;
        source_type: ReviewCardSourceType;
        source_id: string;
        skill: Skill;
        category: string;
        prompt_front: string;
        answer_back: string;
        example_sentence: string | null;
        leitner_box: number;
        due_at: string;
        last_reviewed_at: string | null;
        repetitions: number;
        lapses: number;
        status: ReviewCardStatus;
        fsrs_state: FsrsState;
        fsrs_stability: number;
        fsrs_difficulty: number;
        fsrs_elapsed_days: number;
        fsrs_scheduled_days: number;
        fsrs_step: number;
      }>(
        `SELECT c.id,c.source_type,c.source_id,c.skill,c.category,c.prompt_front,c.answer_back,
                c.example_sentence,c.leitner_box,
                ${TS('c.due_at', 'due_at')},
                ${TS('c.last_reviewed_at', 'last_reviewed_at')},
                c.repetitions,c.lapses,c.status,c.fsrs_state,
                c.fsrs_stability::float8 AS fsrs_stability,
                c.fsrs_difficulty::float8 AS fsrs_difficulty,
                c.fsrs_elapsed_days,c.fsrs_scheduled_days,c.fsrs_step
         FROM ai_practice_review_cards c
         WHERE c.enrollment_id=$1 AND c.status <> 'archived'
         ORDER BY (CASE WHEN c.status='active' THEN 0 ELSE 1 END) ASC,
                  c.due_at ASC,
                  c.lapses DESC,
                  c.updated_at DESC
         LIMIT 60`,
        [enrollment.id],
      )
    ).rows;

    const recentPracticeScores = (
      await sql.query<{ skill: Skill; score: number }>(
        `SELECT DISTINCT ON (s.skill)
                s.skill,
                a.overall_band_estimate::float8 AS score
         FROM ai_practice_attempts a
         JOIN ai_practice_sessions s ON s.id=a.session_id
         WHERE s.enrollment_id=$1
           AND s.student_id=$2
           AND a.status='succeeded'
           AND a.overall_band_estimate IS NOT NULL
           AND COALESCE(a.rubric_version, s.rubric_version)=$3
         ORDER BY s.skill,a.completed_at DESC NULLS LAST,a.created_at DESC,a.attempt_number DESC,a.id DESC`,
        [enrollment.id, enrollment.student_id, rubricRow.version],
      )
    ).rows;

    return {
      enrollment_id: enrollment.id,
      course_title: enrollment.course_title_snapshot,
      learner_label: enrollment.learner_label,
      rubric: rubricRow,
      skill_scores: skillScores,
      criterion_scores: criterionScores,
      plan_items: planItems,
      lesson_errors: lessonErrors,
      lesson_takeaways: lessonTakeaways,
      review_cards: reviewCards,
      recent_practice_scores: recentPracticeScores,
    };
  }
}
