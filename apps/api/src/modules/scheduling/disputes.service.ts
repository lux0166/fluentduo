import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import type { SqlClient, Transaction } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { Clock } from '../../shared/clock/clock';
import type { Actor } from '../../shared/authorization/actor';
import {
  isAdminWithPermission,
  requireAnyPermission,
  requirePermission,
  requireRole,
} from '../../shared/authorization/actor';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import { appendAudit } from '../audit/audit.public';
import { creditBalance, grantDisputeCredit } from '../billing/billing.public';
import {
  cancelLessonReminders,
  cancelPendingSpacedReview,
  deliverAdminNotification,
  deliverNotificationAndEmail,
  formatLessonTimeForTimezone,
  formatVietnamLessonTime,
  recipientTimezone,
} from '../notifications/notifications.public';
import { AvailabilityRepository } from './availability.repository';
import { LessonRepository } from './lesson.repository';
import { checkDisputeWindow, checkTeacherNoShowReportWindow } from './scheduling.policy';
import type { DISPUTE_REASON_CODES, DISPUTE_STATUSES } from './scheduling.policy';
import { lessonFor } from './scheduling.public';
import type {
  createDisputeInput,
  disputeListQuery,
  resolveDisputeInput,
  teacherNoShowInput,
} from './scheduling.dto';

export type DisputeReasonCode = (typeof DISPUTE_REASON_CODES)[number];
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];
export type DisputeCreditAction = 'dispute_refund' | 'admin_compensation';

export interface LessonDisputeSummaryRow {
  id: string;
  lesson_id: string;
  raised_by: string;
  reason_code: DisputeReasonCode;
  description: string;
  evidence_urls: string[];
  status: DisputeStatus;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: Date | null;
  credit_action: DisputeCreditAction | null;
  version: number;
  created_at: Date | string;
}

export interface LessonDisputeDetailRow extends LessonDisputeSummaryRow {
  enrollment_id: string;
  lesson_starts_at: Date;
  lesson_ends_at: Date;
  lesson_status: 'scheduled' | 'completed' | 'no_show' | 'teacher_no_show' | 'cancelled';
  student_id: string;
  student_display_name: string;
  teacher_id: string;
  teacher_display_name: string;
  course_title_snapshot: string;
  raised_by_name: string;
  resolved_by_name: string | null;
}

interface LockedDisputeRow {
  id: string;
  lesson_id: string;
  raised_by: string;
  reason_code: DisputeReasonCode;
  description: string;
  evidence_urls: string[];
  status: DisputeStatus;
  resolution_note: string | null;
  resolved_by: string | null;
  resolved_at: Date | null;
  version: number;
  created_at: Date;
}

const DISPUTE_DETAIL_SELECT = `
  SELECT d.id,
         d.lesson_id,
         d.raised_by,
         d.reason_code,
         d.description,
         d.evidence_urls,
         d.status,
         d.resolution_note,
         d.resolved_by,
         d.resolved_at,
         cm.dispute_action AS credit_action,
         d.version,
         to_char(d.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
         l.enrollment_id,
         l.starts_at AS lesson_starts_at,
         l.ends_at AS lesson_ends_at,
         l.status AS lesson_status,
         l.student_id,
         s.display_name AS student_display_name,
         l.teacher_id,
         t.display_name AS teacher_display_name,
         e.course_title_snapshot,
         rb.display_name AS raised_by_name,
         rby.display_name AS resolved_by_name
  FROM lesson_disputes d
  JOIN lesson_details l ON l.id = d.lesson_id
  JOIN enrollments e ON e.id = l.enrollment_id
  JOIN users s ON s.id = l.student_id
  JOIN users t ON t.id = l.teacher_id
  JOIN users rb ON rb.id = d.raised_by
  LEFT JOIN users rby ON rby.id = d.resolved_by
  LEFT JOIN credit_movements cm ON cm.dispute_id = d.id
`;

