import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  requireAnyPermission,
  requirePermission,
} from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database, type SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import { appendAudit } from '../audit/audit.public';
import { settleCredit } from '../billing/billing.public';
import {
  cancelLessonReminders,
  deliverAdminNotification,
  deliverNotificationAndEmail,
} from '../notifications/notifications.public';
import { AvailabilityRepository } from '../scheduling/availability.repository';
import { dateTimePartsInTimezone } from '../scheduling/scheduling.policy';
import { lockEnrollmentWithoutRoleCheck } from './academics.public';
import { AcademicsRepository } from './academics.repository';
import {
  checkFirstPurchaseSelectionChange,
  firstPurchaseBooking,
  requireFirstPurchaseSlots,
  requireFirstPurchaseTeacher,
} from './first-purchase.policy';
import type {
  adminEnrollmentChangeQuery,
  createEnrollmentChangeRequestInput,
  createHandoffNoteInput,
  EnrollmentChangeKind,
  EnrollmentChangeRequestDto,
  EnrollmentChangeStatus,
  HandoffNoteDto,
  reviewEnrollmentChangeRequestInput,
  withdrawEnrollmentChangeRequestInput,
} from './enrollment-changes.dto';

const CHANGE_COLUMNS = `
  r.id,
  r.enrollment_id,
  r.student_id,
  su.display_name AS student_name,
  e.course_title_snapshot AS course_title,
  e.mentor_id AS current_mentor_id,
  cm.display_name AS current_mentor_name,
  e.status AS enrollment_status,
  r.kind,
  r.requested_mentor_id,
  rm.display_name AS requested_mentor_name,
  to_char(r.pause_until, 'YYYY-MM-DD') AS pause_until,
  r.reason,
  r.status,
  r.admin_note,
  r.reviewed_by,
  rby.display_name AS reviewed_by_name,
  CASE WHEN r.reviewed_at IS NULL THEN NULL
       ELSE to_char(r.reviewed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  END AS reviewed_at,
  r.version,
  to_char(r.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
`;

const CHANGE_FROM = `
  FROM enrollment_change_requests r
  JOIN enrollments e ON e.id = r.enrollment_id
  JOIN users su ON su.id = r.student_id
  JOIN users cm ON cm.id = e.mentor_id
  LEFT JOIN users rm ON rm.id = r.requested_mentor_id
  LEFT JOIN users rby ON rby.id = r.reviewed_by
`;

interface LockedChangeRow {
  id: string;
  enrollment_id: string;
  student_id: string;
  kind: EnrollmentChangeKind;
  requested_mentor_id: string | null;
  pause_until: string | null;
  reason: string;
  status: EnrollmentChangeStatus;
  version: number;
}

const KIND_LABELS: Record<EnrollmentChangeKind, string> = {
  change_mentor: 'đổi giáo viên phụ trách',
  pause: 'bảo lưu khóa học',
  resume: 'tiếp tục học lại',
};

const AUTO_RESUME_POLL_INTERVAL_MS = 60 * 60 * 1000;

