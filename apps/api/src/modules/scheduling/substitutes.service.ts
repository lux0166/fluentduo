import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  requirePermission,
  requireRole,
} from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database, type SqlClient, type Transaction } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { appendAudit } from '../audit/audit.public';
import {
  deliverAdminNotification,
  deliverNotificationAndEmail,
  formatLessonTimeForTimezone,
  formatVietnamLessonTime,
  recipientTimezone,
  scheduleLessonReminders,
} from '../notifications/notifications.public';
import { AvailabilityRepository } from './availability.repository';
import { LessonRepository } from './lesson.repository';
import { MeetingLinkService, type LessonMeetingContext } from './meeting-link.service';
import { lessonFor } from './scheduling.public';
import type {
  approveSubstituteRequestInput,
  cancelSubstituteRequestInput,
  claimSubstituteRequestInput,
  createSubstituteRequestInput,
  rejectSubstituteRequestInput,
  substituteRequestListQuery,
} from './scheduling.dto';

export type SubstituteRequestStatus =
  'open' | 'accepted_by_teacher' | 'approved' | 'rejected' | 'cancelled';

export interface SubstituteRequestView {
  id: string;
  lesson_id: string;
  requested_by_teacher_id: string;
  requested_by_teacher_name: string;
  candidate_teacher_id: string | null;
  candidate_teacher_name: string | null;
  reason: string;
  status: SubstituteRequestStatus;
  review_note: string | null;
  approved_by: string | null;
  reviewed_at: string | null;
  version: number;
  created_at: string;
  lesson_starts_at: string;
  lesson_ends_at: string;
  duration_minutes: number;
  lesson_status: 'scheduled' | 'completed' | 'no_show' | 'teacher_no_show' | 'cancelled';
  student_id: string;
  student_display_name: string;
  course_title_snapshot: string;
}

interface RawSubstituteRequestRow {
  id: string;
  lesson_id: string;
  requested_by_teacher_id: string;
  candidate_teacher_id: string | null;
  reason: string;
  status: SubstituteRequestStatus;
  review_note: string | null;
  approved_by: string | null;
  reviewed_at: Date | null;
  version: number;
  created_at: Date;
}

const ENRICHED_SELECT = `
  SELECT r.id,
         r.lesson_id,
         r.requested_by_teacher_id,
         req_t.display_name AS requested_by_teacher_name,
         r.candidate_teacher_id,
         cand_t.display_name AS candidate_teacher_name,
         r.reason,
         r.status,
         r.review_note,
         r.approved_by,
         to_char(r.reviewed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS reviewed_at,
         r.version,
         to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
         to_char(ld.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS lesson_starts_at,
         to_char(ld.ends_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS lesson_ends_at,
         ld.duration_minutes,
         ld.status AS lesson_status,
         ld.student_id,
         stu.display_name AS student_display_name,
         e.course_title_snapshot
  FROM lesson_substitute_requests r
  JOIN lesson_details ld ON ld.id = r.lesson_id
  JOIN enrollments e ON e.id = ld.enrollment_id
  JOIN users req_t ON req_t.id = r.requested_by_teacher_id
  LEFT JOIN users cand_t ON cand_t.id = r.candidate_teacher_id
  JOIN users stu ON stu.id = ld.student_id
`;

