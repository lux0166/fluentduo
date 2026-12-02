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
import { ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import {
  chatMessageOutput,
  chatThreadOutput,
  pageOf,
  readAllNotificationsOutput,
} from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import { ChatService } from './chat.service';
import { chatMessageCreateInput, chatMessagesQuery, chatThreadQuery } from './messaging.dto';

const threadIdParam = {
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
} as const;

@ApiTags('Messaging')
@ApiCookieAuth()
@Controller('chat')
export class ChatController {
  constructor(@Inject(ChatService) private readonly chat: ChatService) {}

  @Get('threads')
  @ApiQueryInput(chatThreadQuery)
  @ApiOutput(pageOf(chatThreadOutput))
  listThreads(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.chat.listThreads(actorFrom(req), parse(chatThreadQuery, query));
  }

  @Get('threads/:id/messages')
  @ApiParam(threadIdParam)
  @ApiQueryInput(chatMessagesQuery)
  @ApiOutput(pageOf(chatMessageOutput))
  listMessages(@Req() req: AuthRequest, @Param('id') threadId: string, @Query() query: unknown) {
    return this.chat.listMessages(
      actorFrom(req),
      parse(id, threadId),
      parse(chatMessagesQuery, query),
    );
  }

  @Post('threads/:id/messages')
  @Idempotent()
  @ApiParam(threadIdParam)
  @ApiInput(chatMessageCreateInput)
  @ApiOutput(chatMessageOutput, 201)
  async sendMessage(
    @Req() req: AuthRequest,
    @Param('id') threadId: string,
    @Body() body: unknown,
    @Headers('idempotency-key') key: unknown,
    @Res({ passthrough: true }) res: Response,
  ) {
    const out = await this.chat.sendMessage(
      actorFrom(req),
      parse(id, threadId),
      parse(chatMessageCreateInput, body),
      key,
    );
    res.status(out.status);
    return out.body;
  }

  @Post('threads/:id/reads')
  @HttpCode(200)
  @ApiParam(threadIdParam)
  @ApiOutput(readAllNotificationsOutput)
  markRead(@Req() req: AuthRequest, @Param('id') threadId: string) {
    return this.chat.markRead(actorFrom(req), parse(id, threadId));
  }
}
