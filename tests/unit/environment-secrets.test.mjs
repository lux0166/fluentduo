import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { resolve, join, sep } from 'node:path';
import { loadEnvironmentSecrets } from '../../infra/production/load-secrets.mjs';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { access } from 'node:fs/promises';

test('production preparation refuses secrets inside a publishable repository directory before writing', async () => {
  const destination = resolve(`generated-production-${randomUUID()}`);
  const result = spawnSync(process.execPath, ['scripts/prepare-production.mjs', destination], {
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Production configuration refused/u);
  await assert.rejects(access(destination), { code: 'ENOENT' });
});

async function files(run) {
  const base = resolve('.data/secret-loader-tests');
  await mkdir(base, { recursive: true });
  const directory = await mkdtemp(join(base, 'case-'));
  try {
    await run(directory);
  } finally {
    if (!resolve(directory).startsWith(`${base}${sep}`)) throw new Error('Unsafe test cleanup');
    await rm(directory, { recursive: true, force: true });
  }
}

test('container secrets load from actual files without mutating input or retaining FILE pointers', async () => {
  await files(async (directory) => {
    const path = join(directory, 'csrf');
    await writeFile(path, 'fixture-signing-key-with-leading-space \n');
    const input = { CSRF_SECRET_FILE: path, NODE_ENV: 'production' };
    const output = await loadEnvironmentSecrets(input);
    assert.equal(output.CSRF_SECRET, 'fixture-signing-key-with-leading-space ');
    assert.equal(output.NODE_ENV, 'production');
    assert.equal(output.CSRF_SECRET_FILE, undefined);
    assert.equal(input.CSRF_SECRET_FILE, path);
    assert.equal(input.CSRF_SECRET, undefined);
  });
});

test('container secrets refuse ambiguous direct and file sources even when the direct value is empty', async () => {
  for (const value of ['', 'fixture-direct-value'])
    await assert.rejects(
      loadEnvironmentSecrets({ DATABASE_URL: value, DATABASE_URL_FILE: 'unused-file' }),
      /Ambiguous secret source: DATABASE_URL/u,
    );
});

test('container secrets reject missing empty multiline and oversized files with sanitized errors', async () => {
  await files(async (directory) => {
    const path = join(directory, 'secret');
    await assert.rejects(
      loadEnvironmentSecrets({ CSRF_SECRET_FILE: path }),
      /Secret file unavailable or invalid: CSRF_SECRET/u,
    );
    for (const value of ['', '\n', 'do-not-log\0hidden', 'do-not-log\nhidden', 'x'.repeat(16385)]) {
      await writeFile(path, value);
      await assert.rejects(loadEnvironmentSecrets({ CSRF_SECRET_FILE: path }), (error) => {
        assert.equal(error.message, 'Secret file unavailable or invalid: CSRF_SECRET');
        assert.equal(error.message.includes('do-not-log'), false);
        return true;
      });
    }
  });
});
