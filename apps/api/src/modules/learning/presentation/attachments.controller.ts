import { createRequire } from 'node:module';
import {
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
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
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiOutput, ApiQueryInput, id, parse } from '../../../bootstrap/input';
import { actorFrom } from '../../../shared/authorization/actor';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { AppError } from '../../../shared/errors/app-error';
import {
  R2RangeNotSatisfiableError,
  R2StorageService,
} from '../../../shared/storage/r2-storage.service';
import { AttachmentsService } from '../application/attachments.service';
import type { UploadedFileInput } from '../application/attachments.service';
import {
  attachmentContentQuery,
  learningAttachmentListOutput,
  learningAttachmentOutput,
} from './attachments.contract';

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

async function parseMultipartAttachment(
  req: Request,
  res: Response,
  maxBytes: number,
): Promise<UploadedFileInput> {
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

@ApiTags('Assignments')
@ApiCookieAuth()
@Controller()
export class AttachmentsController {
  constructor(
    @Inject(AttachmentsService) private readonly attachments: AttachmentsService,
    @Inject(R2StorageService) private readonly storage: R2StorageService,
  ) {}

  @Get('assignments/:id/attachments')
  @ApiOutput(learningAttachmentListOutput)
  listForAssignment(@Req() req: AuthRequest, @Param('id') assignmentId: string) {
    return this.attachments.listForAssignment(actorFrom(req), parse(id, assignmentId));
  }

  @Post('assignments/:id/attachments')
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
  async uploadForAssignment(
    @Req() req: AuthRequest,
    @Param('id') assignmentId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorFrom(req);
    const parsedId = parse(id, assignmentId);
    await this.attachments.assertCanUploadForAssignment(actor, parsedId);
    const file = await parseMultipartAttachment(req, response, this.storage.maxUploadBytes);
    const created = await this.attachments.uploadForAssignment(actor, parsedId, file);
    response.status(201);
    return created;
  }

  @Get('assignments/:id/submission/attachments')
  @ApiOutput(learningAttachmentListOutput)
  listForSubmission(@Req() req: AuthRequest, @Param('id') assignmentId: string) {
    return this.attachments.listForSubmission(actorFrom(req), parse(id, assignmentId));
  }

  @Post('assignments/:id/submission/attachments')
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
  async uploadForSubmission(
    @Req() req: AuthRequest,
    @Param('id') assignmentId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorFrom(req);
    const parsedId = parse(id, assignmentId);
    await this.attachments.assertCanUploadForSubmission(actor, parsedId);
    const file = await parseMultipartAttachment(req, response, this.storage.maxUploadBytes);
    const created = await this.attachments.uploadForSubmission(actor, parsedId, file);
    response.status(201);
    return created;
  }

  @Get('attachments/:id/content')
  @ApiQueryInput(attachmentContentQuery)
  @ApiProduces('application/octet-stream')
  @ApiResponse({
    status: 200,
    description: 'Attachment file bytes',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiResponse({
    status: 206,
    description: 'Partial attachment byte range',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiResponse({
    status: 416,
    description: 'Requested byte range is not satisfiable',
  })
  async downloadContent(
    @Req() req: AuthRequest,
    @Param('id') attachmentId: string,
    @Query() query: unknown,
    @Res() response: Response,
  ) {
    const parsedQuery = parse(attachmentContentQuery, query);
    const forceDownload = parsedQuery.download === '1' || parsedQuery.download === 'true';
    const rawRange = Array.isArray(req.headers.range)
      ? req.headers.range.join(', ')
      : req.headers.range;

    response.setHeader('Accept-Ranges', 'bytes');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', 'private, max-age=300');

    let result: Awaited<ReturnType<AttachmentsService['downloadContent']>>;
    try {
      result = await this.attachments.downloadContent(
        actorFrom(req),
        parse(id, attachmentId),
        forceDownload,
        rawRange,
      );
    } catch (error) {
      if (error instanceof R2RangeNotSatisfiableError) {
        response.setHeader('Content-Range', `bytes */${error.totalBytes}`);
        response.status(416).end();
        return;
      }
      throw error;
    }

    response.setHeader('Content-Type', result.mimeType);
    response.setHeader('Content-Disposition', result.contentDisposition);
    if (result.status === 206) {
      response.setHeader(
        'Content-Range',
        `bytes ${result.start}-${result.end}/${result.totalBytes}`,
      );
      response.setHeader('Content-Length', String(result.body.length));
      response.status(206).send(result.body);
      return;
    }

    response.setHeader('Content-Length', String(result.totalBytes));
    response.status(200).send(result.body);
  }

  @Delete('attachments/:id')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Deleted' })
  remove(@Req() req: AuthRequest, @Param('id') attachmentId: string) {
    return this.attachments.remove(actorFrom(req), parse(id, attachmentId));
  }

  @Get('lessons/:id/attachments')
  @ApiOutput(learningAttachmentListOutput)
  listForLesson(@Req() req: AuthRequest, @Param('id') lessonId: string) {
    return this.attachments.listForLesson(actorFrom(req), parse(id, lessonId));
  }

  @Post('lessons/:id/attachments')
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
  async uploadForLesson(
    @Req() req: AuthRequest,
    @Param('id') lessonId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorFrom(req);
    const parsedId = parse(id, lessonId);
    await this.attachments.assertCanUploadForLesson(actor, parsedId);
    const file = await parseMultipartAttachment(req, response, this.storage.maxUploadBytes);
    const created = await this.attachments.uploadForLesson(actor, parsedId, file);
    response.status(201);
    return created;
  }

  @Delete('lessons/:id/attachments/:attachmentId')
  @HttpCode(204)
  @ApiNoContentResponse({ description: 'Deleted' })
  removeForLesson(
    @Req() req: AuthRequest,
    @Param('id') lessonId: string,
    @Param('attachmentId') attachmentId: string,
  ) {
    return this.attachments.removeForLesson(
      actorFrom(req),
      parse(id, lessonId),
      parse(id, attachmentId),
    );
  }

  @Get('teaching-resources/:id/attachments')
  @ApiOutput(learningAttachmentListOutput)
  listForResource(@Req() req: AuthRequest, @Param('id') resourceId: string) {
    return this.attachments.listForResource(actorFrom(req), parse(id, resourceId));
  }

  @Post('teaching-resources/:id/attachments')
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
  async uploadForResource(
    @Req() req: AuthRequest,
    @Param('id') resourceId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const actor = actorFrom(req);
    const parsedId = parse(id, resourceId);
    await this.attachments.assertCanUploadForResource(actor, parsedId);
    const file = await parseMultipartAttachment(req, response, this.storage.maxUploadBytes);
    const created = await this.attachments.uploadForResource(actor, parsedId, file);
    response.status(201);
    return created;
  }
}
