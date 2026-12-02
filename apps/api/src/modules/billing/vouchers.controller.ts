import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  promoVoucherCreateInput,
  promoVoucherOutput,
  promoVoucherQuery,
  promoVoucherUpdateInput,
  referralApplyInput,
  referralApplyOutput,
  referralSummaryOutput,
  voucherValidationInput,
  voucherValidationOutput,
} from './billing.dto';
import { VouchersService } from './vouchers.service';

@ApiTags('Billing')
@ApiCookieAuth()
@Controller()
export class VouchersController {
  constructor(@Inject(VouchersService) private readonly service: VouchersService) {}

  @Post('vouchers/validate')
  @HttpCode(200)
  @ApiInput(voucherValidationInput)
  @ApiOutput(voucherValidationOutput)
  validate(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.service.validateForOrder(actorFrom(req), parse(voucherValidationInput, body));
  }

  @Get('admin/vouchers')
  @ApiQueryInput(promoVoucherQuery)
  @ApiOutput(pageOf(promoVoucherOutput))
  listAdmin(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.service.listVouchers(actorFrom(req), parse(promoVoucherQuery, query));
  }

  @Post('admin/vouchers')
  @Idempotent()
  @ApiInput(promoVoucherCreateInput)
  @ApiOutput(promoVoucherOutput, 201)
  async createAdmin(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.createVoucher(
      actorFrom(req),
      parse(promoVoucherCreateInput, body),
      key,
    );
    res.status(out.status);
    return out.body;
  }

  @Patch('admin/vouchers/:id')
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(promoVoucherUpdateInput)
  @ApiOutput(promoVoucherOutput)
  updateAdmin(@Req() req: AuthRequest, @Param('id') rawId: string, @Body() body: unknown) {
    return this.service.updateVoucher(
      actorFrom(req),
      parse(id, rawId),
      parse(promoVoucherUpdateInput, body),
    );
  }

  @Get('referrals/me')
  @ApiOutput(referralSummaryOutput)
  myReferrals(@Req() req: AuthRequest) {
    return this.service.getMyReferrals(actorFrom(req));
  }

  @Post('referrals/apply')
  @Idempotent()
  @ApiInput(referralApplyInput)
  @ApiOutput(referralApplyOutput, 201)
  async applyReferral(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.applyReferralCode(
      actorFrom(req),
      parse(referralApplyInput, body),
      key,
    );
    res.status(out.status);
    return out.body;
  }
}
