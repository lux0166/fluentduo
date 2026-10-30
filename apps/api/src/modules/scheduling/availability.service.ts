import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../shared/database/database';
import { Pagination } from '../../shared/database/pagination';
import { Clock } from '../../shared/clock/clock';
import type { Actor } from '../../shared/authorization/actor';
import { isAdmin, requireRole } from '../../shared/authorization/actor';
import { AppError, checkVersion } from '../../shared/errors/app-error';
import { AvailabilityRepository } from './availability.repository';
import { MAX_ADVANCE_MS, MIN_ADVANCE_MS } from './scheduling.policy';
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
  async list(actor: Actor, input: z.infer<typeof availabilityQuery>) {
    requireRole(actor, 'admin', 'teacher');
    if (!isAdmin(actor) && actor.id !== input.teacher_id) throw new AppError(404, 'NOT_FOUND');
    const [from, to] = this.range(input.from, input.to);
    const scope = `availability:${actor.id}:${input.teacher_id}:${input.from}:${input.to}`;
    const cursor = this.pages.read(input.cursor, scope);
    const page = this.pages.page(
      await this.repo.list(this.db, input.teacher_id, from, to, input.limit + 1, cursor),
      input.limit,
      scope,
    );
    return {
      items: page.items.map((row) => ({
        id: row.id,
        teacher_id: row.teacher_id,
        starts_at: row.starts_at,
        ends_at: row.ends_at,
        version: row.version,
      })),
      next_cursor: page.next_cursor,
    };
  }
  private range(from: string, to: string): [Date, Date] {
    const start = new Date(from),
      end = new Date(to);
    if (end <= start || end.getTime() - start.getTime() > MAX_ADVANCE_MS)
      throw new AppError(422, 'INVALID_TIME_RANGE');
    return [start, end];
  }
  create(actor: Actor, input: z.infer<typeof availabilityInput>) {
    requireRole(actor, 'admin', 'teacher');
    if (!isAdmin(actor) && actor.id !== input.teacher_id) throw new AppError(404, 'NOT_FOUND');
    const [start, end] = this.range(input.starts_at, input.ends_at);
    return this.db.transaction((tx) => this.repo.create(tx, actor, input.teacher_id, start, end));
  }
  patch(actor: Actor, id: string, input: z.infer<typeof availabilityPatch>) {
    requireRole(actor, 'admin', 'teacher');
    const [start, end] = this.range(input.starts_at, input.ends_at);
    return this.db.transaction(async (tx) => {
      const row = await this.repo.lock(tx, id);
      this.repo.assertOwner(actor, row);
      checkVersion(row.version, input.version);
      return this.repo.patch(tx, actor, row, start, end);
    });
  }
  remove(actor: Actor, id: string, version: number) {
    requireRole(actor, 'admin', 'teacher');
    return this.db.transaction(async (tx) => {
      const row = await this.repo.lock(tx, id);
      this.repo.assertOwner(actor, row);
      checkVersion(row.version, version);
      await this.repo.remove(tx, actor, row);
    });
  }
  slots(actor: Actor, input: z.infer<typeof slotQuery>) {
    const [start, end] = this.range(input.from, input.to);
    const now = this.clock.now();
    return this.repo.slots(
      this.db,
      actor,
      input.teacher_id,
      start,
      end,
      new Date(now.getTime() + MIN_ADVANCE_MS),
      new Date(now.getTime() + MAX_ADVANCE_MS),
    );
  }
}
