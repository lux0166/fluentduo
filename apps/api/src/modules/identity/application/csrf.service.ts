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

@Injectable()
export class CsrfService {
  constructor(
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Clock) private readonly clock: Clock,
  ) {}
  issuePrelogin(): { token: string; cookie: string } {
    const token = newToken();
    const payload = `${token}.${this.clock.now().getTime() + PRELOGIN_LIFETIME_MS}`;
    return { token, cookie: `${payload}.${signature(this.config.env.CSRF_SECRET, payload)}` };
  }
  verifyOrigin(request: AuthRequest): void {
    if (request.get('origin') !== this.config.env.APP_ORIGIN)
      throw new AppError(403, 'CSRF_FAILED');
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
    const cookie = cookieValue(request, PRELOGIN_COOKIE);
    const token = request.get('x-csrf-token');
    if (!cookie || !token || !/^[a-f0-9]{64}$/.test(token)) throw new AppError(403, 'CSRF_FAILED');
    const [cookieToken, expiry, signed, extra] = cookie.split('.');
    const expires = Number(expiry);
    const now = this.clock.now().getTime();
    if (
      !cookieToken ||
      !expiry ||
      !signed ||
      extra !== undefined ||
      !/^\d+$/.test(expiry) ||
      expires <= now ||
      expires > now + PRELOGIN_LIFETIME_MS ||
      !sameToken(cookieToken, token) ||
      !sameToken(signature(this.config.env.CSRF_SECRET, `${cookieToken}.${expiry}`), signed)
    ) {
      throw new AppError(403, 'CSRF_FAILED');
    }
  }
}
