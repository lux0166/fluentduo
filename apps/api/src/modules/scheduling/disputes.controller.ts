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
import {
  lessonDisputeOutput,
  lessonDisputeResolveOutput,
  lessonWithDisputeAndCreditsOutput,
  pageOf,
} from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import { DisputesService } from './disputes.service';
import {
  createDisputeInput,
  disputeListQuery,
  resolveDisputeInput,
  teacherNoShowInput,
} from './scheduling.dto';

@ApiTags('Scheduling')
@ApiCookieAuth()
@Controller()
export class DisputesController {
  constructor(@Inject(DisputesService) private readonly service: DisputesService) {}

  @Post('lessons/:id/teacher-no-show')
  @Idempotent()
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(teacherNoShowInput)
  @ApiOutput(lessonWithDisputeAndCreditsOutput)
  async reportTeacherNoShow(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.reportTeacherNoShow(
        actorFrom(r),
        parse(id, raw),
        parse(teacherNoShowInput, b ?? {}),
        key,
      )
    ).body;
  }

  @Post('lessons/:id/disputes')
  @Idempotent()
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(createDisputeInput)
  @ApiOutput(lessonDisputeOutput, 201)
  async createDispute(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.createDispute(
      actorFrom(r),
      parse(id, raw),
      parse(createDisputeInput, b),
      key,
    );
    res.status(out.status);
    return out.body;
  }

  @Get('lessons/:id/dispute')
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiOutput(lessonDisputeOutput)
  getForLesson(@Req() r: AuthRequest, @Param('id') raw: string) {
    return this.service.getForLesson(actorFrom(r), parse(id, raw));
  }

  @Get('admin/lesson-disputes')
  @ApiQueryInput(disputeListQuery)
  @ApiOutput(pageOf(lessonDisputeOutput))
  listAdmin(@Req() r: AuthRequest, @Query() q: unknown) {
    return this.service.listAdmin(actorFrom(r), parse(disputeListQuery, q));
  }

  @Post('admin/lesson-disputes/:id/resolve')
  @Idempotent()
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(resolveDisputeInput)
  @ApiOutput(lessonDisputeResolveOutput)
  async resolve(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.resolve(actorFrom(r), parse(id, raw), parse(resolveDisputeInput, b), key)
    ).body;
  }
}
