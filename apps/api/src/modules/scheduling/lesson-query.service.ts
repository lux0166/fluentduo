import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import { Clock } from '../../shared/clock/clock';
import { Pagination } from '../../shared/database/pagination';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission, requireRole } from '../../shared/authorization/actor';
import { AppError } from '../../shared/errors/app-error';
import { firstPurchaseBooking } from '../academics/first-purchase.policy';
import { formatTeacherScheduleIcs } from './ics.formatter';
import type { IcsLessonEvent } from './ics.formatter';
import { LessonRepository } from './lesson.repository';
import { canManageLesson, LESSON_COLUMNS, lessonFor } from './scheduling.public';
import type { Lesson } from './scheduling.public';
import type { lessonQuery, teacherIcsQuery } from './scheduling.dto';
import {
  bookingWindow,
  cancellationKind,
  checkRescheduleAllowed,
  HOUR_MS,
  LESSON_REASON_MAX_LENGTH,
  MAX_ADVANCE_MS,
  MAX_STUDENT_RESCHEDULES,
  RESCHEDULE_NOTICE_MS,
} from './scheduling.policy';

export const MAX_ICS_EXPORT_LESSONS = 2500;

@Injectable()
export class LessonQueryService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
  ) {}
  async detail(actor: Actor, id: string) {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const lesson = await lessonFor(tx, actor, id);
      const now = this.clock.now();
      const staff = canManageLesson(actor, lesson);
      const student = actor.roles.includes('student') && actor.id === lesson.student_id;
      const canReadFeedback =
        isAdminWithAnyPermission(actor, 'scheduling.view', 'scheduling.manage', 'quality.view') ||
        student;
      const flags = (
        await tx.query<{ has_notes: boolean; has_feedback: boolean }>(
          `SELECT
            EXISTS(SELECT 1 FROM lesson_notes WHERE lesson_id=$1) AS has_notes,
            CASE WHEN $2 THEN EXISTS(SELECT 1 FROM lesson_feedback WHERE lesson_id=$1) ELSE false END AS has_feedback`,
          [lesson.id, canReadFeedback],
        )
      ).rows[0];
      const scheduled = lesson.status === 'scheduled';
      const enrollment = (
        await tx.query<{ status: string; mentor_id: string; course_title_snapshot: string }>(
          'SELECT status,mentor_id,course_title_snapshot FROM enrollments WHERE id=$1',
          [lesson.enrollment_id],
        )
      ).rows[0];
      const teacherRow = (
        await tx.query<{ display_name: string }>('SELECT display_name FROM users WHERE id=$1', [
          lesson.teacher_id,
        ])
      ).rows[0];
      let cancelMode: 'release' | 'consume' | null = null;
      let rescheduleBlock: string | null = null;
      const mentorRequired =
        lesson.lesson_kind === 'diagnostic' ||
        (scheduled &&
          (staff || student) &&
          (await firstPurchaseBooking(tx, lesson.enrollment_id))?.mentor_required);
      if (scheduled && (staff || student)) {
        try {
          cancelMode = cancellationKind(!staff, new Date(lesson.starts_at), now, true);
        } catch (error) {
          if (!(error instanceof AppError)) throw error;
        }
        if (
          enrollment?.status !== 'active' ||
          !(await this.lessons.activeUserWithRole(tx, lesson.student_id, 'student'))
        )
          rescheduleBlock = 'INVALID_STATE';
        else {
          try {
            checkRescheduleAllowed({
              isStaff: staff,
              oldStartsAt: new Date(lesson.starts_at),
              now,
              rescheduleCount: lesson.reschedule_count,
            });
          } catch (error) {
            if (!(error instanceof AppError)) throw error;
            rescheduleBlock = error.code;
          }
        }
      }
      const window = bookingWindow(now);
      return {
        ...lesson,
        has_notes: flags?.has_notes ?? false,
        ...(canReadFeedback && { has_feedback: flags?.has_feedback ?? false }),
        ...(enrollment?.course_title_snapshot && {
          course_title_snapshot: enrollment.course_title_snapshot,
        }),
        ...(teacherRow?.display_name && {
          teacher_display_name: teacherRow.display_name,
        }),
        actions: {
          cancellation: cancelMode,
          can_reschedule: scheduled && (staff || student) && rescheduleBlock === null,
          reschedule_block: rescheduleBlock,
          reschedule_limit: staff ? null : MAX_STUDENT_RESCHEDULES,
          reschedule_notice_hours: staff ? null : RESCHEDULE_NOTICE_MS / HOUR_MS,
          reschedule_teacher_id: mentorRequired ? (enrollment?.mentor_id ?? null) : null,
          can_edit_meeting: staff && scheduled,
          reason_max_length: LESSON_REASON_MAX_LENGTH,
          earliest_slot: window.earliest.toISOString(),
          latest_slot: window.latest.toISOString(),
        },
      };
    });
  }
  async list(actor: Actor, input: z.infer<typeof lessonQuery>) {
    const start = new Date(input.from),
      end = new Date(input.to);
    if (end <= start || end.getTime() - start.getTime() > MAX_ADVANCE_MS)
      throw new AppError(422, 'INVALID_TIME_RANGE');
    const scope = `lessons:${actor.id}:${input.from}:${input.to}:${input.status ?? ''}${input.teacher_id ? ':' + input.teacher_id : ''}${input.enrollment_id ? ':e:' + input.enrollment_id : ''}`;
    const c = this.pages.read(input.cursor, scope);
    const columns = LESSON_COLUMNS.split(',')
      .map((column) =>
        column === 'created_at'
          ? `to_char(l.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`
          : `l.${column}`,
      )
      .join(',');
    const admin = isAdminWithAnyPermission(actor, 'scheduling.view', 'scheduling.manage');
    const rows = (
      await this.db.query<
        Lesson & {
          has_notes: boolean;
          course_title_snapshot: string;
          student_display_name?: string;
          teacher_display_name?: string;
        }
      >(
        `SELECT ${columns}, e.course_title_snapshot,
           CASE WHEN $1 THEN s.display_name ELSE NULL END AS student_display_name,
           CASE WHEN $1 THEN t.display_name ELSE NULL END AS teacher_display_name,
           EXISTS(SELECT 1 FROM lesson_notes n WHERE n.lesson_id=l.id) AS has_notes
         FROM lesson_details l
         JOIN enrollments e ON e.id=l.enrollment_id
         JOIN users s ON s.id=l.student_id
         JOIN users t ON t.id=l.teacher_id
         WHERE ($1 OR (l.teacher_id=$2 AND $3) OR (l.student_id=$2 AND $4)) AND l.starts_at<$6 AND l.ends_at>$5 AND ($7::text IS NULL OR l.status=$7) AND ($8::timestamptz IS NULL OR (l.created_at,l.id)<($8::timestamptz,$9::uuid)) AND ($10::uuid IS NULL OR l.teacher_id=$10) AND ($11::uuid IS NULL OR l.enrollment_id=$11)
         ORDER BY l.created_at DESC,l.id DESC LIMIT $12`,
        [
          admin,
          actor.id,
          actor.roles.includes('teacher'),
          actor.roles.includes('student'),
          start,
          end,
          input.status ?? null,
          c?.created_at ?? null,
          c?.id ?? null,
          input.teacher_id ?? null,
          input.enrollment_id ?? null,
          input.limit + 1,
        ],
      )
    ).rows.map(({ student_display_name, teacher_display_name, ...row }) => ({
      ...row,
      ...(admin && student_display_name && { student_display_name }),
      ...(admin && teacher_display_name && { teacher_display_name }),
    }));
    return this.pages.page(rows, input.limit, scope);
  }
  async exportTeacherIcs(actor: Actor, input: z.infer<typeof teacherIcsQuery>) {
    requireRole(actor, 'teacher');
    const start = new Date(input.from);
    const end = new Date(input.to);
    if (end <= start || end.getTime() - start.getTime() > 90 * 24 * HOUR_MS) {
      throw new AppError(422, 'INVALID_TIME_RANGE');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const permission = await tx.query(
        `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id
         WHERE u.id=$1 AND u.status='active' AND NOT u.must_change_password AND r.role='teacher'`,
        [actor.id],
      );
      if (!permission.rows.length) throw new AppError(403, 'FORBIDDEN');
      const rows = (
        await tx.query<IcsLessonEvent>(
          `SELECT l.id, l.starts_at, l.ends_at, s.display_name AS student_name,
                  e.course_title_snapshot AS course_title, l.lesson_kind, l.status,
                  NULLIF(l.meeting_url, '') AS meeting_url
           FROM lesson_details l
           JOIN enrollments e ON e.id = l.enrollment_id
           JOIN users s ON s.id = l.student_id
           WHERE l.teacher_id = $1
             AND l.student_id <> $1
             AND l.status <> 'cancelled'
             AND l.ends_at > $2
             AND l.starts_at < $3
           ORDER BY l.starts_at ASC, l.id ASC
           LIMIT $4`,
          [actor.id, start, end, MAX_ICS_EXPORT_LESSONS + 1],
        )
      ).rows;
      if (rows.length > MAX_ICS_EXPORT_LESSONS) {
        throw new AppError(422, 'INVALID_TIME_RANGE');
      }
      return {
        filename: `fluentduo-schedule-${start.toISOString().slice(0, 10)}.ics`,
        body: formatTeacherScheduleIcs(rows, this.clock.now()),
      };
    });
  }
}
