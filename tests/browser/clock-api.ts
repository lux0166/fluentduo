// Browser tests use a controlled Clock without changing production time rules.
// Start with Node 24: node --import tsx tests/browser/clock-api.ts
// Provision a loopback fluentduo_phase5web_<timestamp>_demo first, on API 3001 / HTTPS 8444.
// Set ALLOW_HANDOVER_JOURNEY=true
// and FLUENTDUO_QA_CLOCK to .data/phase5-clock-<timestamp>.txt containing an ISO instant.
import { readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { createApplication } from '../../apps/api/src/bootstrap/create-app';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';

async function main() {
  const config = new AppConfig();
  const database = new URL(config.env.DATABASE_URL);
  const origin = new URL(config.env.APP_ORIGIN);
  const path = resolve(process.env.FLUENTDUO_QA_CLOCK ?? '');
  if (
    process.env.ALLOW_HANDOVER_JOURNEY !== 'true' ||
    config.env.APP_HOST !== '127.0.0.1' ||
    config.env.PORT !== 3001 ||
    !['localhost', '127.0.0.1'].includes(database.hostname) ||
    !/^\/fluentduo_phase5web_\d+_demo$/.test(database.pathname) ||
    origin.origin !== 'https://localhost:8444' ||
    dirname(path) !== resolve('.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(path))
  )
    throw new Error('An explicitly enabled, isolated loopback browser demo is required.');
  class BrowserClock extends Clock {
    override now() {
      const value = new Date(readFileSync(path, 'utf8').trim());
      if (!Number.isFinite(value.getTime())) throw new Error('Invalid browser test time.');
      return value;
    }
  }
  const app = await createApplication(config, new BrowserClock());
  await app.listen(config.env.PORT, config.env.APP_HOST);
  console.log('Clock-controlled browser test API ready.');
}
void main().catch(() => {
  console.error('Browser test API could not start; verify its isolated environment.');
  process.exitCode = 1;
});
