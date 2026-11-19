import { Inject, Injectable } from '@nestjs/common';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { Clock } from '../../../shared/clock/clock';
import { AppConfig } from '../../../shared/config/app-config';
import { AppError } from '../../../shared/errors/app-error';
import {
  cookieValue,
  hashToken,
  newToken,
  PRELOGIN_COOKIE,
  PRELOGIN_LIFETIME_MS,
  sameToken,
  signature,
} from '../domain/session-tokens';

const PRELOGIN_REUSE_FLOOR_MS = 60 * 1000;

@Injectable()
export class CsrfService {
  constructor(
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Clock) private readonly clock: Clock,
  ) {}
  issuePrelogin(request?: AuthRequest): { token: string; cookie: string; reused?: boolean } {
    const existing = request ? this.validPrelogin(request, PRELOGIN_REUSE_FLOOR_MS) : null;
    if (existing) return { token: existing.token, cookie: existing.cookie, reused: true };
    const token = newToken();
    const payload = `${token}.${this.clock.now().getTime() + PRELOGIN_LIFETIME_MS}`;
    return { token, cookie: `${payload}.${signature(this.config.env.CSRF_SECRET, payload)}` };
  }
  private validPrelogin(
    request: AuthRequest,
    minRemainingMs = 0,
  ): { token: string; cookie: string } | null {
    const cookie = cookieValue(request, PRELOGIN_COOKIE);
    if (!cookie) return null;
    const [cookieToken, expiry, signed, extra] = cookie.split('.');
    const expires = Number(expiry);
    const now = this.clock.now().getTime();
    if (
      !cookieToken ||
      !/^[a-f0-9]{64}$/.test(cookieToken) ||
      !expiry ||
      !signed ||
      extra !== undefined ||
      !/^\d+$/.test(expiry) ||
      expires <= now + minRemainingMs ||
      expires > now + PRELOGIN_LIFETIME_MS ||
      !sameToken(signature(this.config.env.CSRF_SECRET, `${cookieToken}.${expiry}`), signed)
    ) {
      return null;
    }
    return { token: cookieToken, cookie };
  }
  verifyOrigin(request: AuthRequest): void {
    if (request.get('origin') !== this.config.env.APP_ORIGIN)
      throw new AppError(403, 'CSRF_FAILED');
  }
  verifyTokenFormat(request: AuthRequest): void {
    const token = request.get('x-csrf-token');
    if (!token || !/^[a-f0-9]{64}$/.test(token)) throw new AppError(403, 'CSRF_FAILED');
  }
  verifySession(request: AuthRequest, expectedHash: string): void {
    this.verifyOrigin(request);
    const token = request.get('x-csrf-token');
    if (!token || !/^[a-f0-9]{64}$/.test(token) || !sameToken(hashToken(token), expectedHash)) {
      throw new AppError(403, 'CSRF_FAILED');
    }
  }
  verifyPrelogin(request: AuthRequest): void {
    this.verifyOrigin(request);
    const parsed = this.validPrelogin(request);
    const token = request.get('x-csrf-token');
    if (!parsed || !token || !/^[a-f0-9]{64}$/.test(token) || !sameToken(parsed.token, token)) {
      throw new AppError(403, 'CSRF_FAILED');
    }
  }
}
