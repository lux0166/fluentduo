import type { SqlClient } from '../../shared/database/database';
import type { Actor, Role } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission, isAdminWithPermission } from '../../shared/authorization/actor';
import { AppError, required } from '../../shared/errors/app-error';
import type { OnboardingPolicy, OnboardingStatus } from './onboarding.policy';

export type { LessonKind, OnboardingPolicy, OnboardingStatus } from './onboarding.policy';
export {
  canBookRegularLesson,
  checkOnboardingBooking,
  deriveOnboardingStatus,
} from './onboarding.policy';

export interface Enrollment {
  id: string;
  student_id: string;
  mentor_id: string;
  course_id: string;
  course_title_snapshot: string;
  package_units_snapshot: number;
  agreed_price_vnd: number;
  onboarding_policy_snapshot: OnboardingPolicy;
  onboarding_status: OnboardingStatus;
  status: 'active' | 'paused' | 'closed';
  version: number;
  created_at: Date;
}
export const ENROLLMENT_COLUMNS =
  'e.id,e.student_id,e.mentor_id,e.course_id,e.course_title_snapshot,e.package_units_snapshot,e.agreed_price_vnd,e.onboarding_policy_snapshot,e.status,e.version,e.created_at';
export const ONBOARDING_STATUS_SQL = `CASE
  WHEN e.onboarding_policy_snapshot='flexible' THEN 'not_applicable'
  WHEN (
    EXISTS(
      SELECT 1 FROM assessment_details a
      WHERE a.enrollment_id=e.id AND a.status='published'
        AND NOT EXISTS(SELECT 1 FROM assessment_details r WHERE r.supersedes_id=a.id AND r.status='published')
    ) AND EXISTS(
      SELECT 1 FROM learning_plans p
      WHERE p.enrollment_id=e.id AND p.status='published'
    )
  ) OR (
    EXISTS(
      SELECT 1 FROM enrollment_requests er
      WHERE er.enrollment_id=e.id
        AND er.request_kind IN ('trial', 'standard', 'upgrade')
    ) AND (
      EXISTS(
        SELECT 1 FROM first_conversation_assessments fca
        WHERE fca.student_id=e.student_id AND fca.evidence_revision > 0
      )
      OR EXISTS(
        SELECT 1 FROM curriculum_frameworks cf
        WHERE cf.student_id=e.student_id
          AND cf.status <> 'superseded'
          AND cf.source_assessment_id IS NOT NULL
      )
    )
  ) THEN 'ready'
  WHEN EXISTS(
    SELECT 1 FROM lessons l
    WHERE l.enrollment_id=e.id AND l.status IN ('scheduled','completed')
  ) THEN 'awaiting_plan'
  ELSE 'awaiting_diagnostic'
END`;

export async function lockEnrollmentWithoutRoleCheck(
  sql: SqlClient,
  enrollmentId: string,
): Promise<Enrollment> {
  // Acquire the enrollment row lock before reading onboarding facts so READ COMMITTED sees
  // any lessons, assessments, or plans committed by a concurrent writer before releasing the lock.
  required(
    (
      await sql.query<{ id: string }>('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE', [
        enrollmentId,
      ])
    ).rows[0],
  );
  return required(
    (
      await sql.query<Enrollment>(
        `SELECT ${ENROLLMENT_COLUMNS}, (${ONBOARDING_STATUS_SQL}) AS onboarding_status FROM enrollments e WHERE e.id=$1`,
        [enrollmentId],
      )
    ).rows[0],
  );
}

export async function enrollmentFor(
  sql: SqlClient,
  actor: Actor,
  enrollmentId: string,
  permission: 'read' | 'academics_read' | 'mentor' | 'billing' | 'book' = 'read',
  lock = false,
): Promise<Enrollment> {
  const enrollment = lock
    ? await lockEnrollmentWithoutRoleCheck(sql, enrollmentId)
    : required(
        (
          await sql.query<Enrollment>(
            `SELECT ${ENROLLMENT_COLUMNS}, (${ONBOARDING_STATUS_SQL}) AS onboarding_status FROM enrollments e WHERE e.id=$1`,
            [enrollmentId],
          )
        ).rows[0],
      );
  const student = actor.roles.includes('student') && actor.id === enrollment.student_id;
  const mentor =
    actor.roles.includes('teacher') &&
    actor.id === enrollment.mentor_id &&
    actor.id !== enrollment.student_id;
  const canAdminRead = isAdminWithAnyPermission(
    actor,
    'academics.view',
    'academics.manage',
    'billing.view',
    'billing.manage',
    'billing.refunds.approve',
    'scheduling.view',
    'scheduling.manage',
  );
  const canAdminAcademicsRead = isAdminWithAnyPermission(
    actor,
    'academics.view',
    'academics.manage',
  );
  const canAdminBilling = isAdminWithAnyPermission(
    actor,
    'billing.view',
    'billing.manage',
    'billing.refunds.approve',
  );
  const canAdminBook = isAdminWithPermission(actor, 'scheduling.manage');
  const allowed =
    permission === 'mentor'
      ? mentor
      : permission === 'read'
        ? canAdminRead || student || mentor
        : permission === 'academics_read'
          ? canAdminAcademicsRead || student || mentor
          : permission === 'billing'
            ? canAdminBilling || student
            : canAdminBook || student || mentor;
  if (!allowed) throw new AppError(404, 'NOT_FOUND');
  return enrollment;
}

