import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { required } from '../../shared/errors/app-error';
import { LESSON_COLUMNS } from './scheduling.public';
import type { Lesson } from './scheduling.public';

@Injectable()
export class LessonRepository {
  async create(
    tx: SqlClient,
    enrollmentId: string,
    studentId: string,
    teacherId: string,
    availabilityId: string,
    start: Date,
    end: Date,
  ): Promise<Lesson> {
    return required(
      (
        await tx.query<Lesson>(
          `INSERT INTO lessons(id,enrollment_id,student_id,teacher_id,availability_id,starts_at,ends_at) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${LESSON_COLUMNS}`,
          [randomUUID(), enrollmentId, studentId, teacherId, availabilityId, start, end],
        )
      ).rows[0],
    );
  }
  async cancel(
    tx: SqlClient,
    row: Lesson,
    reason: string,
    kind: 'release' | 'consume',
    now: Date,
  ): Promise<Lesson> {
    return required(
      (
        await tx.query<Lesson>(
          `UPDATE lessons SET status='cancelled',cancellation_policy=$2,cancellation_reason=$3,cancelled_at=$4,version=version+1 WHERE id=$1 RETURNING ${LESSON_COLUMNS}`,
          [row.id, kind === 'release' ? 'refundable' : 'late', reason, now],
        )
      ).rows[0],
    );
  }
  async complete(
    tx: SqlClient,
    row: Lesson,
    attendance: 'attended' | 'no_show',
    now: Date,
  ): Promise<Lesson> {
    return required(
      (
        await tx.query<Lesson>(
          `UPDATE lessons SET status=$2,ended_at=$3,version=version+1 WHERE id=$1 RETURNING ${LESSON_COLUMNS}`,
          [row.id, attendance === 'attended' ? 'completed' : 'no_show', now],
        )
      ).rows[0],
    );
  }
  async meeting(tx: SqlClient, row: Lesson, url: string): Promise<Lesson> {
    return required(
      (
        await tx.query<Lesson>(
          `UPDATE lessons SET meeting_url=$2,version=version+1 WHERE id=$1 RETURNING ${LESSON_COLUMNS}`,
          [row.id, url],
        )
      ).rows[0],
    );
  }
  async activeTeacher(tx: SqlClient, id: string): Promise<boolean> {
    return (
      (await tx.query(`SELECT id FROM users WHERE id=$1 AND status='active'`, [id])).rowCount === 1
    );
  }
  async reference(
    tx: SqlClient,
    actor: Actor,
    id: string,
  ): Promise<{ enrollment_id: string; availability_id: string }> {
    return required(
      (
        await tx.query<{ enrollment_id: string; availability_id: string }>(
          `SELECT enrollment_id,availability_id FROM lessons WHERE id=$1 AND ($2 OR teacher_id=$3 OR student_id=$3)`,
          [id, actor.roles.includes('admin'), actor.id],
        )
      ).rows[0],
    );
  }
}
