import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { Actor, AuthRequest } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { AppConfig } from '../../../shared/config/app-config';
import { Database } from '../../../shared/database/database';
import { AppError, required } from '../../../shared/errors/app-error';
import { appendAudit } from '../../audit/audit.public';
import { LoginThrottle } from '../domain/login-throttle';
import { cookieValue, hashToken, newToken, SESSION_COOKIE } from '../domain/session-tokens';
import { SessionRepository } from '../infrastructure/session.repository';
import { safeUser, UserRepository } from '../infrastructure/user.repository';
import { PasswordHasher } from './password-hasher';

@Injectable()
export class SessionService {
  private readonly loginAttempts = new LoginThrottle();
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(UserRepository) private readonly users: UserRepository,
    @Inject(SessionRepository) private readonly sessions: SessionRepository,
    @Inject(PasswordHasher) private readonly passwords: PasswordHasher,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}
  resolve(request: AuthRequest): Promise<Actor | undefined> {
    const token = cookieValue(request, SESSION_COOKIE);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return Promise.resolve(undefined);
    return this.sessions.actor(hashToken(token), this.clock.now());
  }
  async login(email: string, password: string, ip: string, previousSession?: string) {
    const now = this.clock.now();
    const ipKey = `ip:${ip}`;
    const accountKey = `account:${hashToken(email)}`;
    const keys = [ipKey, accountKey];
    const release = this.loginAttempts.begin(keys, now.getTime());
    try {
      const user = await this.users.credentials(email);
      const verified = await this.passwords.verify(user?.password_hash, password);
      if (!user || !verified || user.status !== 'active') {
        this.loginAttempts.failed(keys, this.clock.now().getTime());
        throw new AppError(401, 'INVALID_CREDENTIALS');
      }
      const token = newToken();
      const csrfToken = newToken();
      const expires = new Date(now.getTime() + this.config.env.SESSION_HOURS * 60 * 60 * 1000);
      const loggedIn = await this.db.transaction(async (tx) => {
        const current = required(await this.users.lock(tx, user.id));
        if (current.status !== 'active' || current.password_hash !== user.password_hash)
          throw new AppError(401, 'INVALID_CREDENTIALS');
        if (previousSession) await this.sessions.revoke(tx, previousSession, now);
        await this.sessions.create(
          tx,
          randomUUID(),
          user.id,
          hashToken(token),
          hashToken(csrfToken),
          now,
          expires,
        );
        return safeUser(current);
      });
      return { user: loggedIn, token, csrf_token: csrfToken, expires };
    } finally {
      release();
    }
  }
  async logout(actor: Actor): Promise<void> {
    await this.sessions.revoke(this.db, actor.session_id, this.clock.now());
  }
  async csrf(actor: Actor): Promise<string> {
    const token = newToken();
    if (
      !(await this.sessions.rotateCsrf(
        this.db,
        actor.session_id,
        hashToken(token),
        this.clock.now(),
      ))
    )
      throw new AppError(401, 'UNAUTHENTICATED');
    return token;
  }
  async me(actor: Actor) {
    return required(await this.users.find(actor.id));
  }
  async changePassword(actor: Actor, oldPassword: string, newPassword: string): Promise<void> {
    const before = await this.users.credentials(actor.email);
    if (!before || !(await this.passwords.verify(before.password_hash, oldPassword)))
      throw new AppError(401, 'INVALID_CREDENTIALS');
    if (oldPassword === newPassword) throw new AppError(422, 'PASSWORD_UNCHANGED');
    const nextHash = await this.passwords.hash(newPassword);
    await this.db.transaction(async (tx) => {
      const current = required(await this.users.lock(tx, actor.id));
      if (current.status !== 'active' || current.password_hash !== before.password_hash)
        throw new AppError(401, 'UNAUTHENTICATED');
      await this.users.password(tx, actor.id, nextHash, false);
      await this.sessions.revokeForUser(tx, actor.id, this.clock.now(), actor.session_id);
      if (
        !(await this.sessions.rotateCsrf(
          tx,
          actor.session_id,
          hashToken(newToken()),
          this.clock.now(),
        ))
      )
        throw new AppError(401, 'UNAUTHENTICATED');
      await appendAudit(tx, actor, 'password_changed', 'user', actor.id);
    });
  }
}
