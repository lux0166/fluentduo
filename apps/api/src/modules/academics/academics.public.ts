import type { SqlClient } from '../../shared/database/database';
import type { Actor, Role } from '../../shared/authorization/actor';
import { isAdmin } from '../../shared/authorization/actor';
import { AppError, required } from '../../shared/errors/app-error';

export interface Enrollment {
  id: string;
  student_id: string;
  mentor_id: string;
  course_id: string;
  course_title_snapshot: string;
  package_units_snapshot: number;
  agreed_price_vnd: number;
  status: 'active' | 'paused' | 'closed';
  version: number;
  created_at: Date;
}
export const ENROLLMENT_COLUMNS =
  'id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd,status,version,created_at';

export async function enrollmentFor(
  sql: SqlClient,
  actor: Actor,
  enrollmentId: string,
  permission: 'read' | 'mentor' | 'billing' | 'book' = 'read',
  lock = false,
): Promise<Enrollment> {
  const enrollment = required(
    (
      await sql.query<Enrollment>(
        `SELECT ${ENROLLMENT_COLUMNS} FROM enrollments WHERE id=$1${lock ? ' FOR UPDATE' : ''}`,
        [enrollmentId],
      )
    ).rows[0],
  );
  const student = actor.roles.includes('student') && actor.id === enrollment.student_id;
  const mentor = actor.roles.includes('teacher') && actor.id === enrollment.mentor_id;
  const allowed =
    permission === 'mentor'
      ? mentor
      : permission === 'read'
        ? isAdmin(actor) || student || mentor
        : isAdmin(actor) || student;
  if (!allowed) throw new AppError(404, 'NOT_FOUND');
  return enrollment;
}

// Caller must first authorize the resource (for example an owned lesson).
// This does not grant enrollment read permission to a non-mentor lesson teacher.
export async function lockAuthorizedEnrollment(
  sql: SqlClient,
  enrollmentId: string,
): Promise<void> {
  required(
    (await sql.query('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE', [enrollmentId])).rows[0],
  );
}

// A capability check for a separately authorized resource; does not grant enrollment read access.
export async function isCurrentMentor(
  sql: SqlClient,
  actor: Actor,
  enrollmentId: string,
): Promise<boolean> {
  if (!actor.roles.includes('teacher')) return false;
  return (
    (
      await sql.query('SELECT id FROM enrollments WHERE id=$1 AND mentor_id=$2', [
        enrollmentId,
        actor.id,
      ])
    ).rowCount === 1
  );
}

export async function createRoleProfiles(
  tx: SqlClient,
  userId: string,
  roles: Role[],
): Promise<void> {
  if (roles.includes('student'))
    await tx.query('INSERT INTO student_profiles(user_id) VALUES($1)', [userId]);
  if (roles.includes('teacher'))
    await tx.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [userId]);
}
