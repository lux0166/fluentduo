import type { AppConfig } from '../../shared/config/app-config';
import {
  deliverStrictSignupEmail,
  renderSignupVerificationEmail,
} from '../../shared/email/transactional-email';

export async function deliverSignupEmail(
  env: AppConfig['env'],
  message: { admissionId: string; to: string; token: string; deliveryKey: string },
): Promise<void> {
  const link = new URL('/xac-minh-email', env.APP_ORIGIN);
  link.hash = new URLSearchParams({ token: message.token }).toString();
  const rendered = renderSignupVerificationEmail({
    verifyUrl: link.href,
    appOrigin: env.APP_ORIGIN,
  });
  await deliverStrictSignupEmail(
    env,
    {
      idempotencyKey: `fluentduo/signup/${message.admissionId}/${message.deliveryKey}`,
      localFilename: `${message.admissionId}.json`,
      dedupeKey: `signup:${message.admissionId}:${message.deliveryKey}`,
      to: message.to,
      ...rendered,
    },
    link.href,
  );
}
