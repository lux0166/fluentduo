import type { SqlClient } from '../../shared/database/database';
import { AppError } from '../../shared/errors/app-error';
import type { Enrollment } from './academics.public';
import type { AvailabilityRepository } from '../scheduling/availability.repository';
import {
  bookingWindow,
  MINUTE_MS,
  type SchedulingPolicyConfig,
} from '../scheduling/scheduling.policy';

export async function firstPurchaseBooking(sql: SqlClient, enrollmentId: string) {
  const result = await sql.query<{ mentor_required: boolean; paid: boolean }>(
    `SELECT NOT EXISTS (SELECT 1 FROM lessons l WHERE l.enrollment_id=r.enrollment_id AND l.status='completed') AS mentor_required,
       EXISTS (SELECT 1 FROM payment_records p WHERE p.enrollment_id=r.enrollment_id AND p.status='confirmed' AND p.credit_units>0) AS paid
     FROM enrollment_requests r WHERE r.enrollment_id=$1 AND r.status='approved'`,
    [enrollmentId],
  );
  return result.rows[0];
}

export async function requireFirstPurchasePayment(sql: SqlClient, enrollmentId: string) {
  const purchase = await firstPurchaseBooking(sql, enrollmentId);
  if (purchase?.paid === false) throw new AppError(409, 'FIRST_PURCHASE_PAYMENT_REQUIRED');
}

export function checkFirstPurchaseBooking(
  purchase: Awaited<ReturnType<typeof firstPurchaseBooking>>,
  enrollment: Enrollment,
  teacherId: string,
  meetingUrl: string | null,
  autoProvisionMeeting = false,
) {
  if (!purchase?.mentor_required) return;
  if (teacherId !== enrollment.mentor_id) throw new AppError(409, 'FIRST_LESSON_REQUIRES_MENTOR');
  if (!purchase.paid) throw new AppError(409, 'INSUFFICIENT_CREDITS');
  if (!meetingUrl && !autoProvisionMeeting)
    throw new AppError(409, 'FIRST_LESSON_MEETING_REQUIRED');
}

export async function requireFirstPurchaseTeacher(
  sql: SqlClient,
  teacherId: string,
  lock = false,
  autoProvisionMeeting = false,
  options?: { requirePublicOrExistingMentorForStudentId?: string | undefined },
) {
  const teacher = (
    await sql.query<{ default_meeting_url: string | null; is_listed_publicly?: boolean }>(
      `SELECT p.default_meeting_url, p.is_listed_publicly FROM users u JOIN teacher_profiles p ON p.user_id=u.id WHERE u.id=$1
     AND u.status='active' AND p.profile_review_status='approved' AND EXISTS (SELECT 1 FROM user_roles WHERE user_id=u.id AND role='teacher')
     ${lock ? 'FOR SHARE OF p' : ''}`,
      [teacherId],
    )
  ).rows[0];
  if (!teacher) throw new AppError(409, 'TEACHER_UNAVAILABLE');
  if (!teacher.default_meeting_url && !autoProvisionMeeting) {
    throw new AppError(409, 'FIRST_LESSON_MEETING_REQUIRED');
  }
  const studentId = options?.requirePublicOrExistingMentorForStudentId;
  if (studentId && teacher.is_listed_publicly === false) {
    const existingMentor = await sql.query(
      `SELECT 1 FROM enrollments
       WHERE student_id = $1 AND mentor_id = $2 AND status IN ('active', 'paused')
       LIMIT 1`,
      [studentId, teacherId],
    );
    if (!existingMentor.rowCount) {
      throw new AppError(409, 'TEACHER_UNAVAILABLE');
    }
  }
}

