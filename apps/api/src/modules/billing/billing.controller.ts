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
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, pageInput, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  pageOf,
  paymentOutput,
  paymentWithCreditsOutput,
  ledgerOutput,
} from '../../bootstrap/output-schemas';
import { BillingService } from './billing.service';
import { paymentAction, paymentInput, paymentQuery } from './billing.dto';

@ApiTags('Billing')
@ApiCookieAuth()
@Controller()
export class BillingController {
  constructor(@Inject(BillingService) private readonly service: BillingService) {}
  @Post('payment-records')
  @Idempotent()
  @ApiInput(paymentInput)
  @ApiOutput(paymentOutput, 201)
  async create(
    @Req() r: AuthRequest,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.create(actorFrom(r), parse(paymentInput, b), key);
    res.status(out.status);
    return out.body;
  }
  @Post('payment-records/:id/confirmations')
  @Idempotent()
  @HttpCode(200)
  @ApiInput(paymentAction)
  @ApiOutput(paymentWithCreditsOutput)
  async confirm(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.action(
        actorFrom(r),
        parse(id, raw),
        parse(paymentAction, b),
        'confirm',
        key,
      )
    ).body;
  }
  @Post('payment-records/:id/voids')
  @Idempotent()
  @HttpCode(200)
  @ApiInput(paymentAction)
  @ApiOutput(paymentWithCreditsOutput)
  async void(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.action(actorFrom(r), parse(id, raw), parse(paymentAction, b), 'void', key)
    ).body;
  }
  @Get('payment-records')
  @ApiQueryInput(paymentQuery)
  @ApiOutput(
    pageOf(
      paymentOutput.extend({
        can_confirm: z.boolean().optional(),
        can_void: z.boolean().optional(),
        student_display_name: z.string().optional(),
      }),
    ),
  )
  list(@Req() r: AuthRequest, @Query() q: unknown) {
    return this.service.list(actorFrom(r), parse(paymentQuery, q));
  }
  @Get('enrollments/:id/credit-ledger') @ApiQueryInput(pageInput) @ApiOutput(ledgerOutput) ledger(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Query() q: unknown,
  ) {
    return this.service.ledger(actorFrom(r), parse(id, raw), parse(pageInput, q));
  }
}
