import { createHash, X509Certificate } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from '@playwright/test';

// Playwright's automatic AI error snapshot includes password input values.
// Keep failure diagnostics and deliberate screenshots without that page snapshot.
process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';

const certificatePath = process.env.FLUENTDUO_WEB_CERT;
const certificate = certificatePath
  ? new X509Certificate(readFileSync(certificatePath))
  : undefined;
const pin = certificate
  ? createHash('sha256')
      .update(certificate.publicKey.export({ type: 'spki', format: 'der' }))
      .digest('base64')
  : undefined;

export default defineConfig({
  testDir: './tests',
  timeout: 90_000,
  workers: 1,
  use: {
    baseURL: process.env.APP_ORIGIN ?? 'https://localhost:8443',
    viewport: { width: 1440, height: 1024 },
    launchOptions: {
      ...(process.env.FLUENTDUO_CHROMIUM && { executablePath: process.env.FLUENTDUO_CHROMIUM }),
      ...(pin && { args: ['--ignore-certificate-errors-spki-list=' + pin] }),
    },
  },
});