export async function requireFirstPurchaseSlots(
  sql: SqlClient,
  availability: AvailabilityRepository,
  studentId: string,
  teacherId: string,
  now: Date,
  durationMinutes = 60,
  policyConfig?: SchedulingPolicyConfig,
  requireApprovedPublicOrMentor = false,
) {
  const { earliest, latest } = bookingWindow(now, policyConfig);
  const slots = await availability.slots(
    sql,
    studentId,
    teacherId,
    earliest,
    new Date(latest.getTime() + durationMinutes * MINUTE_MS),
    earliest,
    latest,
    null,
    durationMinutes,
    requireApprovedPublicOrMentor,
  );
  if (!slots.length) throw new AppError(409, 'ENROLLMENT_NO_TEACHER_SLOTS');
}

export async function checkFirstPurchaseOrder(
  sql: SqlClient,
  availability: AvailabilityRepository,
  enrollment: Enrollment,
  now: Date,
  purchase: Awaited<ReturnType<typeof firstPurchaseBooking>>,
  creating = false,
  autoProvisionMeeting = false,
  policyConfig?: SchedulingPolicyConfig,
) {
  if (!purchase || purchase.paid) return false;
  if (enrollment.status !== 'active') throw new AppError(409, 'INVALID_STATE');
  if (creating) await checkFirstPurchaseSelectionChange(sql, enrollment.id, now);
  await requireFirstPurchaseTeacher(sql, enrollment.mentor_id, creating, autoProvisionMeeting);
  const courseDuration =
    (
      await sql.query<{ lesson_duration_minutes: number }>(
        'SELECT lesson_duration_minutes FROM courses WHERE id=$1',
        [enrollment.course_id],
      )
    ).rows[0]?.lesson_duration_minutes ?? 60;
  await requireFirstPurchaseSlots(
    sql,
    availability,
    enrollment.student_id,
    enrollment.mentor_id,
    now,
    courseDuration,
    policyConfig,
  );
  return true;
}

export async function checkFirstPurchaseRoomRemoval(sql: SqlClient, teacherId: string, now: Date) {
  const result = await sql.query(
    `SELECT 1 FROM enrollment_requests r JOIN enrollments e ON e.id=r.enrollment_id
     WHERE r.status='approved' AND e.status IN ('active','paused') AND e.mentor_id=$1
       AND NOT EXISTS (SELECT 1 FROM lessons l WHERE l.enrollment_id=e.id AND l.status='completed')
       AND (EXISTS (SELECT 1 FROM payment_records p WHERE p.enrollment_id=e.id AND p.status='confirmed' AND p.credit_units>0)
         OR EXISTS (SELECT 1 FROM payment_orders o WHERE o.enrollment_id=e.id
           AND ((o.status='pending' AND o.expires_at>$2) OR EXISTS (
             SELECT 1 FROM payment_webhook_events w WHERE w.order_id=o.id AND w.status='needs_review'))))
     LIMIT 1`,
    [teacherId, now],
  );
  if (result.rowCount) throw new AppError(409, 'FIRST_LESSON_MEETING_IN_USE');
}

export async function firstPurchaseOrderMentorChanged(sql: SqlClient, orderId: string) {
  const result = await sql.query(
    `SELECT 1 FROM first_purchase_order_mentors m
     JOIN payment_orders o ON o.id=m.order_id JOIN enrollments e ON e.id=o.enrollment_id
     WHERE m.order_id=$1 AND m.mentor_id<>e.mentor_id`,
    [orderId],
  );
  return Boolean(result.rowCount);
}

export async function checkFirstPurchaseSelectionChange(
  sql: SqlClient,
  enrollmentId: string,
  now: Date,
) {
  const result = await sql.query(
    `SELECT 1 FROM enrollment_requests r WHERE r.enrollment_id=$1 AND EXISTS (
       SELECT 1 FROM payment_orders o WHERE o.enrollment_id=r.enrollment_id AND (
         (o.status='pending' AND o.expires_at>$2) OR EXISTS (
           SELECT 1 FROM payment_webhook_events w WHERE w.order_id=o.id AND w.status='needs_review'
         )
       )
     )`,
    [enrollmentId, now],
  );
  if (result.rowCount) throw new AppError(409, 'FIRST_PURCHASE_PAYMENT_IN_PROGRESS');
}
