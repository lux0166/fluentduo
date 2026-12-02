import { Controller, Get, Header, Inject, Query, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiOutput, ApiQueryInput, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import {
  analyticsExportQuery,
  analyticsPeriodQuery,
  financialSummaryOutput,
  operationsAnalyticsOutput,
} from './financial-analytics.contract';
import { FinancialAnalyticsService } from './financial-analytics.service';

@ApiCookieAuth()
@ApiTags('Admin analytics')
@Controller('admin/analytics')
export class FinancialAnalyticsController {
  constructor(
    @Inject(FinancialAnalyticsService) private readonly analytics: FinancialAnalyticsService,
  ) {}

  @Get('financial-summary')
  @ApiOperation({
    description:
      'Admin financial BI summary: exact deferred vs recognized vs refunded reconciliation from payment_credit_lots.amount_vnd, gross margin vs teacher payroll, and monthly series.',
  })
  @ApiQueryInput(analyticsPeriodQuery)
  @ApiOutput(financialSummaryOutput)
  financialSummary(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.analytics.financialSummary(actorFrom(req), parse(analyticsPeriodQuery, query));
  }

  @Get('operations')
  @ApiOperation({
    description:
      'Admin operational BI summary: teacher slot utilization and learner renewal retention cohorts.',
  })
  @ApiQueryInput(analyticsPeriodQuery)
  @ApiOutput(operationsAnalyticsOutput)
  operations(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.analytics.operations(actorFrom(req), parse(analyticsPeriodQuery, query));
  }

  @Get('export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiProduces('text/csv')
  @ApiQueryInput(analyticsExportQuery)
  @ApiResponse({
    status: 200,
    description: 'Accounting / audit CSV export (RFC 4180 + formula-injection safe)',
    content: { 'text/csv': { schema: { type: 'string' } } },
  })
  async exportCsv(
    @Req() req: AuthRequest,
    @Query() query: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const exported = await this.analytics.exportCsv(
      actorFrom(req),
      parse(analyticsExportQuery, query),
    );
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    return exported.body;
  }
}
