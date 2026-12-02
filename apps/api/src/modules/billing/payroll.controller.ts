import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { pageOf } from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import {
  payrollItemAdjustmentInput,
  payrollItemOutput,
  payrollItemSettleInput,
  payrollRunApproveInput,
  payrollRunCreateInput,
  payrollRunDetailOutput,
  payrollRunOutput,
  payrollRunQuery,
  teacherPayslipDetailOutput,
  teacherPayslipListOutput,
} from './billing.dto';
import { PayrollService } from './payroll.service';

@ApiTags('Billing')
@ApiCookieAuth()
@Controller()
export class PayrollController {
  constructor(@Inject(PayrollService) private readonly service: PayrollService) {}

  @Post('admin/payroll/runs')
  @Idempotent()
  @ApiInput(payrollRunCreateInput)
  @ApiOutput(payrollRunDetailOutput, 201)
  async createOrRecalculateRun(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.service.createOrRecalculateRun(
      actorFrom(req),
      parse(payrollRunCreateInput, body),
      key,
    );
    res.status(out.status);
    return out.body;
  }

  @Get('admin/payroll/runs')
  @ApiQueryInput(payrollRunQuery)
  @ApiOutput(pageOf(payrollRunOutput))
  listRuns(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.service.listRuns(actorFrom(req), parse(payrollRunQuery, query));
  }

  @Get('admin/payroll/runs/:id')
  @ApiOutput(payrollRunDetailOutput)
  getRunDetail(@Req() req: AuthRequest, @Param('id') rawId: string) {
    return this.service.getRunDetail(actorFrom(req), parse(id, rawId));
  }

  @Patch('admin/payroll/items/:itemId')
  @ApiInput(payrollItemAdjustmentInput)
  @ApiOutput(payrollItemOutput)
  adjustItem(@Req() req: AuthRequest, @Param('itemId') rawItemId: string, @Body() body: unknown) {
    return this.service.adjustItem(
      actorFrom(req),
      parse(id, rawItemId),
      parse(payrollItemAdjustmentInput, body),
    );
  }

  @Post('admin/payroll/runs/:id/approve')
  @Idempotent()
  @HttpCode(200)
  @ApiInput(payrollRunApproveInput)
  @ApiOutput(payrollRunDetailOutput)
  async approveRun(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    const parsedBody = parse(payrollRunApproveInput, body ?? {});
    return (await this.service.approveRun(actorFrom(req), parse(id, rawId), parsedBody, key)).body;
  }

  @Post('admin/payroll/items/:itemId/settle')
  @Idempotent()
  @HttpCode(200)
  @ApiInput(payrollItemSettleInput)
  @ApiOutput(payrollItemOutput)
  async settleItem(
    @Req() req: AuthRequest,
    @Param('itemId') rawItemId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
  ) {
    return (
      await this.service.settleItem(
        actorFrom(req),
        parse(id, rawItemId),
        parse(payrollItemSettleInput, body),
        key,
      )
    ).body;
  }

  @Get('admin/payroll/runs/:id/export.csv')
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @ApiProduces('text/csv')
  @ApiResponse({
    status: 200,
    description: 'Payroll run CSV export',
    content: { 'text/csv': { schema: { type: 'string' } } },
  })
  async exportRunCsv(
    @Req() req: AuthRequest,
    @Param('id') rawId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const exported = await this.service.exportRunCsv(actorFrom(req), parse(id, rawId));
    res.setHeader('Content-Disposition', `attachment; filename="${exported.filename}"`);
    return exported.body;
  }

  @Get('teacher/payslips')
  @ApiOutput(teacherPayslipListOutput)
  listTeacherPayslips(@Req() req: AuthRequest) {
    return this.service.listTeacherPayslips(actorFrom(req));
  }

  @Get('teacher/payslips/:runId')
  @ApiOutput(teacherPayslipDetailOutput)
  getTeacherPayslipDetail(@Req() req: AuthRequest, @Param('runId') rawRunId: string) {
    return this.service.getTeacherPayslipDetail(actorFrom(req), parse(id, rawRunId));
  }
}
