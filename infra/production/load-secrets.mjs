import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const SECRET_NAMES = [
  'DATABASE_URL',
  'CSRF_SECRET',
  'ADMIN_DATABASE_URL',
  'MIGRATOR_DATABASE_URL',
  'BACKUP_DATABASE_URL',
  'RESTORE_DATABASE_URL',
  'BACKUP_ENCRYPTION_KEY',
  'BOOTSTRAP_ADMIN_PASSWORD',
];
const MAX_SECRET_BYTES = 16384;

export async function loadEnvironmentSecrets(input) {
  const environment = { ...input };
  for (const name of SECRET_NAMES) {
    const path = input[`${name}_FILE`];
    if (path === undefined) continue;
    if (!path || input[name] !== undefined) throw new Error(`Ambiguous secret source: ${name}`);
    let value;
    try {
      const bytes = await readFile(path);
      if (bytes.length > MAX_SECRET_BYTES) throw new Error('Secret too large');
      value = bytes.toString('utf8').replace(/\r?\n$/, '');
      if (!value || /[\r\n\0]/u.test(value)) throw new Error('Invalid secret');
    } catch {
      throw new Error(`Secret file unavailable or invalid: ${name}`);
    }
    environment[name] = value;
    delete environment[`${name}_FILE`];
  }
  return environment;
}

async function main() {
  const target = process.argv[2];
  const entry =
    target === 'api'
      ? new URL('../../apps/api/dist/main.js', import.meta.url)
      : target === 'ops'
        ? new URL('../../tools/infra/production/ops.js', import.meta.url)
        : null;
  if (!entry) throw new Error('Expected api or ops entry point');
  const environment = await loadEnvironmentSecrets(process.env);
  for (const name of SECRET_NAMES) {
    if (environment[name] !== undefined) process.env[name] = environment[name];
    delete process.env[`${name}_FILE`];
  }
  process.argv = [process.argv[0], fileURLToPath(entry), ...process.argv.slice(3)];
  await import(entry.href);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  void main().catch(() => {
    console.error('Container startup refused; check command and mounted secret configuration.');
    process.exitCode = 1;
  });
}
