import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import {
  isPermissionSubset,
  requireAnyPermission,
  requirePermission,
} from '../../../shared/authorization/actor';
import {
  ADMIN_PERMISSION_CATALOG,
  type AdminPermission,
} from '../../../shared/authorization/permissions';
import { Clock } from '../../../shared/clock/clock';
import { Database } from '../../../shared/database/database';
import { AppError, checkVersion, required } from '../../../shared/errors/app-error';
import { appendAudit } from '../../audit/audit.public';
import { type AdminRoleRow, RbacRepository } from '../infrastructure/rbac.repository';

export interface CreateAdminRoleInput {
  slug: string;
  name: string;
  description: string;
  permissions: AdminPermission[];
}

export interface UpdateAdminRoleInput {
  version: number;
  name?: string | undefined;
  description?: string | undefined;
  permissions?: AdminPermission[] | undefined;
}

export interface AdminRoleView {
  id: string;
  slug: string;
  name: string;
  description: string;
  is_system: boolean;
  permissions: AdminPermission[];
  assigned_user_count: number;
  version: number;
  created_at: string;
  updated_at: string;
}

function toRoleView(row: AdminRoleRow): AdminRoleView {
  return {
    ...row,
    permissions: [...row.permissions].sort(),
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

function samePermissionSet(
  left: readonly AdminPermission[],
  right: readonly AdminPermission[],
): boolean {
  if (left.length !== right.length) return false;
  const set = new Set<AdminPermission>(right);
  return left.every((permission) => set.has(permission));
}

@Injectable()
export class RbacService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(RbacRepository) private readonly roles: RbacRepository,
    @Inject(Clock) private readonly clock: Clock,
  ) {}

  listPermissions(actor: Actor) {
    requireAnyPermission(actor, 'rbac.manage', 'users.view', 'users.manage');
    return { items: [...ADMIN_PERMISSION_CATALOG] };
  }

  async listRoles(actor: Actor): Promise<{ items: AdminRoleView[] }> {
    requireAnyPermission(actor, 'rbac.manage', 'users.view', 'users.manage');
    const items = await this.roles.listRoles();
    return { items: items.map(toRoleView) };
  }

  async createRole(actor: Actor, input: CreateAdminRoleInput): Promise<AdminRoleView> {
    requirePermission(actor, 'rbac.manage');
    if (!isPermissionSubset(input.permissions, actor.permissions)) {
      throw new AppError(403, 'PRIVILEGE_ESCALATION');
    }
    const roleId = randomUUID();
    const now = this.clock.now();
    try {
      const created = await this.db.transaction(async (tx) => {
        const row = await this.roles.create(tx, {
          id: roleId,
          slug: input.slug,
          name: input.name,
          description: input.description,
          permissions: input.permissions,
          now,
        });
        await appendAudit(tx, actor, 'rbac_role.created', 'admin_role', roleId, {
          slug: input.slug,
          permissions_count: input.permissions.length,
        });
        return row;
      });
      return toRoleView(created);
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        Reflect.get(error, 'code') === '23505' &&
        String(Reflect.get(error, 'constraint') ?? '').includes('slug')
      ) {
        throw new AppError(409, 'ROLE_SLUG_EXISTS');
      }
      throw error;
    }
  }

  async updateRole(
    actor: Actor,
    roleId: string,
    input: UpdateAdminRoleInput,
  ): Promise<AdminRoleView> {
    requirePermission(actor, 'rbac.manage');
    const now = this.clock.now();
    const updated = await this.db.transaction(async (tx) => {
      const existing = required(await this.roles.lock(tx, roleId));
      checkVersion(existing.version, input.version);
      if (
        existing.slug === 'super_admin' &&
        input.permissions !== undefined &&
        !samePermissionSet(input.permissions, existing.permissions)
      ) {
        throw new AppError(409, 'SYSTEM_ROLE_IMMUTABLE');
      }
      if (!isPermissionSubset(existing.permissions, actor.permissions)) {
        throw new AppError(403, 'PRIVILEGE_ESCALATION');
      }
      if (
        input.permissions !== undefined &&
        !isPermissionSubset(input.permissions, actor.permissions)
      ) {
        throw new AppError(403, 'PRIVILEGE_ESCALATION');
      }
      if (input.permissions !== undefined) {
        const assignment = await this.roles.listUserPermissionsExcludingRole(tx, actor.id, roleId);
        if (assignment.hasRole) {
          const resultingPermissions = new Set<AdminPermission>([
            ...assignment.otherPermissions,
            ...input.permissions,
          ]);
          const actorLosesSelfPermission = actor.permissions.some(
            (permission) => !resultingPermissions.has(permission),
          );
          if (actorLosesSelfPermission) {
            throw new AppError(409, 'SELF_PERMISSION_DEMOTION');
          }
        }
      }
      const row = await this.roles.update(tx, {
        id: roleId,
        name: input.name ?? existing.name,
        description: input.description ?? existing.description,
        permissions: input.permissions,
        now,
      });
      await appendAudit(tx, actor, 'rbac_role.updated', 'admin_role', roleId, {
        slug: existing.slug,
        version: existing.version + 1,
      });
      return row;
    });
    return toRoleView(updated);
  }

  async deleteRole(actor: Actor, roleId: string, version: number): Promise<void> {
    requirePermission(actor, 'rbac.manage');
    await this.db.transaction(async (tx) => {
      const existing = required(await this.roles.lock(tx, roleId));
      checkVersion(existing.version, version);
      if (existing.is_system) {
        throw new AppError(409, 'SYSTEM_ROLE_IMMUTABLE');
      }
      if (!isPermissionSubset(existing.permissions, actor.permissions)) {
        throw new AppError(403, 'PRIVILEGE_ESCALATION');
      }
      if (existing.assigned_user_count > 0) {
        throw new AppError(409, 'ROLE_IN_USE');
      }
      await this.roles.delete(tx, roleId);
      await appendAudit(tx, actor, 'rbac_role.deleted', 'admin_role', roleId, {
        slug: existing.slug,
        version,
      });
    });
  }
}
