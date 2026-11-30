import { Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiOutput, ApiQueryInput, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { RubricsService } from '../application/rubrics.service';
import { rubricOutput, rubricQuery, rubricsListOutput } from './rubric.contract';

@ApiTags('Rubrics')
@ApiCookieAuth()
@Controller('rubrics')
export class RubricsController {
  constructor(@Inject(RubricsService) private readonly rubrics: RubricsService) {}

  @Get()
  @ApiQueryInput(rubricQuery)
  @ApiOutput(rubricsListOutput)
  list(@Query() query: unknown) {
    return this.rubrics.list(parse(rubricQuery, query).include_inactive);
  }

  @Post(':version/approve')
  @HttpCode(200)
  @ApiOperation({
    description:
      'Approve a pending_specialist_review rubric version after specialist verification.',
  })
  @ApiOutput(rubricOutput)
  approve(@Req() req: AuthRequest, @Param('version') version: string) {
    return this.rubrics.approve(actorFrom(req), version);
  }
}
