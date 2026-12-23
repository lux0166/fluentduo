import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { ApiInput, ApiOutput, id, parse } from '../../../bootstrap/input';
import { actorFrom, type AuthRequest } from '../../../shared/authorization/actor';
import { Idempotent } from '../../../shared/http/idempotent.decorator';
import {
  activateSnapshotInput,
  activateSnapshotOutput,
  assessmentFeedbackInput,
  assessmentFeedbackOutput,
  assessmentRagViewOutput,
  reviewExampleInput,
  reviewExampleOutput,
  revokeSourceInput,
  revokeSourceOutput,
} from './api.schemas';
import { AssessmentRagFeedbackService } from './feedback.service';

@ApiTags('first-conversation')
@ApiCookieAuth()
@Controller()
export class AssessmentRagController {
  constructor(
    @Inject(AssessmentRagFeedbackService)
    private readonly service: AssessmentRagFeedbackService,
  ) {}

  @Get('lessons/:id/assessment-rag')
  @Header('Cache-Control', 'no-store')
  @ApiOutput(assessmentRagViewOutput)
  getLessonRag(@Req() req: AuthRequest, @Param('id') lesson: string) {
    return this.service.getLessonRag(actorFrom(req), parse(id, lesson));
  }

  @Post('lessons/:id/assessment-feedback')
  @Header('Cache-Control', 'no-store')
  @HttpCode(201)
  @Idempotent()
  @ApiInput(assessmentFeedbackInput)
  @ApiOutput(assessmentFeedbackOutput)
  recordFeedback(@Req() req: AuthRequest, @Param('id') lesson: string, @Body() body: unknown) {
    return this.service.recordFeedback(
      actorFrom(req),
      parse(id, lesson),
      parse(assessmentFeedbackInput, body),
      req.get('idempotency-key'),
    );
  }

  @Post('assessment-rag/examples/:id/review')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Idempotent()
  @ApiInput(reviewExampleInput)
  @ApiOutput(reviewExampleOutput)
  reviewExample(@Req() req: AuthRequest, @Param('id') reviewId: string, @Body() body: unknown) {
    return this.service.reviewExample(
      actorFrom(req),
      parse(id, reviewId),
      parse(reviewExampleInput, body),
      req.get('idempotency-key'),
    );
  }

  @Post('assessment-rag/snapshots/:id/activate')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Idempotent()
  @ApiInput(activateSnapshotInput)
  @ApiOutput(activateSnapshotOutput)
  activateSnapshot(
    @Req() req: AuthRequest,
    @Param('id') snapshotId: string,
    @Body() body: unknown,
  ) {
    return this.service.activateSnapshot(
      actorFrom(req),
      parse(id, snapshotId),
      parse(activateSnapshotInput, body),
      req.get('idempotency-key'),
    );
  }

  @Post('assessment-rag/sources/:id/revoke')
  @Header('Cache-Control', 'no-store')
  @HttpCode(200)
  @Idempotent()
  @ApiInput(revokeSourceInput)
  @ApiOutput(revokeSourceOutput)
  revokeSource(@Req() req: AuthRequest, @Param('id') sourceId: string, @Body() body: unknown) {
    return this.service.revokeSource(
      actorFrom(req),
      parse(id, sourceId),
      parse(revokeSourceInput, body),
      req.get('idempotency-key'),
    );
  }
}
