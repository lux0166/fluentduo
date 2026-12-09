import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DatabaseError } from 'pg';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission, isAdminWithPermission } from '../../shared/authorization/actor';
import { AppError, required } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import { isValidIanaTimezone } from './scheduling.policy';

export interface Availability {
  id: string;
  teacher_id: string;
  starts_at: Date;
  ends_at: Date;
  version: number;
}
type AvailabilityRead = Omit<Availability, 'starts_at' | 'ends_at'> & {
  starts_at: string;
  ends_at: string;
};
const COLUMNS = 'id,teacher_id,starts_at,ends_at,version';
const READ_COLUMNS = `id,teacher_id,to_char(starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS starts_at,to_char(ends_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ends_at,version`;
@Injectable()
export class AvailabilityRepository {
  async find(sql: SqlClient, id: string) {
    return (
      (
        await sql.query<AvailabilityRead>(
          `SELECT ${READ_COLUMNS} FROM teacher_availabilities WHERE id=$1 AND deleted_at IS NULL`,
          [id],
        )
      ).rows[0] ?? null
    );
  }
  async list(
    sql: SqlClient,
    teacherId: string | null,
    from: Date,
    to: Date,
    limit: number,
    after: { id: string; created_at: string } | null,
  ) {
    return (
      await sql.query<AvailabilityRead>(
        `SELECT ${READ_COLUMNS} FROM teacher_availabilities WHERE deleted_at IS NULL AND ($1::uuid IS NULL OR teacher_id=$1) AND starts_at<$3 AND ends_at>$2 AND ($4::timestamptz IS NULL OR (starts_at,id)<($4::timestamptz,$5::uuid)) ORDER BY starts_at DESC,id DESC LIMIT $6`,
        [teacherId, from, to, after?.created_at ?? null, after?.id ?? null, limit],
      )
    ).rows;
  }
  async lock(sql: SqlClient, id: string, includeDeleted = false): Promise<Availability> {
    return required(
      (
        await sql.query<Availability>(
          `SELECT ${COLUMNS} FROM teacher_availabilities WHERE id=$1${includeDeleted ? '' : ' AND deleted_at IS NULL'} FOR UPDATE`,
          [id],
        )
      ).rows[0],
    );
  }
  async create(tx: SqlClient, actor: Actor, teacherId: string, start: Date, end: Date) {
    const teacher = await tx.query(
      `SELECT p.user_id FROM teacher_profiles p JOIN users u ON p.user_id=u.id WHERE p.user_id=$1 AND u.status='active' AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='teacher')`,
      [teacherId],
    );
    if (!teacher.rowCount) throw new AppError(404, 'NOT_FOUND');
    const row = required(
      (
        await tx.query<Availability>(
          `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4) RETURNING ${COLUMNS}`,
          [randomUUID(), teacherId, start, end],
        )
      ).rows[0],
    );
    await appendAudit(tx, actor, 'availability.created', 'availability', row.id);
    return row;
  }
  assertOwner(
    actor: Actor,
    row: Pick<Availability, 'teacher_id'>,
    mode: 'read' | 'manage' = 'manage',
  ): void {
    const allowedAdmin =
      mode === 'read'
        ? isAdminWithAnyPermission(actor, 'scheduling.view', 'scheduling.manage')
        : isAdminWithPermission(actor, 'scheduling.manage');
    if (!allowedAdmin && !(actor.roles.includes('teacher') && actor.id === row.teacher_id))
      throw new AppError(404, 'NOT_FOUND');
  }
  async patch(tx: SqlClient, actor: Actor, row: Availability, start: Date, end: Date) {
    const conflict = await tx.query(
      `SELECT id FROM lesson_details WHERE availability_id=$1 AND status<>'cancelled' AND (starts_at<$2 OR ends_at>$3) LIMIT 1`,
      [row.id, start, end],
    );
    if (conflict.rowCount) throw new AppError(409, 'CONTAINS_LESSONS');
    const updated = required(
      (
        await tx.query<Availability>(
          `UPDATE teacher_availabilities SET starts_at=$2,ends_at=$3,version=version+1 WHERE id=$1 RETURNING ${COLUMNS}`,
          [row.id, start, end],
        )
      ).rows[0],
    );
    await appendAudit(tx, actor, 'availability.updated', 'availability', row.id);
    return updated;
  }
  async remove(tx: SqlClient, actor: Actor, row: Availability) {
    if (
      (
        await tx.query(
          `SELECT id FROM lessons WHERE availability_id=$1 AND status<>'cancelled' LIMIT 1`,
          [row.id],
        )
      ).rowCount
    )
      throw new AppError(409, 'CONTAINS_LESSONS');
    const hasHistorical = (
      await tx.query('SELECT id FROM lessons WHERE availability_id=$1 LIMIT 1', [row.id])
    ).rowCount;
    if (hasHistorical) {
      await tx.query(
        'UPDATE teacher_availabilities SET deleted_at = now(), version = version + 1 WHERE id=$1',
        [row.id],
      );
    } else {
      await tx.query('DELETE FROM teacher_availabilities WHERE id=$1', [row.id]);
    }
    await appendAudit(tx, actor, 'availability.deleted', 'availability', row.id);
  }
  async slots(
    sql: SqlClient,
    studentId: string | null,
    teacherId: string,
    from: Date,
    to: Date,
    earliest: Date,
    latest: Date,
    reschedulingLessonId: string | null,
    durationMinutes = 60,
    requireApprovedPublicOrMentor = false,
  ) {
    return (
      await sql.query<{
        availability_id: string;
        teacher_id: string;
        starts_at: Date;
        ends_at: Date;
      }>(
        `SELECT a.id AS availability_id,
                a.teacher_id,
                cand.s AS starts_at,
                cand.s + ($8::int * INTERVAL '1 minute') AS ends_at
         FROM teacher_availabilities a
         JOIN teacher_profiles tp ON tp.user_id = a.teacher_id
         JOIN users u ON u.id = a.teacher_id
         CROSS JOIN LATERAL (
           SELECT gs.s
           FROM generate_series(
             a.starts_at,
             a.ends_at - ($8::int * INTERVAL '1 minute'),
             ($8::int * INTERVAL '1 minute')
           ) AS gs(s)
           UNION
           SELECT (c.ends_at + (tp.buffer_minutes * INTERVAL '1 minute')) AS s
           FROM lesson_details c
           WHERE tp.buffer_minutes > 0
             AND c.teacher_id = $1
             AND c.status <> 'cancelled'
             AND c.id IS DISTINCT FROM $7::uuid
             AND c.ends_at + (tp.buffer_minutes * INTERVAL '1 minute') >= a.starts_at
             AND c.ends_at + (tp.buffer_minutes * INTERVAL '1 minute') + ($8::int * INTERVAL '1 minute') <= a.ends_at
         ) cand(s)
         WHERE a.teacher_id = $1
           AND a.deleted_at IS NULL
           AND ($6::uuid IS NULL OR a.teacher_id <> $6)
           AND a.ends_at > $2
           AND a.starts_at < $3
           AND cand.s >= $2
           AND cand.s + ($8::int * INTERVAL '1 minute') <= $3
           AND cand.s >= $4
           AND cand.s <= $5
           AND u.status = 'active'
           AND EXISTS (
             SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'teacher'
           )
           AND (
             NOT $9::boolean
             OR (
               tp.profile_review_status = 'approved'
               AND (
                 tp.is_listed_publicly = TRUE
                 OR (
                   $6::uuid IS NOT NULL
                   AND EXISTS (
                     SELECT 1 FROM enrollments e
                     WHERE e.student_id = $6
                       AND e.mentor_id = a.teacher_id
                       AND e.status IN ('active', 'paused')
                   )
                 )
               )
             )
           )
           AND NOT EXISTS (
             SELECT 1
             FROM lesson_details l
             WHERE l.status <> 'cancelled'
               AND (
                 (
                   l.teacher_id = $1
                   AND l.id IS DISTINCT FROM $7::uuid
                   AND tstzrange(
                     l.starts_at - (tp.buffer_minutes * INTERVAL '1 minute'),
                     l.ends_at + (tp.buffer_minutes * INTERVAL '1 minute'),
                     '[)'
                   ) && tstzrange(cand.s, cand.s + ($8::int * INTERVAL '1 minute'), '[)')
                 )
                 OR (
                   $6::uuid IS NOT NULL
                   AND l.student_id = $6
                   AND l.id IS DISTINCT FROM $7::uuid
                   AND tstzrange(l.starts_at, l.ends_at, '[)')
                       && tstzrange(cand.s, cand.s + ($8::int * INTERVAL '1 minute'), '[)')
                 )
               )
           )
           AND (
             tp.max_lessons_per_day IS NULL
             OR (
               SELECT COUNT(*)::int
               FROM lesson_details l
               WHERE l.teacher_id = $1
                 AND l.status <> 'cancelled'
                 AND l.id IS DISTINCT FROM $7::uuid
                 AND (l.starts_at AT TIME ZONE tp.timezone)::date = (cand.s AT TIME ZONE tp.timezone)::date
             ) < tp.max_lessons_per_day
           )
           AND NOT EXISTS (
             SELECT 1
             FROM teacher_external_busy_blocks eb
             WHERE eb.teacher_id = $1
               AND tstzrange(eb.starts_at, eb.ends_at, '[)')
                   && tstzrange(cand.s, cand.s + ($8::int * INTERVAL '1 minute'), '[)')
           )
         ORDER BY cand.s, a.id
         LIMIT 1000`,
        [
          teacherId,
          from,
          to,
          earliest,
          latest,
          studentId,
          reschedulingLessonId,
          durationMinutes,
          requireApprovedPublicOrMentor,
        ],
      )
    ).rows;
  }
  async teacherTimezone(sql: SqlClient, teacherId: string): Promise<string> {
    const tz = (
      await sql.query<{ timezone: string }>(
        'SELECT timezone FROM teacher_profiles WHERE user_id=$1',
        [teacherId],
      )
    ).rows[0]?.timezone;
    return tz && isValidIanaTimezone(tz) ? tz : 'Asia/Ho_Chi_Minh';
  }
  async lockActiveTeacher(sql: SqlClient, teacherId: string, lock = false): Promise<void> {
    const teacher = await sql.query(
      `SELECT p.user_id FROM teacher_profiles p JOIN users u ON p.user_id=u.id WHERE p.user_id=$1 AND u.status='active' AND EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role='teacher')${lock ? ' FOR SHARE OF p' : ''}`,
      [teacherId],
    );
    if (!teacher.rowCount) throw new AppError(404, 'NOT_FOUND');
  }
  async listOverlappingRanges(
    sql: SqlClient,
    teacherId: string,
    from: Date,
    to: Date,
  ): Promise<Array<{ starts_at: Date; ends_at: Date }>> {
    return (
      await sql.query<{ starts_at: Date; ends_at: Date }>(
        `SELECT starts_at, ends_at FROM teacher_availabilities WHERE teacher_id=$1 AND deleted_at IS NULL AND starts_at < $3 AND ends_at > $2 ORDER BY starts_at ASC, ends_at ASC`,
        [teacherId, from, to],
      )
    ).rows;
  }
  async insertBatchSlot(
    tx: SqlClient,
    teacherId: string,
    start: Date,
    end: Date,
    index: number,
  ): Promise<Availability | null> {
    if (!Number.isInteger(index) || index < 0) {
      throw new Error(`Invalid savepoint index: ${index}`);
    }
    const savepoint = `av_slot_${index}`;
    await tx.query(`SAVEPOINT ${savepoint}`);
    try {
      const row = required(
        (
          await tx.query<Availability>(
            `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4) RETURNING ${COLUMNS}`,
            [randomUUID(), teacherId, start, end],
          )
        ).rows[0],
      );
      await tx.query(`RELEASE SAVEPOINT ${savepoint}`);
      return row;
    } catch (error) {
      if (error instanceof DatabaseError && error.code === '23P01') {
        await tx.query(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        await tx.query(`RELEASE SAVEPOINT ${savepoint}`);
        return null;
      }
      throw error;
    }
  }
  async lockOverlappingForDay(
    tx: SqlClient,
    teacherId: string,
    dayStartUtc: Date,
    dayEndUtc: Date,
  ): Promise<Array<Availability & { has_lessons: boolean }>> {
    // Acquire availability row locks first, then check lessons in a separate statement
    // so concurrent bookings committed while waiting for the lock use a fresh snapshot.
    const locked = (
      await tx.query<Availability>(
        `SELECT a.id, a.teacher_id, a.starts_at, a.ends_at, a.version
         FROM teacher_availabilities a
         WHERE a.teacher_id=$1 AND a.deleted_at IS NULL AND a.starts_at < $3 AND a.ends_at > $2
         ORDER BY a.id
         FOR UPDATE`,
        [teacherId, dayStartUtc, dayEndUtc],
      )
    ).rows;
    if (!locked.length) return [];

    const bookedRows = (
      await tx.query<{ availability_id: string }>(
        `SELECT DISTINCT availability_id
         FROM lessons
         WHERE availability_id = ANY($1::uuid[])
           AND status <> 'cancelled'`,
        [locked.map((row) => row.id)],
      )
    ).rows;
    const bookedIds = new Set(bookedRows.map((row) => row.availability_id));
    return locked.map((row) => ({ ...row, has_lessons: bookedIds.has(row.id) }));
  }
  async deleteMany(tx: SqlClient, ids: readonly string[]): Promise<void> {
    if (!ids.length) return;
    const referencedRows = (
      await tx.query<{ availability_id: string }>(
        `SELECT DISTINCT availability_id
         FROM lessons
         WHERE availability_id = ANY($1::uuid[])`,
        [ids],
      )
    ).rows;
    const referencedSet = new Set(referencedRows.map((r) => r.availability_id));
    const softDeleteIds = ids.filter((id) => referencedSet.has(id));
    const hardDeleteIds = ids.filter((id) => !referencedSet.has(id));
    if (softDeleteIds.length > 0) {
      await tx.query(
        'UPDATE teacher_availabilities SET deleted_at = now(), version = version + 1 WHERE id = ANY($1::uuid[])',
        [softDeleteIds],
      );
    }
    if (hardDeleteIds.length > 0) {
      await tx.query('DELETE FROM teacher_availabilities WHERE id = ANY($1::uuid[])', [
        hardDeleteIds,
      ]);
    }
  }
  async recordException(
    tx: SqlClient,
    teacherId: string,
    input: { blockedDate: string | null; startsAt: Date; endsAt: Date; reason: string },
  ): Promise<void> {
    const existing = await tx.query(
      `SELECT 1 FROM teacher_availability_exceptions
       WHERE teacher_id = $1
         AND blocked_date IS NOT DISTINCT FROM $2::date
         AND starts_at = $3
         AND ends_at = $4
       LIMIT 1`,
      [teacherId, input.blockedDate, input.startsAt, input.endsAt],
    );
    if (existing.rowCount) return;
    await tx.query(
      `INSERT INTO teacher_availability_exceptions(id, teacher_id, blocked_date, starts_at, ends_at, reason)
       VALUES($1, $2, $3::date, $4, $5, $6)`,
      [randomUUID(), teacherId, input.blockedDate, input.startsAt, input.endsAt, input.reason],
    );
  }
  async hasExceptionOverlap(
    tx: SqlClient,
    teacherId: string,
    startsAt: Date,
    endsAt: Date,
    dateKey: string,
  ): Promise<boolean> {
    const res = await tx.query(
      `SELECT 1 FROM teacher_availability_exceptions
       WHERE teacher_id = $1
         AND (
           (blocked_date IS NOT NULL AND blocked_date = $4::date)
           OR (starts_at < $3 AND ends_at > $2)
         )
       LIMIT 1`,
      [teacherId, startsAt, endsAt, dateKey],
    );
    return (res.rowCount ?? 0) > 0;
  }
  async listBookedLessonsInRange(
    tx: SqlClient,
    teacherId: string,
    dayStartUtc: Date,
    dayEndUtc: Date,
  ): Promise<
    Array<{
      id: string;
      student_name: string;
      starts_at: Date;
      ends_at: Date;
      status: 'scheduled' | 'completed' | 'no_show' | 'teacher_no_show';
    }>
  > {
    return (
      await tx.query<{
        id: string;
        student_name: string;
        starts_at: Date;
        ends_at: Date;
        status: 'scheduled' | 'completed' | 'no_show' | 'teacher_no_show';
      }>(
        `SELECT l.id, u.display_name AS student_name, l.starts_at, l.ends_at, l.status
         FROM lesson_details l
         JOIN users u ON u.id=l.student_id
         WHERE l.teacher_id=$1
           AND l.student_id<>$1
           AND l.status<>'cancelled'
           AND l.starts_at < $3
           AND l.ends_at > $2
         ORDER BY l.starts_at ASC, l.id ASC`,
        [teacherId, dayStartUtc, dayEndUtc],
      )
    ).rows;
  }
}
