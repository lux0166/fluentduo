import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import { AppError } from '../../shared/errors/app-error';
import type { Skill } from '../learning/learning.public';
import type {
  CefrLevel,
  ExamAttemptMode,
  ExamAttemptStatus,
  ExamOption,
  ExamPostSubmitSummary,
  ExamQuestionType,
  ExamSourceType,
  ExamStatus,
  ExamTrack,
  ExamVisibility,
} from './exams.dto';
import {
  difficultyForCefr,
  type AdaptivePoolItem,
  type AdaptiveSkill,
  type AdaptiveState,
} from './adaptive-cat.policy';
import type { ExamQuestionRecord, QuestionGradingDetail } from './exams.policy';

export interface ExamPaperRow {
  id: string;
  source_type: ExamSourceType;
  status: ExamStatus;
  visibility: ExamVisibility;
  title: string;
  summary: string;
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  focus_skills: Skill[];
  duration_minutes: number;
  pass_percent: number;
  is_timed: boolean;
  author_id: string | null;
  author_name: string | null;
  enrollment_id: string | null;
  ai_metadata: Record<string, unknown> | null;
  source_metadata: Record<string, unknown> | null;
  content_r2_key: string | null;
  content_sha256: string | null;
  attachment_count: number;
  total_points: number;
  question_count: number;
  created_at: Date;
  updated_at: Date;
  version: number;
}

export interface ExamAttachmentRow {
  id: string;
  paper_id: string;
  question_id: string | null;
  uploaded_by: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  r2_key: string;
  created_at: Date;
  deleted_at: Date | null;
  deleted_by: string | null;
}

export interface ExamAssignmentRow {
  id: string;
  paper_id: string;
  enrollment_id: string;
  assigned_by: string;
  due_at: Date | null;
  max_attempts: number;
  note: string;
  created_at: Date;
}

export interface ExamAttemptRow {
  id: string;
  paper_id: string;
  paper_title: string;
  source_type: ExamSourceType;
  exam_track: ExamTrack;
  cefr_level: CefrLevel;
  duration_minutes: number;
  pass_percent: number;
  enrollment_id: string;
  student_id: string;
  student_name: string | null;
  assignment_id: string | null;
  attempt_mode: ExamAttemptMode;
  status: ExamAttemptStatus;
  question_ids: string[];
  answers: Record<string, string>;
  grading_details: Record<string, QuestionGradingDetail>;
  answers_r2_key: string | null;
  answers_sha256: string | null;
  grading_r2_key: string | null;
  grading_sha256: string | null;
  auto_score: number;
  manual_score: number | null;
  total_score: number;
  max_score: number;
  percent_score: number;
  needs_teacher_review: boolean;
  teacher_feedback: string;
  reviewed_by: string | null;
  reviewed_at: Date | null;
  started_at: Date;
  expires_at: Date | null;
  submitted_at: Date | null;
  post_submit_summary?: ExamPostSubmitSummary | null;
  speaking_audio_r2_keys?: Record<string, string> | null;
  adaptive_state?: AdaptiveState | null;
  version: number;
}

const PAPER_SELECT = `SELECT
  p.id,
  p.source_type,
  p.status,
  p.visibility,
  p.title,
  p.summary,
  p.exam_track,
  p.cefr_level,
  p.focus_skills,
  p.duration_minutes,
  p.pass_percent,
  p.is_timed,
  p.author_id,
  u.display_name AS author_name,
  p.enrollment_id,
  p.ai_metadata,
  p.source_metadata,
  p.content_r2_key,
  p.content_sha256,
  COALESCE((SELECT COUNT(*)::int FROM exam_attachments ea WHERE ea.paper_id = p.id AND ea.deleted_at IS NULL), 0) AS attachment_count,
  p.total_points,
  COALESCE((SELECT COUNT(*)::int FROM exam_questions q WHERE q.paper_id = p.id), 0) AS question_count,
  p.created_at,
  p.updated_at,
  p.version
FROM exam_papers p
LEFT JOIN users u ON u.id = p.author_id`;

const ATTEMPT_SELECT = `SELECT
  a.id,
  a.paper_id,
  p.title AS paper_title,
  p.source_type,
  p.exam_track,
  p.cefr_level,
  p.duration_minutes,
  p.pass_percent,
  a.enrollment_id,
  a.student_id,
  stu.display_name AS student_name,
  a.assignment_id,
  a.attempt_mode,
  a.status,
  a.question_ids,
  a.answers,
  a.grading_details,
  a.answers_r2_key,
  a.answers_sha256,
  a.grading_r2_key,
  a.grading_sha256,
  a.auto_score::float8 AS auto_score,
  a.manual_score::float8 AS manual_score,
  a.total_score::float8 AS total_score,
  a.max_score::float8 AS max_score,
  a.percent_score::float8 AS percent_score,
  a.needs_teacher_review,
  a.teacher_feedback,
  a.reviewed_by,
  a.reviewed_at,
  a.started_at,
  a.expires_at,
  a.submitted_at,
  a.post_submit_summary,
  a.speaking_audio_r2_keys,
  a.adaptive_state,
  a.version
FROM exam_attempts a
JOIN exam_papers p ON p.id = a.paper_id
LEFT JOIN users stu ON stu.id = a.student_id`;

