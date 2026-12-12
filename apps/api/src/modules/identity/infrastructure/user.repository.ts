import { Inject, Injectable } from '@nestjs/common';
import type { Role } from '../../../shared/authorization/actor';
import {
  SUPER_ADMIN_ROLE_ID,
  type AdminPermission,
} from '../../../shared/authorization/permissions';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';

export interface UserAdminRoleSummary {
  id: string;
  slug: string;
  name: string;
}
export interface SafeUser {
  id: string;
  email: string;
  display_name: string;
  status: 'active' | 'blocked';
  must_change_password: boolean;
  version: number;
  created_at: Date | string;
  roles: Role[];
  permissions: AdminPermission[];
  admin_roles: UserAdminRoleSummary[];
}
export interface CredentialUser extends SafeUser {
  password_hash: string;
}
const SAFE_COLUMNS =
  'u.id,u.email,u.display_name,u.status,u.must_change_password,u.version,u.created_at';
const ROLES_COLUMN =
  'ARRAY(SELECT r.role FROM user_roles r WHERE r.user_id=u.id ORDER BY r.role) AS roles';
const PERMISSIONS_COLUMN = `ARRAY(
  SELECT DISTINCT arp.permission
  FROM user_admin_roles uar
  JOIN admin_role_permissions arp ON arp.role_id=uar.role_id
  WHERE uar.user_id=u.id
    AND EXISTS(SELECT 1 FROM user_roles ur WHERE ur.user_id=u.id AND ur.role='admin')
  ORDER BY arp.permission
) AS permissions`;
const ADMIN_ROLES_COLUMN = `COALESCE(
  (
    SELECT json_agg(
      json_build_object('id', ar.id, 'slug', ar.slug, 'name', ar.name)
      ORDER BY ar.is_system DESC, ar.created_at ASC, ar.id ASC
    )
    FROM user_admin_roles uar
    JOIN admin_roles ar ON ar.id=uar.role_id
    WHERE uar.user_id=u.id
      AND EXISTS(SELECT 1 FROM user_roles ur WHERE ur.user_id=u.id AND ur.role='admin')
  ),
  '[]'::json
) AS admin_roles`;
export function safeUser(user: CredentialUser): SafeUser {
  return {
    id: user.id,
    email: user.email,
    display_name: user.display_name,
    status: user.status,
    must_change_password: user.must_change_password,
    version: user.version,
    created_at: user.created_at,
    roles: user.roles,
    permissions: user.permissions ?? [],
    admin_roles: user.admin_roles ?? [],
  };
}
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

@Injectable()
export class UserRepository {
  constructor(@Inject(Database) private readonly db: Database) {}
  async existsByEmail(email: string): Promise<boolean> {
    const result = await this.db.query('SELECT 1 FROM users WHERE email=$1', [email]);
    return result.rows.length > 0;
  }

