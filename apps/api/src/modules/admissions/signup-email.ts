import { randomUUID } from 'node:crypto';
import { mkdir, rename, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { AppConfig } from '../../shared/config/app-config';
import { AppError } from '../../shared/errors/app-error';

export async function deliverSignupEmail(
  env: AppConfig['env'],
  message: { admissionId: string; to: string; token: string; deliveryKey: string },
): Promise<void> {
  const link = new URL('/xac-minh-email', env.APP_ORIGIN);
  link.hash = new URLSearchParams({ token: message.token }).toString();
  const content = signupEmailContent(link);
  try {
    if (env.SIGNUP_EMAIL_TRANSPORT === 'local' && env.SIGNUP_EMAIL_LOCAL_DIR) {
      await mkdir(env.SIGNUP_EMAIL_LOCAL_DIR, { recursive: true, mode: 0o700 });
      const destination = join(env.SIGNUP_EMAIL_LOCAL_DIR, message.admissionId + '.json');
      const temporary = destination + '.' + randomUUID() + '.tmp';
      try {
        await writeFile(
          temporary,
          JSON.stringify({ to: message.to, link: link.href, ...content }, null, 2),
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
          'Idempotency-Key': `fluentduo/signup/${message.admissionId}/${message.deliveryKey}`,
        },
        body: JSON.stringify({
          from: `FluentDuo <${env.SIGNUP_EMAIL_FROM}>`,
          to: message.to,
          ...content,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(7_000),
      });
      await response.body?.cancel();
      if (response.ok) return;
    }
  } catch {
    // Keep recipient addresses, message bodies and provider credentials out of error logs.
  }
  throw new AppError(503, 'SIGNUP_EMAIL_UNAVAILABLE');
}

function signupEmailContent(link: URL) {
  const subject = 'Xác minh email đăng ký FluentDuo';
  const title = 'Xác minh email của bạn';
  const instructions =
    'Mở trang xác minh và nhập mật khẩu bạn vừa đặt để kích hoạt tài khoản học viên.';
  const expiry = 'Liên kết có hiệu lực trong 1 giờ.';
  const ignore = 'Nếu bạn không đăng ký FluentDuo, bạn có thể bỏ qua email này.';
  const href = link.href.replaceAll('&', '&amp;').replaceAll('"', '&quot;');
  const text = [title, instructions, link.href, expiry, ignore].join('\n\n');
  const html = `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <style>
    @media (prefers-color-scheme:dark) {
      .canvas { background-color:#101726 !important; }
      .card { background-color:#192335 !important; border-color:#35465e !important; }
      .ink,.wordmark { color:#f8f9ff !important; }
      .wordmark-accent { color:#ff9a83 !important; }
      .muted { color:#cfdaeb !important; }
      .notice { background-color:#27374e !important; }
    }
  </style>
</head>
<body class="canvas" style="margin:0;padding:0;background-color:#f6f7f1;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="canvas" style="background-color:#f6f7f1;">
    <tr><td align="center" style="padding:28px 16px;">
      <!--[if mso]><table role="presentation" width="560"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="card" style="width:100%;max-width:560px;background-color:#ffffff;border:1px solid #d9e0e8;border-radius:12px;">
        <tr><td style="padding:28px 24px;">
          <p class="wordmark" style="margin:0 0 24px;color:#101c46;font-size:24px;line-height:30px;font-weight:bold;">Fluent<span class="wordmark-accent" style="color:#b6331e;">Duo</span></p>
          <h1 class="ink" style="margin:0 0 12px;color:#101c46;font-size:27px;line-height:34px;">${title}</h1>
          <p class="muted" style="margin:0 0 22px;color:#36526b;font-size:16px;line-height:25px;">${instructions}</p>
          <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 22px;">
            <tr><td bgcolor="#b6331e" style="background-color:#b6331e;border-radius:6px;mso-padding-alt:14px 20px;">
              <a href="${href}" style="display:inline-block;padding:14px 20px;color:#ffffff;font-size:16px;font-weight:bold;line-height:20px;text-decoration:none;mso-padding-alt:0;">Xác minh email</a>
            </td></tr>
          </table>
          <p class="notice ink" style="margin:0 0 16px;padding:12px 14px;background-color:#f0f4f7;border-radius:6px;color:#101c46;font-size:14px;line-height:21px;">${expiry}</p>
          <p class="muted" style="margin:0;color:#36526b;font-size:14px;line-height:22px;">${ignore}</p>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>`;
  return { subject, html, text };
}
