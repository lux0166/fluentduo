import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor, Role } from '../../../shared/authorization/actor';
import {
  isAdminWithAnyPermission,
  isAdminWithPermission,
  isPermissionSubset,
  requireAnyPermission,
  requirePermission,
} from '../../../shared/authorization/actor';
import {
  ADMIN_PERMISSIONS,
  SUPER_ADMIN_ROLE_ID,
  type AdminPermission,
} from '../../../shared/authorization/permissions';
import { Clock } from '../../../shared/clock/clock';
import { Database, type SqlClient } from '../../../shared/database/database';
import { Pagination } from '../../../shared/database/pagination';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { createRoleProfiles } from '../../academics/academics.public';
import { appendAudit } from '../../audit/audit.public';
import { settleCredit } from '../../billing/billing.public';
import { cancelLessonReminders } from '../../notifications/notifications.public';
import { PasswordResetRepository } from '../infrastructure/password-reset.repository';
import { RbacRepository } from '../infrastructure/rbac.repository';
import { SessionRepository } from '../infrastructure/session.repository';
import { safeUser, UserRepository } from '../infrastructure/user.repository';
import { PasswordHasher } from './password-hasher';

export interface CreateUserInput {
  email: string;
  display_name: string;
  roles: Role[];
  admin_role_ids?: string[] | undefined;
  temporary_password: string;
}
export interface PatchUserInput {
  status?: 'active' | 'blocked' | undefined;
  display_name?: string | undefined;
  version: number;
}
export interface UpdateUserRolesInput {
  version: number;
  roles?: Role[] | undefined;
  admin_role_ids?: string[] | undefined;
  reason: string;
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
    @Optional() @Inject(RbacRepository) private readonly rbac?: RbacRepository,
    @Optional()
    @Inject(PasswordResetRepository)
    private readonly passwordResets?: PasswordResetRepository,
  ) {}

  private async resolveAdminRolePermissions(
    sql: SqlClient,
    roleIds: readonly string[],
  ): Promise<AdminPermission[]> {
    if (!this.rbac) throw new Error('RbacRepository is required');
    const resolved = await this.rbac.findPermissionsForRoleIds(sql, roleIds);
    if (resolved.foundRoleIds.length !== roleIds.length) {
      throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
        { path: ['admin_role_ids'], code: 'INVALID_VALUE' },
      ]);
    }
    return resolved.permissions;
  }

  private async cancelFutureScheduledLessons(
    tx: SqlClient,
    actor: Actor,
    userId: string,
    now: Date,
    scope: { asTeacher: boolean; asStudent: boolean },
    reason: string,
  ): Promise<void> {
    if (!scope.asTeacher && !scope.asStudent) return;
    const roleCondition =
      scope.asTeacher && scope.asStudent
        ? '(teacher_id=$1 OR student_id=$1)'
        : scope.asTeacher
          ? 'teacher_id=$1'
          : 'student_id=$1';
    const candidates = (
      await tx.query<{ enrollment_id: string; availability_id: string }>(
        `SELECT enrollment_id,availability_id FROM lesson_details WHERE ${roleCondition} AND status='scheduled' AND starts_at>$2 ORDER BY enrollment_id,availability_id,id`,
        [userId, now],
      )
    ).rows;
    if (!candidates.length) return;
    const enrollmentIds = [...new Set(candidates.map((row) => row.enrollment_id))].sort();
    const availabilityIds = [...new Set(candidates.map((row) => row.availability_id))].sort();
    await tx.query('SELECT id FROM enrollments WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE', [
      enrollmentIds,
    ]);
    await tx.query(
      'SELECT id FROM teacher_availabilities WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',
      [availabilityIds],
    );
    const detailRoleCondition =
      scope.asTeacher && scope.asStudent
        ? '(d.teacher_id=$1 OR d.student_id=$1)'
        : scope.asTeacher
          ? 'd.teacher_id=$1'
          : 'd.student_id=$1';
    const lessons = (
      await tx.query<{ id: string; enrollment_id: string; version: number }>(
        `SELECT l.id,l.enrollment_id,l.version FROM lessons l JOIN lesson_details d ON d.id=l.id WHERE ${detailRoleCondition} AND l.status='scheduled' AND l.starts_at>$2 ORDER BY l.id FOR UPDATE OF l`,
        [userId, now],
      )
    ).rows;
    for (const lesson of lessons) {
      await tx.query(
        `UPDATE lessons SET status='cancelled',cancellation_policy='refundable',cancellation_reason=$2,cancelled_at=$3,version=version+1 WHERE id=$1`,
        [lesson.id, reason, now],
      );
      await settleCredit(tx, actor, lesson.enrollment_id, lesson.id, 'release');
      await cancelLessonReminders(tx, lesson.id);
      await appendAudit(tx, actor, 'lesson.cancelled', 'lesson', lesson.id, {
        previous_version: lesson.version,
        version: lesson.version + 1,
        reason,
        policy: 'refundable',
      });
    }
  }

  private async deleteFutureUnbookedAvailabilities(
    tx: SqlClient,
    actor: Actor,
    teacherId: string,
    now: Date,
  ): Promise<void> {
    const locked = (
      await tx.query<{ id: string }>(
        `SELECT id FROM teacher_availabilities a
        WHERE a.teacher_id=$1 AND a.starts_at>$2
          AND NOT EXISTS (SELECT 1 FROM lessons l WHERE l.availability_id=a.id)
        ORDER BY a.id FOR UPDATE`,
        [teacherId, now],
      )
    ).rows;
    if (!locked.length) return;
    const deleted = (
      await tx.query<{ id: string }>(
        `DELETE FROM teacher_availabilities a
        WHERE a.id=ANY($1::uuid[])
          AND NOT EXISTS (SELECT 1 FROM lessons l WHERE l.availability_id=a.id)
        RETURNING a.id`,
        [locked.map((row) => row.id)],
      )
    ).rows;
    for (const row of deleted) {
      await appendAudit(tx, actor, 'availability.deleted', 'availability', row.id);
    }
  }

  async create(actor: Actor, input: CreateUserInput) {
    requirePermission(actor, 'users.manage');
    const includesAdmin = input.roles.includes('admin');
    let requestedAdminRoleIds: string[] = [];
    if (includesAdmin) {
      requirePermission(actor, 'rbac.manage');
      if (input.admin_role_ids !== undefined) {
        if (input.admin_role_ids.length === 0) {
          throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
            { path: ['admin_role_ids'], code: 'TOO_SMALL' },
          ]);
        }
        requestedAdminRoleIds = input.admin_role_ids;
      } else {
        if (!isPermissionSubset(ADMIN_PERMISSIONS, actor.permissions)) {
          throw new AppError(403, 'PRIVILEGE_ESCALATION');
        }
        requestedAdminRoleIds = [SUPER_ADMIN_ROLE_ID];
      }
    } else if (input.admin_role_ids !== undefined) {
      throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
        { path: ['admin_role_ids'], code: 'INVALID_VALUE' },
      ]);
    }
    const hash = await this.passwords.hash(input.temporary_password);
    const userId = randomUUID();
    try {
      await this.db.transaction(async (tx) => {
        if (includesAdmin) {
          const effectivePermissions = await this.resolveAdminRolePermissions(
            tx,
            requestedAdminRoleIds,
          );
          if (!isPermissionSubset(effectivePermissions, actor.permissions)) {
            throw new AppError(403, 'PRIVILEGE_ESCALATION');
          }
        }
        await this.users.create(tx, userId, input.email, input.display_name, hash, input.roles, {
          adminRoleIds: requestedAdminRoleIds,
          assignedBy: actor.id,
        });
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
    const created = required(await this.users.find(userId));
    return {
      ...created,
      created_at: new Date(created.created_at).toISOString(),
    };
  }
  async patch(actor: Actor, userId: string, input: PatchUserInput) {
    requirePermission(actor, 'users.manage');
    return this.db.transaction(async (tx) => {
      if (input.status === 'blocked')
        await tx.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_STATUS_LOCK]);
      const user = required(await this.users.lock(tx, userId));
      checkVersion(user.version, input.version);
      if (!isPermissionSubset(user.permissions, actor.permissions)) {
        throw new AppError(403, 'PRIVILEGE_ESCALATION');
      }
      const status = input.status ?? user.status;
      const name = input.display_name ?? user.display_name;
      const isActiveSuperAdmin =
        user.status === 'active' &&
        user.roles.includes('admin') &&
        user.admin_roles.some((role) => role.id === SUPER_ADMIN_ROLE_ID);
      if (
        status === 'blocked' &&
        isActiveSuperAdmin &&
        !(await this.users.hasOtherActiveSuperAdmin(tx, userId))
      )
        throw new AppError(409, 'LAST_ACTIVE_ADMIN');
      await this.users.patch(tx, userId, status, name);
      if (status === 'blocked') {
        const now = this.clock.now();
        await this.passwordResets?.invalidateActiveForUser(tx, userId, now);
        await this.sessions.revokeForUser(tx, userId, now);
        await this.cancelFutureScheduledLessons(
          tx,
          actor,
          userId,
          now,
          { asTeacher: true, asStudent: true },
          'Account blocked',
        );
      }
      await appendAudit(tx, actor, 'user_updated', 'user', userId, { status });
      return {
        ...safeUser(user),
        status,
        display_name: name,
        version: user.version + 1,
        created_at: new Date(user.created_at).toISOString(),
      };
    });
  }
  async updateRoles(actor: Actor, userId: string, input: UpdateUserRolesInput) {
    requirePermission(actor, 'rbac.manage');
    return this.db.transaction(async (tx) => {
      await tx.query('SELECT pg_advisory_xact_lock($1)', [ADMIN_STATUS_LOCK]);
      const user = required(await this.users.lock(tx, userId));
      checkVersion(user.version, input.version);
      if (!isPermissionSubset(user.permissions, actor.permissions)) {
        throw new AppError(403, 'PRIVILEGE_ESCALATION');
      }
      const effectiveRoles = input.roles ?? user.roles;
      const nextHasAdmin = effectiveRoles.includes('admin');
      if (!nextHasAdmin && input.admin_role_ids !== undefined) {
        throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
          { path: ['admin_role_ids'], code: 'INVALID_VALUE' },
        ]);
      }
      let effectiveAdminRoleIds: string[] = [];
      let newPermissions: AdminPermission[] = [];
      if (nextHasAdmin) {
        effectiveAdminRoleIds =
          input.admin_role_ids ??
          (user.admin_roles.length > 0
            ? user.admin_roles.map((role) => role.id)
            : [SUPER_ADMIN_ROLE_ID]);
        if (effectiveAdminRoleIds.length === 0) {
          throw new AppError(422, 'VALIDATION_FAILED', 'VALIDATION_FAILED', [
            { path: ['admin_role_ids'], code: 'TOO_SMALL' },
          ]);
        }
        newPermissions = await this.resolveAdminRolePermissions(tx, effectiveAdminRoleIds);
        if (!isPermissionSubset(newPermissions, actor.permissions)) {
          throw new AppError(403, 'PRIVILEGE_ESCALATION');
        }
      }
      if (userId === actor.id) {
        if (!nextHasAdmin || !isPermissionSubset(actor.permissions, newPermissions)) {
          throw new AppError(409, 'SELF_PERMISSION_DEMOTION');
        }
      }
      const currentlyHoldsSuperAdmin =
        user.roles.includes('admin') &&
        user.admin_roles.some((role) => role.id === SUPER_ADMIN_ROLE_ID);
      const nextHoldsSuperAdmin =
        nextHasAdmin && effectiveAdminRoleIds.includes(SUPER_ADMIN_ROLE_ID);
      if (
        user.status === 'active' &&
        currentlyHoldsSuperAdmin &&
        !nextHoldsSuperAdmin &&
        !(await this.users.hasOtherActiveSuperAdmin(tx, userId))
      ) {
        throw new AppError(409, 'LAST_ACTIVE_ADMIN');
      }
      const teacherRemoved = user.roles.includes('teacher') && !effectiveRoles.includes('teacher');
      const studentRemoved = user.roles.includes('student') && !effectiveRoles.includes('student');
      await this.users.replaceRoles(tx, userId, effectiveRoles, effectiveAdminRoleIds, actor.id);
      await createRoleProfiles(tx, userId, effectiveRoles);
      if (teacherRemoved || studentRemoved) {
        const now = this.clock.now();
        await this.cancelFutureScheduledLessons(
          tx,
          actor,
          userId,
          now,
          { asTeacher: teacherRemoved, asStudent: studentRemoved },
          'Role removed',
        );
        if (teacherRemoved) {
          await this.deleteFutureUnbookedAvailabilities(tx, actor, userId, now);
        }
      }
      await appendAudit(tx, actor, 'user.roles_updated', 'user', userId, {
        roles: effectiveRoles.join(','),
        reason: input.reason,
        previous_version: user.version,
        version: user.version + 1,
      });
      const updated = required(await this.users.find(userId, tx));
      return {
        ...updated,
        created_at: new Date(updated.created_at).toISOString(),
      };
    });
  }
  async resetPassword(
    actor: Actor,
    userId: string,
    password: string,
    version: number,
    reason: string,
  ): Promise<void> {
    requirePermission(actor, 'users.manage');
    const hash = await this.passwords.hash(password);
    await this.db.transaction(async (tx) => {
      const user = required(await this.users.lock(tx, userId));
      checkVersion(user.version, version);
      if (!isPermissionSubset(user.permissions, actor.permissions)) {
        throw new AppError(403, 'PRIVILEGE_ESCALATION');
      }
      const now = this.clock.now();
      await this.users.password(tx, userId, hash, true);
      await this.passwordResets?.invalidateActiveForUser(tx, userId, now);
      await this.sessions.revokeForUser(tx, userId, now);
      await appendAudit(tx, actor, 'password_reset', 'user', userId, { reason });
    });
  }
  async detail(actor: Actor, userId: string) {
    requireAnyPermission(actor, 'users.view', 'users.manage', 'rbac.manage');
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
    const canListUsers = isAdminWithAnyPermission(
      actor,
      'users.view',
      'users.manage',
      'rbac.manage',
    );
    const canListRoster = isAdminWithAnyPermission(
      actor,
      'academics.view',
      'academics.manage',
      'scheduling.view',
      'scheduling.manage',
    );
    const canListTeachers = canListRoster || isAdminWithPermission(actor, 'quality.view');
    if (!canListUsers) {
      const allowedByScopedRole =
        query.role === 'teacher'
          ? canListTeachers
          : query.role === 'student'
            ? canListRoster
            : false;
      if (!allowedByScopedRole) {
        throw new AppError(403, 'FORBIDDEN');
      }
    }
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
