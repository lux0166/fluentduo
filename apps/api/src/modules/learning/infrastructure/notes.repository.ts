import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SqlClient } from '../../../shared/database/database';
import type { ErrorCategory } from '../domain/learning-policy';
import type { ErrorItemInput, TakeawayInput } from '../presentation/learning-input';

export interface LessonErrorItem {
  id: string;
  sequence_no: number;
  category: ErrorCategory;
  learner_expression: string;
  corrected_expression: string;
  explanation: string;
}
export interface LessonTakeaway {
  id: string;
  sequence_no: number;
  phrase: string;
  usage_note: string;
}
export interface LessonNote {
  lesson_id: string;
  teacher_id: string;
  summary: string;
  strengths: string;
  improvements: string;
  error_items: LessonErrorItem[];
  takeaways: LessonTakeaway[];
  version: number;
  updated_at: Date;
}
const COLUMNS = 'lesson_id, teacher_id, summary, strengths, improvements, version, updated_at';

export async function loadNoteAttachments(sql: SqlClient, lessonIds: readonly string[]) {
  const errors = new Map<string, LessonErrorItem[]>();
  const takeaways = new Map<string, LessonTakeaway[]>();
  if (!lessonIds.length) return { errors, takeaways };
  const errorRows = await sql.query<LessonErrorItem & { lesson_id: string }>(
    `SELECT lesson_id,id,sequence_no,category,learner_expression,corrected_expression,explanation
     FROM lesson_error_items WHERE lesson_id=ANY($1::uuid[]) ORDER BY lesson_id,sequence_no`,
    [lessonIds],
  );
  for (const { lesson_id, ...item } of errorRows.rows) {
    const list = errors.get(lesson_id) ?? [];
    list.push(item);
    errors.set(lesson_id, list);
  }
  const takeawayRows = await sql.query<LessonTakeaway & { lesson_id: string }>(
    `SELECT lesson_id,id,sequence_no,phrase,usage_note
     FROM lesson_takeaways WHERE lesson_id=ANY($1::uuid[]) ORDER BY lesson_id,sequence_no`,
    [lessonIds],
  );
  for (const { lesson_id, ...item } of takeawayRows.rows) {
    const list = takeaways.get(lesson_id) ?? [];
    list.push(item);
    takeaways.set(lesson_id, list);
  }
  return { errors, takeaways };
}

@Injectable()
export class NotesRepository {
  async find(sql: SqlClient, lessonId: string, lock = false): Promise<LessonNote | null> {
    if (lock)
      await sql.query('SELECT lesson_id FROM lesson_notes WHERE lesson_id=$1 FOR UPDATE', [
        lessonId,
      ]);
    const row = (
      await sql.query<Omit<LessonNote, 'error_items' | 'takeaways'>>(
        `SELECT ${COLUMNS} FROM lesson_note_details WHERE lesson_id=$1`,
        [lessonId],
      )
    ).rows[0];
    if (!row) return null;
    const { errors, takeaways } = await loadNoteAttachments(sql, [lessonId]);
    return {
      ...row,
      error_items: errors.get(lessonId) ?? [],
      takeaways: takeaways.get(lessonId) ?? [],
    };
  }
  async put(
    sql: SqlClient,
    lessonId: string,
    summary: string,
    strengths: string,
    improvements: string,
    now: Date,
    errorItems?: readonly ErrorItemInput[],
    takeaways?: readonly TakeawayInput[],
  ): Promise<LessonNote> {
    await sql.query(
      `INSERT INTO lesson_notes (lesson_id,summary,strengths,improvements,updated_at)
      VALUES ($1,$2,$3,$4,$5) ON CONFLICT (lesson_id) DO UPDATE SET summary=$2,strengths=$3,improvements=$4,updated_at=$5,version=lesson_notes.version+1`,
      [lessonId, summary, strengths, improvements, now],
    );
    if (errorItems !== undefined) {
      for (const [index, item] of errorItems.entries()) {
        await sql.query(
          `INSERT INTO lesson_error_items(id,lesson_id,sequence_no,category,learner_expression,corrected_expression,explanation)
           VALUES($1,$2,$3,$4,$5,$6,$7)
           ON CONFLICT (lesson_id, sequence_no) DO UPDATE SET
             category=EXCLUDED.category,
             learner_expression=EXCLUDED.learner_expression,
             corrected_expression=EXCLUDED.corrected_expression,
             explanation=EXCLUDED.explanation`,
          [
            randomUUID(),
            lessonId,
            index + 1,
            item.category,
            item.learner_expression,
            item.corrected_expression,
            item.explanation,
          ],
        );
      }
      await sql.query('DELETE FROM lesson_error_items WHERE lesson_id=$1 AND sequence_no>$2', [
        lessonId,
        errorItems.length,
      ]);
    }
    if (takeaways !== undefined) {
      for (const [index, item] of takeaways.entries()) {
        await sql.query(
          `INSERT INTO lesson_takeaways(id,lesson_id,sequence_no,phrase,usage_note)
           VALUES($1,$2,$3,$4,$5)
           ON CONFLICT (lesson_id, sequence_no) DO UPDATE SET
             phrase=EXCLUDED.phrase,
             usage_note=EXCLUDED.usage_note`,
          [randomUUID(), lessonId, index + 1, item.phrase, item.usage_note],
        );
      }
      await sql.query('DELETE FROM lesson_takeaways WHERE lesson_id=$1 AND sequence_no>$2', [
        lessonId,
        takeaways.length,
      ]);
    }
    const note = await this.find(sql, lessonId);
    if (!note) throw new Error('Missing lesson note after write');
    return note;
  }
}
