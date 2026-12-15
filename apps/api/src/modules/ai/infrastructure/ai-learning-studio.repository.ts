import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type {
  PhraseLearnerSentence,
  StudioCefrLevel,
  VideoDrillMode,
  VideoDrillQuestion,
  VideoDrillSegment,
} from '../ai-practice.dto';

const TS = (column: string, alias: string) =>
  `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS ${alias}`;

export interface PhraseProgressRow {
  module_key: string;
  completed_steps: number[];
  practice_score_pct: number | null;
  learner_sentences_json: PhraseLearnerSentence[];
  assigned_by_teacher_id: string | null;
  assigned_at: string | null;
  assigned_note: string | null;
  completed_at: string | null;
  updated_at: string;
}

export interface VideoProgressRow {
  video_key: string;
  mode: VideoDrillMode;
  completed_segments: number;
  total_segments: number;
  best_score_pct: number | null;
  last_segment_index: number;
  attempts_count: number;
  completed_at: string | null;
  updated_at: string;
}

export interface AssignedVideoRow {
  id: string;
  enrollment_id: string;
  lesson_id: string | null;
  assigned_by_teacher_id: string;
  video_key: string;
  title: string;
  cefr_level: StudioCefrLevel;
  topic: string;
  duration_seconds: number;
  source_url: string | null;
  teacher_note: string | null;
  segments_json: VideoDrillSegment[];
  questions_json: VideoDrillQuestion[];
  created_at: string;
  updated_at: string;
}

const PHRASE_PROGRESS_COLUMNS = `module_key,completed_steps,practice_score_pct,learner_sentences_json,assigned_by_teacher_id,${TS('assigned_at', 'assigned_at')},assigned_note,${TS('completed_at', 'completed_at')},${TS('updated_at', 'updated_at')}`;

const VIDEO_PROGRESS_COLUMNS = `video_key,mode,completed_segments,total_segments,best_score_pct,last_segment_index,attempts_count,${TS('completed_at', 'completed_at')},${TS('updated_at', 'updated_at')}`;

const ASSIGNED_VIDEO_COLUMNS = `id,enrollment_id,lesson_id,assigned_by_teacher_id,video_key,title,cefr_level,topic,duration_seconds,source_url,teacher_note,segments_json,questions_json,${TS('created_at', 'created_at')},${TS('updated_at', 'updated_at')}`;

@Injectable()
export class AiLearningStudioRepository {
  async listPhraseProgress(sql: SqlClient, enrollmentId: string): Promise<PhraseProgressRow[]> {
    return (
      await sql.query<PhraseProgressRow>(
        `SELECT ${PHRASE_PROGRESS_COLUMNS}
         FROM ai_phrase_practice_progress
         WHERE enrollment_id = $1
         ORDER BY updated_at DESC`,
        [enrollmentId],
      )
    ).rows;
  }

