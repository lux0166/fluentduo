import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { PublicRoute } from '../../shared/authorization/route-metadata';
import { AppError } from '../../shared/errors/app-error';
import {
  AUTH_FAILURE_LIMIT,
  AUTH_FAILURE_WINDOW_MS,
  authFailureKey,
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../shared/authorization/throttle-store';
import { Clock } from '../../shared/clock/clock';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import { CsrfService } from '../identity/application/csrf.service';
import { SessionService } from '../identity/application/session.service';
import {
  hashToken,
  PRELOGIN_COOKIE,
  secureCookieOptions,
  SESSION_COOKIE,
} from '../identity/domain/session-tokens';
import { AdmissionsService } from './admissions.service';
import {
  admissionInput,
  admissionOutput,
  admissionQuery,
  decisionInput,
  receiptOutput,
  resendEmailInput,
  resubmitGetQuery,
  resubmitInfoOutput,
  resubmitInput,
  resubmitTokenHex,
  signupEmailInput,
  verifyEmailInput,
  verifyEmailOutput,
} from './admissions.schemas';

@ApiTags('admissions')
@ApiCookieAuth()
@Controller('admissions')
export class AdmissionsController {
  private readonly submissions: Throttle;
  private readonly emailChecks: Throttle;
  private readonly authFailures: Throttle;
  private readonly verificationRequests: Throttle;
  private readonly verificationAttempts: Throttle;
  private readonly resendRequests: Throttle;
  private readonly resubmitGetRequests: Throttle;
  private readonly resubmitAttempts: Throttle;
  private readonly resubmitTokenAttempts: Throttle;
  constructor(
    @Inject(AdmissionsService) private readonly admissions: AdmissionsService,
    @Inject(CsrfService) private readonly csrf: CsrfService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.submissions = new Throttle(store, 10, 60 * 60 * 1000);
    this.emailChecks = new Throttle(store, 12, 15 * 60 * 1000);
    this.authFailures = new Throttle(store, AUTH_FAILURE_LIMIT, AUTH_FAILURE_WINDOW_MS);
    this.verificationRequests = new Throttle(store, 30, 15 * 60 * 1000);
    this.verificationAttempts = new Throttle(store, 10, 15 * 60 * 1000);
    this.resendRequests = new Throttle(store, 5, 15 * 60 * 1000);
    this.resubmitGetRequests = new Throttle(store, 30, 15 * 60 * 1000);
    this.resubmitAttempts = new Throttle(store, 20, 15 * 60 * 1000);
    this.resubmitTokenAttempts = new Throttle(store, 10, 15 * 60 * 1000);
  }

  @PublicRoute()
  @ApiOperation({ security: [] })
  @Post()
  @Idempotent()
  @ApiInput(admissionInput)
  @ApiOutput(receiptOutput, 201)
  async submit(
    @Req() request: AuthRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { now, ip } = await this.verifyPublicMutation(request, response);
    await this.submissions.hit(`admissions:ip:${ip}`, now);
    return this.admissions.submit(
      parse(admissionInput, body),
      parse(id, request.get('idempotency-key')),
    );
  }

  @PublicRoute()
  @ApiOperation({ security: [] })
  @Post('email-check')
  @HttpCode(204)
  @ApiInput(signupEmailInput)
  @ApiNoContentResponse()
  async checkEmail(
    @Req() request: AuthRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { now, ip } = await this.verifyPublicMutation(request, response);
    await this.emailChecks.hit(`admissions:email-check:ip:${ip}`, now);
    const { email } = parse(signupEmailInput, body);
    await this.admissions.assertEmailAvailable(email);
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
    return { now, ip };
  }

  @PublicRoute()
  @ApiOperation({ security: [] })
  @Post('verify-email')
  @ApiInput(verifyEmailInput)
  @ApiOutput(verifyEmailOutput, 201)
  async activate(
    @Req() request: AuthRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { now, ip } = await this.verifyPublicMutation(request, response);
    await this.verificationRequests.hit(`admissions:verify:ip:${ip}`, now);
    const { token } = parse(verifyEmailInput, body);
    await this.verificationAttempts.hit(`admissions:verify:token:${hashToken(token)}`, now);
    const verified = await this.admissions.verifyEmail(token);
    const session = await this.sessions.issueSessionForVerifiedUser(
      verified.userId,
      ip,
      this.sessions.sessionTokenHash(request),
      request.get('user-agent'),
    );
    response.cookie(SESSION_COOKIE, session.token, {
      ...secureCookieOptions,
      expires: session.expires,
    });
    response.clearCookie(PRELOGIN_COOKIE, { ...secureCookieOptions, sameSite: 'strict' });
    return {
      email: verified.email,
      user: session.user,
      csrf_token: session.csrf_token,
      mfa_required: session.mfa_required,
    };
  }

  @PublicRoute()
  @ApiOperation({ security: [] })
  @Post('verification-emails')
  @HttpCode(204)
  @ApiInput(resendEmailInput)
  @ApiNoContentResponse()
  async resend(
    @Req() request: AuthRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { now, ip } = await this.verifyPublicMutation(request, response);
    await this.resendRequests.hit(`admissions:resend:ip:${ip}`, now);
    const { email, password } = parse(resendEmailInput, body);
    await this.admissions.resendVerification(email, password);
  }

  @PublicRoute()
  @ApiOperation({ security: [] })
  @Get('resubmit')
  @ApiQueryInput(resubmitGetQuery)
  @ApiOutput(resubmitInfoOutput)
  async getResubmission(
    @Req() request: AuthRequest,
    @Query() query: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    response.setHeader('Cache-Control', 'no-store');
    const now = this.clock.now().getTime();
    const ip = request.ip ?? 'unknown';
    await this.resubmitGetRequests.hit(`admissions:resubmit:get:ip:${ip}`, now);
    const parsedQuery = resubmitGetQuery.safeParse(query);
    const headerToken = request.get('x-resubmit-token');
    const candidateToken = parsedQuery.success
      ? (parsedQuery.data.token ?? headerToken)
      : undefined;
    const validToken = resubmitTokenHex.safeParse(candidateToken);
    if (!validToken.success) {
      throw new AppError(422, 'RESUBMIT_TOKEN_INVALID_OR_EXPIRED');
    }
    return this.admissions.getResubmission(validToken.data);
  }

  @PublicRoute()
  @ApiOperation({ security: [] })
  @Post('resubmit')
  @HttpCode(200)
  @ApiInput(resubmitInput)
  @ApiOutput(receiptOutput)
  async resubmit(
    @Req() request: AuthRequest,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { now, ip } = await this.verifyPublicMutation(request, response);
    await this.resubmitAttempts.hit(`admissions:resubmit:ip:${ip}`, now);
    const parsed = parse(resubmitInput, body);
    await this.resubmitTokenAttempts.hit(
      `admissions:resubmit:token:${hashToken(parsed.token)}`,
      now,
    );
    return this.admissions.resubmit(parsed);
  }

  @Get()
  @ApiQueryInput(admissionQuery)
  @ApiOutput(pageOf(admissionOutput))
  list(@Req() request: AuthRequest, @Query() query: unknown) {
    return this.admissions.list(actorFrom(request), parse(admissionQuery, query));
  }

  @Post(':id/decisions')
  @ApiInput(decisionInput)
  @ApiOutput(admissionOutput, 201)
  decide(@Req() request: AuthRequest, @Param('id') admissionId: unknown, @Body() body: unknown) {
    return this.admissions.decide(
      actorFrom(request),
      parse(id, admissionId),
      parse(decisionInput, body),
    );
  }
}
