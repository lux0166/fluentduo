import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import type { Transaction } from '../../shared/database/database';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithPermission, requireRole } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { AppError, checkVersion } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { settleCredit } from '../billing/billing.public';
import { appendAudit } from '../audit/audit.public';
import { cancelLessonReminders, deliverNotification } from '../notifications/notifications.public';
import { LessonNotesService } from '../learning/learning.public';
import { AvailabilityRepository } from './availability.repository';
import { LessonRepository } from './lesson.repository';
import { canManageLesson, lessonFor } from './scheduling.public';
import { cancellationKind } from './scheduling.policy';
import type { cancellationInput, completionInput, meetingInput } from './scheduling.dto';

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
  cancel(actor: Actor, id: string, input: z.infer<typeof cancellationInput>, key: unknown) {
    if (
      !isAdminWithPermission(actor, 'scheduling.manage') &&
      !actor.roles.includes('teacher') &&
      !actor.roles.includes('student')
    ) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.idem.execute(
      actor,
      `POST /lessons/${id}/cancellations`,
      key,
      input,
      async (tx) => {
        const row = await this.lock(tx, actor, id);
        checkVersion(row.version, input.version);
        if (row.status !== 'scheduled') throw new AppError(409, 'INVALID_STATE');
        const center = canManageLesson(actor, row);
        const isStudent = actor.roles.includes('student') && row.student_id === actor.id;
        if (!center && !isStudent) throw new AppError(404, 'NOT_FOUND');
        const now = this.clock.now();
        const kind = cancellationKind(
          !center,
          new Date(row.starts_at),
          now,
          input.accept_late_charge,
        );
        const updated = await this.lessons.cancel(tx, row, input.reason, kind, now);
        const credits = await settleCredit(tx, actor, row.enrollment_id, row.id, kind);
        await cancelLessonReminders(tx, row.id);
        if (actor.id !== row.teacher_id) {
          await deliverNotification(tx, {
            userId: row.teacher_id,
            lessonId: row.id,
            dedupeKey: `lesson:${row.id}:cancelled:${row.teacher_id}`,
            title: 'Buổi học đã bị hủy',
            body: 'Một buổi học trong lịch dạy của bạn vừa bị hủy.',
            now,
          });
        }
        if (actor.id !== row.student_id) {
          await deliverNotification(tx, {
            userId: row.student_id,
            lessonId: row.id,
            dedupeKey: `lesson:${row.id}:cancelled:${row.student_id}`,
            title: 'Buổi học đã bị hủy',
            body: 'Một buổi học trong lịch học của bạn vừa bị hủy.',
            now,
          });
        }
        await appendAudit(tx, actor, 'lesson.cancelled', 'lesson', id, {
          previous_version: row.version,
          version: updated.version,
          reason: input.reason,
          policy: kind === 'release' ? 'refundable' : 'late',
        });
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
  }
  complete(actor: Actor, id: string, input: z.infer<typeof completionInput>, key: unknown) {
    requireRole(actor, 'teacher');
    return this.idem.execute(
      actor,
      `POST /lessons/${id}/completions`,
      key,
      input,
      async (tx) => {
        const row = await this.lock(tx, actor, id, 'teach');
        checkVersion(row.version, input.version);
        if (row.status !== 'scheduled') throw new AppError(409, 'INVALID_STATE');
        const now = this.clock.now();
        if (now < new Date(row.ends_at)) throw new AppError(409, 'TOO_EARLY');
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
        await this.lock(tx, actor, id, 'teach');
      },
    );
  }
  meeting(actor: Actor, id: string, input: z.infer<typeof meetingInput>) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const url = new URL(input.meeting_url);
    const allowed = this.config.env.MEETING_HOSTS.split(',').map((v) => v.trim().toLowerCase());
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !allowed.includes(url.hostname.toLowerCase())
    )
      throw new AppError(422, 'INVALID_MEETING_URL');
    return this.db.transaction(async (tx) => {
      const row = await this.lock(tx, actor, id, 'manage');
      checkVersion(row.version, input.version);
      if (row.status !== 'scheduled') throw new AppError(409, 'INVALID_STATE');
      const updated = await this.lessons.meeting(tx, row, url.href);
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
  }
}
