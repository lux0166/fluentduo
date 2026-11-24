import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import type { Actor } from '../../shared/authorization/actor';
import { isAdmin } from '../../shared/authorization/actor';
import { AppError } from '../../shared/errors/app-error';
import { LESSON_COLUMNS, lessonFor } from './scheduling.public';
import type { Lesson } from './scheduling.public';
import type { lessonQuery } from './scheduling.dto';
import { MAX_ADVANCE_MS } from './scheduling.policy';

@Injectable()
export class LessonQueryService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
  ) {}
  async detail(actor: Actor, id: string) {
    const lesson = await lessonFor(this.db, actor, id);
    const canReadFeedback =
      isAdmin(actor) || (actor.roles.includes('student') && lesson.student_id === actor.id);
    const flags = (
      await this.db.query<{ has_notes: boolean; has_feedback: boolean }>(
        `SELECT
          EXISTS(SELECT 1 FROM lesson_notes WHERE lesson_id=$1) AS has_notes,
          CASE WHEN $2 THEN EXISTS(SELECT 1 FROM lesson_feedback WHERE lesson_id=$1) ELSE false END AS has_feedback`,
        [lesson.id, canReadFeedback],
      )
    ).rows[0];
    return {
      ...lesson,
      has_notes: flags?.has_notes ?? false,
      ...(canReadFeedback && { has_feedback: flags?.has_feedback ?? false }),
    };
  }
  async list(actor: Actor, input: z.infer<typeof lessonQuery>) {
    const start = new Date(input.from),
      end = new Date(input.to);
    if (end <= start || end.getTime() - start.getTime() > MAX_ADVANCE_MS)
      throw new AppError(422, 'INVALID_TIME_RANGE');
    const scope = `lessons:${actor.id}:${input.from}:${input.to}:${input.status ?? ''}`;
    const c = this.pages.read(input.cursor, scope);
    const columns = LESSON_COLUMNS.replace(
      'created_at',
      `to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`,
    );
    const rows = (
      await this.db.query<Lesson>(
        `SELECT ${columns} FROM lesson_details WHERE ($1 OR (teacher_id=$2 AND $3) OR (student_id=$2 AND $4)) AND starts_at<$6 AND ends_at>$5 AND ($7::text IS NULL OR status=$7) AND ($8::timestamptz IS NULL OR (created_at,id)<($8::timestamptz,$9::uuid)) ORDER BY created_at DESC,id DESC LIMIT $10`,
        [
          isAdmin(actor),
          actor.id,
          actor.roles.includes('teacher'),
          actor.roles.includes('student'),
          start,
          end,
          input.status ?? null,
          c?.created_at ?? null,
          c?.id ?? null,
          input.limit + 1,
        ],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }
}
