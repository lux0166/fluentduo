import assert from 'node:assert/strict';
import { createCipheriv, randomBytes } from 'node:crypto';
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

    // Legacy FLDUBK01 backup envelope must still decrypt and verify PGDMP signature cleanly
    const legacyIv = randomBytes(12);
    const legacyHeader = Buffer.concat([Buffer.from('FLDUBK01', 'ascii'), legacyIv]);
    const legacyCipher = createCipheriv('aes-256-gcm', key, legacyIv);
    legacyCipher.setAAD(legacyHeader);
    const legacyBody = Buffer.concat([legacyCipher.update(payload), legacyCipher.final()]);
    const legacyEnvelope = Buffer.concat([legacyHeader, legacyBody, legacyCipher.getAuthTag()]);
    const legacyPath = join(workDir, 'legacy.dump.enc');
    await writeFile(legacyPath, legacyEnvelope);
    const legacyDecrypted = await decryptAuthenticated(legacyPath, key);
    try {
      const legacyRoundTrip = await readFile(legacyDecrypted.path);
      assert.equal(legacyRoundTrip.equals(payload), true);
    } finally {
      await legacyDecrypted.dispose();
    }
  } finally {
    process.chdir(originalCwd);
    await rm(workDir, { recursive: true, force: true });
  }
});

test('SEC-014: remote backup PostgreSQL connections default to verify-full and refuse unverified sslmode', () => {
  const prevRootCert = process.env.PGSSLROOTCERT;
  try {
    delete process.env.PGSSLROOTCERT;

    const local = postgresConnection('postgresql://user:pass@127.0.0.1:5432/fluentduo');
    assert.equal(local.env.PGSSLMODE, 'prefer');

    // Remote and explicit verify-full connections without a CA file must fail closed so libpq and Node pg.Client never diverge
    assert.throws(() => postgresConnection('postgresql://user:pass@db.example.com:5432/fluentduo'));
    assert.throws(() =>
      postgresConnection(
        'postgresql://user:pass@db.example.com:5432/fluentduo?sslmode=verify-full',
      ),
    );
    assert.throws(() =>
      postgresConnection('postgresql://user:pass@127.0.0.1:5432/fluentduo?sslmode=verify-full'),
    );

    const remoteDefaultWithParam = postgresConnection(
      'postgresql://user:pass@db.example.com:5432/fluentduo?sslrootcert=certs/explicit-root.pem',
    );
    assert.equal(remoteDefaultWithParam.env.PGSSLMODE, 'verify-full');
    assert.equal(remoteDefaultWithParam.env.PGSSLROOTCERT, resolve('certs/explicit-root.pem'));
    assert.equal(
      new URL(remoteDefaultWithParam.connectionString).searchParams.get('sslmode'),
      'verify-full',
    );
    assert.equal(
      new URL(remoteDefaultWithParam.connectionString).searchParams.get('sslrootcert'),
      resolve('certs/explicit-root.pem'),
    );

    const remoteVerifyFull = postgresConnection(
      'postgresql://user:pass@db.example.com:5432/fluentduo?sslmode=verify-full&sslrootcert=certs/explicit-root.pem',
    );
    assert.equal(remoteVerifyFull.env.PGSSLMODE, 'verify-full');
    assert.equal(
      new URL(remoteVerifyFull.connectionString).searchParams.get('sslmode'),
      'verify-full',
    );
    assert.equal(
      new URL(remoteVerifyFull.connectionString).searchParams.get('sslrootcert'),
      resolve('certs/explicit-root.pem'),
    );

    for (const weak of ['disable', 'allow', 'prefer', 'require', 'verify-ca']) {
      assert.throws(() =>
        postgresConnection(
          `postgresql://user:pass@db.example.com:5432/fluentduo?sslmode=${weak}&sslrootcert=certs/explicit-root.pem`,
        ),
      );
    }

    for (const bypass of [
      'postgresql://user:pass@localhost:5432/fluentduo?host=db.example.com&sslmode=disable',
      'postgresql://user:pass@127.0.0.1:5432/fluentduo?hostaddr=198.51.100.10&sslmode=disable',
      'postgresql://user:pass@db.example.com:5432/fluentduo?sslmode=verify-full&sslmode=disable&sslrootcert=certs/ca.pem',
      'postgresql://user:pass@db.example.com:5432/fluentduo?ssl=0',
      'postgresql://user:pass@db.example.com:5432/fluentduo?sslrootcert=',
      'postgresql://user:pass@127.0.0.1:5432/fluentduo?sslmode=verify-ca&sslrootcert=certs/ca.pem',
      'postgresql://user:pass@127.0.0.1:5432/fluentduo?sslmode=prefer&sslrootcert=system',
      'postgresql://user:pass@db.example.com:5432/fluentduo?sslrootcert=system',
    ]) {
      assert.throws(() => postgresConnection(bypass));
    }

    process.env.PGSSLROOTCERT = 'certs/env-root.pem';
    const remoteFromEnv = postgresConnection(
      'postgresql://user:pass@db.example.com:5432/fluentduo',
    );
    assert.equal(remoteFromEnv.env.PGSSLMODE, 'verify-full');
    assert.equal(remoteFromEnv.env.PGSSLROOTCERT, resolve('certs/env-root.pem'));
    assert.equal(
      new URL(remoteFromEnv.connectionString).searchParams.get('sslrootcert'),
      resolve('certs/env-root.pem'),
    );

    const remoteExplicitCert = postgresConnection(
      'postgresql://user:pass@db.example.com:5432/fluentduo?sslmode=verify-full&sslrootcert=certs/explicit-root.pem',
    );
    assert.equal(remoteExplicitCert.env.PGSSLROOTCERT, resolve('certs/explicit-root.pem'));
    assert.equal(
      new URL(remoteExplicitCert.connectionString).searchParams.get('sslrootcert'),
      resolve('certs/explicit-root.pem'),
    );

    const localWithEnvCert = postgresConnection('postgresql://user:pass@127.0.0.1:5432/fluentduo');
    assert.equal(new URL(localWithEnvCert.connectionString).searchParams.has('sslrootcert'), false);

    // Reject libpq's `system` selector explicitly so pg_dump and Node pg.Client never diverge on CA roots
    process.env.PGSSLROOTCERT = 'system';
    assert.throws(() => postgresConnection('postgresql://user:pass@db.example.com:5432/fluentduo'));
    assert.throws(() => postgresConnection('postgresql://user:pass@127.0.0.1:5432/fluentduo'));
  } finally {
    if (prevRootCert === undefined) {
      delete process.env.PGSSLROOTCERT;
    } else {
      process.env.PGSSLROOTCERT = prevRootCert;
    }
  }
});
