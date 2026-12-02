import { Inject, Injectable } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';

export interface SessionDeviceRow {
  id: string;
  device_label: string | null;
  ip_address: string | null;
  created_at: Date;
  last_seen_at: Date;
  expires_at: Date;
  is_current: boolean;
}

export interface SessionDeviceMetadata {
  userAgent?: string | null;
  ipAddress?: string | null;
  deviceLabel?: string | null;
  lastSeenAt?: Date;
  mfaVerified?: boolean;
}

const LAST_SEEN_TOUCH_INTERVAL_MS = 5 * 60 * 1000;

@Injectable()
export class SessionRepository {
  constructor(@Inject(Database) private readonly db: Database) {}
  async actor(tokenHash: string, now: Date): Promise<Actor | undefined> {
    const staleThreshold = new Date(now.getTime() - LAST_SEEN_TOUCH_INTERVAL_MS);
    const result = await this.db.query<Actor>(
      `WITH matched AS (
        SELECT s.id, s.user_id, s.csrf_token_hash, s.csrf_nonce, s.mfa_verified
        FROM sessions s
        JOIN users u ON u.id=s.user_id
        WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>$2 AND u.status='active'
      ), touched AS (
        UPDATE sessions s
        SET last_seen_at=$2
        FROM matched m
        WHERE s.id=m.id AND (s.last_seen_at IS NULL OR s.last_seen_at<=$3)
      )
      SELECT u.id,u.email,u.display_name,u.must_change_password,
      m.id AS session_id,m.csrf_token_hash,m.csrf_nonce,
      m.mfa_verified,
      EXISTS(SELECT 1 FROM user_mfa_totp totp WHERE totp.user_id=u.id AND totp.enabled_at IS NOT NULL) AS mfa_enabled,
      ARRAY(SELECT r.role FROM user_roles r WHERE r.user_id=u.id ORDER BY r.role) AS roles,
      ARRAY(
        SELECT DISTINCT arp.permission
        FROM user_admin_roles uar
        JOIN admin_role_permissions arp ON arp.role_id=uar.role_id
        WHERE uar.user_id=u.id
          AND EXISTS(SELECT 1 FROM user_roles ur WHERE ur.user_id=u.id AND ur.role='admin')
        ORDER BY arp.permission
      ) AS permissions
      FROM matched m JOIN users u ON u.id=m.user_id`,
      [tokenHash, now, staleThreshold],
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
    metadata: SessionDeviceMetadata = {},
  ): Promise<void> {
    await tx.query(
      `INSERT INTO sessions(id,user_id,token_hash,csrf_token_hash,csrf_nonce,created_at,expires_at,user_agent,ip_address,last_seen_at,device_label,mfa_verified)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::inet,$10,$11,$12)`,
      [
        id,
        userId,
        tokenHash,
        csrfHash,
        csrfNonce,
        now,
        expires,
        metadata.userAgent ?? null,
        metadata.ipAddress ?? null,
        metadata.lastSeenAt ?? now,
        metadata.deviceLabel ?? null,
        metadata.mfaVerified ?? true,
      ],
    );
  }
  async markMfaVerified(tx: SqlClient, sessionId: string): Promise<boolean> {
    const result = await tx.query(
      `UPDATE sessions SET mfa_verified = TRUE WHERE id = $1 AND revoked_at IS NULL`,
      [sessionId],
    );
    return result.rowCount === 1;
  }
  async listForUser(
    userId: string,
    currentSessionId: string,
    now: Date,
  ): Promise<SessionDeviceRow[]> {
    return (
      await this.db.query<SessionDeviceRow>(
        `SELECT id, device_label, host(ip_address) AS ip_address, created_at, last_seen_at, expires_at,
                (id = $3) AS is_current
         FROM sessions
         WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > $2
         ORDER BY (id = $3) DESC, last_seen_at DESC, created_at DESC`,
        [userId, now, currentSessionId],
      )
    ).rows;
  }
  async revokeOwned(tx: SqlClient, sessionId: string, userId: string, now: Date): Promise<boolean> {
    const result = await tx.query(
      `UPDATE sessions SET revoked_at=$3
       WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND expires_at>$3`,
      [sessionId, userId, now],
    );
    return result.rowCount === 1;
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
