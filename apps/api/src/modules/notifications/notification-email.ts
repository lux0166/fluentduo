import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppConfig } from '../../shared/config/app-config';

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
  try {
    if (env.SIGNUP_EMAIL_TRANSPORT === 'local' && env.SIGNUP_EMAIL_LOCAL_DIR) {
      await mkdir(env.SIGNUP_EMAIL_LOCAL_DIR, { recursive: true, mode: 0o700 });
      const destination = join(
        env.SIGNUP_EMAIL_LOCAL_DIR,
        `notification-${message.notificationId}.json`,
      );
      const temporary = `${destination}.${randomUUID()}.tmp`;
      try {
        await writeFile(
          temporary,
          JSON.stringify(
            {
              notification_id: message.notificationId,
              dedupe_key: message.dedupeKey,
              to: message.to,
              subject: message.subject,
              text: message.text,
            },
            null,
            2,
          ),
          { mode: 0o600, flag: 'wx' },
        );
        await rename(temporary, destination);
      } finally {
        await unlink(temporary).catch(() => undefined);
      }
      return;
    }
    if (env.SIGNUP_EMAIL_TRANSPORT === 'resend') {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.SIGNUP_EMAIL_API_KEY}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': `fluentduo/notification/${message.notificationId}`,
        },
        body: JSON.stringify({
          from: `FluentDuo <${env.SIGNUP_EMAIL_FROM}>`,
          to: message.to,
          subject: message.subject,
          text: message.text,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(7_000),
      });
      await response.body?.cancel();
    }
  } catch {
    // Best-effort outbound mail: never fail DB notification delivery or log PII/credentials.
  }
}
