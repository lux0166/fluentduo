import 'reflect-metadata';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { browserClock } from '../../tests/browser/qa-clock';
import { loadManifest, runDirectory } from './manifest';
import type * as BootstrapModule from '../../apps/api/src/bootstrap/create-app';
import type * as ConfigurationModule from '../../apps/api/src/shared/config/app-config';
import type * as ClockModule from '../../apps/api/src/shared/clock/clock';

async function main() {
  const id = process.argv[2] ?? '',
    manifest = await loadManifest(id);
  const requireSnapshot = createRequire(resolve(runDirectory(id), 'api/entry.cjs'));
  const { createApplication } = requireSnapshot(
    './bootstrap/create-app.js',
  ) as typeof BootstrapModule;
  const { AppConfig } = requireSnapshot(
    './shared/config/app-config.js',
  ) as typeof ConfigurationModule;
  const { Clock } = requireSnapshot('./shared/clock/clock.js') as typeof ClockModule;
  const config = new AppConfig();
  if (
    config.env.APP_HOST !== '127.0.0.1' ||
    config.env.APP_ORIGIN !== manifest.origin ||
    config.env.PORT !== manifest.apiPort ||
    process.env.LOCAL_DEMO_RUN_ID !== id ||
    new URL(config.env.DATABASE_URL).pathname !== '/' + manifest.database
  )
    throw new Error('Run mismatch');
  const app = await createApplication(
    config,
    manifest.mode === 'qa' ? browserClock(config) : new Clock(),
  );
  await app.listen(config.env.PORT, config.env.APP_HOST);
  console.log('Local demo API ready.');
}
void main().catch(() => {
  console.error('Run API refused its environment or snapshot.');
  process.exitCode = 1;
});
