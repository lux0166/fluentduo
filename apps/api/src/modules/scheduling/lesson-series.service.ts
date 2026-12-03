import { randomUUID } from 'node:crypto';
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
import { AppError, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
import { canBookRegularLesson, enrollmentFor } from '../academics/academics.public';
import {
  checkFirstPurchaseBooking,
  firstPurchaseBooking,
} from '../academics/first-purchase.policy';
import { appendAudit } from '../audit/audit.public';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import { creditBalance, reserveCredit } from '../billing/billing.public';
import {
  deliverNotificationAndEmail,
  scheduleLessonReminders,
} from '../notifications/notifications.public';
import { AvailabilityRepository } from './availability.repository';
import type { Availability } from './availability.repository';
import { LessonRepository } from './lesson.repository';
import { MeetingLinkService } from './meeting-link.service';
import type { LessonMeetingContext } from './meeting-link.service';
import type { seriesBookInput, seriesPreviewInput } from './scheduling.dto';
import {
  buildWeeklySeriesDates,
  checkAvailabilitySlot,
  dateTimePartsInTimezone,
  dayBoundsInTimezone,
  isValidIanaTimezone,
  maxBookableSeriesItems,
  MINUTE_MS,
  resolveSchedulingPolicyMs,
  SERIES_MAX_WEEKS,
  validateWeeklySeriesItems,
} from './scheduling.policy';
import type { Lesson } from './scheduling.public';

type PreviewStatus = 'available' | 'conflict' | 'outside_availability' | 'outside_window';

@Injectable()
export class LessonSeriesService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityRepository) private readonly availabilities: AvailabilityRepository,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
    @Optional() @Inject(MeetingLinkService) private readonly meetingLinks?: MeetingLinkService,
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
    @Optional() @Inject(RealtimeBusService) private readonly realtime?: RealtimeBusService,
  ) {}

  async preview(actor: Actor, input: z.input<typeof seriesPreviewInput>) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const policy = resolveSchedulingPolicyMs(await this.platformSettings?.getSchedulingPolicy());
    const now = this.clock.now();
    const anchor = new Date(input.anchor_starts_at);
    const weeks = input.weeks ?? SERIES_MAX_WEEKS;

    const {
      enrollment,
      durationMinutes,
      teacherTimezone,
      bufferMinutes,
      maxLessonsPerDay,
      credits,
      availRows,
      busyRows,
      externalBusyRows,
    } = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const enrollment = await enrollmentFor(tx, actor, input.enrollment_id, 'book', false);
      const durationMinutes = await this.lessons.courseDurationForEnrollment(tx, enrollment.id);
      const dates = buildWeeklySeriesDates(anchor, weeks, durationMinutes);
      const firstStart = dates[0]?.startsAt ?? anchor;
      const lastEnd = dates.at(-1)?.endsAt ?? anchor;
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
      if (!(await this.lessons.activeUserWithRole(tx, input.teacher_id, 'teacher')))
        throw new AppError(409, 'TEACHER_UNAVAILABLE');

      const teacherTimezone =
        teacherProfile.timezone && isValidIanaTimezone(teacherProfile.timezone)
          ? teacherProfile.timezone
          : 'Asia/Ho_Chi_Minh';
      const bufferMinutes = teacherProfile.buffer_minutes ?? 0;
      const bufferMs = bufferMinutes * MINUTE_MS;
      const firstDayKey = dateTimePartsInTimezone(firstStart, teacherTimezone).dateKey;
      const lastDayKey = dateTimePartsInTimezone(lastEnd, teacherTimezone).dateKey;
      const busyQueryStart = new Date(
        dayBoundsInTimezone(firstDayKey, teacherTimezone).dayStartUtc.getTime() - bufferMs,
      );
      const busyQueryEnd = new Date(
        dayBoundsInTimezone(lastDayKey, teacherTimezone).dayEndUtc.getTime() + bufferMs,
      );

      const credits = await creditBalance(tx, enrollment.id);
      const availRows = await tx.query<{ id: string; starts_at: Date; ends_at: Date }>(
        'SELECT id,starts_at,ends_at FROM teacher_availabilities WHERE teacher_id=$1 AND ends_at>$2 AND starts_at<$3 ORDER BY starts_at,id',
        [input.teacher_id, firstStart, lastEnd],
      );
      const busyRows = await tx.query<{
        teacher_id: string;
        student_id: string;
        starts_at: Date;
        ends_at: Date;
      }>(
        `SELECT teacher_id, student_id, starts_at, ends_at
         FROM lesson_details
         WHERE status <> 'cancelled'
           AND (teacher_id=$1 OR student_id=$1 OR student_id=$2 OR teacher_id=$2)
           AND ends_at > $3
           AND starts_at < $4`,
        [input.teacher_id, enrollment.student_id, busyQueryStart, busyQueryEnd],
      );
      const externalBusyRows = await tx.query<{ starts_at: Date; ends_at: Date }>(
        `SELECT starts_at, ends_at
         FROM teacher_external_busy_blocks
         WHERE teacher_id = $1 AND ends_at > $2 AND starts_at < $3`,
        [input.teacher_id, firstStart, lastEnd],
      );
      return {
        enrollment,
        durationMinutes,
        teacherTimezone,
        bufferMinutes,
        maxLessonsPerDay: teacherProfile.max_lessons_per_day ?? null,
        credits,
        availRows,
        busyRows,
        externalBusyRows,
      };
    });

    const dates = buildWeeklySeriesDates(anchor, weeks, durationMinutes);
    const durationMs = durationMinutes * MINUTE_MS;
    const bufferMs = bufferMinutes * MINUTE_MS;
    const teacherDayCount = new Map<string, number>();
    for (const busy of busyRows.rows) {
      if (busy.teacher_id === input.teacher_id) {
        const dayKey = dateTimePartsInTimezone(new Date(busy.starts_at), teacherTimezone).dateKey;
        teacherDayCount.set(dayKey, (teacherDayCount.get(dayKey) ?? 0) + 1);
      }
    }
    const slots = dates.map(({ weekIndex, startsAt, endsAt }) => {
      const delta = startsAt.getTime() - now.getTime();
      if (delta < policy.minAdvanceMs || delta > policy.maxAdvanceMs) {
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
          (startsAt.getTime() - wStart.getTime()) % durationMs === 0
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
      const hasLessonOverlap = busyRows.rows.some((busy) => {
        const busyStart = new Date(busy.starts_at).getTime();
        const busyEnd = new Date(busy.ends_at).getTime();
        const padMs = busy.teacher_id === input.teacher_id ? bufferMs : 0;
        return busyStart - padMs < endsAt.getTime() && busyEnd + padMs > startsAt.getTime();
      });
      if (hasLessonOverlap) {
        return {
          week_index: weekIndex,
          starts_at: startsAt.toISOString(),
          ends_at: endsAt.toISOString(),
          availability_id: matchingAvail.id,
          status: 'conflict' as PreviewStatus,
          conflict_reason: 'SLOT_CONFLICT',
        };
      }
      const hasExternalOverlap = externalBusyRows.rows.some(
        (eb) =>
          new Date(eb.starts_at).getTime() < endsAt.getTime() &&
          new Date(eb.ends_at).getTime() > startsAt.getTime(),
      );
      if (hasExternalOverlap) {
        return {
          week_index: weekIndex,
          starts_at: startsAt.toISOString(),
          ends_at: endsAt.toISOString(),
          availability_id: matchingAvail.id,
          status: 'conflict' as PreviewStatus,
          conflict_reason: 'SLOT_CONFLICT',
        };
      }
      if (maxLessonsPerDay !== null) {
        const slotDayKey = dateTimePartsInTimezone(startsAt, teacherTimezone).dateKey;
        if ((teacherDayCount.get(slotDayKey) ?? 0) >= maxLessonsPerDay) {
          return {
            week_index: weekIndex,
            starts_at: startsAt.toISOString(),
            ends_at: endsAt.toISOString(),
            availability_id: matchingAvail.id,
            status: 'conflict' as PreviewStatus,
            conflict_reason: 'DAILY_LESSON_LIMIT_REACHED',
          };
        }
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
      local_time: localTime,
      weeks_requested: weeks,
      credits_available: credits.available,
      max_bookable_items: maxBookableSeriesItems(credits.available, weeks),
      onboarding_status: enrollment.onboarding_status,
      onboarding_blocked: !canBookRegularLesson(enrollment.onboarding_status),
      slots,
    };
  }

  async book(actor: Actor, input: z.infer<typeof seriesBookInput>, key: unknown) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    let freshContexts: LessonMeetingContext[] = [];
    const realtimeEvents: Array<{ userId: string; payload: Record<string, unknown> }> = [];
    let postCommitEmail: {
      seriesId: string;
      participants: LessonEmailParticipants;
      lessons: Array<{
        id: string;
        startsAt: Date | string;
        endsAt: Date | string;
        meetingUrl: string | null;
      }>;
    } | null = null;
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
        if (!(await this.lessons.activeUserWithRole(tx, input.teacher_id, 'teacher')))
          throw new AppError(409, 'TEACHER_UNAVAILABLE');

        const now = this.clock.now();
        const anchor = new Date(input.anchor_starts_at);
        validateWeeklySeriesItems(anchor, input.weeks_requested, input.items, now, policyConfig);

        const sortedItems = [...input.items].sort((a, b) => a.week_index - b.week_index);
        const availIds = [...new Set(sortedItems.map((item) => item.availability_id))].sort();
        const availMap = new Map<string, Availability>();
        for (const availId of availIds) {
          availMap.set(availId, await this.availabilities.lock(tx, availId));
        }

        const durationMinutes = await this.lessons.courseDurationForEnrollment(tx, enrollment.id);
        const teacherTz = await this.availabilities.teacherTimezone(tx, input.teacher_id);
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
          );
        }

        const balance = await creditBalance(tx, enrollment.id);
        if (sortedItems.length > maxBookableSeriesItems(balance.available, input.weeks_requested))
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
              `INSERT INTO booking_series(id,enrollment_id,teacher_id,weekday,local_time,weeks_requested,created_by,created_at)
               VALUES($1,$2,$3,$4,$5,$6,$7,$8)
               RETURNING id,enrollment_id,teacher_id,weekday,local_time,weeks_requested,created_at`,
              [
                seriesId,
                enrollment.id,
                input.teacher_id,
                weekday,
                localTime,
                input.weeks_requested,
                actor.id,
                now,
              ],
            )
          ).rows[0],
        );

        await this.lessons.lockScheduleParticipants(tx, [enrollment.student_id, input.teacher_id]);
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
          await reserveCredit(tx, actor, enrollment.id, created.id);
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
          await deliverNotificationAndEmail(tx, {
            userId: input.teacher_id,
            lessonId: lessons[0]?.id ?? null,
            dedupeKey: `series:${seriesId}:booked:${input.teacher_id}`,
            title: 'Chuỗi buổi học hàng tuần mới',
            body: `Bạn có chuỗi ${lessons.length} buổi học hàng tuần mới vừa được đặt.`,
            templateKey: 'lesson_series.booked',
            category: 'booking',
            payload: {
              series_id: seriesId,
              lesson_count: lessons.length,
              starts_at: lessons[0]?.starts_at,
            },
            now,
          });
          realtimeEvents.push({
            userId: input.teacher_id,
            payload: {
              lesson_id: lessons[0]?.id ?? null,
              series_id: seriesId,
              kind: 'lesson_series.booked',
            },
          });
        }
        if (actor.id !== enrollment.student_id) {
          await deliverNotificationAndEmail(tx, {
            userId: enrollment.student_id,
            lessonId: lessons[0]?.id ?? null,
            dedupeKey: `series:${seriesId}:booked:${enrollment.student_id}`,
            title: 'Chuỗi buổi học hàng tuần mới',
            body: `Chuỗi ${lessons.length} buổi học hàng tuần mới vừa được đặt cho lịch học của bạn.`,
            templateKey: 'lesson_series.booked',
            category: 'booking',
            payload: {
              series_id: seriesId,
              lesson_count: lessons.length,
              starts_at: lessons[0]?.starts_at,
            },
            now,
          });
          realtimeEvents.push({
            userId: enrollment.student_id,
            payload: {
              lesson_id: lessons[0]?.id ?? null,
              series_id: seriesId,
              kind: 'lesson_series.booked',
            },
          });
        }
        await appendAudit(tx, actor, 'lesson_series.booked', 'booking_series', seriesId, {
          version: 1,
        });
        const needsMeetingContext = this.meetingLinks?.mode() === 'google_calendar';
        const needsEmailContext = isTransactionalEmailEnabled(this.config);
        if ((needsMeetingContext || needsEmailContext) && lessons[0]) {
          const participants = await this.lessons.lessonParticipants(tx, lessons[0].id);
          if (needsMeetingContext) {
            freshContexts = lessons.map((lesson) => ({
              lessonId: lesson.id,
              teacherId: lesson.teacher_id,
              startsAt: new Date(lesson.starts_at),
              endsAt: new Date(lesson.ends_at),
              ...participants,
            }));
          }
          if (needsEmailContext) {
            postCommitEmail = {
              seriesId,
              participants,
              lessons: lessons.map((lesson) => ({
                id: lesson.id,
                startsAt: lesson.starts_at,
                endsAt: lesson.ends_at,
                meetingUrl: lesson.meeting_url ?? null,
              })),
            };
          }
        }
        return {
          status: 201,
          body: {
            id: seriesRow.id,
            enrollment_id: seriesRow.enrollment_id,
            teacher_id: seriesRow.teacher_id,
            weekday: seriesRow.weekday,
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
        if (postCommitEmail) {
          const emailCtx = postCommitEmail as {
            seriesId: string;
            participants: LessonEmailParticipants;
            lessons: Array<{
              id: string;
              startsAt: Date | string;
              endsAt: Date | string;
              meetingUrl: string | null;
            }>;
          };
          emailCtx.lessons = updatedBody.lessons.map((lesson) => ({
            id: lesson.id,
            startsAt: lesson.starts_at,
            endsAt: lesson.ends_at,
            meetingUrl: lesson.meeting_url ?? null,
          }));
        }
        finalResult = { status: result.status, body: updatedBody };
      }
    }
    if (this.realtime && realtimeEvents.length > 0) {
      for (const evt of realtimeEvents) {
        await this.realtime.publishAfterCommit(evt.userId, 'notification.created', evt.payload);
      }
    }
    if (postCommitEmail && isTransactionalEmailEnabled(this.config)) {
      const emailContext = postCommitEmail as {
        seriesId: string;
        participants: LessonEmailParticipants;
        lessons: Array<{
          id: string;
          startsAt: Date | string;
          endsAt: Date | string;
          meetingUrl: string | null;
        }>;
      };
      await dispatchLessonScheduledEmails(this.config.env, {
        kind: 'series',
        targetId: emailContext.seriesId,
        participants: emailContext.participants,
        lessons: emailContext.lessons,
      });
    }
    return finalResult;
  }
}
