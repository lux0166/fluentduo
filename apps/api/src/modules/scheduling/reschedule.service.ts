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
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
import { lockEnrollmentWithoutRoleCheck } from '../academics/academics.public';
import {
  checkFirstPurchaseBooking,
  firstPurchaseBooking,
} from '../academics/first-purchase.policy';
import { appendAudit } from '../audit/audit.public';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import { reserveCredit, settleCredit } from '../billing/billing.public';
import {
  cancelLessonReminders,
  deliverNotificationAndEmail,
  scheduleLessonReminders,
} from '../notifications/notifications.public';
import { AvailabilityRepository } from './availability.repository';
import type { Availability } from './availability.repository';
import { LessonRepository } from './lesson.repository';
import { MeetingLinkService } from './meeting-link.service';
import type { LessonMeetingContext } from './meeting-link.service';
import type { rescheduleInput } from './scheduling.dto';
import {
  checkAvailabilitySlot,
  checkBookingTime,
  checkRescheduleAllowed,
  MINUTE_MS,
} from './scheduling.policy';
import { canManageLesson, lessonFor } from './scheduling.public';

@Injectable()
export class RescheduleService {
  constructor(
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityRepository) private readonly availabilities: AvailabilityRepository,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
    @Optional() @Inject(Database) private readonly db?: Database,
    @Optional() @Inject(MeetingLinkService) private readonly meetingLinks?: MeetingLinkService,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
    @Optional() @Inject(RealtimeBusService) private readonly realtime?: RealtimeBusService,
  ) {}

  async reschedule(actor: Actor, id: string, input: z.infer<typeof rescheduleInput>, key: unknown) {
    if (
      !isAdminWithPermission(actor, 'scheduling.manage') &&
      !actor.roles.includes('student') &&
      !actor.roles.includes('teacher')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const postCommit: {
      oldProviderEventId: string | null;
      oldTeacherId: string | null;
      context: LessonMeetingContext | null;
      email: {
        lessonId: string;
        startsAt: Date | string;
        endsAt: Date | string;
        meetingUrl: string | null;
        participants: LessonEmailParticipants;
      } | null;
      realtimeEvents: Array<{ userId: string; payload: Record<string, unknown> }>;
    } = {
      oldProviderEventId: null,
      oldTeacherId: null,
      context: null,
      email: null,
      realtimeEvents: [],
    };
    const scope = `POST /lessons/${id}/reschedules`;
    const result = await this.idem.execute(
      actor,
      scope,
      key,
      input,
      async (tx) => {
        const policyConfig = await this.platformSettings?.getSchedulingPolicy();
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
        checkRescheduleAllowed(
          {
            isStaff,
            oldStartsAt: new Date(oldLesson.starts_at),
            now,
            rescheduleCount: oldLesson.reschedule_count,
          },
          policyConfig,
        );

        if (enrollment.student_id === targetAvailability.teacher_id)
          throw new AppError(422, 'SELF_BOOKING_NOT_ALLOWED');
        if (!(await this.lessons.activeUserWithRole(tx, targetAvailability.teacher_id, 'teacher')))
          throw new AppError(409, 'TEACHER_UNAVAILABLE');

        const durationMinutes = oldLesson.duration_minutes;
        const newStart = new Date(input.starts_at),
          newEnd = new Date(newStart.getTime() + durationMinutes * MINUTE_MS);
        checkBookingTime(newStart, now, policyConfig);
        checkAvailabilitySlot(
          newStart,
          newEnd,
          new Date(targetAvailability.starts_at),
          new Date(targetAvailability.ends_at),
          durationMinutes,
        );
        await this.lessons.lockScheduleParticipants(tx, [
          enrollment.student_id,
          oldLesson.teacher_id,
          targetAvailability.teacher_id,
        ]);
        await this.lessons.checkTeacherBufferAndDailyCap(
          tx,
          targetAvailability.teacher_id,
          newStart,
          newEnd,
          oldLesson.id,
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
        const mode = this.meetingLinks?.mode() ?? 'manual';
        const meetingUrl =
          mode === 'google_meet_sandbox' && this.meetingLinks
            ? this.meetingLinks.resolveInTransactionUrl(defaultMeetingUrl)
            : mode === 'google_calendar'
              ? defaultMeetingUrl
              : purchase?.mentor_required && oldLesson.teacher_id === targetAvailability.teacher_id
                ? (oldLesson.meeting_url ?? defaultMeetingUrl)
                : defaultMeetingUrl;
        checkFirstPurchaseBooking(
          purchase,
          enrollment,
          targetAvailability.teacher_id,
          meetingUrl,
          this.meetingLinks?.isAutoProvisionEnabled() ?? false,
        );

        postCommit.oldProviderEventId = await this.lessons.providerEventId(tx, oldLesson.id);
        postCommit.oldTeacherId = oldLesson.teacher_id;

        // Release old reservation first so guard_credit_movement succeeds even at available=0, reserved=1.
        const cancelledOld = await this.lessons.cancel(
          tx,
          oldLesson,
          input.reason,
          'release',
          now,
          actor.id,
        );
        await settleCredit(tx, actor, enrollment.id, oldLesson.id, 'release');
        await cancelLessonReminders(tx, oldLesson.id);

        const created = await this.lessons.create(
          tx,
          enrollment.id,
          targetAvailability.id,
          newStart,
          oldLesson.lesson_kind,
          meetingUrl,
          durationMinutes,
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
          await deliverNotificationAndEmail(tx, {
            userId: oldLesson.teacher_id,
            lessonId: oldLesson.id,
            dedupeKey: `lesson:${oldLesson.id}:cancelled:${oldLesson.teacher_id}`,
            title: 'Buổi học đã bị hủy',
            body: 'Một buổi học trong lịch dạy của bạn đã được đổi sang giáo viên khác.',
            templateKey: 'lesson.cancelled',
            category: 'booking',
            payload: { starts_at: oldLesson.starts_at },
            now,
          });
          postCommit.realtimeEvents.push({
            userId: oldLesson.teacher_id,
            payload: {
              lesson_id: oldLesson.id,
              kind: 'lesson.cancelled',
              starts_at: oldLesson.starts_at,
            },
          });
        }
        if (actor.id !== newLesson.teacher_id) {
          await deliverNotificationAndEmail(tx, {
            userId: newLesson.teacher_id,
            lessonId: newLesson.id,
            dedupeKey: `lesson:${newLesson.id}:rescheduled:${newLesson.teacher_id}`,
            title: 'Buổi học đã được đổi lịch',
            body: 'Một buổi học trong lịch dạy của bạn vừa được đổi sang khung giờ mới.',
            templateKey: 'lesson.rescheduled',
            category: 'booking',
            payload: { starts_at: newLesson.starts_at },
            now,
          });
          postCommit.realtimeEvents.push({
            userId: newLesson.teacher_id,
            payload: {
              lesson_id: newLesson.id,
              kind: 'lesson.rescheduled',
              starts_at: newLesson.starts_at,
            },
          });
        }
        if (actor.id !== newLesson.student_id) {
          await deliverNotificationAndEmail(tx, {
            userId: newLesson.student_id,
            lessonId: newLesson.id,
            dedupeKey: `lesson:${newLesson.id}:rescheduled:${newLesson.student_id}`,
            title: 'Buổi học đã được đổi lịch',
            body: 'Một buổi học trong lịch học của bạn vừa được đổi sang khung giờ mới.',
            templateKey: 'lesson.rescheduled',
            category: 'booking',
            payload: { starts_at: newLesson.starts_at },
            now,
          });
          postCommit.realtimeEvents.push({
            userId: newLesson.student_id,
            payload: {
              lesson_id: newLesson.id,
              kind: 'lesson.rescheduled',
              starts_at: newLesson.starts_at,
            },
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
        const needsMeetingContext = this.meetingLinks?.mode() === 'google_calendar';
        const needsEmailContext = isTransactionalEmailEnabled(this.config);
        if (needsMeetingContext || needsEmailContext) {
          const participants = await this.lessons.lessonParticipants(tx, newLesson.id);
          if (needsMeetingContext) {
            postCommit.context = {
              lessonId: newLesson.id,
              teacherId: newLesson.teacher_id,
              startsAt: new Date(newLesson.starts_at),
              endsAt: new Date(newLesson.ends_at),
              ...participants,
            };
          }
          if (needsEmailContext) {
            postCommit.email = {
              lessonId: newLesson.id,
              startsAt: newLesson.starts_at,
              endsAt: newLesson.ends_at,
              meetingUrl: newLesson.meeting_url ?? null,
              participants,
            };
          }
        }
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
    if (this.realtime && postCommit.realtimeEvents.length > 0) {
      for (const evt of postCommit.realtimeEvents) {
        await this.realtime.publishAfterCommit(evt.userId, 'notification.created', evt.payload);
      }
    }
    if (postCommit.oldProviderEventId && this.meetingLinks) {
      await this.meetingLinks.deleteProviderEvent(
        postCommit.oldProviderEventId,
        postCommit.oldTeacherId ?? undefined,
      );
    }
    let finalResult = result;
    if (postCommit.context && this.meetingLinks && this.db) {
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
          await this.idem.updateResponseBody(tx, actor, scope, key, result.status, payload);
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
        kind: 'rescheduled',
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
