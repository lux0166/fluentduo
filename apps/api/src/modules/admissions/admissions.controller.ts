import {
  Body,
  Controller,
  Get,
  Inject,
  Optional,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { PublicRoute } from '../../shared/authorization/route-metadata';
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
import { AdmissionsService } from './admissions.service';
import {
  admissionInput,
  admissionOutput,
  admissionQuery,
  decisionInput,
  receiptOutput,
} from './admissions.schemas';

@ApiTags('admissions')
@ApiCookieAuth()
@Controller('admissions')
export class AdmissionsController {
  private readonly submissions: Throttle;
  private readonly authFailures: Throttle;
  constructor(
    @Inject(AdmissionsService) private readonly admissions: AdmissionsService,
    @Inject(CsrfService) private readonly csrf: CsrfService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.submissions = new Throttle(store, 10, 60 * 60 * 1000);
    this.authFailures = new Throttle(store, AUTH_FAILURE_LIMIT, AUTH_FAILURE_WINDOW_MS);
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
    await this.submissions.hit(`admissions:ip:${ip}`, now);
    return this.admissions.submit(
      parse(admissionInput, body),
      parse(id, request.get('idempotency-key')),
    );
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
