import { Body, Controller, Get, Inject, Param, Put, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { StageProgressService } from '../application/stage-progress.service';
import {
  stageProgressInput,
  stageProgressOutput,
  stageSummaryOutput,
} from './stage-progress.contract';
@ApiTags('Learning stage progress')
@ApiCookieAuth()
@Controller('learning-plans/:id/stage-progress')
export class StageProgressController {
  constructor(@Inject(StageProgressService) private readonly stages: StageProgressService) {}
  @Get()
  @ApiOutput(stageSummaryOutput)
  get(@Req() req: AuthRequest, @Param('id') planId: string) {
    return this.stages.get(actorFrom(req), parse(id, planId));
  }
  @Put(':itemId')
  @ApiInput(stageProgressInput)
  @ApiOutput(stageProgressOutput)
  put(
    @Req() req: AuthRequest,
    @Param('id') planId: string,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
  ) {
    return this.stages.put(
      actorFrom(req),
      parse(id, planId),
      parse(id, itemId),
      parse(stageProgressInput, body),
    );
  }
}
