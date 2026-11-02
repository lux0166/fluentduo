import { Client } from 'pg';
import { sqlIdentifier, sqlLiteral } from '../../database/local-guards';

// Serializes fresh production role/database creation in the maintenance database.
const PRODUCTION_PROVISION_LOCK = 741902313;
const APPLICATION_GROUPS = ['app_reader', 'app_writer'] as const;

export interface ProductionDatabaseInput {
  allowProvision: boolean;
  adminUrl: string;
  migratorUrl: string;
  runtimeUrl: string;
  database: string;
}

class ProvisionRefusal extends Error {
  override readonly name = 'ProductionProvisionRefusal';
}

function connection(value: string): URL {
  try {
    const url = new URL(value);
    if (url.protocol !== 'postgresql:' || !url.hostname || url.search || url.hash)
      throw new Error('Invalid connection');
    sqlIdentifier(decodeURIComponent(url.username));
    if (!url.password || decodeURIComponent(url.password).includes('\0'))
      throw new Error('Invalid authentication');
    return url;
  } catch {
    throw new ProvisionRefusal('Invalid production PostgreSQL connection configuration');
  }
}

function credentials(url: URL) {
  const role = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (
    APPLICATION_GROUPS.some((group) => group === role) ||
    role.startsWith('pg_') ||
    password.length < 32
  )
    throw new ProvisionRefusal(
      'Distinct application roles and strong generated passwords required',
    );
  return { role, password };
}

export async function provisionProductionDatabase(input: ProductionDatabaseInput): Promise<void> {
  if (input.allowProvision !== true)
    throw new ProvisionRefusal('Explicit production database provisioning opt-in required');
  if (!/^fluentduo_[a-z0-9_]{1,40}_(?:prod|test)$/.test(input.database))
    throw new ProvisionRefusal('A fresh fluentduo_*_prod or fluentduo_*_test database is required');
  const adminUrl = connection(input.adminUrl);
  const migratorUrl = connection(input.migratorUrl);
  const runtimeUrl = connection(input.runtimeUrl);
  const sameServer = (url: URL) =>
    url.hostname === adminUrl.hostname && (url.port || '5432') === (adminUrl.port || '5432');
  if (
    adminUrl.pathname !== '/postgres' ||
    !sameServer(migratorUrl) ||
    !sameServer(runtimeUrl) ||
    migratorUrl.pathname !== `/${input.database}` ||
    runtimeUrl.pathname !== `/${input.database}`
  )
    throw new ProvisionRefusal(
      'Production connections must target one server and the exact database',
    );
  const migrator = credentials(migratorUrl);
  const runtime = credentials(runtimeUrl);
  const roles = [migrator.role, runtime.role];
  if (new Set([...roles, decodeURIComponent(adminUrl.username)]).size !== 3)
    throw new ProvisionRefusal('Bootstrap, migrator and runtime roles must be distinct');

  const client = new Client({ connectionString: adminUrl.href, connectionTimeoutMillis: 5000 });
  let locked = false;
  try {
    await client.connect();
    await client.query('SELECT pg_advisory_lock($1)', [PRODUCTION_PROVISION_LOCK]);
    locked = true;
    if (
      (await client.query('SELECT 1 FROM pg_database WHERE datname=$1', [input.database])).rowCount
    )
      throw new ProvisionRefusal(
        'Production database already exists; provisioning never resets it',
      );
    if (
      (await client.query('SELECT 1 FROM pg_roles WHERE rolname=ANY($1::text[])', [roles])).rowCount
    )
      throw new ProvisionRefusal('Application role already exists; inspect partial provisioning');
    const groups = await client.query<{ rolname: string; unsafe: boolean }>(
      `SELECT rolname,(rolcanlogin OR rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AS unsafe
       FROM pg_roles WHERE rolname=ANY($1::text[])`,
      [APPLICATION_GROUPS],
    );
    if (groups.rows.some((group) => group.unsafe))
      throw new ProvisionRefusal('Unsafe existing application group');
    const memberships = await client.query(
      `SELECT 1 FROM pg_auth_members membership JOIN pg_roles app_group
       ON membership.member=app_group.oid OR membership.roleid=app_group.oid
       WHERE app_group.rolname=ANY($1::text[])
       AND (membership.member=app_group.oid OR membership.admin_option) LIMIT 1`,
      [APPLICATION_GROUPS],
    );
    if (memberships.rowCount)
      throw new ProvisionRefusal('Unexpected existing application group membership');

    await client.query('BEGIN');
    try {
      await client.query('SET LOCAL standard_conforming_strings=on');
      for (const group of APPLICATION_GROUPS) {
        if (!groups.rows.some((existing) => existing.rolname === group))
          await client.query(
            `CREATE ROLE ${sqlIdentifier(group)} NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
          );
      }
      for (const account of [migrator, runtime])
        await client.query(
          `CREATE ROLE ${sqlIdentifier(account.role)} LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${sqlLiteral(account.password)}`,
        );
      await client.query(`GRANT app_reader,app_writer TO ${sqlIdentifier(runtime.role)}`);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
    // CREATE DATABASE cannot be transactional. Keep a failed partial target closed for recovery.
    await client.query(
      `CREATE DATABASE ${sqlIdentifier(input.database)} OWNER ${sqlIdentifier(migrator.role)} ALLOW_CONNECTIONS false`,
    );
    await client.query(`REVOKE ALL ON DATABASE ${sqlIdentifier(input.database)} FROM PUBLIC`);
    await client.query(
      `GRANT CONNECT ON DATABASE ${sqlIdentifier(input.database)} TO ${sqlIdentifier(runtime.role)}`,
    );
    await client.query(`ALTER DATABASE ${sqlIdentifier(input.database)} ALLOW_CONNECTIONS true`);
  } catch (error) {
    if (error instanceof ProvisionRefusal) throw error;
    const code =
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      typeof error.code === 'string' &&
      /^[A-Z0-9]{5}$/u.test(error.code)
        ? error.code
        : 'unavailable';
    throw new Error(
      `Production provisioning failed; database code: ${code}; inspect partial resources before retrying`,
    );
  } finally {
    if (locked)
      await client
        .query('SELECT pg_advisory_unlock($1)', [PRODUCTION_PROVISION_LOCK])
        .catch(() => undefined);
    await client.end();
  }
}
