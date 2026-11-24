import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm, rmdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import {
  freePort,
  parseCommand,
  redact,
  runTarget,
  safeFailure,
} from '../../scripts/local-demo/config';
import { manifestSchema, readEnvironment, treeHash } from '../../scripts/local-demo/manifest';
import type { Manifest } from '../../scripts/local-demo/manifest';
import { controlServer, requestStop } from '../../scripts/local-demo/control';
import { launch, stopOwned } from '../../scripts/local-demo/commands';
import { browserFileFilter } from '../../scripts/local-demo/browser';
import { waitUntilReady } from '../../scripts/local-demo/runtime';

test('browser file selection isolates similarly named journeys on Windows and POSIX paths', () => {
  const filter = new RegExp(browserFileFilter('journey.spec.ts'));
  assert.equal(filter.test('C:\\repo\\tests\\journey.spec.ts'), true);
  assert.equal(filter.test('/repo/tests/journey.spec.ts'), true);
  assert.equal(filter.test('/repo/tests/personalized-journey.spec.ts'), false);
  assert.equal(filter.test('/repo/tests/journeyXspecYts'), false);
  assert.throws(() => browserFileFilter('../journey.spec.ts'));
});

test('local demo command separates preview, QA and stop targets', () => {
  assert.deepEqual(parseCommand(['qa', '--suite', 'all']), { mode: 'qa', suite: 'all', run: null });
  assert.equal(parseCommand(['preview']).mode, 'preview');
  assert.equal(
    parseCommand(['preview', '--run', 'preview-1794650000000']).run,
    'preview-1794650000000',
  );
  assert.equal(runTarget('qa-1794650000000').database, 'fluentduo_phase5web_1794650000000_demo');
  const preview = runTarget('preview-1794650000000');
  assert.equal(preview.origin, 'https://localhost:8445');
  assert.equal(preview.apiPort, 3002);
  assert.equal(preview.database, 'fluentduo_p16_1794650000000_demo');
});
function manifest(): Manifest {
  return {
    version: 1,
    runId: 'preview-1794650000000',
    mode: 'preview',
    state: 'running',
    source: { commit: 'a'.repeat(40), fingerprint: 'b'.repeat(64), dirty: false },
    origin: 'https://localhost:8445',
    apiPort: 3002,
    database: 'fluentduo_p16_1794650000000_demo',
    envFile: '.env.local-demo-preview-1794650000000.local',
    clockFile: null,
    caddy: 'caddy',
    apiHash: null,
    webHash: null,
    migrations: [],
    createdAt: new Date().toISOString(),
    startedAt: new Date().toISOString(),
    controlPort: 12345,
  };
}
test('manifest refuses target substitution and unexpected credential fields', () => {
  assert.ok(manifestSchema.safeParse(manifest()).success);
  for (const data of [
    { ...manifest(), origin: 'https://localhost:8443' },
    { ...manifest(), database: 'fluentduo_existing_demo' },
    { ...manifest(), clockFile: '.data/phase5-clock-1794650000000.txt' },
    { ...manifest(), password: 'must-not-be-stored' },
  ])
    assert.equal(manifestSchema.safeParse(data).success, false);
});
test('occupied ports are preserved and unrelated listeners are not terminated', async () => {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    await assert.rejects(freePort(address.port), /occupied/);
    assert.equal(server.listening, true);
  } finally {
    server.close();
    await once(server, 'close');
  }
});
test('supervisor stop authenticates identity rather than killing a PID or a port owner', async () => {
  const key = randomBytes(32).toString('hex'),
    record = manifest();
  let stopped = false;
  const control = await controlServer(record, key, () => {
    stopped = true;
  });
  record.controlPort = control.port;
  try {
    await assert.rejects(requestStop(record, 'wrong-key'), /authenticate/);
    assert.equal(stopped, false);
    const nonce = randomBytes(24).toString('hex');
    const origin = 'http://127.0.0.1:' + control.port;
    assert.equal((await fetch(origin + '/identity?nonce=' + nonce)).status, 200);
    const malformed = await fetch(origin + '/stop?nonce=' + nonce, {
      method: 'POST',
      headers: { 'X-Demo-Signature': 'é'.repeat(64) },
    });
    assert.equal(malformed.status, 403);
    assert.equal(stopped, false);
    await requestStop(record, key);
    assert.equal(stopped, true);
  } finally {
    await control.close();
  }
});
test('a local demo environment refuses an API bind outside loopback before services start', async () => {
  const record = { ...manifest(), ...runTarget('qa-' + Date.now()) };
  const values = (host: string) =>
    `DATABASE_URL=postgresql://postgres@127.0.0.1:5432/${record.database}\n` +
    `MIGRATOR_DATABASE_URL=postgresql://postgres@127.0.0.1:5432/${record.database}\n` +
    `APP_HOST=${host}\nAPP_ORIGIN=${record.origin}\nPORT=${record.apiPort}\nLOCAL_DEMO_CONTROL_KEY=unit-only-control-key\n`;
  await writeFile(record.envFile, values('0.0.0.0'), { flag: 'wx', mode: 0o600 });
  try {
    await assert.rejects(readEnvironment(record), /configuration/);
    await writeFile(record.envFile, values('127.0.0.1'));
    assert.equal((await readEnvironment(record)).APP_HOST, '127.0.0.1');
  } finally {
    await rm(record.envFile);
  }
});
test('snapshot hashes detect changed content and process cleanup preserves other children', async () => {
  const folder = await mkdtemp(resolve(tmpdir(), 'fluentduo-process-'));
  const path = resolve(folder, 'text.txt');
  await writeFile(path, 'first');
  const before = await treeHash(folder);
  await writeFile(path, 'second');
  assert.notEqual(await treeHash(folder), before);
  const first = await launch(
    process.execPath,
    ['-e', "console.log('runner-ready');setInterval(()=>{},1000)"],
    process.env,
    resolve(folder, 'first.log'),
  );
  const second = await launch(
    process.execPath,
    ['-e', 'setInterval(()=>{},1000)'],
    process.env,
    resolve(folder, 'second.log'),
  );
  try {
    await stopOwned(first);
    assert.notEqual(first.child.signalCode, null);
    assert.equal(second.child.exitCode, null);
    assert.equal(second.child.killed, false);
  } finally {
    await stopOwned(second);
    await rm(path);
    await rm(resolve(folder, 'first.log'));
    await rm(resolve(folder, 'second.log'));
    await rmdir(folder);
  }
});
test('log redaction removes actual credential values and header content', () => {
  const value = 'sensitive-value-123';
  assert.equal(redact('password=' + value, { DEMO_PASSWORD: value }), 'password=[redacted]');
  assert.equal(redact('Cookie: secret-session\nnext line', {}), 'Cookie: [redacted]\nnext line');
});
test('invalid, mixed or traversing runner commands fail before provisioning', () => {
  for (const args of [
    [],
    ['qa', '--run', 'qa-1794650000000'],
    ['stop'],
    ['stop', '--run', '../../.env'],
    ['preview', '--suite', 'all'],
    ['qa', '--suite', 'unknown'],
    ['preview', '--run', 'qa-1794650000000'],
    ['qa', '--suite', 'all', '--suite', 'all'],
    ['preview', '--port', '8443'],
  ])
    assert.throws(() => parseCommand(args), { name: 'DemoFailure' });
  for (const id of ['../../.env', 'preview-0', 'other-1794650000000'])
    assert.throws(() => runTarget(id));
});
test('unknown failures cannot leak database URLs, credentials or submitted values', () => {
  const secret = 'postgresql://private:password@127.0.0.1:1/private';
  assert.doesNotMatch(safeFailure(new Error(secret)), /postgresql:\/\/|private:password/);
});
test('waitUntilReady enforces elapsed-time deadline, caps probe timeouts, and aborts when service exits', async () => {
  let clock = 10_000;
  const probeTimeouts: number[] = [];
  const sleeps: number[] = [];
  const timedOut = await waitUntilReady(
    async (timeoutMs) => {
      probeTimeouts.push(timeoutMs);
      clock += Math.min(timeoutMs, 27_000);
      return false;
    },
    () => false,
    {
      timeoutMs: 60_000,
      probeTimeoutMs: 30_000,
      retryDelayMs: 5_000,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    },
  );
  assert.equal(timedOut, false);
  assert.deepEqual(probeTimeouts, [30_000, 28_000]);
  assert.deepEqual(sleeps, [5_000, 1_000]);
  assert.equal(clock, 70_000);

  let aborted = false;
  await assert.rejects(
    waitUntilReady(
      async () => {
        aborted = true;
        return false;
      },
      () => aborted,
      { timeoutMs: 60_000, now: () => 0, sleep: async () => undefined },
    ),
    /stopped before readiness/,
  );
});
