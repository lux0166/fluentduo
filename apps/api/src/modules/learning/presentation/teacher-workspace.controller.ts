import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiOutput, ApiQueryInput, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { TeacherDashboardService } from '../application/teacher-dashboard.service';
import {
  adminPayrollSummaryOutput,
  gradingQueueOutput,
  gradingQueueQuery,
  teacherRosterOutput,
  teachingSummaryOutput,
  teachingSummaryQuery,
} from './teacher-dashboard.contract';

@ApiCookieAuth()
@ApiTags('Teacher workspace')
@Controller('teacher')
export class TeacherWorkspaceController {
  constructor(
    @Inject(TeacherDashboardService) private readonly dashboard: TeacherDashboardService,
  ) {}

  @Get('roster')
  @ApiOperation({
    description:
      'Zero-N+1 mentored enrollment radar with credit units, lesson cadence, overdue/pending assignments, due reassessments, and active-only risk flags.',
  })
  @ApiOutput(teacherRosterOutput)
  roster(@Req() req: AuthRequest) {
    return this.dashboard.roster(actorFrom(req));
  }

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

  @Get('grading-queue')
  @ApiOperation({
    description:
      'FIFO grading queue of pending unreviewed submissions owned by the authenticated teacher, ordered oldest-first.',
  })
  @ApiQueryInput(gradingQueueQuery)
  @ApiOutput(gradingQueueOutput)
  gradingQueue(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.dashboard.gradingQueue(actorFrom(req), parse(gradingQueueQuery, query));
  }
}

@ApiCookieAuth()
@ApiTags('Admin billing')
@Controller('admin/payroll')
export class AdminPayrollController {
  constructor(
    @Inject(TeacherDashboardService) private readonly dashboard: TeacherDashboardService,
  ) {}

  @Get('teaching-summary')
  @ApiOperation({
    description:
      'Monthly Vietnam-time teaching hours, configured hourly rate, and estimated payout across active teachers.',
  })
  @ApiQueryInput(teachingSummaryQuery)
  @ApiOutput(adminPayrollSummaryOutput)
  teachingSummary(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.dashboard.adminPayrollSummary(actorFrom(req), parse(teachingSummaryQuery, query));
  }
}
