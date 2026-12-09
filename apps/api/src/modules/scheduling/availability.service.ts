import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { Clock } from '../../shared/clock/clock';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission, isAdminWithPermission } from '../../shared/authorization/actor';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { Idempotency } from '../../shared/idempotency/idempotency';
import { enrollmentFor } from '../academics/academics.public';
import { appendAudit } from '../audit/audit.public';
import { PlatformSettingsService } from '../admin/platform-settings.service';
import { AvailabilityRepository } from './availability.repository';
import type { Availability } from './availability.repository';
import { canManageLesson, lessonFor } from './scheduling.public';
import {
  DAY_MS,
  dayBoundsInTimezone,
  MAX_ADVANCE_MS,
  MAX_BATCH_HORIZON_MS,
  MIN_AVAILABILITY_MS,
  resolveSchedulingPolicyMs,
} from './scheduling.policy';
import type {
  availabilityInput,
  availabilityPatch,
  availabilityQuery,
  batchAvailabilityInput,
  blockDayInput,
  publicTeacherAvailabilityPreviewQuery,
  slotQuery,
} from './scheduling.dto';

interface NormalizedAvailability {
  id: string;
  teacher_id: string;
  starts_at: string;
  ends_at: string;
  version: number;
}

interface SlotRange {
  starts_at: string;
  ends_at: string;
}

function serializeAvailability(row: Availability): NormalizedAvailability {
  return {
    id: row.id,
    teacher_id: row.teacher_id,
    starts_at: new Date(row.starts_at).toISOString(),
    ends_at: new Date(row.ends_at).toISOString(),
    version: row.version,
  };
}

