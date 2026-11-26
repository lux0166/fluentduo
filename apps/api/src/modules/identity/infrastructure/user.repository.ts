import { Inject, Injectable } from '@nestjs/common';
import type { Role } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';

export interface SafeUser {
  id: string;
  email: string;
  display_name: string;
  status: 'active' | 'blocked';
  must_change_password: boolean;
  version: number;
  created_at: Date | string;
  roles: Role[];
}
export interface CredentialUser extends SafeUser {
  password_hash: string;
}
const SAFE_COLUMNS =
  'u.id,u.email,u.display_name,u.status,u.must_change_password,u.version,u.created_at';
const ROLES_COLUMN =
  'ARRAY(SELECT r.role FROM user_roles r WHERE r.user_id=u.id ORDER BY r.role) AS roles';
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
  };
}
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

@Injectable()
export class UserRepository {
  constructor(@Inject(Database) private readonly db: Database) {}
  async credentials(email: string): Promise<CredentialUser | undefined> {
    return (
      await this.db.query<CredentialUser>(
        `SELECT ${SAFE_COLUMNS},u.password_hash,${ROLES_COLUMN} FROM users u WHERE email=$1`,
        [email],
      )
    ).rows[0];
  }
  async lock(tx: SqlClient, id: string): Promise<CredentialUser | undefined> {
    return (
      await tx.query<CredentialUser>(
        `SELECT ${SAFE_COLUMNS},u.password_hash,${ROLES_COLUMN} FROM users u WHERE u.id=$1 FOR UPDATE OF u`,
        [id],
      )
    ).rows[0];
  }
  async find(id: string): Promise<SafeUser | undefined> {
    return (
      await this.db.query<SafeUser>(
        `SELECT ${SAFE_COLUMNS},${ROLES_COLUMN} FROM users u WHERE u.id=$1`,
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
  ): Promise<void> {
    await tx.query(`INSERT INTO users(id,email,display_name,password_hash) VALUES($1,$2,$3,$4)`, [
      userId,
      email,
      name,
      hash,
    ]);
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
  async hasOtherActiveAdmin(sql: SqlClient, userId: string): Promise<boolean> {
    const other = await sql.query(
      `SELECT 1 FROM user_roles r JOIN users u ON u.id=r.user_id
       WHERE r.role='admin' AND u.status='active' AND u.id<>$1 LIMIT 1`,
      [userId],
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
        `SELECT ${SAFE_COLUMNS.replace('u.created_at', `to_char(u.created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at`)},${ROLES_COLUMN} FROM users u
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
