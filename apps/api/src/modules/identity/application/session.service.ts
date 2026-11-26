import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Actor, AuthRequest } from '../../../shared/authorization/actor';
import { MemoryThrottleStore, ThrottleStore } from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { AppConfig } from '../../../shared/config/app-config';
import { Database } from '../../../shared/database/database';
import { AppError, required } from '../../../shared/errors/app-error';
import { appendAudit } from '../../audit/audit.public';
import { LoginThrottle } from '../domain/login-throttle';
import {
  cookieValue,
  hashToken,
  newToken,
  sameToken,
  SESSION_COOKIE,
  sessionCsrfToken,
} from '../domain/session-tokens';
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
  async login(email: string, password: string, ip: string, previousTokenHash?: string) {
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
      const loggedIn = await this.db.transaction(async (tx) => {
        const current = required(await this.users.lock(tx, user.id));
        if (current.status !== 'active' || current.password_hash !== user.password_hash)
          throw new AppError(401, 'INVALID_CREDENTIALS');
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
        );
        return safeUser(current);
      });
      await this.loginAttempts.clear([pairKey]);
      // Intentionally preserve ipAttempts after a successful login to mitigate password spraying across accounts from one IP.
      return { user: loggedIn, token, csrf_token: csrfToken, expires };
    } finally {
      releasePair?.();
      releaseIp();
    }
  }
  async logout(actor: Actor): Promise<void> {
    await this.sessions.revoke(this.db, actor.session_id, this.clock.now());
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
    return {
      ...user,
      permissions: user.permissions ?? [],
      admin_roles: user.admin_roles ?? [],
      created_at: new Date(user.created_at).toISOString(),
    };
  }
  async changePassword(
    actor: Actor,
    oldPassword: string,
    newPassword: string,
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
      await this.db.transaction(async (tx) => {
        const current = required(await this.users.lock(tx, actor.id));
        if (current.status !== 'active' || current.password_hash !== before.password_hash)
          throw new AppError(401, 'UNAUTHENTICATED');
        await this.users.password(tx, actor.id, nextHash, false);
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
