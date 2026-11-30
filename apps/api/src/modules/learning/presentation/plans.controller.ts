import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { pageOf, planOutput } from '../../../bootstrap/output-schemas';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { Idempotent } from '../../../shared/http/idempotent.decorator';
import { PlansService } from '../application/plans.service';
import { planEdit, planInput, planQuery, publicationInput } from './learning-input';
import { adaptationInput } from './stage-progress.contract';

@ApiTags('Learning plans')
@ApiCookieAuth()
@Controller()
export class PlansController {
  constructor(@Inject(PlansService) private readonly plans: PlansService) {}
  @ApiQueryInput(planQuery)
  @ApiOutput(pageOf(planOutput))
  @Get('enrollments/:id/learning-plans')
  list(@Req() req: AuthRequest, @Param('id') enrollmentId: string, @Query() query: unknown) {
    const input = parse(planQuery, query);
    return this.plans.list(
      actorFrom(req),
      parse(id, enrollmentId),
      input.status,
      input.limit,
      input.cursor,
    );
  }
  @Post('enrollments/:id/learning-plans')
  @ApiInput(planInput)
  @ApiOutput(planOutput, 201)
  create(@Req() req: AuthRequest, @Param('id') enrollmentId: string, @Body() body: unknown) {
    return this.plans.create(actorFrom(req), parse(id, enrollmentId), parse(planInput, body));
  }
  @Post('enrollments/:id/plans/starter-draft')
  @ApiOutput(planOutput, 201)
  createStarterDraft(@Req() req: AuthRequest, @Param('id') enrollmentId: string) {
    return this.plans.createStarterDraft(actorFrom(req), parse(id, enrollmentId));
  }
  @Patch('learning-plans/:id')
  @ApiInput(planEdit)
  @ApiOutput(planOutput)
  edit(@Req() req: AuthRequest, @Param('id') planId: string, @Body() body: unknown) {
    return this.plans.edit(actorFrom(req), parse(id, planId), parse(planEdit, body));
  }
  @Post('learning-plans/:id/publications')
  @ApiInput(publicationInput)
  @Idempotent()
  @ApiOutput(planOutput)
  async publish(
    @Req() req: AuthRequest,
    @Param('id') planId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.plans.publish(
      actorFrom(req),
      parse(id, planId),
      parse(publicationInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }
  @Post('learning-plans/:id/adaptations')
  @ApiInput(adaptationInput)
  @Idempotent()
  @ApiOutput(planOutput, 201)
  async adapt(
    @Req() req: AuthRequest,
    @Param('id') planId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.plans.adapt(
      actorFrom(req),
      parse(id, planId),
      parse(adaptationInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }
}
