import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithPermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { lockEnrollmentWithoutRoleCheck } from '../academics/academics.public';
import {
  checkFirstPurchaseBooking,
  firstPurchaseBooking,
} from '../academics/first-purchase.policy';
import { appendAudit } from '../audit/audit.public';
import { reserveCredit, settleCredit } from '../billing/billing.public';
import {
  cancelLessonReminders,
  deliverNotification,
  scheduleLessonReminders,
} from '../notifications/notifications.public';
import { AvailabilityRepository } from './availability.repository';
import type { Availability } from './availability.repository';
import { LessonRepository } from './lesson.repository';
import type { rescheduleInput } from './scheduling.dto';
import {
  checkAvailabilitySlot,
  checkBookingTime,
  checkRescheduleAllowed,
  LESSON_MS,
} from './scheduling.policy';
import { canManageLesson, lessonFor } from './scheduling.public';

@Injectable()
export class RescheduleService {
  constructor(
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityRepository) private readonly availabilities: AvailabilityRepository,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
  ) {}

  reschedule(actor: Actor, id: string, input: z.infer<typeof rescheduleInput>, key: unknown) {
    if (
      !isAdminWithPermission(actor, 'scheduling.manage') &&
      !actor.roles.includes('student') &&
      !actor.roles.includes('teacher')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.idem.execute(
      actor,
      `POST /lessons/${id}/reschedules`,
      key,
      input,
      async (tx) => {
        const ref = await this.lessons.reference(tx, actor, id);
        // Lock order: enrollment -> sorted distinct availabilities -> old lesson.
        const enrollment = await lockEnrollmentWithoutRoleCheck(tx, ref.enrollment_id);
        const availIds = [...new Set([ref.availability_id, input.availability_id])].sort();
        const availMap = new Map<string, Availability>();
        for (const availId of availIds) {
          availMap.set(availId, await this.availabilities.lock(tx, availId));
        }
        const targetAvailability = required(availMap.get(input.availability_id));
        const oldLesson = await lessonFor(tx, actor, id, 'read', true);

        checkVersion(oldLesson.version, input.version);
        if (oldLesson.status !== 'scheduled' || enrollment.status !== 'active')
          throw new AppError(409, 'INVALID_STATE');

        const now = this.clock.now();
        const isStaff = canManageLesson(actor, oldLesson);
        const isStudent = actor.roles.includes('student') && oldLesson.student_id === actor.id;
        if (!isStaff && !isStudent) throw new AppError(404, 'NOT_FOUND');
        if (!(await this.lessons.activeUserWithRole(tx, enrollment.student_id, 'student')))
          throw new AppError(409, 'INVALID_STATE');
        checkRescheduleAllowed({
          isStaff,
          oldStartsAt: new Date(oldLesson.starts_at),
          now,
          rescheduleCount: oldLesson.reschedule_count,
        });

        if (enrollment.student_id === targetAvailability.teacher_id)
          throw new AppError(422, 'SELF_BOOKING_NOT_ALLOWED');
        if (!(await this.lessons.activeUserWithRole(tx, targetAvailability.teacher_id, 'teacher')))
          throw new AppError(409, 'TEACHER_UNAVAILABLE');

        const newStart = new Date(input.starts_at),
          newEnd = new Date(newStart.getTime() + LESSON_MS);
        checkBookingTime(newStart, now);
        checkAvailabilitySlot(
          newStart,
          newEnd,
          new Date(targetAvailability.starts_at),
          new Date(targetAvailability.ends_at),
        );
        if (
          oldLesson.lesson_kind === 'diagnostic' &&
          targetAvailability.teacher_id !== enrollment.mentor_id
        )
          throw new AppError(409, 'DIAGNOSTIC_REQUIRES_MENTOR');
        const purchase = await firstPurchaseBooking(tx, enrollment.id);
        const defaultMeetingUrl = await this.lessons.teacherDefaultMeetingUrl(
          tx,
          targetAvailability.teacher_id,
        );
        const meetingUrl =
          purchase?.mentor_required && oldLesson.teacher_id === targetAvailability.teacher_id
            ? (oldLesson.meeting_url ?? defaultMeetingUrl)
            : defaultMeetingUrl;
        checkFirstPurchaseBooking(purchase, enrollment, targetAvailability.teacher_id, meetingUrl);

        // Release old reservation first so guard_credit_movement succeeds even at available=0, reserved=1.
        const cancelledOld = await this.lessons.cancel(tx, oldLesson, input.reason, 'release', now);
        await settleCredit(tx, actor, enrollment.id, oldLesson.id, 'release');
        await cancelLessonReminders(tx, oldLesson.id);

        const created = await this.lessons.create(
          tx,
          enrollment.id,
          targetAvailability.id,
          newStart,
          oldLesson.lesson_kind,
          meetingUrl,
        );
        const credits = await reserveCredit(tx, actor, enrollment.id, created.id);

        await tx.query(
          `INSERT INTO lesson_learning_goals(lesson_id,item_id)
           SELECT $2,g.item_id
           FROM lesson_learning_goals g
           JOIN learning_plan_items i ON i.id=g.item_id
           JOIN learning_plans p ON p.id=i.plan_id
           WHERE g.lesson_id=$1 AND p.status='published'
           ON CONFLICT DO NOTHING`,
          [oldLesson.id, created.id],
        );

        await tx.query(
          `INSERT INTO lesson_agendas(lesson_id,focus_prompt,warmup_tasks,student_questions,version,updated_at)
           SELECT $2,focus_prompt,warmup_tasks,student_questions,1,$3
           FROM lesson_agendas WHERE lesson_id=$1
           ON CONFLICT DO NOTHING`,
          [oldLesson.id, created.id, now],
        );

        await tx.query(
          `INSERT INTO lesson_reschedules(lesson_id,previous_lesson_id,chain_depth,reason,actor_id,created_at)
           VALUES($1,$2,$3,$4,$5,$6)`,
          [created.id, oldLesson.id, oldLesson.reschedule_count + 1, input.reason, actor.id, now],
        );

        const newLesson = await this.lessons.find(tx, created.id);
        await scheduleLessonReminders(tx, newLesson, now);
        if (oldLesson.teacher_id !== newLesson.teacher_id && oldLesson.teacher_id !== actor.id) {
          await deliverNotification(tx, {
            userId: oldLesson.teacher_id,
            lessonId: oldLesson.id,
            dedupeKey: `lesson:${oldLesson.id}:cancelled:${oldLesson.teacher_id}`,
            title: 'Buổi học đã bị hủy',
            body: 'Một buổi học trong lịch dạy của bạn đã được đổi sang giáo viên khác.',
            now,
          });
        }
        if (actor.id !== newLesson.teacher_id) {
          await deliverNotification(tx, {
            userId: newLesson.teacher_id,
            lessonId: newLesson.id,
            dedupeKey: `lesson:${newLesson.id}:rescheduled:${newLesson.teacher_id}`,
            title: 'Buổi học đã được đổi lịch',
            body: 'Một buổi học trong lịch dạy của bạn vừa được đổi sang khung giờ mới.',
            now,
          });
        }
        if (actor.id !== newLesson.student_id) {
          await deliverNotification(tx, {
            userId: newLesson.student_id,
            lessonId: newLesson.id,
            dedupeKey: `lesson:${newLesson.id}:rescheduled:${newLesson.student_id}`,
            title: 'Buổi học đã được đổi lịch',
            body: 'Một buổi học trong lịch học của bạn vừa được đổi sang khung giờ mới.',
            now,
          });
        }
        await appendAudit(tx, actor, 'lesson.cancelled', 'lesson', oldLesson.id, {
          previous_version: oldLesson.version,
          version: cancelledOld.version,
          reason: input.reason,
          policy: 'refundable',
        });
        await appendAudit(tx, actor, 'lesson.rescheduled', 'lesson', newLesson.id, {
          supersedes_id: oldLesson.id,
          reason: input.reason,
          version: newLesson.version,
        });
        return { status: 201, body: { ...newLesson, credits } };
      },
      async (tx) => {
        if (
          !isAdminWithPermission(actor, 'scheduling.manage') &&
          !actor.roles.includes('student') &&
          !actor.roles.includes('teacher')
        ) {
          throw new AppError(403, 'FORBIDDEN');
        }
        const ref = await this.lessons.reference(tx, actor, id);
        await lockEnrollmentWithoutRoleCheck(tx, ref.enrollment_id);
      },
    );
  }
}
