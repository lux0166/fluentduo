import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Optional,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, parse } from '../../../bootstrap/input';
import { csrfOutput, sessionOutput, userOutput } from '../../../bootstrap/output-schemas';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { actorFrom } from '../../../shared/authorization/actor';
import { AppError } from '../../../shared/errors/app-error';
import { PasswordFlow, PublicRoute } from '../../../shared/authorization/route-metadata';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { CsrfService } from '../application/csrf.service';
import { SessionService } from '../application/session.service';
import {
  PRELOGIN_COOKIE,
  PRELOGIN_LIFETIME_MS,
  secureCookieOptions,
  SESSION_COOKIE,
} from '../domain/session-tokens';
import { loginInput, passwordChangeInput } from './identity.inputs';

@ApiTags('identity')
@ApiCookieAuth()
@Controller('auth')
export class AuthController {
  private readonly csrfRequests: Throttle;
  constructor(
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(CsrfService) private readonly csrf: CsrfService,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.csrfRequests = new Throttle(store, 120, 60 * 1000);
  }
  @PublicRoute()
  @PasswordFlow()
  @ApiOperation({ security: [] })
  @ApiOutput(csrfOutput)
  @Get('csrf')
  async token(@Req() request: AuthRequest, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    if (request.get('sec-fetch-site') === 'cross-site') throw new AppError(403, 'CSRF_FAILED');
    const now = this.clock.now().getTime();
    const ip = request.ip ?? 'unknown';
    await this.csrfRequests.hit(`csrf:ip:${ip}`, now);
    const actor = await this.sessions.resolve(request);
    if (actor) return { csrf_token: await this.sessions.csrf(actor) };
    const prelogin = this.csrf.issuePrelogin(request);
    if (!prelogin.reused) {
      response.cookie(PRELOGIN_COOKIE, prelogin.cookie, {
        ...secureCookieOptions,
        sameSite: 'strict',
        maxAge: PRELOGIN_LIFETIME_MS,
      });
    }
    return { csrf_token: prelogin.token };
  }
  @PublicRoute()
  @ApiOperation({ security: [] })
  @Post('sessions')
  @ApiInput(loginInput)
  @ApiOutput(sessionOutput, 201)
  async login(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
  ) {
    this.csrf.verifyPrelogin(request);
    const input = parse(loginInput, body);
    const result = await this.sessions.login(
      input.email,
      input.password,
      request.ip ?? 'unknown',
      this.sessions.sessionTokenHash(request),
    );
    response.cookie(SESSION_COOKIE, result.token, {
      ...secureCookieOptions,
      expires: result.expires,
    });
    response.clearCookie(PRELOGIN_COOKIE, { ...secureCookieOptions, sameSite: 'strict' });
    return { user: result.user, csrf_token: result.csrf_token };
  }
  @PasswordFlow()
  @Delete('sessions/current')
  @HttpCode(204)
  @ApiNoContentResponse()
  async logout(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.sessions.logout(actorFrom(request));
    response.clearCookie(SESSION_COOKIE, secureCookieOptions);
  }
  @PasswordFlow()
  @Get('me')
  @ApiOutput(userOutput)
  me(@Req() request: AuthRequest) {
    return this.sessions.me(actorFrom(request));
  }
  @PasswordFlow()
  @Post('password-changes')
  @HttpCode(204)
  @ApiInput(passwordChangeInput)
  @ApiNoContentResponse()
  async changePassword(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
  ): Promise<void> {
    const input = parse(passwordChangeInput, body);
    const session = await this.sessions.changePassword(
      actorFrom(request),
      input.old_password,
      input.new_password,
    );
    response.cookie(SESSION_COOKIE, session.token, {
      ...secureCookieOptions,
      expires: session.expires,
    });
  }
}
