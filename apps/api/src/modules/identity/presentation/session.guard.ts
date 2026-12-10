import { Inject, Injectable, Optional } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthRequest } from '../../../shared/authorization/actor';
import {
  MFA_FLOW,
  PASSWORD_FLOW,
  PUBLIC_ROUTE,
  SESSION_PROBE,
} from '../../../shared/authorization/route-metadata';
import {
  AUTH_FAILURE_LIMIT,
  AUTH_FAILURE_WINDOW_MS,
  authFailureKey,
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { AppError } from '../../../shared/errors/app-error';
import { CsrfService } from '../application/csrf.service';
import { SessionService } from '../application/session.service';

export const USER_READ_RATE_LIMIT = 360;
export const USER_WRITE_RATE_LIMIT = 120;
export const USER_RATE_WINDOW_MS = 60 * 1000;

@Injectable()
export class SessionGuard implements CanActivate {
  private readonly authFailures: Throttle;
  private readonly readRequests: Throttle;
  private readonly writeRequests: Throttle;
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(CsrfService) private readonly csrf: CsrfService,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.authFailures = new Throttle(store, AUTH_FAILURE_LIMIT, AUTH_FAILURE_WINDOW_MS);
    this.readRequests = new Throttle(store, USER_READ_RATE_LIMIT, USER_RATE_WINDOW_MS);
    this.writeRequests = new Throttle(store, USER_WRITE_RATE_LIMIT, USER_RATE_WINDOW_MS);
  }
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, targets)) return true;
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const isSessionProbe =
      Boolean(this.reflector.getAllAndOverride<boolean>(SESSION_PROBE, targets)) &&
      request.method === 'GET' &&
      typeof request.get === 'function' &&
      request.get('x-session-probe') === '1';
    const hasSessionCookie =
      typeof this.sessions.sessionTokenHash === 'function'
        ? Boolean(this.sessions.sessionTokenHash(request))
        : false;
    if (isSessionProbe && !hasSessionCookie) {
      return true;
    }
    const now = this.clock.now().getTime();
    const authFailKey = authFailureKey(request.ip ?? 'unknown');
    await this.authFailures.check(authFailKey, now);
    const actor = await this.sessions.resolve(request);
    if (!actor) {
      await this.authFailures.record(authFailKey, now);
      if (isSessionProbe) return true;
      throw new AppError(401, 'UNAUTHENTICATED');
    }
    request.actor = actor;
    const isReadOnly = ['GET', 'HEAD', 'OPTIONS'].includes(request.method);
    if (isReadOnly) {
      await this.readRequests.hit(`api:user:read:${actor.id}`, now);
    } else {
      await this.writeRequests.hit(`api:user:write:${actor.id}`, now);
    }
    if (
      actor.mfa_verified === false &&
      !this.reflector.getAllAndOverride<boolean>(MFA_FLOW, targets)
    )
      throw new AppError(403, 'MFA_REQUIRED');
    if (
      actor.must_change_password &&
      !this.reflector.getAllAndOverride<boolean>(PASSWORD_FLOW, targets)
    )
      throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED');
    if (!isReadOnly) this.csrf.verifySession(request, actor.csrf_token_hash);
    return true;
  }
}
