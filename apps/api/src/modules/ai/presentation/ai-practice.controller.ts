import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Inject,
  Optional,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import {
  ApiBody,
  ApiConsumes,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { AppConfig } from '../../../shared/config/app-config';
import { AppError } from '../../../shared/errors/app-error';
import { Idempotent } from '../../../shared/http/idempotent.decorator';
import {
  coachAskInput,
  coachAskOutput,
  coachMessageListOutput,
  coachThreadListOutput,
  coachThreadOutput,
  coachThreadsQuery,
  createCoachThreadInput,
  createPracticeAttemptInput,
  createPracticeSessionInput,
  createReviewCardInput,
  dictionaryBatchLookupInput,
  dictionaryBatchLookupOutput,
  dictionaryLookupOutput,
  dictionaryLookupQuery,
  listeningAudioSynthesisOutput,
  listPracticeSessionsQuery,
  listReviewCardsQuery,
  patchReviewCardInput,
  practiceAttemptSubmitOutput,
  practiceRecommendationsOutput,
  practiceRecommendationsQuery,
  practiceSessionListOutput,
  practiceSessionOutput,
  reviewCardDecisionInput,
  reviewCardDecisionOutput,
  reviewCardListOutput,
  reviewCardMutationOutput,
  sentenceDrillsOutput,
  sentenceDrillsQuery,
  studyActivitiesOutput,
  studyActivitiesQuery,
  studySummaryOutput,
  studySummaryQuery,
  translateSelectionInput,
  translateSelectionOutput,
} from '../ai-practice.dto';
import { AiCoachService } from '../application/ai-coach.service';
import { AiPracticeService } from '../application/ai-practice.service';
import { AiSettingsService } from '../application/ai-settings.service';
import { formatCoachErrorMessage } from '../domain/coach-tools.policy';
import { parseAudioAttemptRequest } from '../infrastructure/audio-upload';

const reviewCardIdParameter = {
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
} as const;

@ApiTags('AI self-practice')
@ApiCookieAuth()
@Controller('ai-practice')
export class AiPracticeController {
  constructor(
    @Inject(AiPracticeService) private readonly practice: AiPracticeService,
    @Inject(AiCoachService) private readonly coach: AiCoachService,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Optional() @Inject(AiSettingsService) private readonly settings?: AiSettingsService,
  ) {}

  @Get('recommendations')
  @ApiQueryInput(practiceRecommendationsQuery)
  @ApiOutput(practiceRecommendationsOutput)
  recommendations(@Req() req: AuthRequest, @Query() query: unknown) {
    const parsed = parse(practiceRecommendationsQuery, query);
    return this.practice.getRecommendations(actorFrom(req), parsed.enrollment_id);
  }

  @Get('study-summary')
  @ApiQueryInput(studySummaryQuery)
  @ApiOutput(studySummaryOutput)
  studySummary(@Req() req: AuthRequest, @Query() query: unknown) {
    const parsed = parse(studySummaryQuery, query);
    return this.practice.getStudySummary(actorFrom(req), parsed.enrollment_id);
  }

  @Get('study-activities')
  @ApiQueryInput(studyActivitiesQuery)
  @ApiOutput(studyActivitiesOutput)
  studyActivities(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.practice.getStudyActivities(actorFrom(req), parse(studyActivitiesQuery, query));
  }

  @Get('dictionary')
  @ApiQueryInput(dictionaryLookupQuery)
  @ApiOutput(dictionaryLookupOutput)
  lookupDictionary(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.practice.lookupDictionary(actorFrom(req), parse(dictionaryLookupQuery, query));
  }

  @Post('dictionary/batch')
  @HttpCode(200)
  @ApiInput(dictionaryBatchLookupInput)
  @ApiOutput(dictionaryBatchLookupOutput, 200)
  lookupDictionaryBatch(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.practice.lookupDictionaryBatch(
      actorFrom(req),
      parse(dictionaryBatchLookupInput, body),
    );
  }

  @Post('dictionary/translate-selection')
  @HttpCode(200)
  @ApiInput(translateSelectionInput)
  @ApiOutput(translateSelectionOutput, 200)
  translateSelection(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.practice.translateSelection(actorFrom(req), parse(translateSelectionInput, body));
  }

  @Get('sentence-drills')
  @ApiQueryInput(sentenceDrillsQuery)
  @ApiOutput(sentenceDrillsOutput)
  sentenceDrills(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.practice.getSentenceDrills(actorFrom(req), parse(sentenceDrillsQuery, query));
  }

  @Get('coach/threads')
  @ApiQueryInput(coachThreadsQuery)
  @ApiOutput(coachThreadListOutput)
  listCoachThreads(@Req() req: AuthRequest, @Query() query: unknown) {
    const parsed = parse(coachThreadsQuery, query);
    return this.coach.listThreads(actorFrom(req), parsed.enrollment_id);
  }

  @Post('coach/threads')
  @ApiInput(createCoachThreadInput)
  @ApiOutput(coachThreadOutput, 201)
  createCoachThread(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.coach.createThread(actorFrom(req), parse(createCoachThreadInput, body));
  }

  @Delete('coach/threads/:id')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Deleted' })
  deleteCoachThread(@Req() req: AuthRequest, @Param('id') threadId: string) {
    return this.coach.deleteThread(actorFrom(req), parse(id, threadId));
  }

  @Get('coach/threads/:id/messages')
  @ApiOutput(coachMessageListOutput)
  listCoachThreadMessages(@Req() req: AuthRequest, @Param('id') threadId: string) {
    return this.coach.listThreadMessages(actorFrom(req), parse(id, threadId));
  }

  @Post('coach-ask')
  @HttpCode(200)
  @ApiInput(coachAskInput)
  @ApiOutput(coachAskOutput, 200)
  askCoach(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.coach.askCoach(actorFrom(req), parse(coachAskInput, body));
  }

  @Post('coach-ask/stream')
  @HttpCode(200)
  @ApiInput(coachAskInput)
  @ApiProduces('text/event-stream')
  @ApiResponse({
    status: 200,
    description: 'Server-Sent Events stream from Alex AI Coach',
    content: { 'text/event-stream': { schema: { type: 'string' } } },
  })
  async streamCoachAsk(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Res() res: Response,
  ): Promise<void> {
    const actor = actorFrom(req);
    const parsed = parse(coachAskInput, body);
    const abortController = new AbortController();
    const onClose = () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    };
    res.on('close', onClose);

    const writeEvent = (eventName: string, payload: unknown) => {
      if (res.writableEnded || abortController.signal.aborted) return;
      res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      const stream = this.coach.streamCoachAsk(actor, parsed, abortController.signal);
      let headersSent = false;
      for await (const ev of stream) {
        if (!headersSent) {
          headersSent = true;
          res.status(200);
          res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-transform');
          res.setHeader('Connection', 'keep-alive');
          res.setHeader('X-Accel-Buffering', 'no');
          res.flushHeaders?.();
        }
        writeEvent(ev.type, ev);
      }
      if (!res.writableEnded) {
        res.end();
      }
    } catch (error) {
      if (
        abortController.signal.aborted ||
        (error instanceof Error && error.name === 'AbortError')
      ) {
        if (!res.writableEnded) res.end();
        return;
      }
      if (!res.headersSent) {
        throw error;
      }
      const code = error instanceof AppError ? error.code : 'AI_PROVIDER_ERROR';
      const message = formatCoachErrorMessage(
        code,
        error instanceof AppError ? error.message : null,
        'Alex tạm thời gặp sự cố kết nối.',
      );
      writeEvent('error', { type: 'error', code, message });
      if (!res.writableEnded) {
        res.end();
      }
    } finally {
      res.off('close', onClose);
    }
  }

  @Post('sessions')
  @Idempotent()
  @ApiInput(createPracticeSessionInput)
  @ApiOutput(practiceSessionOutput, 201)
  async createSession(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.practice.createSession(
      actorFrom(req),
      parse(createPracticeSessionInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }

  @Get('sessions')
  @ApiQueryInput(listPracticeSessionsQuery)
  @ApiOutput(practiceSessionListOutput)
  listSessions(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.practice.listSessions(actorFrom(req), parse(listPracticeSessionsQuery, query));
  }

  @Get('sessions/:id')
  @ApiOutput(practiceSessionOutput)
  getSession(@Req() req: AuthRequest, @Param('id') sessionId: string) {
    return this.practice.getSession(actorFrom(req), parse(id, sessionId));
  }

  @Get('sessions/:id/audio')
  @ApiOutput(listeningAudioSynthesisOutput)
  getSessionAudio(@Req() req: AuthRequest, @Param('id') sessionId: string) {
    return this.practice.getListeningAudio(actorFrom(req), parse(id, sessionId));
  }

  @Post('sessions/:id/attempts')
  @Idempotent()
  @ApiInput(createPracticeAttemptInput)
  @ApiOutput(practiceAttemptSubmitOutput, 201)
  async submitAttempt(
    @Req() req: AuthRequest,
    @Param('id') sessionId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.practice.submitAttempt(
      actorFrom(req),
      parse(id, sessionId),
      parse(createPracticeAttemptInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }

  @Post('sessions/:id/attempts/audio')
  @Idempotent()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['audio'],
      properties: {
        audio: { type: 'string', format: 'binary' },
        transcript_text: { type: 'string', maxLength: 50000 },
      },
    },
  })
  @ApiOutput(practiceAttemptSubmitOutput, 201)
  async submitAudioAttempt(
    @Req() req: AuthRequest,
    @Param('id') sessionId: string,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorFrom(req);
    const parsedSessionId = parse(id, sessionId);
    // Guard role, idempotency key, feature mode, and session eligibility BEFORE buffering multipart audio in RAM
    await this.practice.assertCanUploadAudioAttempt(actor, parsedSessionId, key);
    const effective = await this.settings?.getEffective();
    const maxAudioBytes = effective?.max_audio_bytes ?? this.config.env.AI_MAX_AUDIO_BYTES;
    const payload = await parseAudioAttemptRequest(req, response, maxAudioBytes);
    const result = await this.practice.submitAudioAttempt(actor, parsedSessionId, payload, key);
    response.status(result.status);
    return result.body;
  }

  @Post('sessions/:id/complete')
  @Idempotent()
  @HttpCode(200)
  @ApiOutput(practiceSessionOutput, 200)
  async completeSession(
    @Req() req: AuthRequest,
    @Param('id') sessionId: string,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.practice.completeSession(actorFrom(req), parse(id, sessionId), key);
    response.status(result.status);
    return result.body;
  }

  @Get('review-cards')
  @ApiQueryInput(listReviewCardsQuery)
  @ApiOutput(reviewCardListOutput)
  listReviewCards(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.practice.listReviewCards(actorFrom(req), parse(listReviewCardsQuery, query));
  }

  @Post('review-cards')
  @Idempotent()
  @ApiInput(createReviewCardInput)
  @ApiOutput(reviewCardMutationOutput, 201)
  async createReviewCard(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.practice.createReviewCard(
      actorFrom(req),
      parse(createReviewCardInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }

  @Patch('review-cards/:id')
  @ApiParam(reviewCardIdParameter)
  @ApiInput(patchReviewCardInput)
  @ApiOutput(reviewCardMutationOutput)
  patchReviewCard(@Req() req: AuthRequest, @Param('id') cardId: string, @Body() body: unknown) {
    return this.practice.patchReviewCard(
      actorFrom(req),
      parse(id, cardId),
      parse(patchReviewCardInput, body),
    );
  }

  @Post('review-cards/:id/reviews')
  @Idempotent()
  @HttpCode(200)
  @ApiInput(reviewCardDecisionInput)
  @ApiOutput(reviewCardDecisionOutput, 200)
  async reviewCard(
    @Req() req: AuthRequest,
    @Param('id') cardId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.practice.reviewCard(
      actorFrom(req),
      parse(id, cardId),
      parse(reviewCardDecisionInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }
}
