import { stat, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { decryptAuthenticated, encryptStream } from './crypto-envelope';
import { pgBinary, postgresConnection, startPg } from './pg-tools';

export interface BackupVerification {
  tables: Record<string, string>;
  migrations: { name: string; checksum: string }[];
  ledger: {
    kind: string;
    entries: string;
    available: string;
    reserved: string;
    consumed: string;
  }[];
  users: { total: string; active: string; blocked: string };
}
const RESTORE_LOCK = 741902312;
function identifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}
async function verification(client: Client): Promise<BackupVerification> {
  const tables: Record<string, string> = {};
  const names = await client.query<{ tablename: string }>(
    'SELECT tablename FROM pg_tables WHERE schemaname=$1 ORDER BY tablename',
    ['public'],
  );
  for (const row of names.rows) {
    const count = await client.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM public.${identifier(row.tablename)}`,
    );
    const value = count.rows[0]?.count;
    if (value === undefined) throw new Error('Backup verification failed');
    tables[row.tablename] = value;
  }
  const migrations = (
    await client.query<{ name: string; checksum: string }>(
      'SELECT name,checksum FROM schema_migrations ORDER BY name',
    )
  ).rows;
  const ledger = (
    await client.query<{
      kind: string;
      entries: string;
      available: string;
      reserved: string;
      consumed: string;
    }>(
      `SELECT kind,count(*)::text AS entries,sum(available_delta)::text AS available,sum(reserved_delta)::text AS reserved,sum(consumed_delta)::text AS consumed FROM credit_entries GROUP BY kind ORDER BY kind`,
    )
  ).rows;
  const users = (
    await client.query<{ total: string; active: string; blocked: string }>(
      `SELECT count(*)::text AS total,count(*) FILTER (WHERE status='active')::text AS active,count(*) FILTER (WHERE status='blocked')::text AS blocked FROM users`,
    )
  ).rows[0];
  if (!users) throw new Error('Backup verification failed');
  return { tables, migrations, ledger, users };
}
function clientFor(connectionString: string): Client {
  return new Client({ connectionString, connectionTimeoutMillis: 5000, statement_timeout: 30_000 });
}

export async function createBackup(options: {
  connectionString: string;
  destination: string;
  key: Buffer;
  pgBin: string;
  maxBytes?: number;
}): Promise<{ path: string; bytes: number; verification: BackupVerification }> {
  const destination = resolve(options.destination);
  const executable = await pgBinary(options.pgBin, 'pg_dump');
  const connection = postgresConnection(options.connectionString);
  const client = clientFor(options.connectionString);
  await client.connect();
  let ownedDestination = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const snapshot = (
      await client.query<{ snapshot: string }>('SELECT pg_export_snapshot() AS snapshot')
    ).rows[0]?.snapshot;
    if (!snapshot || !/^[0-9A-F-]+$/i.test(snapshot)) throw new Error('Snapshot creation failed');
    const expected = await verification(client);
    // pg_dump imports the same snapshot used by the verification queries.
    const dump = startPg(
      executable,
      ['--format=custom', '--no-owner', `--snapshot=${snapshot}`],
      connection.env,
    );
    const encryption = encryptStream(
      dump.process.stdout,
      destination,
      options.key,
      options.maxBytes,
    )
      .then(() => {
        ownedDestination = true;
      })
      .catch((error: unknown) => {
        dump.process.kill();
        throw error;
      });
    const completion = dump.completed.catch((error: unknown) => {
      dump.process.stdout.destroy();
      throw error;
    });
    const results = await Promise.allSettled([encryption, completion]);
    if (results.some((result) => result.status === 'rejected')) {
      if (ownedDestination) await rm(destination, { force: true });
      throw new Error('Encrypted PostgreSQL backup failed');
    }
    await client.query('COMMIT');
    return { path: destination, bytes: (await stat(destination)).size, verification: expected };
  } catch {
    await client.query('ROLLBACK').catch(() => undefined);
    throw new Error('Encrypted PostgreSQL backup failed');
  } finally {
    await client.end();
  }
}

async function assertEmptyTarget(client: Client): Promise<void> {
  const row = (
    await client.query<{ occupied: boolean }>(
      `SELECT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND c.relkind IN ('r','p','v','m','S','f')) AS occupied`,
    )
  ).rows[0];
  if (!row || row.occupied) throw new Error('Restore target is not empty');
}
export async function restoreBackup(options: {
  connectionString: string;
  source: string;
  key: Buffer;
  pgBin: string;
  stagingRoot?: string;
  restoreAcl?: boolean;
}): Promise<BackupVerification> {
  const connection = postgresConnection(options.connectionString);
  if (!/^[a-z][a-z0-9_]*_(?:restore_check|restore_test)$/.test(connection.database))
    throw new Error(
      'Restore target must be a fresh dedicated *_restore_check or *_restore_test database',
    );
  // Authentication finishes before connecting to or invoking pg_restore on the target.
  const clear = await decryptAuthenticated(options.source, options.key, options.stagingRoot);
  const client = clientFor(options.connectionString);
  let locked = false;
  try {
    const executable = await pgBinary(options.pgBin, 'pg_restore');
    await client.connect();
    const lock = (
      await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock($1) AS locked', [
        RESTORE_LOCK,
      ])
    ).rows[0];
    if (!lock?.locked) throw new Error('Restore target is busy');
    locked = true;
    await assertEmptyTarget(client);
    const restore = startPg(
      executable,
      [
        '--no-owner',
        ...(options.restoreAcl ? [] : ['--no-acl']),
        '--exit-on-error',
        '--single-transaction',
        `--dbname=${connection.database}`,
        clear.path,
      ],
      connection.env,
    );
    restore.process.stdout.resume();
    await restore.completed;
    return await verification(client);
  } catch (error) {
    if (
      error instanceof Error &&
      ['Restore target is not empty', 'Restore target is busy'].includes(error.message)
    )
      throw error;
    throw new Error('PostgreSQL restore verification failed');
  } finally {
    if (locked)
      await client.query('SELECT pg_advisory_unlock($1)', [RESTORE_LOCK]).catch(() => undefined);
    await client.end().catch(() => undefined);
    await clear.dispose();
  }
}
