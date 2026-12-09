import { Body, Controller, Get, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { pageOf } from '../../../bootstrap/output-schemas';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { PublicRoute } from '../../../shared/authorization/route-metadata';
import { QualityService } from '../application/quality.service';
import {
  feedbackInput,
  feedbackOutput,
  publicTeacherReviewsOutput,
  publicTeacherReviewsQuery,
  qualityFeedbackInboxItem,
  qualityFeedbackInboxQuery,
  qualityOutput,
  qualityOverviewOutput,
  qualityOverviewQuery,
  qualityPulseOutput,
  qualityQuery,
} from './quality.contract';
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
  @ApiOperation({
    description:
      'Admins can request custom ranges up to 90 days. Teachers can request their own UTC calendar month more than 30 days after it ends. Feedback statistics are hidden from teachers until the finalized month has feedback from at least three distinct students.',
  })
  @ApiQueryInput(qualityQuery)
  @ApiOutput(qualityOutput)
  report(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.quality.report(actorFrom(req), parse(qualityQuery, query));
  }
  @Get('reports/teaching-quality/overview')
  @ApiOperation({
    description: 'Admin multi-teacher quality comparison across all active teachers.',
  })
  @ApiQueryInput(qualityOverviewQuery)
  @ApiOutput(qualityOverviewOutput)
  overview(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.quality.overview(actorFrom(req), parse(qualityOverviewQuery, query));
  }
  @Get('reports/teaching-quality/feedback')
  @ApiOperation({
    description: 'Admin-only paginated lesson feedback inbox with rating and date filters.',
  })
  @ApiQueryInput(qualityFeedbackInboxQuery)
  @ApiOutput(pageOf(qualityFeedbackInboxItem))
  feedbackInbox(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.quality.feedbackInbox(actorFrom(req), parse(qualityFeedbackInboxQuery, query));
  }
  @Get('teacher/quality-pulse')
  @ApiOperation({
    description:
      'Teacher rolling 30-day anonymized quality pulse. Returns null averages until at least 5 feedbacks from at least 3 distinct students are collected.',
  })
  @ApiOutput(qualityPulseOutput)
  qualityPulse(@Req() req: AuthRequest) {
    return this.quality.qualityPulse(actorFrom(req));
  }

  @PublicRoute()
  @Get('public/teachers/:id/reviews')
  @ApiOperation({
    description:
      'Public paginated verified student reviews for an approved, publicly listed teacher.',
  })
  @ApiQueryInput(publicTeacherReviewsQuery)
  @ApiOutput(publicTeacherReviewsOutput)
  publicTeacherReviews(@Param('id') teacherId: string, @Query() query: unknown) {
    return this.quality.publicTeacherReviews(
      parse(id, teacherId),
      parse(publicTeacherReviewsQuery, query),
    );
  }
}
