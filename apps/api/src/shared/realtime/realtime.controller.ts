import { Controller, Get, Inject, Req, Res } from '@nestjs/common';
import { ApiCookieAuth, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { actorFrom } from '../authorization/actor';
import type { AuthRequest } from '../authorization/actor';
import { RealtimeBusService } from './realtime-bus.service';

@ApiTags('Realtime')
@ApiCookieAuth()
@Controller('realtime')
export class RealtimeController {
  constructor(@Inject(RealtimeBusService) private readonly bus: RealtimeBusService) {}

  @Get('stream')
  @ApiProduces('text/event-stream')
  @ApiResponse({
    status: 200,
    description: 'Server-Sent Events stream for authenticated user updates',
    content: { 'text/event-stream': { schema: { type: 'string' } } },
  })
  stream(@Req() req: AuthRequest, @Res() res: Response): void {
    const actor = actorFrom(req);
    this.bus.openStream(actor.id, req, res, actor.session_id);
  }
}
