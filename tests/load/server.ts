import { performance } from 'node:perf_hooks';
import type { Server, IncomingMessage, ServerResponse } from 'node:http';
import { createApplication } from '../../apps/api/src/bootstrap/create-app';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Database } from '../../apps/api/src/shared/database/database';
import { command } from './protocol';
import { distribution } from './statistics';

async function main() {
  if (!process.send || process.env.ALLOW_LOAD_TEST !== 'true' || process.env.NODE_ENV !== 'test')
    throw new Error('Load worker requires guarded IPC parent');
  const config = new AppConfig();
  const app = await createApplication(config);
  const db = app.get(Database);
  const server = app.getHttpServer() as Server;
  let timings: number[] = [];
  let began = performance.now(),
    cpu = process.cpuUsage();
  server.prependListener('request', (_req: IncomingMessage, res: ServerResponse) => {
    const start = performance.now();
    const current = timings;
    res.once('finish', () => current.push(performance.now() - start));
  });
  await app.listen(0, '127.0.0.1');
  process.send({ type: 'ready', base: await app.getUrl() });
  let closing = false;
  async function close() {
    if (closing) return;
    closing = true;
    await app.close();
    if (process.connected) process.disconnect();
  }
  process.on('disconnect', () => {
    void close();
  });
  process.on('message', (input: unknown) => {
    const parsed = command.safeParse(input);
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.type === 'reset') {
      timings = [];
      began = performance.now();
      cpu = process.cpuUsage();
    }
    const usage = process.cpuUsage(cpu);
    const memory = process.memoryUsage();
    process.send?.({
      type: 'reply',
      id: message.id,
      elapsed_ms: performance.now() - began,
      cpu_ms: (usage.user + usage.system) / 1000,
      rss_bytes: memory.rss,
      heap_bytes: memory.heapUsed,
      pool: db.poolSnapshot(),
      requests: timings.length,
      server_ms: distribution(message.type === 'summary' ? timings : []),
    });
    if (message.type === 'stop') void close();
  });
}
void main().catch(() => {
  console.error('Load API worker failed');
  process.exitCode = 1;
});
