import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

interface LearningHistoryRow {
  id: string;
  actor_id: string | null;
  actor_display_name: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  safe_metadata: unknown;
  created_at: string;
}
export interface LearningHistoryFilter {
  enrollment_id: string;
  actor_id: string;
  admin: boolean;
  from: string;
  to: string;
  entity_type?: string | undefined;
  entity_id?: string | undefined;
  actions: readonly string[];
}
@Injectable()
export class LearningHistoryRepository {
  async list(
    sql: SqlClient,
    filter: LearningHistoryFilter,
    limit: number,
    cursor: { id: string; created_at: string } | null,
  ) {
    // Read model only: resolve education resource ownership; never import or mutate another module's repository.
    return (
      await sql.query<LearningHistoryRow>(
        `WITH resources AS (
        SELECT 'lesson'::text AS entity_type,id FROM lessons WHERE enrollment_id=$1
        UNION ALL SELECT 'learning_plan',id FROM learning_plans WHERE enrollment_id=$1
        UNION ALL SELECT 'assessment',id FROM assessments WHERE enrollment_id=$1
        UNION ALL SELECT 'assignment',id FROM assignments WHERE enrollment_id=$1
        UNION ALL SELECT 'submission',s.id FROM submissions s JOIN assignments a ON a.id=s.assignment_id WHERE a.enrollment_id=$1
      ),
      timeline AS (
        SELECT event.id,
               event.actor_id,
               event.action::text AS action,
               event.entity_type::text AS entity_type,
               event.entity_id,
               event.safe_metadata::jsonb AS safe_metadata,
               event.created_at
        FROM audit_events event
        JOIN resources resource ON resource.entity_type=event.entity_type AND resource.id=event.entity_id
        WHERE NOT (event.action='lesson.cancelled' AND EXISTS(SELECT 1 FROM lesson_reschedules lr WHERE lr.previous_lesson_id=event.entity_id))

        UNION ALL

        SELECT pa.id,
               ps.student_id AS actor_id,
               'ai_practice.attempt_completed'::text AS action,
               'ai_practice'::text AS entity_type,
               ps.id AS entity_id,
               jsonb_strip_nulls(jsonb_build_object(
                 'title', LEFT(ps.topic_title, 500),
                 'skill', ps.skill,
                 'score_value', pa.overall_band_estimate::float8,
                 'score_max', rd.scale_max::float8,
                 'unit_label', rd.unit_label
               )) AS safe_metadata,
               COALESCE(pa.completed_at, pa.created_at) AS created_at
        FROM ai_practice_attempts pa
        JOIN ai_practice_sessions ps ON ps.id=pa.session_id
        LEFT JOIN rubric_definitions rd ON rd.version=COALESCE(pa.rubric_version, ps.rubric_version)
        WHERE ps.enrollment_id=$1
          AND pa.status='succeeded'

        UNION ALL

        SELECT ac.id,
               ac.student_id AS actor_id,
               CASE WHEN ac.status='completed' THEN 'ai_conversation.completed'::text ELSE 'ai_conversation.practiced'::text END AS action,
               'ai_conversation'::text AS entity_type,
               ac.id AS entity_id,
               jsonb_strip_nulls(jsonb_build_object(
                 'title', LEFT(ac.topic_title, 500),
                 'skill', 'speaking',
                 'turn_count', ac.turn_count,
                 'score_value', CASE WHEN (ac.summary_payload->>'estimated_score') ~ '^[0-9]+(\\.[0-9]+)?$' THEN (ac.summary_payload->>'estimated_score')::float8 ELSE NULL END,
                 'unit_label', ac.summary_payload->>'unit_label',
                 'achieved_cefr', ac.summary_payload->>'cefr_level'
               )) AS safe_metadata,
               COALESCE(ac.completed_at, ac.created_at) AS created_at
        FROM ai_practice_conversations ac
        WHERE ac.enrollment_id=$1
          AND (ac.status='completed' OR ac.turn_count >= 2)

        UNION ALL

        SELECT rl.id,
               rl.student_id AS actor_id,
               'review_card.reviewed'::text AS action,
               'review_log'::text AS entity_type,
               rl.card_id AS entity_id,
               jsonb_strip_nulls(jsonb_build_object(
                 'title', LEFT(rc.prompt_front, 500),
                 'skill', rc.skill,
                 'rating', rl.rating
               )) AS safe_metadata,
               rl.reviewed_at AS created_at
        FROM ai_practice_review_logs rl
        JOIN ai_practice_review_cards rc ON rc.id=rl.card_id
        WHERE rl.enrollment_id=$1

        UNION ALL

        SELECT ea.id,
               ea.student_id AS actor_id,
               'exam_attempt.submitted'::text AS action,
               'exam'::text AS entity_type,
               ea.id AS entity_id,
               jsonb_strip_nulls(jsonb_build_object(
                 'title', LEFT(ep.title, 500),
                 'score_percent', CASE WHEN ea.status='graded' AND NOT ea.needs_teacher_review THEN ea.percent_score::float8 ELSE NULL END,
                 'score_value', CASE WHEN ea.status='graded' AND NOT ea.needs_teacher_review THEN ea.total_score::float8 ELSE NULL END,
                 'score_max', CASE WHEN ea.status='graded' AND NOT ea.needs_teacher_review AND ea.max_score > 0 THEN ea.max_score::float8 ELSE NULL END
               )) AS safe_metadata,
               COALESCE(ea.submitted_at, ea.started_at) AS created_at
        FROM exam_attempts ea
        JOIN exam_papers ep ON ep.id=ea.paper_id
        WHERE ea.enrollment_id=$1
          AND ea.status IN ('submitted', 'graded')
          AND COALESCE(ea.submitted_at, ea.started_at) IS NOT NULL

        UNION ALL

        SELECT pe.id,
               pe.student_id AS actor_id,
               'pce_evaluation.recorded'::text AS action,
               'pce_evaluation'::text AS entity_type,
               pe.id AS entity_id,
               jsonb_strip_nulls(jsonb_build_object(
                 'title', LEFT(CASE WHEN cm.module_index IS NOT NULL THEN 'Chặng ' || cm.module_index || ': ' || cm.title ELSE 'Đánh giá cuối chặng' END, 500),
                 'score_percent', pe.overall_score::float8,
                 'achieved_cefr', pe.achieved_cefr,
                 'mastery_decision', pe.mastery_decision
               )) AS safe_metadata,
               COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) AS created_at
        FROM pce_module_evaluations pe
        LEFT JOIN curriculum_modules cm ON cm.id=pe.module_id
        WHERE pe.enrollment_id=$1
          AND pe.status IN ('submitted', 'graded')
          AND COALESCE(pe.submitted_at, pe.graded_at, pe.updated_at) IS NOT NULL
      )
      SELECT event.id,event.actor_id,actor.display_name AS actor_display_name,event.action,event.entity_type,event.entity_id,event.safe_metadata,
        to_char(event.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
      FROM timeline event
      LEFT JOIN users actor ON actor.id=event.actor_id
      WHERE event.created_at>=$2 AND event.created_at<$3
        AND ($4::text IS NULL OR event.entity_type=$4) AND ($5::uuid IS NULL OR event.entity_id=$5)
        AND ($6::timestamptz IS NULL OR (event.created_at,event.id)<($6,$7::uuid))
        AND event.action=ANY($8::text[])
        AND EXISTS(SELECT 1 FROM enrollments scope WHERE scope.id=$1 AND ($9 OR scope.mentor_id=$10))
      ORDER BY event.created_at DESC,event.id DESC LIMIT $11`,
        [
          filter.enrollment_id,
          filter.from,
          filter.to,
          filter.entity_type ?? null,
          filter.entity_id ?? null,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          filter.actions,
          filter.admin,
          filter.actor_id,
          limit,
        ],
      )
    ).rows;
  }
}
