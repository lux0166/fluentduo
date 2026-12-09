import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import { actorFrom, type AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import { parseAudioAttemptRequest } from '../ai/infrastructure/audio-upload';
import {
  assessmentAudioQuery,
  assessmentInput,
  assessmentOutput,
  assessmentReadQuery,
} from './assessment.schemas';
import { FirstConversationAssessmentService } from './assessment.service';

@ApiTags('first-conversation')
@ApiCookieAuth()
@Controller()
export class FirstConversationAssessmentController {
  constructor(
    @Inject(FirstConversationAssessmentService)
    private readonly assessments: FirstConversationAssessmentService,
  ) {}

  @Get('student/first-conversation/assessment')
  @Header('Cache-Control', 'no-store')
  @ApiQueryInput(assessmentReadQuery)
  @ApiOutput(assessmentOutput)
  get(@Req() request: AuthRequest, @Query() query: unknown) {
    const parsed = parse(assessmentReadQuery, query ?? {});
    return this.assessments.get(actorFrom(request), parsed.enrollment_id);
  }

  @Get('enrollments/:id/placement-assessment')
  @Header('Cache-Control', 'no-store')
  @ApiOutput(assessmentOutput)
  getForEnrollment(@Req() request: AuthRequest, @Param('id') enrollmentId: string) {
    return this.assessments.get(actorFrom(request), parse(id, enrollmentId));
  }

  @Patch('student/first-conversation/assessment')
  @Header('Cache-Control', 'no-store')
  @HttpCode(204)
  @Idempotent()
  @ApiInput(assessmentInput)
  @ApiNoContentResponse({ description: 'Assessment progress updated' })
  update(@Req() request: AuthRequest, @Body() body: unknown) {
    return this.assessments.update(
      actorFrom(request),
      parse(assessmentInput, body),
      request.get('idempotency-key'),
    );
  }

  @Post('student/first-conversation/assessment/speaking')
  @Header('Cache-Control', 'no-store')
  @HttpCode(204)
  @Idempotent()
  @ApiQueryInput(assessmentAudioQuery)
  @ApiOperation({
    requestBody: {
      required: true,
      content: {
        'multipart/form-data': {
          schema: {
            type: 'object',
            required: ['audio'],
            properties: { audio: { type: 'string', format: 'binary' } },
            additionalProperties: false,
          },
          encoding: { audio: { contentType: 'audio/wav' } },
        },
      },
    },
  })
  @ApiNoContentResponse({ description: 'Speaking sample queued' })
  async upload(
    @Req() request: AuthRequest,
    @Query() query: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorFrom(request);
    const { version } = parse(assessmentAudioQuery, query);
    const key = request.get('idempotency-key');
    const capability = await this.assessments.authorizeAudio(actor, version, key);
    const audio = await parseAudioAttemptRequest(request, response, capability.readMaxBytes, {
      maxFields: 0,
    });
    await this.assessments.upload(actor, version, key, audio, capability);
  }
}
