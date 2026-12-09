import { createRequire } from 'node:module';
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
  Query,
  Req,
  Res,
} from '@nestjs/common';
import { ApiBody, ApiConsumes, ApiCookieAuth, ApiParam, ApiTags } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiInput, ApiOutput, ApiQueryInput, id, parse } from '../../bootstrap/input';
import {
  chatMessageOutput,
  chatThreadOutput,
  pageOf,
  readAllNotificationsOutput,
} from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { AppError } from '../../shared/errors/app-error';
import { Idempotent } from '../../shared/http/idempotent.decorator';
import { R2StorageService } from '../../shared/storage/r2-storage.service';
import { learningAttachmentOutput } from '../learning/presentation/attachments.contract';
import { ChatService, type ChatUploadedFileInput } from './chat.service';
import {
  chatMessageCreateInput,
  chatMessagesQuery,
  chatThreadQuery,
  chatUnreadCountOutput,
} from './messaging.dto';

interface MulterOptions {
  storage?: unknown;
  limits?: {
    fileSize?: number;
    files?: number;
    fields?: number;
    fieldSize?: number;
  };
}

interface MulterInstance {
  single(
    fieldName: string,
  ): (req: Request, res: Response, callback: (error?: unknown) => void) => void;
}

interface MulterFactory {
  (options?: MulterOptions): MulterInstance;
  memoryStorage(): unknown;
}

const localRequire = createRequire(__filename);
const multer = localRequire('multer') as MulterFactory;

async function parseMultipartChatAttachment(
  req: Request,
  res: Response,
  maxBytes: number,
): Promise<ChatUploadedFileInput> {
  const contentType = (req.headers['content-type'] ?? '').toLowerCase();
  if (!contentType.includes('multipart/form-data')) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE');
  }

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: maxBytes,
      files: 1,
      fields: 4,
      fieldSize: 32 * 1024,
    },
  }).single('file');

  await new Promise<void>((resolve, reject) => {
    upload(req, res, (err: unknown) => {
      if (!err) {
        resolve();
        return;
      }
      if (
        typeof err === 'object' &&
        err !== null &&
        Reflect.get(err, 'code') === 'LIMIT_FILE_SIZE'
      ) {
        reject(new AppError(413, 'ATTACHMENT_TOO_LARGE'));
        return;
      }
      reject(new AppError(400, 'VALIDATION_FAILED'));
    });
  });

  const file = Reflect.get(req, 'file') as
    | {
        originalname?: string;
        mimetype?: string;
        buffer?: Buffer;
      }
    | undefined;

  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.byteLength === 0) {
    throw new AppError(400, 'VALIDATION_FAILED');
  }

  return {
    originalName: file.originalname || 'attachment',
    reportedMimeType: file.mimetype,
    buffer: file.buffer,
  };
}

const threadIdParam = {
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
} as const;

@ApiTags('Messaging')
@ApiCookieAuth()
@Controller('chat')
export class ChatController {
  constructor(
    @Inject(ChatService) private readonly chat: ChatService,
    @Optional() @Inject(R2StorageService) private readonly storage?: R2StorageService,
  ) {}

  @Get('unread-count')
  @ApiOutput(chatUnreadCountOutput)
  unreadCount(@Req() req: AuthRequest) {
    return this.chat.getUnreadCount(actorFrom(req));
  }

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

  @Post('threads/:id/attachments')
  @ApiParam(threadIdParam)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiOutput(learningAttachmentOutput, 201)
  async uploadAttachment(
    @Req() req: AuthRequest,
    @Param('id') threadId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    const actor = actorFrom(req);
    const parsedId = parse(id, threadId);
    await this.chat.assertCanUploadAttachment(actor, parsedId);
    const file = await parseMultipartChatAttachment(
      req,
      res,
      this.storage?.maxUploadBytes ?? 10 * 1024 * 1024,
    );
    const created = await this.chat.uploadAttachment(actor, parsedId, file);
    res.status(201);
    return created;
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
