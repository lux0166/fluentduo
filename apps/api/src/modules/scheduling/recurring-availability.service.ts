import { randomUUID } from 'node:crypto';
import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
  Optional,
} from '@nestjs/common';
import type { z } from 'zod';
import type { Actor } from '../../shared/authorization/actor';
import { isAdminWithAnyPermission, isAdminWithPermission } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { Database, type SqlClient } from '../../shared/database/database';
import { AppError, required } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import { AvailabilityRepository } from './availability.repository';
import {
  dateTimePartsInTimezone,
  DAY_MS,
  localDateTimeToUtc,
  MAX_BATCH_HORIZON_MS,
  MIN_AVAILABILITY_MINUTES,
  MIN_AVAILABILITY_MS,
  shiftCalendarDate,
} from './scheduling.policy';
import type {
  availabilityRuleInput,
  availabilityRuleQuery,
  materializeRulesInput,
} from './scheduling.dto';

export interface TeacherAvailabilityRule {
  id: string;
  teacher_id: string;
  weekday: number;
  local_start: string;
  local_end: string;
  timezone: string;
  active: boolean;
  effective_from: string;
  effective_until: string | null;
  created_at: string;
  updated_at: string;
}

const RULE_COLUMNS = `
  id,
  teacher_id,
  weekday,
  to_char(local_start, 'HH24:MI') AS local_start,
  to_char(local_end, 'HH24:MI') AS local_end,
  timezone,
  active,
  to_char(effective_from, 'YYYY-MM-DD') AS effective_from,
  to_char(effective_until, 'YYYY-MM-DD') AS effective_until,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
  to_char(updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at
`;

const RECURRING_MATERIALIZE_INTERVAL_MS = 6 * 60 * 60 * 1000;
const RECURRING_STARTUP_DELAY_MS = 15_000;

function parseClockMinutes(clock: string): number {
  const [hh, mm] = clock.split(':');
  return Number(hh) * 60 + Number(mm);
}

