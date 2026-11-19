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
import { assessmentOutput, pageOf } from '../../../bootstrap/output-schemas';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { Idempotent } from '../../../shared/http/idempotent.decorator';
import { AssessmentsService } from '../application/assessments.service';
import {
  assessmentEdit,
  assessmentInput,
  correctionInput,
  enrollmentQuery,
  publicationInput,
} from './learning-input';

@ApiTags('Assessments')
@ApiCookieAuth()
@Controller('assessments')
export class AssessmentsController {
  constructor(@Inject(AssessmentsService) private readonly assessments: AssessmentsService) {}
  @ApiQueryInput(enrollmentQuery)
  @ApiOutput(pageOf(assessmentOutput))
  @Get()
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    const input = parse(enrollmentQuery, query);
    return this.assessments.list(actorFrom(req), input.enrollment_id, input.limit, input.cursor);
  }
  @ApiOutput(assessmentOutput)
  @Get(':id')
  get(@Req() req: AuthRequest, @Param('id') assessmentId: string) {
    return this.assessments.get(actorFrom(req), parse(id, assessmentId));
  }
  @Post()
  @ApiInput(assessmentInput)
  @ApiOutput(assessmentOutput, 201)
  create(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.assessments.create(actorFrom(req), parse(assessmentInput, body));
  }
  @Patch(':id')
  @ApiInput(assessmentEdit)
  @ApiOutput(assessmentOutput)
  edit(@Req() req: AuthRequest, @Param('id') assessmentId: string, @Body() body: unknown) {
    return this.assessments.edit(
      actorFrom(req),
      parse(id, assessmentId),
      parse(assessmentEdit, body),
    );
  }
  @Post(':id/publications')
  @ApiInput(publicationInput)
  @Idempotent()
  @ApiOutput(assessmentOutput)
  async publish(
    @Req() req: AuthRequest,
    @Param('id') assessmentId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.assessments.publish(
      actorFrom(req),
      parse(id, assessmentId),
      parse(publicationInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }
  @Post(':id/corrections')
  @ApiInput(correctionInput)
  @ApiOutput(assessmentOutput, 201)
  correct(@Req() req: AuthRequest, @Param('id') assessmentId: string, @Body() body: unknown) {
    return this.assessments.correct(
      actorFrom(req),
      parse(id, assessmentId),
      parse(correctionInput, body),
    );
  }
}
