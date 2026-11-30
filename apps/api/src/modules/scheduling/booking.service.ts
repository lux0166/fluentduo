import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithPermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database } from '../../shared/database/database';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { AppError } from '../../shared/errors/app-error';
import {
  canBookRegularLesson,
  checkOnboardingBooking,
  enrollmentFor,
} from '../academics/academics.public';
import {
  checkFirstPurchaseBooking,
  firstPurchaseBooking,
} from '../academics/first-purchase.policy';
import { creditBalance, reserveCredit } from '../billing/billing.public';
import { appendAudit } from '../audit/audit.public';
import {
  deliverNotification,
  scheduleLessonReminders,
} from '../notifications/notifications.public';
import { AvailabilityRepository } from './availability.repository';
import { LessonRepository } from './lesson.repository';
import {
  bookingWindow,
  checkAvailabilitySlot,
  checkBookingTime,
  LESSON_MS,
  SERIES_MIN_WEEKS,
  weeklyBookingOptions,
} from './scheduling.policy';
import type { bookingInput } from './scheduling.dto';

@Injectable()
export class BookingService {
  constructor(
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityRepository) private readonly availabilities: AvailabilityRepository,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
    @Inject(Database) private readonly db: Database,
  ) {}
  async options(actor: Actor, enrollmentId: string, teacherId: string) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'book');
      const credits = await creditBalance(tx, enrollment.id);
      const purchase = await firstPurchaseBooking(tx, enrollment.id);
      const window = bookingWindow(this.clock.now());
      let eligibilityBlock: string | null = null;
      let lessonKind: ReturnType<typeof checkOnboardingBooking> | null = null;
      try {
        if (
          enrollment.status !== 'active' ||
          !(await this.lessons.activeUserWithRole(tx, enrollment.student_id, 'student'))
        )
          throw new AppError(409, 'INVALID_STATE');
        if (enrollment.student_id === teacherId)
          throw new AppError(422, 'SELF_BOOKING_NOT_ALLOWED');
        if (!(await this.lessons.activeUserWithRole(tx, teacherId, 'teacher')))
          throw new AppError(409, 'TEACHER_UNAVAILABLE');
        lessonKind = checkOnboardingBooking({
          onboardingStatus: enrollment.onboarding_status,
          mentorId: enrollment.mentor_id,
          teacherId,
        });
        const meetingUrl = purchase?.mentor_required
          ? await this.lessons.teacherDefaultMeetingUrl(tx, teacherId)
          : null;
        checkFirstPurchaseBooking(purchase, enrollment, teacherId, meetingUrl);
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        eligibilityBlock = error.code;
      }
      return {
        earliest_slot: window.earliest.toISOString(),
        latest_slot: window.latest.toISOString(),
        credits,
        lesson_kind: lessonKind,
        ...(purchase && {
          first_paid_lesson_mentor_only: purchase.mentor_required,
          first_payment_confirmed: purchase.paid,
        }),
        single_block: eligibilityBlock ?? (credits.available < 1 ? 'INSUFFICIENT_CREDITS' : null),
        series_block:
          !canBookRegularLesson(enrollment.onboarding_status) &&
          eligibilityBlock !== 'INVALID_STATE'
            ? 'ONBOARDING_INCOMPLETE'
            : (eligibilityBlock ??
              (credits.available < SERIES_MIN_WEEKS ? 'INSUFFICIENT_CREDITS' : null)),
        ...weeklyBookingOptions(),
      };
    });
  }
  book(actor: Actor, input: z.infer<typeof bookingInput>, key: unknown) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.idem.execute(
      actor,
      'POST /lessons',
      key,
      input,
      async (tx) => {
        const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'book', true);
        if (enrollment.status !== 'active') throw new AppError(409, 'INVALID_STATE');
        if (!(await this.lessons.activeUserWithRole(tx, enrollment.student_id, 'student')))
          throw new AppError(409, 'INVALID_STATE');
        const availability = await this.availabilities.lock(tx, input.availability_id);
        if (enrollment.student_id === availability.teacher_id)
          throw new AppError(422, 'SELF_BOOKING_NOT_ALLOWED');
        if (!(await this.lessons.activeUserWithRole(tx, availability.teacher_id, 'teacher')))
          throw new AppError(409, 'TEACHER_UNAVAILABLE');
        const now = this.clock.now(),
          start = new Date(input.starts_at),
          end = new Date(start.getTime() + LESSON_MS);
        checkBookingTime(start, now);
        checkAvailabilitySlot(
          start,
          end,
          new Date(availability.starts_at),
          new Date(availability.ends_at),
        );
        const lessonKind = checkOnboardingBooking({
          onboardingStatus: enrollment.onboarding_status,
          mentorId: enrollment.mentor_id,
          teacherId: availability.teacher_id,
        });
        const defaultMeetingUrl = await this.lessons.teacherDefaultMeetingUrl(
          tx,
          availability.teacher_id,
        );
        checkFirstPurchaseBooking(
          await firstPurchaseBooking(tx, enrollment.id),
          enrollment,
          availability.teacher_id,
          defaultMeetingUrl,
        );
        const lesson = await this.lessons.create(
          tx,
          enrollment.id,
          availability.id,
          start,
          lessonKind,
          defaultMeetingUrl,
        );
        const credits = await reserveCredit(tx, actor, enrollment.id, lesson.id);
        await scheduleLessonReminders(tx, lesson, now);
        if (actor.id !== lesson.teacher_id) {
          await deliverNotification(tx, {
            userId: lesson.teacher_id,
            lessonId: lesson.id,
            dedupeKey: `lesson:${lesson.id}:booked:${lesson.teacher_id}`,
            title: 'Buổi học mới đã được đặt',
            body: 'Bạn có một buổi học mới vừa được đặt trong lịch dạy.',
            now,
          });
        }
        if (actor.id !== lesson.student_id) {
          await deliverNotification(tx, {
            userId: lesson.student_id,
            lessonId: lesson.id,
            dedupeKey: `lesson:${lesson.id}:booked:${lesson.student_id}`,
            title: 'Buổi học mới đã được đặt',
            body: 'Một buổi học mới vừa được đặt vào lịch học của bạn.',
            now,
          });
        }
        await appendAudit(tx, actor, 'lesson.booked', 'lesson', lesson.id, {
          version: lesson.version,
        });
        return { status: 201, body: { ...lesson, credits } };
      },
      async (tx) => {
        if (
          !isAdminWithPermission(actor, 'scheduling.manage') &&
          !actor.roles.includes('student')
        ) {
          throw new AppError(403, 'FORBIDDEN');
        }
        await enrollmentFor(tx, actor, input.enrollment_id, 'book', true);
      },
    );
  }
}
