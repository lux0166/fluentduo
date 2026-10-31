import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import type { Actor } from '../../shared/authorization/actor';
import { isAdmin } from '../../shared/authorization/actor';
import { AppError, required } from '../../shared/errors/app-error';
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
    const names = required(
      (
        await this.db.query<{
          student_display_name: string;
          teacher_display_name: string;
          course_title: string;
        }>(
          `SELECT student.display_name AS student_display_name,teacher.display_name AS teacher_display_name,e.course_title_snapshot AS course_title FROM lesson_details l JOIN users student ON student.id=l.student_id JOIN users teacher ON teacher.id=l.teacher_id JOIN enrollments e ON e.id=l.enrollment_id WHERE l.id=$1`,
          [id],
        )
      ).rows[0],
    );
    return { ...lesson, ...names };
  }
  async list(actor: Actor, input: z.infer<typeof lessonQuery>) {
    const start = new Date(input.from),
      end = new Date(input.to);
    if (end <= start || end.getTime() - start.getTime() > MAX_ADVANCE_MS)
      throw new AppError(422, 'INVALID_TIME_RANGE');
    const scope = `lessons:${actor.id}:${input.from}:${input.to}:${input.status ?? ''}`;
    const c = this.pages.read(input.cursor, scope);
    const columns = LESSON_COLUMNS.split(',')
      .map((column) =>
        column === 'created_at'
          ? `to_char(l.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`
          : `l.${column}`,
      )
      .join(',');
    const rows = (
      await this.db.query<
        Lesson & {
          student_display_name: string;
          teacher_display_name: string;
          course_title: string;
        }
      >(
        `SELECT ${columns},student.display_name AS student_display_name,teacher.display_name AS teacher_display_name,e.course_title_snapshot AS course_title FROM lesson_details l JOIN users student ON student.id=l.student_id JOIN users teacher ON teacher.id=l.teacher_id JOIN enrollments e ON e.id=l.enrollment_id WHERE ($1 OR (l.teacher_id=$2 AND $3) OR (l.student_id=$2 AND $4)) AND l.starts_at<$6 AND l.ends_at>$5 AND ($7::text IS NULL OR l.status=$7) AND ($8::timestamptz IS NULL OR (l.created_at,l.id)<($8::timestamptz,$9::uuid)) ORDER BY l.created_at DESC,l.id DESC LIMIT $10`,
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
