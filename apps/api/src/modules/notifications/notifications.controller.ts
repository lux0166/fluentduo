import {
  Body,
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  ApiInput,
  ApiOutput,
  ApiQueryInput,
  id,
  pageInput,
  parse,
  version,
} from '../../bootstrap/input';
import {
  notificationOutput,
  notificationPreferencesOutput,
  pageOf,
  readAllNotificationsOutput,
} from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { NotificationsService } from './notifications.service';

const notificationQuery = pageInput
  .extend({ include_unread: z.enum(['true', 'false']).optional() })
  .strict();
const notificationList = pageOf(notificationOutput)
  .extend({ unread_count: z.number().int().nonnegative().optional() })
  .strict();

const patchNotificationPreferencesInput = z
  .object({
    email_booking_enabled: z.boolean().optional(),
    email_billing_enabled: z.boolean().optional(),
    email_learning_enabled: z.boolean().optional(),
    email_marketing_enabled: z.boolean().optional(),
    version,
  })
  .strict()
  .refine(
    (value) =>
      value.email_booking_enabled !== undefined ||
      value.email_billing_enabled !== undefined ||
      value.email_learning_enabled !== undefined ||
      value.email_marketing_enabled !== undefined,
    'At least one preference field is required',
  );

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
  @Post('read-all')
  @HttpCode(200)
  @ApiOutput(readAllNotificationsOutput)
  readAll(@Req() req: AuthRequest) {
    return this.notifications.readAll(actorFrom(req));
  }
  @Get('preferences')
  @ApiOutput(notificationPreferencesOutput)
  preferences(@Req() req: AuthRequest) {
    return this.notifications.getPreferences(actorFrom(req));
  }
  @Patch('preferences')
  @ApiInput(patchNotificationPreferencesInput)
  @ApiOutput(notificationPreferencesOutput)
  updatePreferences(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.notifications.updatePreferences(
      actorFrom(req),
      parse(patchNotificationPreferencesInput, body),
    );
  }
  @Post(':id/reads')
  @HttpCode(204)
  @ApiNoContentResponse()
  async read(@Req() req: AuthRequest, @Param('id') notificationId: string): Promise<void> {
    await this.notifications.read(actorFrom(req), parse(id, notificationId));
  }
}
