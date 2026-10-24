import { mkdir, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { handoverConfiguration } from './handover/manifest';
import type { RequestEvidence } from './handover/http-client';
import { runRequestCollection } from '../tests/contracts/request-collection';

async function main(): Promise<void> {
  const config = await handoverConfiguration(process.env);
  const requests: RequestEvidence[] = [];
  const started = new Date().toISOString();
  let success = false;
  try {
    const result = await runRequestCollection(config, requests);
    success = true;
    console.log(
      JSON.stringify({
        operation: 'handover_journey_passed',
        requests: requests.length,
        ...result,
      }),
    );
  } finally {
    await mkdir('docs/evidence/local', { recursive: true });
    await writeFile(
      'docs/evidence/local/handover-journey.json',
      JSON.stringify(
        {
          started_at: started,
          finished_at: new Date().toISOString(),
          commit: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(),
          node: process.version,
          transport: 'HTTPS with certificate validation',
          origin: config.origin,
          database: config.manifest.database,
          success,
          requests,
        },
        null,
        2,
      ) + '\n',
    );
  }
}
void main().catch(() => {
  console.error(
    'Handover journey refused or failed. Inspect the redacted evidence and runbook; use a fresh local demo with HTTPS and its trusted CA. No API security policy is disabled.',
  );
  process.exitCode = 1;
});
