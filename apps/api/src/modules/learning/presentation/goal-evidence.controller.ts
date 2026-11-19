import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, pageInput, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { Idempotent } from '../../../shared/http/idempotent.decorator';
import { GoalEvidenceService } from '../application/goal-evidence.service';
import {
  evidenceInput,
  evidenceOutput,
  evidencePage,
  goalLinksInput,
  goalLinksOutput,
} from './goal-evidence.contract';

@ApiTags('Learning goal evidence')
@ApiCookieAuth()
@Controller()
export class GoalEvidenceController {
  constructor(@Inject(GoalEvidenceService) private readonly goals: GoalEvidenceService) {}
  @Get('lessons/:id/learning-goals')
  @ApiOutput(goalLinksOutput)
  lessonGoals(@Req() req: AuthRequest, @Param('id') activityId: string) {
    return this.goals.getLinks(actorFrom(req), 'lesson', parse(id, activityId));
  }
  @Put('lessons/:id/learning-goals')
  @ApiInput(goalLinksInput)
  @ApiOutput(goalLinksOutput)
  putLesson(@Req() req: AuthRequest, @Param('id') activityId: string, @Body() body: unknown) {
    return this.goals.putLinks(
      actorFrom(req),
      'lesson',
      parse(id, activityId),
      parse(goalLinksInput, body),
    );
  }
  @Get('assignments/:id/learning-goals')
  @ApiOutput(goalLinksOutput)
  assignmentGoals(@Req() req: AuthRequest, @Param('id') activityId: string) {
    return this.goals.getLinks(actorFrom(req), 'assignment', parse(id, activityId));
  }
  @Put('assignments/:id/learning-goals')
  @ApiInput(goalLinksInput)
  @ApiOutput(goalLinksOutput)
  putAssignment(@Req() req: AuthRequest, @Param('id') activityId: string, @Body() body: unknown) {
    return this.goals.putLinks(
      actorFrom(req),
      'assignment',
      parse(id, activityId),
      parse(goalLinksInput, body),
    );
  }
  @Get('learning-plan-items/:itemId/evidence')
  @ApiQueryInput(pageInput)
  @ApiOutput(evidencePage)
  evidence(@Req() req: AuthRequest, @Param('itemId') itemId: string, @Query() query: unknown) {
    const input = parse(pageInput, query);
    return this.goals.list(actorFrom(req), parse(id, itemId), input.limit, input.cursor);
  }
  @Post('learning-plan-items/:itemId/evidence')
  @ApiInput(evidenceInput)
  @ApiOutput(evidenceOutput, 201)
  @Idempotent()
  async record(
    @Req() req: AuthRequest,
    @Param('itemId') itemId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.goals.record(
      actorFrom(req),
      parse(id, itemId),
      parse(evidenceInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }
}
