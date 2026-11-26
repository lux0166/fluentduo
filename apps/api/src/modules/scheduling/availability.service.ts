import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { Clock } from '../../shared/clock/clock';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission, isAdminWithPermission } from '../../shared/authorization/actor';
import { AppError, checkVersion, required } from '../../shared/errors/app-error';
import { enrollmentFor } from '../academics/academics.public';
import { AvailabilityRepository } from './availability.repository';
import { canManageLesson, lessonFor } from './scheduling.public';
import { LESSON_MS, MAX_ADVANCE_MS, MIN_ADVANCE_MS } from './scheduling.policy';
import type {
  availabilityInput,
  availabilityPatch,
  availabilityQuery,
  slotQuery,
} from './scheduling.dto';

@Injectable()
export class AvailabilityService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityRepository) private readonly repo: AvailabilityRepository,
    @Inject(Pagination) private readonly pages: Pagination,
  ) {}
  private range(from: string, to: string, minMs = 1): [Date, Date] {
    const start = new Date(from),
      end = new Date(to);
    const span = end.getTime() - start.getTime();
    if (span < minMs || span > MAX_ADVANCE_MS) throw new AppError(422, 'INVALID_TIME_RANGE');
    return [start, end];
  }
  async create(actor: Actor, input: z.infer<typeof availabilityInput>) {
    const canManage = isAdminWithPermission(actor, 'scheduling.manage');
    if (!canManage && !actor.roles.includes('teacher')) throw new AppError(403, 'FORBIDDEN');
    if (!canManage && actor.id !== input.teacher_id) throw new AppError(404, 'NOT_FOUND');
    const [start, end] = this.range(input.starts_at, input.ends_at, LESSON_MS);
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
    const [from, to] = this.range(input.from, input.to);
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
    const [start, end] = this.range(input.starts_at, input.ends_at, LESSON_MS);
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
    });
  }
  async slots(actor: Actor, input: z.infer<typeof slotQuery>) {
    const [start, end] = this.range(input.from, input.to);
    let studentId = actor.roles.includes('student') ? actor.id : null;
    if (input.lesson_id) {
      const lesson = await lessonFor(this.db, actor, input.lesson_id);
      if (!canManageLesson(actor, lesson) && studentId !== lesson.student_id)
        throw new AppError(404, 'NOT_FOUND');
      studentId = lesson.student_id;
    } else if (input.enrollment_id) {
      studentId = (await enrollmentFor(this.db, actor, input.enrollment_id, 'book')).student_id;
    }
    const now = this.clock.now();
    return this.repo.slots(
      this.db,
      studentId,
      input.teacher_id,
      start,
      end,
      new Date(now.getTime() + MIN_ADVANCE_MS),
      new Date(now.getTime() + MAX_ADVANCE_MS),
      input.lesson_id ?? null,
    );
  }
}
