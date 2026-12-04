import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor, AuthRequest } from '../../../shared/authorization/actor';
import { MemoryThrottleStore, ThrottleStore } from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { AppConfig } from '../../../shared/config/app-config';
import { Database } from '../../../shared/database/database';
import { AppError, required } from '../../../shared/errors/app-error';
import { appendAudit } from '../../audit/audit.public';
import { normalizeIpAddress, parseDeviceLabel } from '../domain/device-label';
import { LoginThrottle } from '../domain/login-throttle';
import {
  cookieValue,
  hashToken,
  newToken,
  sameToken,
  SESSION_COOKIE,
  sessionCsrfToken,
} from '../domain/session-tokens';
import { PasswordResetRepository } from '../infrastructure/password-reset.repository';
import { SessionRepository } from '../infrastructure/session.repository';
import { safeUser, UserRepository } from '../infrastructure/user.repository';
import { PasswordHasher } from './password-hasher';

@Injectable()
export class SessionService {
  private readonly loginAttempts: LoginThrottle;
  private readonly ipAttempts: LoginThrottle;
  private readonly passwordChangeAttempts: LoginThrottle;
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(UserRepository) private readonly users: UserRepository,
    @Inject(SessionRepository) private readonly sessions: SessionRepository,
    @Inject(PasswordHasher) private readonly passwords: PasswordHasher,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
    @Optional()
    @Inject(PasswordResetRepository)
    private readonly passwordResets?: PasswordResetRepository,
  ) {
    this.loginAttempts = new LoginThrottle(store, 5);
    this.ipAttempts = new LoginThrottle(store, 20);
    this.passwordChangeAttempts = new LoginThrottle(store, 5);
  }
  sessionTokenHash(request: AuthRequest): string | undefined {
    const token = cookieValue(request, SESSION_COOKIE);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return undefined;
    return hashToken(token);
  }
  resolve(request: AuthRequest): Promise<Actor | undefined> {
    const tokenHash = this.sessionTokenHash(request);
    if (!tokenHash) return Promise.resolve(undefined);
    return this.sessions.actor(tokenHash, this.clock.now());
  }
  async login(
    email: string,
    password: string,
    ip: string,
    previousTokenHash?: string,
    userAgent?: string,
  ) {
    const now = this.clock.now();
    const normalizedEmail = email.trim().toLowerCase();
    const pairKey = `login:pair:${ip}:${hashToken(normalizedEmail)}`;
    const ipKey = `login:ip:${ip}`;
    const releaseIp = await this.ipAttempts.begin([ipKey], now.getTime());
    let releasePair: (() => void) | undefined;
    try {
      releasePair = await this.loginAttempts.begin([pairKey], now.getTime());
      const user = await this.users.credentials(email);
      const verified = await this.passwords.verify(user?.password_hash, password);
      if (!user || !verified || user.status !== 'active') {
        const failedAt = this.clock.now().getTime();
        await this.loginAttempts.failed([pairKey], failedAt);
        await this.ipAttempts.failed([ipKey], failedAt);
        throw new AppError(401, 'INVALID_CREDENTIALS');
      }
      const token = newToken();
      const sessionId = randomUUID();
      const csrfNonce = newToken();
      const csrfToken = sessionCsrfToken(this.config.env.CSRF_SECRET, sessionId, csrfNonce);
      const expires = new Date(now.getTime() + this.config.env.SESSION_HOURS * 60 * 60 * 1000);
      const safeIp = normalizeIpAddress(ip);
      const normalizedUa = userAgent?.trim().slice(0, 512) || null;
      const deviceLabel = parseDeviceLabel(userAgent);
      const loggedIn = await this.db.transaction(async (tx) => {
        const current = required(await this.users.lock(tx, user.id));
        if (current.status !== 'active' || current.password_hash !== user.password_hash)
          throw new AppError(401, 'INVALID_CREDENTIALS');
        const mfaRow = (
          await tx.query<{ enabled_at: Date | null }>(
            'SELECT enabled_at FROM user_mfa_totp WHERE user_id = $1',
            [user.id],
          )
        ).rows[0];
        const mfaEnabled = Boolean(mfaRow?.enabled_at);
        await this.sessions.purgeExpired(tx, now);
        if (previousTokenHash) await this.sessions.revokeByTokenHash(tx, previousTokenHash, now);
        await this.sessions.create(
          tx,
          sessionId,
          user.id,
          hashToken(token),
          hashToken(csrfToken),
          now,
          expires,
          csrfNonce,
          {
            userAgent: normalizedUa,
            ipAddress: safeIp,
            deviceLabel,
            lastSeenAt: now,
            mfaVerified: !mfaEnabled,
          },
        );
        await appendAudit(tx, { id: user.id }, 'auth.session_created', 'session', sessionId, {
          mfa_required: mfaEnabled,
        });
        const safe = safeUser(current);
        return {
          user: {
            ...safe,
            created_at: new Date(safe.created_at).toISOString(),
            mfa_enabled: mfaEnabled,
            mfa_verified: !mfaEnabled,
            mfa_policy_required:
              safe.roles.includes('admin') && this.config.env.AUTH_REQUIRE_ADMIN_MFA && !mfaEnabled,
          },
          mfaRequired: mfaEnabled,
        };
      });
      await this.loginAttempts.clear([pairKey]);
      // Intentionally preserve ipAttempts after a successful login to mitigate password spraying across accounts from one IP.
      return {
        user: loggedIn.user,
        token,
        csrf_token: csrfToken,
        expires,
        mfa_required: loggedIn.mfaRequired,
      };
    } finally {
      releasePair?.();
      releaseIp();
    }
  }
  async issueSessionForVerifiedUser(
    userId: string,
    ip: string,
    previousTokenHash?: string,
    userAgent?: string,
  ) {
    const now = this.clock.now();
    const token = newToken();
    const sessionId = randomUUID();
    const csrfNonce = newToken();
    const csrfToken = sessionCsrfToken(this.config.env.CSRF_SECRET, sessionId, csrfNonce);
    const expires = new Date(now.getTime() + this.config.env.SESSION_HOURS * 60 * 60 * 1000);
    const safeIp = normalizeIpAddress(ip);
    const normalizedUa = userAgent?.trim().slice(0, 512) || null;
    const deviceLabel = parseDeviceLabel(userAgent);

    const out = await this.db.transaction(async (tx) => {
      const current = required(await this.users.lock(tx, userId));
      if (current.status !== 'active') throw new AppError(401, 'INVALID_CREDENTIALS');
      const mfaRow = (
        await tx.query<{ enabled_at: Date | null }>(
          'SELECT enabled_at FROM user_mfa_totp WHERE user_id = $1',
          [userId],
        )
      ).rows[0];
      const mfaEnabled = Boolean(mfaRow?.enabled_at);
      await this.sessions.purgeExpired(tx, now);
      if (previousTokenHash) await this.sessions.revokeByTokenHash(tx, previousTokenHash, now);
      await this.sessions.create(
        tx,
        sessionId,
        userId,
        hashToken(token),
        hashToken(csrfToken),
        now,
        expires,
        csrfNonce,
        {
          userAgent: normalizedUa,
          ipAddress: safeIp,
          deviceLabel,
          lastSeenAt: now,
          mfaVerified: !mfaEnabled,
        },
      );
      await appendAudit(tx, { id: userId }, 'auth.session_created', 'session', sessionId, {
        mfa_required: mfaEnabled,
      });
      const safe = safeUser(current);
      return {
        user: {
          ...safe,
          created_at: new Date(safe.created_at).toISOString(),
          mfa_enabled: mfaEnabled,
          mfa_verified: !mfaEnabled,
          mfa_policy_required:
            safe.roles.includes('admin') && this.config.env.AUTH_REQUIRE_ADMIN_MFA && !mfaEnabled,
        },
        mfaRequired: mfaEnabled,
      };
    });
    return {
      user: out.user,
      token,
      csrf_token: csrfToken,
      expires,
      mfa_required: out.mfaRequired,
    };
  }
  async logout(actor: Actor): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.sessions.revoke(tx, actor.session_id, this.clock.now());
      await appendAudit(tx, actor, 'auth.session_revoked', 'session', actor.session_id);
    });
  }
  async listSessions(actor: Actor) {
    const rows = await this.sessions.listForUser(actor.id, actor.session_id, this.clock.now());
    return {
      items: rows.map((row) => ({
        id: row.id,
        device_label: row.device_label,
        ip_address: row.ip_address,
        created_at: new Date(row.created_at).toISOString(),
        last_seen_at: new Date(row.last_seen_at).toISOString(),
        expires_at: new Date(row.expires_at).toISOString(),
        is_current: row.is_current,
      })),
    };
  }
  async revokeSession(actor: Actor, sessionId: string): Promise<void> {
    if (sessionId === actor.session_id) {
      throw new AppError(409, 'CANNOT_REVOKE_CURRENT_SESSION');
    }
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      const revoked = await this.sessions.revokeOwned(tx, sessionId, actor.id, now);
      if (!revoked) throw new AppError(404, 'NOT_FOUND');
      await appendAudit(tx, actor, 'auth.session_revoked', 'session', sessionId);
    });
  }
  async revokeOtherSessions(actor: Actor): Promise<void> {
    const now = this.clock.now();
    await this.db.transaction(async (tx) => {
      await this.sessions.revokeForUser(tx, actor.id, now, actor.session_id);
      await appendAudit(tx, actor, 'auth.sessions_revoked_others', 'user', actor.id);
    });
  }
  async csrf(actor: Actor): Promise<string> {
    if (actor.csrf_nonce) {
      const derived = sessionCsrfToken(
        this.config.env.CSRF_SECRET,
        actor.session_id,
        actor.csrf_nonce,
      );
      if (sameToken(hashToken(derived), actor.csrf_token_hash)) return derived;
    }
    const nonce = newToken();
    const token = sessionCsrfToken(this.config.env.CSRF_SECRET, actor.session_id, nonce);
    if (
      !(await this.sessions.rotateCsrf(
        this.db,
        actor.session_id,
        hashToken(token),
        this.clock.now(),
        nonce,
      ))
    )
      throw new AppError(401, 'UNAUTHENTICATED');
    return token;
  }
  async me(actor: Actor) {
    const user = required(await this.users.find(actor.id));
    const mfaRow = (
      await this.db.query<{ enabled_at: Date | null }>(
        'SELECT enabled_at FROM user_mfa_totp WHERE user_id = $1',
        [actor.id],
      )
    ).rows[0];
    const mfaEnabled = Boolean(mfaRow?.enabled_at);
    return {
      ...user,
      permissions: user.permissions ?? [],
      admin_roles: user.admin_roles ?? [],
      created_at: new Date(user.created_at).toISOString(),
      mfa_enabled: mfaEnabled,
      mfa_verified: actor.mfa_verified ?? true,
      mfa_policy_required:
        user.roles.includes('admin') && this.config.env.AUTH_REQUIRE_ADMIN_MFA && !mfaEnabled,
    };
  }
  async changePassword(
    actor: Actor,
    oldPassword: string,
    newPassword: string,
    metadata?: { ip?: string | undefined; userAgent?: string | undefined },
  ): Promise<{ token: string; expires: Date }> {
    const now = this.clock.now();
    const throttleKey = `pwchange:${actor.id}`;
    const release = await this.passwordChangeAttempts.begin([throttleKey], now.getTime());
    try {
      const before = await this.users.credentials(actor.email);
      if (!before) {
        await this.passwordChangeAttempts.failed([throttleKey], this.clock.now().getTime());
        throw new AppError(401, 'INVALID_CREDENTIALS');
      }
      if (before.status !== 'active') throw new AppError(401, 'UNAUTHENTICATED');
      if (!(await this.passwords.verify(before.password_hash, oldPassword))) {
        await this.passwordChangeAttempts.failed([throttleKey], this.clock.now().getTime());
        throw new AppError(401, 'INVALID_CREDENTIALS');
      }
      if (oldPassword === newPassword) throw new AppError(422, 'PASSWORD_UNCHANGED');
      const nextHash = await this.passwords.hash(newPassword);
      const token = newToken();
      const sessionId = randomUUID();
      const csrfNonce = newToken();
      const csrfToken = sessionCsrfToken(this.config.env.CSRF_SECRET, sessionId, csrfNonce);
      const rotatedAt = this.clock.now();
      const expires = new Date(
        rotatedAt.getTime() + this.config.env.SESSION_HOURS * 60 * 60 * 1000,
      );
      const safeIp = normalizeIpAddress(metadata?.ip);
      const normalizedUa = metadata?.userAgent?.trim().slice(0, 512) || null;
      const deviceLabel = parseDeviceLabel(metadata?.userAgent);
      await this.db.transaction(async (tx) => {
        const current = required(await this.users.lock(tx, actor.id));
        if (current.status !== 'active' || current.password_hash !== before.password_hash)
          throw new AppError(401, 'UNAUTHENTICATED');
        await this.users.password(tx, actor.id, nextHash, false);
        await this.passwordResets?.invalidateActiveForUser(tx, actor.id, rotatedAt);
        await this.sessions.revokeForUser(tx, actor.id, rotatedAt);
        await this.sessions.create(
          tx,
          sessionId,
          actor.id,
          hashToken(token),
          hashToken(csrfToken),
          rotatedAt,
          expires,
          csrfNonce,
          {
            userAgent: normalizedUa,
            ipAddress: safeIp,
            deviceLabel,
            lastSeenAt: rotatedAt,
          },
        );
        await appendAudit(tx, actor, 'password_changed', 'user', actor.id);
      });
      await this.passwordChangeAttempts.clear([throttleKey]);
      return { token, expires };
    } finally {
      release();
    }
  }
}
