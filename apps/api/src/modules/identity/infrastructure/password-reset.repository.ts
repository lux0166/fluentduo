import { Inject, Injectable } from '@nestjs/common';
import { Database } from '../../../shared/database/database';
import type { SqlClient } from '../../../shared/database/database';

export interface PasswordResetTokenRow {
  id: string;
  user_id: string;
  token_hash: string;
  expires_at: Date;
  used_at: Date | null;
  requested_ip: string | null;
  created_at: Date;
}

@Injectable()
export class PasswordResetRepository {
  constructor(@Inject(Database) private readonly db: Database) {}

  async create(
    tx: SqlClient,
    input: {
      id: string;
      userId: string;
      tokenHash: string;
      expiresAt: Date;
      requestedIp: string | null;
      createdAt: Date;
    },
  ): Promise<void> {
    await tx.query(
      `INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, requested_ip, created_at)
       VALUES ($1, $2, $3, $4, $5::inet, $6)`,
      [
        input.id,
        input.userId,
        input.tokenHash,
        input.expiresAt,
        input.requestedIp,
        input.createdAt,
      ],
    );
  }

  async invalidateActiveForUser(tx: SqlClient, userId: string, usedAt: Date): Promise<void> {
    await tx.query(
      `UPDATE password_reset_tokens SET used_at = $2 WHERE user_id = $1 AND used_at IS NULL`,
      [userId, usedAt],
    );
  }

  async findByTokenHash(
    sql: SqlClient = this.db,
    tokenHash: string,
  ): Promise<PasswordResetTokenRow | undefined> {
    return (
      await sql.query<PasswordResetTokenRow>(
        `SELECT id, user_id, token_hash, expires_at, used_at, host(requested_ip) AS requested_ip, created_at
         FROM password_reset_tokens
         WHERE token_hash = $1`,
        [tokenHash],
      )
    ).rows[0];
  }

  async lockByTokenHash(
    tx: SqlClient,
    tokenHash: string,
  ): Promise<PasswordResetTokenRow | undefined> {
    return (
      await tx.query<PasswordResetTokenRow>(
        `SELECT id, user_id, token_hash, expires_at, used_at, host(requested_ip) AS requested_ip, created_at
         FROM password_reset_tokens
         WHERE token_hash = $1
         FOR UPDATE`,
        [tokenHash],
      )
    ).rows[0];
  }
}
