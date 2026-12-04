import { Body, Controller, Get, Inject, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, ApiQueryInput, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import {
  placementTestOutput,
  placementTestQuery,
  placementTestSubmitInput,
  placementTestSubmitOutput,
} from './placement-test.dto';
import { PlacementTestService } from './placement-test.service';

@ApiTags('Exams')
@ApiCookieAuth()
@Controller('exams/placement-test')
export class PlacementTestController {
  constructor(@Inject(PlacementTestService) private readonly placement: PlacementTestService) {}

  @Get()
  @ApiQueryInput(placementTestQuery)
  @ApiOutput(placementTestOutput)
  getTest(@Query() query: unknown) {
    const parsed = parse(placementTestQuery, query);
    return this.placement.getTest(parsed.track);
  }

  @Post('submit')
  @ApiInput(placementTestSubmitInput)
  @ApiOutput(placementTestSubmitOutput)
  submitTest(@Req() req: AuthRequest, @Body() body: unknown) {
    const parsed = parse(placementTestSubmitInput, body);
    return this.placement.submitTest(actorFrom(req), parsed);
  }
}
