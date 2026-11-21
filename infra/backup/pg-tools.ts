import { spawn } from 'node:child_process';
import type { ChildProcessByStdio } from 'node:child_process';
import type { Readable } from 'node:stream';
import { join, resolve } from 'node:path';
import { access } from 'node:fs/promises';

export function postgresConnection(value: string): {
  database: string;
  env: NodeJS.ProcessEnv;
  connectionString: string;
} {
  try {
    const url = new URL(value);
    if (
      !['postgresql:', 'postgres:'].includes(url.protocol) ||
      !url.hostname ||
      !url.username ||
      url.hash
    )
      throw new Error('Invalid PostgreSQL connection');
    const allowedParams = new Set(['sslmode', 'sslrootcert']);
    const seenParams = new Set<string>();
    for (const [key] of url.searchParams.entries()) {
      if (!allowedParams.has(key) || seenParams.has(key))
        throw new Error('Unsupported PostgreSQL connection query parameter');
      seenParams.add(key);
    }
    const database = decodeURIComponent(url.pathname.slice(1));
    if (!database || database.includes('/')) throw new Error('Invalid database');
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const isLoopback = ['127.0.0.1', 'localhost', '::1'].includes(host.toLowerCase());
    const sslmode = url.searchParams.get('sslmode') ?? (isLoopback ? 'prefer' : 'verify-full');
    if (!['disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full'].includes(sslmode))
      throw new Error('Invalid SSL mode');
    // Remote backups require verify-full so both libpq (pg_dump/pg_restore) and pg-connection-string
    // enforce identical CA-chain and hostname verification.
    if (!isLoopback && sslmode !== 'verify-full')
      throw new Error('Remote PostgreSQL backup requires sslmode=verify-full');
    const env: NodeJS.ProcessEnv = {};
    for (const name of [
      'PATH',
      'Path',
      'SYSTEMROOT',
      'SystemRoot',
      'WINDIR',
      'TEMP',
      'TMP',
      'HOME',
      'LANG',
      'PGSSLROOTCERT',
    ])
      if (process.env[name]) env[name] = process.env[name];
    const hasSslRootCertParam = url.searchParams.has('sslrootcert');
    const sslrootcertParam = url.searchParams.get('sslrootcert')?.trim();
    if (hasSslRootCertParam && !sslrootcertParam) throw new Error('Invalid sslrootcert');
    const rawSslRootCert = sslrootcertParam ?? env.PGSSLROOTCERT?.trim();
    const usesSystemRootCert = rawSslRootCert === 'system';
    if (hasSslRootCertParam && usesSystemRootCert && sslmode !== 'verify-full')
      throw new Error('sslrootcert=system requires sslmode=verify-full');
    const resolvedSslRootCertFile =
      rawSslRootCert && !usesSystemRootCert ? resolve(rawSslRootCert) : undefined;
    if (usesSystemRootCert) {
      // Preserve PostgreSQL's special `system` trust-store selector for libpq only with verify-full;
      // omit sslrootcert from effectiveUrl so Node.js TLS uses its trusted CA store instead of readFileSync('system').
      if (sslmode === 'verify-full') env.PGSSLROOTCERT = 'system';
      else delete env.PGSSLROOTCERT;
    } else if (resolvedSslRootCertFile) {
      env.PGSSLROOTCERT = resolvedSslRootCertFile;
    }
    Object.assign(env, {
      PGHOST: host,
      PGPORT: url.port || '5432',
      PGUSER: decodeURIComponent(url.username),
      PGPASSWORD: decodeURIComponent(url.password),
      PGDATABASE: database,
      PGSSLMODE: sslmode,
      PGCONNECT_TIMEOUT: '5',
    });
    const effectiveUrl = new URL(url.href);
    effectiveUrl.search = '';
    if (!isLoopback || url.searchParams.has('sslmode')) {
      effectiveUrl.searchParams.set('sslmode', sslmode);
    }
    if (
      resolvedSslRootCertFile &&
      (hasSslRootCertParam || !isLoopback || ['verify-ca', 'verify-full'].includes(sslmode))
    ) {
      effectiveUrl.searchParams.set('sslrootcert', resolvedSslRootCertFile);
    }
    return { database, env, connectionString: effectiveUrl.href };
  } catch {
    throw new Error('Invalid PostgreSQL backup connection configuration');
  }
}
export async function pgBinary(directory: string, name: 'pg_dump' | 'pg_restore'): Promise<string> {
  if (!directory) throw new Error('PG_BIN is required');
  const path = join(resolve(directory), process.platform === 'win32' ? `${name}.exe` : name);
  await access(path);
  return path;
}
export function startPg(
  binary: string,
  args: string[],
  env: NodeJS.ProcessEnv,
): { process: ChildProcessByStdio<null, Readable, Readable>; completed: Promise<void> } {
  const process = spawn(binary, args, {
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  // Drain stderr without copying server messages, credentials, or data into logs.
  process.stderr.resume();
  const completed = new Promise<void>((resolve, reject) => {
    process.once('error', () => reject(new Error('PostgreSQL backup tool could not start')));
    process.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error('PostgreSQL backup tool failed')),
    );
  });
  return { process, completed };
}