@Injectable()
export class DisputesService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityRepository) private readonly availabilities: AvailabilityRepository,
    @Inject(LessonRepository) private readonly lessons: LessonRepository,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
  ) {}

  private async lockLessonChain(tx: Transaction, actor: Actor, lessonId: string) {
    const ref = await this.lessons.reference(tx, actor, lessonId, 'read');
    await tx.query('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE', [ref.enrollment_id]);
    await this.availabilities.lock(tx, ref.availability_id, true);
    return lessonFor(tx, actor, lessonId, 'read', true);
  }

  private async summaryById(sql: SqlClient, disputeId: string): Promise<LessonDisputeSummaryRow> {
    return required(
      (
        await sql.query<LessonDisputeSummaryRow>(
          `SELECT d.id, d.lesson_id, d.raised_by, d.reason_code, d.description, d.evidence_urls,
                  d.status, d.resolution_note, d.resolved_by, d.resolved_at,
                  cm.dispute_action AS credit_action, d.version, d.created_at
           FROM lesson_disputes d
           LEFT JOIN credit_movements cm ON cm.dispute_id = d.id
           WHERE d.id = $1`,
          [disputeId],
        )
      ).rows[0],
    );
  }

  private async detailById(sql: SqlClient, disputeId: string): Promise<LessonDisputeDetailRow> {
    return required(
      (
        await sql.query<LessonDisputeDetailRow>(`${DISPUTE_DETAIL_SELECT} WHERE d.id = $1`, [
          disputeId,
        ])
      ).rows[0],
    );
  }

  reportTeacherNoShow(
    actor: Actor,
    lessonId: string,
    input: z.infer<typeof teacherNoShowInput>,
    key: unknown,
  ) {
    const canAdmin = isAdminWithPermission(actor, 'scheduling.manage');
    if (!canAdmin && !actor.roles.includes('student')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.idem.execute(
      actor,
      `POST /lessons/${lessonId}/teacher-no-show`,
      key,
      input,
      async (tx) => {
        const policyConfig = await this.platformSettings?.getSchedulingPolicy();
        const row = await this.lockLessonChain(tx, actor, lessonId);
        const isAdmin = isAdminWithPermission(actor, 'scheduling.manage');
        const isStudent = actor.roles.includes('student') && row.student_id === actor.id;
        if (!isAdmin && !isStudent) {
          throw new AppError(404, 'NOT_FOUND');
        }
        if (input.version !== undefined) {
          checkVersion(row.version, input.version);
        }
        if (row.status !== 'scheduled') {
          throw new AppError(409, 'INVALID_STATE');
        }
        const now = this.clock.now();
        checkTeacherNoShowReportWindow(isAdmin, new Date(row.starts_at), now, policyConfig);

        const existingDispute = await tx.query<{ id: string }>(
          'SELECT id FROM lesson_disputes WHERE lesson_id=$1 FOR UPDATE',
          [row.id],
        );
        if (existingDispute.rows.length > 0) {
          throw new AppError(409, 'DISPUTE_ALREADY_EXISTS');
        }

        const disputeId = randomUUID();
        const description =
          input.reason?.trim() ||
          (isAdmin
            ? 'Quản trị viên ghi nhận giáo viên vắng mặt.'
            : 'Học viên báo giáo viên vắng mặt.');

        const studentTime = formatLessonTimeForTimezone(
          row.starts_at,
          await recipientTimezone(tx, row.student_id, 'student'),
        );
        const teacherTime = formatLessonTimeForTimezone(
          row.starts_at,
          await recipientTimezone(tx, row.teacher_id, 'teacher'),
        );
        const formattedTime = formatVietnamLessonTime(row.starts_at);

        if (!isAdmin) {
          await tx.query(
            `INSERT INTO lesson_disputes (
               id, lesson_id, raised_by, reason_code, description, evidence_urls,
               status, resolution_note, resolved_by, resolved_at, version, created_at
             ) VALUES ($1, $2, $3, 'teacher_absent', $4, '[]'::jsonb, 'open', NULL, NULL, NULL, 1, $5)`,
            [disputeId, row.id, actor.id, description, now],
          );

          const credits = await creditBalance(tx, row.enrollment_id);
          const dispute = await this.summaryById(tx, disputeId);

          await deliverNotificationAndEmail(tx, {
            userId: row.student_id,
            lessonId: row.id,
            dedupeKey: `lesson:${row.id}:teacher_no_show_reported:${row.student_id}`,
            title: 'Đã tiếp nhận báo cáo giáo viên vắng mặt',
            body: `Báo cáo giáo viên vắng cho buổi học lúc ${studentTime} đã được ghi nhận ở trạng thái chờ xác minh. Quản trị viên sẽ kiểm tra và phản hồi sớm nhất.`,
            templateKey: 'lesson.dispute_opened',
            category: 'booking',
            actionUrl: `/student/lich-hoc/${row.id}`,
            entityType: 'dispute',
            entityId: disputeId,
            payload: { starts_at: row.starts_at, dispute_id: disputeId },
            now,
          });

          await deliverNotificationAndEmail(tx, {
            userId: row.teacher_id,
            lessonId: row.id,
            dedupeKey: `lesson:${row.id}:teacher_no_show_reported:${row.teacher_id}`,
            title: 'Học viên báo giáo viên vắng mặt',
            body: `Học viên đã gửi báo cáo giáo viên vắng mặt cho buổi học lúc ${teacherTime}. Quản trị viên sẽ xem xét và xác minh.`,
            templateKey: 'lesson.dispute_opened',
            category: 'booking',
            actionUrl: `/teacher/buoi-hoc/${row.id}`,
            entityType: 'dispute',
            entityId: disputeId,
            payload: { starts_at: row.starts_at, dispute_id: disputeId },
            now,
          });

          await deliverAdminNotification(tx, {
            lessonId: row.id,
            dedupePrefix: `lesson:${row.id}:teacher_no_show_alert`,
            title: 'Học viên báo giáo viên vắng mặt (chờ duyệt)',
            body: `Học viên đã báo giáo viên vắng cho buổi học lúc ${formattedTime}. Khiếu nại đang ở trạng thái mở và chờ quản trị viên xác minh.`,
            now,
            permissions: ['scheduling.view', 'scheduling.manage'],
            actionUrl: '/admin/lich-hoc/khieu-nai',
            entityType: 'dispute',
            entityId: disputeId,
          });

          await appendAudit(tx, actor, 'lesson.teacher_no_show_reported', 'lesson', row.id, {
            dispute_id: disputeId,
            previous_version: row.version,
            version: row.version,
            reported_by_admin: false,
          });

          return { status: 200, body: { ...row, credits, dispute } };
        }

        const updated = await this.lessons.markTeacherNoShow(tx, row, now);
        await cancelLessonReminders(tx, row.id);
        await tx.query(
          `UPDATE curriculum_lessons
           SET booked_lesson_id = NULL, updated_at = $2
           WHERE booked_lesson_id = $1 AND status <> 'delivered'`,
          [row.id, now],
        );
        await tx.query(
          `UPDATE learning_packages
           SET review_status = 'rejected',
               review_note = COALESCE(review_note, 'Buổi học bị hủy do giáo viên vắng mặt'),
               version = version + 1,
               updated_at = $2
           WHERE booked_lesson_id = $1
             AND stage = 'stage_3_pre_lesson'
             AND review_status = 'pending_review'`,
          [row.id, now],
        );

        const resolutionNote = 'Quản trị viên xác nhận giáo viên vắng mặt và hoàn lại 1 buổi học.';

        await tx.query(
          `INSERT INTO lesson_disputes (
             id, lesson_id, raised_by, reason_code, description, evidence_urls,
             status, resolution_note, resolved_by, resolved_at, version, created_at
           ) VALUES ($1, $2, $3, 'teacher_absent', $4, '[]'::jsonb, 'resolved_refund', $5, $3, $6, 1, $6)`,
          [disputeId, row.id, actor.id, description, resolutionNote, now],
        );

        const credits = await grantDisputeCredit(
          tx,
          actor,
          row.enrollment_id,
          disputeId,
          'dispute_refund',
        );
        const dispute = await this.summaryById(tx, disputeId);

        await deliverNotificationAndEmail(tx, {
          userId: row.student_id,
          lessonId: row.id,
          dedupeKey: `lesson:${row.id}:teacher_no_show:${row.student_id}`,
          title: 'Đã ghi nhận giáo viên vắng mặt',
          body: `Buổi học lúc ${studentTime} đã được chuyển sang trạng thái Giáo viên vắng và hoàn lại 1 buổi học vào tài khoản của bạn.`,
          templateKey: 'lesson.teacher_no_show',
          category: 'booking',
          actionUrl: `/student/lich-hoc/${row.id}`,
          entityType: 'dispute',
          entityId: disputeId,
          payload: { starts_at: row.starts_at, dispute_id: disputeId },
          now,
        });

        await deliverNotificationAndEmail(tx, {
          userId: row.teacher_id,
          lessonId: row.id,
          dedupeKey: `lesson:${row.id}:teacher_no_show:${row.teacher_id}`,
          title: 'Buổi học được ghi nhận giáo viên vắng',
          body: `Buổi học lúc ${teacherTime} vừa được ghi nhận giáo viên vắng mặt.`,
          templateKey: 'lesson.teacher_no_show',
          category: 'booking',
          actionUrl: `/teacher/buoi-hoc/${row.id}`,
          entityType: 'dispute',
          entityId: disputeId,
          payload: { starts_at: row.starts_at, dispute_id: disputeId },
          now,
        });

        await appendAudit(tx, actor, 'lesson.teacher_no_show', 'lesson', row.id, {
          dispute_id: disputeId,
          previous_version: row.version,
          version: updated.version,
          reported_by_admin: true,
        });

        return { status: 200, body: { ...updated, credits, dispute } };
      },
      async (tx) => {
        const canAdminReplay = isAdminWithPermission(actor, 'scheduling.manage');
        if (!canAdminReplay && !actor.roles.includes('student')) {
          throw new AppError(403, 'FORBIDDEN');
        }
        const row = await this.lockLessonChain(tx, actor, lessonId);
        if (!canAdminReplay && row.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );
  }

  createDispute(
    actor: Actor,
    lessonId: string,
    input: z.infer<typeof createDisputeInput>,
    key: unknown,
  ) {
    requireRole(actor, 'student');
    return this.idem.execute(
      actor,
      `POST /lessons/${lessonId}/disputes`,
      key,
      input,
      async (tx) => {
        const row = await this.lockLessonChain(tx, actor, lessonId);
        if (row.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const now = this.clock.now();
        const isPastScheduled =
          row.status === 'scheduled' && now.getTime() > new Date(row.ends_at).getTime();
        if (row.status !== 'completed' && row.status !== 'no_show' && !isPastScheduled) {
          throw new AppError(409, 'INVALID_STATE');
        }
        checkDisputeWindow(new Date(row.ends_at), now);

        const existing = await tx.query<{ id: string }>(
          'SELECT id FROM lesson_disputes WHERE lesson_id=$1 FOR UPDATE',
          [row.id],
        );
        if (existing.rows.length > 0) {
          throw new AppError(409, 'DISPUTE_ALREADY_EXISTS');
        }

        const disputeId = randomUUID();
        await tx.query(
          `INSERT INTO lesson_disputes (
             id, lesson_id, raised_by, reason_code, description, evidence_urls,
             status, version, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'open', 1, $7)`,
          [
            disputeId,
            row.id,
            actor.id,
            input.reason_code,
            input.description.trim(),
            JSON.stringify(input.evidence_urls),
            now,
          ],
        );

        const studentTime = formatLessonTimeForTimezone(
          row.starts_at,
          await recipientTimezone(tx, row.student_id, 'student'),
        );
        const teacherTime = formatLessonTimeForTimezone(
          row.starts_at,
          await recipientTimezone(tx, row.teacher_id, 'teacher'),
        );
        const formattedTime = formatVietnamLessonTime(row.starts_at);
        await deliverNotificationAndEmail(tx, {
          userId: row.teacher_id,
          lessonId: row.id,
          dedupeKey: `lesson_dispute:${disputeId}:opened:${row.teacher_id}`,
          title: 'Có khiếu nại mới về buổi học',
          body: `Học viên vừa gửi khiếu nại cho buổi học lúc ${teacherTime}. Trung tâm sẽ xem xét và phản hồi.`,
          templateKey: 'lesson.dispute_opened',
          category: 'booking',
          actionUrl: `/teacher/buoi-hoc/${row.id}`,
          entityType: 'dispute',
          entityId: disputeId,
          payload: {
            dispute_id: disputeId,
            reason_code: input.reason_code,
            student_time: studentTime,
          },
          now,
        });

        await deliverAdminNotification(tx, {
          lessonId: row.id,
          dedupePrefix: `lesson_dispute:${disputeId}:opened_admin`,
          title: 'Khiếu nại buổi học mới',
          body: `Học viên vừa gửi khiếu nại buổi học lúc ${formattedTime}. Hãy kiểm tra trong hàng đợi xử lý khiếu nại.`,
          now,
          permissions: ['scheduling.view', 'scheduling.manage'],
          actionUrl: '/admin/lich-hoc/khieu-nai',
          entityType: 'dispute',
          entityId: disputeId,
        });

        await appendAudit(tx, actor, 'lesson_dispute.created', 'lesson_dispute', disputeId, {
          lesson_id: row.id,
          reason_code: input.reason_code,
        });

        return { status: 201, body: await this.detailById(tx, disputeId) };
      },
      async (tx) => {
        requireRole(actor, 'student');
        const row = await this.lockLessonChain(tx, actor, lessonId);
        if (row.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );
  }

  async getForLesson(actor: Actor, lessonId: string): Promise<LessonDisputeDetailRow> {
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await lessonFor(tx, actor, lessonId, 'read');
      const row = (
        await tx.query<LessonDisputeDetailRow>(`${DISPUTE_DETAIL_SELECT} WHERE d.lesson_id = $1`, [
          lessonId,
        ])
      ).rows[0];
      return required(row);
    });
  }

  async listAdmin(actor: Actor, input: z.infer<typeof disputeListQuery>) {
    requireAnyPermission(actor, 'scheduling.view', 'scheduling.manage');
    return this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      const scope = `lesson-disputes:${actor.id}:${input.status ?? ''}:${input.lesson_id ?? ''}`;
      const c = this.pages.read(input.cursor, scope);
      const rows = (
        await tx.query<LessonDisputeDetailRow>(
          `${DISPUTE_DETAIL_SELECT}
           WHERE ($1::text IS NULL OR d.status = $1)
             AND ($2::uuid IS NULL OR d.lesson_id = $2)
             AND ($3::timestamptz IS NULL OR (d.created_at, d.id) < ($3::timestamptz, $4::uuid))
           ORDER BY d.created_at DESC, d.id DESC
           LIMIT $5`,
          [
            input.status ?? null,
            input.lesson_id ?? null,
            c?.created_at ?? null,
            c?.id ?? null,
            input.limit + 1,
          ],
        )
      ).rows;
      return this.pages.page(rows, input.limit, scope);
    });
  }

  private assertResolvePermissions(
    actor: Actor,
    outcome: z.infer<typeof resolveDisputeInput>['outcome'],
  ): void {
    requirePermission(actor, 'scheduling.manage');
    if (outcome === 'refund_credit' || outcome === 'grant_bonus_credit') {
      requirePermission(actor, 'billing.manage');
    }
  }

  resolve(
    actor: Actor,
    disputeId: string,
    input: z.infer<typeof resolveDisputeInput>,
    key: unknown,
  ) {
    this.assertResolvePermissions(actor, input.outcome);
    return this.idem.execute(
      actor,
      `POST /admin/lesson-disputes/${disputeId}/resolve`,
      key,
      input,
      async (tx) => {
        const ref = required(
          (
            await tx.query<{
              lesson_id: string;
              enrollment_id: string;
              availability_id: string;
            }>(
              `SELECT d.lesson_id, l.enrollment_id, l.availability_id
               FROM lesson_disputes d
               JOIN lessons l ON l.id = d.lesson_id
               WHERE d.id = $1`,
              [disputeId],
            )
          ).rows[0],
        );

        // Lock strictly in order: enrollments -> teacher_availabilities -> lessons -> lesson_disputes
        await tx.query('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE', [ref.enrollment_id]);
        await this.availabilities.lock(tx, ref.availability_id, true);
        const lesson = await lessonFor(tx, actor, ref.lesson_id, 'manage', true);
        const dispute = required(
          (
            await tx.query<LockedDisputeRow>(
              'SELECT * FROM lesson_disputes WHERE id=$1 FOR UPDATE',
              [disputeId],
            )
          ).rows[0],
        );

        if (input.version !== undefined) {
          checkVersion(dispute.version, input.version);
        }
        if (dispute.status !== 'open' && dispute.status !== 'under_review') {
          throw new AppError(409, 'DISPUTE_ALREADY_RESOLVED');
        }

        const now = this.clock.now();
        const note = input.resolution_note.trim();
        let updatedLesson = lesson;
        let nextDisputeStatus: DisputeStatus;

        if (input.outcome === 'upheld') {
          nextDisputeStatus = 'resolved_upheld';
        } else if (input.outcome === 'dismissed') {
          nextDisputeStatus = 'dismissed';
        } else {
          nextDisputeStatus = 'resolved_refund';
        }

        if (input.outcome === 'refund_credit') {
          if (
            lesson.status !== 'completed' &&
            lesson.status !== 'no_show' &&
            lesson.status !== 'scheduled'
          ) {
            throw new AppError(409, 'INVALID_STATE');
          }
          updatedLesson =
            input.target_lesson_status === 'cancelled'
              ? await this.lessons.cancelRefundableByDispute(tx, lesson, note, now, actor.id)
              : await this.lessons.markTeacherNoShow(tx, lesson, now);
          await cancelLessonReminders(tx, lesson.id);
          await cancelPendingSpacedReview(tx, lesson);
          await tx.query(
            `UPDATE curriculum_lessons
             SET booked_lesson_id = NULL, updated_at = $2
             WHERE booked_lesson_id = $1 AND status <> 'delivered'`,
            [lesson.id, now],
          );
          await tx.query(
            `UPDATE learning_packages
             SET review_status = 'rejected',
                 review_note = COALESCE(review_note, 'Buổi học đã được hoàn lại theo khiếu nại'),
                 version = version + 1,
                 updated_at = $2
             WHERE booked_lesson_id = $1
               AND stage = 'stage_3_pre_lesson'
               AND review_status = 'pending_review'`,
            [lesson.id, now],
          );
        }

        await tx.query(
          `UPDATE lesson_disputes
           SET status = $2,
               resolution_note = $3,
               resolved_by = $4,
               resolved_at = $5,
               version = version + 1
           WHERE id = $1`,
          [dispute.id, nextDisputeStatus, note, actor.id, now],
        );

        const credits =
          input.outcome === 'refund_credit'
            ? await grantDisputeCredit(
                tx,
                actor,
                lesson.enrollment_id,
                dispute.id,
                'dispute_refund',
              )
            : input.outcome === 'grant_bonus_credit'
              ? await grantDisputeCredit(
                  tx,
                  actor,
                  lesson.enrollment_id,
                  dispute.id,
                  'admin_compensation',
                )
              : await creditBalance(tx, lesson.enrollment_id);

        const updatedDispute = await this.detailById(tx, dispute.id);
        const studentTime = formatLessonTimeForTimezone(
          lesson.starts_at,
          await recipientTimezone(tx, lesson.student_id, 'student'),
        );
        const teacherTime = formatLessonTimeForTimezone(
          lesson.starts_at,
          await recipientTimezone(tx, lesson.teacher_id, 'teacher'),
        );
        const studentOutcomeMessage =
          input.outcome === 'refund_credit'
            ? `Khiếu nại buổi học lúc ${studentTime} đã được chấp thuận và hoàn lại 1 buổi học vào tài khoản của bạn.`
            : input.outcome === 'grant_bonus_credit'
              ? `Khiếu nại buổi học lúc ${studentTime} đã được xử lý và tặng thêm 1 buổi bù vào tài khoản của bạn.`
              : input.outcome === 'upheld'
                ? `Khiếu nại buổi học lúc ${studentTime} đã được xem xét với kết quả giữ nguyên trạng thái buổi học.`
                : `Khiếu nại buổi học lúc ${studentTime} đã được đóng.`;

        await deliverNotificationAndEmail(tx, {
          userId: lesson.student_id,
          lessonId: lesson.id,
          dedupeKey: `lesson_dispute:${dispute.id}:resolved:${lesson.student_id}`,
          title: 'Kết quả xử lý khiếu nại buổi học',
          body: `${studentOutcomeMessage} Ghi chú: ${note}`,
          templateKey: 'lesson.dispute_resolved',
          category: 'booking',
          actionUrl: `/student/lich-hoc/${lesson.id}`,
          entityType: 'dispute',
          entityId: dispute.id,
          payload: {
            dispute_id: dispute.id,
            outcome: input.outcome,
            status: nextDisputeStatus,
            resolution_note: note,
          },
          now,
        });

        const teacherOutcomeLabel =
          nextDisputeStatus === 'resolved_refund'
            ? 'Chấp thuận & hoàn buổi'
            : nextDisputeStatus === 'resolved_upheld'
              ? 'Giữ nguyên trạng thái buổi học'
              : 'Đóng khiếu nại';
        await deliverNotificationAndEmail(tx, {
          userId: lesson.teacher_id,
          lessonId: lesson.id,
          dedupeKey: `lesson_dispute:${dispute.id}:resolved:${lesson.teacher_id}`,
          title: 'Cập nhật khiếu nại buổi học',
          body: `Khiếu nại của buổi học lúc ${teacherTime} đã được quản trị viên xử lý (${teacherOutcomeLabel}). Ghi chú: ${note}`,
          templateKey: 'lesson.dispute_resolved',
          category: 'booking',
          actionUrl: `/teacher/buoi-hoc/${lesson.id}`,
          entityType: 'dispute',
          entityId: dispute.id,
          payload: {
            dispute_id: dispute.id,
            outcome: input.outcome,
            status: nextDisputeStatus,
            resolution_note: note,
          },
          now,
        });

        await appendAudit(tx, actor, 'lesson_dispute.resolved', 'lesson_dispute', dispute.id, {
          lesson_id: lesson.id,
          outcome: input.outcome,
          previous_dispute_status: dispute.status,
          dispute_status: nextDisputeStatus,
          previous_lesson_status: lesson.status,
          lesson_status: updatedLesson.status,
          version: updatedDispute.version,
        });

        return {
          status: 200,
          body: {
            dispute: updatedDispute,
            lesson: updatedLesson,
            credits,
          },
        };
      },
      async (tx) => {
        this.assertResolvePermissions(actor, input.outcome);
        const ref = required(
          (
            await tx.query<{
              lesson_id: string;
              enrollment_id: string;
              availability_id: string;
            }>(
              `SELECT d.lesson_id, l.enrollment_id, l.availability_id
               FROM lesson_disputes d
               JOIN lessons l ON l.id = d.lesson_id
               WHERE d.id = $1`,
              [disputeId],
            )
          ).rows[0],
        );
        await tx.query('SELECT id FROM enrollments WHERE id=$1 FOR UPDATE', [ref.enrollment_id]);
        await this.availabilities.lock(tx, ref.availability_id, true);
        await lessonFor(tx, actor, ref.lesson_id, 'manage', true);
      },
    );
  }
}
