import {
  Body,
  Controller,
  Get,
  Inject,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, ApiQueryInput, id, pageInput, parse } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';
import { actorFrom, type AuthRequest } from '../../shared/authorization/actor';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../shared/authorization/throttle-store';
import { Clock } from '../../shared/clock/clock';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  enrollmentRequestOutput,
  firstPurchaseMetricsOutput,
  enrollmentRequestReview,
  enrollmentSelectionUpdate,
  enrollmentSubmission,
  firstPurchaseOutput,
  studentCatalogOutput,
} from './enrollment-requests.dto';
import { EnrollmentRequestsService } from './enrollment-requests.service';

const requestId = {
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
} as const;

@ApiTags('Academics')
@ApiCookieAuth()
@Controller()
export class EnrollmentRequestsController {
  private readonly bookingRequests: Throttle;

  constructor(
    @Inject(EnrollmentRequestsService) private readonly service: EnrollmentRequestsService,
    @Optional() @Inject(Clock) private readonly clock: Clock = new Clock(),
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.bookingRequests = new Throttle(store, 10, 60_000);
  }

  @Get('student/catalog')
  @ApiOutput(studentCatalogOutput)
  catalog(@Req() req: AuthRequest) {
    return this.service.catalog(actorFrom(req));
  }

  @Get('student/enrollment-request')
  @ApiOutput(firstPurchaseOutput)
  mine(@Req() req: AuthRequest) {
    return this.service.mine(actorFrom(req));
  }

  @Post('student/enrollment-request')
  @Idempotent()
  @ApiInput(enrollmentSubmission)
  @ApiOutput(enrollmentRequestOutput, 201)
  async submit(@Req() req: AuthRequest, @Body() body: unknown) {
    const actor = actorFrom(req);
    const parsed = parse(enrollmentSubmission, body);
    if (parsed.initial_slot) {
      await this.bookingRequests.hit(`booking:user:${actor.id}`, this.clock.now().getTime());
    }
    return (await this.service.submit(actor, parsed, req.get('idempotency-key'))).body;
  }

  @Patch('student/enrollment-request/:id')
  @Idempotent()
  @ApiParam(requestId)
  @ApiInput(enrollmentSelectionUpdate)
  @ApiOutput(enrollmentRequestOutput)
  async update(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return (
      await this.service.update(
        actorFrom(req),
        parse(id, rawId),
        parse(enrollmentSelectionUpdate, body),
        req.get('idempotency-key'),
      )
    ).body;
  }

  @Get('admin/enrollment-requests')
  @ApiQueryInput(pageInput)
  @ApiOutput(pageOf(enrollmentRequestOutput))
  pending(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.service.pending(actorFrom(req), parse(pageInput, query));
  }

  @Get('admin/enrollment-requests/metrics')
  @ApiOutput(firstPurchaseMetricsOutput)
  metrics(@Req() req: AuthRequest) {
    return this.service.metrics(actorFrom(req));
  }

  @Patch('admin/enrollment-requests/:id')
  @Idempotent()
  @ApiParam(requestId)
  @ApiInput(enrollmentRequestReview)
  @ApiOutput(enrollmentRequestOutput)
  async review(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return (
      await this.service.review(
        actorFrom(req),
        parse(id, rawId),
        parse(enrollmentRequestReview, body),
        req.get('idempotency-key'),
      )
    ).body;
  }
}
