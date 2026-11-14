// Browser tests use a controlled Clock without changing production time rules.
// Start with Node 24: node --import tsx tests/browser/clock-api.ts
// Provision a loopback fluentduo_phase5web_<timestamp>_demo first, on API 3001 / HTTPS 8444.
// Set ALLOW_HANDOVER_JOURNEY=true
// and FLUENTDUO_QA_CLOCK to .data/phase5-clock-<timestamp>.txt containing an ISO instant.
import { createApplication } from '../../apps/api/src/bootstrap/create-app';
import { browserClock } from './qa-clock';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';

async function main() {
  const config = new AppConfig();
  const app = await createApplication(config, browserClock(config));
  await app.listen(config.env.PORT, config.env.APP_HOST);
  console.log('Clock-controlled browser test API ready.');
}
void main().catch(() => {
  console.error('Browser test API could not start; verify its isolated environment.');
  process.exitCode = 1;
});
