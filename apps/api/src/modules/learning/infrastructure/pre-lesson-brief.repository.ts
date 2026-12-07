import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type {
  PreLessonBriefContent,
  PreLessonMetrics,
  PreLessonRawSignals,
} from '../domain/pre-lesson-brief.policy';

export interface PreLessonBriefRow {
  id: string;
  lesson_id: string;
  enrollment_id: string;
  source_fingerprint: string;
  metrics_json: PreLessonMetrics;
  brief_json: PreLessonBriefContent;
  provider_name: string;
  model_name: string;
  generated_by: string | null;
  generated_at: Date;
  updated_at: Date;
}

export interface LatestExamSignalRow {
  id: string;
  attempt_mode?: string | null;
  paper_title: string;
  percent_score: number;
  cefr_level: string;
  adaptive_cefr?: string | null;
  adaptive_track?: string | null;
  submitted_at: Date;
  post_submit_summary: {
    weak_topics?: string[];
    weak_criteria?: Array<{ title: string; percent: number }>;
  } | null;
}

export function mapLatestExamSignalRow(
  examRow: LatestExamSignalRow | undefined,
  weakTopics: string[],
): PreLessonMetrics['latest_exam'] {
  if (!examRow) return null;
  const isAdaptive = examRow.attempt_mode === 'adaptive';
  const resolvedCefr =
    isAdaptive && examRow.adaptive_cefr?.trim() ? examRow.adaptive_cefr.trim() : examRow.cefr_level;
  const resolvedTitle =
    isAdaptive && examRow.adaptive_track?.trim()
      ? `Kiểm tra thích ứng (${examRow.adaptive_track.trim().toUpperCase()})`
      : examRow.paper_title;
  return {
    attempt_id: examRow.id,
    paper_title: resolvedTitle,
    percent_score: Math.round(Number(examRow.percent_score) * 10) / 10,
    cefr_level: resolvedCefr,
    submitted_at: examRow.submitted_at.toISOString(),
    weak_topics: weakTopics,
  };
}

@Injectable()
export class PreLessonBriefRepository {
  async findByLessonId(sql: SqlClient, lessonId: string): Promise<PreLessonBriefRow | null> {
    const row = (
      await sql.query<PreLessonBriefRow>(
        `SELECT id, lesson_id, enrollment_id, source_fingerprint, metrics_json, brief_json,
                provider_name, model_name, generated_by, generated_at, updated_at
         FROM lesson_pre_briefs
         WHERE lesson_id = $1`,
        [lessonId],
      )
    ).rows[0];
    return row ?? null;
  }

