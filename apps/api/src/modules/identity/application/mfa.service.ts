import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor } from '../../../shared/authorization/actor';
import { MemoryThrottleStore, ThrottleStore } from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { AppConfig } from '../../../shared/config/app-config';
import { Database } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { decryptSecret, deriveAiSettingsKey, encryptSecret } from '../../ai/domain/secret-box';
import { appendAudit } from '../../audit/audit.public';
import { LoginThrottle } from '../domain/login-throttle';
import {
  buildOtpAuthUri,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  verifyRecoveryCode,
  verifyTotpCode,
} from '../domain/totp';
import { SessionRepository } from '../infrastructure/session.repository';
import { SessionService } from './session.service';

interface MfaRow {
  user_id: string;
  encrypted_secret: string;
  recovery_codes_hashes: string[];
  enabled_at: Date | null;
}

@Injectable()
export class MfaService {
  private readonly verifyAttempts: LoginThrottle;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(SessionRepository) private readonly sessionsRepo: SessionRepository,
    @Inject(SessionService) private readonly sessionService: SessionService,
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.verifyAttempts = new LoginThrottle(store, 5);
  }

  private encryptionKey(): Buffer {
    return deriveAiSettingsKey(this.config.env);
  }

  async status(actor: Actor) {
    const row = (
      await this.db.query<MfaRow>(
        `SELECT user_id, encrypted_secret, recovery_codes_hashes, enabled_at
         FROM user_mfa_totp
         WHERE user_id = $1`,
        [actor.id],
      )
    ).rows[0];
    const enabled = Boolean(row?.enabled_at);
    const remaining = Array.isArray(row?.recovery_codes_hashes)
      ? row.recovery_codes_hashes.length
      : 0;
    return {
      enabled,
      enabled_at: row?.enabled_at ? new Date(row.enabled_at).toISOString() : null,
      recovery_codes_remaining: enabled ? remaining : 0,
      mfa_policy_required:
        actor.roles.includes('admin') && this.config.env.AUTH_REQUIRE_ADMIN_MFA && !enabled,
    };
  }

  async setup(actor: Actor) {
    const now = this.clock.now();
    const secret = generateTotpSecret();
    const recoveryCodes = generateRecoveryCodes(8);
    const recoveryHashes = recoveryCodes.map((code) => hashRecoveryCode(code));
    const encryptedSecret = encryptSecret(secret, this.encryptionKey());

    await this.db.transaction(async (tx) => {
      const existing = (
        await tx.query<MfaRow>(
          `SELECT user_id, encrypted_secret, recovery_codes_hashes, enabled_at
           FROM user_mfa_totp
           WHERE user_id = $1
           FOR UPDATE`,
          [actor.id],
        )
      ).rows[0];
      if (existing?.enabled_at) {
        throw new AppError(409, 'MFA_ALREADY_ENABLED');
      }
      await tx.query(
        `INSERT INTO user_mfa_totp (user_id, encrypted_secret, recovery_codes_hashes, enabled_at, created_at, updated_at)
         VALUES ($1, $2, $3::jsonb, NULL, $4, $4)
         ON CONFLICT (user_id) DO UPDATE
           SET encrypted_secret = EXCLUDED.encrypted_secret,
               recovery_codes_hashes = EXCLUDED.recovery_codes_hashes,
               enabled_at = NULL,
               updated_at = EXCLUDED.updated_at`,
        [actor.id, encryptedSecret, JSON.stringify(recoveryHashes), now],
      );
      await appendAudit(tx, actor, 'auth.mfa_setup_initiated', 'user', actor.id);
    });

    return {
      secret,
      otpauth_uri: buildOtpAuthUri({
        issuer: 'FluentDuo',
        accountEmail: actor.email,
        secret,
      }),
      recovery_codes: recoveryCodes,
    };
  }

  async verifyEnable(actor: Actor, code: string) {
    const now = this.clock.now();
    const throttleKey = `mfa:enable:${actor.id}`;
    const release = await this.verifyAttempts.begin([throttleKey], now.getTime());
    try {
      const result = await this.db.transaction(async (tx) => {
        const row = (
          await tx.query<MfaRow>(
            `SELECT user_id, encrypted_secret, recovery_codes_hashes, enabled_at
             FROM user_mfa_totp
             WHERE user_id = $1
             FOR UPDATE`,
            [actor.id],
          )
        ).rows[0];
        if (!row) {
          throw new AppError(409, 'MFA_NOT_CONFIGURED');
        }
        if (row.enabled_at) {
          throw new AppError(409, 'MFA_ALREADY_ENABLED');
        }
        const secret = decryptSecret(row.encrypted_secret, this.encryptionKey());
        if (!verifyTotpCode(secret, code, now.getTime(), 1)) {
          return { ok: false as const };
        }
        await tx.query(
          `UPDATE user_mfa_totp
           SET enabled_at = $2, updated_at = $2
           WHERE user_id = $1`,
          [actor.id, now],
        );
        await this.sessionsRepo.markMfaVerified(tx, actor.session_id);
        // Revoke all other pre-existing sessions so old cookies cannot bypass 2FA
        await this.sessionsRepo.revokeForUser(tx, actor.id, now, actor.session_id);
        await appendAudit(tx, actor, 'auth.mfa_enabled', 'user', actor.id);
        return { ok: true as const };
      });
      if (!result.ok) {
        await this.verifyAttempts.failed([throttleKey], this.clock.now().getTime());
        throw new AppError(422, 'MFA_INVALID_CODE');
      }
      await this.verifyAttempts.clear([throttleKey]);
      return { enabled: true, enabled_at: now.toISOString() };
    } finally {
      release();
    }
  }

  async challenge(actor: Actor, code: string) {
    const now = this.clock.now();
    const throttleKey = `mfa:challenge:${actor.id}`;
    const release = await this.verifyAttempts.begin([throttleKey], now.getTime());
    try {
      const outcome = await this.db.transaction(async (tx) => {
        const row = (
          await tx.query<MfaRow>(
            `SELECT user_id, encrypted_secret, recovery_codes_hashes, enabled_at
             FROM user_mfa_totp
             WHERE user_id = $1
             FOR UPDATE`,
            [actor.id],
          )
        ).rows[0];
        if (!row || !row.enabled_at) {
          throw new AppError(409, 'MFA_NOT_ENABLED');
        }
        const secret = decryptSecret(row.encrypted_secret, this.encryptionKey());
        let matched = verifyTotpCode(secret, code, now.getTime(), 1);
        let usedRecovery = false;
        if (!matched) {
          const hashes = Array.isArray(row.recovery_codes_hashes) ? row.recovery_codes_hashes : [];
          const matchIdx = hashes.findIndex((h) => verifyRecoveryCode(code, h));
          if (matchIdx !== -1) {
            matched = true;
            usedRecovery = true;
            const remaining = hashes.filter((_, idx) => idx !== matchIdx);
            await tx.query(
              `UPDATE user_mfa_totp
               SET recovery_codes_hashes = $2::jsonb, updated_at = $3
               WHERE user_id = $1`,
              [actor.id, JSON.stringify(remaining), now],
            );
          }
        }
        if (!matched) {
          return { ok: false as const };
        }
        const updatedSession = await this.sessionsRepo.markMfaVerified(tx, actor.session_id);
        if (!updatedSession) {
          throw new AppError(401, 'UNAUTHENTICATED');
        }
        await appendAudit(
          tx,
          actor,
          usedRecovery ? 'auth.mfa_recovery_used' : 'auth.mfa_verified',
          'user',
          actor.id,
        );
        return { ok: true as const };
      });
      if (!outcome.ok) {
        await this.verifyAttempts.failed([throttleKey], this.clock.now().getTime());
        throw new AppError(422, 'MFA_INVALID_CODE');
      }
      await this.verifyAttempts.clear([throttleKey]);
      const user = await this.sessionService.me({ ...actor, mfa_verified: true });
      return { mfa_verified: true, user };
    } finally {
      release();
    }
  }

  async disable(actor: Actor, code: string) {
    const now = this.clock.now();
    const throttleKey = `mfa:disable:${actor.id}`;
    const release = await this.verifyAttempts.begin([throttleKey], now.getTime());
    try {
      const outcome = await this.db.transaction(async (tx) => {
        const row = (
          await tx.query<MfaRow>(
            `SELECT user_id, encrypted_secret, recovery_codes_hashes, enabled_at
             FROM user_mfa_totp
             WHERE user_id = $1
             FOR UPDATE`,
            [actor.id],
          )
        ).rows[0];
        if (!row || !row.enabled_at) {
          throw new AppError(409, 'MFA_NOT_ENABLED');
        }
        const secret = decryptSecret(row.encrypted_secret, this.encryptionKey());
        const hashes = Array.isArray(row.recovery_codes_hashes) ? row.recovery_codes_hashes : [];
        const matched =
          verifyTotpCode(secret, code, now.getTime(), 1) ||
          hashes.some((h) => verifyRecoveryCode(code, h));
        if (!matched) {
          return { ok: false as const };
        }
        await tx.query('DELETE FROM user_mfa_totp WHERE user_id = $1', [actor.id]);
        await appendAudit(tx, actor, 'auth.mfa_disabled', 'user', actor.id);
        return { ok: true as const };
      });
      if (!outcome.ok) {
        await this.verifyAttempts.failed([throttleKey], this.clock.now().getTime());
        throw new AppError(422, 'MFA_INVALID_CODE');
      }
      await this.verifyAttempts.clear([throttleKey]);
      return { enabled: false };
    } finally {
      release();
    }
  }
}
