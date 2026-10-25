import { Body, Controller, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { QualityService } from '../application/quality.service';
import { feedbackInput, feedbackOutput, qualityOutput, qualityQuery } from './quality.contract';
@ApiCookieAuth()
@ApiTags('Teaching quality')
@Controller()
export class QualityController {
  constructor(@Inject(QualityService) private readonly quality: QualityService) {}
  @Post('lessons/:id/feedback')
  @ApiInput(feedbackInput)
  @ApiOutput(feedbackOutput, 201)
  submit(@Req() req: AuthRequest, @Param('id') lessonId: string, @Body() body: unknown) {
    return this.quality.submit(actorFrom(req), parse(id, lessonId), parse(feedbackInput, body));
  }
  @Get('lessons/:id/feedback')
  @ApiOutput(feedbackOutput)
  feedback(@Req() req: AuthRequest, @Param('id') lessonId: string) {
    return this.quality.getFeedback(actorFrom(req), parse(id, lessonId));
  }
  @Get('reports/teaching-quality')
  @ApiQueryInput(qualityQuery)
  @ApiOutput(qualityOutput)
  report(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.quality.report(actorFrom(req), parse(qualityQuery, query));
  }
}
