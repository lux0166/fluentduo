import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiOutput, ApiQueryInput, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { TeacherDashboardService } from '../application/teacher-dashboard.service';
import { teachingSummaryOutput, teachingSummaryQuery } from './teacher-dashboard.contract';

@ApiCookieAuth()
@ApiTags('Teacher workspace')
@Controller('teacher')
export class TeacherWorkspaceController {
  constructor(
    @Inject(TeacherDashboardService) private readonly dashboard: TeacherDashboardService,
  ) {}

  @Get('teaching-summary')
  @ApiOperation({
    description:
      'Operational Vietnam-time (Asia/Ho_Chi_Minh) monthly teaching summary from lesson details and lesson notes.',
  })
  @ApiQueryInput(teachingSummaryQuery)
  @ApiOutput(teachingSummaryOutput)
  teachingSummary(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.dashboard.teachingSummary(actorFrom(req), parse(teachingSummaryQuery, query));
  }
}
