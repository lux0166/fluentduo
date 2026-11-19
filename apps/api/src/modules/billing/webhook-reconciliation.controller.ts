import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { ApiCookieAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { PublicRoute } from '../../shared/authorization/route-metadata';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../shared/authorization/throttle-store';
import { Clock } from '../../shared/clock/clock';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  creditLotOutput,
  lotVerificationInput,
  webhookEventOutput,
  webhookEventQuery,
  webhookPayloadInput,
  webhookReceiptOutput,
  webhookResolutionInput,
} from './billing.dto';
import { WebhookReconciliationService } from './webhook-reconciliation.service';

function extractRawPayload(
  body: unknown,
  fallback: Record<string, unknown>,
): Record<string, unknown> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return fallback;
  }
  return Object.fromEntries(Object.entries(body));
}

@ApiTags('Billing')
@Controller()
export class WebhookReconciliationController {
  private readonly webhookRequests: Throttle;
  constructor(
    @Inject(WebhookReconciliationService)
    private readonly service: WebhookReconciliationService,
    @Inject(Clock) private readonly clock: Clock = new Clock(),
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.webhookRequests = new Throttle(store, 120, 60 * 1000);
  }

  @Post('billing/webhooks/:provider')
  @PublicRoute()
  @HttpCode(200)
  @ApiHeader({
    name: 'x-webhook-signature',
    required: true,
    schema: { type: 'string' },
  })
  @ApiInput(webhookPayloadInput)
  @ApiOutput(webhookReceiptOutput)
  async receive(
    @Param('provider') provider: string,
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-webhook-signature') signature: string | string[] | undefined,
    @Body() body: unknown,
  ) {
    const ip = req.ip ?? 'unknown';
    await this.webhookRequests.hit(`webhook:ip:${ip}`, this.clock.now().getTime());
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(body ?? null));
    const verificationMode = this.service.authenticateWebhook(provider, rawBody, signature);
    const parsed = parse(webhookPayloadInput, body);
    const rawObject = extractRawPayload(body, { ...parsed });
    return this.service.receiveWebhook(provider, verificationMode, parsed, rawObject);
  }

  @Get('billing/webhook-events')
  @ApiCookieAuth()
  @ApiQueryInput(webhookEventQuery)
  @ApiOutput(pageOf(webhookEventOutput))
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.service.listEvents(actorFrom(req), parse(webhookEventQuery, query));
  }

  @Post('billing/webhook-events/:id/resolutions')
  @ApiCookieAuth()
  @Idempotent()
  @HttpCode(200)
  @ApiInput(webhookResolutionInput)
  @ApiOutput(webhookEventOutput)
  async resolve(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.resolve(
        actorFrom(req),
        parse(id, rawId),
        parse(webhookResolutionInput, body),
        key,
      )
    ).body;
  }

  @Post('payment-records/:id/lot-verifications')
  @ApiCookieAuth()
  @HttpCode(200)
  @ApiInput(lotVerificationInput)
  @ApiOutput(creditLotOutput)
  verifyLot(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.service.verifyLegacyLot(
      actorFrom(req),
      parse(id, rawId),
      parse(lotVerificationInput, body),
    );
  }
}
