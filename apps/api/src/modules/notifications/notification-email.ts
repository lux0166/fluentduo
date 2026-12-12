import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppConfig } from '../../shared/config/app-config';
import {
  deliverTransactionalEmail,
  isDeliverableResendEmail,
  renderNotificationReminderEmail,
} from '../../shared/email/transactional-email';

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
  appOrigin?: string,
): { text: string; html: string } {
  const customText = typeof payload.text === 'string' && payload.text.trim() ? payload.text : null;
  const trimmedSubject = subject.trim();
  const rawTitle =
    typeof payload.title === 'string' && payload.title.trim() ? payload.title.trim() : null;
  const title = rawTitle ?? trimmedSubject;
  const distinctTitle = rawTitle && rawTitle !== trimmedSubject ? rawTitle : null;
  const body = typeof payload.body === 'string' && payload.body.trim() ? payload.body.trim() : '';
  const rawActionUrl =
    typeof payload.action_url === 'string' && payload.action_url.trim()
      ? payload.action_url.trim()
      : null;
  const trimmedOrigin =
    typeof appOrigin === 'string' && /^https?:\/\//i.test(appOrigin.trim())
      ? appOrigin.trim().replace(/\/+$/, '')
      : null;
  const actionUrl =
    rawActionUrl && rawActionUrl.startsWith('/') && !rawActionUrl.startsWith('//') && trimmedOrigin
      ? `${trimmedOrigin}${rawActionUrl}`
      : rawActionUrl;
  const isClickableHref = Boolean(actionUrl && /^https?:\/\//i.test(actionUrl));

  const lines = customText
    ? [customText]
    : [title, body, ...(actionUrl ? [`Xem chi tiết: ${actionUrl}`] : [])].filter(Boolean);
  const text = lines.join('\n\n');

  const htmlParagraphs = customText
    ? [
        `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#1E293B;">${escapeHtml(customText)}</p>`,
      ]
    : [
        distinctTitle
          ? `<p style="margin:0 0 12px;font-size:15px;font-weight:600;line-height:1.5;color:#0F244A;">${escapeHtml(distinctTitle)}</p>`
          : '',
        body
          ? `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#1E293B;">${escapeHtml(body)}</p>`
          : '',
        actionUrl
          ? isClickableHref
            ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:20px 0 14px;"><tr><td align="center" bgcolor="#0F766E" style="border-radius:8px;background-color:#0F766E;"><a href="${escapeHtml(actionUrl)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:8px;">Xem chi tiết</a></td></tr></table><p style="margin:0 0 14px;font-size:12px;line-height:1.5;color:#64748B;word-break:break-all;">Hoặc mở trực tiếp: <a href="${escapeHtml(actionUrl)}" style="color:#0F766E;text-decoration:underline;">${escapeHtml(actionUrl)}</a></p>`
            : `<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">${escapeHtml(`Xem chi tiết: ${actionUrl}`)}</p>`
          : '',
      ].filter(Boolean);
  const html = [
    `<div data-template="${escapeHtml(templateKey)}" style="background-color:#FAF8F5;padding:24px 12px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;">`,
    '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto;">',
    '<tr><td style="padding:0 4px 14px;font-size:20px;font-weight:800;letter-spacing:-0.02em;color:#0F244A;">Fluent<span style="color:#B93822;">Duo</span></td></tr>',
    '<tr><td style="background-color:#FFFFFF;border:1px solid #E7E2DA;border-radius:12px;padding:24px;">',
    `<h2 style="margin:0 0 14px;font-size:19px;line-height:1.35;color:#0F244A;">${escapeHtml(trimmedSubject)}</h2>`,
    htmlParagraphs.join(''),
    '<hr style="border:none;border-top:1px solid #E7E2DA;margin:20px 0 14px;" />',
    '<p style="margin:0;font-size:12px;line-height:1.5;color:#64748B;">Email được gửi tự động từ hệ thống FluentDuo.</p>',
    '</td></tr>',
    '</table>',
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
  const rendered = renderOutboxEmailContent(
    message.templateKey,
    message.subject,
    message.payload,
    env.APP_ORIGIN,
  );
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
    if (!isDeliverableResendEmail(message.to)) {
      return { providerMessageId: 'skipped:undeliverable' };
    }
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
