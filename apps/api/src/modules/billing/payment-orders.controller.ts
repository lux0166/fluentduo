import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import {
  paymentOrderCancelInput,
  paymentOrderInput,
  paymentOrderOutput,
  paymentOrderQuery,
} from './billing.dto';
import { PaymentOrdersService } from './payment-orders.service';

@ApiTags('Billing')
@ApiCookieAuth()
@Controller()
export class PaymentOrdersController {
  constructor(@Inject(PaymentOrdersService) private readonly service: PaymentOrdersService) {}

  @Post('payment-orders')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiInput(paymentOrderInput)
  @ApiOutput(paymentOrderOutput, 201)
  async create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.create(actorFrom(req), parse(paymentOrderInput, body), key);
    res.status(out.status);
    return out.body;
  }

  @Get('payment-orders')
  @ApiQueryInput(paymentOrderQuery)
  @ApiOutput(pageOf(paymentOrderOutput))
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.service.list(actorFrom(req), parse(paymentOrderQuery, query));
  }

  @Get('payment-orders/:id')
  @ApiOutput(paymentOrderOutput)
  detail(@Req() req: AuthRequest, @Param('id') rawId: string) {
    return this.service.get(actorFrom(req), parse(id, rawId));
  }

  @Post('payment-orders/:id/cancellations')
  @HttpCode(200)
  @ApiInput(paymentOrderCancelInput)
  @ApiOutput(paymentOrderOutput)
  async cancel(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.cancel(
        actorFrom(req),
        parse(id, rawId),
        parse(paymentOrderCancelInput, body),
        key,
      )
    ).body;
  }
}
