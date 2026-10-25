import { Controller, Get, Inject, Param, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { learningHistoryOutput, learningHistoryQuery } from './learning-history.contract';
import { LearningHistoryService } from './learning-history.service';

@ApiTags('Learning history')
@ApiCookieAuth()
@Controller('enrollments/:id/learning-history')
export class LearningHistoryController {
  constructor(@Inject(LearningHistoryService) private readonly history: LearningHistoryService) {}
  @ApiQueryInput(learningHistoryQuery)
  @ApiOutput(learningHistoryOutput)
  @Get()
  list(@Req() req: AuthRequest, @Param('id') enrollmentId: string, @Query() query: unknown) {
    return this.history.list(
      actorFrom(req),
      parse(id, enrollmentId),
      parse(learningHistoryQuery, query),
    );
  }
}
