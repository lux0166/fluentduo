import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import type { Transaction } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithPermission, requireRole } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import {
  dispatchLessonCancelledEmails,
  isTransactionalEmailEnabled,
} from '../../shared/email/transactional-email';
import type { LessonEmailParticipants } from '../../shared/email/transactional-email';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { validateMeetingUrl } from '../../shared/validation/meeting-url';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { RealtimeBusService } from '../../shared/realtime/realtime-bus.service';
import { settleCredit } from '../billing/billing.public';
import { appendAudit } from '../audit/audit.public';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import {
  cancelLessonReminders,
  deliverNotification,
  deliverNotificationAndEmail,
} from '../notifications/notifications.public';
import { LessonNotesService } from '../learning/learning.public';
import { AvailabilityRepository } from './availability.repository';
import { LessonRepository } from './lesson.repository';
import { MeetingLinkService } from './meeting-link.service';
import { canManageLesson, lessonFor } from './scheduling.public';
import { cancellationKind, checkCompletionTime } from './scheduling.policy';
import type {
  bulkMeetingLinkInput,
  cancellationInput,
  completionInput,
  meetingInput,
} from './scheduling.dto';

export const MAX_BULK_MEETING_LINK_LESSONS = 1000;

@Injectable()
export class LessonStateService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(AvailabilityRepository) private readonly availabilities: AvailabilityRepository,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
    @Inject(LessonNotesService) private readonly notes: LessonNotesService,
    @Optional() @Inject(MeetingLinkService) private readonly meetingLinks?: MeetingLinkService,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
    @Optional() @Inject(RealtimeBusService) private readonly realtime?: RealtimeBusService,
  ) {}
  private async lock(
    tx: Transaction,
    actor: Actor,
    id: string,
    permission: 'read' | 'teach' | 'manage' = 'read',
  ) {
    const ref = await this.lessons.reference(tx, actor, id, permission);
    // The enrollment is locked before availability and lesson for every settlement.
    await tx.query('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE', [ref.enrollment_id]);
    await this.availabilities.lock(tx, ref.availability_id);
    return lessonFor(tx, actor, id, permission, true);
  }
  async cancel(actor: Actor, id: string, input: z.infer<typeof cancellationInput>, key: unknown) {
    if (
      !isAdminWithPermission(actor, 'scheduling.manage') &&
      !actor.roles.includes('teacher') &&
      !actor.roles.includes('student')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const postCommit: {
      cancelledProviderEventId: string | null;
      cancelledTeacherId: string | null;
      email: {
        lessonId: string;
        participants: LessonEmailParticipants;
        startsAt: Date | string;
        endsAt: Date | string;
        reason: string;
        policy: 'refundable' | 'late';
      } | null;
      realtimeEvents: Array<{ userId: string; payload: Record<string, unknown> }>;
    } = {
      cancelledProviderEventId: null,
      cancelledTeacherId: null,
      email: null,
      realtimeEvents: [],
    };
    const result = await this.idem.execute(
      actor,
      `POST /lessons/${id}/cancellations`,
      key,
      input,
      async (tx) => {
        const policyConfig = await this.platformSettings?.getSchedulingPolicy();
        const row = await this.lock(tx, actor, id);
        checkVersion(row.version, input.version);
        if (row.status !== 'scheduled') throw new AppError(409, 'INVALID_STATE');
        const center = canManageLesson(actor, row);
        const isStudent = actor.roles.includes('student') && row.student_id === actor.id;
        if (!center && !isStudent) throw new AppError(404, 'NOT_FOUND');
        postCommit.cancelledProviderEventId = await this.lessons.providerEventId(tx, row.id);
        postCommit.cancelledTeacherId = row.teacher_id;
        const now = this.clock.now();
        const kind = cancellationKind(
          !center,
          new Date(row.starts_at),
          now,
          input.accept_late_charge,
          policyConfig,
        );
        const updated = await this.lessons.cancel(tx, row, input.reason, kind, now, actor.id);
        const credits = await settleCredit(tx, actor, row.enrollment_id, row.id, kind);
        await cancelLessonReminders(tx, row.id);
        if (actor.id !== row.teacher_id) {
          await deliverNotificationAndEmail(tx, {
            userId: row.teacher_id,
            lessonId: row.id,
            dedupeKey: `lesson:${row.id}:cancelled:${row.teacher_id}`,
            title: 'Buổi học đã bị hủy',
            body: 'Một buổi học trong lịch dạy của bạn vừa bị hủy.',
            templateKey: 'lesson.cancelled',
            category: 'booking',
            payload: { starts_at: row.starts_at },
            now,
          });
          postCommit.realtimeEvents.push({
            userId: row.teacher_id,
            payload: {
              lesson_id: row.id,
              kind: 'lesson.cancelled',
              starts_at: row.starts_at,
            },
          });
        }
        if (actor.id !== row.student_id) {
          await deliverNotificationAndEmail(tx, {
            userId: row.student_id,
            lessonId: row.id,
            dedupeKey: `lesson:${row.id}:cancelled:${row.student_id}`,
            title: 'Buổi học đã bị hủy',
            body: 'Một buổi học trong lịch học của bạn vừa bị hủy.',
            templateKey: 'lesson.cancelled',
            category: 'booking',
            payload: { starts_at: row.starts_at },
            now,
          });
          postCommit.realtimeEvents.push({
            userId: row.student_id,
            payload: {
              lesson_id: row.id,
              kind: 'lesson.cancelled',
              starts_at: row.starts_at,
            },
          });
        }
        await appendAudit(tx, actor, 'lesson.cancelled', 'lesson', id, {
          previous_version: row.version,
          version: updated.version,
          reason: input.reason,
          policy: kind === 'release' ? 'refundable' : 'late',
        });
        if (isTransactionalEmailEnabled(this.config)) {
          postCommit.email = {
            lessonId: row.id,
            participants: await this.lessons.lessonParticipants(tx, row.id),
            startsAt: row.starts_at,
            endsAt: row.ends_at,
            reason: input.reason,
            policy: kind === 'release' ? 'refundable' : 'late',
          };
        }
        return { status: 200, body: { ...updated, credits } };
      },
      async (tx) => {
        if (
          !isAdminWithPermission(actor, 'scheduling.manage') &&
          !actor.roles.includes('teacher') &&
          !actor.roles.includes('student')
        ) {
          throw new AppError(403, 'FORBIDDEN');
        }
        await this.lock(tx, actor, id);
      },
    );
    if (this.realtime && postCommit.realtimeEvents.length > 0) {
      for (const evt of postCommit.realtimeEvents) {
        await this.realtime.publishAfterCommit(evt.userId, 'notification.created', evt.payload);
      }
    }
    if (postCommit.cancelledProviderEventId && this.meetingLinks) {
      await this.meetingLinks.deleteProviderEvent(
        postCommit.cancelledProviderEventId,
        postCommit.cancelledTeacherId ?? undefined,
      );
    }
    if (postCommit.email && isTransactionalEmailEnabled(this.config)) {
      await dispatchLessonCancelledEmails(this.config.env, postCommit.email);
    }
    return result;
  }
  complete(actor: Actor, id: string, input: z.infer<typeof completionInput>, key: unknown) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.idem.execute(
      actor,
      `POST /lessons/${id}/completions`,
      key,
      input,
      async (tx) => {
        const policyConfig = await this.platformSettings?.getSchedulingPolicy();
        const row = await this.lock(tx, actor, id, 'manage');
        checkVersion(row.version, input.version);
        if (row.status !== 'scheduled') throw new AppError(409, 'INVALID_STATE');
        const now = this.clock.now();
        checkCompletionTime(
          input.attendance,
          new Date(row.starts_at),
          new Date(row.ends_at),
          now,
          policyConfig,
        );
        const updated = await this.lessons.complete(tx, row, input.attendance, now);
        const credits = await settleCredit(tx, actor, row.enrollment_id, row.id, 'consume');
        await cancelLessonReminders(
          tx,
          row.id,
          updated.status === 'completed' ? 'reminder' : 'all',
        );
        await this.notes.complete(tx, actor, id, input.summary, updated);
        await deliverNotification(tx, {
          userId: row.student_id,
          lessonId: row.id,
          dedupeKey: `lesson:${row.id}:completed:${row.student_id}`,
          title:
            input.attendance === 'attended'
              ? 'Buổi học đã hoàn thành'
              : 'Cập nhật điểm danh buổi học',
          body:
            input.attendance === 'attended'
              ? 'Giáo viên đã xác nhận hoàn thành buổi học và lưu tổng kết cho bạn.'
              : 'Giáo viên đã ghi nhận vắng mặt cho buổi học này.',
          now,
        });
        await appendAudit(tx, actor, 'lesson.completed', 'lesson', id, {
          previous_version: row.version,
          version: updated.version,
          attendance: input.attendance,
        });
        return { status: 200, body: { ...updated, credits } };
      },
      async (tx) => {
        if (
          !isAdminWithPermission(actor, 'scheduling.manage') &&
          !actor.roles.includes('teacher')
        ) {
          throw new AppError(403, 'FORBIDDEN');
        }
        await this.lock(tx, actor, id, 'manage');
      },
    );
  }
  meeting(actor: Actor, id: string, input: z.infer<typeof meetingInput>) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return (async () => {
      const allowedHosts =
        (await this.platformSettings?.getAllowedMeetingHostsCsv()) ?? this.config.env.MEETING_HOSTS;
      const meetingUrl = validateMeetingUrl(input.meeting_url, allowedHosts);
      return this.db.transaction(async (tx) => {
        const row = await this.lock(tx, actor, id, 'manage');
        checkVersion(row.version, input.version);
        if (row.status !== 'scheduled') throw new AppError(409, 'INVALID_STATE');
        const updated = await this.lessons.meeting(tx, row, meetingUrl);
        await appendAudit(tx, actor, 'lesson.meeting_updated', 'lesson', id, {
          previous_version: row.version,
          version: updated.version,
        });
        if (actor.id !== row.student_id) {
          await deliverNotification(tx, {
            userId: row.student_id,
            lessonId: row.id,
            dedupeKey: `lesson:${row.id}:meeting:${updated.version}:${row.student_id}`,
            title: 'Đã cập nhật liên kết buổi học',
            body: 'Giáo viên đã cập nhật liên kết phòng học trực tuyến cho buổi học sắp tới.',
            now: this.clock.now(),
          });
        }
        return updated;
      });
    })();
  }
  private async assertActiveTeacher(tx: Transaction, userId: string): Promise<void> {
    const active = await tx.query(
      `SELECT u.id FROM users u JOIN user_roles r ON r.user_id=u.id WHERE u.id=$1 AND u.status='active' AND NOT u.must_change_password AND r.role='teacher'`,
      [userId],
    );
    if (!active.rows.length) throw new AppError(403, 'FORBIDDEN');
  }
  bulkApplyMeetingLink(actor: Actor, input: z.infer<typeof bulkMeetingLinkInput>, key: unknown) {
    requireRole(actor, 'teacher');
    return this.idem.execute(
      actor,
      'POST /lessons/bulk-meeting-link',
      key,
      input,
      async (tx) => {
        await this.assertActiveTeacher(tx, actor.id);
        const allowedHosts =
          (await this.platformSettings?.getAllowedMeetingHostsCsv()) ??
          this.config.env.MEETING_HOSTS;
        const profile = (
          await tx.query<{ default_meeting_url: string | null }>(
            'SELECT default_meeting_url FROM teacher_profiles WHERE user_id=$1 FOR SHARE',
            [actor.id],
          )
        ).rows[0];
        const rawUrl =
          input.meeting_url !== undefined
            ? input.meeting_url
            : (profile?.default_meeting_url ?? null);
        if (!rawUrl) throw new AppError(422, 'DEFAULT_MEETING_URL_NOT_SET');
        const targetUrl = validateMeetingUrl(rawUrl, allowedHosts);

        const now = this.clock.now();
        const preSkippedRow = (
          await tx.query<{ count: string }>(
            input.only_missing
              ? `SELECT COUNT(*)::text AS count
                 FROM lesson_details l
                 WHERE l.teacher_id=$1
                   AND l.student_id<>$1
                   AND l.status='scheduled'
                   AND l.ends_at >= $2
                   AND l.meeting_url IS NOT NULL
                   AND l.meeting_url <> ''`
              : `SELECT COUNT(*)::text AS count
                 FROM lesson_details l
                 WHERE l.teacher_id=$1
                   AND l.student_id<>$1
                   AND l.status='scheduled'
                   AND l.ends_at >= $2
                   AND l.meeting_url = $3`,
            input.only_missing ? [actor.id, now] : [actor.id, now, targetUrl],
          )
        ).rows[0];
        const preSkippedCount = Number(preSkippedRow?.count ?? 0);

        const candidates = await tx.query<{
          id: string;
          enrollment_id: string;
          availability_id: string;
        }>(
          input.only_missing
            ? `SELECT l.id, l.enrollment_id, l.availability_id
               FROM lesson_details l
               WHERE l.teacher_id=$1
                 AND l.student_id<>$1
                 AND l.status='scheduled'
                 AND l.ends_at >= $2
                 AND (l.meeting_url IS NULL OR l.meeting_url = '')
               ORDER BY l.starts_at ASC, l.id ASC
               LIMIT $3`
            : `SELECT l.id, l.enrollment_id, l.availability_id
               FROM lesson_details l
               WHERE l.teacher_id=$1
                 AND l.student_id<>$1
                 AND l.status='scheduled'
                 AND l.ends_at >= $2
                 AND l.meeting_url IS DISTINCT FROM $3
               ORDER BY l.starts_at ASC, l.id ASC
               LIMIT $4`,
          input.only_missing
            ? [actor.id, now, MAX_BULK_MEETING_LINK_LESSONS + 1]
            : [actor.id, now, targetUrl, MAX_BULK_MEETING_LINK_LESSONS + 1],
        );
        if (candidates.rows.length > MAX_BULK_MEETING_LINK_LESSONS) {
          throw new AppError(422, 'INVALID_TIME_RANGE');
        }
        if (!candidates.rows.length) {
          return {
            status: 200,
            body: { updated_count: 0, skipped_count: preSkippedCount, lesson_ids: [] },
          };
        }

        // Canonical lock order: enrollments -> teacher_availabilities -> lessons (lesson_schedule_guard compatibility).
        const enrollmentIds = [...new Set(candidates.rows.map((r) => r.enrollment_id))].sort();
        const availabilityIds = [...new Set(candidates.rows.map((r) => r.availability_id))].sort();
        const candidateIds = candidates.rows.map((r) => r.id);

        await tx.query(
          'SELECT id FROM enrollments WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
          [enrollmentIds],
        );
        await tx.query(
          'SELECT id FROM teacher_availabilities WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
          [availabilityIds],
        );
        const lockedLessons = await tx.query<{
          id: string;
          enrollment_id: string;
          student_id: string;
          status: string;
          ends_at: Date;
          meeting_url: string | null;
          version: number;
        }>(
          `SELECT l.id, l.enrollment_id, e.student_id, l.status,
                  l.starts_at + (l.duration_minutes * INTERVAL '1 minute') AS ends_at,
                  l.meeting_url, l.version
           FROM lessons l
           JOIN enrollments e ON e.id = l.enrollment_id
           JOIN teacher_availabilities a ON a.id = l.availability_id
           WHERE l.id = ANY($1::uuid[])
             AND a.teacher_id = $2
             AND e.student_id <> $2
           ORDER BY l.id
           FOR UPDATE OF l`,
          [candidateIds, actor.id],
        );

        const updatedIds: string[] = [];
        let skippedCount = 0;
        for (const row of lockedLessons.rows) {
          if (row.status !== 'scheduled' || new Date(row.ends_at).getTime() < now.getTime()) {
            continue;
          }
          if (input.only_missing && row.meeting_url !== null && row.meeting_url !== '') {
            skippedCount += 1;
            continue;
          }
          if (row.meeting_url === targetUrl) {
            skippedCount += 1;
            continue;
          }
          const updated = required(
            (
              await tx.query<{ version: number }>(
                'UPDATE lessons SET meeting_url=$2, version=version+1 WHERE id=$1 RETURNING version',
                [row.id, targetUrl],
              )
            ).rows[0],
          );
          updatedIds.push(row.id);
          await appendAudit(tx, actor, 'lesson.meeting_bulk_updated', 'lesson', row.id, {
            previous_version: row.version,
            version: updated.version,
          });
          await deliverNotification(tx, {
            userId: row.student_id,
            lessonId: row.id,
            dedupeKey: `lesson:${row.id}:meeting:${updated.version}:${row.student_id}`,
            title: 'Đã cập nhật liên kết buổi học',
            body: 'Giáo viên đã cập nhật liên kết phòng học trực tuyến cho buổi học sắp tới.',
            now,
          });
        }

        return {
          status: 200,
          body: {
            updated_count: updatedIds.length,
            skipped_count: preSkippedCount + skippedCount,
            lesson_ids: updatedIds,
          },
        };
      },
      async (tx) => {
        requireRole(actor, 'teacher');
        await this.assertActiveTeacher(tx, actor.id);
      },
    );
  }
}
