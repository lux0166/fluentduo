import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Optional,
  Param,
  Post,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import {
  ApiCookieAuth,
  ApiHeader,
  ApiParam,
  ApiProduces,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { ApiInput, ApiOutput, id, parse } from '../../bootstrap/input';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { PublicRoute } from '../../shared/authorization/route-metadata';
import {
  MemoryThrottleStore,
  Throttle,
  ThrottleStore,
} from '../../shared/authorization/throttle-store';
import { Clock } from '../../shared/clock/clock';
import { R2RangeNotSatisfiableError } from '../../shared/storage/r2-storage.service';
import {
  classroomAttendanceLogOutput,
  classroomPresenceInput,
  classroomPresenceOutput,
  classroomRecordingOutput,
  classroomScratchpadOutput,
  classroomScratchpadPutInput,
  classroomSignalInput,
  classroomSignalOutput,
  classroomTokenOutput,
  classroomWebhookPayloadInput,
  classroomWebhookReceiptOutput,
  classroomWhiteboardOutput,
  classroomWhiteboardPutInput,
} from './classroom.dto';
import { ClassroomService } from './classroom.service';

@ApiTags('Scheduling')
@Controller()
export class ClassroomController {
  private readonly webhookRequests: Throttle;

  constructor(
    @Inject(ClassroomService) private readonly service: ClassroomService,
    @Inject(Clock) private readonly clock: Clock = new Clock(),
    @Optional() @Inject(ThrottleStore) store: ThrottleStore = new MemoryThrottleStore(),
  ) {
    this.webhookRequests = new Throttle(store, 180, 60 * 1000);
  }

  @Post('lessons/:id/classroom/token')
  @ApiCookieAuth()
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiOutput(classroomTokenOutput)
  issueToken(@Req() req: AuthRequest, @Param('id') raw: string) {
    return this.service.issueToken(actorFrom(req), parse(id, raw));
  }

  @Post('lessons/:id/classroom/signal')
  @ApiCookieAuth()
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(classroomSignalInput)
  @ApiOutput(classroomSignalOutput)
  sendSignal(@Req() req: AuthRequest, @Param('id') raw: string, @Body() body: unknown) {
    return this.service.sendSignal(
      actorFrom(req),
      parse(id, raw),
      parse(classroomSignalInput, body),
    );
  }

  @Post('lessons/:id/classroom/presence')
  @ApiCookieAuth()
  @HttpCode(200)
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(classroomPresenceInput)
  @ApiOutput(classroomPresenceOutput)
  recordPresence(@Req() req: AuthRequest, @Param('id') raw: string, @Body() body: unknown) {
    return this.service.recordPresence(
      actorFrom(req),
      parse(id, raw),
      parse(classroomPresenceInput, body),
    );
  }

  @Get('lessons/:id/classroom/scratchpad')
  @ApiCookieAuth()
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiOutput(classroomScratchpadOutput)
  getScratchpad(@Req() req: AuthRequest, @Param('id') raw: string) {
    return this.service.getScratchpad(actorFrom(req), parse(id, raw));
  }

  @Put('lessons/:id/classroom/scratchpad')
  @ApiCookieAuth()
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(classroomScratchpadPutInput)
  @ApiOutput(classroomScratchpadOutput)
  putScratchpad(@Req() req: AuthRequest, @Param('id') raw: string, @Body() body: unknown) {
    return this.service.putScratchpad(
      actorFrom(req),
      parse(id, raw),
      parse(classroomScratchpadPutInput, body),
    );
  }

  @Get('lessons/:id/classroom/whiteboard')
  @ApiCookieAuth()
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiOutput(classroomWhiteboardOutput)
  getWhiteboard(@Req() req: AuthRequest, @Param('id') raw: string) {
    return this.service.getWhiteboard(actorFrom(req), parse(id, raw));
  }

  @Put('lessons/:id/classroom/whiteboard')
  @ApiCookieAuth()
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiInput(classroomWhiteboardPutInput)
  @ApiOutput(classroomWhiteboardOutput)
  putWhiteboard(@Req() req: AuthRequest, @Param('id') raw: string, @Body() body: unknown) {
    return this.service.putWhiteboard(
      actorFrom(req),
      parse(id, raw),
      parse(classroomWhiteboardPutInput, body),
    );
  }

  @Post('webhooks/classroom/:provider')
  @PublicRoute()
  @HttpCode(200)
  @ApiParam({
    name: 'provider',
    required: true,
    schema: { type: 'string', enum: ['livekit', 'daily'] },
  })
  @ApiHeader({ name: 'x-webhook-signature', required: false, schema: { type: 'string' } })
  @ApiHeader({ name: 'x-classroom-signature', required: false, schema: { type: 'string' } })
  @ApiHeader({ name: 'authorization', required: false, schema: { type: 'string' } })
  @ApiInput(classroomWebhookPayloadInput)
  @ApiOutput(classroomWebhookReceiptOutput)
  async webhook(@Param('provider') provider: string, @Req() req: RawBodyRequest<Request>) {
    const ip = req.ip ?? 'unknown';
    await this.webhookRequests.hit(`classroom-webhook:ip:${ip}`, this.clock.now().getTime());
    return this.service.handleWebhook(
      provider,
      req.rawBody,
      req.headers as Record<string, string | string[] | undefined>,
    );
  }

  @Get('lessons/:id/recording')
  @ApiCookieAuth()
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiOutput(classroomRecordingOutput)
  getRecording(@Req() req: AuthRequest, @Param('id') raw: string) {
    return this.service.getRecording(actorFrom(req), parse(id, raw));
  }

  @Get('lessons/:id/recording/content')
  @ApiCookieAuth()
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiProduces('video/webm', 'video/mp4', 'application/octet-stream')
  @ApiResponse({
    status: 200,
    description: 'Lesson recording video stream',
    content: {
      'application/octet-stream': {
        schema: { type: 'string', format: 'binary' },
      },
    },
  })
  @ApiResponse({
    status: 206,
    description: 'Partial lesson recording byte range',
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
  async streamRecording(@Req() req: AuthRequest, @Param('id') raw: string, @Res() res: Response) {
    const rawRange = Array.isArray(req.headers.range)
      ? req.headers.range.join(', ')
      : req.headers.range;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');

    let object: Awaited<ReturnType<ClassroomService['downloadRecordingContent']>>;
    try {
      object = await this.service.downloadRecordingContent(
        actorFrom(req),
        parse(id, raw),
        rawRange,
      );
    } catch (error) {
      if (error instanceof R2RangeNotSatisfiableError) {
        res.setHeader('Content-Range', `bytes */${error.totalBytes}`);
        res.status(416).end();
        return;
      }
      throw error;
    }

    res.setHeader('Content-Type', object.contentType);
    if (object.status === 206) {
      res.setHeader('Content-Range', `bytes ${object.start}-${object.end}/${object.totalBytes}`);
      res.setHeader('Content-Length', String(object.body.length));
      res.status(206).send(object.body);
      return;
    }

    res.setHeader('Content-Length', String(object.totalBytes));
    res.status(200).send(object.body);
  }

  @Get('lessons/:id/attendance-log')
  @ApiCookieAuth()
  @ApiParam({ name: 'id', required: true, schema: { type: 'string', format: 'uuid' } })
  @ApiOutput(classroomAttendanceLogOutput)
  getAttendanceLog(@Req() req: AuthRequest, @Param('id') raw: string) {
    return this.service.getAttendanceLog(actorFrom(req), parse(id, raw));
  }
}