@Injectable()
export class RecurringAvailabilityService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RecurringAvailabilityService.name);
  private timer: ReturnType<typeof setInterval> | null = null;
  private startupTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AvailabilityRepository) private readonly availabilities: AvailabilityRepository,
    @Optional() private readonly skipBackgroundTimer = false,
    @Optional() private readonly startupDelayMs = RECURRING_STARTUP_DELAY_MS,
  ) {}

  onModuleInit(): void {
    if (this.skipBackgroundTimer || process.env.NODE_ENV === 'test') return;
    this.startupTimer = setTimeout(() => {
      this.startupTimer = null;
      void this.materializeAllActiveRules().catch((error: unknown) => {
        this.logger.warn(
          `Recurring availability startup materialization failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }, this.startupDelayMs);
    this.startupTimer.unref();

    this.timer = setInterval(() => {
      void this.materializeAllActiveRules().catch((error: unknown) => {
        this.logger.warn(
          `Recurring availability materialization tick failed: ${error instanceof Error ? error.message : String(error)}`,
        );
      });
    }, RECURRING_MATERIALIZE_INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.startupTimer) {
      clearTimeout(this.startupTimer);
      this.startupTimer = null;
    }
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private requireReadActor(actor: Actor): boolean {
    const canAdminRead = isAdminWithAnyPermission(actor, 'scheduling.view', 'scheduling.manage');
    if (!canAdminRead && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return canAdminRead;
  }

  private requireManageActor(actor: Actor): boolean {
    const canAdminManage = isAdminWithPermission(actor, 'scheduling.manage');
    if (!canAdminManage && !actor.roles.includes('teacher')) {
      throw new AppError(403, 'FORBIDDEN');
    }
    return canAdminManage;
  }

  private resolveTargetTeacherId(actor: Actor, requestedTeacherId?: string): string {
    const teacherId = requestedTeacherId ?? actor.id;
    if (!isAdminWithPermission(actor, 'scheduling.manage') && teacherId !== actor.id) {
      throw new AppError(404, 'NOT_FOUND');
    }
    return teacherId;
  }

  async list(actor: Actor, query: z.infer<typeof availabilityRuleQuery>) {
    const canAdminRead = this.requireReadActor(actor);
    const teacherId = query.teacher_id ?? (canAdminRead ? null : actor.id);
    if (!canAdminRead && teacherId !== actor.id) {
      throw new AppError(404, 'NOT_FOUND');
    }
    const items = (
      await this.db.query<TeacherAvailabilityRule>(
        `SELECT ${RULE_COLUMNS}
         FROM teacher_availability_rules
         WHERE ($1::uuid IS NULL OR teacher_id = $1)
         ORDER BY weekday ASC, local_start ASC, id ASC`,
        [teacherId],
      )
    ).rows;
    return { items };
  }

  async create(actor: Actor, input: z.infer<typeof availabilityRuleInput>) {
    this.requireManageActor(actor);
    const teacherId = this.resolveTargetTeacherId(actor, input.teacher_id);

    const startMins = parseClockMinutes(input.local_start);
    const endMins = parseClockMinutes(input.local_end);
    if (endMins - startMins < MIN_AVAILABILITY_MINUTES) {
      throw new AppError(422, 'INVALID_TIME_RANGE');
    }

    return this.db.transaction(async (tx) => {
      await this.availabilities.lockActiveTeacher(tx, teacherId, true);
      const timezone = input.timezone ?? (await this.availabilities.teacherTimezone(tx, teacherId));
      const now = this.clock.now();
      const effectiveFrom = input.effective_from ?? dateTimePartsInTimezone(now, timezone).dateKey;
      const effectiveUntil = input.effective_until ?? null;
      if (effectiveUntil !== null && effectiveUntil < effectiveFrom) {
        throw new AppError(422, 'INVALID_TIME_RANGE');
      }

      const rule = required(
        (
          await tx.query<TeacherAvailabilityRule>(
            `INSERT INTO teacher_availability_rules (
               id, teacher_id, weekday, local_start, local_end, timezone, active, effective_from, effective_until
             ) VALUES ($1, $2, $3, $4::time, $5::time, $6, TRUE, $7::date, $8::date)
             RETURNING ${RULE_COLUMNS}`,
            [
              randomUUID(),
              teacherId,
              input.weekday,
              input.local_start,
              input.local_end,
              timezone,
              effectiveFrom,
              effectiveUntil,
            ],
          )
        ).rows[0],
      );

      const { createdCount, skippedCount } = await this.materializeRuleInTx(
        tx,
        rule,
        now,
        input.materialize_days,
      );

      await appendAudit(tx, actor, 'availability_rule.created', 'availability_rule', rule.id, {
        weekday: rule.weekday,
        timezone: rule.timezone,
        materialized_count: createdCount,
      });

      return {
        rule,
        materialized_count: createdCount,
        skipped_count: skippedCount,
      };
    });
  }

  async remove(actor: Actor, id: string): Promise<void> {
    const canAdminManage = this.requireManageActor(actor);
    await this.db.transaction(async (tx) => {
      const rule = required(
        (
          await tx.query<{ id: string; teacher_id: string }>(
            'SELECT id, teacher_id FROM teacher_availability_rules WHERE id = $1 FOR UPDATE',
            [id],
          )
        ).rows[0],
      );
      if (!canAdminManage && rule.teacher_id !== actor.id) {
        throw new AppError(404, 'NOT_FOUND');
      }
      await tx.query('DELETE FROM teacher_availability_rules WHERE id = $1', [id]);
      await appendAudit(tx, actor, 'availability_rule.deleted', 'availability_rule', id);
    });
  }

  async materialize(actor: Actor, input: z.infer<typeof materializeRulesInput>) {
    this.requireManageActor(actor);
    const teacherId = this.resolveTargetTeacherId(actor, input.teacher_id);
    return this.db.transaction(async (tx) => {
      await this.availabilities.lockActiveTeacher(tx, teacherId, true);
      const rules = (
        await tx.query<TeacherAvailabilityRule>(
          `SELECT ${RULE_COLUMNS}
           FROM teacher_availability_rules
           WHERE teacher_id = $1 AND active = TRUE
           ORDER BY weekday ASC, local_start ASC, id ASC`,
          [teacherId],
        )
      ).rows;

      const now = this.clock.now();
      let createdCount = 0;
      let skippedCount = 0;
      for (const rule of rules) {
        const res = await this.materializeRuleInTx(tx, rule, now, input.horizon_days);
        createdCount += res.createdCount;
        skippedCount += res.skippedCount;
      }
      return { created_count: createdCount, skipped_count: skippedCount };
    });
  }

  async materializeAllActiveRules(horizonDays = 35): Promise<{ created: number; skipped: number }> {
    const teacherRows = (
      await this.db.query<{ teacher_id: string }>(
        `SELECT DISTINCT r.teacher_id
         FROM teacher_availability_rules r
         JOIN users u ON u.id = r.teacher_id
         WHERE r.active = TRUE
           AND u.status = 'active'
           AND EXISTS (SELECT 1 FROM user_roles ur WHERE ur.user_id = u.id AND ur.role = 'teacher')`,
      )
    ).rows;
    let totalCreated = 0;
    let totalSkipped = 0;
    const now = this.clock.now();
    for (const { teacher_id: teacherId } of teacherRows) {
      try {
        await this.db.transaction(async (tx) => {
          await this.availabilities.lockActiveTeacher(tx, teacherId, true);
          const rules = (
            await tx.query<TeacherAvailabilityRule>(
              `SELECT ${RULE_COLUMNS}
               FROM teacher_availability_rules
               WHERE teacher_id = $1 AND active = TRUE
               ORDER BY weekday ASC, local_start ASC, id ASC`,
              [teacherId],
            )
          ).rows;
          for (const rule of rules) {
            const res = await this.materializeRuleInTx(tx, rule, now, horizonDays);
            totalCreated += res.createdCount;
            totalSkipped += res.skippedCount;
          }
        });
      } catch (error) {
        this.logger.warn(
          `Skipping recurring availability materialization for teacher ${teacherId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    return { created: totalCreated, skipped: totalSkipped };
  }

  private async materializeRuleInTx(
    tx: SqlClient,
    rule: TeacherAvailabilityRule,
    now: Date,
    horizonDays: number,
  ): Promise<{ createdCount: number; skippedCount: number }> {
    const horizonEnd = new Date(
      Math.min(now.getTime() + horizonDays * DAY_MS, now.getTime() + MAX_BATCH_HORIZON_MS),
    );
    const todayInTz = dateTimePartsInTimezone(now, rule.timezone).dateKey;
    const startScanDate = rule.effective_from > todayInTz ? rule.effective_from : todayInTz;

    let createdCount = 0;
    let skippedCount = 0;
    let savepointIdx = 0;

    for (let offset = 0; offset <= horizonDays + 1; offset += 1) {
      const candidateDate = shiftCalendarDate(startScanDate, offset);
      if (rule.effective_until && candidateDate > rule.effective_until) break;
      const weekday = new Date(`${candidateDate}T00:00:00Z`).getUTCDay();
      if (weekday !== rule.weekday) continue;

      const startUtc = localDateTimeToUtc(candidateDate, rule.local_start, rule.timezone);
      const endUtc = localDateTimeToUtc(candidateDate, rule.local_end, rule.timezone);

      if (endUtc > horizonEnd) break;
      if (startUtc < now || endUtc.getTime() - startUtc.getTime() < MIN_AVAILABILITY_MS) {
        continue;
      }

      if (
        await this.availabilities.hasExceptionOverlap(
          tx,
          rule.teacher_id,
          startUtc,
          endUtc,
          candidateDate,
        )
      ) {
        skippedCount += 1;
        continue;
      }

      const lessonConflict = await tx.query(
        `SELECT 1 FROM lesson_details
         WHERE teacher_id = $1
           AND status <> 'cancelled'
           AND starts_at < $3
           AND ends_at > $2
         LIMIT 1`,
        [rule.teacher_id, startUtc, endUtc],
      );
      if (lessonConflict.rowCount) {
        skippedCount += 1;
        continue;
      }

      const inserted = await this.availabilities.insertBatchSlot(
        tx,
        rule.teacher_id,
        startUtc,
        endUtc,
        savepointIdx,
      );
      savepointIdx += 1;
      if (inserted) {
        createdCount += 1;
      } else {
        skippedCount += 1;
      }
    }

    return { createdCount, skippedCount };
  }
}
