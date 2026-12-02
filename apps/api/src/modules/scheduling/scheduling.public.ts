import type { SqlClient } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission, isAdminWithPermission } from '../../shared/authorization/actor';
import { AppError, required } from '../../shared/errors/app-error';
import type { LessonKind } from '../academics/academics.public';

export interface Lesson {
  id: string;
  enrollment_id: string;
  student_id: string;
  teacher_id: string;
  availability_id: string;
  starts_at: Date;
  ends_at: Date;
  duration_minutes: number;
  status: 'scheduled' | 'completed' | 'no_show' | 'teacher_no_show' | 'cancelled';
  lesson_kind: LessonKind;
  meeting_url: string | null;
  cancellation_policy: 'refundable' | 'late' | null;
  cancellation_reason: string | null;
  cancelled_at: Date | null;
  ended_at: Date | null;
  version: number;
  created_at: Date;
  rescheduled_from_id: string | null;
  reschedule_count: number;
  series_id: string | null;
}
export const LESSON_COLUMNS =
  'id,enrollment_id,student_id,teacher_id,availability_id,starts_at,ends_at,duration_minutes,status,lesson_kind,meeting_url,cancellation_policy,cancellation_reason,cancelled_at,ended_at,version,created_at,rescheduled_from_id,reschedule_count,series_id';

export function canTeachLesson(actor: Actor, lesson: Pick<Lesson, 'teacher_id' | 'student_id'>) {
  return (
    actor.roles.includes('teacher') &&
    lesson.teacher_id === actor.id &&
    lesson.student_id !== actor.id
  );
}

export function canManageLesson(actor: Actor, lesson: Pick<Lesson, 'teacher_id' | 'student_id'>) {
  return isAdminWithPermission(actor, 'scheduling.manage') || canTeachLesson(actor, lesson);
}
// Caller must authorize the enrollment first. This checks association without granting meeting-link access.
export async function lessonInEnrollment(
  sql: SqlClient,
  enrollmentId: string,
  lessonId: string,
): Promise<Pick<Lesson, 'id' | 'enrollment_id' | 'teacher_id' | 'student_id' | 'status'>> {
  return required(
    (
      await sql.query<
        Pick<Lesson, 'id' | 'enrollment_id' | 'teacher_id' | 'student_id' | 'status'>
      >(
        'SELECT id,enrollment_id,teacher_id,student_id,status FROM lesson_details WHERE id=$1 AND enrollment_id=$2',
        [lessonId, enrollmentId],
      )
    ).rows[0],
  );
}
export async function lessonFor(
  sql: SqlClient,
  actor: Actor,
  lessonId: string,
  permission: 'read' | 'teach' | 'manage' = 'read',
  lock = false,
): Promise<Lesson> {
  if (lock) await sql.query('SELECT id FROM lessons WHERE id=$1 FOR UPDATE', [lessonId]);
  const row = required(
    (
      await sql.query<Lesson>(`SELECT ${LESSON_COLUMNS} FROM lesson_details WHERE id=$1`, [
        lessonId,
      ])
    ).rows[0],
  );
  const teacher =
    actor.roles.includes('teacher') &&
    row.teacher_id === actor.id &&
    (permission === 'read' || row.student_id !== actor.id);
  const student = actor.roles.includes('student') && row.student_id === actor.id;
  const canAdminRead = isAdminWithAnyPermission(
    actor,
    'scheduling.view',
    'scheduling.manage',
    'academics.view',
    'academics.manage',
    'quality.view',
  );
  const canAdminManage = isAdminWithPermission(actor, 'scheduling.manage');
  const mentor =
    permission === 'read' &&
    !teacher &&
    !student &&
    !canAdminRead &&
    actor.roles.includes('teacher') &&
    row.student_id !== actor.id &&
    (
      await sql.query(
        'SELECT id FROM enrollments WHERE id=$1 AND mentor_id=$2 AND student_id<>$2',
        [row.enrollment_id, actor.id],
      )
    ).rowCount === 1;
  const allowed =
    permission === 'teach'
      ? teacher
      : permission === 'manage'
        ? teacher || canAdminManage
        : teacher || student || canAdminRead || mentor;
  if (!allowed) throw new AppError(404, 'NOT_FOUND');
  return mentor && !teacher && !student && !canAdminRead ? { ...row, meeting_url: null } : row;
}
