import { Controller, Get, HttpCode, Inject, Param, Post, Query, Req } from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { ApiOutput, ApiQueryInput, id, pageInput, parse } from '../../bootstrap/input';
import { notificationOutput, pageOf } from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { NotificationsService } from './notifications.service';

@ApiTags('Notifications')
@ApiCookieAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(@Inject(NotificationsService) private readonly notifications: NotificationsService) {}
  @ApiQueryInput(pageInput)
  @ApiOutput(pageOf(notificationOutput))
  @Get()
  list(@Req() req: AuthRequest, @Query() query: unknown) {
    return this.notifications.list(actorFrom(req), parse(pageInput, query));
  }
  @Post(':id/reads')
  @HttpCode(204)
  @ApiNoContentResponse()
  async read(@Req() req: AuthRequest, @Param('id') notificationId: string): Promise<void> {
    await this.notifications.read(actorFrom(req), parse(id, notificationId));
  }
}
