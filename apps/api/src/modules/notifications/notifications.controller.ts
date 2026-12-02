import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiCookieAuth, ApiNoContentResponse, ApiParam, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import {
  ApiInput,
  ApiOutput,
  ApiQueryInput,
  httpsPublicUrl,
  id,
  pageInput,
  parse,
  version,
} from '../../bootstrap/input';
import {
  notificationOutput,
  notificationPreferencesOutput,
  pageOf,
  pushSubscriptionListOutput,
  pushSubscriptionOutput,
  readAllNotificationsOutput,
} from '../../bootstrap/output-schemas';
import { actorFrom } from '../../shared/authorization/actor';
import type { AuthRequest } from '../../shared/authorization/actor';
import { NotificationsService } from './notifications.service';
import { WebPushService } from './web-push.service';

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

const pushSubscriptionInput = z
  .object({
    endpoint: httpsPublicUrl,
    p256dh: z.string().trim().min(1).max(512),
    auth: z.string().trim().min(1).max(256),
  })
  .strict();

const subscriptionIdParam = {
  name: 'id',
  required: true,
  schema: { type: 'string', format: 'uuid' },
} as const;

@ApiTags('Notifications')
@ApiCookieAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(
    @Inject(NotificationsService) private readonly notifications: NotificationsService,
    @Inject(WebPushService) private readonly webPush: WebPushService,
  ) {}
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
  @Get('push-subscriptions')
  @ApiOutput(pushSubscriptionListOutput)
  listPushSubscriptions(@Req() req: AuthRequest) {
    return this.webPush.list(actorFrom(req));
  }
  @Post('push-subscriptions')
  @HttpCode(201)
  @ApiInput(pushSubscriptionInput)
  @ApiOutput(pushSubscriptionOutput, 201)
  subscribePush(@Req() req: AuthRequest, @Body() body: unknown) {
    return this.webPush.subscribe(actorFrom(req), parse(pushSubscriptionInput, body));
  }
  @Delete('push-subscriptions/:id')
  @HttpCode(204)
  @ApiParam(subscriptionIdParam)
  @ApiNoContentResponse()
  async unsubscribePush(
    @Req() req: AuthRequest,
    @Param('id') subscriptionId: string,
  ): Promise<void> {
    await this.webPush.unsubscribe(actorFrom(req), parse(id, subscriptionId));
  }
  @Post(':id/reads')
  @HttpCode(204)
  @ApiNoContentResponse()
  async read(@Req() req: AuthRequest, @Param('id') notificationId: string): Promise<void> {
    await this.notifications.read(actorFrom(req), parse(id, notificationId));
  }
}