@Injectable()
export class SubstitutesService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(AvailabilityRepository) private readonly availabilities: AvailabilityRepository,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
    @Optional() @Inject(Idempotency) private readonly idem?: Idempotency,
    @Optional() @Inject(MeetingLinkService) private readonly meetingLinks?: MeetingLinkService,
  ) {}

  private async detailById(sql: SqlClient, id: string): Promise<SubstituteRequestView> {
    return required(
      (await sql.query<SubstituteRequestView>(`${ENRICHED_SELECT} WHERE r.id = $1`, [id])).rows[0],
    );
  }

  private async lockRequest(tx: Transaction, id: string): Promise<RawSubstituteRequestRow> {
    return required(
      (
        await tx.query<RawSubstituteRequestRow>(
          `SELECT id, lesson_id, requested_by_teacher_id, candidate_teacher_id, reason, status,
                  review_note, approved_by, reviewed_at, version, created_at
           FROM lesson_substitute_requests
           WHERE id = $1
           FOR UPDATE`,
          [id],
        )
      ).rows[0],
    );
  }

  private async hasTeacherLessonConflict(
    tx: SqlClient,
    teacherId: string,
    startsAt: Date,
    endsAt: Date,
    excludeLessonId: string,
  ): Promise<boolean> {
    const conflict = await tx.query(
      `SELECT 1 FROM lesson_details
       WHERE teacher_id = $1
         AND status <> 'cancelled'
         AND id <> $4
         AND tstzrange(starts_at, ends_at, '[)') && tstzrange($2::timestamptz, $3::timestamptz, '[)')
       LIMIT 1`,
      [teacherId, startsAt, endsAt, excludeLessonId],
    );
    return (conflict.rowCount ?? 0) > 0;
  }

  async create(
    actor: Actor,
    lessonId: string,
    input: z.infer<typeof createSubstituteRequestInput>,
    key: unknown,
  ) {
    if (!this.idem) throw new Error('Idempotency provider is required');
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }

    return this.idem.execute(
      actor,
      `POST /lessons/${lessonId}/substitute-requests`,
      key,
      input,
      async (tx) => {
        const ref = await this.lessons.reference(tx, actor, lessonId, 'manage');
        await tx.query('SELECT id FROM enrollments WHERE id = $1 FOR UPDATE', [ref.enrollment_id]);
        await this.availabilities.lock(tx, ref.availability_id, true);
        const lesson = await lessonFor(tx, actor, lessonId, 'manage', true);

        const now = this.clock.now();
        if (lesson.status !== 'scheduled' || new Date(lesson.starts_at) <= now) {
          throw new AppError(409, 'INVALID_STATE');
        }

        const existing = await tx.query(
          `SELECT id FROM lesson_substitute_requests
           WHERE lesson_id = $1 AND status IN ('open', 'accepted_by_teacher')
           LIMIT 1`,
          [lesson.id],
        );
        if (existing.rowCount) {
          throw new AppError(409, 'SUBSTITUTE_REQUEST_EXISTS');
        }

        const id = randomUUID();
        await tx.query(
          `INSERT INTO lesson_substitute_requests (
             id, lesson_id, requested_by_teacher_id, reason, status, version, created_at
           ) VALUES ($1, $2, $3, $4, 'open', 1, $5)`,
          [id, lesson.id, lesson.teacher_id, input.reason.trim(), now],
        );

        const created = await this.detailById(tx, id);
        await appendAudit(tx, actor, 'substitute_request.created', 'substitute_request', id, {
          lesson_id: lesson.id,
          requested_by_teacher_id: lesson.teacher_id,
        });

        await deliverAdminNotification(tx, {
          lessonId: lesson.id,
          dedupePrefix: `substitute_request:${id}:opened`,
          title: 'Có yêu cầu nhờ dạy thay mới',
          body: `Giáo viên ${created.requested_by_teacher_name} vừa gửi yêu cầu dạy thay cho buổi học lúc ${formatVietnamLessonTime(lesson.starts_at)}.`,
          now,
          permissions: ['scheduling.view', 'scheduling.manage'],
          actionUrl: '/admin/lich-hoc/day-thay',
          entityType: 'lesson',
          entityId: lesson.id,
        });

        return { status: 201, body: created };
      },
      async (tx) => {
        if (
          !isAdminWithPermission(actor, 'scheduling.manage') &&
          !actor.roles.includes('teacher')
        ) {
          throw new AppError(403, 'FORBIDDEN');
        }
        await lessonFor(tx, actor, lessonId, 'manage');
      },
    );
  }

  async list(actor: Actor, query: z.infer<typeof substituteRequestListQuery>) {
    const canAdminRead = isAdminWithAnyPermission(actor, 'scheduling.view', 'scheduling.manage');
    const isTeacher = actor.roles.includes('teacher');
    if (!canAdminRead && !isTeacher) {
      throw new AppError(403, 'FORBIDDEN');
    }

    const scope = `substitute-requests:${actor.id}:${canAdminRead ? 'admin' : 'teacher'}:${query.status ?? ''}:${query.lesson_id ?? ''}`;
    const cursor = this.pages.read(query.cursor, scope);

    const rows = (
      await this.db.query<SubstituteRequestView>(
        `${ENRICHED_SELECT}
         WHERE ($1::boolean OR r.status = 'open' OR r.requested_by_teacher_id = $2 OR r.candidate_teacher_id = $2)
           AND ($3::text IS NULL OR r.status = $3)
           AND ($4::uuid IS NULL OR r.lesson_id = $4)
           AND ($5::timestamptz IS NULL OR (r.created_at, r.id) < ($5::timestamptz, $6::uuid))
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT $7`,
        [
          canAdminRead,
          actor.id,
          query.status ?? null,
          query.lesson_id ?? null,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          query.limit + 1,
        ],
      )
    ).rows;

    return this.pages.page(rows, query.limit, scope);
  }

  async claim(
    actor: Actor,
    requestId: string,
    input: z.infer<typeof claimSubstituteRequestInput>,
    key: unknown,
  ) {
    if (!this.idem) throw new Error('Idempotency provider is required');
    requireRole(actor, 'teacher');

    return this.idem.execute(
      actor,
      `POST /substitute-requests/${requestId}/claim`,
      key,
      input,
      async (tx) => {
        if (!(await this.lessons.activeUserWithRole(tx, actor.id, 'teacher'))) {
          throw new AppError(403, 'FORBIDDEN');
        }
        const req = await this.lockRequest(tx, requestId);
        if (input.version !== undefined) {
          checkVersion(req.version, input.version);
        }
        if (req.status !== 'open') {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (actor.id === req.requested_by_teacher_id) {
          throw new AppError(422, 'SELF_SUBSTITUTE_NOT_ALLOWED');
        }

        const lessonRow = required(
          (
            await tx.query<{
              id: string;
              student_id: string;
              starts_at: Date;
              ends_at: Date;
              status: string;
            }>(
              'SELECT id, student_id, starts_at, ends_at, status FROM lesson_details WHERE id = $1',
              [req.lesson_id],
            )
          ).rows[0],
        );
        await tx.query('SELECT id FROM lessons WHERE id = $1 FOR SHARE', [req.lesson_id]);

        const now = this.clock.now();
        if (lessonRow.status !== 'scheduled' || new Date(lessonRow.starts_at) <= now) {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (actor.id === lessonRow.student_id) {
          throw new AppError(422, 'SELF_BOOKING_NOT_ALLOWED');
        }
        if (
          await this.hasTeacherLessonConflict(
            tx,
            actor.id,
            new Date(lessonRow.starts_at),
            new Date(lessonRow.ends_at),
            lessonRow.id,
          )
        ) {
          throw new AppError(409, 'SLOT_CONFLICT');
        }
        await this.lessons.checkTeacherBufferAndDailyCap(
          tx,
          actor.id,
          new Date(lessonRow.starts_at),
          new Date(lessonRow.ends_at),
          lessonRow.id,
        );

        await tx.query(
          `UPDATE lesson_substitute_requests
           SET status = 'accepted_by_teacher',
               candidate_teacher_id = $2,
               version = version + 1
           WHERE id = $1`,
          [req.id, actor.id],
        );

        const updated = await this.detailById(tx, req.id);
        await appendAudit(tx, actor, 'substitute_request.claimed', 'substitute_request', req.id, {
          lesson_id: req.lesson_id,
          candidate_teacher_id: actor.id,
          version: updated.version,
        });

        const reqTeacherTime = formatLessonTimeForTimezone(
          lessonRow.starts_at,
          await recipientTimezone(tx, req.requested_by_teacher_id, 'teacher'),
        );
        await deliverNotificationAndEmail(tx, {
          userId: req.requested_by_teacher_id,
          lessonId: req.lesson_id,
          dedupeKey: `substitute_request:${req.id}:claimed:${updated.version}:${req.requested_by_teacher_id}`,
          title: 'Đã có giáo viên nhận dạy thay',
          body: `Giáo viên ${updated.candidate_teacher_name ?? 'đồng nghiệp'} đã nhận dạy thay buổi học lúc ${reqTeacherTime}. Đang chờ quản trị viên phê duyệt.`,
          templateKey: 'substitute.claimed',
          category: 'booking',
          actionUrl: `/teacher/buoi-hoc/${req.lesson_id}`,
          entityType: 'lesson',
          entityId: req.lesson_id,
          payload: { substitute_request_id: req.id },
          now,
        });

        await deliverAdminNotification(tx, {
          lessonId: req.lesson_id,
          dedupePrefix: `substitute_request:${req.id}:claimed_admin:${updated.version}`,
          title: 'Yêu cầu dạy thay chờ duyệt',
          body: `Giáo viên ${updated.candidate_teacher_name ?? 'ứng viên'} đã nhận dạy thay cho ${updated.requested_by_teacher_name} lúc ${formatVietnamLessonTime(lessonRow.starts_at)}.`,
          now,
          permissions: ['scheduling.view', 'scheduling.manage'],
          actionUrl: '/admin/lich-hoc/day-thay',
          entityType: 'lesson',
          entityId: req.lesson_id,
        });

        return { status: 200, body: updated };
      },
      async (tx) => {
        requireRole(actor, 'teacher');
        if (!(await this.lessons.activeUserWithRole(tx, actor.id, 'teacher'))) {
          throw new AppError(403, 'FORBIDDEN');
        }
      },
    );
  }

  async cancel(
    actor: Actor,
    requestId: string,
    input: z.infer<typeof cancelSubstituteRequestInput>,
    key: unknown,
  ) {
    if (!this.idem) throw new Error('Idempotency provider is required');
    const canAdminManage = isAdminWithPermission(actor, 'scheduling.manage');
    if (!canAdminManage && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }

    return this.idem.execute(
      actor,
      `POST /substitute-requests/${requestId}/cancel`,
      key,
      input,
      async (tx) => {
        const req = await this.lockRequest(tx, requestId);
        if (!canAdminManage && req.requested_by_teacher_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (input.version !== undefined) {
          checkVersion(req.version, input.version);
        }
        if (req.status !== 'open' && req.status !== 'accepted_by_teacher') {
          throw new AppError(409, 'INVALID_STATE');
        }

        await tx.query(
          `UPDATE lesson_substitute_requests
           SET status = 'cancelled', version = version + 1
           WHERE id = $1`,
          [req.id],
        );

        const updated = await this.detailById(tx, req.id);
        await appendAudit(tx, actor, 'substitute_request.cancelled', 'substitute_request', req.id, {
          lesson_id: req.lesson_id,
          version: updated.version,
        });

        return { status: 200, body: updated };
      },
      async (tx) => {
        if (!canAdminManage && !actor.roles.includes('teacher')) {
          throw new AppError(403, 'FORBIDDEN');
        }
        const req = await this.lockRequest(tx, requestId);
        if (!canAdminManage && req.requested_by_teacher_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );
  }

  async approve(
    actor: Actor,
    requestId: string,
    input: z.infer<typeof approveSubstituteRequestInput>,
    key: unknown,
  ) {
    if (!this.idem) throw new Error('Idempotency provider is required');
    requirePermission(actor, 'scheduling.manage');

    const postCommit: {
      oldProviderEventId: string | null;
      oldTeacherId: string | null;
      newContext: LessonMeetingContext | null;
    } = {
      oldProviderEventId: null,
      oldTeacherId: null,
      newContext: null,
    };

    const result = await this.idem.execute(
      actor,
      `POST /admin/substitute-requests/${requestId}/approve`,
      key,
      input,
      async (tx) => {
        const req = await this.lockRequest(tx, requestId);
        if (input.version !== undefined) {
          checkVersion(req.version, input.version);
        }

        let candidateId: string | null = null;
        if (req.status === 'accepted_by_teacher') {
          candidateId = input.candidate_teacher_id ?? req.candidate_teacher_id;
        } else if (req.status === 'open' && input.candidate_teacher_id) {
          candidateId = input.candidate_teacher_id;
        } else {
          throw new AppError(409, 'INVALID_STATE');
        }

        if (!candidateId) {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (candidateId === req.requested_by_teacher_id) {
          throw new AppError(422, 'SELF_SUBSTITUTE_NOT_ALLOWED');
        }
        if (!(await this.lessons.activeUserWithRole(tx, candidateId, 'teacher'))) {
          throw new AppError(409, 'TEACHER_UNAVAILABLE');
        }

        const ref = await this.lessons.reference(tx, actor, req.lesson_id, 'manage');
        await tx.query('SELECT id FROM enrollments WHERE id = $1 FOR UPDATE', [ref.enrollment_id]);
        await this.availabilities.lock(tx, ref.availability_id, true);
        const lesson = await lessonFor(tx, actor, req.lesson_id, 'manage', true);

        const now = this.clock.now();
        if (lesson.status !== 'scheduled' || new Date(lesson.starts_at) <= now) {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (candidateId === lesson.student_id) {
          throw new AppError(422, 'SELF_BOOKING_NOT_ALLOWED');
        }
        if (
          await this.hasTeacherLessonConflict(
            tx,
            candidateId,
            new Date(lesson.starts_at),
            new Date(lesson.ends_at),
            lesson.id,
          )
        ) {
          throw new AppError(409, 'SLOT_CONFLICT');
        }
        await this.lessons.checkTeacherBufferAndDailyCap(
          tx,
          candidateId,
          new Date(lesson.starts_at),
          new Date(lesson.ends_at),
          lesson.id,
        );

        postCommit.oldProviderEventId = await this.lessons.providerEventId(tx, lesson.id);
        postCommit.oldTeacherId = lesson.teacher_id;

        const candidateDefaultUrl = await this.lessons.teacherDefaultMeetingUrl(tx, candidateId);
        await tx.query(
          `UPDATE lessons
           SET substitute_teacher_id = $2,
               meeting_url = CASE
                 WHEN meeting_provider_event_id IS NULL THEN COALESCE($3, meeting_url)
                 ELSE meeting_url
               END,
               version = version + 1
           WHERE id = $1`,
          [lesson.id, candidateId, candidateDefaultUrl],
        );

        await tx.query(
          `UPDATE lesson_substitute_requests
           SET status = 'approved',
               candidate_teacher_id = $2,
               review_note = $3,
               approved_by = $4,
               reviewed_at = $5,
               version = version + 1
           WHERE id = $1`,
          [req.id, candidateId, input.review_note ?? null, actor.id, now],
        );

        await tx.query(
          `UPDATE notifications
           SET status = 'cancelled'
           WHERE lesson_id = $1
             AND user_id = $2
             AND status = 'pending'
             AND (dedupe_key LIKE $3 OR dedupe_key LIKE $4)`,
          [
            lesson.id,
            req.requested_by_teacher_id,
            `lesson:${lesson.id}:reminder:%`,
            `lesson:${lesson.id}:preclass_15m:%`,
          ],
        );

        const updatedLesson = await this.lessons.find(tx, lesson.id);
        await scheduleLessonReminders(tx, updatedLesson, now);

        const updated = await this.detailById(tx, req.id);
        await appendAudit(tx, actor, 'substitute_request.approved', 'substitute_request', req.id, {
          lesson_id: lesson.id,
          previous_teacher_id: req.requested_by_teacher_id,
          candidate_teacher_id: candidateId,
          version: updated.version,
        });

        const studentTime = formatLessonTimeForTimezone(
          lesson.starts_at,
          await recipientTimezone(tx, lesson.student_id, 'student'),
        );
        const oldTeacherTime = formatLessonTimeForTimezone(
          lesson.starts_at,
          await recipientTimezone(tx, req.requested_by_teacher_id, 'teacher'),
        );
        const newTeacherTime = formatLessonTimeForTimezone(
          lesson.starts_at,
          await recipientTimezone(tx, candidateId, 'teacher'),
        );

        await deliverNotificationAndEmail(tx, {
          userId: lesson.student_id,
          lessonId: lesson.id,
          dedupeKey: `substitute_request:${req.id}:approved:${lesson.student_id}`,
          title: 'Cập nhật giáo viên dạy buổi học',
          body: `Buổi học lúc ${studentTime} sẽ do giáo viên ${updated.candidate_teacher_name ?? 'dạy thay'} phụ trách thay cho ${updated.requested_by_teacher_name}.`,
          templateKey: 'substitute.approved',
          category: 'booking',
          actionUrl: `/student/lich-hoc/${lesson.id}`,
          entityType: 'lesson',
          entityId: lesson.id,
          payload: { substitute_request_id: req.id, candidate_teacher_id: candidateId },
          now,
        });

        await deliverNotificationAndEmail(tx, {
          userId: req.requested_by_teacher_id,
          lessonId: lesson.id,
          dedupeKey: `substitute_request:${req.id}:approved:${req.requested_by_teacher_id}`,
          title: 'Yêu cầu nhờ dạy thay đã được duyệt',
          body: `Yêu cầu dạy thay buổi học lúc ${oldTeacherTime} đã được duyệt và bàn giao cho ${updated.candidate_teacher_name ?? 'giáo viên dạy thay'}.`,
          templateKey: 'substitute.approved',
          category: 'booking',
          actionUrl: `/teacher/buoi-hoc/${lesson.id}`,
          entityType: 'lesson',
          entityId: lesson.id,
          payload: { substitute_request_id: req.id, candidate_teacher_id: candidateId },
          now,
        });

        await deliverNotificationAndEmail(tx, {
          userId: candidateId,
          lessonId: lesson.id,
          dedupeKey: `substitute_request:${req.id}:approved:${candidateId}`,
          title: 'Bạn đã được phân công dạy thay',
          body: `Quản trị viên đã duyệt phân công bạn dạy thay buổi học lúc ${newTeacherTime} cùng học viên ${updated.student_display_name}.`,
          templateKey: 'substitute.approved',
          category: 'booking',
          actionUrl: `/teacher/buoi-hoc/${lesson.id}`,
          entityType: 'lesson',
          entityId: lesson.id,
          payload: { substitute_request_id: req.id, candidate_teacher_id: candidateId },
          now,
        });

        if (this.meetingLinks?.mode() === 'google_calendar') {
          const participants = await this.lessons.lessonParticipants(tx, lesson.id);
          postCommit.newContext = {
            lessonId: lesson.id,
            teacherId: candidateId,
            startsAt: new Date(lesson.starts_at),
            endsAt: new Date(lesson.ends_at),
            ...participants,
          };
        }

        return { status: 200, body: updated };
      },
      () => requirePermission(actor, 'scheduling.manage'),
    );

    if (postCommit.oldProviderEventId && this.meetingLinks) {
      await this.meetingLinks.deleteProviderEvent(
        postCommit.oldProviderEventId,
        postCommit.oldTeacherId ?? undefined,
      );
    }
    if (postCommit.newContext && this.meetingLinks) {
      const ctx = postCommit.newContext;
      const provisioned = await this.meetingLinks.provisionForBookedLesson(ctx);
      if (provisioned) {
        await this.db.transaction((tx) =>
          this.lessons.attachProvisionedMeeting(
            tx,
            ctx.lessonId,
            provisioned.meetingUrl,
            provisioned.providerEventId,
          ),
        );
      }
    }
    return result;
  }

  async reject(
    actor: Actor,
    requestId: string,
    input: z.infer<typeof rejectSubstituteRequestInput>,
    key: unknown,
  ) {
    if (!this.idem) throw new Error('Idempotency provider is required');
    requirePermission(actor, 'scheduling.manage');

    return this.idem.execute(
      actor,
      `POST /admin/substitute-requests/${requestId}/reject`,
      key,
      input,
      async (tx) => {
        const req = await this.lockRequest(tx, requestId);
        if (input.version !== undefined) {
          checkVersion(req.version, input.version);
        }
        if (req.status !== 'open' && req.status !== 'accepted_by_teacher') {
          throw new AppError(409, 'INVALID_STATE');
        }

        const now = this.clock.now();
        await tx.query(
          `UPDATE lesson_substitute_requests
           SET status = 'rejected',
               review_note = $2,
               approved_by = $3,
               reviewed_at = $4,
               version = version + 1
           WHERE id = $1`,
          [req.id, input.review_note ?? null, actor.id, now],
        );

        const updated = await this.detailById(tx, req.id);
        await appendAudit(tx, actor, 'substitute_request.rejected', 'substitute_request', req.id, {
          lesson_id: req.lesson_id,
          version: updated.version,
        });

        const reqTeacherTime = formatLessonTimeForTimezone(
          updated.lesson_starts_at,
          await recipientTimezone(tx, req.requested_by_teacher_id, 'teacher'),
        );
        await deliverNotificationAndEmail(tx, {
          userId: req.requested_by_teacher_id,
          lessonId: req.lesson_id,
          dedupeKey: `substitute_request:${req.id}:rejected:${req.requested_by_teacher_id}`,
          title: 'Yêu cầu nhờ dạy thay bị từ chối',
          body: `Yêu cầu dạy thay buổi học lúc ${reqTeacherTime} chưa được chấp thuận${input.review_note ? `: ${input.review_note}` : '.'}`,
          templateKey: 'substitute.rejected',
          category: 'booking',
          actionUrl: `/teacher/buoi-hoc/${req.lesson_id}`,
          entityType: 'lesson',
          entityId: req.lesson_id,
          payload: { substitute_request_id: req.id },
          now,
        });

        return { status: 200, body: updated };
      },
      () => requirePermission(actor, 'scheduling.manage'),
    );
  }
}
