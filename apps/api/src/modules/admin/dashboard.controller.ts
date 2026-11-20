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
      'Admin-only snapshot. from/to are inclusive Vietnam calendar dates, at most 90 days. Receipts sum confirmed payments by confirmed_at and refunds sum paid refund requests by paid_at within [from_instant, to_exclusive). Other counts reflect as_of. pending_refunds includes requests awaiting approval, payout, or payout reconciliation. bank_exceptions counts bank events needing review. Today excludes cancelled lessons. Overdue means scheduled with end before as_of. Low credits means active enrollment with at most two available units, including zero. Active student/teacher counts refer to active accounts by role.',
  })
  @ApiQueryInput(dashboardQuery)
  @ApiOutput(dashboardOutput)
  overview(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.dashboard.overview(actorFrom(req), parse(dashboardQuery, query));
  }
}
