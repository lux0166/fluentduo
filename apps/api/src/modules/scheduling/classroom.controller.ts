import { Controller, Get, HttpCode, Inject, Optional, Param, Post, Req, Res } from '@nestjs/common';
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
import {
  classroomAttendanceLogOutput,
  classroomRecordingOutput,
  classroomTokenOutput,
  classroomWebhookPayloadInput,
  classroomWebhookReceiptOutput,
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
  async streamRecording(@Req() req: AuthRequest, @Param('id') raw: string, @Res() res: Response) {
    const object = await this.service.downloadRecordingContent(actorFrom(req), parse(id, raw));
    res.setHeader('Content-Type', object.contentType);
    res.setHeader('Content-Length', String(object.sizeBytes));
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, max-age=300');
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
