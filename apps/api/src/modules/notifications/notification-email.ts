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

export interface OutboxEmailMessage {
  outboxId: string;
  dedupeKey: string | null;
  to: string;
  templateKey: string;
  subject: string;
  payload: Record<string, unknown>;
}

export interface OutboxSendResult {
  providerMessageId: string | null;
}

export class OutboxDeliveryError extends Error {
  constructor(readonly safeCode: string) {
    super(safeCode);
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function renderOutboxEmailContent(
  templateKey: string,
  subject: string,
  payload: Record<string, unknown>,
): { text: string; html: string } {
  const customText = typeof payload.text === 'string' && payload.text.trim() ? payload.text : null;
  const title =
    typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : subject;
  const body = typeof payload.body === 'string' && payload.body.trim() ? payload.body.trim() : '';
  const actionUrl =
    typeof payload.action_url === 'string' && payload.action_url.trim()
      ? payload.action_url.trim()
      : null;

  const lines = customText
    ? [customText]
    : [title, body, ...(actionUrl ? [`Xem chi tiết: ${actionUrl}`] : [])].filter(Boolean);
  const text = lines.join('\n\n');

  const htmlParagraphs = lines
    .map((line) => `<p style="margin:0 0 12px;line-height:1.6;">${escapeHtml(line)}</p>`)
    .join('');
  const html = [
    `<div data-template="${escapeHtml(templateKey)}" style="font-family:Arial,sans-serif;color:#111827;max-width:600px;margin:0 auto;padding:24px;">`,
    `<h2 style="margin:0 0 16px;font-size:18px;color:#0f172a;">${escapeHtml(subject)}</h2>`,
    htmlParagraphs,
    '<hr style="border:none;border-top:1px solid #e5e7eb;margin:20px 0;" />',
    '<p style="margin:0;font-size:12px;color:#6b7280;">Email được gửi tự động từ hệ thống FluentDuo.</p>',
    '</div>',
  ].join('');

  return { text, html };
}

async function writeLocalEmailFile(
  localDir: string,
  fileName: string,
  content: Record<string, unknown>,
): Promise<void> {
  await mkdir(localDir, { recursive: true, mode: 0o700 });
  const destination = join(localDir, fileName);
  const temporary = `${destination}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(content, null, 2), { mode: 0o600, flag: 'wx' });
    await rename(temporary, destination);
  } finally {
    await unlink(temporary).catch(() => undefined);
  }
}

async function sendViaResend(
  env: AppConfig['env'],
  input: {
    idempotencyKey: string;
    to: string;
    subject: string;
    text: string;
    html?: string;
  },
): Promise<{ ok: boolean; status: number; id: string | null }> {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.SIGNUP_EMAIL_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': input.idempotencyKey,
    },
    body: JSON.stringify({
      from: `FluentDuo <${env.SIGNUP_EMAIL_FROM}>`,
      to: input.to,
      subject: input.subject,
      text: input.text,
      ...(input.html ? { html: input.html } : {}),
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(7_000),
  });
  if (!response.ok) {
    await response.body?.cancel();
    return { ok: false, status: response.status, id: null };
  }
  const parsed = (await response.json().catch(() => null)) as { id?: unknown } | null;
  return {
    ok: true,
    status: response.status,
    id: typeof parsed?.id === 'string' ? parsed.id : null,
  };
}

export async function sendOutboxEmail(
  env: AppConfig['env'],
  message: OutboxEmailMessage,
): Promise<OutboxSendResult> {
  if (env.SIGNUP_EMAIL_TRANSPORT === 'disabled') {
    throw new OutboxDeliveryError('EMAIL_TRANSPORT_DISABLED');
  }
  const rendered = renderOutboxEmailContent(message.templateKey, message.subject, message.payload);
  if (env.SIGNUP_EMAIL_TRANSPORT === 'local' && env.SIGNUP_EMAIL_LOCAL_DIR) {
    try {
      await writeLocalEmailFile(env.SIGNUP_EMAIL_LOCAL_DIR, `outbox-${message.outboxId}.json`, {
        outbox_id: message.outboxId,
        dedupe_key: message.dedupeKey,
        template_key: message.templateKey,
        to: message.to,
        subject: message.subject,
        text: rendered.text,
        html: rendered.html,
      });
      return { providerMessageId: `local:${message.outboxId}` };
    } catch {
      throw new OutboxDeliveryError('LOCAL_MAIL_WRITE_FAILED');
    }
  }
  if (env.SIGNUP_EMAIL_TRANSPORT === 'resend') {
    let result: { ok: boolean; status: number; id: string | null };
    try {
      result = await sendViaResend(env, {
        idempotencyKey: `fluentduo/outbox/${message.outboxId}`,
        to: message.to,
        subject: message.subject,
        text: rendered.text,
        html: rendered.html,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'TimeoutError') {
        throw new OutboxDeliveryError('RESEND_TIMEOUT');
      }
      throw new OutboxDeliveryError('RESEND_NETWORK_ERROR');
    }
    if (!result.ok) {
      throw new OutboxDeliveryError(`RESEND_HTTP_${result.status}`);
    }
    return { providerMessageId: result.id };
  }
  throw new OutboxDeliveryError('EMAIL_TRANSPORT_UNAVAILABLE');
}

export async function deliverNotificationEmail(
  env: AppConfig['env'],
  message: NotificationEmailMessage,
): Promise<void> {
  if (env.SIGNUP_EMAIL_TRANSPORT === 'disabled') return;
  try {
    if (env.SIGNUP_EMAIL_TRANSPORT === 'local' && env.SIGNUP_EMAIL_LOCAL_DIR) {
      await writeLocalEmailFile(
        env.SIGNUP_EMAIL_LOCAL_DIR,
        `notification-${message.notificationId}.json`,
        {
          notification_id: message.notificationId,
          dedupe_key: message.dedupeKey,
          to: message.to,
          subject: message.subject,
          text: message.text,
        },
      );
      return;
    }
    if (env.SIGNUP_EMAIL_TRANSPORT === 'resend') {
      await sendViaResend(env, {
        idempotencyKey: `fluentduo/notification/${message.notificationId}`,
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
    }
  } catch {
    // Best-effort outbound mail: never fail DB notification delivery or log PII/credentials.
  }
}
