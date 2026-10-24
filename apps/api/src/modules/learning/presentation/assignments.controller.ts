import {
  Body,
  Controller,
  Get,
  HttpCode,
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
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { assignmentOutput, pageOf, submissionOutput } from '../../../bootstrap/output-schemas';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { AssignmentsService } from '../application/assignments.service';
import { assignmentInput, enrollmentQuery, reviewInput, submissionInput } from './learning-input';

@ApiTags('Assignments')
@ApiCookieAuth()
@Controller()
export class AssignmentsController {
  constructor(@Inject(AssignmentsService) private readonly assignments: AssignmentsService) {}
  @Post('assignments')
  @ApiInput(assignmentInput)
  @ApiOutput(assignmentOutput, 201)
  create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.assignments.create(actorFrom(req), parse(assignmentInput, body));
  }
  @ApiOutput(pageOf(assignmentOutput))
  @ApiQueryInput(enrollmentQuery)
  @Get('assignments')
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    const input = parse(enrollmentQuery, query);
    return this.assignments.list(actorFrom(req), input.enrollment_id, input.limit, input.cursor);
  }
  @ApiOutput(assignmentOutput)
  @Get('assignments/:id')
  get(@Req() req: AuthRequest, @Param('id') assignmentId: string) {
    return this.assignments.get(actorFrom(req), parse(id, assignmentId));
  }
  @ApiOutput(submissionOutput)
  @Get('assignments/:id/submission')
  submission(@Req() req: AuthRequest, @Param('id') assignmentId: string) {
    return this.assignments.submission(actorFrom(req), parse(id, assignmentId));
  }
  @Put('assignments/:id/submission')
  @ApiInput(submissionInput)
  @ApiOutput(submissionOutput)
  @ApiOutput(submissionOutput, 201)
  async submit(
    @Req() req: AuthRequest,
    @Param('id') assignmentId: string,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.assignments.submit(
      actorFrom(req),
      parse(id, assignmentId),
      parse(submissionInput, body),
    );
    response.status(result.status);
    return result.body;
  }
  @Post('submissions/:id/reviews')
  @HttpCode(200)
  @ApiInput(reviewInput)
  @ApiOutput(submissionOutput)
  review(@Req() req: AuthRequest, @Param('id') submissionId: string, @Body() body: unknown) {
    return this.assignments.review(
      actorFrom(req),
      parse(id, submissionId),
      parse(reviewInput, body),
    );
  }
}
