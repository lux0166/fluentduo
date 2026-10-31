import { Controller, Get, Inject, Param, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiOutput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { LearningReviewService } from '../application/learning-review.service';
import { learningReviewOutput } from './learning-review.contract';

@ApiTags('Learning review')
@ApiCookieAuth()
@Controller('enrollments/:id/learning-review')
export class LearningReviewController {
  constructor(@Inject(LearningReviewService) private readonly review: LearningReviewService) {}
  @Get()
  @ApiOutput(learningReviewOutput)
  get(@Req() req: AuthRequest, @Param('id') raw: string) {
    return this.review.get(actorFrom(req), parse(id, raw));
  }
}