  async credentials(email: string): Promise<CredentialUser | undefined> {
    return (
      await this.db.query<CredentialUser>(
        `SELECT ${SAFE_COLUMNS},u.password_hash,${ROLES_COLUMN},${PERMISSIONS_COLUMN},${ADMIN_ROLES_COLUMN} FROM users u WHERE email=$1`,
        [email],
      )
    ).rows[0];
  }
  async lock(tx: SqlClient, id: string): Promise<CredentialUser | undefined> {
    // Use FOR NO KEY UPDATE instead of FOR UPDATE so concurrent foreign-key checks
    // (FOR KEY SHARE from learning_packages, notifications, sessions, etc.) do not
    // AB-BA deadlock with UserService transactions that later lock enrollments/lessons.
    return (
      await tx.query<CredentialUser>(
        `SELECT ${SAFE_COLUMNS},u.password_hash,${ROLES_COLUMN},${PERMISSIONS_COLUMN},${ADMIN_ROLES_COLUMN} FROM users u WHERE u.id=$1 FOR NO KEY UPDATE OF u`,
        [id],
      )
    ).rows[0];
  }
  async find(id: string, sql: SqlClient = this.db): Promise<SafeUser | undefined> {
    return (
      await sql.query<SafeUser>(
        `SELECT ${SAFE_COLUMNS},${ROLES_COLUMN},${PERMISSIONS_COLUMN},${ADMIN_ROLES_COLUMN} FROM users u WHERE u.id=$1`,
        [id],
      )
    ).rows[0];
  }
  async create(
    tx: SqlClient,
    userId: string,
    email: string,
    name: string,
    hash: string,
    roles: readonly Role[],
    {
      adminRoleIds = [],
      assignedBy = null,
      mustChangePassword = true,
    }: {
      adminRoleIds?: readonly string[];
      assignedBy?: string | null;
      mustChangePassword?: boolean;
    } = {},
  ): Promise<void> {
    await tx.query(
      `INSERT INTO users(id,email,display_name,password_hash,must_change_password) VALUES($1,$2,$3,$4,$5)`,
      [userId, email, name, hash, mustChangePassword],
    );
    if (roles.includes('admin') && adminRoleIds.length > 0) {
      await tx.query(
        'INSERT INTO user_admin_roles(user_id,role_id,assigned_by) SELECT $1,r,$3 FROM unnest($2::uuid[]) AS r ON CONFLICT DO NOTHING',
        [userId, [...adminRoleIds], assignedBy],
      );
    }
    for (const role of roles)
      await tx.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [userId, role]);
  }
  async patch(tx: SqlClient, userId: string, status: string, displayName: string): Promise<void> {
    await tx.query('UPDATE users SET status=$2,display_name=$3,version=version+1 WHERE id=$1', [
      userId,
      status,
      displayName,
    ]);
  }
  async replaceRoles(
    tx: SqlClient,
    userId: string,
    roles: readonly Role[],
    adminRoleIds: readonly string[],
    assignedBy: string | null,
  ): Promise<void> {
    await tx.query('DELETE FROM user_roles WHERE user_id=$1 AND NOT (role = ANY($2::text[]))', [
      userId,
      [...roles],
    ]);
    await tx.query('DELETE FROM user_admin_roles WHERE user_id=$1', [userId]);
    if (roles.includes('admin') && adminRoleIds.length > 0) {
      await tx.query(
        'INSERT INTO user_admin_roles(user_id,role_id,assigned_by) SELECT $1,r,$3 FROM unnest($2::uuid[]) AS r ON CONFLICT DO NOTHING',
        [userId, [...adminRoleIds], assignedBy],
      );
    }
    await tx.query(
      'INSERT INTO user_roles(user_id,role) SELECT $1,r FROM unnest($2::text[]) AS r ON CONFLICT DO NOTHING',
      [userId, [...roles]],
    );
    await tx.query('UPDATE users SET version=version+1 WHERE id=$1', [userId]);
  }
  async hasOtherActiveAdmin(sql: SqlClient, userId: string): Promise<boolean> {
    const other = await sql.query(
      `SELECT 1 FROM user_roles r JOIN users u ON u.id=r.user_id
       WHERE r.role='admin' AND u.status='active' AND u.id<>$1 LIMIT 1`,
      [userId],
    );
    return other.rowCount === 1;
  }
  async hasOtherActiveSuperAdmin(sql: SqlClient, userId: string): Promise<boolean> {
    const other = await sql.query(
      `SELECT 1 FROM user_roles r
       JOIN user_admin_roles uar ON uar.user_id=r.user_id
       JOIN users u ON u.id=r.user_id
       WHERE r.role='admin' AND uar.role_id=$2 AND u.status='active' AND u.id<>$1 LIMIT 1`,
      [userId, SUPER_ADMIN_ROLE_ID],
    );
    return other.rowCount === 1;
  }
  async password(tx: SqlClient, userId: string, hash: string, mustChange: boolean): Promise<void> {
    await tx.query(
      'UPDATE users SET password_hash=$2,must_change_password=$3,version=version+1 WHERE id=$1',
      [userId, hash, mustChange],
    );
  }
  async list(
    role: Role | undefined,
    status: string | undefined,
    q: string | undefined,
    cursor: { created_at: string; id: string } | null,
    limit: number,
  ): Promise<SafeUser[]> {
    const pattern = q ? `%${escapeLike(q)}%` : null;
    return (
      await this.db.query<SafeUser>(
        `SELECT ${SAFE_COLUMNS.replace('u.created_at', `to_char(u.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`)},${ROLES_COLUMN},${PERMISSIONS_COLUMN},${ADMIN_ROLES_COLUMN} FROM users u
      WHERE ($1::text IS NULL OR EXISTS(SELECT 1 FROM user_roles r WHERE r.user_id=u.id AND r.role=$1))
      AND ($2::text IS NULL OR u.status=$2)
      AND ($3::timestamptz IS NULL OR (u.created_at,u.id)<($3::timestamptz,$4::uuid))
      AND ($6::text IS NULL OR u.display_name ILIKE $6 ESCAPE '\\' OR u.email ILIKE $6 ESCAPE '\\')
      ORDER BY u.created_at DESC,u.id DESC LIMIT $5`,
        [
          role ?? null,
          status ?? null,
          cursor?.created_at ?? null,
          cursor?.id ?? null,
          limit + 1,
          pattern,
        ],
      )
    ).rows;
  }
}
