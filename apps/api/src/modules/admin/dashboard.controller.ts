import { Controller, Get, Inject, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiOutput, ApiQueryInput, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { DashboardService } from './dashboard.service';
import { dashboardOutput, dashboardQuery } from './dashboard.contract';
@ApiCookieAuth()
@ApiTags('Admin dashboard')
@Controller('admin/dashboard')
export class DashboardController {
  constructor(@Inject(DashboardService) private readonly dashboard: DashboardService) {}
  @Get()
  @ApiOperation({
    description:
      'Admin-only snapshot. from/to are inclusive Vietnam calendar dates, at most 90 days. Only confirmed payments whose confirmation time falls in the half-open period count as cash receipts. Other counts and bounded oldest-first queues reflect as_of, independent of receipt period. Today excludes cancelled lessons; overdue means scheduled with end before as_of. Low credits means active enrollment with at most two available units, including zero. Active student/teacher counts refer to active accounts by role, not distinct enrolled learners.',
  })
  @ApiQueryInput(dashboardQuery)
  @ApiOutput(dashboardOutput)
  overview(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.dashboard.overview(actorFrom(req), parse(dashboardQuery, query));
  }
}
