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
    if (lock)
      await sql.query('SELECT lesson_id FROM lesson_notes WHERE lesson_id=$1 FOR UPDATE', [
        lessonId,
      ]);
    return (
      (
        await sql.query<LessonNote>(
          `SELECT ${COLUMNS} FROM lesson_note_details WHERE lesson_id=$1`,
          [lessonId],
        )
      ).rows[0] ?? null
    );
  }
  async put(
    sql: SqlClient,
    lessonId: string,
    summary: string,
    strengths: string,
    improvements: string,
    now: Date,
  ): Promise<LessonNote> {
    await sql.query(
      `INSERT INTO lesson_notes (lesson_id,summary,strengths,improvements,updated_at)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT (lesson_id) DO UPDATE SET summary=$2,strengths=$3,improvements=$4,updated_at=$5,version=lesson_notes.version+1`,
      [lessonId, summary, strengths, improvements, now],
    );
    const note = await this.find(sql, lessonId);
    if (!note) throw new Error('Missing lesson note after write');
    return note;
  }
}