export interface EnrollmentViewerAccess {
  enrollmentId: string;
  studentId: string;
  mentorId: string;
  role: 'admin' | 'student' | 'mentor' | 'lesson_teacher';
  canSeeDrafts: boolean;
}

/**
 * Shared RBAC resolver for student-progress / visibility endpoints accessed by:
 * - the student owner (`role='student'`, `canSeeDrafts=false`),
 * - the enrollment's assigned mentor (`role='mentor'`, `canSeeDrafts=true`),
 * - an assigned / substitute lesson teacher (`role='lesson_teacher'`, `canSeeDrafts=true`),
 * - or an admin with `academics.view` / `academics.manage` (`role='admin'`, `canSeeDrafts=true`).
 * Unrelated teachers are strictly rejected with 403 FORBIDDEN; unrelated students receive 404 NOT_FOUND.
 */
export async function resolveEnrollmentViewerAccess(
  sql: SqlClient,
  actor: Actor,
  enrollmentId: string,
  options: { allowLessonTeacher?: boolean; teacherForbiddenStatus?: 403 | 404 } = {},
): Promise<EnrollmentViewerAccess> {
  const isAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
  const isTeacher = actor.roles.includes('teacher');
  const isStudent = actor.roles.includes('student');
  if (!isAdmin && !isTeacher && !isStudent) {
    throw new AppError(403, 'FORBIDDEN');
  }

  const allowLessonTeacher = options.allowLessonTeacher !== false;
  const row = (
    await sql.query<{
      id: string;
      student_id: string;
      mentor_id: string;
      has_teacher_lesson?: boolean;
    }>(
      `SELECT e.id,
              e.student_id,
              e.mentor_id,
              CASE
                WHEN $3::boolean THEN EXISTS(
                  SELECT 1
                  FROM lesson_details l
                  WHERE l.enrollment_id = e.id
                    AND l.teacher_id = $2
                    AND l.status <> 'cancelled'
                )
                ELSE FALSE
              END AS has_teacher_lesson
       FROM enrollments e
       WHERE e.id = $1`,
      [enrollmentId, actor.id, isTeacher && allowLessonTeacher],
    )
  ).rows[0];

  if (!row) {
    throw new AppError(404, 'NOT_FOUND');
  }

  if (isAdmin) {
    return {
      enrollmentId: row.id,
      studentId: row.student_id,
      mentorId: row.mentor_id,
      role: 'admin',
      canSeeDrafts: true,
    };
  }
  if (isStudent && actor.id === row.student_id) {
    return {
      enrollmentId: row.id,
      studentId: row.student_id,
      mentorId: row.mentor_id,
      role: 'student',
      canSeeDrafts: false,
    };
  }
  if (isTeacher && actor.id !== row.student_id) {
    if (actor.id === row.mentor_id) {
      return {
        enrollmentId: row.id,
        studentId: row.student_id,
        mentorId: row.mentor_id,
        role: 'mentor',
        canSeeDrafts: true,
      };
    }
    if (allowLessonTeacher && Boolean(row.has_teacher_lesson)) {
      return {
        enrollmentId: row.id,
        studentId: row.student_id,
        mentorId: row.mentor_id,
        role: 'lesson_teacher',
        canSeeDrafts: true,
      };
    }
    const status = options.teacherForbiddenStatus ?? 403;
    throw new AppError(status, status === 404 ? 'NOT_FOUND' : 'FORBIDDEN');
  }

  throw new AppError(404, 'NOT_FOUND');
}

export async function createRoleProfiles(
  tx: SqlClient,
  userId: string,
  roles: Role[],
): Promise<void> {
  if (roles.includes('student'))
    await tx.query(
      'INSERT INTO student_profiles(user_id) VALUES($1) ON CONFLICT (user_id) DO NOTHING',
      [userId],
    );
  if (roles.includes('teacher'))
    await tx.query(
      'INSERT INTO teacher_profiles(user_id) VALUES($1) ON CONFLICT (user_id) DO NOTHING',
      [userId],
    );
}

export {
  applyContentFitCalibration,
  onLessonCompletedProgressSync,
  onSubmissionReviewedProgressSync,
  type ContentFitCalibrationInput,
  type ContentFitCalibrationResult,
  type LessonCompletedProgressSyncInput,
  type LessonCompletedProgressSyncResult,
  type SubmissionReviewedProgressSyncInput,
  type SubmissionReviewedProgressSyncResult,
} from '../pce/pce.public';
