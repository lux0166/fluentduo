import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithPermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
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
  formatLessonTimeForTimezone,
  recipientTimezone,
  scheduleLessonReminders,
} from '../notifications/notifications.public';
import { AvailabilityRepository } from './availability.repository';
import type { Availability } from './availability.repository';
import { PCE_STAGE3_TRIGGER, type Stage3PreLessonTrigger } from './booking.service';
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
  private readonly logger = new Logger(RescheduleService.name);

  constructor(
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityRepository) private readonly availabilities: AvailabilityRepository,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
    @Optional() @Inject(Database) private readonly db?: Database,
    @Optional() @Inject(MeetingLinkService) private readonly meetingLinks?: MeetingLinkService,
    @Optional() @Inject(AppConfig) private readonly _config?: AppConfig,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
    @Optional()
    @Inject(PCE_STAGE3_TRIGGER)
    private readonly stage3Trigger?: Stage3PreLessonTrigger,
  ) {
    void this._config;
  }

  private async enqueueStage3PreLesson(bookedLessonId: string): Promise<void> {
    if (!this.stage3Trigger) return;
    try {
      await this.stage3Trigger.triggerStage3PreLesson(bookedLessonId);
    } catch (error) {
      this.logger.warn(
        `Unable to trigger PCE Stage 3 pre-lesson after reschedule for ${bookedLessonId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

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
      stage3LessonId: string | null;
    } = {
      oldProviderEventId: null,
      oldTeacherId: null,
      context: null,
      stage3LessonId: null,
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
          availMap.set(
            availId,
            await this.availabilities.lock(tx, availId, availId !== input.availability_id),
          );
        }
        const targetAvailability = required(availMap.get(input.availability_id));
        const oldLesson = await lessonFor(tx, actor, id, 'read', true);

        checkVersion(oldLesson.version, input.version);
        if (oldLesson.status !== 'scheduled' || enrollment.status !== 'active')
          throw new AppError(409, 'INVALID_STATE');

        const now = this.clock.now();
        const isSchedulingAdmin = isAdminWithPermission(actor, 'scheduling.manage');
        const isStaff = canManageLesson(actor, oldLesson);
        const isStudent = actor.roles.includes('student') && oldLesson.student_id === actor.id;
        if (!isStaff && !isStudent) throw new AppError(404, 'NOT_FOUND');
        if (
          !isSchedulingAdmin &&
          actor.roles.includes('teacher') &&
          oldLesson.student_id !== actor.id &&
          targetAvailability.teacher_id !== actor.id
        ) {
          throw new AppError(403, 'FORBIDDEN');
        }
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
        if (
          oldLesson.lesson_kind === 'diagnostic' &&
          targetAvailability.teacher_id !== enrollment.mentor_id
        )
          throw new AppError(409, 'DIAGNOSTIC_REQUIRES_MENTOR');
        if (
          !(await this.lessons.isBookableTeacher(tx, targetAvailability.teacher_id, {
            enrollmentMentorId: enrollment.mentor_id,
            studentId: enrollment.student_id,
            isAdmin: isSchedulingAdmin || oldLesson.teacher_id === targetAvailability.teacher_id,
          }))
        )
          throw new AppError(409, 'TEACHER_UNAVAILABLE');

        const durationMinutes = oldLesson.duration_minutes;
        const newStart = new Date(input.starts_at),
          newEnd = new Date(newStart.getTime() + durationMinutes * MINUTE_MS);
        const oldStart = new Date(oldLesson.starts_at);
        if (
          input.availability_id === oldLesson.availability_id &&
          newStart.getTime() === oldStart.getTime()
        ) {
          throw new AppError(422, 'SAME_SLOT');
        }
        const bufferMinutes = await this.lessons.teacherBufferMinutes(
          tx,
          targetAvailability.teacher_id,
        );
        checkBookingTime(newStart, now, policyConfig);
        checkAvailabilitySlot(
          newStart,
          newEnd,
          new Date(targetAvailability.starts_at),
          new Date(targetAvailability.ends_at),
          durationMinutes,
          bufferMinutes,
        );
        await this.lessons.checkTeacherBufferAndDailyCap(
          tx,
          targetAvailability.teacher_id,
          newStart,
          newEnd,
          oldLesson.id,
        );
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
        await settleCredit(tx, actor, enrollment.id, oldLesson.id, 'release', now);
        await cancelLessonReminders(tx, oldLesson.id);
        await tx.query(
          `UPDATE lesson_substitute_requests
           SET status = 'cancelled', version = version + 1
           WHERE lesson_id = $1 AND status IN ('open', 'accepted_by_teacher')`,
          [oldLesson.id],
        );

        const created = await this.lessons.create(
          tx,
          enrollment.id,
          targetAvailability.id,
          newStart,
          oldLesson.lesson_kind,
          meetingUrl,
          durationMinutes,
        );
        const credits = await reserveCredit(tx, actor, enrollment.id, created.id, now);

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
          `UPDATE curriculum_lessons
           SET booked_lesson_id = $2, updated_at = $3
           WHERE booked_lesson_id = $1 AND status <> 'delivered'`,
          [oldLesson.id, created.id, now],
        );

        const relinkedStage3 = await tx.query<{ id: string }>(
          `UPDATE learning_packages
           SET booked_lesson_id = $2, updated_at = $3
           WHERE booked_lesson_id = $1
             AND stage = 'stage_3_pre_lesson'
             AND review_status <> 'rejected'
           RETURNING id`,
          [oldLesson.id, created.id, now],
        );
        if (!relinkedStage3.rowCount) {
          postCommit.stage3LessonId = created.id;
        }

        await tx.query(
          `INSERT INTO lesson_reschedules(lesson_id,previous_lesson_id,chain_depth,reason,actor_id,created_at)
           VALUES($1,$2,$3,$4,$5,$6)`,
          [created.id, oldLesson.id, oldLesson.reschedule_count + 1, input.reason, actor.id, now],
        );

        const newLesson = await this.lessons.find(tx, created.id);
        await scheduleLessonReminders(tx, newLesson, now);
        if (oldLesson.teacher_id !== newLesson.teacher_id && oldLesson.teacher_id !== actor.id) {
          const oldTeacherTz = await recipientTimezone(tx, oldLesson.teacher_id, 'teacher');
          const oldFormattedTime = formatLessonTimeForTimezone(oldLesson.starts_at, oldTeacherTz);
          await deliverNotificationAndEmail(tx, {
            userId: oldLesson.teacher_id,
            lessonId: oldLesson.id,
            dedupeKey: `lesson:${oldLesson.id}:cancelled:${oldLesson.teacher_id}`,
            title: 'Buổi học đã bị hủy',
            body: `Buổi học lúc ${oldFormattedTime} trong lịch dạy của bạn đã được đổi sang giáo viên khác.`,
            templateKey: 'lesson.cancelled',
            category: 'booking',
            actionUrl: `/teacher/buoi-hoc/${oldLesson.id}`,
            entityType: 'lesson',
            entityId: oldLesson.id,
            payload: { starts_at: oldLesson.starts_at },
            now,
          });
        }
        if (actor.id !== newLesson.teacher_id) {
          const teacherTz = await recipientTimezone(tx, newLesson.teacher_id, 'teacher');
          const formattedTime = formatLessonTimeForTimezone(newLesson.starts_at, teacherTz);
          await deliverNotificationAndEmail(tx, {
            userId: newLesson.teacher_id,
            lessonId: newLesson.id,
            dedupeKey: `lesson:${newLesson.id}:rescheduled:${newLesson.teacher_id}`,
            title: 'Buổi học đã được đổi lịch',
            body: `Một buổi học trong lịch dạy của bạn vừa được đổi sang lúc ${formattedTime}.`,
            templateKey: 'lesson.rescheduled',
            category: 'booking',
            actionUrl: `/teacher/buoi-hoc/${newLesson.id}`,
            entityType: 'lesson',
            entityId: newLesson.id,
            payload: { starts_at: newLesson.starts_at },
            now,
          });
        }
        if (actor.id !== newLesson.student_id) {
          const studentTz = await recipientTimezone(tx, newLesson.student_id, 'student');
          const formattedTime = formatLessonTimeForTimezone(newLesson.starts_at, studentTz);
          await deliverNotificationAndEmail(tx, {
            userId: newLesson.student_id,
            lessonId: newLesson.id,
            dedupeKey: `lesson:${newLesson.id}:rescheduled:${newLesson.student_id}`,
            title: 'Buổi học đã được đổi lịch',
            body: `Một buổi học trong lịch học của bạn vừa được đổi sang lúc ${formattedTime}.`,
            templateKey: 'lesson.rescheduled',
            category: 'booking',
            actionUrl: `/student/lich-hoc/${newLesson.id}`,
            entityType: 'lesson',
            entityId: newLesson.id,
            payload: { starts_at: newLesson.starts_at },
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
        const needsMeetingContext = this.meetingLinks?.mode() === 'google_calendar';
        if (needsMeetingContext) {
          const participants = await this.lessons.lessonParticipants(tx, newLesson.id);
          postCommit.context = {
            lessonId: newLesson.id,
            teacherId: newLesson.teacher_id,
            startsAt: new Date(newLesson.starts_at),
            endsAt: new Date(newLesson.ends_at),
            ...participants,
          };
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
        finalResult = { status: result.status, body: updatedBody };
      }
    }
    if (postCommit.stage3LessonId) {
      await this.enqueueStage3PreLesson(postCommit.stage3LessonId);
    }
    return finalResult;
  }
}
