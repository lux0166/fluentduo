import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, id, parse } from '../../../bootstrap/input';
import { actorFrom, requireRole } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../../shared/authorization/throttle-store';
import { Clock } from '../../../shared/clock/clock';
import { Idempotent } from '../../../shared/http/idempotent.decorator';
import {
  lessonVocabListOutput,
  pushLessonVocabBatchInput,
  pushLessonVocabBatchOutput,
} from '../ai-practice.dto';
import { AiPracticeService } from '../application/ai-practice.service';

const lessonIdParameter = {
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
} as const;

@ApiTags('AI self-practice')
@ApiCookieAuth()
@Controller('lessons')
export class LessonVocabController {
  private readonly vocabPushRequests: Throttle;

  constructor(
    @Inject(AiPracticeService) private readonly practice: AiPracticeService,
    @Inject(Clock) private readonly clock: Clock,
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.vocabPushRequests = new Throttle(store, 20, 60_000);
  }

  @Get(':id/vocab-cards')
  @ApiParam(lessonIdParameter)
  @ApiOutput(lessonVocabListOutput)
  listLessonVocabCards(@Req() req: AuthRequest, @Param('id') lessonId: string) {
    return this.practice.listLessonVocabCards(actorFrom(req), parse(id, lessonId));
  }

  @Post(':id/vocab-cards')
  @Idempotent()
  @HttpCode(201)
  @ApiParam(lessonIdParameter)
  @ApiInput(pushLessonVocabBatchInput)
  @ApiOutput(pushLessonVocabBatchOutput, 201)
  async pushLessonVocabCards(
    @Req() req: AuthRequest,
    @Param('id') lessonId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorFrom(req);
    requireRole(actor, 'teacher');
    await this.vocabPushRequests.hit(
      `lesson-vocab-push:teacher:${actor.id}`,
      this.clock.now().getTime(),
    );
    const result = await this.practice.pushLessonVocabCards(
      actor,
      parse(id, lessonId),
      parse(pushLessonVocabBatchInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }
}
