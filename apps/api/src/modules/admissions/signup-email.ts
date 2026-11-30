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
  const subject = 'Xác minh email đăng ký FluentDuo';
  const text = [
    'Mở liên kết dưới đây và nhập mật khẩu bạn đã chọn để kích hoạt tài khoản học viên.',
    link.href,
    'Liên kết có hiệu lực trong 1 giờ. Nếu bạn không đăng ký FluentDuo, hãy bỏ qua email này.',
  ].join('\n\n');
  try {
    if (env.SIGNUP_EMAIL_TRANSPORT === 'local' && env.SIGNUP_EMAIL_LOCAL_DIR) {
      await mkdir(env.SIGNUP_EMAIL_LOCAL_DIR, { recursive: true, mode: 0o700 });
      const destination = join(env.SIGNUP_EMAIL_LOCAL_DIR, message.admissionId + '.json');
      const temporary = destination + '.' + randomUUID() + '.tmp';
      try {
        await writeFile(
          temporary,
          JSON.stringify({ to: message.to, subject, link: link.href }, null, 2),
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
          subject,
          text,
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