export class ExamsRepository {
  async listAssignedPapersForEnrollment(
    sql: SqlClient,
    enrollmentId: string,
  ): Promise<Array<{ paper: ExamPaperRow; assignment: ExamAssignmentRow }>> {
    type JoinedRow = ExamPaperRow & {
      assign_id: string;
      assign_enrollment_id: string;
      assign_assigned_by: string;
      assign_due_at: Date | null;
      assign_max_attempts: number;
      assign_note: string;
      assign_created_at: Date;
    };
    const rows = (
      await sql.query<JoinedRow>(
        `SELECT
           p.id, p.source_type, p.status, p.visibility, p.title, p.summary,
           p.exam_track, p.cefr_level, p.focus_skills, p.duration_minutes, p.pass_percent, p.is_timed,
           p.author_id, u.display_name AS author_name, p.enrollment_id, p.ai_metadata, p.source_metadata, p.content_r2_key, p.content_sha256,
           COALESCE((SELECT COUNT(*)::int FROM exam_attachments ea2 WHERE ea2.paper_id = p.id AND ea2.deleted_at IS NULL), 0) AS attachment_count,
           p.total_points,
           COALESCE((SELECT COUNT(*)::int FROM exam_questions q WHERE q.paper_id = p.id), 0) AS question_count,
           p.created_at, p.updated_at, p.version,
           ea.id AS assign_id,
           ea.enrollment_id AS assign_enrollment_id,
           ea.assigned_by AS assign_assigned_by,
           ea.due_at AS assign_due_at,
           ea.max_attempts AS assign_max_attempts,
           ea.note AS assign_note,
           ea.created_at AS assign_created_at
         FROM exam_assignments ea
         JOIN exam_papers p ON p.id = ea.paper_id
         LEFT JOIN users u ON u.id = p.author_id
         WHERE ea.enrollment_id = $1 AND p.status = 'published'
         ORDER BY ea.created_at DESC, p.id DESC`,
        [enrollmentId],
      )
    ).rows;
    return rows.map((row) => ({
      paper: {
        id: row.id,
        source_type: row.source_type,
        status: row.status,
        visibility: row.visibility,
        title: row.title,
        summary: row.summary,
        exam_track: row.exam_track,
        cefr_level: row.cefr_level,
        focus_skills: row.focus_skills,
        duration_minutes: row.duration_minutes,
        pass_percent: row.pass_percent,
        is_timed: row.is_timed,
        author_id: row.author_id,
        author_name: row.author_name,
        enrollment_id: row.enrollment_id,
        ai_metadata: row.ai_metadata ?? null,
        source_metadata: row.source_metadata ?? null,
        content_r2_key: row.content_r2_key,
        content_sha256: row.content_sha256,
        attachment_count: row.attachment_count,
        total_points: row.total_points,
        question_count: row.question_count,
        created_at: row.created_at,
        updated_at: row.updated_at,
        version: row.version,
      },
      assignment: {
        id: row.assign_id,
        paper_id: row.id,
        enrollment_id: row.assign_enrollment_id,
        assigned_by: row.assign_assigned_by,
        due_at: row.assign_due_at,
        max_attempts: row.assign_max_attempts,
        note: row.assign_note,
        created_at: row.assign_created_at,
      },
    }));
  }

  async listAiPapersForEnrollment(sql: SqlClient, enrollmentId: string): Promise<ExamPaperRow[]> {
    return (
      await sql.query<ExamPaperRow>(
        `${PAPER_SELECT}
         WHERE p.source_type = 'ai' AND p.enrollment_id = $1 AND p.status = 'published'
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT 50`,
        [enrollmentId],
      )
    ).rows;
  }

  async listPracticeBankPapers(sql: SqlClient): Promise<ExamPaperRow[]> {
    return (
      await sql.query<ExamPaperRow>(
        `${PAPER_SELECT}
         WHERE p.visibility = 'library' AND p.status = 'published'
         ORDER BY CASE WHEN p.source_type = 'bank' THEN 0 ELSE 1 END, p.created_at DESC, p.id DESC
         LIMIT 100`,
      )
    ).rows;
  }

  async listBankPapersForAdmin(
    sql: SqlClient,
    offset: number,
    limit: number,
    status: ExamStatus | null,
  ) {
    return (
      await sql.query<ExamPaperRow>(
        `${PAPER_SELECT}
         WHERE p.source_type = 'bank' AND ($3::text IS NULL OR p.status = $3)
         ORDER BY p.created_at DESC, p.id DESC
         LIMIT $1 OFFSET $2`,
        [limit, offset, status],
      )
    ).rows;
  }

  async listTeacherPapers(sql: SqlClient, teacherId: string): Promise<ExamPaperRow[]> {
    return (
      await sql.query<ExamPaperRow>(
        `${PAPER_SELECT}
         WHERE p.author_id = $1 AND p.source_type = 'teacher' AND p.status <> 'archived'
         ORDER BY p.updated_at DESC, p.id DESC
         LIMIT 100`,
        [teacherId],
      )
    ).rows;
  }

  async findPaper(sql: SqlClient, paperId: string, lock = false): Promise<ExamPaperRow | null> {
    const suffix = lock ? ' FOR UPDATE OF p' : '';
    const row = (
      await sql.query<ExamPaperRow>(`${PAPER_SELECT} WHERE p.id = $1${suffix}`, [paperId])
    ).rows[0];
    return row ?? null;
  }

