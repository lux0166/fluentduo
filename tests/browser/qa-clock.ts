import { readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import type { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Clock } from '../../apps/api/src/shared/clock/clock';

export function browserClock(
  config: AppConfig,
  path = resolve(process.env.FLUENTDUO_QA_CLOCK ?? ''),
) {
  const database = new URL(config.env.DATABASE_URL),
    origin = new URL(config.env.APP_ORIGIN);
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
  return new (class extends Clock {
    override now() {
      const value = new Date(readFileSync(path, 'utf8').trim());
      if (!Number.isFinite(value.getTime())) throw new Error('Invalid browser test time.');
      return value;
    }
  })();
}
