import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  requireAnyPermission,
  requirePermission,
} from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database, type SqlClient } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { appendAudit } from '../audit/audit.public';
import {
  deliverAdminNotification,
  deliverNotificationAndEmail,
} from '../notifications/notifications.public';
import { lockEnrollmentWithoutRoleCheck } from './academics.public';
import { AcademicsRepository } from './academics.repository';
import { checkFirstPurchaseSelectionChange } from './first-purchase.policy';
import type {
  adminEnrollmentChangeQuery,
  createEnrollmentChangeRequestInput,
  EnrollmentChangeKind,
  EnrollmentChangeRequestDto,
  EnrollmentChangeStatus,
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

@Injectable()
export class EnrollmentChangesService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Idempotency) private readonly idem: Idempotency,
    @Inject(Pagination) private readonly pages: Pagination,
    @Inject(AcademicsRepository) private readonly academics: AcademicsRepository,
  ) {}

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
          if (!(await this.academics.isActiveTeacher(tx, requestedMentorId))) {
            throw new AppError(409, 'TEACHER_UNAVAILABLE');
          }
        } else if (input.kind === 'pause') {
          if (enrollment.status !== 'active') {
            throw new AppError(409, 'INVALID_STATE');
          }
          if (input.pause_until) {
            const todayUtc = now.toISOString().slice(0, 10);
            if (input.pause_until < todayUtc) {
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

        if (input.action === 'approve') {
          if (reqRow.kind === 'change_mentor') {
            const newMentorId = reqRow.requested_mentor_id;
            if (!newMentorId) throw new AppError(409, 'INVALID_STATE');
            await checkFirstPurchaseSelectionChange(tx, enrollment.id, now);
            if (!(await this.academics.isActiveTeacher(tx, newMentorId))) {
              throw new AppError(409, 'TEACHER_UNAVAILABLE');
            }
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
          } else if (reqRow.kind === 'pause') {
            if (enrollment.status !== 'active') throw new AppError(409, 'INVALID_STATE');
            await tx.query(
              `UPDATE enrollments SET status = 'paused', version = version + 1 WHERE id = $1`,
              [enrollment.id],
            );
          } else {
            if (enrollment.status !== 'paused') throw new AppError(409, 'INVALID_STATE');
            await tx.query(
              `UPDATE enrollments SET status = 'active', version = version + 1 WHERE id = $1`,
              [enrollment.id],
            );
          }
        }

        const adminNote = input.admin_note?.trim() || null;
        await tx.query(
          `UPDATE enrollment_change_requests
           SET status = $2, admin_note = $3, reviewed_by = $4, reviewed_at = $5, version = version + 1
           WHERE id = $1`,
          [reqRow.id, nextStatus, adminNote, actor.id, now],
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
}
