import {
  Body,
  Controller,
  Get,
  Put,
  Post,
  Param,
  Query,
  Req,
  Res,
  Headers,
  Inject,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags, ApiHeader } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { actorFrom } from '../../../shared/authorization/actor';
import { LearningPathService } from './path.service';
import { PathRecommendationsService } from './path-recommendations.service';
import {
  criterionInput,
  observationInput,
  decisionInput,
  confirmationInput,
  emptyInput,
  workspaceOutput,
  criteriaOutput,
  resultId,
  recommendationList,
  recommendationOutput,
  decisionOutput,
} from './path.contract';
const selectionQuery = z.object({ plan_id: id.optional() }).strict();
@ApiTags('Learning path')
@ApiCookieAuth()
@Controller()
export class LearningPathController {
  constructor(
    @Inject(LearningPathService) private readonly path: LearningPathService,
    @Inject(PathRecommendationsService)
    private readonly recommendations: PathRecommendationsService,
  ) {}
  @Get('enrollments/:id/learning-workspace')
  @ApiOutput(workspaceOutput)
  workspace(@Req() r: AuthRequest, @Param('id') raw: string) {
    return this.path.workspace(actorFrom(r), parse(id, raw));
  }
  @Get('enrollments/:id/goal-evidence')
  @ApiQueryInput(selectionQuery)
  @ApiOutput(workspaceOutput)
  evidence(@Req() r: AuthRequest, @Param('id') raw: string, @Query() q: unknown) {
    return this.path.workspace(actorFrom(r), parse(id, raw), parse(selectionQuery, q).plan_id);
  }
  @Get('learning-plans/:id/criteria')
  @ApiOutput(criteriaOutput)
  criteria(@Req() r: AuthRequest, @Param('id') raw: string) {
    return this.path.getCriteria(actorFrom(r), parse(id, raw));
  }
  @Put('learning-plans/:id/criteria')
  @ApiInput(criterionInput)
  @ApiOutput(criteriaOutput)
  put(@Req() r: AuthRequest, @Param('id') raw: string, @Body() b: unknown) {
    return this.path.setCriteria(actorFrom(r), parse(id, raw), parse(criterionInput, b));
  }
  @Post('enrollments/:id/criterion-observations')
  @ApiInput(observationInput)
  @ApiOutput(resultId, 201)
  observe(@Req() r: AuthRequest, @Param('id') raw: string, @Body() b: unknown) {
    return this.path.observe(actorFrom(r), parse(id, raw), parse(observationInput, b));
  }
  @Post('enrollments/:id/task-recommendations')
  @ApiInput(emptyInput)
  @ApiOutput(recommendationList)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async tasks(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    parse(emptyInput, b);
    const out = await this.recommendations.recommend(actorFrom(r), parse(id, raw), 'task', key);
    res.status(out.status);
    return out.body;
  }
  @Post('enrollments/:id/plan-recommendations')
  @ApiInput(emptyInput)
  @ApiOutput(recommendationOutput, 201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async plans(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    parse(emptyInput, b);
    const out = await this.recommendations.recommend(actorFrom(r), parse(id, raw), 'plan', key);
    res.status(out.status);
    return out.body;
  }
  @Post('learning-recommendations/:id/decisions')
  @ApiInput(decisionInput)
  @ApiOutput(decisionOutput)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async decide(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.recommendations.decide(
      actorFrom(r),
      parse(id, raw),
      parse(decisionInput, b),
      key,
    );
    res.status(out.status);
    return out.body;
  }
  @Post('learning-criteria/:id/confirmations')
  @ApiInput(confirmationInput)
  @ApiOutput(resultId, 201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async confirm(
    @Req() r: AuthRequest,
    @Param('id') raw: string,
    @Body() b: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.path.confirm(
      actorFrom(r),
      parse(id, raw),
      parse(confirmationInput, b),
      key,
    );
    res.status(out.status);
    return out.body;
  }
}
