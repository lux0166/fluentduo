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
import { ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  approveSubstituteRequestInput,
  cancelSubstituteRequestInput,
  claimSubstituteRequestInput,
  createSubstituteRequestInput,
  rejectSubstituteRequestInput,
  substituteRequestListQuery,
  substituteRequestOutput,
} from './scheduling.dto';
import { SubstitutesService } from './substitutes.service';

@ApiTags('Scheduling')
@ApiCookieAuth()
@Controller()
export class SubstitutesController {
  constructor(@Inject(SubstitutesService) private readonly substitutes: SubstitutesService) {}

  @Post('lessons/:id/substitute-requests')
  @Idempotent()
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(createSubstituteRequestInput)
  @ApiOutput(substituteRequestOutput, 201)
  async create(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.substitutes.create(
      actorFrom(r),
      parse(id, raw),
      parse(createSubstituteRequestInput, b),
      key,
    );
    res.status(out.status);
    return out.body;
  }

  @Get('substitute-requests')
  @ApiQueryInput(substituteRequestListQuery)
  @ApiOutput(pageOf(substituteRequestOutput))
  list(@Req() r: AuthRequest, @Query() q: unknown) {
    return this.substitutes.list(actorFrom(r), parse(substituteRequestListQuery, q));
  }

  @Post('substitute-requests/:id/claim')
  @Idempotent()
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(claimSubstituteRequestInput)
  @ApiOutput(substituteRequestOutput)
  async claim(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.substitutes.claim(
        actorFrom(r),
        parse(id, raw),
        parse(claimSubstituteRequestInput, b ?? {}),
        key,
      )
    ).body;
  }

  @Post('substitute-requests/:id/cancel')
  @Idempotent()
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(cancelSubstituteRequestInput)
  @ApiOutput(substituteRequestOutput)
  async cancel(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.substitutes.cancel(
        actorFrom(r),
        parse(id, raw),
        parse(cancelSubstituteRequestInput, b ?? {}),
        key,
      )
    ).body;
  }

  @Post('admin/substitute-requests/:id/approve')
  @Idempotent()
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(approveSubstituteRequestInput)
  @ApiOutput(substituteRequestOutput)
  async approve(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.substitutes.approve(
        actorFrom(r),
        parse(id, raw),
        parse(approveSubstituteRequestInput, b ?? {}),
        key,
      )
    ).body;
  }

  @Post('admin/substitute-requests/:id/reject')
  @Idempotent()
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(rejectSubstituteRequestInput)
  @ApiOutput(substituteRequestOutput)
  async reject(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.substitutes.reject(
        actorFrom(r),
        parse(id, raw),
        parse(rejectSubstituteRequestInput, b ?? {}),
        key,
      )
    ).body;
  }
}
