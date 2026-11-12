import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Database } from '../../apps/api/src/shared/database/database';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { NotificationsService } from '../../apps/api/src/modules/notifications/notifications.service';
import { NotificationsRepository } from '../../apps/api/src/modules/notifications/infrastructure/notifications.repository';

async function main() {
  const config = new AppConfig();
  const database = new URL(config.env.DATABASE_URL);
  const path = resolve(process.env.FLUENTDUO_QA_CLOCK ?? '');
  if (
    process.env.ALLOW_HANDOVER_JOURNEY !== 'true' ||
    config.env.APP_HOST !== '127.0.0.1' ||
    config.env.PORT !== 3001 ||
    !['127.0.0.1', 'localhost'].includes(database.hostname) ||
    !/^\/fluentduo_phase5web_\d+_demo$/.test(database.pathname) ||
    config.env.APP_ORIGIN !== 'https://localhost:8444' ||
    dirname(path) !== resolve('.data') ||
    !/^phase5-clock-\d+\.txt$/.test(basename(path))
  )
    throw new Error('Dedicated browser demo required');
  const instant = new Date(readFileSync(path, 'utf8').trim());
  if (!Number.isFinite(instant.getTime())) throw new Error('Invalid QA time');
  class WorkerClock extends Clock {
    override now() {
      return new Date(instant);
    }
  }
  const db = new Database(config);
  try {
    const service = new NotificationsService(
      db,
      new WorkerClock(),
      new Pagination(config),
      new NotificationsRepository(),
    );
    console.log(JSON.stringify(await service.deliverDue()));
  } finally {
    await db.onApplicationShutdown();
  }
}
void main().catch(() => {
  console.error('Isolated reminder worker failed; configuration withheld.');
  process.exitCode = 1;
});
