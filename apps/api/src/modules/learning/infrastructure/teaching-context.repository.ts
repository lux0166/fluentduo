import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { Skill } from '../domain/learning-policy';
import { loadNoteAttachments } from './notes.repository';
import type { LessonNote } from './notes.repository';

interface TeachingProfile {
  enrollment_id: string;
  student_name: string;
  target_description: string;
  mentor_id: string;
  mentor_name: string;
}
interface RecentLesson extends Omit<LessonNote, 'error_items' | 'takeaways'> {
  id: string;
  starts_at: Date;
  ends_at: Date;
  teacher_name: string;
}

@Injectable()
export class TeachingContextRepository {
  async authorizedProfile(sql: SqlClient, enrollmentId: string, actorId: string, admin: boolean) {
    return (
      (
        await sql.query<TeachingProfile>(
          `SELECT e.id AS enrollment_id,s.display_name AS student_name,p.target_description,
        e.mentor_id,m.display_name AS mentor_name
       FROM enrollments e JOIN users s ON s.id=e.student_id
       JOIN student_profiles p ON p.user_id=e.student_id JOIN users m ON m.id=e.mentor_id
       WHERE e.id=$1 AND ($3 OR (e.student_id<>$2 AND (e.mentor_id=$2
         OR EXISTS(SELECT 1 FROM lesson_details l WHERE l.enrollment_id=e.id AND l.teacher_id=$2 AND l.status='scheduled')
         OR EXISTS(SELECT 1 FROM assignments a JOIN submissions b ON b.assignment_id=a.id
           WHERE a.enrollment_id=e.id AND a.teacher_id=$2 AND a.deleted_at IS NULL AND b.submitted_at IS NOT NULL AND b.reviewed_at IS NULL))))`,
          [enrollmentId, actorId, admin],
        )
      ).rows[0] ?? null
    );
  }
  async latestAssessmentId(sql: SqlClient, enrollmentId: string) {
    return (
      await sql.query<{ id: string }>(
        `SELECT a.id FROM assessment_details a WHERE a.enrollment_id=$1 AND a.status='published'
        AND NOT EXISTS(SELECT 1 FROM assessment_details replacement WHERE replacement.supersedes_id=a.id AND replacement.status='published')
       ORDER BY a.assessed_at DESC,a.id DESC LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0]?.id;
  }
  async recentLessons(sql: SqlClient, enrollmentId: string) {
    const rows = (
      await sql.query<RecentLesson>(
        `SELECT l.id,l.starts_at,l.ends_at,u.display_name AS teacher_name,
        n.lesson_id,n.teacher_id,n.summary,n.strengths,n.improvements,n.version,n.updated_at
       FROM lesson_details l JOIN lesson_note_details n ON n.lesson_id=l.id
       JOIN users u ON u.id=l.teacher_id
       WHERE l.enrollment_id=$1 AND l.status='completed'
       ORDER BY l.starts_at DESC,l.id DESC LIMIT 5`,
        [enrollmentId],
      )
    ).rows;
    const { errors, takeaways } = await loadNoteAttachments(
      sql,
      rows.map((row) => row.id),
    );
    return rows.map(({ id, starts_at, ends_at, teacher_name, ...note }) => ({
      id,
      starts_at,
      ends_at,
      teacher_name,
      note: {
        ...note,
        error_items: errors.get(id) ?? [],
        takeaways: takeaways.get(id) ?? [],
      },
    }));
  }

  async recentPracticeSummary(sql: SqlClient, enrollmentId: string, asOfIso: string) {
    const sessionCounts = (
      await sql.query<{ total_sessions: number; completed_sessions: number }>(
        `SELECT
           COUNT(*)::int AS total_sessions,
           COUNT(*) FILTER (WHERE status='completed')::int AS completed_sessions
         FROM ai_practice_sessions
         WHERE enrollment_id=$1`,
        [enrollmentId],
      )
    ).rows[0];

    const cardCounts = (
      await sql.query<{ due_review_count: number; mastered_review_count: number }>(
        `SELECT
           COUNT(*) FILTER (WHERE status='active' AND due_at<=$2::timestamptz)::int AS due_review_count,
           COUNT(*) FILTER (WHERE status='mastered')::int AS mastered_review_count
         FROM ai_practice_review_cards
         WHERE enrollment_id=$1`,
        [enrollmentId, asOfIso],
      )
    ).rows[0];

    const skillRows = (
      await sql.query<{
        skill: Skill;
        session_count: number;
        latest_band_estimate: number | null;
      }>(
        `SELECT
           s.skill,
           COUNT(*)::int AS session_count,
           (
             SELECT a.overall_band_estimate::float8
             FROM ai_practice_attempts a
             JOIN ai_practice_sessions s2 ON s2.id=a.session_id
             WHERE s2.enrollment_id=$1 AND s2.skill=s.skill AND a.status='succeeded' AND a.overall_band_estimate IS NOT NULL
             ORDER BY a.completed_at DESC NULLS LAST, a.created_at DESC, a.attempt_number DESC, a.id DESC
             LIMIT 1
           ) AS latest_band_estimate
         FROM ai_practice_sessions s
         WHERE s.enrollment_id=$1
         GROUP BY s.skill
         ORDER BY s.skill ASC`,
        [enrollmentId],
      )
    ).rows;

    const categoryRows = (
      await sql.query<{ category: string }>(
        `SELECT category
         FROM ai_practice_review_cards
         WHERE enrollment_id=$1
         GROUP BY category
         ORDER BY COUNT(*) DESC, category ASC
         LIMIT 4`,
        [enrollmentId],
      )
    ).rows;

    const recentSessionRows = (
      await sql.query<{
        id: string;
        skill: Skill;
        mode: 'diagnostic_warmup' | 'error_drill' | 'skill_practice' | 'goal_rehearsal';
        difficulty_band: 'foundation' | 'core' | 'stretch';
        topic_title: string;
        status: 'queued' | 'ready' | 'in_progress' | 'completed' | 'failed' | 'expired';
        attempts_count: number;
        latest_band_estimate: number | null;
        created_at: string;
      }>(
        `SELECT
           s.id,
           s.skill,
           s.mode,
           s.difficulty_band,
           s.topic_title,
           CASE
             WHEN s.status IN ('ready','in_progress')
               AND s.expires_at IS NOT NULL
               AND s.expires_at <= $2::timestamptz
             THEN 'expired'
             ELSE s.status
           END AS status,
           (
             SELECT COUNT(*)::int
             FROM ai_practice_attempts a
             WHERE a.session_id=s.id
           ) AS attempts_count,
           (
             SELECT a.overall_band_estimate::float8
             FROM ai_practice_attempts a
             WHERE a.session_id=s.id AND a.status='succeeded' AND a.overall_band_estimate IS NOT NULL
             ORDER BY a.attempt_number DESC, a.id DESC
             LIMIT 1
           ) AS latest_band_estimate,
           to_char(s.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
         FROM ai_practice_sessions s
         WHERE s.enrollment_id=$1
         ORDER BY s.created_at DESC, s.id DESC
         LIMIT 5`,
        [enrollmentId, asOfIso],
      )
    ).rows;

    return {
      total_sessions: sessionCounts?.total_sessions ?? 0,
      completed_sessions: sessionCounts?.completed_sessions ?? 0,
      due_review_count: cardCounts?.due_review_count ?? 0,
      mastered_review_count: cardCounts?.mastered_review_count ?? 0,
      skill_breakdown: skillRows.map((row) => ({
        skill: row.skill,
        session_count: row.session_count,
        latest_band_estimate: row.latest_band_estimate,
      })),
      recurring_error_categories: categoryRows.map((row) => row.category),
      recent_sessions: recentSessionRows.map((row) => ({
        id: row.id,
        skill: row.skill,
        mode: row.mode,
        difficulty_band: row.difficulty_band,
        topic_title: row.topic_title,
        status: row.status,
        attempts_count: row.attempts_count,
        latest_band_estimate: row.latest_band_estimate,
        created_at: row.created_at,
      })),
    };
  }
}
