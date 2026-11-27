import { Inject, Injectable } from '@nestjs/common';
import type { AdminPermission } from '../../../shared/authorization/permissions';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';
import { required } from '../../../shared/errors/app-error';

export interface AdminRoleRow {
  id: string;
  slug: string;
  name: string;
  description: string;
  is_system: boolean;
  permissions: AdminPermission[];
  assigned_user_count: number;
  version: number;
  created_at: Date | string;
  updated_at: Date | string;
}

const ROLE_SELECT = `
  SELECT
    ar.id,
    ar.slug,
    ar.name,
    ar.description,
    ar.is_system,
    ARRAY(
      SELECT arp.permission
      FROM admin_role_permissions arp
      WHERE arp.role_id = ar.id
      ORDER BY arp.permission
    ) AS permissions,
    (SELECT COUNT(*)::int FROM user_admin_roles uar WHERE uar.role_id = ar.id) AS assigned_user_count,
    ar.version,
    to_char(ar.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
    to_char(ar.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at
  FROM admin_roles ar
`;

@Injectable()
export class RbacRepository {
  constructor(@Inject(Database) private readonly db: Database) {}

  async listRoles(): Promise<AdminRoleRow[]> {
    return (
      await this.db.query<AdminRoleRow>(
        `${ROLE_SELECT} ORDER BY ar.is_system DESC, ar.created_at ASC, ar.id ASC`,
      )
    ).rows;
  }

  async findById(sql: SqlClient, roleId: string): Promise<AdminRoleRow | undefined> {
    return (await sql.query<AdminRoleRow>(`${ROLE_SELECT} WHERE ar.id = $1`, [roleId])).rows[0];
  }

  async lock(tx: SqlClient, roleId: string): Promise<AdminRoleRow | undefined> {
    return (
      await tx.query<AdminRoleRow>(`${ROLE_SELECT} WHERE ar.id = $1 FOR UPDATE OF ar`, [roleId])
    ).rows[0];
  }

  async create(
    tx: SqlClient,
    input: {
      id: string;
      slug: string;
      name: string;
      description: string;
      permissions: readonly AdminPermission[];
      now: Date;
    },
  ): Promise<AdminRoleRow> {
    await tx.query(
      `INSERT INTO admin_roles(id, slug, name, description, is_system, created_at, updated_at)
       VALUES($1, $2, $3, $4, FALSE, $5, $5)`,
      [input.id, input.slug, input.name, input.description, input.now],
    );
    await tx.query(
      `INSERT INTO admin_role_permissions(role_id, permission)
       SELECT $1, p FROM unnest($2::text[]) AS p`,
      [input.id, [...input.permissions]],
    );
    return required(await this.findById(tx, input.id));
  }

  async update(
    tx: SqlClient,
    input: {
      id: string;
      name: string;
      description: string;
      permissions?: readonly AdminPermission[] | undefined;
      now: Date;
    },
  ): Promise<AdminRoleRow> {
    await tx.query(
      `UPDATE admin_roles
       SET name = $2, description = $3, version = version + 1, updated_at = $4
       WHERE id = $1`,
      [input.id, input.name, input.description, input.now],
    );
    if (input.permissions !== undefined) {
      await tx.query('DELETE FROM admin_role_permissions WHERE role_id = $1', [input.id]);
      await tx.query(
        `INSERT INTO admin_role_permissions(role_id, permission)
         SELECT $1, p FROM unnest($2::text[]) AS p`,
        [input.id, [...input.permissions]],
      );
    }
    return required(await this.findById(tx, input.id));
  }

  async delete(tx: SqlClient, roleId: string): Promise<void> {
    await tx.query('DELETE FROM admin_roles WHERE id = $1', [roleId]);
  }

  async findPermissionsForRoleIds(
    sql: SqlClient,
    roleIds: readonly string[],
  ): Promise<{ foundRoleIds: string[]; permissions: AdminPermission[] }> {
    if (roleIds.length === 0) return { foundRoleIds: [], permissions: [] };
    const rolesResult = await sql.query<{ id: string }>(
      'SELECT id FROM admin_roles WHERE id = ANY($1::uuid[])',
      [[...roleIds]],
    );
    const permissionsResult = await sql.query<{ permission: AdminPermission }>(
      `SELECT DISTINCT permission
       FROM admin_role_permissions
       WHERE role_id = ANY($1::uuid[])
       ORDER BY permission`,
      [[...roleIds]],
    );
    return {
      foundRoleIds: rolesResult.rows.map((row) => row.id),
      permissions: permissionsResult.rows.map((row) => row.permission),
    };
  }

  /** Lists distinct permissions granted to `userId` through roles OTHER than `excludedRoleId`. */
  async listUserPermissionsExcludingRole(
    sql: SqlClient,
    userId: string,
    excludedRoleId: string,
  ): Promise<{ hasRole: boolean; otherPermissions: AdminPermission[] }> {
    const assigned = await sql.query<{ role_id: string }>(
      'SELECT role_id FROM user_admin_roles WHERE user_id = $1 AND role_id = $2 LIMIT 1',
      [userId, excludedRoleId],
    );
    if (assigned.rowCount !== 1) {
      return { hasRole: false, otherPermissions: [] };
    }
    const others = await sql.query<{ permission: AdminPermission }>(
      `SELECT DISTINCT arp.permission
       FROM user_admin_roles uar
       JOIN admin_role_permissions arp ON arp.role_id = uar.role_id
       WHERE uar.user_id = $1 AND uar.role_id <> $2
       ORDER BY arp.permission`,
      [userId, excludedRoleId],
    );
    return {
      hasRole: true,
      otherPermissions: others.rows.map((row) => row.permission),
    };
  }
}
