import { Injectable } from '@nestjs/common';
import { required } from '../../../shared/errors/app-error';
import type { SqlClient } from '../../../shared/database/database';

export interface LessonAgendaRow {
  lesson_id: string;
  focus_prompt: string;
  warmup_tasks: string;
  student_questions: string;
  version: number;
  updated_at: Date;
}

@Injectable()
export class AgendaRepository {
  async find(sql: SqlClient, lessonId: string, lock = false): Promise<LessonAgendaRow | null> {
    return (
      (
        await sql.query<LessonAgendaRow>(
          `SELECT lesson_id,focus_prompt,warmup_tasks,student_questions,version,updated_at
           FROM lesson_agendas WHERE lesson_id=$1 ${lock ? 'FOR UPDATE' : ''}`,
          [lessonId],
        )
      ).rows[0] ?? null
    );
  }

  async enrollment(
    sql: SqlClient,
    enrollmentId: string,
    lock = false,
  ): Promise<{ mentor_id: string; status: 'active' | 'paused' | 'closed' } | null> {
    return (
      (
        await sql.query<{ mentor_id: string; status: 'active' | 'paused' | 'closed' }>(
          `SELECT mentor_id,status FROM enrollments WHERE id=$1 ${lock ? 'FOR SHARE' : ''}`,
          [enrollmentId],
        )
      ).rows[0] ?? null
    );
  }

  async firstIncompleteObjective(sql: SqlClient, enrollmentId: string): Promise<string | null> {
    return (
      (
        await sql.query<{ objective: string }>(
          `SELECT i.objective
           FROM learning_plans p
           JOIN learning_plan_items i ON i.plan_id=p.id
           LEFT JOIN learning_stage_progress sp ON sp.item_id=i.id
           WHERE p.enrollment_id=$1 AND p.status='published'
             AND COALESCE(sp.status,'not_started')<>'completed'
           ORDER BY i.sequence_no ASC LIMIT 1`,
          [enrollmentId],
        )
      ).rows[0]?.objective ?? null
    );
  }

  async put(
    sql: SqlClient,
    lessonId: string,
    focusPrompt: string,
    warmupTasks: string,
    studentQuestions: string,
    now: Date,
  ): Promise<LessonAgendaRow> {
    return required(
      (
        await sql.query<LessonAgendaRow>(
          `INSERT INTO lesson_agendas(lesson_id,focus_prompt,warmup_tasks,student_questions,updated_at)
           VALUES($1,$2,$3,$4,$5)
           ON CONFLICT(lesson_id) DO UPDATE
             SET focus_prompt=$2,warmup_tasks=$3,student_questions=$4,updated_at=$5,version=lesson_agendas.version+1
           RETURNING lesson_id,focus_prompt,warmup_tasks,student_questions,version,updated_at`,
          [lessonId, focusPrompt, warmupTasks, studentQuestions, now],
        )
      ).rows[0],
    );
  }
}
