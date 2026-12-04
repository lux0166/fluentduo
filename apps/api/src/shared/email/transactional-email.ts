import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppConfig } from '../config/app-config';
import type { SqlClient } from '../database/database';
import { AppError } from '../errors/app-error';

export interface RenderedEmail {
  subject: string;
  text: string;
  html: string;
}

export interface EmailFactRow {
  label: string;
  value: string;
}

export interface EmailCta {
  label: string;
  href: string;
}

export interface BrandedEmailLayoutInput {
  preheader: string;
  eyebrow: string;
  title: string;
  greeting?: string;
  paragraphs: string[];
  facts?: EmailFactRow[];
  calloutHtml?: string;
  cta?: EmailCta | null;
  note?: string;
  appOrigin: string;
}

export interface LessonScheduleEmailItem {
  startsAt: Date | string;
  endsAt: Date | string;
  meetingUrl: string | null;
}

export interface TransactionalEmailPayload {
  idempotencyKey: string;
  localFilename?: string;
  dedupeKey: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface PaymentEmailRecipient {
  studentId: string;
  studentName: string;
  studentEmail: string;
  courseTitle: string | null;
}

export interface LessonEmailParticipants {
  teacherName: string;
  teacherEmail: string;
  studentName: string;
  studentEmail: string;
  courseTitle: string | null;
}

export type EmailDeliveryOutcome = 'sent' | 'skipped' | 'failed';

export function isTransactionalEmailEnabled(config?: AppConfig): config is AppConfig {
  return Boolean(config && config.env.SIGNUP_EMAIL_TRANSPORT !== 'disabled');
}

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const VIETNAM_TZ = 'Asia/Ho_Chi_Minh';

export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

export function safeHttpsHref(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function isDeliverableResendEmail(email: string): boolean {
  const normalized = email.trim().toLowerCase();
  const atIndex = normalized.indexOf('@');
  if (atIndex <= 0 || atIndex !== normalized.lastIndexOf('@')) return false;
  const domain = normalized.slice(atIndex + 1);
  if (!domain || domain.includes(' ') || !domain.includes('.')) return false;
  if (domain === 'invalid' || domain.endsWith('.invalid')) return false;
  return true;
}

function toValidDate(value: Date | string): Date | null {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatVietnamDateTimeRange(startsAt: Date | string, endsAt: Date | string): string {
  const start = toValidDate(startsAt);
  const end = toValidDate(endsAt);
  if (!start || !end) return 'Thời gian đang cập nhật';

  const timeFormatter = new Intl.DateTimeFormat('vi-VN', {
    timeZone: VIETNAM_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const dateFormatter = new Intl.DateTimeFormat('vi-VN', {
    timeZone: VIETNAM_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
  return `${timeFormatter.format(start)} – ${timeFormatter.format(end)}, ${dateFormatter.format(start)} (GMT+7)`;
}

export function formatVnd(amountVnd: number): string {
  const safeAmount = Number.isFinite(amountVnd) ? Math.round(amountVnd) : 0;
  return `${new Intl.NumberFormat('vi-VN').format(safeAmount)} VNĐ`;
}

function sanitizeLocalFilename(rawKey: string): string {
  const sanitized = rawKey.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '');
  const trimmed = sanitized.slice(0, 120) || randomUUID();
  return trimmed.endsWith('.json') ? trimmed : `${trimmed}.json`;
}

export function renderBrandedEmailLayout(input: BrandedEmailLayoutInput): string {
  const safeAppHref = safeHttpsHref(input.appOrigin);
  const safeCtaHref = input.cta ? safeHttpsHref(input.cta.href) : null;
  const ctaLabel = input.cta ? escapeHtml(input.cta.label) : '';

  const paragraphsHtml = input.paragraphs
    .map(
      (paragraph) =>
        `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#1E293B;">${escapeHtml(paragraph)}</p>`,
    )
    .join('');

  const factsHtml =
    input.facts && input.facts.length > 0
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;border-collapse:collapse;background-color:#FAF8F5;border:1px solid #E7E2DA;border-radius:10px;">
          ${input.facts
            .map(
              (fact, index) => `<tr>
                <td style="padding:11px 16px;font-size:13px;font-weight:600;color:#64748B;width:36%;vertical-align:top;${index > 0 ? 'border-top:1px solid #E7E2DA;' : ''}">${escapeHtml(fact.label)}</td>
                <td style="padding:11px 16px;font-size:14px;font-weight:600;color:#0F244A;vertical-align:top;${index > 0 ? 'border-top:1px solid #E7E2DA;' : ''}">${escapeHtml(fact.value)}</td>
              </tr>`,
            )
            .join('')}
        </table>`
      : '';

  const ctaHtml =
    safeCtaHref && ctaLabel
      ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:22px 0 14px 0;">
          <tr>
            <td align="center" bgcolor="#B93822" style="border-radius:8px;background-color:#B93822;">
              <a href="${escapeHtml(safeCtaHref)}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 24px;font-size:15px;font-weight:700;color:#FFFFFF;text-decoration:none;border-radius:8px;">${ctaLabel}</a>
            </td>
          </tr>
        </table>
        <p style="margin:0 0 16px 0;font-size:12px;line-height:1.5;color:#64748B;word-break:break-all;">Hoặc mở trực tiếp liên kết: <a href="${escapeHtml(safeCtaHref)}" style="color:#0F244A;text-decoration:underline;">${escapeHtml(safeCtaHref)}</a></p>`
      : '';

  const noteHtml = input.note
    ? `<p style="margin:16px 0 0 0;padding-top:14px;border-top:1px solid #E7E2DA;font-size:13px;line-height:1.55;color:#64748B;">${escapeHtml(input.note)}</p>`
    : '';

  const footerLink = safeAppHref
    ? `<a href="${escapeHtml(safeAppHref)}" style="color:#0F244A;font-weight:600;text-decoration:none;">${escapeHtml(safeAppHref.replace(/\/$/, ''))}</a>`
    : 'FluentDuo';

  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(input.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#FAF8F5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1E293B;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(input.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#FAF8F5;padding:28px 14px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
          <tr>
            <td style="padding:0 4px 16px 4px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="font-size:22px;font-weight:800;letter-spacing:-0.02em;color:#0F244A;">Fluent<span style="color:#B93822;">Duo</span></td>
                  <td align="right" style="font-size:11px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#B93822;">${escapeHtml(input.eyebrow)}</td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="background-color:#FFFFFF;border:1px solid #E7E2DA;border-radius:12px;padding:28px 26px;">
              <h1 style="margin:0 0 14px 0;font-size:21px;line-height:1.32;font-weight:700;color:#0F244A;">${escapeHtml(input.title)}</h1>
              ${input.greeting ? `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;font-weight:600;color:#0F244A;">${escapeHtml(input.greeting)}</p>` : ''}
              ${paragraphsHtml}
              ${factsHtml}
              ${input.calloutHtml ?? ''}
              ${ctaHtml}
              ${noteHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:16px 8px 0 8px;text-align:center;font-size:12px;line-height:1.5;color:#64748B;">
              Email hệ thống từ ${footerLink} • Nền tảng học tiếng Anh 1-1 trực tuyến.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function renderSignupVerificationEmail(input: {
  verifyUrl: string;
  expiresLabel?: string;
  appOrigin?: string;
}): RenderedEmail {
  const subject = 'Xác minh email đăng ký FluentDuo';
  const expires = input.expiresLabel ?? '1 giờ';
  const appOrigin = input.appOrigin ?? input.verifyUrl;
  const text = [
    'Mở liên kết dưới đây để kích hoạt tài khoản học viên FluentDuo và bắt đầu phỏng vấn đầu vào.',
    input.verifyUrl,
    `Liên kết có hiệu lực trong ${expires}. Nếu bạn không đăng ký FluentDuo, hãy bỏ qua email này.`,
  ].join('\n\n');

  const html = renderBrandedEmailLayout({
    preheader: 'Kích hoạt tài khoản học viên FluentDuo của bạn.',
    eyebrow: 'Xác minh tài khoản',
    title: subject,
    greeting: 'Chào mừng bạn đến với FluentDuo!',
    paragraphs: [
      'Nhấn nút bên dưới để xác minh email, kích hoạt tài khoản học viên và bắt đầu phỏng vấn đầu vào.',
    ],
    facts: [{ label: 'Thời hạn liên kết', value: expires }],
    cta: { label: 'Xác minh email & kích hoạt', href: input.verifyUrl },
    note: 'Nếu bạn không thực hiện đăng ký trên FluentDuo, bạn có thể bỏ qua email này một cách an toàn.',
    appOrigin,
  });

  return { subject, text, html };
}

export function renderNotificationReminderEmail(input: {
  title: string;
  body: string;
  appOrigin: string;
}): RenderedEmail {
  const appUrl = safeHttpsHref(input.appOrigin);
  const text = appUrl ? `${input.body}\n\nXem chi tiết tại FluentDuo: ${appUrl}` : input.body;
  const html = renderBrandedEmailLayout({
    preheader: input.body,
    eyebrow: 'Nhắc lịch học',
    title: input.title,
    paragraphs: [input.body],
    cta: appUrl ? { label: 'Mở lịch học FluentDuo', href: appUrl } : null,
    note: 'Vui lòng chuẩn bị kết nối internet ổn định và vào phòng học trước giờ bắt đầu 5 phút.',
    appOrigin: input.appOrigin,
  });

  return {
    subject: input.title,
    text,
    html,
  };
}

export function renderLessonScheduledEmail(input: {
  kind: 'booked' | 'rescheduled' | 'series';
  recipientRole: 'student' | 'teacher';
  recipientName: string;
  counterpartName: string;
  courseTitle: string | null;
  lessons: LessonScheduleEmailItem[];
  appOrigin: string;
}): RenderedEmail {
  const isSeries = input.kind === 'series' && input.lessons.length > 1;
  const subject =
    input.kind === 'rescheduled'
      ? 'Xác nhận đổi lịch buổi học FluentDuo'
      : isSeries
        ? `Xác nhận chuỗi ${input.lessons.length} buổi học FluentDuo`
        : 'Xác nhận đặt lịch buổi học FluentDuo';

  const eyebrow =
    input.kind === 'rescheduled'
      ? 'Đổi lịch học'
      : isSeries
        ? 'Chuỗi buổi học'
        : 'Đặt lịch thành công';

  const counterpartLabel = input.recipientRole === 'student' ? 'Giảng viên' : 'Học viên';
  const firstLesson = input.lessons[0];
  const primaryMeetHref =
    input.lessons.length === 1 && firstLesson ? safeHttpsHref(firstLesson.meetingUrl) : null;
  const fallbackAppHref = safeHttpsHref(input.appOrigin);

  const facts: EmailFactRow[] = [
    { label: counterpartLabel, value: input.counterpartName },
    ...(input.courseTitle ? [{ label: 'Khóa học', value: input.courseTitle }] : []),
    ...(input.lessons.length === 1 && firstLesson
      ? [
          {
            label: 'Thời gian học',
            value: formatVietnamDateTimeRange(firstLesson.startsAt, firstLesson.endsAt),
          },
          {
            label: 'Phòng học',
            value: primaryMeetHref ? 'Google Meet sẵn sàng' : 'Cập nhật trong lịch học FluentDuo',
          },
        ]
      : [{ label: 'Số buổi đã đặt', value: `${input.lessons.length} buổi học hàng tuần` }]),
  ];

  const seriesCalloutHtml =
    input.lessons.length > 1
      ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:16px 0;border-collapse:collapse;border:1px solid #E7D6C8;border-radius:10px;background-color:#FAF6F0;">
          <tr>
            <td style="padding:12px 16px;font-size:13px;font-weight:700;color:#0F244A;border-bottom:1px solid #E7D6C8;">Danh sách buổi học &amp; link Google Meet</td>
          </tr>
          ${input.lessons
            .map((item, idx) => {
              const safeMeet = safeHttpsHref(item.meetingUrl);
              const range = formatVietnamDateTimeRange(item.startsAt, item.endsAt);
              return `<tr>
                <td style="padding:10px 16px;font-size:13px;color:#1E293B;${idx > 0 ? 'border-top:1px solid #E7E2DA;' : ''}">
                  <strong style="color:#0F244A;">Buổi ${idx + 1}:</strong> ${escapeHtml(range)}<br/>
                  ${
                    safeMeet
                      ? `<a href="${escapeHtml(safeMeet)}" target="_blank" rel="noopener noreferrer" style="color:#B93822;font-weight:700;text-decoration:underline;">Tham gia Google Meet</a>`
                      : '<span style="color:#64748B;">Link phòng học hiển thị trong lịch học FluentDuo</span>'
                  }
                </td>
              </tr>`;
            })
            .join('')}
        </table>`
      : '';

  const introParagraph =
    input.kind === 'rescheduled'
      ? 'Buổi học của bạn vừa được chuyển sang khung giờ mới và đã cập nhật trên lịch FluentDuo.'
      : isSeries
        ? `Chuỗi ${input.lessons.length} buổi học hàng tuần của bạn đã được xác nhận thành công.`
        : 'Buổi học của bạn đã được xác nhận. Bạn có thể dùng liên kết bên dưới để tham gia lớp học đúng giờ.';

  const cta: EmailCta | null = primaryMeetHref
    ? { label: 'Tham gia Google Meet', href: primaryMeetHref }
    : fallbackAppHref
      ? { label: 'Xem lịch học trên FluentDuo', href: fallbackAppHref }
      : null;

  const textLines = [
    `Xin chào ${input.recipientName},`,
    introParagraph,
    `${counterpartLabel}: ${input.counterpartName}`,
    ...(input.courseTitle ? [`Khóa học: ${input.courseTitle}`] : []),
    ...input.lessons.map((item, idx) => {
      const range = formatVietnamDateTimeRange(item.startsAt, item.endsAt);
      const safeMeet = safeHttpsHref(item.meetingUrl);
      const prefix = input.lessons.length > 1 ? `Buổi ${idx + 1}` : 'Thời gian';
      return `${prefix}: ${range}${safeMeet ? ` | Google Meet: ${safeMeet}` : ''}`;
    }),
    ...(fallbackAppHref ? [`Mở FluentDuo: ${fallbackAppHref}`] : []),
  ];

  const html = renderBrandedEmailLayout({
    preheader: `${subject} (${firstLesson ? formatVietnamDateTimeRange(firstLesson.startsAt, firstLesson.endsAt) : ''})`,
    eyebrow,
    title: subject,
    greeting: `Xin chào ${input.recipientName},`,
    paragraphs: [introParagraph],
    facts,
    calloutHtml: seriesCalloutHtml,
    cta,
    note: 'Nếu cần đổi lịch hoặc hủy buổi học, vui lòng thao tác trước giờ học trên FluentDuo theo chính sách trung tâm.',
    appOrigin: input.appOrigin,
  });

  return {
    subject,
    text: textLines.join('\n\n'),
    html,
  };
}

export function renderLessonCancelledEmail(input: {
  recipientRole: 'student' | 'teacher';
  recipientName: string;
  counterpartName: string;
  courseTitle: string | null;
  startsAt: Date | string;
  endsAt: Date | string;
  reason: string;
  policy: 'refundable' | 'late';
  appOrigin: string;
}): RenderedEmail {
  const subject = 'Thông báo hủy buổi học FluentDuo';
  const counterpartLabel = input.recipientRole === 'student' ? 'Giảng viên' : 'Học viên';
  const timeRange = formatVietnamDateTimeRange(input.startsAt, input.endsAt);
  const policyText =
    input.policy === 'refundable'
      ? 'Hoàn lại tín chỉ buổi học về gói học viên'
      : 'Hủy sát giờ (tính tín chỉ theo quy định)';
  const fallbackAppHref = safeHttpsHref(input.appOrigin);

  const html = renderBrandedEmailLayout({
    preheader: `Buổi học ${timeRange} đã được hủy.`,
    eyebrow: 'Cập nhật lịch học',
    title: subject,
    greeting: `Xin chào ${input.recipientName},`,
    paragraphs: ['Một buổi học trong lịch của bạn trên FluentDuo vừa được hủy.'],
    facts: [
      { label: counterpartLabel, value: input.counterpartName },
      ...(input.courseTitle ? [{ label: 'Khóa học', value: input.courseTitle }] : []),
      { label: 'Thời gian buổi học', value: timeRange },
      { label: 'Chính sách tín chỉ', value: policyText },
      { label: 'Lý do', value: input.reason },
    ],
    cta: fallbackAppHref ? { label: 'Mở lịch học FluentDuo', href: fallbackAppHref } : null,
    note: 'Bạn có thể đặt lại khung giờ mới bất cứ lúc nào trên bảng điều khiển FluentDuo.',
    appOrigin: input.appOrigin,
  });

  const text = [
    `Xin chào ${input.recipientName},`,
    'Một buổi học trong lịch của bạn trên FluentDuo vừa được hủy.',
    `${counterpartLabel}: ${input.counterpartName}`,
    `Thời gian: ${timeRange}`,
    `Chính sách tín chỉ: ${policyText}`,
    `Lý do: ${input.reason}`,
    ...(fallbackAppHref ? [`Mở FluentDuo: ${fallbackAppHref}`] : []),
  ].join('\n\n');

  return { subject, text, html };
}

export function renderPaymentConfirmedEmail(input: {
  studentName: string;
  courseTitle: string | null;
  amountVnd: number;
  creditUnits: number;
  remainingCredits?: number | null | undefined;
  reference?: string | null | undefined;
  confirmationSourceLabel: string;
  appOrigin: string;
}): RenderedEmail {
  const subject = 'Xác nhận thanh toán học phí FluentDuo';
  const amountFormatted = formatVnd(input.amountVnd);
  const creditsLabel = `+${input.creditUnits} buổi học`;
  const appHref = safeHttpsHref(input.appOrigin);

  const facts: EmailFactRow[] = [
    ...(input.courseTitle ? [{ label: 'Khóa học', value: input.courseTitle }] : []),
    { label: 'Số tiền đã nhận', value: amountFormatted },
    { label: 'Số buổi được cộng', value: creditsLabel },
    ...(typeof input.remainingCredits === 'number'
      ? [{ label: 'Tổng buổi khả dụng', value: `${input.remainingCredits} buổi` }]
      : []),
    { label: 'Phương thức xác nhận', value: input.confirmationSourceLabel },
    ...(input.reference ? [{ label: 'Mã tham chiếu', value: input.reference }] : []),
  ];

  const html = renderBrandedEmailLayout({
    preheader: `Thanh toán ${amountFormatted} (${creditsLabel}) đã được xác nhận.`,
    eyebrow: 'Xác nhận thanh toán',
    title: subject,
    greeting: `Xin chào ${input.studentName},`,
    paragraphs: [
      `Khoản thanh toán ${amountFormatted} đã được xác nhận thành công. Tài khoản của bạn đã được cộng ${creditsLabel}.`,
    ],
    facts,
    cta: appHref ? { label: 'Đặt lịch học ngay', href: appHref } : null,
    note: 'Nếu có thắc mắc về giao dịch hoặc số buổi học, vui lòng liên hệ đội ngũ hỗ trợ FluentDuo.',
    appOrigin: input.appOrigin,
  });

  const text = [
    `Xin chào ${input.studentName},`,
    `Khoản thanh toán ${amountFormatted} đã được xác nhận thành công và cộng ${creditsLabel} vào khóa học của bạn.`,
    ...(input.courseTitle ? [`Khóa học: ${input.courseTitle}`] : []),
    `Phương thức xác nhận: ${input.confirmationSourceLabel}`,
    ...(input.reference ? [`Mã tham chiếu: ${input.reference}`] : []),
    ...(appHref ? [`Đặt lịch học ngay: ${appHref}`] : []),
  ].join('\n\n');

  return { subject, text, html };
}

export async function deliverEmailInternal(
  env: AppConfig['env'],
  message: TransactionalEmailPayload,
  extraLocalJson?: Record<string, unknown>,
): Promise<EmailDeliveryOutcome> {
  try {
    if (env.SIGNUP_EMAIL_TRANSPORT === 'local' && env.SIGNUP_EMAIL_LOCAL_DIR) {
      await mkdir(env.SIGNUP_EMAIL_LOCAL_DIR, { recursive: true, mode: 0o700 });
      const destination = join(
        env.SIGNUP_EMAIL_LOCAL_DIR,
        message.localFilename ?? sanitizeLocalFilename(message.idempotencyKey),
      );
      const temporary = `${destination}.${randomUUID()}.tmp`;
      try {
        await writeFile(
          temporary,
          JSON.stringify(
            {
              dedupe_key: message.dedupeKey,
              to: message.to,
              subject: message.subject,
              text: message.text,
              html: message.html,
              ...extraLocalJson,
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
      return 'sent';
    }

    if (env.SIGNUP_EMAIL_TRANSPORT === 'resend') {
      if (!env.SIGNUP_EMAIL_API_KEY || !isDeliverableResendEmail(message.to)) {
        return 'skipped';
      }
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${env.SIGNUP_EMAIL_API_KEY}`,
          'Content-Type': 'application/json',
          'Idempotency-Key': message.idempotencyKey,
        },
        body: JSON.stringify({
          from: `FluentDuo <${env.SIGNUP_EMAIL_FROM}>`,
          to: message.to,
          subject: message.subject,
          text: message.text,
          html: message.html,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(7_000),
      });
      await response.body?.cancel();
      return response.ok ? 'sent' : 'failed';
    }
  } catch {
    // Keep recipient addresses, bodies, and provider secrets out of logs; best-effort callers inspect outcome.
    return 'failed';
  }
  return 'skipped';
}

export async function deliverTransactionalEmail(
  env: AppConfig['env'],
  message: TransactionalEmailPayload,
  extraLocalJson?: Record<string, unknown>,
): Promise<EmailDeliveryOutcome> {
  return deliverEmailInternal(env, message, extraLocalJson);
}

export async function deliverStrictSignupEmail(
  env: AppConfig['env'],
  message: TransactionalEmailPayload,
  verifyLinkHref: string,
): Promise<void> {
  const outcome = await deliverEmailInternal(env, message, { link: verifyLinkHref });
  if (outcome !== 'sent') {
    throw new AppError(503, 'SIGNUP_EMAIL_UNAVAILABLE');
  }
}

export async function loadPaymentEmailRecipient(
  db: SqlClient,
  enrollmentId: string,
): Promise<PaymentEmailRecipient | null> {
  const row = (
    await db.query<PaymentEmailRecipient>(
      `SELECT e.student_id AS "studentId",
              s.display_name AS "studentName",
              s.email AS "studentEmail",
              e.course_title_snapshot AS "courseTitle"
       FROM enrollments e
       JOIN users s ON s.id = e.student_id
       WHERE e.id = $1`,
      [enrollmentId],
    )
  ).rows[0];
  return row ?? null;
}

export async function dispatchLessonScheduledEmails(
  env: AppConfig['env'],
  input: {
    kind: 'booked' | 'rescheduled' | 'series';
    targetId: string;
    participants: LessonEmailParticipants;
    lessons: LessonScheduleEmailItem[];
  },
): Promise<void> {
  if (env.SIGNUP_EMAIL_TRANSPORT === 'disabled' || input.lessons.length === 0) return;
  const targets: Array<{
    role: 'student' | 'teacher';
    to: string;
    recipientName: string;
    counterpartName: string;
  }> = [
    {
      role: 'student',
      to: input.participants.studentEmail,
      recipientName: input.participants.studentName,
      counterpartName: input.participants.teacherName,
    },
    {
      role: 'teacher',
      to: input.participants.teacherEmail,
      recipientName: input.participants.teacherName,
      counterpartName: input.participants.studentName,
    },
  ];
  for (const target of targets) {
    const rendered = renderLessonScheduledEmail({
      kind: input.kind,
      recipientRole: target.role,
      recipientName: target.recipientName,
      counterpartName: target.counterpartName,
      courseTitle: input.participants.courseTitle,
      lessons: input.lessons,
      appOrigin: env.APP_ORIGIN,
    });
    const dedupeKey = `lesson:${input.targetId}:${input.kind}:email:${target.role}`;
    await deliverTransactionalEmail(env, {
      idempotencyKey: `fluentduo/${input.kind}/${input.targetId}/${target.role}`,
      dedupeKey,
      to: target.to,
      ...rendered,
    });
  }
}

export async function dispatchLessonCancelledEmails(
  env: AppConfig['env'],
  input: {
    lessonId: string;
    participants: LessonEmailParticipants;
    startsAt: Date | string;
    endsAt: Date | string;
    reason: string;
    policy: 'refundable' | 'late';
  },
): Promise<void> {
  if (env.SIGNUP_EMAIL_TRANSPORT === 'disabled') return;
  const targets: Array<{
    role: 'student' | 'teacher';
    to: string;
    recipientName: string;
    counterpartName: string;
  }> = [
    {
      role: 'student',
      to: input.participants.studentEmail,
      recipientName: input.participants.studentName,
      counterpartName: input.participants.teacherName,
    },
    {
      role: 'teacher',
      to: input.participants.teacherEmail,
      recipientName: input.participants.teacherName,
      counterpartName: input.participants.studentName,
    },
  ];
  for (const target of targets) {
    const rendered = renderLessonCancelledEmail({
      recipientRole: target.role,
      recipientName: target.recipientName,
      counterpartName: target.counterpartName,
      courseTitle: input.participants.courseTitle,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      reason: input.reason,
      policy: input.policy,
      appOrigin: env.APP_ORIGIN,
    });
    await deliverTransactionalEmail(env, {
      idempotencyKey: `fluentduo/cancelled/${input.lessonId}/${target.role}`,
      dedupeKey: `lesson:${input.lessonId}:cancelled:email:${target.role}`,
      to: target.to,
      ...rendered,
    });
  }
}

export async function dispatchPaymentConfirmedEmail(
  db: SqlClient,
  env: AppConfig['env'],
  input: {
    paymentId: string;
    enrollmentId: string;
    amountVnd: number;
    creditUnits: number;
    remainingCredits?: number | null | undefined;
    reference?: string | null | undefined;
    confirmationSourceLabel: string;
  },
): Promise<void> {
  if (env.SIGNUP_EMAIL_TRANSPORT === 'disabled') return;
  try {
    const recipient = await loadPaymentEmailRecipient(db, input.enrollmentId);
    if (!recipient) return;
    const rendered = renderPaymentConfirmedEmail({
      studentName: recipient.studentName,
      courseTitle: recipient.courseTitle,
      amountVnd: input.amountVnd,
      creditUnits: input.creditUnits,
      remainingCredits: input.remainingCredits,
      reference: input.reference,
      confirmationSourceLabel: input.confirmationSourceLabel,
      appOrigin: env.APP_ORIGIN,
    });
    await deliverTransactionalEmail(env, {
      idempotencyKey: `fluentduo/payment/${input.paymentId}/confirmed`,
      dedupeKey: `payment:${input.paymentId}:confirmed:email`,
      to: recipient.studentEmail,
      ...rendered,
    });
  } catch {
    // Post-commit payment confirmation email must never fail settled billing operations.
  }
}
