import { Inject, Injectable, Optional } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { PASSWORD_FLOW, PUBLIC_ROUTE } from '../../../shared/authorization/route-metadata';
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

@Injectable()
export class SessionGuard implements CanActivate {
  private readonly authFailures: Throttle;
  private readonly requests: Throttle;
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(CsrfService) private readonly csrf: CsrfService,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.authFailures = new Throttle(store, AUTH_FAILURE_LIMIT, AUTH_FAILURE_WINDOW_MS);
    this.requests = new Throttle(store, 120, 60 * 1000);
  }
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, targets)) return true;
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const now = this.clock.now().getTime();
    const authFailKey = authFailureKey(request.ip ?? 'unknown');
    await this.authFailures.check(authFailKey, now);
    const actor = await this.sessions.resolve(request);
    if (!actor) {
      await this.authFailures.record(authFailKey, now);
      throw new AppError(401, 'UNAUTHENTICATED');
    }
    request.actor = actor;
    await this.requests.hit(`api:user:${actor.id}`, now);
    if (
      actor.must_change_password &&
      !this.reflector.getAllAndOverride<boolean>(PASSWORD_FLOW, targets)
    )
      throw new AppError(403, 'PASSWORD_CHANGE_REQUIRED');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method))
      this.csrf.verifySession(request, actor.csrf_token_hash);
    return true;
  }
}