@Injectable()
export class AvailabilityService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityRepository) private readonly repo: AvailabilityRepository,
    @Inject(Pagination) private readonly pages: Pagination,
    @Optional() @Inject(Idempotency) private readonly idem?: Idempotency,
    @Optional()
    @Inject(PlatformSettingsService)
    private readonly platformSettings?: PlatformSettingsService,
  ) {}
  private range(from: string, to: string, minMs = 1, maxAdvanceMs = MAX_ADVANCE_MS): [Date, Date] {
    const start = new Date(from),
      end = new Date(to);
    const span = end.getTime() - start.getTime();
    if (span < minMs || span > maxAdvanceMs) throw new AppError(422, 'INVALID_TIME_RANGE');
    return [start, end];
  }
  async create(actor: Actor, input: z.infer<typeof availabilityInput>) {
    const canManage = isAdminWithPermission(actor, 'scheduling.manage');
    if (!canManage && !actor.roles.includes('teacher')) throw new AppError(403, 'FORBIDDEN');
    if (!canManage && actor.id !== input.teacher_id) throw new AppError(404, 'NOT_FOUND');
    const policy = resolveSchedulingPolicyMs(await this.platformSettings?.getSchedulingPolicy());
    const [start, end] = this.range(
      input.starts_at,
      input.ends_at,
      MIN_AVAILABILITY_MS,
      policy.maxAdvanceMs,
    );
    if (start < this.clock.now()) {
      throw new AppError(422, 'INVALID_TIME_RANGE');
    }
    return this.db.transaction((tx) => this.repo.create(tx, actor, input.teacher_id, start, end));
  }
  async get(actor: Actor, id: string) {
    const canRead = isAdminWithAnyPermission(actor, 'scheduling.view', 'scheduling.manage');
    if (!canRead && !actor.roles.includes('teacher')) throw new AppError(403, 'FORBIDDEN');
    const row = required(await this.repo.find(this.db, id));
    this.repo.assertOwner(actor, row, 'read');
    return row;
  }
  async list(actor: Actor, input: z.infer<typeof availabilityQuery>) {
    const canRead = isAdminWithAnyPermission(actor, 'scheduling.view', 'scheduling.manage');
    if (!canRead && !actor.roles.includes('teacher')) throw new AppError(403, 'FORBIDDEN');
    const teacherId = input.teacher_id ?? (canRead ? null : actor.id);
    if (!canRead && teacherId !== actor.id) throw new AppError(404, 'NOT_FOUND');
    const policy = resolveSchedulingPolicyMs(await this.platformSettings?.getSchedulingPolicy());
    const [from, to] = this.range(input.from, input.to, 1, policy.maxAdvanceMs);
    const scope = `availabilities:${actor.id}:${teacherId ?? ''}:${input.from}:${input.to}`;
    const rows = await this.repo.list(
      this.db,
      teacherId,
      from,
      to,
      input.limit + 1,
      this.pages.read(input.cursor, scope),
    );
    // Availability has no created_at; the shared opaque cursor uses the full starts_at timestamp.
    const page = this.pages.page(
      rows.map((row) => ({ ...row, created_at: row.starts_at })),
      input.limit,
      scope,
    );
    return {
      ...page,
      items: page.items.map(({ id, teacher_id, starts_at, ends_at, version }) => ({
        id,
        teacher_id,
        starts_at,
        ends_at,
        version,
      })),
    };
  }
  async patch(actor: Actor, id: string, input: z.infer<typeof availabilityPatch>) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    const policy = resolveSchedulingPolicyMs(await this.platformSettings?.getSchedulingPolicy());
    const [start, end] = this.range(
      input.starts_at,
      input.ends_at,
      MIN_AVAILABILITY_MS,
      policy.maxAdvanceMs,
    );
    return this.db.transaction(async (tx) => {
      const row = await this.repo.lock(tx, id);
      this.repo.assertOwner(actor, row, 'manage');
      checkVersion(row.version, input.version);
      return this.repo.patch(tx, actor, row, start, end);
    });
  }
  async remove(actor: Actor, id: string, version: number) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return this.db.transaction(async (tx) => {
      const row = await this.repo.lock(tx, id);
      this.repo.assertOwner(actor, row, 'manage');
      checkVersion(row.version, version);
      await this.repo.remove(tx, actor, row);
      await this.repo.recordException(tx, row.teacher_id, {
        blockedDate: null,
        startsAt: new Date(row.starts_at),
        endsAt: new Date(row.ends_at),
        reason: 'manual_delete',
      });
    });
  }
  async slots(actor: Actor, input: z.infer<typeof slotQuery>) {
    const policy = resolveSchedulingPolicyMs(await this.platformSettings?.getSchedulingPolicy());
    const [start, end] = this.range(input.from, input.to, 1, policy.maxAdvanceMs);
    let studentId = actor.roles.includes('student') ? actor.id : null;
    let durationMinutes: number = input.duration_minutes ?? 60;
    if (input.lesson_id) {
      const lesson = await lessonFor(this.db, actor, input.lesson_id);
      if (!canManageLesson(actor, lesson) && studentId !== lesson.student_id)
        throw new AppError(404, 'NOT_FOUND');
      if (
        input.duration_minutes !== undefined &&
        input.duration_minutes !== lesson.duration_minutes
      ) {
        throw new AppError(422, 'INVALID_LESSON_DURATION');
      }
      studentId = lesson.student_id;
      durationMinutes = lesson.duration_minutes;
    } else if (input.enrollment_id) {
      const enrollment = await enrollmentFor(this.db, actor, input.enrollment_id, 'book');
      studentId = enrollment.student_id;
      const courseRow = (
        await this.db.query<{ lesson_duration_minutes: number }>(
          'SELECT lesson_duration_minutes FROM courses WHERE id=$1',
          [enrollment.course_id],
        )
      ).rows[0];
      const courseDuration = courseRow?.lesson_duration_minutes ?? 60;
      if (input.duration_minutes !== undefined && input.duration_minutes !== courseDuration) {
        throw new AppError(422, 'INVALID_LESSON_DURATION');
      }
      durationMinutes = courseDuration;
    }
    const now = this.clock.now();
    const isAdmin = isAdminWithAnyPermission(actor, 'scheduling.view', 'scheduling.manage');
    const isSelfTeacher = actor.roles.includes('teacher') && actor.id === input.teacher_id;
    const requireApprovedPublicOrMentor = !isAdmin && !isSelfTeacher;
    return this.repo.slots(
      this.db,
      studentId,
      input.teacher_id,
      start,
      end,
      new Date(now.getTime() + policy.minAdvanceMs),
      new Date(now.getTime() + policy.maxAdvanceMs),
      input.lesson_id ?? null,
      durationMinutes,
      requireApprovedPublicOrMentor,
    );
  }
  async publicPreview(
    teacherId: string,
    input: z.infer<typeof publicTeacherAvailabilityPreviewQuery>,
  ) {
    const teacher = (
      await this.db.query<{ timezone: string }>(
        `SELECT p.timezone
         FROM teacher_profiles p
         JOIN users u ON u.id = p.user_id
         WHERE u.id = $1
           AND u.status = 'active'
           AND p.profile_review_status = 'approved'
           AND p.is_listed_publicly = TRUE
           AND EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.role = 'teacher')`,
        [teacherId],
      )
    ).rows[0];
    if (!teacher) throw new AppError(404, 'NOT_FOUND');

    const policy = resolveSchedulingPolicyMs(await this.platformSettings?.getSchedulingPolicy());
    const now = this.clock.now();
    const earliest = new Date(now.getTime() + policy.minAdvanceMs);
    const latest = new Date(now.getTime() + policy.maxAdvanceMs);
    const windowEnd = new Date(now.getTime() + input.days * DAY_MS);
    const durationMinutes = input.duration_minutes ?? 60;

    const rows = await this.repo.slots(
      this.db,
      null,
      teacherId,
      earliest,
      windowEnd,
      earliest,
      latest,
      null,
      durationMinutes,
      true,
    );
    return {
      teacher_id: teacherId,
      timezone: teacher.timezone || 'Asia/Ho_Chi_Minh',
      duration_minutes: durationMinutes,
      window_starts_at: earliest.toISOString(),
      window_ends_at: windowEnd.toISOString(),
      slots: rows.map((row) => ({
        starts_at: new Date(row.starts_at).toISOString(),
        ends_at: new Date(row.ends_at).toISOString(),
      })),
    };
  }
  private requireManageActor(actor: Actor) {
    if (!isAdminWithPermission(actor, 'scheduling.manage') && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
  }
  private resolveTeacherId(actor: Actor, requestedTeacherId?: string): string {
    const teacherId = requestedTeacherId ?? actor.id;
    if (!isAdminWithPermission(actor, 'scheduling.manage') && teacherId !== actor.id) {
      throw new AppError(404, 'NOT_FOUND');
    }
    return teacherId;
  }
  private partitionBatchSlots(
    slots: z.infer<typeof batchAvailabilityInput>['slots'],
    now: Date,
  ): {
    futureSlots: Array<{ start: Date; end: Date }>;
    skippedPast: SlotRange[];
  } {
    const horizonEnd = new Date(now.getTime() + MAX_BATCH_HORIZON_MS);
    const futureSlots: Array<{ start: Date; end: Date }> = [];
    const skippedPast: SlotRange[] = [];

    for (const slot of slots) {
      const start = new Date(slot.starts_at);
      const end = new Date(slot.ends_at);
      const span = end.getTime() - start.getTime();
      if (span < MIN_AVAILABILITY_MS || span > MAX_ADVANCE_MS || end > horizonEnd) {
        throw new AppError(422, 'INVALID_TIME_RANGE');
      }
      if (start < now) {
        skippedPast.push({ starts_at: start.toISOString(), ends_at: end.toISOString() });
      } else {
        futureSlots.push({ start, end });
      }
    }

    futureSlots.sort(
      (a, b) => a.start.getTime() - b.start.getTime() || a.end.getTime() - b.end.getTime(),
    );
    return { futureSlots, skippedPast };
  }
  async batchPreview(actor: Actor, input: z.infer<typeof batchAvailabilityInput>) {
    this.requireManageActor(actor);
    const teacherId = this.resolveTeacherId(actor, input.teacher_id);
    const { futureSlots, skippedPast } = this.partitionBatchSlots(input.slots, this.clock.now());

    const existingRanges = await this.db.transaction(async (tx) => {
      await tx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
      await this.repo.lockActiveTeacher(tx, teacherId, false);
      const firstFuture = futureSlots[0];
      if (!firstFuture) return [];
      const minStart = firstFuture.start;
      const maxEnd = new Date(Math.max(...futureSlots.map((s) => s.end.getTime())));
      return this.repo.listOverlappingRanges(tx, teacherId, minStart, maxEnd);
    });

    const normalizedExisting = existingRanges.map((row) => ({
      start: new Date(row.starts_at),
      end: new Date(row.ends_at),
    }));
    const accepted: Array<{ start: Date; end: Date }> = [];
    const created: NormalizedAvailability[] = [];
    const skippedOverlap: SlotRange[] = [];

    for (const candidate of futureSlots) {
      const overlapsDb = normalizedExisting.some(
        (row) => row.start < candidate.end && candidate.start < row.end,
      );
      const overlapsBatch = accepted.some(
        (acc) => acc.start < candidate.end && candidate.start < acc.end,
      );
      if (overlapsDb || overlapsBatch) {
        skippedOverlap.push({
          starts_at: candidate.start.toISOString(),
          ends_at: candidate.end.toISOString(),
        });
      } else {
        accepted.push(candidate);
        created.push({
          id: randomUUID(),
          teacher_id: teacherId,
          starts_at: candidate.start.toISOString(),
          ends_at: candidate.end.toISOString(),
          version: 1,
        });
      }
    }

    return {
      created_count: created.length,
      skipped_overlap_count: skippedOverlap.length,
      skipped_past_count: skippedPast.length,
      created,
      skipped_overlap: skippedOverlap,
      skipped_past: skippedPast,
    };
  }
  batch(actor: Actor, input: z.infer<typeof batchAvailabilityInput>, key: unknown) {
    if (!this.idem) throw new Error('Idempotency provider is required');
    this.requireManageActor(actor);
    const teacherId = this.resolveTeacherId(actor, input.teacher_id);
    return this.idem.execute(
      actor,
      'POST /teacher-availabilities/batch',
      key,
      input,
      async (tx) => {
        await this.repo.lockActiveTeacher(tx, teacherId, true);
        const { futureSlots, skippedPast } = this.partitionBatchSlots(
          input.slots,
          this.clock.now(),
        );
        const created: NormalizedAvailability[] = [];
        const skippedOverlap: SlotRange[] = [];

        for (const [index, slot] of futureSlots.entries()) {
          const inserted = await this.repo.insertBatchSlot(
            tx,
            teacherId,
            slot.start,
            slot.end,
            index,
          );
          if (inserted) {
            created.push(serializeAvailability(inserted));
          } else {
            skippedOverlap.push({
              starts_at: slot.start.toISOString(),
              ends_at: slot.end.toISOString(),
            });
          }
        }

        if (created.length > 0) {
          await appendAudit(tx, actor, 'availability.batch_created', 'teacher_profile', teacherId, {
            mode: 'batch',
          });
        }

        return {
          status: 201,
          body: {
            created_count: created.length,
            skipped_overlap_count: skippedOverlap.length,
            skipped_past_count: skippedPast.length,
            created,
            skipped_overlap: skippedOverlap,
            skipped_past: skippedPast,
          },
        };
      },
      async (tx) => {
        this.requireManageActor(actor);
        this.resolveTeacherId(actor, input.teacher_id);
        await this.repo.lockActiveTeacher(tx, teacherId, false);
      },
    );
  }
  blockDay(actor: Actor, input: z.infer<typeof blockDayInput>, key: unknown) {
    if (!this.idem) throw new Error('Idempotency provider is required');
    this.requireManageActor(actor);
    const teacherId = this.resolveTeacherId(actor, input.teacher_id);
    return this.idem.execute(
      actor,
      'POST /teacher-availabilities/block-day',
      key,
      input,
      async (tx) => {
        await this.repo.lockActiveTeacher(tx, teacherId, true);
        const teacherTz = await this.repo.teacherTimezone(tx, teacherId);
        const { dayStartUtc, dayEndUtc } = dayBoundsInTimezone(input.date, teacherTz);
        const overlapping = await this.repo.lockOverlappingForDay(
          tx,
          teacherId,
          dayStartUtc,
          dayEndUtc,
        );

        const deletedIds: string[] = [];
        const skippedWithLessons: NormalizedAvailability[] = [];
        const skippedSpanningMidnight: NormalizedAvailability[] = [];

        for (const row of overlapping) {
          if (row.has_lessons) {
            skippedWithLessons.push(serializeAvailability(row));
          } else if (new Date(row.starts_at) < dayStartUtc || new Date(row.ends_at) > dayEndUtc) {
            skippedSpanningMidnight.push(serializeAvailability(row));
          } else {
            deletedIds.push(row.id);
          }
        }

        await this.repo.deleteMany(tx, deletedIds);
        await this.repo.recordException(tx, teacherId, {
          blockedDate: input.date,
          startsAt: dayStartUtc,
          endsAt: dayEndUtc,
          reason: 'block_day',
        });
        const bookedLessons = await this.repo.listBookedLessonsInRange(
          tx,
          teacherId,
          dayStartUtc,
          dayEndUtc,
        );

        const firstDeletedId = deletedIds[0];
        if (firstDeletedId) {
          await appendAudit(tx, actor, 'availability.day_blocked', 'availability', firstDeletedId, {
            reason: `Blocked day ${input.date}`,
          });
        }

        return {
          status: 200,
          body: {
            date: input.date,
            deleted_ids: deletedIds,
            skipped_with_lessons: skippedWithLessons,
            skipped_spanning_midnight: skippedSpanningMidnight,
            booked_lessons: bookedLessons.map((lesson) => ({
              id: lesson.id,
              student_name: lesson.student_name,
              starts_at: new Date(lesson.starts_at).toISOString(),
              ends_at: new Date(lesson.ends_at).toISOString(),
              status: lesson.status,
            })),
          },
        };
      },
      async (tx) => {
        this.requireManageActor(actor);
        this.resolveTeacherId(actor, input.teacher_id);
        await this.repo.lockActiveTeacher(tx, teacherId, false);
      },
    );
  }
}
