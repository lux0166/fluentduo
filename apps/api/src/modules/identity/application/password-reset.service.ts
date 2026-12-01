import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { AppConfig } from '../../../shared/config/app-config';
import { Database, type SqlClient } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { appendAudit } from '../../audit/audit.public';
import { EmailOutboxService } from '../../notifications/email-outbox.service';
import { deliverNotificationEmail } from '../../notifications/notification-email';
import { normalizeIpAddress } from '../domain/device-label';
import { hashToken, newToken, sameToken } from '../domain/session-tokens';
import { PasswordResetRepository } from '../infrastructure/password-reset.repository';
import { SessionRepository } from '../infrastructure/session.repository';
import { UserRepository } from '../infrastructure/user.repository';
import { PasswordHasher } from './password-hasher';

export const PASSWORD_RESET_TOKEN_TTL_MS = 15 * 60 * 1000;
export const PASSWORD_RESET_EMAIL_DISPATCHER = Symbol('PASSWORD_RESET_EMAIL_DISPATCHER');

export interface PasswordResetEmailPayload {
  userId: string;
  toEmail: string;
  resetUrl: string;
  expiresMinutes: number;
  tokenId: string;
}

export interface PasswordResetEmailDispatcher {
  dispatch(tx: SqlClient, payload: PasswordResetEmailPayload): Promise<string | null | void>;
  flushById?(outboxId: string): Promise<void>;
}

@Injectable()
export class DefaultPasswordResetEmailDispatcher implements PasswordResetEmailDispatcher {
  constructor(
    @Inject(AppConfig) private readonly config: AppConfig,
    @Optional() @Inject(EmailOutboxService) private readonly outbox?: EmailOutboxService,
  ) {}

  async dispatch(tx: SqlClient, payload: PasswordResetEmailPayload): Promise<string | null> {
    const subject = 'Đặt lại mật khẩu FluentDuo';
    const text = [
      'Bạn vừa yêu cầu đặt lại mật khẩu tài khoản FluentDuo.',
      `Mở liên kết dưới đây để đặt mật khẩu mới (có hiệu lực trong ${payload.expiresMinutes} phút):`,
      payload.resetUrl,
      'Nếu bạn không thực hiện yêu cầu này, hãy bỏ qua email này.',
    ].join('\n\n');
    if (this.outbox) {
      const enqueued = await this.outbox.enqueue(tx, {
        userId: payload.userId,
        toEmail: payload.toEmail,
        templateKey: 'password_reset',
        subject,
        payload: {
          title: subject,
          text,
          action_url: payload.resetUrl,
          expires_minutes: payload.expiresMinutes,
        },
        dedupeKey: `password-reset:${payload.tokenId}`,
        category: 'booking',
        bypassPrefs: true,
      });
      return enqueued.id;
    }
    await deliverNotificationEmail(this.config.env, {
      notificationId: payload.tokenId,
      dedupeKey: `password-reset:${payload.tokenId}`,
      to: payload.toEmail,
      subject,
      text,
    });
    return null;
  }

  async flushById(outboxId: string): Promise<void> {
    if (this.outbox) {
      await this.outbox.processById(outboxId);
    }
  }
}

