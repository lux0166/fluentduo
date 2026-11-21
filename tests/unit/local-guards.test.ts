import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import {
  demoDatabase,
  demoPassword,
  localPostgres,
  sqlIdentifier,
} from '../../database/local-guards';
import { decryptAuthenticated, encryptStream } from '../../infra/backup/crypto-envelope';
import { postgresConnection } from '../../infra/backup/pg-tools';

test('demo seed refuses production, missing opt-in, non-demo and remote databases before connecting', () => {
  const env = {
    NODE_ENV: 'development',
    ALLOW_DEMO_SEED: 'true',
    MIGRATOR_DATABASE_URL: 'postgresql://fixture:unused@127.0.0.1/fluentduo_handover_demo',
  };
  assert.equal(demoDatabase(env).pathname, '/fluentduo_handover_demo');
  for (const patch of [
    { NODE_ENV: 'production' },
    { ALLOW_DEMO_SEED: 'false' },
    { MIGRATOR_DATABASE_URL: 'postgresql://fixture:unused@127.0.0.1/fluentduo_dev' },
    { MIGRATOR_DATABASE_URL: 'postgresql://fixture:unused@db.example.invalid/fluentduo_demo' },
  ])
    assert.throws(() => demoDatabase({ ...env, ...patch }));
  assert.throws(() => localPostgres(env.MIGRATOR_DATABASE_URL + '?host=remote'));
  assert.throws(() => localPostgres('https://127.0.0.1/database'));
  assert.throws(() => sqlIdentifier('target";DROP DATABASE other;--'));
  assert.equal(demoPassword.safeParse('CHANGE_ME_CHANGE_ME_CHANGE_ME').success, false);
});

test('SEC-007: chunked AEAD backup envelope round-trips, rejects tampering/truncation, and blocks staging escape', async () => {
  const key = randomBytes(32);
  const workDir = await mkdtemp(join(tmpdir(), 'fluentduo-backup-test-'));
  const backupPath = join(workDir, 'test.dump.enc');
  const payload = Buffer.concat([Buffer.from('PGDMP', 'ascii'), randomBytes(128 * 1024)]);
  const originalCwd = process.cwd();

  try {
    process.chdir(workDir);
    await encryptStream(Readable.from([payload]), backupPath, key);
    const decrypted = await decryptAuthenticated(backupPath, key);
    try {
      const roundTrip = await readFile(decrypted.path);
      assert.equal(roundTrip.equals(payload), true);
    } finally {
      await decrypted.dispose();
    }

    // Tamper 1 byte in ciphertext -> must fail authentication
    const raw = await readFile(backupPath);
    const tamperedPath = join(workDir, 'tampered.dump.enc');
    const tampered = Buffer.from(raw);
    tampered[40] = (tampered[40] ?? 0) ^ 0xff;
    await writeFile(tamperedPath, tampered);
    await assert.rejects(decryptAuthenticated(tamperedPath, key), /Backup authentication failed/);

    // Truncate trailing bytes -> must fail authentication
    const truncatedPath = join(workDir, 'truncated.dump.enc');
    await writeFile(truncatedPath, raw.subarray(0, raw.length - 10));
    await assert.rejects(decryptAuthenticated(truncatedPath, key), /Backup authentication failed/);

    // Staging outside .data must be rejected
    await assert.rejects(
      decryptAuthenticated(backupPath, key, resolve(workDir, 'outside')),
      /Restore staging must remain inside/,
    );
  } finally {
    process.chdir(originalCwd);
    await rm(workDir, { recursive: true, force: true });
  }
});

test('SEC-014: remote backup PostgreSQL connections default to verify-full and refuse weak sslmode', () => {
  const local = postgresConnection('postgresql://user:pass@127.0.0.1:5432/fluentduo');
  assert.equal(local.env.PGSSLMODE, 'prefer');

  const remoteDefault = postgresConnection('postgresql://user:pass@db.example.com:5432/fluentduo');
  assert.equal(remoteDefault.env.PGSSLMODE, 'verify-full');

  const remoteRequire = postgresConnection(
    'postgresql://user:pass@db.example.com:5432/fluentduo?sslmode=require',
  );
  assert.equal(remoteRequire.env.PGSSLMODE, 'require');

  for (const weak of ['disable', 'allow', 'prefer']) {
    assert.throws(() =>
      postgresConnection(`postgresql://user:pass@db.example.com:5432/fluentduo?sslmode=${weak}`),
    );
  }
});
