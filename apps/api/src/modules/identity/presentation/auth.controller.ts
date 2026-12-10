import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, id, parse } from '../../../bootstrap/input';
import {
  csrfOutput,
  passwordResetRequestOutput,
  sessionDeviceListOutput,
  sessionOutput,
  userOutput,
} from '../../../bootstrap/output-schemas';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { actorFrom } from '../../../shared/authorization/actor';
import { AppError } from '../../../shared/errors/app-error';
import {
  MfaFlow,
  PasswordFlow,
  PublicRoute,
  SessionProbe,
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
import { RealtimeBusService } from '../../../shared/realtime/realtime-bus.service';
import { CsrfService } from '../application/csrf.service';
import { PasswordResetService } from '../application/password-reset.service';
import { SessionService } from '../application/session.service';
import {
  PRELOGIN_COOKIE,
  PRELOGIN_LIFETIME_MS,
  secureCookieOptions,
  SESSION_COOKIE,
} from '../domain/session-tokens';
import {
  loginInput,
  passwordChangeInput,
  passwordResetConfirmInput,
  passwordResetRequestInput,
} from './identity.inputs';

@ApiTags('identity')
@ApiCookieAuth()
@Controller('auth')
export class AuthController {
  private readonly csrfRequests: Throttle;
  private readonly authFailures: Throttle;
  constructor(
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(CsrfService) private readonly csrf: CsrfService,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
    @Optional()
    @Inject(PasswordResetService)
    private readonly passwordResets?: PasswordResetService,
    @Optional()
    @Inject(RealtimeBusService)
    private readonly realtime?: RealtimeBusService,
  ) {
    this.csrfRequests = new Throttle(store, 120, 60 * 1000);
    this.authFailures = new Throttle(store, AUTH_FAILURE_LIMIT, AUTH_FAILURE_WINDOW_MS);
  }
  private async verifyPublicMutation(request: AuthRequest, response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    this.csrf.verifyOrigin(request);
    this.csrf.verifyTokenFormat(request);
    const now = this.clock.now().getTime();
    const ip = request.ip ?? 'unknown';
    if (this.sessions.sessionTokenHash(request)) {
      const failKey = authFailureKey(ip);
      await this.authFailures.check(failKey, now);
      const actor = await this.sessions.resolve(request);
      if (actor) {
        this.csrf.verifySession(request, actor.csrf_token_hash);
      } else {
        await this.authFailures.record(failKey, now);
        this.csrf.verifyPrelogin(request);
      }
    } else {
      this.csrf.verifyPrelogin(request);
    }
    return { ip };
  }
  @PublicRoute()
  @MfaFlow()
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
      request.get('user-agent'),
    );
    response.cookie(SESSION_COOKIE, result.token, {
      ...secureCookieOptions,
      expires: result.expires,
    });
    response.clearCookie(PRELOGIN_COOKIE, { ...secureCookieOptions, sameSite: 'strict' });
    return {
      user: result.user,
      csrf_token: result.csrf_token,
      mfa_required: result.mfa_required,
    };
  }
  @Get('sessions')
  @ApiOutput(sessionDeviceListOutput)
  listSessions(@Req() request: AuthRequest) {
    return this.sessions.listSessions(actorFrom(request));
  }
  @MfaFlow()
  @PasswordFlow()
  @Delete('sessions/current')
  @HttpCode(204)
  @ApiNoContentResponse()
  async logout(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const actor = actorFrom(request);
    await this.sessions.logout(actor);
    this.realtime?.closeSessionStreams(actor.session_id);
    response.clearCookie(SESSION_COOKIE, secureCookieOptions);
  }
  @MfaFlow()
  @PasswordFlow()
  @Post('logout')
  @HttpCode(204)
  @ApiNoContentResponse()
  async logoutAlias(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const actor = actorFrom(request);
    await this.sessions.logout(actor);
    this.realtime?.closeSessionStreams(actor.session_id);
    response.clearCookie(SESSION_COOKIE, secureCookieOptions);
  }
  @Delete('sessions/others')
  @HttpCode(204)
  @ApiNoContentResponse()
  async revokeOtherSessions(@Req() request: AuthRequest): Promise<void> {
    const actor = actorFrom(request);
    await this.sessions.revokeOtherSessions(actor);
    this.realtime?.closeOtherUserSessionStreams(actor.id, actor.session_id);
  }
  @Delete('sessions/:id')
  @HttpCode(204)
  @ApiNoContentResponse()
  async revokeSession(@Req() request: AuthRequest, @Param('id') sessionId: unknown): Promise<void> {
    const targetSessionId = parse(id, sessionId);
    await this.sessions.revokeSession(actorFrom(request), targetSessionId);
    this.realtime?.closeSessionStreams(targetSessionId);
  }
  @PublicRoute()
  @ApiOperation({ security: [] })
  @Post('password-resets/request')
  @HttpCode(202)
  @ApiInput(passwordResetRequestInput)
  @ApiOutput(passwordResetRequestOutput, 202)
  async requestPasswordReset(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
  ) {
    if (!this.passwordResets) throw new Error('PasswordResetService is required');
    const { ip } = await this.verifyPublicMutation(request, response);
    const input = parse(passwordResetRequestInput, body);
    return this.passwordResets.requestReset(input.email, ip);
  }
  @PublicRoute()
  @ApiOperation({ security: [] })
  @Post('password-resets/confirm')
  @HttpCode(204)
  @ApiInput(passwordResetConfirmInput)
  @ApiNoContentResponse()
  async confirmPasswordReset(
    @Req() request: AuthRequest,
    @Res({ passthrough: true }) response: Response,
    @Body() body: unknown,
  ): Promise<void> {
    if (!this.passwordResets) throw new Error('PasswordResetService is required');
    const { ip } = await this.verifyPublicMutation(request, response);
    const input = parse(passwordResetConfirmInput, body);
    await this.passwordResets.confirmReset(input.token, input.new_password, ip);
  }
  @MfaFlow()
  @PasswordFlow()
  @SessionProbe()
  @Get('me')
  @ApiOutput(userOutput)
  @ApiNoContentResponse({ description: 'No active session during silent session probe' })
  me(@Req() request: AuthRequest, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Vary', 'Cookie, X-Session-Probe');
    if (!request.actor && request.get('x-session-probe') === '1') {
      if (
        typeof this.sessions.sessionTokenHash === 'function' &&
        this.sessions.sessionTokenHash(request) &&
        typeof response.clearCookie === 'function'
      ) {
        response.clearCookie(SESSION_COOKIE, secureCookieOptions);
      }
      response.status(204);
      return;
    }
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
      {
        ip: request.ip ?? 'unknown',
        userAgent: request.get('user-agent'),
      },
    );
    response.cookie(SESSION_COOKIE, session.token, {
      ...secureCookieOptions,
      expires: session.expires,
    });
  }
}
