import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { actorFrom } from '../../../shared/authorization/actor';
import { ImprovementService } from './improvement.service';
import {
  startImprovement,
  releaseReassessment,
  concludeImprovement,
  cancelImprovement,
  improvementQuery,
  improvementOutput,
  improvementPage,
  reassessmentCandidates,
} from './improvement.contract';

@ApiTags('Improvement cycles')
@ApiCookieAuth()
@Controller()
export class ImprovementController {
  constructor(@Inject(ImprovementService) private readonly service: ImprovementService) {}
  @Get('enrollments/:id/improvement-cycles')
  @ApiQueryInput(improvementQuery)
  @ApiOutput(improvementPage)
  list(@Req() r: AuthRequest, @Param('id') raw: string, @Query() q: unknown) {
    return this.service.list(actorFrom(r), parse(id, raw), parse(improvementQuery, q));
  }
  @Get('improvement-cycles/:id')
  @ApiOutput(improvementOutput)
  get(@Req() r: AuthRequest, @Param('id') raw: string) {
    return this.service.get(actorFrom(r), parse(id, raw));
  }
  @Get('improvement-cycles/:id/reassessment-candidates')
  @ApiQueryInput(improvementQuery)
  @ApiOutput(reassessmentCandidates)
  candidates(@Req() r: AuthRequest, @Param('id') raw: string, @Query() q: unknown) {
    return this.service.candidates(actorFrom(r), parse(id, raw), parse(improvementQuery, q));
  }
  @Post('enrollments/:id/improvement-cycles')
  @ApiInput(startImprovement)
  @ApiOutput(improvementOutput, 201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async start(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.start(
      actorFrom(r),
      parse(id, raw),
      parse(startImprovement, b),
      key,
    );
    res.status(out.status);
    return out.body;
  }
  @Post('improvement-cycles/:id/reassessments')
  @ApiInput(releaseReassessment)
  @ApiOutput(improvementOutput, 201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async release(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.release(
      actorFrom(r),
      parse(id, raw),
      parse(releaseReassessment, b),
      key,
    );
    res.status(out.status);
    return out.body;
  }
  @Post('improvement-cycles/:id/conclusions')
  @ApiInput(concludeImprovement)
  @ApiOutput(improvementOutput, 201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async conclude(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.conclude(
      actorFrom(r),
      parse(id, raw),
      parse(concludeImprovement, b),
      key,
    );
    res.status(out.status);
    return out.body;
  }
  @Post('improvement-cycles/:id/cancellations')
  @ApiInput(cancelImprovement)
  @ApiOutput(improvementOutput, 201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async cancel(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.cancel(
      actorFrom(r),
      parse(id, raw),
      parse(cancelImprovement, b),
      key,
    );
    res.status(out.status);
    return out.body;
  }
}
