import { randomBytes } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Client } from 'pg';
import { localPostgres, sqlIdentifier, sqlLiteral } from './local-guards';

export async function provisionLocal(env: NodeJS.ProcessEnv): Promise<string> {
  if (env.NODE_ENV === 'production' || env.ALLOW_LOCAL_PROVISION !== 'true')
    throw new Error('Explicit ALLOW_LOCAL_PROVISION=true outside production is required');
  const adminUrl = localPostgres(env.LOCAL_ADMIN_DATABASE_URL ?? '');
  const database = env.LOCAL_DATABASE_NAME ?? '';
  if (!/^fluentduo_[a-z0-9_]{1,40}_(?:demo|dev|test)$/.test(database))
    throw new Error('Fresh fluentduo_*_demo, *_dev or *_test database required');
  const envFile = env.LOCAL_ENV_FILE ?? '.env.demo.local';
  if (!/^\.env\.[a-z0-9.-]+$/.test(envFile) || envFile.endsWith('example'))
    throw new Error('A new ignored .env.* file in the workspace root is required');
  const origin = env.APP_ORIGIN ?? 'https://localhost:8443';
  const parsedOrigin = new URL(origin);
  if (
    parsedOrigin.protocol !== 'https:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(parsedOrigin.hostname) ||
    parsedOrigin.origin !== origin
  )
    throw new Error('Local HTTPS origin without a path is required');
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1024 || port > 65535)
    throw new Error('Unprivileged local API port required');
  const suffix = randomBytes(8).toString('hex');
  const migratorRole = `fd_${suffix}_migrator`;
  const runtimeRole = `fd_${suffix}_runtime`;
  const migrator = new URL(adminUrl);
  const runtime = new URL(adminUrl);
  migrator.pathname = runtime.pathname = `/${database}`;
  migrator.username = migratorRole;
  runtime.username = runtimeRole;
  migrator.password = randomBytes(32).toString('hex');
  runtime.password = randomBytes(32).toString('hex');
  const configuration = {
    NODE_ENV: 'development',
    APP_HOST: '127.0.0.1',
    PORT: String(port),
    APP_ORIGIN: origin,
    DATABASE_URL: runtime.href,
    MIGRATOR_DATABASE_URL: migrator.href,
    CSRF_SECRET: randomBytes(48).toString('hex'),
    MEETING_HOSTS: 'meet.google.com,zoom.us',
    DB_POOL_MAX: '10',
    SESSION_HOURS: '12',
    TRUST_PROXY_HOPS: '1',
    ALLOW_ADMIN_BOOTSTRAP: 'true',
    BOOTSTRAP_ADMIN_EMAIL: 'admin@example.invalid',
    BOOTSTRAP_ADMIN_NAME: 'Demo administrator',
    BOOTSTRAP_ADMIN_PASSWORD: randomBytes(24).toString('base64url'),
    ALLOW_DEMO_SEED: 'true',
    DEMO_PASSWORD: randomBytes(24).toString('base64url'),
    ALLOW_HANDOVER_JOURNEY: 'true',
  };
  const client = new Client({ connectionString: adminUrl.href, connectionTimeoutMillis: 3000 });
  await client.connect();
  try {
    // Fail before writing credentials or creating roles if the target already exists.
    if ((await client.query('SELECT 1 FROM pg_database WHERE datname=$1', [database])).rowCount)
      throw new Error('Database already exists; refusing to alter it');
    const sharedRoles = await client.query<{ unsafe: boolean }>(
      `SELECT (rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls) AS unsafe FROM pg_roles WHERE rolname IN ('app_reader','app_writer')`,
    );
    if (sharedRoles.rows.some((row) => row.unsafe))
      throw new Error('Unsafe shared application role');
    // Exclusive creation preserves existing files. If provisioning fails, retain this file for
    // diagnosis/recovery; never silently rotate credentials or drop an existing database.
    await writeFile(
      resolve(envFile),
      Object.entries(configuration)
        .map(([key, value]) => `${key}=${value}`)
        .join('\n') + '\n',
      { flag: 'wx', mode: 0o600 },
    );
    await client.query('BEGIN');
    try {
      await client.query(
        `DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='app_reader') THEN CREATE ROLE app_reader NOLOGIN; END IF; IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='app_writer') THEN CREATE ROLE app_writer NOLOGIN; END IF; END $$`,
      );
      for (const [role, password] of [
        [migratorRole, migrator.password],
        [runtimeRole, runtime.password],
      ] as const)
        await client.query(
          `CREATE ROLE ${sqlIdentifier(role)} LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS PASSWORD ${sqlLiteral(password)}`,
        );
      await client.query(`GRANT app_reader,app_writer TO ${sqlIdentifier(runtimeRole)}`);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
    await client.query(
      `CREATE DATABASE ${sqlIdentifier(database)} OWNER ${sqlIdentifier(migratorRole)}`,
    );
    await client.query(`REVOKE ALL ON DATABASE ${sqlIdentifier(database)} FROM PUBLIC`);
    await client.query(
      `GRANT CONNECT ON DATABASE ${sqlIdentifier(database)} TO ${sqlIdentifier(runtimeRole)}`,
    );
    return envFile;
  } finally {
    await client.end();
  }
}
