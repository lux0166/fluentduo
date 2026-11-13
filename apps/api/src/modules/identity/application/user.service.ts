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
      if (status === 'blocked') await this.sessions.revokeForUser(tx, userId, this.clock.now());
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
  async list(
    actor: Actor,
    query: {
      role?: Role | undefined;
      status?: 'active' | 'blocked' | undefined;
      cursor?: string | undefined;
      limit: number;
    },
  ) {
    requireRole(actor, 'admin');
    const scope = `users:${query.role ?? ''}:${query.status ?? ''}`;
    const cursor = this.pagination.read(query.cursor, scope);
    const page = this.pagination.page(
      await this.users.list(query.role, query.status, cursor, query.limit),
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
