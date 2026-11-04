import 'reflect-metadata';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { Client } from 'pg';
import { z } from 'zod';
import { migrate } from '../../database/migration-runner';
import { createBackup, restoreBackup } from '../backup/backup';
import { encryptionKey } from '../backup/crypto-envelope';
import { provisionProductionDatabase } from './provision-database';
import { drillRuntimeRestore } from './runtime-restore';

const connection = z.string().startsWith('postgresql://');
async function verifySchema(connectionString: string): Promise<number> {
  const client = new Client({ connectionString, connectionTimeoutMillis: 5000 });
  await client.connect();
  try {
    const files = (await readdir('database/migrations'))
      .filter((file) => /^\d{4}_[a-z0-9_]+\.sql$/u.test(file))
      .sort();
    const rows = await client.query<{ name: string; checksum: string }>(
      'SELECT name,checksum FROM schema_migrations ORDER BY name',
    );
    if (rows.rows.length !== files.length || !files.length) throw new Error('Schema mismatch');
    for (const [index, file] of files.entries()) {
      const hash = createHash('sha256')
        .update(await readFile(`database/migrations/${file}`))
        .digest('hex');
      if (rows.rows[index]?.name !== file || rows.rows[index]?.checksum !== hash)
        throw new Error('Schema checksum mismatch');
    }
    return files.length;
  } finally {
    await client.end();
  }
}

async function main(): Promise<void> {
  const command = process.argv[2];
  if (command === 'provision') {
    const input = z
      .object({
        ALLOW_PRODUCTION_PROVISION: z.literal('true'),
        ADMIN_DATABASE_URL: connection,
        MIGRATOR_DATABASE_URL: connection,
        DATABASE_URL: connection,
        PRODUCTION_DATABASE_NAME: z.string(),
      })
      .parse(process.env);
    await provisionProductionDatabase({
      allowProvision: true,
      adminUrl: input.ADMIN_DATABASE_URL,
      migratorUrl: input.MIGRATOR_DATABASE_URL,
      runtimeUrl: input.DATABASE_URL,
      database: input.PRODUCTION_DATABASE_NAME,
    });
    console.log(JSON.stringify({ operation: 'fresh_production_database_created' }));
  } else if (command === 'migrate') {
    const url = connection.parse(process.env.MIGRATOR_DATABASE_URL);
    const applied = await migrate(url);
    console.log(JSON.stringify({ operation: 'migrated', applied: applied.length }));
  } else if (command === 'verify-schema') {
    const url = connection.parse(process.env.MIGRATOR_DATABASE_URL);
    console.log(
      JSON.stringify({ operation: 'schema_verified', migrations: await verifySchema(url) }),
    );
  } else if (command === 'bootstrap-admin') {
    await import('../../database/bootstrap-admin.js');
  } else if (
    command === 'backup' ||
    command === 'restore-check' ||
    command === 'restore-check-runtime'
  ) {
    const input = z
      .object({ PG_BIN: z.string().min(1), BACKUP_FILE: z.string().min(1) })
      .parse(process.env);
    const key = encryptionKey(process.env.BACKUP_ENCRYPTION_KEY);
    try {
      if (command === 'backup') {
        const result = await createBackup({
          connectionString: connection.parse(process.env.BACKUP_DATABASE_URL),
          destination: input.BACKUP_FILE,
          key,
          pgBin: input.PG_BIN,
          ...(process.env.BACKUP_MAX_BYTES === undefined
            ? {}
            : { maxBytes: z.coerce.number().int().positive().parse(process.env.BACKUP_MAX_BYTES) }),
        });
        console.log(
          JSON.stringify({
            operation: 'backup',
            bytes: result.bytes,
            tables: Object.keys(result.verification.tables).length,
            verification_sha256: createHash('sha256')
              .update(JSON.stringify(result.verification))
              .digest('hex'),
          }),
        );
      } else {
        const name = z
          .string()
          .regex(/^fluentduo_[a-z0-9_]{1,40}_restore_(?:check|test)$/u)
          .parse(process.env.RESTORE_DATABASE_NAME);
        const adminUrl = connection.parse(process.env.ADMIN_DATABASE_URL);
        const started = performance.now();
        const options = { source: input.BACKUP_FILE, key, pgBin: input.PG_BIN };
        const target = new URL(adminUrl);
        target.pathname = `/${name}`;
        const drill =
          command === 'restore-check-runtime'
            ? await drillRuntimeRestore({
                ...options,
                adminUrl,
                migratorUrl: connection.parse(process.env.MIGRATOR_DATABASE_URL),
                runtimeUrl: connection.parse(process.env.DATABASE_URL),
                database: name,
              })
            : null;
        const result =
          drill?.verification ??
          (await restoreBackup({
            ...options,
            connectionString: target.href,
          }));
        console.log(
          JSON.stringify({
            operation: drill ? 'restore_runtime_verified' : 'restore_verified',
            tables: Object.keys(result.tables).length,
            migrations: result.migrations.length,
            verification_sha256: createHash('sha256').update(JSON.stringify(result)).digest('hex'),
            ...(drill
              ? { relations: drill.relations, elapsed_ms: Math.round(performance.now() - started) }
              : {}),
          }),
        );
      }
    } finally {
      key.fill(0);
    }
  } else {
    throw new Error(
      'Expected provision, migrate, verify-schema, bootstrap-admin, backup, restore-check or restore-check-runtime',
    );
  }
}

void main().catch((error: unknown) => {
  if (error instanceof z.ZodError)
    console.error(
      `Invalid operation configuration keys: ${error.issues.map((issue) => issue.path.join('.')).join(', ')}`,
    );
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    typeof error.code === 'string' &&
    /^(?:[A-Z0-9]{5}|ENOENT|ECONNREFUSED|ENOTFOUND|EACCES|ETIMEDOUT)$/u.test(error.code)
  )
    console.error(`Operation error code: ${error.code}`);
  const operation = process.argv[2];
  if (
    [
      'provision',
      'migrate',
      'verify-schema',
      'bootstrap-admin',
      'backup',
      'restore-check',
      'restore-check-runtime',
    ].includes(operation ?? '')
  )
    console.error(`Failed production operation: ${operation}`);
  if (
    error instanceof Error &&
    (error.name === 'ProductionProvisionRefusal' ||
      /^Production provisioning failed; database code: (?:[A-Z0-9]{5}|unavailable); inspect partial resources before retrying$/u.test(
        error.message,
      ))
  )
    console.error(error.message);
  console.error(
    'Production operation refused or failed; check opt-in, secrets, fresh target and schema.',
  );
  process.exitCode = 1;
});
