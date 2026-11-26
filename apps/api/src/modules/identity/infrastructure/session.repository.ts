import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';

@Injectable()
export class SessionRepository {
  constructor(@Inject(Database) private readonly db: Database) {}
  async actor(tokenHash: string, now: Date): Promise<Actor | undefined> {
    const result = await this.db.query<Actor>(
      `SELECT u.id,u.email,u.display_name,u.must_change_password,
      s.id AS session_id,s.csrf_token_hash,s.csrf_nonce,
      ARRAY(SELECT r.role FROM user_roles r WHERE r.user_id=u.id ORDER BY r.role) AS roles,
      ARRAY(
        SELECT DISTINCT arp.permission
        FROM user_admin_roles uar
        JOIN admin_role_permissions arp ON arp.role_id=uar.role_id
        WHERE uar.user_id=u.id
          AND EXISTS(SELECT 1 FROM user_roles ur WHERE ur.user_id=u.id AND ur.role='admin')
        ORDER BY arp.permission
      ) AS permissions
      FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>$2 AND u.status='active'`,
      [tokenHash, now],
    );
    const actor = result.rows[0];
    if (!actor) return undefined;
    return {
      ...actor,
      permissions: Array.isArray(actor.permissions) ? actor.permissions : [],
    };
  }
  async create(
    tx: SqlClient,
    id: string,
    userId: string,
    tokenHash: string,
    csrfHash: string,
    now: Date,
    expires: Date,
    csrfNonce: string | null = null,
  ): Promise<void> {
    await tx.query(
      `INSERT INTO sessions(id,user_id,token_hash,csrf_token_hash,csrf_nonce,created_at,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7)`,
      [id, userId, tokenHash, csrfHash, csrfNonce, now, expires],
    );
  }
  async revoke(tx: SqlClient, sessionId: string, now: Date): Promise<void> {
    await tx.query('UPDATE sessions SET revoked_at=$2 WHERE id=$1 AND revoked_at IS NULL', [
      sessionId,
      now,
    ]);
  }
  async revokeByTokenHash(tx: SqlClient, tokenHash: string, now: Date): Promise<void> {
    await tx.query('UPDATE sessions SET revoked_at=$2 WHERE token_hash=$1 AND revoked_at IS NULL', [
      tokenHash,
      now,
    ]);
  }
  async revokeForUser(
    tx: SqlClient,
    userId: string,
    now: Date,
    exceptSession: string | null = null,
  ): Promise<void> {
    await tx.query(
      `UPDATE sessions SET revoked_at=$2 WHERE user_id=$1 AND revoked_at IS NULL AND ($3::uuid IS NULL OR id<>$3)`,
      [userId, now, exceptSession],
    );
  }
  async rotateCsrf(
    tx: SqlClient,
    sessionId: string,
    csrfHash: string,
    now: Date,
    csrfNonce: string | null = null,
  ): Promise<boolean> {
    const result = await tx.query(
      `UPDATE sessions SET csrf_token_hash=$2,csrf_nonce=$4 WHERE id=$1 AND revoked_at IS NULL AND expires_at>$3`,
      [sessionId, csrfHash, now, csrfNonce],
    );
    return result.rowCount === 1;
  }
  async purgeExpired(sql: SqlClient, now: Date): Promise<void> {
    await sql.query('DELETE FROM sessions WHERE expires_at<$1', [now]);
  }
}
