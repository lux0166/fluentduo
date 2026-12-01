import type { AppConfig } from '../../shared/config/app-config';
import {
  deliverTransactionalEmail,
  renderNotificationReminderEmail,
} from '../../shared/email/transactional-email';

export interface NotificationEmailMessage {
  notificationId: string;
  dedupeKey: string;
  to: string;
  subject: string;
  text: string;
}

export async function deliverNotificationEmail(
  env: AppConfig['env'],
  message: NotificationEmailMessage,
): Promise<void> {
  if (env.SIGNUP_EMAIL_TRANSPORT === 'disabled') return;
  const rendered = renderNotificationReminderEmail({
    title: message.subject,
    body: message.text,
    appOrigin: env.APP_ORIGIN,
  });
  await deliverTransactionalEmail(
    env,
    {
      idempotencyKey: `fluentduo/notification/${message.notificationId}`,
      localFilename: `notification-${message.notificationId}.json`,
      dedupeKey: message.dedupeKey,
      to: message.to,
      subject: rendered.subject,
      text: rendered.text,
      html: rendered.html,
    },
    { notification_id: message.notificationId },
  );
}
