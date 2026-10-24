import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';

export interface LessonNote {
  lesson_id: string;
  teacher_id: string;
  summary: string;
  strengths: string;
  improvements: string;
  version: number;
  updated_at: Date;
}
const COLUMNS = 'lesson_id, teacher_id, summary, strengths, improvements, version, updated_at';
@Injectable()
export class NotesRepository {
  async find(sql: SqlClient, lessonId: string, lock = false): Promise<LessonNote | null> {
    return (
      (
        await sql.query<LessonNote>(
          `SELECT ${COLUMNS} FROM lesson_notes WHERE lesson_id=$1 ${lock ? 'FOR UPDATE' : ''}`,
          [lessonId],
        )
      ).rows[0] ?? null
    );
  }
  async put(
    sql: SqlClient,
    lessonId: string,
    teacherId: string,
    summary: string,
    strengths: string,
    improvements: string,
    now: Date,
  ): Promise<LessonNote> {
    const rows = await sql.query<LessonNote>(
      `INSERT INTO lesson_notes (lesson_id,teacher_id,summary,strengths,improvements,updated_at)
      VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (lesson_id) DO UPDATE SET summary=$3,strengths=$4,improvements=$5,updated_at=$6,version=lesson_notes.version+1 RETURNING ${COLUMNS}`,
      [lessonId, teacherId, summary, strengths, improvements, now],
    );
    const note = rows.rows[0];
    if (!note) throw new Error('Missing lesson note after write');
    return note;
  }
}
