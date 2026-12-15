import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Inject,
  Param,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { AppConfig } from '../../../shared/config/app-config';
import { Idempotent } from '../../../shared/http/idempotent.decorator';
import {
  conversationAudioOutput,
  conversationListOutput,
  conversationViewOutput,
  createConversationInput,
  listConversationsQuery,
  sendConversationTurnInput,
  shareConversationWithTeacherOutput,
} from '../ai-conversation.dto';
import { AiConversationService } from '../application/ai-conversation.service';
import { parseAudioAttemptRequest } from '../infrastructure/audio-upload';

@ApiTags('AI self-practice')
@ApiCookieAuth()
@Controller('ai-practice/conversations')
export class AiConversationController {
  constructor(
    @Inject(AiConversationService) private readonly conversations: AiConversationService,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}

  @Post()
  @Idempotent()
  @ApiInput(createConversationInput)
  @ApiOutput(conversationViewOutput, 201)
  async create(
    @Req() req: AuthRequest,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.conversations.createConversation(
      actorFrom(req),
      parse(createConversationInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }

  @Get()
  @ApiQueryInput(listConversationsQuery)
  @ApiOutput(conversationListOutput)
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.conversations.listConversations(
      actorFrom(req),
      parse(listConversationsQuery, query),
    );
  }

  @Get(':id')
  @ApiOutput(conversationViewOutput)
  get(@Req() req: AuthRequest, @Param('id') conversationId: string) {
    return this.conversations.getConversation(actorFrom(req), parse(id, conversationId));
  }

  @Post(':id/turns')
  @Idempotent()
  @ApiInput(sendConversationTurnInput)
  @ApiOutput(conversationViewOutput, 201)
  async sendTurn(
    @Req() req: AuthRequest,
    @Param('id') conversationId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.conversations.sendTurn(
      actorFrom(req),
      parse(id, conversationId),
      parse(sendConversationTurnInput, body),
      key,
    );
    response.status(result.status);
    return result.body;
  }

  @Post(':id/turns/audio')
  @Idempotent()
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['audio'],
      properties: {
        audio: { type: 'string', format: 'binary' },
        transcript_text: { type: 'string', maxLength: 2000 },
      },
    },
  })
  @ApiOutput(conversationViewOutput, 201)
  async sendAudioTurn(
    @Req() req: AuthRequest,
    @Param('id') conversationId: string,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorFrom(req);
    const parsedId = parse(id, conversationId);
    await this.conversations.assertCanUploadTurnAudio(actor, parsedId, key);
    const payload = await parseAudioAttemptRequest(
      req,
      response,
      this.config.env.AI_MAX_AUDIO_BYTES,
    );
    const result = await this.conversations.sendAudioTurn(actor, parsedId, payload, key);
    response.status(result.status);
    return result.body;
  }

  @Get(':id/turns/:turnId/audio')
  @ApiOutput(conversationAudioOutput)
  getTurnAudio(
    @Req() req: AuthRequest,
    @Param('id') conversationId: string,
    @Param('turnId') turnId: string,
  ) {
    return this.conversations.getTurnAudio(
      actorFrom(req),
      parse(id, conversationId),
      parse(id, turnId),
    );
  }

  @Post(':id/finish')
  @Idempotent()
  @HttpCode(200)
  @ApiOutput(conversationViewOutput, 200)
  async finish(
    @Req() req: AuthRequest,
    @Param('id') conversationId: string,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.conversations.finishConversation(
      actorFrom(req),
      parse(id, conversationId),
      key,
    );
    response.status(result.status);
    return result.body;
  }

  @Post(':id/share-with-teacher')
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiOutput(shareConversationWithTeacherOutput, 200)
  shareWithTeacher(@Req() req: AuthRequest, @Param('id') conversationId: string) {
    return this.conversations.shareWithTeacher(actorFrom(req), parse(id, conversationId));
  }
}