@Injectable()
export class EnrollmentChangesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EnrollmentChangesService.name);
  private timer: ReturnType<typeof setInterval> | undefined;
  private destroyed = false;
  private running = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(AcademicsRepository) private readonly academics: AcademicsRepository,
    @Optional()
    @Inject(AvailabilityRepository)
    private readonly availability: AvailabilityRepository = new AvailabilityRepository(),
    @Optional() @Inject(AppConfig) private readonly config?: AppConfig,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
  ) {}

  onModuleInit(): void {
    if (this.destroyed || this.config?.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      void this.tickAutoResume();
    }, AUTO_RESUME_POLL_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private async tickAutoResume(): Promise<void> {
    if (this.destroyed || this.running) return;
    this.running = true;
    try {
      await this.autoResumePausedEnrollments();
    } catch {
      this.logger.warn('Paused enrollment auto-resume sweep deferred');
    } finally {
      this.running = false;
    }
  }

  private async resumeEnrollmentInTx(
    tx: SqlClient,
    enrollmentId: string,
    now: Date,
  ): Promise<void> {
    const pauseMeta = (
      await tx.query<{ paused_at: Date | null }>(
        'SELECT paused_at FROM enrollments WHERE id = $1',
        [enrollmentId],
      )
    ).rows[0];
    const pausedAt = pauseMeta?.paused_at ? new Date(pauseMeta.paused_at) : null;
    const pausedMs = pausedAt ? Math.max(0, now.getTime() - pausedAt.getTime()) : 0;
    if (pausedMs > 0) {
      await tx.query(
        `UPDATE payment_credit_lots
         SET expires_at = expires_at + ($2::bigint * INTERVAL '1 millisecond')
         WHERE enrollment_id = $1
           AND remaining_units > 0
           AND expires_at IS NOT NULL`,
        [enrollmentId, pausedMs],
      );
    }
    await tx.query(
      `UPDATE enrollments
       SET status = 'active',
           paused_at = NULL,
           pause_until = NULL,
           version = version + 1
       WHERE id = $1`,
      [enrollmentId],
    );
  }

  async autoResumePausedEnrollments(): Promise<number> {
    if (this.destroyed) return 0;
    const now = this.clock.now();
    const todayVn = dateTimePartsInTimezone(now, 'Asia/Ho_Chi_Minh').dateKey;
    const candidates = (
      await this.db.query<{ id: string }>(
        `SELECT id
         FROM enrollments
         WHERE status = 'paused'
           AND pause_until IS NOT NULL
           AND pause_until <= $1::date
         ORDER BY pause_until ASC, id ASC
         LIMIT 100`,
        [todayVn],
      )
    ).rows;

    let resumed = 0;
    for (const row of candidates) {
      if (this.destroyed) break;
      await this.db.transaction(async (tx) => {
        const locked = (
          await tx.query<{
            id: string;
            student_id: string;
            mentor_id: string;
            course_title_snapshot: string;
            status: string;
            pause_until: string | null;
          }>(
            `SELECT id, student_id, mentor_id, course_title_snapshot, status,
                    to_char(pause_until, 'YYYY-MM-DD') AS pause_until
             FROM enrollments
             WHERE id = $1
             FOR UPDATE SKIP LOCKED`,
            [row.id],
          )
        ).rows[0];
        if (
          !locked ||
          locked.status !== 'paused' ||
          !locked.pause_until ||
          locked.pause_until > todayVn
        ) {
          return;
        }
        await this.resumeEnrollmentInTx(tx, locked.id, now);
        await deliverNotificationAndEmail(tx, {
          userId: locked.student_id,
          dedupeKey: `enrollment:${locked.id}:auto_resumed:${locked.pause_until}:${locked.student_id}`,
          title: 'Khóa học đã tự động kích hoạt lại',
          body: `Thời gian bảo lưu khóa ${locked.course_title_snapshot} đã kết thúc. Khóa học của bạn đã sẵn sàng để đặt lịch học trở lại.`,
          templateKey: 'enrollment_change.approved',
          category: 'learning',
          actionUrl: `/student/lich-hoc?ho-so=${locked.id}`,
          entityType: 'enrollment',
          entityId: locked.id,
          payload: { enrollment_id: locked.id, kind: 'resume', auto_resumed: true },
          now,
        });
        await deliverNotificationAndEmail(tx, {
          userId: locked.mentor_id,
          dedupeKey: `enrollment:${locked.id}:auto_resumed:${locked.pause_until}:${locked.mentor_id}`,
          title: 'Học viên đã hết thời gian bảo lưu',
          body: `Khóa học ${locked.course_title_snapshot} do bạn phụ trách đã tự động kích hoạt lại sau thời gian bảo lưu.`,
          templateKey: 'enrollment_change.approved',
          category: 'learning',
          actionUrl: `/teacher/hoc-vien?ho-so=${locked.id}`,
          entityType: 'enrollment',
          entityId: locked.id,
          payload: { enrollment_id: locked.id, kind: 'resume', auto_resumed: true },
          now,
        });
        await appendAudit(tx, null, 'enrollment.auto_resumed', 'enrollment', locked.id, {
          pause_until: locked.pause_until,
        });
        resumed += 1;
      });
    }
    return resumed;
  }

  private async byId(sql: SqlClient, id: string): Promise<EnrollmentChangeRequestDto> {
    return required(
      (
        await sql.query<EnrollmentChangeRequestDto>(
          `SELECT ${CHANGE_COLUMNS} ${CHANGE_FROM} WHERE r.id = $1`,
          [id],
        )
      ).rows[0],
    );
  }

  private async requireStudentOwnedEnrollment(tx: SqlClient, actor: Actor, enrollmentId: string) {
    if (!actor.roles.includes('student')) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const enrollment = await lockEnrollmentWithoutRoleCheck(tx, enrollmentId);
    if (enrollment.student_id !== actor.id) {
      throw new AppError(404, 'NOT_FOUND');
    }
    return enrollment;
  }

  create(
    actor: Actor,
    enrollmentId: string,
    input: z.infer<typeof createEnrollmentChangeRequestInput>,
    key: unknown,
  ) {
    return this.idem.execute(
      actor,
      `POST /enrollments/${enrollmentId}/change-requests`,
      key,
      input,
      async (tx) => {
        const enrollment = await this.requireStudentOwnedEnrollment(tx, actor, enrollmentId);
        if (enrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }
        const now = this.clock.now();

        if (input.kind === 'change_mentor') {
          const requestedMentorId = input.requested_mentor_id;
          if (!requestedMentorId) throw new AppError(422, 'VALIDATION_FAILED');
          if (requestedMentorId === enrollment.student_id) {
            throw new AppError(422, 'SELF_MENTORING_NOT_ALLOWED');
          }
          if (requestedMentorId === enrollment.mentor_id) {
            throw new AppError(409, 'INVALID_STATE');
          }
          const publicApprovedTeacher = await tx.query(
            `SELECT u.id FROM users u
             JOIN teacher_profiles p ON p.user_id = u.id
             JOIN user_roles r ON r.user_id = u.id AND r.role = 'teacher'
             WHERE u.id = $1
               AND u.status = 'active'
               AND p.profile_review_status = 'approved'
               AND p.is_listed_publicly = TRUE`,
            [requestedMentorId],
          );
          if (!publicApprovedTeacher.rowCount) {
            throw new AppError(409, 'TEACHER_UNAVAILABLE');
          }
        } else if (input.kind === 'pause') {
          if (enrollment.status !== 'active') {
            throw new AppError(409, 'INVALID_STATE');
          }
          if (input.pause_until) {
            const todayVn = dateTimePartsInTimezone(now, 'Asia/Ho_Chi_Minh').dateKey;
            if (input.pause_until < todayVn) {
              throw new AppError(422, 'INVALID_DATE');
            }
          }
        } else {
          if (enrollment.status !== 'paused') {
            throw new AppError(409, 'INVALID_STATE');
          }
        }

        const existingPending = await tx.query(
          `SELECT 1 FROM enrollment_change_requests
           WHERE enrollment_id = $1 AND kind = $2 AND status = 'pending'
           FOR UPDATE`,
          [enrollmentId, input.kind],
        );
        if (existingPending.rowCount) {
          throw new AppError(409, 'CHANGE_REQUEST_ALREADY_PENDING');
        }

        const requestId = randomUUID();
        await tx.query(
          `INSERT INTO enrollment_change_requests (
             id, enrollment_id, student_id, kind, requested_mentor_id, pause_until, reason, status, version, created_at
           ) VALUES ($1, $2, $3, $4, $5, $6::date, $7, 'pending', 1, $8)`,
          [
            requestId,
            enrollmentId,
            actor.id,
            input.kind,
            input.requested_mentor_id ?? null,
            input.pause_until ?? null,
            input.reason.trim(),
            now,
          ],
        );

        await deliverAdminNotification(tx, {
          dedupePrefix: `enrollment_change:${requestId}:created`,
          title: `Yêu cầu ${KIND_LABELS[input.kind]} mới`,
          body: `${actor.display_name} đã gửi yêu cầu ${KIND_LABELS[input.kind]} cho khóa ${enrollment.course_title_snapshot}.`,
          now,
          permissions: ['academics.manage'],
          actionUrl: '/admin/yeu-cau-ghi-danh?tab=changes',
          entityType: 'enrollment',
          entityId: enrollmentId,
        });

        await appendAudit(
          tx,
          actor,
          'enrollment_change_request.created',
          'enrollment_change_request',
          requestId,
          {
            status: 'pending',
            version: 1,
          },
        );

        return { status: 201, body: await this.byId(tx, requestId) };
      },
      async (tx) => {
        await this.requireStudentOwnedEnrollment(tx, actor, enrollmentId);
      },
    );
  }

  async listForEnrollment(
    actor: Actor,
    enrollmentId: string,
    input: { limit: number; cursor?: string | undefined },
  ) {
    const canAdmin = isAdminWithAnyPermission(actor, 'academics.view', 'academics.manage');
    const row = (
      await this.db.query<{ id: string; student_id: string }>(
        'SELECT id, student_id FROM enrollments WHERE id = $1',
        [enrollmentId],
      )
    ).rows[0];
    if (!row) throw new AppError(404, 'NOT_FOUND');
    const isOwner = actor.roles.includes('student') && actor.id === row.student_id;
    if (!canAdmin && !isOwner) {
      throw new AppError(404, 'NOT_FOUND');
    }

    const scope = `enrollment-changes:${enrollmentId}`;
    const cursor = this.pages.read(input.cursor, scope);
    const rows = (
      await this.db.query<EnrollmentChangeRequestDto>(
        `SELECT ${CHANGE_COLUMNS} ${CHANGE_FROM}
         WHERE r.enrollment_id = $1
           AND ($2::timestamptz IS NULL OR (r.created_at, r.id) < ($2::timestamptz, $3::uuid))
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT $4`,
        [enrollmentId, cursor?.created_at ?? null, cursor?.id ?? null, input.limit + 1],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }

  async listAdmin(actor: Actor, input: z.infer<typeof adminEnrollmentChangeQuery>) {
    requireAnyPermission(actor, 'academics.view', 'academics.manage');
    const scope = `admin:enrollment-changes:${input.status ?? ''}:${input.kind ?? ''}`;
    const cursor = this.pages.read(input.cursor, scope);
    const rows = (
      await this.db.query<EnrollmentChangeRequestDto>(
        `SELECT ${CHANGE_COLUMNS} ${CHANGE_FROM}
         WHERE ($1::text IS NULL OR r.status = $1)
           AND ($2::text IS NULL OR r.kind = $2)
           AND ($3::timestamptz IS NULL OR (r.created_at, r.id) < ($3::timestamptz, $4::uuid))
         ORDER BY r.created_at DESC, r.id DESC
         LIMIT $5`,
        [
          input.status ?? null,
          input.kind ?? null,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          input.limit + 1,
        ],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }

  review(
    actor: Actor,
    requestId: string,
    input: z.infer<typeof reviewEnrollmentChangeRequestInput>,
    key: unknown,
  ) {
    requirePermission(actor, 'academics.manage');
    return this.idem.execute(
      actor,
      `POST /admin/enrollment-change-requests/${requestId}/review`,
      key,
      input,
      async (tx) => {
        const ref = required(
          (
            await tx.query<{ enrollment_id: string }>(
              'SELECT enrollment_id FROM enrollment_change_requests WHERE id = $1',
              [requestId],
            )
          ).rows[0],
        );

        // Lock order: enrollments -> enrollment_change_requests
        const enrollment = await lockEnrollmentWithoutRoleCheck(tx, ref.enrollment_id);
        const reqRow = required(
          (
            await tx.query<LockedChangeRow>(
              `SELECT id, enrollment_id, student_id, kind, requested_mentor_id,
                      to_char(pause_until, 'YYYY-MM-DD') AS pause_until, reason, status, version
               FROM enrollment_change_requests
               WHERE id = $1
               FOR UPDATE`,
              [requestId],
            )
          ).rows[0],
        );

        checkVersion(reqRow.version, input.version);
        if (reqRow.status !== 'pending') {
          throw new AppError(409, 'INVALID_STATE');
        }
        if (enrollment.status === 'closed') {
          throw new AppError(409, 'ENROLLMENT_CLOSED');
        }

        const now = this.clock.now();
        const nextStatus: EnrollmentChangeStatus =
          input.action === 'approve' ? 'approved' : 'rejected';

        let previousMentorId: string | null = null;
        if (input.action === 'approve') {
          if (reqRow.kind === 'change_mentor') {
            const newMentorId = reqRow.requested_mentor_id;
            if (!newMentorId) throw new AppError(409, 'INVALID_STATE');
            await checkFirstPurchaseSelectionChange(tx, enrollment.id, now);
            const approvedMentor = await tx.query(
              `SELECT u.id FROM users u
               JOIN teacher_profiles p ON p.user_id = u.id
               JOIN user_roles r ON r.user_id = u.id AND r.role = 'teacher'
               WHERE u.id = $1
                 AND u.status = 'active'
                 AND p.profile_review_status = 'approved'
                 AND (
                   p.is_listed_publicly = TRUE
                   OR EXISTS (
                     SELECT 1 FROM enrollments e2
                     WHERE e2.student_id = $2
                       AND e2.mentor_id = u.id
                       AND e2.status IN ('active', 'paused')
                   )
                 )`,
              [newMentorId, enrollment.student_id],
            );
            if (!approvedMentor.rowCount) {
              throw new AppError(409, 'TEACHER_UNAVAILABLE');
            }
            const purchase = await firstPurchaseBooking(tx, enrollment.id);
            if (purchase?.mentor_required) {
              if (await this.academics.hasOutstandingLessons(tx, enrollment.id)) {
                throw new AppError(409, 'FIRST_LESSON_ALREADY_BOOKED');
              }
              const autoProvision =
                (this.config?.env.MEETING_LINK_PROVIDER ?? 'manual') !== 'manual';
              await requireFirstPurchaseTeacher(tx, newMentorId, true, autoProvision);
              const courseDuration =
                (
                  await tx.query<{ lesson_duration_minutes: number }>(
                    'SELECT lesson_duration_minutes FROM courses WHERE id = $1',
                    [enrollment.course_id],
                  )
                ).rows[0]?.lesson_duration_minutes ?? 60;
              const policyConfig = await this.platformSettings?.getSchedulingPolicy();
              await requireFirstPurchaseSlots(
                tx,
                this.availability,
                enrollment.student_id,
                newMentorId,
                now,
                courseDuration,
                policyConfig,
              );
            }
            previousMentorId = enrollment.mentor_id;
            await tx.query(
              'UPDATE enrollments SET mentor_id = $2, version = version + 1 WHERE id = $1',
              [enrollment.id, newMentorId],
            );

            // Sync chat thread to the new mentor so existing conversation continues seamlessly
            const targetThread = (
              await tx.query<{ id: string }>(
                'SELECT id FROM chat_threads WHERE enrollment_id = $1 AND teacher_id = $2 FOR UPDATE',
                [enrollment.id, newMentorId],
              )
            ).rows[0];
            if (!targetThread) {
              await tx.query(
                'UPDATE chat_threads SET teacher_id = $2 WHERE enrollment_id = $1 AND teacher_id = $3',
                [enrollment.id, newMentorId, enrollment.mentor_id],
              );
            } else {
              const oldThread = (
                await tx.query<{ id: string; last_message_at: Date | null }>(
                  'SELECT id, last_message_at FROM chat_threads WHERE enrollment_id = $1 AND teacher_id = $2 FOR UPDATE',
                  [enrollment.id, enrollment.mentor_id],
                )
              ).rows[0];
              if (oldThread && oldThread.id !== targetThread.id) {
                await tx.query('UPDATE chat_messages SET thread_id = $2 WHERE thread_id = $1', [
                  oldThread.id,
                  targetThread.id,
                ]);
                if (oldThread.last_message_at) {
                  await tx.query(
                    'UPDATE chat_threads SET last_message_at = GREATEST(COALESCE(last_message_at, $2), $2) WHERE id = $1',
                    [targetThread.id, oldThread.last_message_at],
                  );
                }
              }
            }

            await deliverNotificationAndEmail(tx, {
              userId: enrollment.mentor_id,
              dedupeKey: `enrollment_change:${reqRow.id}:approved:${enrollment.mentor_id}`,
              title: 'Cập nhật chuyển giao học viên',
              body: `Học viên khóa ${enrollment.course_title_snapshot} đã được chuyển sang giáo viên phụ trách mới. Vui lòng ghi chú bàn giao nếu cần.`,
              templateKey: 'enrollment_change.approved',
              category: 'learning',
              actionUrl: '/teacher/hoc-vien',
              entityType: 'enrollment',
              entityId: enrollment.id,
              payload: {
                change_request_id: reqRow.id,
                enrollment_id: enrollment.id,
                kind: reqRow.kind,
                role: 'previous_mentor',
              },
              now,
            });
            await deliverNotificationAndEmail(tx, {
              userId: newMentorId,
              dedupeKey: `enrollment_change:${reqRow.id}:approved:${newMentorId}`,
              title: 'Bạn có học viên mới được phân công',
              body: `Bạn vừa được phân công phụ trách khóa ${enrollment.course_title_snapshot}. Hãy kiểm tra ghi chú bàn giao và lịch học.`,
              templateKey: 'enrollment_change.approved',
              category: 'learning',
              actionUrl: `/teacher/hoc-vien?ho-so=${enrollment.id}`,
              entityType: 'enrollment',
              entityId: enrollment.id,
              payload: {
                change_request_id: reqRow.id,
                enrollment_id: enrollment.id,
                kind: reqRow.kind,
                role: 'new_mentor',
              },
              now,
            });
          } else if (reqRow.kind === 'pause') {
            if (enrollment.status !== 'active') throw new AppError(409, 'INVALID_STATE');
            await tx.query(
              `UPDATE enrollments
               SET status = 'paused',
                   paused_at = $2,
                   pause_until = $3::date,
                   version = version + 1
               WHERE id = $1`,
              [enrollment.id, now, reqRow.pause_until],
            );

            // Cancel future scheduled lessons cleanly (lock availabilities -> lessons in canonical order)
            const futureRefs = (
              await tx.query<{ id: string; availability_id: string }>(
                `SELECT id, availability_id
                 FROM lessons
                 WHERE enrollment_id = $1 AND status = 'scheduled' AND starts_at > $2
                 ORDER BY id`,
                [enrollment.id, now],
              )
            ).rows;
            if (futureRefs.length > 0) {
              const availIds = [...new Set(futureRefs.map((r) => r.availability_id))].sort();
              await tx.query(
                'SELECT id FROM teacher_availabilities WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE',
                [availIds],
              );
              const lockedLessons = (
                await tx.query<{
                  id: string;
                  starts_at: Date;
                  teacher_id: string;
                  version: number;
                }>(
                  `SELECT l.id, l.starts_at,
                          COALESCE(l.substitute_teacher_id, a.teacher_id) AS teacher_id,
                          l.version
                   FROM lessons l
                   JOIN teacher_availabilities a ON a.id = l.availability_id
                   WHERE l.id = ANY($1::uuid[]) AND l.status = 'scheduled'
                   ORDER BY l.id
                   FOR UPDATE OF l`,
                  [futureRefs.map((r) => r.id)],
                )
              ).rows;
              for (const lesson of lockedLessons) {
                await tx.query(
                  `UPDATE lessons
                   SET status = 'cancelled',
                       cancellation_reason = 'Học viên bảo lưu khóa học',
                       cancellation_policy = 'refundable',
                       cancelled_at = $2,
                       cancelled_by = $3,
                       version = version + 1
                   WHERE id = $1`,
                  [lesson.id, now, actor.id],
                );
                await settleCredit(tx, actor, enrollment.id, lesson.id, 'release', now);
                await cancelLessonReminders(tx, lesson.id);
                await tx.query(
                  `UPDATE curriculum_lessons
                   SET booked_lesson_id = NULL, updated_at = $2
                   WHERE booked_lesson_id = $1 AND status <> 'delivered'`,
                  [lesson.id, now],
                );
                await tx.query(
                  `UPDATE learning_packages
                   SET review_status = 'rejected',
                       review_note = COALESCE(review_note, 'Buổi học bị hủy do học viên bảo lưu khóa học'),
                       version = version + 1,
                       updated_at = $2
                   WHERE booked_lesson_id = $1
                     AND stage = 'stage_3_pre_lesson'
                     AND review_status = 'pending_review'`,
                  [lesson.id, now],
                );
                await tx.query(
                  `UPDATE lesson_substitute_requests
                   SET status = 'cancelled', version = version + 1
                   WHERE lesson_id = $1 AND status IN ('open', 'accepted_by_teacher')`,
                  [lesson.id],
                );
                await deliverNotificationAndEmail(tx, {
                  userId: lesson.teacher_id,
                  lessonId: lesson.id,
                  dedupeKey: `lesson:${lesson.id}:cancelled_by_pause:${lesson.teacher_id}`,
                  title: 'Buổi học bị hủy do học viên bảo lưu',
                  body: `Một buổi học trong khóa ${enrollment.course_title_snapshot} đã bị hủy vì học viên được duyệt bảo lưu khóa học.`,
                  templateKey: 'lesson.cancelled',
                  category: 'booking',
                  actionUrl: `/teacher/buoi-hoc/${lesson.id}`,
                  entityType: 'lesson',
                  entityId: lesson.id,
                  payload: { starts_at: lesson.starts_at, enrollment_id: enrollment.id },
                  now,
                });
                await appendAudit(tx, actor, 'lesson.cancelled', 'lesson', lesson.id, {
                  previous_version: lesson.version,
                  version: lesson.version + 1,
                  reason: 'Học viên bảo lưu khóa học',
                  policy: 'refundable',
                });
              }
            }
          } else {
            if (enrollment.status !== 'paused') throw new AppError(409, 'INVALID_STATE');
            await this.resumeEnrollmentInTx(tx, enrollment.id, now);
          }
        }

        const adminNote = input.admin_note?.trim() || null;
        await tx.query(
          `UPDATE enrollment_change_requests
           SET status = $2,
               admin_note = $3,
               reviewed_by = $4,
               reviewed_at = $5,
               previous_mentor_id = COALESCE($6::uuid, previous_mentor_id),
               version = version + 1
           WHERE id = $1`,
          [reqRow.id, nextStatus, adminNote, actor.id, now, previousMentorId],
        );

        const actionLabel = KIND_LABELS[reqRow.kind];
        const title =
          input.action === 'approve'
            ? `Đã chấp thuận yêu cầu ${actionLabel}`
            : `Từ chối yêu cầu ${actionLabel}`;
        const body =
          input.action === 'approve'
            ? `Yêu cầu ${actionLabel} cho khóa ${enrollment.course_title_snapshot} đã được quản trị viên phê duyệt.${adminNote ? ` Ghi chú: ${adminNote}` : ''}`
            : `Yêu cầu ${actionLabel} cho khóa ${enrollment.course_title_snapshot} chưa được chấp thuận.${adminNote ? ` Lý do: ${adminNote}` : ''}`;

        await deliverNotificationAndEmail(tx, {
          userId: enrollment.student_id,
          dedupeKey: `enrollment_change:${reqRow.id}:${nextStatus}:${enrollment.student_id}`,
          title,
          body,
          templateKey:
            input.action === 'approve'
              ? 'enrollment_change.approved'
              : 'enrollment_change.rejected',
          category: 'learning',
          actionUrl: `/student/lich-hoc?ho-so=${enrollment.id}`,
          entityType: 'enrollment',
          entityId: enrollment.id,
          payload: {
            change_request_id: reqRow.id,
            enrollment_id: enrollment.id,
            kind: reqRow.kind,
            status: nextStatus,
          },
          now,
        });

        await appendAudit(
          tx,
          actor,
          `enrollment_change_request.${nextStatus}`,
          'enrollment_change_request',
          reqRow.id,
          {
            status: nextStatus,
            previous_status: reqRow.status,
            previous_version: reqRow.version,
            version: reqRow.version + 1,
            ...(adminNote ? { reason: adminNote } : {}),
          },
        );

        return { status: 200, body: await this.byId(tx, reqRow.id) };
      },
      () => requirePermission(actor, 'academics.manage'),
    );
  }

  withdraw(
    actor: Actor,
    requestId: string,
    input: z.infer<typeof withdrawEnrollmentChangeRequestInput>,
    key: unknown,
  ) {
    return this.idem.execute(
      actor,
      `POST /enrollment-change-requests/${requestId}/withdraw`,
      key,
      input,
      async (tx) => {
        if (!actor.roles.includes('student')) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const ref = required(
          (
            await tx.query<{ enrollment_id: string; student_id: string }>(
              'SELECT enrollment_id, student_id FROM enrollment_change_requests WHERE id = $1',
              [requestId],
            )
          ).rows[0],
        );
        if (ref.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
        await lockEnrollmentWithoutRoleCheck(tx, ref.enrollment_id);
        const reqRow = required(
          (
            await tx.query<LockedChangeRow>(
              `SELECT id, enrollment_id, student_id, kind, requested_mentor_id,
                      to_char(pause_until, 'YYYY-MM-DD') AS pause_until, reason, status, version
               FROM enrollment_change_requests
               WHERE id = $1
               FOR UPDATE`,
              [requestId],
            )
          ).rows[0],
        );
        checkVersion(reqRow.version, input.version);
        if (reqRow.status !== 'pending') {
          throw new AppError(409, 'INVALID_STATE');
        }
        await tx.query(
          `UPDATE enrollment_change_requests
           SET status = 'withdrawn', version = version + 1
           WHERE id = $1`,
          [requestId],
        );
        await appendAudit(
          tx,
          actor,
          'enrollment_change_request.withdrawn',
          'enrollment_change_request',
          requestId,
          {
            status: 'withdrawn',
            previous_status: reqRow.status,
            previous_version: reqRow.version,
            version: reqRow.version + 1,
          },
        );
        return { status: 200, body: await this.byId(tx, requestId) };
      },
      async (tx) => {
        if (!actor.roles.includes('student')) {
          throw new AppError(404, 'NOT_FOUND');
        }
        const ref = (
          await tx.query<{ student_id: string }>(
            'SELECT student_id FROM enrollment_change_requests WHERE id = $1',
            [requestId],
          )
        ).rows[0];
        if (!ref || ref.student_id !== actor.id) {
          throw new AppError(404, 'NOT_FOUND');
        }
      },
    );
  }

  private async assertHandoffNoteAccess(
    sql: SqlClient,
    actor: Actor,
    enrollmentId: string,
  ): Promise<{ id: string; mentor_id: string; student_id: string }> {
    const enrollment = (
      await sql.query<{ id: string; mentor_id: string; student_id: string }>(
        'SELECT id, mentor_id, student_id FROM enrollments WHERE id = $1',
        [enrollmentId],
      )
    ).rows[0];
    if (!enrollment) throw new AppError(404, 'NOT_FOUND');

    const isAdmin = isAdminWithAnyPermission(
      actor,
      'academics.view',
      'academics.manage',
      'scheduling.view',
      'scheduling.manage',
    );
    if (isAdmin) return enrollment;

    if (!actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    if (enrollment.mentor_id === actor.id) {
      return enrollment;
    }

    const related = await sql.query(
      `SELECT 1 WHERE
         EXISTS (
           SELECT 1 FROM enrollment_change_requests
           WHERE enrollment_id = $1
             AND kind = 'change_mentor'
             AND status = 'approved'
             AND (previous_mentor_id = $2 OR requested_mentor_id = $2)
         )
         OR EXISTS (
           SELECT 1 FROM lessons l
           JOIN teacher_availabilities a ON a.id = l.availability_id
           WHERE l.enrollment_id = $1
             AND (l.substitute_teacher_id = $2 OR a.teacher_id = $2)
         )
         OR EXISTS (
           SELECT 1 FROM lesson_substitute_requests sr
           JOIN lessons l ON l.id = sr.lesson_id
           WHERE l.enrollment_id = $1
             AND sr.candidate_teacher_id = $2
             AND sr.status IN ('accepted_by_teacher', 'approved')
         )`,
      [enrollmentId, actor.id],
    );
    if (!related.rowCount) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return enrollment;
  }

  private async handoffNoteById(sql: SqlClient, noteId: string): Promise<HandoffNoteDto> {
    return required(
      (
        await sql.query<HandoffNoteDto>(
          `SELECT n.id,
                  n.enrollment_id,
                  n.author_id,
                  au.display_name AS author_name,
                  n.from_teacher_id,
                  ft.display_name AS from_teacher_name,
                  n.to_teacher_id,
                  tt.display_name AS to_teacher_name,
                  n.handoff_kind,
                  n.summary,
                  n.learner_profile,
                  n.strengths,
                  n.recurring_errors,
                  n.curriculum_position,
                  n.next_lesson_recommendations,
                  n.preferred_topics,
                  to_char(n.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
           FROM enrollment_handoff_notes n
           JOIN users au ON au.id = n.author_id
           LEFT JOIN users ft ON ft.id = n.from_teacher_id
           LEFT JOIN users tt ON tt.id = n.to_teacher_id
           WHERE n.id = $1`,
          [noteId],
        )
      ).rows[0],
    );
  }

  async listHandoffNotes(
    actor: Actor,
    enrollmentId: string,
    input: { limit: number; cursor?: string | undefined },
  ) {
    await this.assertHandoffNoteAccess(this.db, actor, enrollmentId);
    const scope = `enrollment-handoff-notes:${enrollmentId}`;
    const cursor = this.pages.read(input.cursor, scope);
    const rows = (
      await this.db.query<HandoffNoteDto>(
        `SELECT n.id,
                n.enrollment_id,
                n.author_id,
                au.display_name AS author_name,
                n.from_teacher_id,
                ft.display_name AS from_teacher_name,
                n.to_teacher_id,
                tt.display_name AS to_teacher_name,
                n.handoff_kind,
                n.summary,
                n.learner_profile,
                n.strengths,
                n.recurring_errors,
                n.curriculum_position,
                n.next_lesson_recommendations,
                n.preferred_topics,
                to_char(n.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
         FROM enrollment_handoff_notes n
         JOIN users au ON au.id = n.author_id
         LEFT JOIN users ft ON ft.id = n.from_teacher_id
         LEFT JOIN users tt ON tt.id = n.to_teacher_id
         WHERE n.enrollment_id = $1
           AND ($2::timestamptz IS NULL OR (n.created_at, n.id) < ($2::timestamptz, $3::uuid))
         ORDER BY n.created_at DESC, n.id DESC
         LIMIT $4`,
        [enrollmentId, cursor?.created_at ?? null, cursor?.id ?? null, input.limit + 1],
      )
    ).rows;
    return this.pages.page(rows, input.limit, scope);
  }

  createHandoffNote(
    actor: Actor,
    enrollmentId: string,
    input: z.infer<typeof createHandoffNoteInput>,
    key: unknown,
  ) {
    return this.idem.execute(
      actor,
      `POST /enrollments/${enrollmentId}/handoff-notes`,
      key,
      input,
      async (tx) => {
        const enrollment = await this.assertHandoffNoteAccess(tx, actor, enrollmentId);
        const now = this.clock.now();
        const noteId = randomUUID();
        const fromTeacherId =
          input.from_teacher_id !== undefined
            ? input.from_teacher_id
            : actor.roles.includes('teacher')
              ? actor.id
              : null;
        const toTeacherId =
          input.to_teacher_id !== undefined
            ? input.to_teacher_id
            : enrollment.mentor_id !== fromTeacherId
              ? enrollment.mentor_id
              : null;

        await tx.query(
          `INSERT INTO enrollment_handoff_notes (
             id, enrollment_id, author_id, from_teacher_id, to_teacher_id,
             handoff_kind, summary, learner_profile, strengths, recurring_errors,
             curriculum_position, next_lesson_recommendations, preferred_topics, created_at
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
          [
            noteId,
            enrollmentId,
            actor.id,
            fromTeacherId,
            toTeacherId,
            input.handoff_kind,
            input.summary.trim(),
            input.learner_profile ?? null,
            input.strengths ?? null,
            input.recurring_errors ?? null,
            input.curriculum_position ?? null,
            input.next_lesson_recommendations ?? null,
            input.preferred_topics ?? null,
            now,
          ],
        );

        await appendAudit(
          tx,
          actor,
          'enrollment_handoff_note.created',
          'enrollment_handoff_note',
          noteId,
          {
            enrollment_id: enrollmentId,
            handoff_kind: input.handoff_kind,
          },
        );

        return { status: 201, body: await this.handoffNoteById(tx, noteId) };
      },
      async (tx) => {
        await this.assertHandoffNoteAccess(tx, actor, enrollmentId);
      },
    );
  }
}