  async upsertBrief(
    sql: SqlClient,
    input: {
      lesson_id: string;
      enrollment_id: string;
      source_fingerprint: string;
      metrics_json: PreLessonMetrics;
      brief_json: PreLessonBriefContent;
      provider_name: string;
      model_name: string;
      generated_by: string | null;
      now: Date;
    },
  ): Promise<PreLessonBriefRow> {
    const row = (
      await sql.query<PreLessonBriefRow>(
        `INSERT INTO lesson_pre_briefs (
           id, lesson_id, enrollment_id, source_fingerprint, metrics_json, brief_json,
           provider_name, model_name, generated_by, generated_at, updated_at
         ) VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8,$9,$10,$10)
         ON CONFLICT (lesson_id)
         DO UPDATE SET source_fingerprint = EXCLUDED.source_fingerprint,
                       metrics_json = EXCLUDED.metrics_json,
                       brief_json = EXCLUDED.brief_json,
                       provider_name = EXCLUDED.provider_name,
                       model_name = EXCLUDED.model_name,
                       generated_by = EXCLUDED.generated_by,
                       generated_at = EXCLUDED.generated_at,
                       updated_at = EXCLUDED.updated_at
         RETURNING id, lesson_id, enrollment_id, source_fingerprint, metrics_json, brief_json,
                   provider_name, model_name, generated_by, generated_at, updated_at`,
        [
          randomUUID(),
          input.lesson_id,
          input.enrollment_id,
          input.source_fingerprint,
          JSON.stringify(input.metrics_json),
          JSON.stringify(input.brief_json),
          input.provider_name,
          input.model_name,
          input.generated_by,
          input.now,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to upsert lesson pre-brief');
    return row;
  }

  async loadLessonSignals(
    sql: SqlClient,
    lessonId: string,
    enrollmentId: string,
    now: Date,
  ): Promise<PreLessonRawSignals> {
    const headerRow = (
      await sql.query<{
        student_name: string | null;
        course_title: string | null;
        lesson_starts_at: Date;
      }>(
        `SELECT u.display_name AS student_name, c.title AS course_title, l.starts_at AS lesson_starts_at
         FROM lessons l
         JOIN enrollments e ON e.id = l.enrollment_id
         LEFT JOIN users u ON u.id = e.student_id
         LEFT JOIN courses c ON c.id = e.course_id
         WHERE l.id = $1`,
        [lessonId],
      )
    ).rows[0];

    const lessonStartsAt = headerRow?.lesson_starts_at ?? now;

    // 1. Previous completed lesson & its notes/errors.
    const prevLessonRow = (
      await sql.query<{
        id: string;
        starts_at: Date;
        summary: string | null;
        improvements: string | null;
      }>(
        `SELECT l.id, l.starts_at, n.summary, n.improvements
         FROM lessons l
         LEFT JOIN lesson_notes n ON n.lesson_id = l.id
         WHERE l.enrollment_id = $1
           AND l.id <> $2
           AND l.starts_at < $3
           AND l.status IN ('completed', 'scheduled')
         ORDER BY l.starts_at DESC, l.id DESC
         LIMIT 1`,
        [enrollmentId, lessonId, lessonStartsAt],
      )
    ).rows[0];

    const errorRows = prevLessonRow
      ? (
          await sql.query<{
            category: string;
            learner_expression: string;
            corrected_expression: string;
          }>(
            `SELECT category, learner_expression, corrected_expression
             FROM lesson_error_items
             WHERE lesson_id = $1
             ORDER BY sequence_no ASC
             LIMIT 6`,
            [prevLessonRow.id],
          )
        ).rows
      : [];

    // 2. Latest submitted/graded exam attempt (reads inline post_submit_summary & adaptive_state — 0 R2 calls).
    const examRow = (
      await sql.query<LatestExamSignalRow>(
        `SELECT a.id, a.attempt_mode, p.title AS paper_title, a.percent_score::float8 AS percent_score,
                p.cefr_level,
                a.adaptive_state->>'estimated_cefr' AS adaptive_cefr,
                a.adaptive_state->>'target_track' AS adaptive_track,
                a.submitted_at, a.post_submit_summary
         FROM exam_attempts a
         JOIN exam_papers p ON p.id = a.paper_id
         WHERE a.enrollment_id = $1
           AND a.submitted_at IS NOT NULL
         ORDER BY a.submitted_at DESC, a.id DESC
         LIMIT 1`,
        [enrollmentId],
      )
    ).rows[0];

    // 3. FSRS review cards due / at-risk (lapses >= 2).
    const fsrsSummaryRow = (
      await sql.query<{ due_count: number; at_risk_count: number }>(
        `SELECT
           COUNT(*) FILTER (WHERE status = 'active' AND due_at <= $2)::int AS due_count,
           COUNT(*) FILTER (WHERE status = 'active' AND lapses >= 2)::int AS at_risk_count
         FROM ai_practice_review_cards
         WHERE enrollment_id = $1`,
        [enrollmentId, now],
      )
    ).rows[0];

    const fsrsLapseRows = (
      await sql.query<{ prompt_front: string }>(
        `SELECT prompt_front
         FROM ai_practice_review_cards
         WHERE enrollment_id = $1
           AND status = 'active'
           AND (lapses >= 1 OR due_at <= $2)
         ORDER BY lapses DESC, due_at ASC
         LIMIT 5`,
        [enrollmentId, now],
      )
    ).rows;

    // 4. Assignments between lessons (last 30 days or since previous lesson).
    const sinceDate = prevLessonRow?.starts_at ?? new Date(now.getTime() - 30 * 24 * 60 * 60_000);
    const assignmentStatsRow = (
      await sql.query<{ completed: number; pending: number; overdue: number }>(
        `SELECT
           COUNT(*) FILTER (WHERE s.submitted_at IS NOT NULL)::int AS completed,
           COUNT(*) FILTER (WHERE s.submitted_at IS NULL AND a.due_at >= $3)::int AS pending,
           COUNT(*) FILTER (WHERE s.submitted_at IS NULL AND a.due_at < $3)::int AS overdue
         FROM assignments a
         LEFT JOIN submissions s ON s.assignment_id = a.id
         WHERE a.enrollment_id = $1
           AND a.deleted_at IS NULL
           AND a.created_at >= $2`,
        [enrollmentId, sinceDate, now],
      )
    ).rows[0];

    const weakTopics = Array.isArray(examRow?.post_submit_summary?.weak_topics)
      ? examRow.post_submit_summary.weak_topics.slice(0, 4)
      : [];
    const weakCriteria = Array.isArray(examRow?.post_submit_summary?.weak_criteria)
      ? examRow.post_submit_summary.weak_criteria
          .slice(0, 4)
          .map((c) => `${c.title} (${Math.round(c.percent)}%)`)
      : [];

    const latestExam = mapLatestExamSignalRow(examRow, weakTopics);

    const metrics: PreLessonMetrics = {
      latest_exam: latestExam,
      fsrs_due_count: Number(fsrsSummaryRow?.due_count ?? 0),
      fsrs_at_risk_count: Number(fsrsSummaryRow?.at_risk_count ?? 0),
      fsrs_top_lapses: fsrsLapseRows.map((r) => r.prompt_front.slice(0, 120)),
      assignments_completed_count: Number(assignmentStatsRow?.completed ?? 0),
      assignments_pending_count: Number(assignmentStatsRow?.pending ?? 0),
      assignments_overdue_count: Number(assignmentStatsRow?.overdue ?? 0),
      previous_lesson_date: prevLessonRow ? prevLessonRow.starts_at.toISOString() : null,
      previous_lesson_next_steps: (prevLessonRow?.improvements ?? '').trim().slice(0, 400),
      recent_error_categories: Array.from(new Set(errorRows.map((e) => e.category))),
    };

    return {
      lessonId,
      enrollmentId,
      studentName: headerRow?.student_name ?? 'Học viên',
      courseTitle: headerRow?.course_title ?? 'Khóa học 1-1',
      targetCefr: latestExam?.cefr_level ?? 'B1',
      metrics,
      previousLessonSummary: (prevLessonRow?.summary ?? '').trim(),
      recentErrorNotes: errorRows.map(
        (e) => `${e.category}: "${e.learner_expression}" -> "${e.corrected_expression}"`,
      ),
      kgWeakCriteria: weakCriteria,
    };
  }
}
