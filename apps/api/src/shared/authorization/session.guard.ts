import { Inject, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthRequest } from './actor';
import { PASSWORD_FLOW, PUBLIC_ROUTE } from './route-metadata';
import { AppError } from '../errors/app-error';
import { Clock } from '../clock/clock';
import { SessionService } from '../../modules/identity/application/session.service';
import { CsrfService } from '../../modules/identity/application/csrf.service';
import { RequestThrottle } from '../../modules/identity/domain/request-throttle';

@Injectable()
export class SessionGuard implements CanActivate {
  private readonly requests = new RequestThrottle(120, 60 * 1000);
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(CsrfService) private readonly csrf: CsrfService,
    @Inject(Clock) private readonly clock: Clock,
  ) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLIC_ROUTE, targets)) return true;
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const actor = await this.sessions.resolve(request);
    if (!actor) throw new AppError(401, 'UNAUTHENTICATED');
    request.actor = actor;
    const now = this.clock.now().getTime();
    this.requests.check(actor.id, now);
    this.requests.record(actor.id, now);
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