@Injectable()
export class PasswordResetService {
  private readonly requestIpThrottle: Throttle;
  private readonly requestEmailThrottle: Throttle;
  private readonly confirmIpThrottle: Throttle;
  private readonly emailDispatcher: PasswordResetEmailDispatcher;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(UserRepository) private readonly users: UserRepository,
    @Inject(SessionRepository) private readonly sessions: SessionRepository,
    @Inject(PasswordResetRepository) private readonly resets: PasswordResetRepository,
    @Inject(PasswordHasher) private readonly passwords: PasswordHasher,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Optional()
    @Inject(PASSWORD_RESET_EMAIL_DISPATCHER)
    dispatcher?: PasswordResetEmailDispatcher,
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.emailDispatcher = dispatcher ?? new DefaultPasswordResetEmailDispatcher(config);
    this.requestIpThrottle = new Throttle(store, 10, 15 * 60 * 1000);
    this.requestEmailThrottle = new Throttle(store, 5, 15 * 60 * 1000);
    this.confirmIpThrottle = new Throttle(store, 20, 15 * 60 * 1000);
  }

  private buildResetUrl(rawToken: string): string {
    const url = new URL('/dat-lai-mat-khau', this.config.env.APP_ORIGIN);
    url.hash = new URLSearchParams({ token: rawToken }).toString();
    return url.href;
  }

  async requestReset(email: string, ip: string): Promise<{ accepted: boolean }> {
    const now = this.clock.now();
    const nowMs = now.getTime();
    const normalizedEmail = email.trim().toLowerCase();
    const safeIp = normalizeIpAddress(ip);
    const ipKey = `pwreset:req:ip:${safeIp ?? 'unknown'}`;
    const emailKey = `pwreset:req:email:${hashToken(normalizedEmail)}`;

    await this.requestIpThrottle.hit(ipKey, nowMs);
    await this.requestEmailThrottle.hit(emailKey, nowMs);

    const candidate = await this.users.credentials(normalizedEmail);
    if (!candidate || candidate.status !== 'active') {
      return { accepted: true };
    }

    const rawToken = newToken();
    const tokenHash = hashToken(rawToken);
    const tokenId = randomUUID();
    const expiresAt = new Date(nowMs + PASSWORD_RESET_TOKEN_TTL_MS);
    const resetUrl = this.buildResetUrl(rawToken);

    let dispatchedOutboxId: string | null = null;
    await this.db.transaction(async (tx) => {
      const user = await this.users.lock(tx, candidate.id);
      if (!user || user.status !== 'active') return;
      await this.resets.invalidateActiveForUser(tx, user.id, now);
      await this.resets.create(tx, {
        id: tokenId,
        userId: user.id,
        tokenHash,
        expiresAt,
        requestedIp: safeIp,
        createdAt: now,
      });
      const maybeId = await this.emailDispatcher.dispatch(tx, {
        userId: user.id,
        toEmail: user.email,
        resetUrl,
        expiresMinutes: 15,
        tokenId,
      });
      dispatchedOutboxId = typeof maybeId === 'string' ? maybeId : null;
    });

    if (dispatchedOutboxId && this.emailDispatcher.flushById) {
      await this.emailDispatcher.flushById(dispatchedOutboxId).catch(() => undefined);
    }

    return { accepted: true };
  }

  async confirmReset(rawToken: string, newPassword: string, ip: string): Promise<void> {
    const now = this.clock.now();
    const nowMs = now.getTime();
    const safeIp = normalizeIpAddress(ip);
    await this.confirmIpThrottle.hit(`pwreset:confirm:ip:${safeIp ?? 'unknown'}`, nowMs);

    const tokenHash = hashToken(rawToken.trim());
    const preview = await this.resets.findByTokenHash(this.db, tokenHash);
    if (
      !preview ||
      !sameToken(preview.token_hash, tokenHash) ||
      preview.used_at !== null ||
      new Date(preview.expires_at).getTime() <= nowMs
    ) {
      throw new AppError(422, 'RESET_TOKEN_INVALID_OR_EXPIRED');
    }

    const nextPasswordHash = await this.passwords.hash(newPassword);

    await this.db.transaction(async (tx) => {
      const lockedToken = await this.resets.lockByTokenHash(tx, tokenHash);
      if (
        !lockedToken ||
        !sameToken(lockedToken.token_hash, tokenHash) ||
        lockedToken.used_at !== null ||
        new Date(lockedToken.expires_at).getTime() <= nowMs
      ) {
        throw new AppError(422, 'RESET_TOKEN_INVALID_OR_EXPIRED');
      }
      const user = await this.users.lock(tx, lockedToken.user_id);
      if (!user || user.status !== 'active') {
        throw new AppError(422, 'RESET_TOKEN_INVALID_OR_EXPIRED');
      }
      await this.users.password(tx, user.id, nextPasswordHash, false);
      await this.resets.invalidateActiveForUser(tx, user.id, now);
      await this.sessions.revokeForUser(tx, user.id, now);
      await appendAudit(tx, { id: user.id }, 'auth.password_reset_self', 'user', user.id);
    });
  }
}
