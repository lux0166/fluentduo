import { Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { ApiOutput, ApiQueryInput, id, pageInput, parse } from '../../bootstrap/input';
import { notificationOutput, pageOf } from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { NotificationsService } from './notifications.service';

const notificationQuery = pageInput
  .extend({ include_unread: z.enum(['true', 'false']).optional() })
  .strict();
const notificationList = pageOf(notificationOutput)
  .extend({ unread_count: z.number().int().nonnegative().optional() })
  .strict();

@ApiTags('Notifications')
@ApiCookieAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}
  @ApiQueryInput(notificationQuery)
  @ApiOutput(notificationList)
  @Get()
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    const input = parse(notificationQuery, query);
    return this.notifications.list(actorFrom(req), input, input.include_unread === 'true');
  }
  @Post(':id/reads')
  @HttpCode(204)
  @ApiNoContentResponse()
  async read(@Req() req: AuthRequest, @Param('id') notificationId: string): Promise<void> {
    await this.notifications.read(actorFrom(req), parse(id, notificationId));
  }
}
