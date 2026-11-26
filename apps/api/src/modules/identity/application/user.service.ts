import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor, Role } from '../../../shared/authorization/actor';
import { requireRole } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { createRoleProfiles } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { settleCredit } from '../../billing/billing.public';
import { cancelLessonReminders } from '../../notifications/notifications.public';
import { SessionRepository } from '../infrastructure/session.repository';
import { safeUser, UserRepository } from '../infrastructure/user.repository';
import { PasswordHasher } from './password-hasher';

export interface CreateUserInput {
  email: string;
  display_name: string;
  roles: Role[];
  temporary_password: string;
}
export interface PatchUserInput {
  status?: 'active' | 'blocked' | undefined;
  display_name?: string | undefined;
  version: number;
}
const ADMIN_STATUS_LOCK = 741902313;

@Injectable()
export class UserService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(UserRepository) private readonly users: UserRepository,
    @Inject(SessionRepository) private readonly sessions: SessionRepository,
    @Inject(PasswordHasher) private readonly passwords: PasswordHasher,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(Pagination) private readonly pagination: Pagination,
  ) {}
  async create(actor: Actor, input: CreateUserInput) {
    requireRole(actor, 'admin');
    const hash = await this.passwords.hash(input.temporary_password);
    const userId = randomUUID();
    try {
      await this.db.transaction(async (tx) => {
        await this.users.create(tx, userId, input.email, input.display_name, hash, input.roles);
        await createRoleProfiles(tx, userId, input.roles);
        await appendAudit(tx, actor, 'user_created', 'user', userId, {
          roles: input.roles.join(','),
        });
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        Reflect.get(error, 'code') === '23505' &&
        Reflect.get(error, 'constraint') === 'users_email_key'
      )
        throw new AppError(409, 'EMAIL_EXISTS');
      throw error;
    }
    return required(await this.users.find(userId));
  }
  async patch(actor: Actor, userId: string, input: PatchUserInput) {
    requireRole(actor, 'admin');
    return this.db.transaction(async (tx) => {
      if (input.status === 'blocked')
        await tx.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_STATUS_LOCK]);
      const user = required(await this.users.lock(tx, userId));
      checkVersion(user.version, input.version);
      const status = input.status ?? user.status;
      const name = input.display_name ?? user.display_name;
      if (
        status === 'blocked' &&
        user.status === 'active' &&
        user.roles.includes('admin') &&
        !(await this.users.hasOtherActiveAdmin(tx, userId))
      )
        throw new AppError(409, 'LAST_ACTIVE_ADMIN');
      await this.users.patch(tx, userId, status, name);
      if (status === 'blocked') {
        const now = this.clock.now();
        await this.sessions.revokeForUser(tx, userId, now);
        const candidates = (
          await tx.query<{ enrollment_id: string; availability_id: string }>(
            `SELECT enrollment_id,availability_id FROM lesson_details WHERE (teacher_id=$1 OR student_id=$1) AND status='scheduled' AND starts_at>$2 ORDER BY enrollment_id,availability_id,id`,
            [userId, now],
          )
        ).rows;
        if (candidates.length) {
          const enrollmentIds = [...new Set(candidates.map((row) => row.enrollment_id))].sort();
          const availabilityIds = [...new Set(candidates.map((row) => row.availability_id))].sort();
          await tx.query(
            'SELECT id FROM enrollments WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',
            [enrollmentIds],
          );
          await tx.query(
            'SELECT id FROM teacher_availabilities WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',
            [availabilityIds],
          );
          const lessons = (
            await tx.query<{ id: string; enrollment_id: string; version: number }>(
              `SELECT l.id,l.enrollment_id,l.version FROM lessons l JOIN lesson_details d ON d.id=l.id WHERE (d.teacher_id=$1 OR d.student_id=$1) AND l.status='scheduled' AND l.starts_at>$2 ORDER BY l.id FOR UPDATE OF l`,
              [userId, now],
            )
          ).rows;
          for (const lesson of lessons) {
            await tx.query(
              `UPDATE lessons SET status='cancelled',cancellation_policy='refundable',cancellation_reason=$2,cancelled_at=$3,version=version+1 WHERE id=$1`,
              [lesson.id, 'Account blocked', now],
            );
            await settleCredit(tx, actor, lesson.enrollment_id, lesson.id, 'release');
            await cancelLessonReminders(tx, lesson.id);
            await appendAudit(tx, actor, 'lesson.cancelled', 'lesson', lesson.id, {
              previous_version: lesson.version,
              version: lesson.version + 1,
              reason: 'Account blocked',
              policy: 'refundable',
            });
          }
        }
      }
      await appendAudit(tx, actor, 'user_updated', 'user', userId, { status });
      return { ...safeUser(user), status, display_name: name, version: user.version + 1 };
    });
  }
  async resetPassword(
    actor: Actor,
    userId: string,
    password: string,
    version: number,
    reason: string,
  ): Promise<void> {
    requireRole(actor, 'admin');
    const hash = await this.passwords.hash(password);
    await this.db.transaction(async (tx) => {
      const user = required(await this.users.lock(tx, userId));
      checkVersion(user.version, version);
      await this.users.password(tx, userId, hash, true);
      await this.sessions.revokeForUser(tx, userId, this.clock.now());
      await appendAudit(tx, actor, 'password_reset', 'user', userId, { reason });
    });
  }
  async detail(actor: Actor, userId: string) {
    requireRole(actor, 'admin');
    const user = required(await this.users.find(userId));
    return {
      ...user,
      created_at: new Date(user.created_at).toISOString(),
    };
  }
  async list(
    actor: Actor,
    query: {
      role?: Role | undefined;
      status?: 'active' | 'blocked' | undefined;
      q?: string | undefined;
      cursor?: string | undefined;
      limit: number;
    },
  ) {
    requireRole(actor, 'admin');
    const scope = `users:${query.role ?? ''}:${query.status ?? ''}:${query.q ?? ''}`;
    const cursor = this.pagination.read(query.cursor, scope);
    const page = this.pagination.page(
      await this.users.list(query.role, query.status, query.q, cursor, query.limit),
      query.limit,
      scope,
    );
    return {
      ...page,
      items: page.items.map((user) => ({
        ...user,
        created_at: new Date(user.created_at).toISOString(),
      })),
    };
  }
}
