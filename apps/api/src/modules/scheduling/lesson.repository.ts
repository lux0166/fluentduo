import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import { isAdminWithPermission } from '../../shared/authorization/actor';
import type { Actor, Role } from '../../shared/authorization/actor';
import { AppError, required } from '../../shared/errors/app-error';
import type { LessonKind } from '../academics/academics.public';
import { LESSON_COLUMNS } from './scheduling.public';
import type { Lesson } from './scheduling.public';

@Injectable()
export class LessonRepository {
  private async projection(tx: SqlClient, id: string): Promise<Lesson> {
    return required(
      (await tx.query<Lesson>(`SELECT ${LESSON_COLUMNS} FROM lesson_details WHERE id=$1`, [id]))
        .rows[0],
    );
  }
  find(tx: SqlClient, id: string): Promise<Lesson> {
    return this.projection(tx, id);
  }
  async courseDurationForEnrollment(sql: SqlClient, enrollmentId: string): Promise<number> {
    const row = (
      await sql.query<{ lesson_duration_minutes: number }>(
        `SELECT c.lesson_duration_minutes
         FROM enrollments e
         JOIN courses c ON c.id = e.course_id
         WHERE e.id = $1`,
        [enrollmentId],
      )
    ).rows[0];
    return row?.lesson_duration_minutes ?? 60;
  }
  async checkTeacherBufferAndDailyCap(
    tx: SqlClient,
    teacherId: string,
    start: Date,
    end: Date,
    excludeLessonId: string | null = null,
  ): Promise<void> {
    await tx.query(
      `SELECT pg_advisory_xact_lock(hashtextextended('teacher-schedule:' || $1::text, 672911))`,
      [teacherId],
    );
    const profile = (
      await tx.query<{
        buffer_minutes: number;
        max_lessons_per_day: number | null;
        timezone: string;
      }>(
        'SELECT buffer_minutes, max_lessons_per_day, timezone FROM teacher_profiles WHERE user_id=$1 FOR SHARE',
        [teacherId],
      )
    ).rows[0];
    if (!profile) return;

    if (profile.buffer_minutes > 0) {
      const bufferConflict = await tx.query(
        `SELECT 1 FROM lesson_details l
         WHERE l.status <> 'cancelled'
           AND l.teacher_id = $1
           AND l.id IS DISTINCT FROM $5::uuid
           AND tstzrange(
             l.starts_at - ($4::int * INTERVAL '1 minute'),
             l.ends_at + ($4::int * INTERVAL '1 minute'),
             '[)'
           ) && tstzrange($2::timestamptz, $3::timestamptz, '[)')
         LIMIT 1`,
        [teacherId, start, end, profile.buffer_minutes, excludeLessonId],
      );
      if (bufferConflict.rowCount) {
        throw new AppError(409, 'SLOT_CONFLICT');
      }
    }

    if (profile.max_lessons_per_day !== null) {
      const dayCountRow = (
        await tx.query<{ lesson_count: number }>(
          `SELECT COUNT(*)::int AS lesson_count
           FROM lesson_details l
           WHERE l.status <> 'cancelled'
             AND l.teacher_id = $1
             AND l.id IS DISTINCT FROM $4::uuid
             AND (l.starts_at AT TIME ZONE $3)::date = ($2::timestamptz AT TIME ZONE $3)::date`,
          [teacherId, start, profile.timezone, excludeLessonId],
        )
      ).rows[0];
      if ((dayCountRow?.lesson_count ?? 0) >= profile.max_lessons_per_day) {
        throw new AppError(409, 'DAILY_LESSON_LIMIT_REACHED');
      }
    }

    const externalBusy = await tx.query(
      `SELECT 1
       FROM teacher_external_busy_blocks eb
       WHERE eb.teacher_id = $1
         AND tstzrange(eb.starts_at, eb.ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
       LIMIT 1`,
      [teacherId, start, end],
    );
    if (externalBusy.rowCount) {
      throw new AppError(409, 'SLOT_CONFLICT');
    }
  }
  async teacherDefaultMeetingUrl(tx: SqlClient, teacherId: string): Promise<string | null> {
    return (
      (
        await tx.query<{ default_meeting_url: string | null }>(
          'SELECT default_meeting_url FROM teacher_profiles WHERE user_id=$1',
          [teacherId],
        )
      ).rows[0]?.default_meeting_url ?? null
    );
  }
  async create(
    tx: SqlClient,
    enrollmentId: string,
    availabilityId: string,
    start: Date,
    lessonKind: LessonKind = 'regular',
    meetingUrl: string | null = null,
    durationMinutes = 60,
  ): Promise<Lesson> {
    const id = randomUUID();
    await tx.query(
      'INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,lesson_kind,meeting_url,duration_minutes) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id, enrollmentId, availabilityId, start, lessonKind, meetingUrl, durationMinutes],
    );
    return this.projection(tx, id);
  }
  async cancel(
    tx: SqlClient,
    row: Lesson,
    reason: string,
    kind: 'release' | 'consume',
    now: Date,
    cancelledBy: string | null = null,
  ): Promise<Lesson> {
    await tx.query(
      `UPDATE lessons SET status='cancelled',cancellation_policy=$2,cancellation_reason=$3,cancelled_at=$4,cancelled_by=$5,version=version+1 WHERE id=$1`,
      [row.id, kind === 'release' ? 'refundable' : 'late', reason, now, cancelledBy],
    );
    return this.projection(tx, row.id);
  }
  async complete(
    tx: SqlClient,
    row: Lesson,
    attendance: 'attended' | 'no_show',
    now: Date,
  ): Promise<Lesson> {
    await tx.query(`UPDATE lessons SET status=$2,ended_at=$3,version=version+1 WHERE id=$1`, [
      row.id,
      attendance === 'attended' ? 'completed' : 'no_show',
      now,
    ]);
    return this.projection(tx, row.id);
  }
  async markTeacherNoShow(tx: SqlClient, row: Lesson, now: Date): Promise<Lesson> {
    await tx.query(
      `UPDATE lessons SET status='teacher_no_show',ended_at=COALESCE(ended_at,$2),version=version+1 WHERE id=$1`,
      [row.id, now],
    );
    return this.projection(tx, row.id);
  }
  async cancelRefundableByDispute(
    tx: SqlClient,
    row: Lesson,
    reason: string,
    now: Date,
    actorId: string,
  ): Promise<Lesson> {
    await tx.query(
      `UPDATE lessons
       SET status='cancelled',
           cancellation_policy='refundable',
           cancellation_reason=$2,
           cancelled_at=$3,
           cancelled_by=$4,
           ended_at=NULL,
           version=version+1
       WHERE id=$1`,
      [row.id, reason, now, actorId],
    );
    return this.projection(tx, row.id);
  }
  async meeting(tx: SqlClient, row: Lesson, url: string): Promise<Lesson> {
    await tx.query(`UPDATE lessons SET meeting_url=$2,version=version+1 WHERE id=$1`, [
      row.id,
      url,
    ]);
    return this.projection(tx, row.id);
  }
  async lessonParticipants(
    tx: SqlClient,
    lessonId: string,
  ): Promise<{
    teacherName: string;
    teacherEmail: string;
    studentName: string;
    studentEmail: string;
    courseTitle: string | null;
  }> {
    return required(
      (
        await tx.query<{
          teacherName: string;
          teacherEmail: string;
          studentName: string;
          studentEmail: string;
          courseTitle: string | null;
        }>(
          `SELECT t.display_name AS "teacherName",
                  t.email AS "teacherEmail",
                  s.display_name AS "studentName",
                  s.email AS "studentEmail",
                  e.course_title_snapshot AS "courseTitle"
           FROM lesson_details l
           JOIN enrollments e ON e.id = l.enrollment_id
           JOIN users t ON t.id = l.teacher_id
           JOIN users s ON s.id = l.student_id
           WHERE l.id = $1`,
          [lessonId],
        )
      ).rows[0],
    );
  }
  async providerEventId(tx: SqlClient, lessonId: string): Promise<string | null> {
    return (
      (
        await tx.query<{ meeting_provider_event_id: string | null }>(
          'SELECT meeting_provider_event_id FROM lessons WHERE id=$1',
          [lessonId],
        )
      ).rows[0]?.meeting_provider_event_id ?? null
    );
  }
  async attachProvisionedMeeting(
    tx: SqlClient,
    lessonId: string,
    meetingUrl: string,
    providerEventId: string | null,
  ): Promise<Lesson> {
    await tx.query(
      `UPDATE lessons
       SET meeting_url=$2, meeting_provider_event_id=$3
       WHERE id=$1 AND status='scheduled'`,
      [lessonId, meetingUrl, providerEventId],
    );
    return this.projection(tx, lessonId);
  }
  async teacherBufferMinutes(tx: SqlClient, teacherId: string): Promise<number> {
    return (
      (
        await tx.query<{ buffer_minutes: number }>(
          'SELECT buffer_minutes FROM teacher_profiles WHERE user_id=$1',
          [teacherId],
        )
      ).rows[0]?.buffer_minutes ?? 0
    );
  }
  async isBookableTeacher(
    tx: SqlClient,
    teacherId: string,
    options: {
      enrollmentMentorId?: string | null;
      studentId?: string | null;
      isAdmin?: boolean;
    } = {},
  ): Promise<boolean> {
    const res = await tx.query<{
      profile_review_status: string;
      is_listed_publicly: boolean;
      is_student_mentor: boolean;
    }>(
      `SELECT p.profile_review_status,
              p.is_listed_publicly,
              ($2::uuid IS NOT NULL AND EXISTS (
                SELECT 1 FROM enrollments e
                WHERE e.student_id = $2
                  AND e.mentor_id = u.id
                  AND e.status IN ('active', 'paused')
              )) AS is_student_mentor
       FROM users u
       JOIN user_roles r ON r.user_id = u.id AND r.role = 'teacher'
       JOIN teacher_profiles p ON p.user_id = u.id
       WHERE u.id = $1 AND u.status = 'active'`,
      [teacherId, options.studentId ?? null],
    );
    const row = res.rows[0];
    if (!row) return false;
    if (row.profile_review_status !== 'approved') return false;
    if (options.isAdmin) return true;
    if (row.is_listed_publicly) return true;
    if (options.enrollmentMentorId && options.enrollmentMentorId === teacherId) return true;
    return row.is_student_mentor;
  }
  async activeUserWithRole(tx: SqlClient, id: string, role: Role): Promise<boolean> {
    return (
      (
        await tx.query(
          `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.id=$1 AND u.status='active' AND r.role=$2`,
          [id, role],
        )
      ).rowCount === 1
    );
  }
  async reference(
    tx: SqlClient,
    actor: Actor,
    id: string,
    permission: 'read' | 'teach' | 'manage' = 'read',
  ): Promise<{ enrollment_id: string; availability_id: string }> {
    return required(
      (
        await tx.query<{ enrollment_id: string; availability_id: string }>(
          `SELECT enrollment_id,availability_id FROM lesson_details
           WHERE id=$1 AND (
             ($2 AND $6<>'teach')
             OR ($4 AND teacher_id=$3 AND student_id<>$3)
             OR ($5 AND student_id=$3)
           )`,
          [
            id,
            isAdminWithPermission(actor, 'scheduling.manage'),
            actor.id,
            actor.roles.includes('teacher'),
            permission === 'read' && actor.roles.includes('student'),
            permission,
          ],
        )
      ).rows[0],
    );
  }
}
