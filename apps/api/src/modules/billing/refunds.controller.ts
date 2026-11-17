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
  creditLotsOutput,
  refundActionInput,
  refundCreateInput,
  refundQuery,
  refundQuoteOutput,
  refundQuoteQuery,
  refundRequestOutput,
  refundSettlementInput,
  refundWithBalanceOutput,
} from './billing.dto';
import { RefundsService } from './refunds.service';

@ApiTags('Billing')
@ApiCookieAuth()
@Controller()
export class RefundsController {
  constructor(@Inject(RefundsService) private readonly service: RefundsService) {}

  @Get('enrollments/:id/credit-lots')
  @ApiOutput(creditLotsOutput)
  creditLots(@Req() req: AuthRequest, @Param('id') rawId: string) {
    return this.service.creditLots(actorFrom(req), parse(id, rawId));
  }

  @Get('enrollments/:id/refund-quote')
  @ApiQueryInput(refundQuoteQuery)
  @ApiOutput(refundQuoteOutput)
  quote(@Req() req: AuthRequest, @Param('id') rawId: string, @Query() query: unknown) {
    const parsedQuery = parse(refundQuoteQuery, query);
    return this.service.quote(actorFrom(req), parse(id, rawId), parsedQuery.units);
  }

  @Post('refund-requests')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiInput(refundCreateInput)
  @ApiOutput(refundWithBalanceOutput, 201)
  async create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.create(actorFrom(req), parse(refundCreateInput, body), key);
    res.status(out.status);
    return out.body;
  }

  @Get('refund-requests')
  @ApiQueryInput(refundQuery)
  @ApiOutput(pageOf(refundRequestOutput))
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.service.list(actorFrom(req), parse(refundQuery, query));
  }

  @Post('refund-requests/:id/cancellations')
  @HttpCode(200)
  @ApiInput(refundActionInput)
  @ApiOutput(refundWithBalanceOutput)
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
        parse(refundActionInput, body),
        key,
      )
    ).body;
  }

  @Post('refund-requests/:id/approvals')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiInput(refundActionInput)
  @ApiOutput(refundWithBalanceOutput)
  async approve(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.approve(
        actorFrom(req),
        parse(id, rawId),
        parse(refundActionInput, body),
        key,
      )
    ).body;
  }

  @Post('refund-requests/:id/uncertain-transfers')
  @HttpCode(200)
  @ApiInput(refundActionInput)
  @ApiOutput(refundWithBalanceOutput)
  uncertainTransfer(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.service.markUncertainTransfer(
      actorFrom(req),
      parse(id, rawId),
      parse(refundActionInput, body),
    );
  }

  @Post('refund-requests/:id/rejections')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiInput(refundActionInput)
  @ApiOutput(refundWithBalanceOutput)
  async reject(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.reject(
        actorFrom(req),
        parse(id, rawId),
        parse(refundActionInput, body),
        key,
      )
    ).body;
  }

  @Post('refund-requests/:id/settlements')
  @HttpCode(200)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    schema: { type: 'string', format: 'uuid' },
  })
  @ApiInput(refundSettlementInput)
  @ApiOutput(refundWithBalanceOutput)
  async settle(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.settle(
        actorFrom(req),
        parse(id, rawId),
        parse(refundSettlementInput, body),
        key,
      )
    ).body;
  }
}
