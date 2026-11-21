import { randomBytes } from 'node:crypto';
import { appendFile } from 'node:fs/promises';
import { Client } from 'pg';
import { localPostgres } from '../database/local-guards';
import { migrate } from '../database/migration-runner';

async function main(): Promise<void> {
  const connection = process.env.TEST_ADMIN_DATABASE_URL;
  const target = process.env.GITHUB_ENV;
  if (!target) throw new Error('GITHUB_ENV required for CI-only provisioning');
  if (!connection || process.env.NODE_ENV !== 'test')
    throw new Error('Explicit test admin URL to *_test database required');
  const adminUrl = localPostgres(connection);
  if (!adminUrl.pathname.endsWith('_test'))
    throw new Error('Explicit test admin URL to *_test database required');
  const client = new Client({ connectionString: connection });
  await client.connect();
  const writerPassword = randomBytes(32).toString('hex'),
    ownerPassword = randomBytes(32).toString('hex');
  console.log(`::add-mask::${writerPassword}`);
  console.log(`::add-mask::${ownerPassword}`);
  const literal = (input: string) => `'${input.replaceAll("'", "''")}'`;
  try {
    await client.query('BEGIN');
    // This script provisions a new ephemeral test database, never an existing app installation.
    const exists = await client.query(
      "SELECT rolname FROM pg_roles WHERE rolname IN ('app_test_runtime','app_test_migrator')",
    );
    if (exists.rowCount) throw new Error('Test roles already exist; refusing to alter credentials');
    await client.query(
      `DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='app_reader') THEN CREATE ROLE app_reader NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='app_writer') THEN CREATE ROLE app_writer NOLOGIN; END IF; END $$`,
    );
    await client.query(
      `CREATE ROLE app_test_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD ${literal(ownerPassword)}`,
    );
    await client.query(
      `CREATE ROLE app_test_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD ${literal(writerPassword)}`,
    );
    await client.query('GRANT app_reader,app_writer TO app_test_runtime');
    const database = adminUrl.pathname.slice(1);
    if (!/^[a-z][a-z0-9_]*_test$/.test(database)) throw new Error('Invalid database name');
    await client.query(`ALTER DATABASE "${database}" OWNER TO app_test_migrator`);
    await client.query(`REVOKE ALL ON DATABASE "${database}" FROM PUBLIC`);
    await client.query(`GRANT CONNECT ON DATABASE "${database}" TO app_test_runtime`);
    await client.query('REVOKE CREATE ON SCHEMA public FROM PUBLIC');
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
  const runtime = new URL(connection);
  runtime.username = 'app_test_runtime';
  runtime.password = writerPassword;
  const migrator = new URL(connection);
  migrator.username = 'app_test_migrator';
  migrator.password = ownerPassword;
  await migrate(migrator.href);
  const values = {
    TEST_DATABASE_URL: runtime.href,
    TEST_MIGRATOR_DATABASE_URL: migrator.href,
    DATABASE_URL: runtime.href,
    MIGRATOR_DATABASE_URL: migrator.href,
  };
  for (const value of Object.values(values)) console.log(`::add-mask::${value}`);
  await appendFile(
    target,
    Object.entries(values)
      .map(([key, value]) => `${key}=${value}`)
      .join('\n') + '\n',
  );
  console.log('Ephemeral test database roles and migrations ready');
}
void main().catch(() => {
  console.error('Test database provisioning failed');
  process.exitCode = 1;
});
