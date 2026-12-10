import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithPermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import { AppError, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { canBookRegularLesson, enrollmentFor } from '../academics/academics.public';
import {
  checkFirstPurchaseBooking,
  firstPurchaseBooking,
} from '../academics/first-purchase.policy';
import { appendAudit } from '../audit/audit.public';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import {
  creditBalance,
  expirePastDueCreditLotsInTx,
  reserveCredit,
} from '../billing/billing.public';
import {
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
import type { seriesBookInput, seriesPreviewInput } from './scheduling.dto';
import {
  buildWeeklySeriesDates,
  checkAvailabilitySlot,
  dateTimePartsInTimezone,
  gcdInt,
  maxBookableSeriesItems,
  MINUTE_MS,
  normalizeSeriesWeekdays,
  resolveSchedulingPolicyMs,
  SERIES_DEFAULT_WEEKS,
  seriesEffectiveMaxAdvanceMs,
  validateWeeklySeriesItems,
} from './scheduling.policy';
import type { Lesson } from './scheduling.public';

type PreviewStatus = 'available' | 'conflict' | 'outside_availability' | 'outside_window';

@Injectable()
export class LessonSeriesService {
  private readonly logger = new Logger(LessonSeriesService.name);

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityRepository) private readonly availabilities: AvailabilityRepository,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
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
        `Non-blocking Stage 3 pre-lesson trigger failed for lesson ${bookedLessonId}: ${error instanceof Error ? error.message : 'unknown'}`,
      );
    }
  }

  async preview(actor: Actor, input: z.input<typeof seriesPreviewInput>) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const policyConfig = await this.platformSettings?.getSchedulingPolicy();
    const policy = resolveSchedulingPolicyMs(policyConfig);
    const now = this.clock.now();
    const anchor = new Date(input.anchor_starts_at);
    const weeks = input.weeks ?? SERIES_DEFAULT_WEEKS;
    const effectiveMaxAdvanceMs = seriesEffectiveMaxAdvanceMs(weeks, policyConfig);
    const isSchedulingAdmin = isAdminWithPermission(actor, 'scheduling.manage');

    const {
      enrollment,
      durationMinutes,
      teacherTimezone,
      bufferMinutes,
      maxLessonsPerDay,
      credits,
      dates,
      normalizedWeekdays,
      availRows,
      teacherLessonRows,
      studentLessonRows,
      externalBusyRows,
    } = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'book', false);
      const durationMinutes = await this.lessons.courseDurationForEnrollment(tx, enrollment.id);
      const purchase = await firstPurchaseBooking(tx, enrollment.id);
      checkFirstPurchaseBooking(
        purchase,
        enrollment,
        input.teacher_id,
        purchase?.mentor_required
          ? await this.lessons.teacherDefaultMeetingUrl(tx, input.teacher_id)
          : null,
        this.meetingLinks?.isAutoProvisionEnabled() ?? false,
      );
      if (enrollment.student_id === input.teacher_id)
        throw new AppError(422, 'SELF_BOOKING_NOT_ALLOWED');
      if (!(await this.lessons.activeUserWithRole(tx, enrollment.student_id, 'student')))
        throw new AppError(409, 'INVALID_STATE');

      const teacherProfile = (
        await tx.query<{
          user_id: string;
          timezone: string;
          buffer_minutes: number;
          max_lessons_per_day: number | null;
        }>(
          'SELECT user_id, timezone, buffer_minutes, max_lessons_per_day FROM teacher_profiles WHERE user_id=$1',
          [input.teacher_id],
        )
      ).rows[0];
      if (!teacherProfile) throw new AppError(404, 'NOT_FOUND');
      if (
        !(await this.lessons.isBookableTeacher(tx, input.teacher_id, {
          enrollmentMentorId: enrollment.mentor_id,
          studentId: enrollment.student_id,
          isAdmin: isSchedulingAdmin,
        }))
      )
        throw new AppError(409, 'TEACHER_UNAVAILABLE');

      const teacherTimezone = teacherProfile.timezone || 'Asia/Ho_Chi_Minh';
      const normalizedWeekdays = normalizeSeriesWeekdays(anchor, teacherTimezone, input.weekdays);
      const dates = buildWeeklySeriesDates(
        anchor,
        weeks,
        durationMinutes,
        teacherTimezone,
        normalizedWeekdays,
      );
      const firstStart = dates[0]?.startsAt ?? anchor;
      const lastEnd = dates.at(-1)?.endsAt ?? anchor;

      const credits = await creditBalance(tx, enrollment.id);
      const availRows = await tx.query<{ id: string; starts_at: Date; ends_at: Date }>(
        'SELECT id,starts_at,ends_at FROM teacher_availabilities WHERE teacher_id=$1 AND deleted_at IS NULL AND ends_at>$2 AND starts_at<$3 ORDER BY starts_at,id',
        [input.teacher_id, firstStart, lastEnd],
      );
      const teacherLessonRows = await tx.query<{ starts_at: Date; ends_at: Date }>(
        `SELECT starts_at,ends_at FROM lesson_details
         WHERE teacher_id=$1 AND status<>'cancelled'
           AND ends_at > $2::timestamptz - INTERVAL '2 days'
           AND starts_at < $3::timestamptz + INTERVAL '2 days'`,
        [input.teacher_id, firstStart, lastEnd],
      );
      const studentLessonRows = await tx.query<{ starts_at: Date; ends_at: Date }>(
        `SELECT starts_at,ends_at FROM lesson_details
         WHERE student_id=$1 AND status<>'cancelled' AND ends_at>$2 AND starts_at<$3`,
        [enrollment.student_id, firstStart, lastEnd],
      );
      const externalBusyRows = await tx.query<{ starts_at: Date; ends_at: Date }>(
        `SELECT starts_at,ends_at FROM teacher_external_busy_blocks
         WHERE teacher_id=$1 AND ends_at>$2 AND starts_at<$3`,
        [input.teacher_id, firstStart, lastEnd],
      );
      return {
        enrollment,
        durationMinutes,
        teacherTimezone,
        bufferMinutes: teacherProfile.buffer_minutes ?? 0,
        maxLessonsPerDay: teacherProfile.max_lessons_per_day ?? null,
        credits,
        dates,
        normalizedWeekdays,
        availRows,
        teacherLessonRows,
        studentLessonRows,
        externalBusyRows,
      };
    });

    const durationMs = durationMinutes * MINUTE_MS;
    const bufferMs = bufferMinutes * MINUTE_MS;
    const alignmentStepMs =
      bufferMinutes > 0 ? gcdInt(durationMinutes, bufferMinutes) * MINUTE_MS : durationMs;

    const existingDailyCount = new Map<string, number>();
    for (const row of teacherLessonRows.rows) {
      const { dateKey } = dateTimePartsInTimezone(new Date(row.starts_at), teacherTimezone);
      existingDailyCount.set(dateKey, (existingDailyCount.get(dateKey) ?? 0) + 1);
    }
    const plannedDailyCount = new Map<string, number>();

    const slots = dates.map(({ weekIndex, startsAt, endsAt }) => {
      const delta = startsAt.getTime() - now.getTime();
      if (delta < policy.minAdvanceMs || delta > effectiveMaxAdvanceMs) {
        return {
          week_index: weekIndex,
          starts_at: startsAt.toISOString(),
          ends_at: endsAt.toISOString(),
          availability_id: null,
          status: 'outside_window' as PreviewStatus,
          conflict_reason: 'INVALID_BOOKING_TIME',
        };
      }
      const matchingAvail = availRows.rows.find((row) => {
        const wStart = new Date(row.starts_at),
          wEnd = new Date(row.ends_at);
        return (
          startsAt >= wStart &&
          endsAt <= wEnd &&
          (startsAt.getTime() - wStart.getTime()) % alignmentStepMs === 0
        );
      });
      if (!matchingAvail) {
        return {
          week_index: weekIndex,
          starts_at: startsAt.toISOString(),
          ends_at: endsAt.toISOString(),
          availability_id: null,
          status: 'outside_availability' as PreviewStatus,
          conflict_reason: 'OUTSIDE_AVAILABILITY',
        };
      }
      const hasDirectOverlap =
        teacherLessonRows.rows.some(
          (busy) => new Date(busy.starts_at) < endsAt && new Date(busy.ends_at) > startsAt,
        ) ||
        studentLessonRows.rows.some(
          (busy) => new Date(busy.starts_at) < endsAt && new Date(busy.ends_at) > startsAt,
        );
      if (hasDirectOverlap) {
        return {
          week_index: weekIndex,
          starts_at: startsAt.toISOString(),
          ends_at: endsAt.toISOString(),
          availability_id: matchingAvail.id,
          status: 'conflict' as PreviewStatus,
          conflict_reason: 'SLOT_CONFLICT',
        };
      }
      if (bufferMs > 0) {
        const hasBufferConflict = teacherLessonRows.rows.some((busy) => {
          const bStart = new Date(busy.starts_at).getTime() - bufferMs;
          const bEnd = new Date(busy.ends_at).getTime() + bufferMs;
          return bStart < endsAt.getTime() && bEnd > startsAt.getTime();
        });
        if (hasBufferConflict) {
          return {
            week_index: weekIndex,
            starts_at: startsAt.toISOString(),
            ends_at: endsAt.toISOString(),
            availability_id: matchingAvail.id,
            status: 'conflict' as PreviewStatus,
            conflict_reason: 'BUFFER_CONFLICT',
          };
        }
      }
      const hasExternalBusy = externalBusyRows.rows.some(
        (busy) => new Date(busy.starts_at) < endsAt && new Date(busy.ends_at) > startsAt,
      );
      if (hasExternalBusy) {
        return {
          week_index: weekIndex,
          starts_at: startsAt.toISOString(),
          ends_at: endsAt.toISOString(),
          availability_id: matchingAvail.id,
          status: 'conflict' as PreviewStatus,
          conflict_reason: 'EXTERNAL_CALENDAR_CONFLICT',
        };
      }
      if (maxLessonsPerDay !== null) {
        const { dateKey } = dateTimePartsInTimezone(startsAt, teacherTimezone);
        const dayTotal =
          (existingDailyCount.get(dateKey) ?? 0) + (plannedDailyCount.get(dateKey) ?? 0);
        if (dayTotal >= maxLessonsPerDay) {
          return {
            week_index: weekIndex,
            starts_at: startsAt.toISOString(),
            ends_at: endsAt.toISOString(),
            availability_id: matchingAvail.id,
            status: 'conflict' as PreviewStatus,
            conflict_reason: 'TEACHER_DAILY_CAP_REACHED',
          };
        }
        plannedDailyCount.set(dateKey, (plannedDailyCount.get(dateKey) ?? 0) + 1);
      }
      return {
        week_index: weekIndex,
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        availability_id: matchingAvail.id,
        status: 'available' as PreviewStatus,
        conflict_reason: null,
      };
    });

    const { weekday, localTime } = dateTimePartsInTimezone(anchor, teacherTimezone);
    return {
      enrollment_id: enrollment.id,
      teacher_id: input.teacher_id,
      anchor_starts_at: anchor.toISOString(),
      weekday,
      ...(input.weekdays ? { weekdays: normalizedWeekdays } : {}),
      local_time: localTime,
      weeks_requested: weeks,
      credits_available: credits.available,
      max_bookable_items: maxBookableSeriesItems(credits.available, dates.length),
      onboarding_status: enrollment.onboarding_status,
      onboarding_blocked: !canBookRegularLesson(enrollment.onboarding_status),
      slots,
    };
  }

  async book(actor: Actor, input: z.infer<typeof seriesBookInput>, key: unknown) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const isSchedulingAdmin = isAdminWithPermission(actor, 'scheduling.manage');
    let freshContexts: LessonMeetingContext[] = [];
    let bookedLessonIds: string[] = [];
    const result = await this.idem.execute(
      actor,
      'POST /lesson-series',
      key,
      input,
      async (tx) => {
        const policyConfig = await this.platformSettings?.getSchedulingPolicy();
        const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'book', true);
        if (enrollment.status !== 'active') throw new AppError(409, 'INVALID_STATE');
        if (!canBookRegularLesson(enrollment.onboarding_status))
          throw new AppError(409, 'ONBOARDING_INCOMPLETE');
        const defaultMeetingUrl = await this.lessons.teacherDefaultMeetingUrl(tx, input.teacher_id);
        checkFirstPurchaseBooking(
          await firstPurchaseBooking(tx, enrollment.id),
          enrollment,
          input.teacher_id,
          defaultMeetingUrl,
          this.meetingLinks?.isAutoProvisionEnabled() ?? false,
        );

        if (enrollment.student_id === input.teacher_id)
          throw new AppError(422, 'SELF_BOOKING_NOT_ALLOWED');
        if (!(await this.lessons.activeUserWithRole(tx, enrollment.student_id, 'student')))
          throw new AppError(409, 'INVALID_STATE');
        if (
          !(await this.lessons.isBookableTeacher(tx, input.teacher_id, {
            enrollmentMentorId: enrollment.mentor_id,
            studentId: enrollment.student_id,
            isAdmin: isSchedulingAdmin,
          }))
        )
          throw new AppError(409, 'TEACHER_UNAVAILABLE');

        const now = this.clock.now();
        const anchor = new Date(input.anchor_starts_at);
        const teacherTz = await this.availabilities.teacherTimezone(tx, input.teacher_id);
        const bufferMinutes = await this.lessons.teacherBufferMinutes(tx, input.teacher_id);
        const normalizedWeekdays = normalizeSeriesWeekdays(anchor, teacherTz, input.weekdays);
        validateWeeklySeriesItems(
          anchor,
          input.weeks_requested,
          input.items,
          now,
          policyConfig,
          teacherTz,
          normalizedWeekdays,
        );

        const sortedItems = [...input.items].sort((a, b) => a.week_index - b.week_index);
        const availIds = [...new Set(sortedItems.map((item) => item.availability_id))].sort();
        const availMap = new Map<string, Availability>();
        for (const availId of availIds) {
          availMap.set(availId, await this.availabilities.lock(tx, availId));
        }

        const durationMinutes = await this.lessons.courseDurationForEnrollment(tx, enrollment.id);
        for (const item of sortedItems) {
          const avail = required(availMap.get(item.availability_id));
          if (avail.teacher_id !== input.teacher_id)
            throw new AppError(422, 'OUTSIDE_AVAILABILITY');
          const start = new Date(item.starts_at),
            end = new Date(start.getTime() + durationMinutes * MINUTE_MS);
          checkAvailabilitySlot(
            start,
            end,
            new Date(avail.starts_at),
            new Date(avail.ends_at),
            durationMinutes,
            bufferMinutes,
          );
        }

        await expirePastDueCreditLotsInTx(tx, enrollment.id, now);
        const totalPossibleSlots = input.weeks_requested * normalizedWeekdays.length;
        const balance = await creditBalance(tx, enrollment.id);
        if (sortedItems.length > maxBookableSeriesItems(balance.available, totalPossibleSlots))
          throw new AppError(409, 'INSUFFICIENT_CREDITS');

        const { weekday, localTime } = dateTimePartsInTimezone(anchor, teacherTz);
        const seriesId = randomUUID();
        const seriesRow = required(
          (
            await tx.query<{
              id: string;
              enrollment_id: string;
              teacher_id: string;
              weekday: number;
              local_time: string;
              weeks_requested: number;
              created_at: Date;
            }>(
              `INSERT INTO booking_series(id,enrollment_id,teacher_id,weekday,local_time,weeks_requested,items_per_week,weekdays,created_by,created_at)
               VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
               RETURNING id,enrollment_id,teacher_id,weekday,local_time,weeks_requested,created_at`,
              [
                seriesId,
                enrollment.id,
                input.teacher_id,
                weekday,
                localTime,
                input.weeks_requested,
                normalizedWeekdays.length,
                normalizedWeekdays,
                actor.id,
                now,
              ],
            )
          ).rows[0],
        );

        const lessonIds: string[] = [];
        for (const item of sortedItems) {
          const itemMeetingUrl = this.meetingLinks
            ? this.meetingLinks.resolveInTransactionUrl(defaultMeetingUrl)
            : defaultMeetingUrl;
          const itemStart = new Date(item.starts_at);
          const itemEnd = new Date(itemStart.getTime() + durationMinutes * MINUTE_MS);
          await this.lessons.checkTeacherBufferAndDailyCap(
            tx,
            input.teacher_id,
            itemStart,
            itemEnd,
            null,
          );
          const created = await this.lessons.create(
            tx,
            enrollment.id,
            item.availability_id,
            itemStart,
            'regular',
            itemMeetingUrl,
            durationMinutes,
          );
          await reserveCredit(tx, actor, enrollment.id, created.id, now);
          await tx.query(
            `INSERT INTO lesson_series_items(lesson_id,series_id,week_index,created_at) VALUES($1,$2,$3,$4)`,
            [created.id, seriesId, item.week_index, now],
          );
          await scheduleLessonReminders(tx, created, now);
          lessonIds.push(created.id);
        }

        const lessons: Lesson[] = [];
        for (const lessonId of lessonIds) {
          lessons.push(await this.lessons.find(tx, lessonId));
        }
        const credits = await creditBalance(tx, enrollment.id);
        if (actor.id !== input.teacher_id) {
          const firstLesson = lessons[0];
          const formattedFirst = firstLesson
            ? formatLessonTimeForTimezone(
                firstLesson.starts_at,
                await recipientTimezone(tx, input.teacher_id, 'teacher'),
              )
            : null;
          await deliverNotificationAndEmail(tx, {
            userId: input.teacher_id,
            lessonId: firstLesson?.id ?? null,
            dedupeKey: `series:${seriesId}:booked:${input.teacher_id}`,
            title: 'Chuỗi buổi học hàng tuần mới',
            body: formattedFirst
              ? `Bạn có chuỗi ${lessons.length} buổi học hàng tuần mới vừa được đặt, bắt đầu lúc ${formattedFirst}.`
              : `Bạn có chuỗi ${lessons.length} buổi học hàng tuần mới vừa được đặt.`,
            templateKey: 'lesson.booked',
            category: 'booking',
            actionUrl: firstLesson ? `/teacher/buoi-hoc/${firstLesson.id}` : '/teacher',
            entityType: 'lesson',
            entityId: firstLesson?.id ?? null,
            payload: {
              series_id: seriesId,
              lessons_count: lessons.length,
              starts_at: firstLesson?.starts_at,
            },
            now,
          });
        }
        if (actor.id !== enrollment.student_id) {
          const firstLesson = lessons[0];
          const formattedFirst = firstLesson
            ? formatLessonTimeForTimezone(
                firstLesson.starts_at,
                await recipientTimezone(tx, enrollment.student_id, 'student'),
              )
            : null;
          await deliverNotificationAndEmail(tx, {
            userId: enrollment.student_id,
            lessonId: firstLesson?.id ?? null,
            dedupeKey: `series:${seriesId}:booked:${enrollment.student_id}`,
            title: 'Chuỗi buổi học hàng tuần mới',
            body: formattedFirst
              ? `Chuỗi ${lessons.length} buổi học hàng tuần mới vừa được đặt cho lịch học của bạn, bắt đầu lúc ${formattedFirst}.`
              : `Chuỗi ${lessons.length} buổi học hàng tuần mới vừa được đặt cho lịch học của bạn.`,
            templateKey: 'lesson.booked',
            category: 'booking',
            actionUrl: firstLesson ? `/student/lich-hoc/${firstLesson.id}` : '/student/lich-hoc',
            entityType: 'lesson',
            entityId: firstLesson?.id ?? null,
            payload: {
              series_id: seriesId,
              lessons_count: lessons.length,
              starts_at: firstLesson?.starts_at,
            },
            now,
          });
        }
        await appendAudit(tx, actor, 'lesson_series.booked', 'booking_series', seriesId, {
          version: 1,
        });
        bookedLessonIds = lessonIds;
        const needsMeetingContext = this.meetingLinks?.mode() === 'google_calendar';
        if (needsMeetingContext && lessons[0]) {
          const participants = await this.lessons.lessonParticipants(tx, lessons[0].id);
          freshContexts = lessons.map((lesson) => ({
            lessonId: lesson.id,
            teacherId: lesson.teacher_id,
            startsAt: new Date(lesson.starts_at),
            endsAt: new Date(lesson.ends_at),
            ...participants,
          }));
        }
        return {
          status: 201,
          body: {
            id: seriesRow.id,
            enrollment_id: seriesRow.enrollment_id,
            teacher_id: seriesRow.teacher_id,
            weekday: seriesRow.weekday,
            ...(input.weekdays ? { weekdays: normalizedWeekdays } : {}),
            local_time: seriesRow.local_time,
            weeks_requested: seriesRow.weeks_requested,
            created_at: seriesRow.created_at,
            lessons,
            credits,
          },
        };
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
    let finalResult = result;
    if (freshContexts.length > 0 && this.meetingLinks) {
      const updates: Array<{
        lessonId: string;
        meetingUrl: string;
        providerEventId: string | null;
      }> = [];
      for (const ctx of freshContexts) {
        const provisioned = await this.meetingLinks.provisionForBookedLesson(ctx);
        if (provisioned) {
          updates.push({
            lessonId: ctx.lessonId,
            meetingUrl: provisioned.meetingUrl,
            providerEventId: provisioned.providerEventId,
          });
        }
      }
      if (updates.length > 0) {
        const updateMap = new Map<string, Lesson>();
        const updatedBody = await this.db.transaction(async (tx) => {
          for (const upd of updates) {
            updateMap.set(
              upd.lessonId,
              await this.lessons.attachProvisionedMeeting(
                tx,
                upd.lessonId,
                upd.meetingUrl,
                upd.providerEventId,
              ),
            );
          }
          const prev = result.body as Record<string, unknown> & { lessons: Lesson[] };
          const nextLessons = prev.lessons.map((lesson) => updateMap.get(lesson.id) ?? lesson);
          const payload = { ...prev, lessons: nextLessons };
          await this.idem.updateResponseBody(
            tx,
            actor,
            'POST /lesson-series',
            key,
            result.status,
            payload,
          );
          return payload;
        });
        finalResult = { status: result.status, body: updatedBody };
      }
    }
    for (const lessonId of bookedLessonIds) {
      await this.enqueueStage3PreLesson(lessonId);
    }
    return finalResult;
  }
}
