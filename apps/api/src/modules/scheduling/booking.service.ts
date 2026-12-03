import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithPermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import {
  dispatchLessonScheduledEmails,
  isTransactionalEmailEnabled,
} from '../../shared/email/transactional-email';
import type { LessonEmailParticipants } from '../../shared/email/transactional-email';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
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
import { PlatformSettingsService } from '../admin/platform-settings.service';
import {
  deliverNotificationAndEmail,
  formatLessonTimeForTimezone,
  recipientTimezone,
  scheduleLessonReminders,
} from '../notifications/notifications.public';
import { AvailabilityRepository } from './availability.repository';
import { LessonRepository } from './lesson.repository';
import { MeetingLinkService } from './meeting-link.service';
import type { LessonMeetingContext } from './meeting-link.service';
import {
  bookingWindow,
  checkAvailabilitySlot,
  checkBookingTime,
  MINUTE_MS,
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
    @Optional() @Inject(MeetingLinkService) private readonly meetingLinks?: MeetingLinkService,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
    @Optional() @Inject(RealtimeBusService) private readonly realtime?: RealtimeBusService,
  ) {}
  async options(actor: Actor, enrollmentId: string, teacherId: string) {
    if (
      !isAdminWithPermission(actor, 'scheduling.manage') &&
      !actor.roles.includes('student') &&
      !actor.roles.includes('teacher')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const policyConfig = await this.platformSettings?.getSchedulingPolicy();
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, enrollmentId, 'book');
      const durationMinutes = await this.lessons.courseDurationForEnrollment(tx, enrollment.id);
      const credits = await creditBalance(tx, enrollment.id);
      const purchase = await firstPurchaseBooking(tx, enrollment.id);
      const window = bookingWindow(this.clock.now(), policyConfig);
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
        checkFirstPurchaseBooking(
          purchase,
          enrollment,
          teacherId,
          meetingUrl,
          this.meetingLinks?.isAutoProvisionEnabled() ?? false,
        );
      } catch (error) {
        if (!(error instanceof AppError)) throw error;
        eligibilityBlock = error.code;
      }
      return {
        earliest_slot: window.earliest.toISOString(),
        latest_slot: window.latest.toISOString(),
        lesson_duration_minutes: durationMinutes,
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
  async book(actor: Actor, input: z.infer<typeof bookingInput>, key: unknown) {
    if (
      !isAdminWithPermission(actor, 'scheduling.manage') &&
      !actor.roles.includes('student') &&
      !actor.roles.includes('teacher')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const postCommit: {
      context: LessonMeetingContext | null;
      email: {
        lessonId: string;
        startsAt: Date | string;
        endsAt: Date | string;
        meetingUrl: string | null;
        participants: LessonEmailParticipants;
      } | null;
      realtimeEvents: Array<{ userId: string; payload: Record<string, unknown> }>;
    } = { context: null, email: null, realtimeEvents: [] };
    const result = await this.idem.execute(
      actor,
      'POST /lessons',
      key,
      input,
      async (tx) => {
        const policyConfig = await this.platformSettings?.getSchedulingPolicy();
        const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'book', true);
        if (enrollment.status !== 'active') throw new AppError(409, 'INVALID_STATE');
        if (!(await this.lessons.activeUserWithRole(tx, enrollment.student_id, 'student')))
          throw new AppError(409, 'INVALID_STATE');
        const availability = await this.availabilities.lock(tx, input.availability_id);
        if (enrollment.student_id === availability.teacher_id)
          throw new AppError(422, 'SELF_BOOKING_NOT_ALLOWED');
        if (!(await this.lessons.activeUserWithRole(tx, availability.teacher_id, 'teacher')))
          throw new AppError(409, 'TEACHER_UNAVAILABLE');
        const durationMinutes = await this.lessons.courseDurationForEnrollment(tx, enrollment.id);
        if (input.duration_minutes !== undefined && input.duration_minutes !== durationMinutes) {
          throw new AppError(422, 'INVALID_LESSON_DURATION');
        }
        const now = this.clock.now(),
          start = new Date(input.starts_at),
          end = new Date(start.getTime() + durationMinutes * MINUTE_MS);
        checkBookingTime(start, now, policyConfig);
        checkAvailabilitySlot(
          start,
          end,
          new Date(availability.starts_at),
          new Date(availability.ends_at),
          durationMinutes,
        );
        await this.lessons.lockScheduleParticipants(tx, [
          enrollment.student_id,
          availability.teacher_id,
        ]);
        await this.lessons.checkTeacherBufferAndDailyCap(
          tx,
          availability.teacher_id,
          start,
          end,
          null,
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
        const initialMeetingUrl = this.meetingLinks
          ? this.meetingLinks.resolveInTransactionUrl(defaultMeetingUrl)
          : defaultMeetingUrl;
        checkFirstPurchaseBooking(
          await firstPurchaseBooking(tx, enrollment.id),
          enrollment,
          availability.teacher_id,
          initialMeetingUrl,
          this.meetingLinks?.isAutoProvisionEnabled() ?? false,
        );
        const lesson = await this.lessons.create(
          tx,
          enrollment.id,
          availability.id,
          start,
          lessonKind,
          initialMeetingUrl,
          durationMinutes,
        );
        const credits = await reserveCredit(tx, actor, enrollment.id, lesson.id);
        await scheduleLessonReminders(tx, lesson, now);
        if (actor.id !== lesson.teacher_id) {
          const teacherTz = await recipientTimezone(tx, lesson.teacher_id, 'teacher');
          const formattedTime = formatLessonTimeForTimezone(lesson.starts_at, teacherTz);
          await deliverNotificationAndEmail(tx, {
            userId: lesson.teacher_id,
            lessonId: lesson.id,
            dedupeKey: `lesson:${lesson.id}:booked:${lesson.teacher_id}`,
            title: 'Buổi học mới đã được đặt',
            body: `Bạn có một buổi học mới vừa được đặt trong lịch dạy lúc ${formattedTime}.`,
            templateKey: 'lesson.booked',
            category: 'booking',
            payload: { starts_at: lesson.starts_at },
            now,
          });
          postCommit.realtimeEvents.push({
            userId: lesson.teacher_id,
            payload: {
              lesson_id: lesson.id,
              kind: 'lesson.booked',
              starts_at: lesson.starts_at,
            },
          });
        }
        if (actor.id !== lesson.student_id) {
          const studentTz = await recipientTimezone(tx, lesson.student_id, 'student');
          const formattedTime = formatLessonTimeForTimezone(lesson.starts_at, studentTz);
          await deliverNotificationAndEmail(tx, {
            userId: lesson.student_id,
            lessonId: lesson.id,
            dedupeKey: `lesson:${lesson.id}:booked:${lesson.student_id}`,
            title: 'Buổi học mới đã được đặt',
            body: `Một buổi học mới vừa được đặt vào lịch học của bạn lúc ${formattedTime}.`,
            templateKey: 'lesson.booked',
            category: 'booking',
            payload: { starts_at: lesson.starts_at },
            now,
          });
          postCommit.realtimeEvents.push({
            userId: lesson.student_id,
            payload: {
              lesson_id: lesson.id,
              kind: 'lesson.booked',
              starts_at: lesson.starts_at,
            },
          });
        }
        await appendAudit(tx, actor, 'lesson.booked', 'lesson', lesson.id, {
          version: lesson.version,
        });
        const needsMeetingContext = this.meetingLinks?.mode() === 'google_calendar';
        const needsEmailContext = isTransactionalEmailEnabled(this.config);
        if (needsMeetingContext || needsEmailContext) {
          const participants = await this.lessons.lessonParticipants(tx, lesson.id);
          if (needsMeetingContext) {
            postCommit.context = {
              lessonId: lesson.id,
              teacherId: lesson.teacher_id,
              startsAt: new Date(lesson.starts_at),
              endsAt: new Date(lesson.ends_at),
              ...participants,
            };
          }
          if (needsEmailContext) {
            postCommit.email = {
              lessonId: lesson.id,
              startsAt: lesson.starts_at,
              endsAt: lesson.ends_at,
              meetingUrl: lesson.meeting_url ?? null,
              participants,
            };
          }
        }
        return { status: 201, body: { ...lesson, credits } };
      },
      async (tx) => {
        if (
          !isAdminWithPermission(actor, 'scheduling.manage') &&
          !actor.roles.includes('student') &&
          !actor.roles.includes('teacher')
        ) {
          throw new AppError(403, 'FORBIDDEN');
        }
        await enrollmentFor(tx, actor, input.enrollment_id, 'book', true);
      },
    );
    let finalResult = result;
    if (this.realtime && postCommit.realtimeEvents.length > 0) {
      for (const evt of postCommit.realtimeEvents) {
        await this.realtime.publishAfterCommit(evt.userId, 'notification.created', evt.payload);
      }
    }
    if (postCommit.context && this.meetingLinks) {
      const ctx = postCommit.context;
      const provisioned = await this.meetingLinks.provisionForBookedLesson(ctx);
      if (provisioned) {
        const updatedBody = await this.db.transaction(async (tx) => {
          const updatedLesson = await this.lessons.attachProvisionedMeeting(
            tx,
            ctx.lessonId,
            provisioned.meetingUrl,
            provisioned.providerEventId,
          );
          const payload = {
            ...updatedLesson,
            credits: (result.body as { credits: unknown }).credits,
          };
          await this.idem.updateResponseBody(
            tx,
            actor,
            'POST /lessons',
            key,
            result.status,
            payload,
          );
          return payload;
        });
        if (postCommit.email) {
          postCommit.email.meetingUrl = updatedBody.meeting_url ?? provisioned.meetingUrl;
        }
        finalResult = { status: result.status, body: updatedBody };
      }
    }
    if (postCommit.email && isTransactionalEmailEnabled(this.config)) {
      await dispatchLessonScheduledEmails(this.config.env, {
        kind: 'booked',
        targetId: postCommit.email.lessonId,
        participants: postCommit.email.participants,
        lessons: [
          {
            startsAt: postCommit.email.startsAt,
            endsAt: postCommit.email.endsAt,
            meetingUrl: postCommit.email.meetingUrl,
          },
        ],
      });
    }
    return finalResult;
  }
}
