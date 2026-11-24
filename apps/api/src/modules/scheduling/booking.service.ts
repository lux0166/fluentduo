import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { requireRole } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { AppError } from '../../shared/errors/app-error';
import { checkOnboardingBooking, enrollmentFor } from '../academics/academics.public';
import { reserveCredit } from '../billing/billing.public';
import { appendAudit } from '../audit/audit.public';
import {
  deliverNotification,
  scheduleLessonReminders,
} from '../notifications/notifications.public';
import { AvailabilityRepository } from './availability.repository';
import { LessonRepository } from './lesson.repository';
import { checkAvailabilitySlot, checkBookingTime, LESSON_MS } from './scheduling.policy';
import type { bookingInput } from './scheduling.dto';

@Injectable()
export class BookingService {
  constructor(
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityRepository) private readonly availabilities: AvailabilityRepository,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
  ) {}
  book(actor: Actor, input: z.infer<typeof bookingInput>, key: unknown) {
    requireRole(actor, 'admin', 'student');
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
        const lesson = await this.lessons.create(
          tx,
          enrollment.id,
          availability.id,
          start,
          lessonKind,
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
        await enrollmentFor(tx, actor, input.enrollment_id, 'book', true);
      },
    );
  }
}
