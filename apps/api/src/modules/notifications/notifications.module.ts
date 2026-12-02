import { Module } from '@nestjs/common';
import { AdminEmailOutboxController } from './admin-email-outbox.controller';
import { EmailOutboxService } from './email-outbox.service';
import { EmailOutboxRepository } from './infrastructure/email-outbox.repository';
import { NotificationsRepository } from './infrastructure/notifications.repository';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { WebPushService } from './web-push.service';

export const NOTIFICATIONS_CONTROLLERS = [NotificationsController, AdminEmailOutboxController];

export const NOTIFICATIONS_PROVIDERS = [
  NotificationsService,
  NotificationsRepository,
  EmailOutboxService,
  EmailOutboxRepository,
  WebPushService,
];

@Module({
  controllers: NOTIFICATIONS_CONTROLLERS,
  providers: NOTIFICATIONS_PROVIDERS,
  exports: [NotificationsService, EmailOutboxService, WebPushService],
})
export class NotificationsModule {}
