import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ${alias}`;

export interface PlacementEvidenceRow {
  student_id: string;
  blueprint: string;
  evidence_revision: number;
  listening_result: Record<string, unknown> | null;
  speaking_result: Record<string, unknown> | null;
  diagnostic_result: Record<string, unknown> | null;
  ai_evaluation: Record<string, unknown> | null;
  recorded_at: string | null;
}

export interface TimelineAssessmentRow {
  id: string;
  rubric_version: string;
  source_kind: string | null;
  assessed_at: string;
  scale_min: number;
  scale_max: number;
  scores: Array<{ skill: string; score: number }>;
}

export interface TimelinePceEvalRow {
  id: string;
  module_index: number;
  module_title: string;
  overall_score: number | null;
  achieved_cefr: string | null;
  skill_scores_json: Record<string, unknown> | null;
  recorded_at: string;
}

export interface TimelineExamRow {
  id: string;
  paper_title: string;
  percent_score: number;
  post_submit_summary: Record<string, unknown> | null;
  recorded_at: string;
}

export interface TimelineLessonRow {
  id: string;
  starts_at: string;
  ended_at: string;
  duration_minutes: number;
}

@Injectable()
export class ProgressRepository {
  async totals(sql: SqlClient, enrollmentId: string) {
    const lessons = (
      await sql.query<{
        completed: number;
        no_show: number;
        cancelled: number;
        rescheduled: number;
        scheduled: number;
      }>(
        `SELECT
          count(*) FILTER (WHERE l.status='completed')::int AS completed,
          count(*) FILTER (WHERE l.status='no_show')::int AS no_show,
          count(*) FILTER (WHERE l.status='cancelled' AND r.previous_lesson_id IS NULL)::int AS cancelled,
          count(*) FILTER (WHERE r.previous_lesson_id IS NOT NULL)::int AS rescheduled,
          count(*) FILTER (WHERE l.status='scheduled')::int AS scheduled
        FROM lessons l
        LEFT JOIN lesson_reschedules r ON r.previous_lesson_id=l.id
        WHERE l.enrollment_id=$1`,
        [enrollmentId],
      )
    ).rows[0];
    const assignments = (
      await sql.query<{ assigned: number; submitted: number; reviewed: number }>(
        `SELECT count(*)::int AS assigned,count(s.submitted_at)::int AS submitted,count(s.reviewed_at)::int AS reviewed FROM assignments a LEFT JOIN submissions s ON s.assignment_id=a.id WHERE a.enrollment_id=$1 AND a.deleted_at IS NULL`,
        [enrollmentId],
      )
    ).rows[0];
    return { lessons, assignments };
  }

  async findPlacementEvidence(
    sql: SqlClient,
    studentId: string,
    enrollmentId: string,
  ): Promise<{
    placement: PlacementEvidenceRow | null;
    pceLearnerProfile: Record<string, unknown> | null;
    pceEntryCefr: string | null;
    pceTargetCefr: string | null;
    studentTargetCefr: string | null;
    courseCefrTo: string | null;
  }> {
    const fcaRes = await sql.query<PlacementEvidenceRow>(
      `SELECT student_id,
              blueprint,
              evidence_revision,
              listening_result,
              speaking_result,
              diagnostic_result,
              ai_evaluation,
              CASE
                WHEN COALESCE(submitted_at, started_at) IS NULL THEN NULL
                ELSE ${TS('COALESCE(submitted_at, started_at)', 'recorded_at').replace(' AS recorded_at', '')}
              END AS recorded_at
       FROM first_conversation_assessments
       WHERE student_id = $1
         AND (
           evidence_revision > 0
           OR submitted_at IS NOT NULL
           OR ai_evaluation IS NOT NULL
           OR diagnostic_result IS NOT NULL
           OR listening_result IS NOT NULL
           OR speaking_result IS NOT NULL
         )
       LIMIT 1`,
      [studentId],
    );
    const fwRes = await sql.query<{
      entry_cefr: string | null;
      target_cefr: string | null;
      learner_profile_json: Record<string, unknown> | null;
    }>(
      `SELECT entry_cefr, target_cefr, learner_profile_json
       FROM curriculum_frameworks
       WHERE (enrollment_id = $2 OR student_id = $1)
         AND status <> 'superseded'
       ORDER BY CASE WHEN enrollment_id = $2 THEN 0 ELSE 1 END, created_at DESC, id DESC
       LIMIT 1`,
      [studentId, enrollmentId],
    );
    const targetRes = await sql.query<{
      student_cefr_target: string | null;
      course_cefr_to: string | null;
    }>(
      `SELECT sp.cefr_target AS student_cefr_target, c.cefr_to AS course_cefr_to
       FROM enrollments e
       LEFT JOIN student_profiles sp ON sp.user_id = e.student_id
       LEFT JOIN courses c ON c.id = e.course_id
       WHERE e.id = $1
       LIMIT 1`,
      [enrollmentId],
    );

    return {
      placement: fcaRes.rows[0] ?? null,
      pceLearnerProfile: fwRes.rows[0]?.learner_profile_json ?? null,
      pceEntryCefr: fwRes.rows[0]?.entry_cefr ?? null,
      pceTargetCefr: fwRes.rows[0]?.target_cefr ?? null,
      studentTargetCefr: targetRes.rows[0]?.student_cefr_target ?? null,
      courseCefrTo: targetRes.rows[0]?.course_cefr_to ?? null,
    };
  }

  async loadTimelineData(
    sql: SqlClient,
    enrollmentId: string,
    studentId: string,
  ): Promise<{
    assessments: TimelineAssessmentRow[];
    pceEvaluations: TimelinePceEvalRow[];
    exams: TimelineExamRow[];
    completedLessons: TimelineLessonRow[];
    openCheckpointDue: boolean;
  }> {
    const assessRes = await sql.query<{
      id: string;
      rubric_version: string;
      source_kind: string | null;
      assessed_at: string;
      scale_min: number;
      scale_max: number;
      scores: Array<{ skill: string; score: number }> | null;
    }>(
      `SELECT a.id,
              a.rubric_version,
              base.source_kind,
              ${TS('a.assessed_at', 'assessed_at')},
              COALESCE(rd.scale_min, 0)::float8 AS scale_min,
              COALESCE(rd.scale_max, 100)::float8 AS scale_max,
              COALESCE(
                (
                  SELECT jsonb_agg(jsonb_build_object('skill', s.skill, 'score', s.score::float8) ORDER BY s.skill)
                  FROM assessment_scores s
                  WHERE s.assessment_id = a.id
                ),
                '[]'::jsonb
              ) AS scores
       FROM assessment_details a
       JOIN assessments base ON base.id = a.id
       LEFT JOIN rubric_definitions rd ON rd.version = a.rubric_version
       WHERE a.enrollment_id = $1
         AND a.status = 'published'
         AND NOT EXISTS (
           SELECT 1 FROM assessment_details rep
           WHERE rep.supersedes_id = a.id AND rep.status = 'published'
         )
       ORDER BY a.assessed_at ASC, a.id ASC`,
      [enrollmentId],
    );
    const pceRes = await sql.query<TimelinePceEvalRow>(
      `SELECT ev.id,
              m.module_index,
              m.title AS module_title,
              ev.overall_score::float8 AS overall_score,
              ev.achieved_cefr,
              ev.skill_scores_json,
              ${TS('COALESCE(ev.graded_at, ev.submitted_at, ev.updated_at)', 'recorded_at')}
       FROM pce_module_evaluations ev
       JOIN curriculum_modules m ON m.id = ev.module_id
       WHERE ev.enrollment_id = $1
         AND ev.status = 'graded'
       ORDER BY COALESCE(ev.graded_at, ev.submitted_at, ev.updated_at) ASC, ev.id ASC`,
      [enrollmentId],
    );
    const examRes = await sql.query<TimelineExamRow>(
      `SELECT ea.id,
              COALESCE(ep.title, 'Bài thi') AS paper_title,
              ea.percent_score::float8 AS percent_score,
              ea.post_submit_summary,
              ${TS('COALESCE(ea.submitted_at, ea.started_at)', 'recorded_at')}
       FROM exam_attempts ea
       LEFT JOIN exam_papers ep ON ep.id = ea.paper_id
       WHERE ea.enrollment_id = $1
         AND ea.student_id = $2
         AND ea.status IN ('submitted', 'graded')
       ORDER BY COALESCE(ea.submitted_at, ea.started_at) ASC, ea.id ASC`,
      [enrollmentId, studentId],
    );
    const lessonRes = await sql.query<TimelineLessonRow>(
      `SELECT l.id,
              ${TS('l.starts_at', 'starts_at')},
              ${TS('COALESCE(l.ended_at, l.ends_at)', 'ended_at')},
              GREATEST(1, ROUND(EXTRACT(EPOCH FROM (l.ends_at - l.starts_at)) / 60.0))::int AS duration_minutes
       FROM lesson_details l
       WHERE l.enrollment_id = $1
         AND l.status = 'completed'
       ORDER BY COALESCE(l.ended_at, l.ends_at) ASC, l.id ASC`,
      [enrollmentId],
    );
    const checkpointRes = await sql.query<{ due: boolean }>(
      `SELECT EXISTS(
         SELECT 1
         FROM reassessment_checkpoints c
         LEFT JOIN reassessment_checkpoint_outcomes o ON o.checkpoint_id = c.id
         LEFT JOIN reassessment_checkpoint_cancellations x ON x.checkpoint_id = c.id
         WHERE c.enrollment_id = $1
           AND o.assessment_id IS NULL
           AND x.reason IS NULL
           AND (
             (c.trigger_kind = 'date' AND c.due_date <= CURRENT_DATE)
             OR (
               c.trigger_kind = 'completed_lessons'
               AND (
                 SELECT COUNT(*)::int FROM lessons l2
                 WHERE l2.enrollment_id = $1 AND l2.status = 'completed'
               ) - c.baseline_completed_count >= c.completed_lessons
             )
           )
       ) AS due`,
      [enrollmentId],
    );

    return {
      assessments: assessRes.rows.map((r) => ({
        ...r,
        scores: Array.isArray(r.scores) ? r.scores : [],
      })),
      pceEvaluations: pceRes.rows,
      exams: examRes.rows,
      completedLessons: lessonRes.rows,
      openCheckpointDue: Boolean(checkpointRes.rows[0]?.due),
    };
  }
}
