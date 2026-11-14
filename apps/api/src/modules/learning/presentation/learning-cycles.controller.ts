import {
  Body,
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiHeader, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, pageInput, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { SubmissionCyclesService } from '../application/submission-cycles.service';
import { ReassessmentService } from '../application/reassessment.service';
import {
  dueCheckpointQuery,
  attemptsPage,
  reviewsPage,
  revisionsPage,
  revisionOutput,
  revisionInput,
  cycleCancellation,
  checkpointInput,
  checkpointCompletion,
  checkpointOutput,
  checkpointsPage,
  dueCheckpointPage,
} from './learning-cycles.contract';

@ApiTags('Learning cycles')
@ApiCookieAuth()
@Controller()
export class LearningCyclesController {
  constructor(
    @Inject(SubmissionCyclesService) private readonly submissions: SubmissionCyclesService,
    @Inject(ReassessmentService) private readonly checkpoints: ReassessmentService,
  ) {}
  @Get('assignments/:id/submission-attempts')
  @ApiQueryInput(pageInput)
  @ApiOutput(attemptsPage)
  attempts(@Req() req: AuthRequest, @Param('id') assignmentId: string, @Query() query: unknown) {
    const p = parse(pageInput, query);
    return this.submissions.attempts(actorFrom(req), parse(id, assignmentId), p.limit, p.cursor);
  }
  @Get('submission-attempts/:id/reviews')
  @ApiQueryInput(pageInput)
  @ApiOutput(reviewsPage)
  reviews(@Req() req: AuthRequest, @Param('id') attemptId: string, @Query() query: unknown) {
    const p = parse(pageInput, query);
    return this.submissions.reviews(actorFrom(req), parse(id, attemptId), p.limit, p.cursor);
  }
  @Get('submissions/:id/revision-requests')
  @ApiQueryInput(pageInput)
  @ApiOutput(revisionsPage)
  revisions(@Req() req: AuthRequest, @Param('id') submissionId: string, @Query() query: unknown) {
    const p = parse(pageInput, query);
    return this.submissions.revisions(actorFrom(req), parse(id, submissionId), p.limit, p.cursor);
  }
  @Post('submissions/:id/revision-requests')
  @ApiInput(revisionInput)
  @ApiOutput(revisionOutput, 201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async request(
    @Req() req: AuthRequest,
    @Param('id') submissionId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.submissions.request(
      actorFrom(req),
      parse(id, submissionId),
      parse(revisionInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }
  @Post('submission-revision-requests/:id/cancellations')
  @ApiInput(cycleCancellation)
  @ApiOutput(revisionOutput)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async cancelRevision(
    @Req() req: AuthRequest,
    @Param('id') requestId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.submissions.cancel(
      actorFrom(req),
      parse(id, requestId),
      parse(cycleCancellation, body).reason,
      key,
    );
    response.status(result.status);
    return result.body;
  }
  @Get('enrollments/:id/reassessment-checkpoints')
  @ApiQueryInput(pageInput)
  @ApiOutput(checkpointsPage)
  listCheckpoints(
    @Req() req: AuthRequest,
    @Param('id') enrollmentId: string,
    @Query() query: unknown,
  ) {
    const p = parse(pageInput, query);
    return this.checkpoints.list(actorFrom(req), parse(id, enrollmentId), p.limit, p.cursor);
  }
  @Post('enrollments/:id/reassessment-checkpoints')
  @ApiInput(checkpointInput)
  @ApiOutput(checkpointOutput, 201)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async createCheckpoint(
    @Req() req: AuthRequest,
    @Param('id') enrollmentId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.checkpoints.create(
      actorFrom(req),
      parse(id, enrollmentId),
      parse(checkpointInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }
  @Get('reassessment-checkpoints')
  @ApiQueryInput(dueCheckpointQuery)
  @ApiOutput(dueCheckpointPage)
  due(@Req() req: AuthRequest, @Query() query: unknown) {
    const p = parse(dueCheckpointQuery, query);
    return this.checkpoints.due(actorFrom(req), p.limit, p.cursor, p.role);
  }
  @Post('reassessment-checkpoints/:id/completions')
  @ApiInput(checkpointCompletion)
  @ApiOutput(checkpointOutput)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async complete(
    @Req() req: AuthRequest,
    @Param('id') checkpointId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.checkpoints.complete(
      actorFrom(req),
      parse(id, checkpointId),
      parse(checkpointCompletion, body).assessment_id,
      key,
    );
    response.status(result.status);
    return result.body;
  }
  @Post('reassessment-checkpoints/:id/cancellations')
  @ApiInput(cycleCancellation)
  @ApiOutput(checkpointOutput)
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  async cancelCheckpoint(
    @Req() req: AuthRequest,
    @Param('id') checkpointId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.checkpoints.cancel(
      actorFrom(req),
      parse(id, checkpointId),
      parse(cycleCancellation, body).reason,
      key,
    );
    response.status(result.status);
    return result.body;
  }
}