  async listPaperQuestions(sql: SqlClient, paperId: string): Promise<ExamQuestionRecord[]> {
    const rows = (
      await sql.query<{
        id: string;
        order_index: number;
        skill: Skill;
        question_type: ExamQuestionType;
        passage: string | null;
        prompt: string;
        options: ExamOption[];
        correct_answer: string | null;
        explanation: string;
        points: number;
      }>(
        `SELECT id, order_index, skill, question_type, passage, prompt, options, correct_answer, explanation, points
         FROM exam_questions
         WHERE paper_id = $1
         ORDER BY order_index ASC`,
        [paperId],
      )
    ).rows;
    return rows.map((row) => ({
      ...row,
      options: Array.isArray(row.options) ? row.options : [],
    }));
  }

  async insertPaperWithQuestions(
    sql: SqlClient,
    input: {
      id?: string;
      source_type: ExamSourceType;
      status: ExamStatus;
      visibility: ExamVisibility;
      title: string;
      summary: string;
      exam_track: ExamTrack;
      cefr_level: CefrLevel;
      focus_skills: Skill[];
      duration_minutes: number;
      pass_percent: number;
      is_timed: boolean;
      author_id: string | null;
      enrollment_id: string | null;
      ai_metadata: Record<string, unknown> | null;
      source_metadata?: Record<string, unknown> | null | undefined;
      content_r2_key?: string | null;
      content_sha256?: string | null;
      total_points?: number;
      questions: ReadonlyArray<{
        id?: string;
        skill: Skill;
        question_type: ExamQuestionType;
        passage: string | null;
        prompt: string;
        options: ExamOption[];
        correct_answer: string | null;
        explanation: string;
        points: number;
      }>;
    },
  ): Promise<ExamPaperRow> {
    const paperId = input.id ?? randomUUID();
    const totalPoints = input.total_points ?? input.questions.reduce((acc, q) => acc + q.points, 0);
    await sql.query(
      `INSERT INTO exam_papers (
         id, source_type, status, visibility, title, summary, exam_track, cefr_level,
         focus_skills, duration_minutes, pass_percent, is_timed, author_id, enrollment_id,
         ai_metadata, source_metadata, content_r2_key, content_sha256, total_points
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
      [
        paperId,
        input.source_type,
        input.status,
        input.visibility,
        input.title,
        input.summary,
        input.exam_track,
        input.cefr_level,
        input.focus_skills,
        input.duration_minutes,
        input.pass_percent,
        input.is_timed,
        input.author_id,
        input.enrollment_id,
        input.ai_metadata ? JSON.stringify(input.ai_metadata) : null,
        input.source_metadata ? JSON.stringify(input.source_metadata) : null,
        input.content_r2_key ?? null,
        input.content_sha256 ?? null,
        totalPoints,
      ],
    );

    for (const [i, q] of input.questions.entries()) {
      await sql.query(
        `INSERT INTO exam_questions (
           id, paper_id, order_index, skill, question_type, passage, prompt,
           options, correct_answer, explanation, points
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11)`,
        [
          q.id ?? randomUUID(),
          paperId,
          i + 1,
          q.skill,
          q.question_type,
          q.passage,
          q.prompt,
          JSON.stringify(q.options),
          q.correct_answer,
          q.explanation,
          q.points,
        ],
      );
    }

    const created = await this.findPaper(sql, paperId);
    if (!created) throw new Error('Failed to load created exam paper');
    return created;
  }

  async updatePaper(
    sql: SqlClient,
    paperId: string,
    patch: {
      title?: string | undefined;
      summary?: string | undefined;
      exam_track?: ExamTrack | undefined;
      cefr_level?: CefrLevel | undefined;
      focus_skills?: Skill[] | undefined;
      duration_minutes?: number | undefined;
      pass_percent?: number | undefined;
      is_timed?: boolean | undefined;
      visibility?: ExamVisibility | undefined;
      status?: ExamStatus | undefined;
      total_points?: number | undefined;
      content_r2_key?: string | null | undefined;
      content_sha256?: string | null | undefined;
      questions?: ReadonlyArray<{
        id?: string;
        skill: Skill;
        question_type: ExamQuestionType;
        passage: string | null;
        prompt: string;
        options: ExamOption[];
        correct_answer: string | null;
        explanation: string;
        points: number;
      }>;
    },
  ): Promise<ExamPaperRow | null> {
    if (patch.questions) {
      const existingRows = (
        await sql.query<{ id: string }>('SELECT id FROM exam_questions WHERE paper_id = $1', [
          paperId,
        ])
      ).rows;
      const existingSet = new Set(existingRows.map((r) => r.id));
      const keptIds = new Set<string>();
      for (const q of patch.questions) {
        if (q.id && existingSet.has(q.id)) {
          keptIds.add(q.id);
        }
      }
      const removedIds = existingRows.map((r) => r.id).filter((qid) => !keptIds.has(qid));
      if (removedIds.length > 0) {
        await sql.query('DELETE FROM exam_questions WHERE paper_id = $1 AND id = ANY($2::uuid[])', [
          paperId,
          removedIds,
        ]);
      }
      if (keptIds.size > 0) {
        await sql.query(
          'UPDATE exam_questions SET order_index = order_index + 10000 WHERE paper_id = $1 AND id = ANY($2::uuid[])',
          [paperId, Array.from(keptIds)],
        );
      }
      const consumedKeptIds = new Set<string>();
      for (const [i, q] of patch.questions.entries()) {
        if (q.id && keptIds.has(q.id) && !consumedKeptIds.has(q.id)) {
          consumedKeptIds.add(q.id);
          await sql.query(
            `UPDATE exam_questions
             SET order_index = $3,
                 skill = $4,
                 question_type = $5,
                 passage = $6,
                 prompt = $7,
                 options = $8::jsonb,
                 correct_answer = $9,
                 explanation = $10,
                 points = $11
             WHERE id = $1 AND paper_id = $2`,
            [
              q.id,
              paperId,
              i + 1,
              q.skill,
              q.question_type,
              q.passage,
              q.prompt,
              JSON.stringify(q.options),
              q.correct_answer,
              q.explanation,
              q.points,
            ],
          );
        } else {
          await sql.query(
            `INSERT INTO exam_questions (
               id, paper_id, order_index, skill, question_type, passage, prompt,
               options, correct_answer, explanation, points
             ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11)`,
            [
              q.id && !existingSet.has(q.id) && !consumedKeptIds.has(q.id) ? q.id : randomUUID(),
              paperId,
              i + 1,
              q.skill,
              q.question_type,
              q.passage,
              q.prompt,
              JSON.stringify(q.options),
              q.correct_answer,
              q.explanation,
              q.points,
            ],
          );
        }
      }
    }

    await sql.query(
      `UPDATE exam_papers
       SET title = COALESCE($2, title),
           summary = COALESCE($3, summary),
           exam_track = COALESCE($4, exam_track),
           cefr_level = COALESCE($5, cefr_level),
           focus_skills = COALESCE($6, focus_skills),
           duration_minutes = COALESCE($7, duration_minutes),
           pass_percent = COALESCE($8, pass_percent),
           is_timed = COALESCE($9, is_timed),
           visibility = COALESCE($10, visibility),
           status = COALESCE($11, status),
           total_points = COALESCE($12, total_points),
           content_r2_key = CASE WHEN $13::boolean THEN $14 ELSE content_r2_key END,
           content_sha256 = CASE WHEN $13::boolean THEN $15 ELSE content_sha256 END,
           updated_at = CURRENT_TIMESTAMP,
           version = version + 1
       WHERE id = $1`,
      [
        paperId,
        patch.title ?? null,
        patch.summary ?? null,
        patch.exam_track ?? null,
        patch.cefr_level ?? null,
        patch.focus_skills ?? null,
        patch.duration_minutes ?? null,
        patch.pass_percent ?? null,
        patch.is_timed ?? null,
        patch.visibility ?? null,
        patch.status ?? null,
        patch.total_points ?? null,
        patch.content_r2_key !== undefined,
        patch.content_r2_key ?? null,
        patch.content_sha256 ?? null,
      ],
    );
    return this.findPaper(sql, paperId);
  }

  async upsertAssignment(
    sql: SqlClient,
    input: {
      paper_id: string;
      enrollment_id: string;
      assigned_by: string;
      due_at: Date | null;
      max_attempts: number;
      note: string;
    },
  ): Promise<ExamAssignmentRow> {
    const row = (
      await sql.query<ExamAssignmentRow>(
        `INSERT INTO exam_assignments (id, paper_id, enrollment_id, assigned_by, due_at, max_attempts, note)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (paper_id, enrollment_id)
         DO UPDATE SET assigned_by = EXCLUDED.assigned_by,
                       due_at = EXCLUDED.due_at,
                       max_attempts = EXCLUDED.max_attempts,
                       note = EXCLUDED.note
         RETURNING id, paper_id, enrollment_id, assigned_by, due_at, max_attempts, note, created_at`,
        [
          randomUUID(),
          input.paper_id,
          input.enrollment_id,
          input.assigned_by,
          input.due_at,
          input.max_attempts,
          input.note,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to upsert exam assignment');
    return row;
  }

  async findAssignment(
    sql: SqlClient,
    paperId: string,
    enrollmentId: string,
  ): Promise<ExamAssignmentRow | null> {
    const row = (
      await sql.query<ExamAssignmentRow>(
        `SELECT id, paper_id, enrollment_id, assigned_by, due_at, max_attempts, note, created_at
         FROM exam_assignments
         WHERE paper_id = $1 AND enrollment_id = $2`,
        [paperId, enrollmentId],
      )
    ).rows[0];
    return row ?? null;
  }

  async listAttemptsForEnrollment(sql: SqlClient, enrollmentId: string): Promise<ExamAttemptRow[]> {
    return (
      await sql.query<ExamAttemptRow>(
        `${ATTEMPT_SELECT}
         WHERE a.enrollment_id = $1
         ORDER BY a.started_at DESC, a.id DESC
         LIMIT 100`,
        [enrollmentId],
      )
    ).rows;
  }

  async listTeacherAttempts(
    sql: SqlClient,
    teacherId: string,
    needsReview?: boolean,
  ): Promise<ExamAttemptRow[]> {
    return (
      await sql.query<ExamAttemptRow>(
        `${ATTEMPT_SELECT}
         JOIN enrollments e ON e.id = a.enrollment_id
         WHERE (p.author_id = $1 OR e.mentor_id = $1)
           AND a.status IN ('submitted', 'graded')
           AND ($2::boolean IS NULL OR a.needs_teacher_review = $2)
         ORDER BY a.needs_teacher_review DESC, COALESCE(a.submitted_at, a.started_at) DESC, a.id DESC
         LIMIT 100`,
        [teacherId, needsReview ?? null],
      )
    ).rows;
  }

  async countTeacherPendingReview(sql: SqlClient, teacherId: string): Promise<number> {
    const row = (
      await sql.query<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt
         FROM exam_attempts a
         JOIN exam_papers p ON p.id = a.paper_id
         JOIN enrollments e ON e.id = a.enrollment_id
         WHERE (p.author_id = $1 OR e.mentor_id = $1)
           AND a.needs_teacher_review = TRUE
           AND a.status = 'submitted'`,
        [teacherId],
      )
    ).rows[0];
    return row?.cnt ?? 0;
  }

  async findAttempt(
    sql: SqlClient,
    attemptId: string,
    lock = false,
  ): Promise<ExamAttemptRow | null> {
    const suffix = lock ? ' FOR UPDATE OF a' : '';
    const row = (
      await sql.query<ExamAttemptRow>(`${ATTEMPT_SELECT} WHERE a.id = $1${suffix}`, [attemptId])
    ).rows[0];
    return row ?? null;
  }

  async insertAttempt(
    sql: SqlClient,
    input: {
      paper_id: string;
      enrollment_id: string;
      student_id: string;
      assignment_id: string | null;
      attempt_mode: ExamAttemptMode;
      question_ids: string[];
      max_score: number;
      started_at: Date;
      expires_at: Date | null;
      adaptive_state?: AdaptiveState | null;
    },
  ): Promise<ExamAttemptRow> {
    const attemptId = randomUUID();
    await sql.query(
      `INSERT INTO exam_attempts (
         id, paper_id, enrollment_id, student_id, assignment_id,
         attempt_mode, status, question_ids, max_score, started_at, expires_at, adaptive_state
       ) VALUES ($1,$2,$3,$4,$5,$6,'in_progress',$7,$8,$9,$10,$11::jsonb)`,
      [
        attemptId,
        input.paper_id,
        input.enrollment_id,
        input.student_id,
        input.assignment_id,
        input.attempt_mode,
        input.question_ids,
        input.max_score,
        input.started_at,
        input.expires_at,
        input.adaptive_state ? JSON.stringify(input.adaptive_state) : null,
      ],
    );
    const created = await this.findAttempt(sql, attemptId);
    if (!created) throw new Error('Failed to load created exam attempt');
    return created;
  }

  async listAdaptiveBankPool(
    sql: SqlClient,
    focusSkills: readonly AdaptiveSkill[],
  ): Promise<AdaptivePoolItem[]> {
    const rows = (
      await sql.query<{
        question_id: string;
        paper_id: string;
        content_r2_key: string | null;
        skill: AdaptiveSkill;
        question_type: ExamQuestionType;
        cefr_level: CefrLevel;
        exam_track: ExamTrack;
        points: number;
        audio_attachment_id: string | null;
      }>(
        `SELECT
           q.id AS question_id,
           p.id AS paper_id,
           p.content_r2_key,
           q.skill,
           q.question_type,
           p.cefr_level,
           p.exam_track,
           q.points,
           att.id AS audio_attachment_id
         FROM exam_questions q
         JOIN exam_papers p ON p.id = q.paper_id
         LEFT JOIN LATERAL (
           SELECT ea.id
           FROM exam_attachments ea
           WHERE ea.paper_id = p.id
             AND ea.deleted_at IS NULL
             AND (ea.question_id = q.id OR ea.question_id IS NULL)
             AND ea.mime_type LIKE 'audio/%'
           ORDER BY (ea.question_id IS NOT DISTINCT FROM q.id) DESC, ea.created_at ASC
           LIMIT 1
         ) att ON TRUE
         WHERE p.source_type = 'bank'
           AND p.status = 'published'
           AND p.visibility = 'library'
           AND q.skill = ANY($1::text[])
           AND q.question_type IN ('mcq', 'true_false', 'short_answer')
           AND (q.skill <> 'listening' OR att.id IS NOT NULL)
         ORDER BY p.cefr_level ASC, q.id ASC
         LIMIT 1000`,
        [focusSkills],
      )
    ).rows;

    return rows.map((row) => ({
      question_id: row.question_id,
      paper_id: row.paper_id,
      content_r2_key: row.content_r2_key,
      skill: row.skill,
      question_type: row.question_type,
      cefr_level: row.cefr_level,
      exam_track: row.exam_track,
      b: difficultyForCefr(row.cefr_level, row.question_type),
      points: row.points,
      audio_attachment_id: row.audio_attachment_id,
    }));
  }

  async updateAdaptiveAttemptStep(
    sql: SqlClient,
    attemptId: string,
    payload: {
      question_ids: string[];
      answers: Record<string, string>;
      grading_details: Record<string, QuestionGradingDetail>;
      auto_score: number;
      total_score: number;
      max_score: number;
      percent_score: number;
      adaptive_state: AdaptiveState;
    },
  ): Promise<ExamAttemptRow | null> {
    await sql.query(
      `UPDATE exam_attempts
       SET question_ids = $2,
           answers = $3::jsonb,
           grading_details = $4::jsonb,
           auto_score = $5,
           total_score = $6,
           max_score = $7,
           percent_score = $8,
           adaptive_state = $9::jsonb,
           version = version + 1
       WHERE id = $1`,
      [
        attemptId,
        payload.question_ids,
        JSON.stringify(payload.answers),
        JSON.stringify(payload.grading_details),
        payload.auto_score,
        payload.total_score,
        payload.max_score,
        payload.percent_score,
        JSON.stringify(payload.adaptive_state),
      ],
    );
    return this.findAttempt(sql, attemptId);
  }

  async updateAttemptDraftAnswers(
    sql: SqlClient,
    attemptId: string,
    answers: Record<string, string>,
    gradingDetails?: Record<string, QuestionGradingDetail>,
    storageMeta?: {
      answers_r2_key?: string | null;
      answers_sha256?: string | null;
      grading_r2_key?: string | null;
      grading_sha256?: string | null;
    },
  ): Promise<ExamAttemptRow | null> {
    await sql.query(
      `UPDATE exam_attempts
       SET answers = $2::jsonb,
           grading_details = COALESCE($3::jsonb, grading_details),
           answers_r2_key = CASE WHEN $4::boolean THEN $5 ELSE answers_r2_key END,
           answers_sha256 = CASE WHEN $4::boolean THEN $6 ELSE answers_sha256 END,
           grading_r2_key = CASE WHEN $7::boolean THEN $8 ELSE grading_r2_key END,
           grading_sha256 = CASE WHEN $7::boolean THEN $9 ELSE grading_sha256 END,
           version = version + 1
       WHERE id = $1`,
      [
        attemptId,
        JSON.stringify(answers),
        gradingDetails ? JSON.stringify(gradingDetails) : null,
        storageMeta?.answers_r2_key !== undefined,
        storageMeta?.answers_r2_key ?? null,
        storageMeta?.answers_sha256 ?? null,
        storageMeta?.grading_r2_key !== undefined,
        storageMeta?.grading_r2_key ?? null,
        storageMeta?.grading_sha256 ?? null,
      ],
    );
    return this.findAttempt(sql, attemptId);
  }

  async finalizeAttemptSubmission(
    sql: SqlClient,
    attemptId: string,
    payload: {
      status: ExamAttemptStatus;
      answers: Record<string, string>;
      grading_details: Record<string, QuestionGradingDetail>;
      auto_score: number;
      manual_score: number | null;
      total_score: number;
      max_score: number;
      percent_score: number;
      needs_teacher_review: boolean;
      submitted_at: Date;
      teacher_feedback?: string;
      answers_r2_key?: string | null;
      answers_sha256?: string | null;
      grading_r2_key?: string | null;
      grading_sha256?: string | null;
      post_submit_summary?: ExamPostSubmitSummary | null;
      question_ids?: string[];
      adaptive_state?: AdaptiveState | null;
    },
  ): Promise<ExamAttemptRow | null> {
    await sql.query(
      `UPDATE exam_attempts
       SET status = $2,
           answers = $3::jsonb,
           grading_details = $4::jsonb,
           auto_score = $5,
           manual_score = $6,
           total_score = $7,
           max_score = $8,
           percent_score = $9,
           needs_teacher_review = $10,
           submitted_at = $11,
           teacher_feedback = COALESCE($12, teacher_feedback),
           answers_r2_key = COALESCE($13, answers_r2_key),
           answers_sha256 = COALESCE($14, answers_sha256),
           grading_r2_key = COALESCE($15, grading_r2_key),
           grading_sha256 = COALESCE($16, grading_sha256),
           post_submit_summary = COALESCE($17::jsonb, post_submit_summary),
           question_ids = COALESCE($18, question_ids),
           adaptive_state = COALESCE($19::jsonb, adaptive_state),
           version = version + 1
       WHERE id = $1`,
      [
        attemptId,
        payload.status,
        JSON.stringify(payload.answers),
        JSON.stringify(payload.grading_details),
        payload.auto_score,
        payload.manual_score,
        payload.total_score,
        payload.max_score,
        payload.percent_score,
        payload.needs_teacher_review,
        payload.submitted_at,
        payload.teacher_feedback ?? null,
        payload.answers_r2_key ?? null,
        payload.answers_sha256 ?? null,
        payload.grading_r2_key ?? null,
        payload.grading_sha256 ?? null,
        payload.post_submit_summary ? JSON.stringify(payload.post_submit_summary) : null,
        payload.question_ids ?? null,
        payload.adaptive_state ? JSON.stringify(payload.adaptive_state) : null,
      ],
    );
    return this.findAttempt(sql, attemptId);
  }

  async applyTeacherReview(
    sql: SqlClient,
    attemptId: string,
    payload: {
      grading_details: Record<string, QuestionGradingDetail>;
      manual_score: number;
      total_score: number;
      max_score: number;
      percent_score: number;
      needs_teacher_review: boolean;
      teacher_feedback: string;
      reviewed_by: string;
      reviewed_at: Date;
      grading_r2_key?: string | null;
      grading_sha256?: string | null;
      post_submit_summary?: ExamPostSubmitSummary | null;
    },
  ): Promise<ExamAttemptRow | null> {
    await sql.query(
      `UPDATE exam_attempts
       SET status = CASE WHEN $6 THEN status ELSE 'graded' END,
           grading_details = $2::jsonb,
           manual_score = $3,
           total_score = $4,
           max_score = $5,
           percent_score = $7,
           needs_teacher_review = $6,
           teacher_feedback = $8,
           reviewed_by = $9,
           reviewed_at = $10,
           grading_r2_key = COALESCE($11, grading_r2_key),
           grading_sha256 = COALESCE($12, grading_sha256),
           post_submit_summary = COALESCE($13::jsonb, post_submit_summary),
           version = version + 1
       WHERE id = $1`,
      [
        attemptId,
        JSON.stringify(payload.grading_details),
        payload.manual_score,
        payload.total_score,
        payload.max_score,
        payload.needs_teacher_review,
        payload.percent_score,
        payload.teacher_feedback,
        payload.reviewed_by,
        payload.reviewed_at,
        payload.grading_r2_key ?? null,
        payload.grading_sha256 ?? null,
        payload.post_submit_summary ? JSON.stringify(payload.post_submit_summary) : null,
      ],
    );
    return this.findAttempt(sql, attemptId);
  }

  async setAttemptSpeakingAudioKey(
    sql: SqlClient,
    attemptId: string,
    questionId: string,
    r2Key: string,
  ): Promise<void> {
    await sql.query(
      `UPDATE exam_attempts
       SET speaking_audio_r2_keys = COALESCE(speaking_audio_r2_keys, '{}'::jsonb) || jsonb_build_object($2::text, $3::text),
           version = version + 1
       WHERE id = $1`,
      [attemptId, questionId, r2Key],
    );
  }

  async questionExistsInPaper(
    sql: SqlClient,
    paperId: string,
    questionId: string,
  ): Promise<boolean> {
    const row = (
      await sql.query<{ id: string }>(
        'SELECT id FROM exam_questions WHERE id = $1 AND paper_id = $2 LIMIT 1',
        [questionId, paperId],
      )
    ).rows[0];
    return Boolean(row);
  }

  async listAttachmentsForPaper(sql: SqlClient, paperId: string): Promise<ExamAttachmentRow[]> {
    return (
      await sql.query<ExamAttachmentRow>(
        `SELECT id, paper_id, question_id, uploaded_by, file_name, mime_type,
                size_bytes, sha256, r2_key, created_at, deleted_at, deleted_by
         FROM exam_attachments
         WHERE paper_id = $1 AND deleted_at IS NULL
         ORDER BY created_at ASC, id ASC`,
        [paperId],
      )
    ).rows;
  }

  async countActiveAttachmentsForPaper(sql: SqlClient, paperId: string): Promise<number> {
    const row = (
      await sql.query<{ cnt: number }>(
        'SELECT COUNT(*)::int AS cnt FROM exam_attachments WHERE paper_id = $1 AND deleted_at IS NULL',
        [paperId],
      )
    ).rows[0];
    return row?.cnt ?? 0;
  }

  async findAttachmentById(
    sql: SqlClient,
    attachmentId: string,
  ): Promise<ExamAttachmentRow | null> {
    const row = (
      await sql.query<ExamAttachmentRow>(
        `SELECT id, paper_id, question_id, uploaded_by, file_name, mime_type,
                size_bytes, sha256, r2_key, created_at, deleted_at, deleted_by
         FROM exam_attachments
         WHERE id = $1 AND deleted_at IS NULL`,
        [attachmentId],
      )
    ).rows[0];
    return row ?? null;
  }

  async insertAttachment(
    sql: SqlClient,
    input: {
      id: string;
      paper_id: string;
      question_id: string | null;
      uploaded_by: string | null;
      file_name: string;
      mime_type: string;
      size_bytes: number;
      sha256: string;
      r2_key: string;
    },
  ): Promise<ExamAttachmentRow> {
    const row = (
      await sql.query<ExamAttachmentRow>(
        `INSERT INTO exam_attachments (
           id, paper_id, question_id, uploaded_by, file_name, mime_type, size_bytes, sha256, r2_key
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         RETURNING id, paper_id, question_id, uploaded_by, file_name, mime_type,
                   size_bytes, sha256, r2_key, created_at, deleted_at, deleted_by`,
        [
          input.id,
          input.paper_id,
          input.question_id,
          input.uploaded_by,
          input.file_name,
          input.mime_type,
          input.size_bytes,
          input.sha256,
          input.r2_key,
        ],
      )
    ).rows[0];
    if (!row) throw new Error('Failed to insert exam attachment');
    return row;
  }

  async upsertBankAttachment(
    sql: SqlClient,
    input: {
      id: string;
      paper_id: string;
      question_id: string | null;
      uploaded_by: string | null;
      file_name: string;
      mime_type: string;
      size_bytes: number;
      sha256: string;
      r2_key: string;
    },
  ): Promise<void> {
    const existingById = (
      await sql.query<{ paper_id: string }>(
        'SELECT paper_id FROM exam_attachments WHERE id = $1 LIMIT 1',
        [input.id],
      )
    ).rows[0];
    if (existingById) {
      if (existingById.paper_id !== input.paper_id) {
        throw new AppError(
          409,
          'PRACTICE_BANK_IMPORT_CONFLICT',
          `Attachment ${input.id} already belongs to another paper`,
        );
      }
      return;
    }
    await sql.query(
      `INSERT INTO exam_attachments (
         id, paper_id, question_id, uploaded_by, file_name, mime_type, size_bytes, sha256, r2_key
       ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       ON CONFLICT (paper_id, r2_key) WHERE deleted_at IS NULL DO NOTHING`,
      [
        input.id,
        input.paper_id,
        input.question_id,
        input.uploaded_by,
        input.file_name,
        input.mime_type,
        input.size_bytes,
        input.sha256,
        input.r2_key,
      ],
    );
  }

  async countActiveAttachmentsByR2Key(sql: SqlClient, r2Key: string): Promise<number> {
    const row = (
      await sql.query<{ cnt: number }>(
        'SELECT COUNT(*)::int AS cnt FROM exam_attachments WHERE r2_key = $1 AND deleted_at IS NULL',
        [r2Key],
      )
    ).rows[0];
    return row?.cnt ?? 0;
  }

  async listPublishedBankPapersForRetrieval(
    sql: SqlClient,
    examTrack: ExamTrack,
    focusSkills: readonly Skill[],
    cefrLevel?: CefrLevel,
    limit = 80,
  ): Promise<ExamPaperRow[]> {
    const allowedTracks: ExamTrack[] = examTrack === 'general' ? ['general', 'cefr'] : [examTrack];
    const cefrRankMap: Record<CefrLevel, number> = { A1: 1, A2: 2, B1: 3, B2: 4, C1: 5, C2: 6 };
    const targetRank = cefrLevel ? cefrRankMap[cefrLevel] : null;
    return (
      await sql.query<ExamPaperRow>(
        `${PAPER_SELECT}
         WHERE p.source_type = 'bank'
           AND p.status = 'published'
           AND p.visibility = 'library'
           AND p.exam_track = ANY($1::text[])
           AND p.focus_skills && $2::text[]
         ORDER BY CASE WHEN p.exam_track = $3 THEN 0 ELSE 1 END,
                  CASE
                    WHEN $5::int IS NULL THEN 0
                    ELSE ABS(
                      (CASE p.cefr_level
                         WHEN 'A1' THEN 1
                         WHEN 'A2' THEN 2
                         WHEN 'B1' THEN 3
                         WHEN 'B2' THEN 4
                         WHEN 'C1' THEN 5
                         WHEN 'C2' THEN 6
                         ELSE 3
                       END) - $5::int
                    )
                  END ASC,
                  CASE WHEN p.content_r2_key IS NOT NULL THEN 0 ELSE 1 END,
                  p.created_at DESC,
                  p.id DESC
         LIMIT $4`,
        [allowedTracks, focusSkills, examTrack, limit, targetRank],
      )
    ).rows;
  }

  async listQuestionsForPapers(
    sql: SqlClient,
    paperIds: readonly string[],
  ): Promise<Map<string, ExamQuestionRecord[]>> {
    const grouped = new Map<string, ExamQuestionRecord[]>();
    if (paperIds.length === 0) return grouped;
    const rows = (
      await sql.query<{
        paper_id: string;
        id: string;
        order_index: number;
        skill: Skill;
        question_type: ExamQuestionType;
        passage: string | null;
        prompt: string;
        options: ExamOption[];
        correct_answer: string | null;
        explanation: string;
        points: number;
      }>(
        `SELECT paper_id, id, order_index, skill, question_type, passage, prompt, options, correct_answer, explanation, points
         FROM exam_questions
         WHERE paper_id = ANY($1::uuid[])
         ORDER BY paper_id ASC, order_index ASC`,
        [paperIds],
      )
    ).rows;
    for (const row of rows) {
      const list = grouped.get(row.paper_id) ?? [];
      list.push({
        id: row.id,
        order_index: row.order_index,
        skill: row.skill,
        question_type: row.question_type,
        passage: row.passage,
        prompt: row.prompt,
        options: Array.isArray(row.options) ? row.options : [],
        correct_answer: row.correct_answer,
        explanation: row.explanation,
        points: row.points,
      });
      grouped.set(row.paper_id, list);
    }
    return grouped;
  }

  async listAttachmentsForPapers(
    sql: SqlClient,
    paperIds: readonly string[],
  ): Promise<Map<string, ExamAttachmentRow[]>> {
    const grouped = new Map<string, ExamAttachmentRow[]>();
    if (paperIds.length === 0) return grouped;
    const rows = (
      await sql.query<ExamAttachmentRow>(
        `SELECT id, paper_id, question_id, uploaded_by, file_name, mime_type,
                size_bytes, sha256, r2_key, created_at, deleted_at, deleted_by
         FROM exam_attachments
         WHERE paper_id = ANY($1::uuid[]) AND deleted_at IS NULL
         ORDER BY created_at ASC, id ASC`,
        [paperIds],
      )
    ).rows;
    for (const row of rows) {
      const list = grouped.get(row.paper_id) ?? [];
      list.push(row);
      grouped.set(row.paper_id, list);
    }
    return grouped;
  }

  async softDeleteAttachment(
    sql: SqlClient,
    attachmentId: string,
    deletedBy: string,
  ): Promise<boolean> {
    const res = await sql.query(
      `UPDATE exam_attachments
       SET deleted_at = CURRENT_TIMESTAMP, deleted_by = $2
       WHERE id = $1 AND deleted_at IS NULL`,
      [attachmentId, deletedBy],
    );
    return (res.rowCount ?? 0) > 0;
  }
}
