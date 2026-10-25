import { performance } from 'node:perf_hooks';
import { setTimeout as delay } from 'node:timers/promises';
import { SAMPLE_INTERVAL_MS } from './config';
import type { apiWorker } from './worker-client';
import type { DatabaseTelemetry } from './telemetry';

export function sampleResources(
  worker: Awaited<ReturnType<typeof apiWorker>>,
  db: DatabaseTelemetry,
) {
  const controller = new AbortController();
  const began = performance.now();
  const samples: Array<{
    at_ms: number;
    api: Awaited<ReturnType<typeof worker.request>>;
    database: Awaited<ReturnType<typeof db.sample>>;
  }> = [];
  let failures = 0;
  const done = (async () => {
    while (!controller.signal.aborted) {
      try {
        const [api, database] = await Promise.all([worker.request('sample'), db.sample()]);
        samples.push({ at_ms: performance.now() - began, api, database });
        if (samples.length % 15 === 0)
          console.log(
            JSON.stringify({
              phase: 'measurement',
              elapsed_seconds: Math.round((performance.now() - began) / 1000),
              completed: api.requests,
            }),
          );
      } catch {
        failures++;
      }
      try {
        await delay(SAMPLE_INTERVAL_MS, undefined, { signal: controller.signal });
      } catch {
        if (!controller.signal.aborted) failures++;
      }
    }
  })();
  return {
    async stop() {
      controller.abort();
      await done;
      return { interval_ms: SAMPLE_INTERVAL_MS, failures, samples };
    },
  };
}
