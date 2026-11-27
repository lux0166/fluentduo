import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { SqlClient } from '../../shared/database/database';
import { isAdminWithPermission } from '../../shared/authorization/actor';
import type { Actor, Role } from '../../shared/authorization/actor';
import { required } from '../../shared/errors/app-error';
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
  ): Promise<Lesson> {
    const id = randomUUID();
    await tx.query(
      'INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,lesson_kind,meeting_url) VALUES($1,$2,$3,$4,$5,$6)',
      [id, enrollmentId, availabilityId, start, lessonKind, meetingUrl],
    );
    return this.projection(tx, id);
  }
  async cancel(
    tx: SqlClient,
    row: Lesson,
    reason: string,
    kind: 'release' | 'consume',
    now: Date,
  ): Promise<Lesson> {
    await tx.query(
      `UPDATE lessons SET status='cancelled',cancellation_policy=$2,cancellation_reason=$3,cancelled_at=$4,version=version+1 WHERE id=$1`,
      [row.id, kind === 'release' ? 'refundable' : 'late', reason, now],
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
  async meeting(tx: SqlClient, row: Lesson, url: string): Promise<Lesson> {
    await tx.query(`UPDATE lessons SET meeting_url=$2,version=version+1 WHERE id=$1`, [
      row.id,
      url,
    ]);
    return this.projection(tx, row.id);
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
