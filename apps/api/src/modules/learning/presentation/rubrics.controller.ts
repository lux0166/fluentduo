import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiOutput, ApiQueryInput, parse } from '../../../bootstrap/input';
import { RubricsService } from '../application/rubrics.service';
import { rubricQuery, rubricsListOutput } from './rubric.contract';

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
}