  async upsertPhraseProgress(
    sql: SqlClient,
    data: {
      enrollment_id: string;
      student_id: string;
      module_key: string;
      completed_steps: readonly number[];
      has_practice_score: boolean;
      practice_score_pct: number | null;
      has_learner_sentences: boolean;
      learner_sentences: readonly PhraseLearnerSentence[];
      mark_completed: boolean;
      now: Date;
    },
  ): Promise<PhraseProgressRow> {
    const sortedSteps = [...new Set(data.completed_steps)].sort((a, b) => a - b);
    const shouldComplete = data.mark_completed || sortedSteps.length >= 4;
    const row = (
      await sql.query<PhraseProgressRow>(
        `INSERT INTO ai_phrase_practice_progress (
           enrollment_id,student_id,module_key,completed_steps,practice_score_pct,
           learner_sentences_json,completed_at,created_at,updated_at
         )
         VALUES ($1,$2,$3,$4::smallint[],$5,$6::jsonb,$7,$8,$8)
         ON CONFLICT (enrollment_id,module_key) DO UPDATE
         SET completed_steps = COALESCE(
               (
                 SELECT ARRAY(
                   SELECT DISTINCT s::smallint
                   FROM unnest(ai_phrase_practice_progress.completed_steps || EXCLUDED.completed_steps) AS s
                   ORDER BY s::smallint
                 )
               ),
               '{}'::smallint[]
             ),
             practice_score_pct = CASE
               WHEN $9::boolean THEN EXCLUDED.practice_score_pct
               ELSE ai_phrase_practice_progress.practice_score_pct
             END,
             learner_sentences_json = CASE
               WHEN $10::boolean THEN EXCLUDED.learner_sentences_json
               ELSE ai_phrase_practice_progress.learner_sentences_json
             END,
             completed_at = CASE
               WHEN ai_phrase_practice_progress.completed_at IS NOT NULL THEN ai_phrase_practice_progress.completed_at
               WHEN $11::boolean OR (
                 SELECT COUNT(DISTINCT s)
                 FROM unnest(ai_phrase_practice_progress.completed_steps || EXCLUDED.completed_steps) AS s
               ) >= 4 THEN $8
               ELSE NULL
             END,
             updated_at = $8
         RETURNING ${PHRASE_PROGRESS_COLUMNS}`,
        [
          data.enrollment_id,
          data.student_id,
          data.module_key,
          sortedSteps,
          data.practice_score_pct,
          JSON.stringify(data.learner_sentences),
          shouldComplete ? data.now : null,
          data.now,
          data.has_practice_score,
          data.has_learner_sentences,
          data.mark_completed,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to upsert ai_phrase_practice_progress');
    return row;
  }

  async assignPhraseModule(
    sql: SqlClient,
    data: {
      enrollment_id: string;
      student_id: string;
      module_key: string;
      assigned_by_teacher_id: string;
      note: string | null;
      now: Date;
    },
  ): Promise<PhraseProgressRow> {
    const row = (
      await sql.query<PhraseProgressRow>(
        `INSERT INTO ai_phrase_practice_progress (
           enrollment_id,student_id,module_key,assigned_by_teacher_id,assigned_at,assigned_note,created_at,updated_at
         )
         VALUES ($1,$2,$3,$4,$6,$5,$6,$6)
         ON CONFLICT (enrollment_id,module_key) DO UPDATE
         SET assigned_by_teacher_id = EXCLUDED.assigned_by_teacher_id,
             assigned_at = EXCLUDED.assigned_at,
             assigned_note = EXCLUDED.assigned_note,
             updated_at = EXCLUDED.updated_at
         RETURNING ${PHRASE_PROGRESS_COLUMNS}`,
        [
          data.enrollment_id,
          data.student_id,
          data.module_key,
          data.assigned_by_teacher_id,
          data.note,
          data.now,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to assign ai_phrase_practice_progress');
    return row;
  }

  async listAssignedVideos(sql: SqlClient, enrollmentId: string): Promise<AssignedVideoRow[]> {
    return (
      await sql.query<AssignedVideoRow>(
        `SELECT ${ASSIGNED_VIDEO_COLUMNS}
         FROM lesson_video_assignments
         WHERE enrollment_id = $1
         ORDER BY created_at DESC, id DESC`,
        [enrollmentId],
      )
    ).rows;
  }

  async findAssignedVideo(
    sql: SqlClient,
    enrollmentId: string,
    videoKey: string,
  ): Promise<AssignedVideoRow | null> {
    return (
      (
        await sql.query<AssignedVideoRow>(
          `SELECT ${ASSIGNED_VIDEO_COLUMNS}
           FROM lesson_video_assignments
           WHERE enrollment_id = $1 AND video_key = $2`,
          [enrollmentId, videoKey],
        )
      ).rows[0] ?? null
    );
  }

  async upsertAssignedVideo(
    sql: SqlClient,
    data: {
      enrollment_id: string;
      lesson_id: string | null;
      assigned_by_teacher_id: string;
      video_key: string;
      title: string;
      cefr_level: StudioCefrLevel;
      topic: string;
      duration_seconds: number;
      source_url: string | null;
      teacher_note: string | null;
      segments: readonly VideoDrillSegment[];
      questions: readonly VideoDrillQuestion[];
      now: Date;
    },
  ): Promise<AssignedVideoRow> {
    const row = (
      await sql.query<AssignedVideoRow>(
        `INSERT INTO lesson_video_assignments (
           enrollment_id,lesson_id,assigned_by_teacher_id,video_key,title,cefr_level,topic,
           duration_seconds,source_url,teacher_note,segments_json,questions_json,created_at,updated_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb,$12::jsonb,$13,$13)
         ON CONFLICT (enrollment_id,video_key) DO UPDATE
         SET lesson_id = EXCLUDED.lesson_id,
             assigned_by_teacher_id = EXCLUDED.assigned_by_teacher_id,
             title = EXCLUDED.title,
             cefr_level = EXCLUDED.cefr_level,
             topic = EXCLUDED.topic,
             duration_seconds = EXCLUDED.duration_seconds,
             source_url = EXCLUDED.source_url,
             teacher_note = EXCLUDED.teacher_note,
             segments_json = EXCLUDED.segments_json,
             questions_json = EXCLUDED.questions_json,
             updated_at = EXCLUDED.updated_at
         RETURNING ${ASSIGNED_VIDEO_COLUMNS}`,
        [
          data.enrollment_id,
          data.lesson_id,
          data.assigned_by_teacher_id,
          data.video_key,
          data.title,
          data.cefr_level,
          data.topic,
          data.duration_seconds,
          data.source_url,
          data.teacher_note,
          JSON.stringify(data.segments),
          JSON.stringify(data.questions),
          data.now,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to upsert lesson_video_assignments');
    return row;
  }

  async listVideoProgress(sql: SqlClient, enrollmentId: string): Promise<VideoProgressRow[]> {
    return (
      await sql.query<VideoProgressRow>(
        `SELECT ${VIDEO_PROGRESS_COLUMNS}
         FROM ai_video_shadowing_progress
         WHERE enrollment_id = $1`,
        [enrollmentId],
      )
    ).rows;
  }

  async upsertVideoProgress(
    sql: SqlClient,
    data: {
      enrollment_id: string;
      student_id: string;
      video_key: string;
      mode: VideoDrillMode;
      completed_segments: number;
      total_segments: number;
      score_pct: number | null;
      last_segment_index: number;
      now: Date;
    },
  ): Promise<VideoProgressRow> {
    const clampedCompleted = Math.min(data.completed_segments, data.total_segments);
    const completedAt = clampedCompleted >= data.total_segments ? data.now : null;
    const row = (
      await sql.query<VideoProgressRow>(
        `INSERT INTO ai_video_shadowing_progress (
           enrollment_id,student_id,video_key,mode,completed_segments,total_segments,
           best_score_pct,last_segment_index,attempts_count,completed_at,created_at,updated_at
         )
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,1,$9,$10,$10)
         ON CONFLICT (enrollment_id,video_key,mode) DO UPDATE
         SET completed_segments = GREATEST(ai_video_shadowing_progress.completed_segments, EXCLUDED.completed_segments),
             total_segments = EXCLUDED.total_segments,
             best_score_pct = CASE
               WHEN EXCLUDED.best_score_pct IS NULL THEN ai_video_shadowing_progress.best_score_pct
               WHEN ai_video_shadowing_progress.best_score_pct IS NULL THEN EXCLUDED.best_score_pct
               ELSE GREATEST(ai_video_shadowing_progress.best_score_pct, EXCLUDED.best_score_pct)
             END,
             last_segment_index = EXCLUDED.last_segment_index,
             attempts_count = ai_video_shadowing_progress.attempts_count + 1,
             completed_at = COALESCE(
               ai_video_shadowing_progress.completed_at,
               CASE
                 WHEN GREATEST(ai_video_shadowing_progress.completed_segments, EXCLUDED.completed_segments) >= EXCLUDED.total_segments
                 THEN EXCLUDED.updated_at
                 ELSE NULL
               END
             ),
             updated_at = EXCLUDED.updated_at
         RETURNING ${VIDEO_PROGRESS_COLUMNS}`,
        [
          data.enrollment_id,
          data.student_id,
          data.video_key,
          data.mode,
          clampedCompleted,
          data.total_segments,
          data.score_pct,
          data.last_segment_index,
          completedAt,
          data.now,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to upsert ai_video_shadowing_progress');
    return row;
  }
}
