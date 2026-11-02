import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { Client } from 'pg';
import { localPostgres, sqlIdentifier, sqlLiteral } from '../../database/local-guards';
import { migrate } from '../../database/migration-runner';
import { provisionProductionDatabase } from '../../infra/production/provision-database';
import type { ProductionDatabaseInput } from '../../infra/production/provision-database';

function inputForTest(): ProductionDatabaseInput {
  const source = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;
  assert.ok(source, 'Explicit loopback test database administrator URL required');
  const admin = localPostgres(source);
  admin.pathname = '/postgres';
  const suffix = randomBytes(8).toString('hex');
  const database = `fluentduo_production_${suffix}_test`;
  const account = (kind: 'migrator' | 'runtime') => {
    const url = new URL(admin);
    url.pathname = `/${database}`;
    url.username = `fd_prod_${suffix}_${kind}`;
    url.password = randomBytes(32).toString('hex');
    return url.href;
  };
  return {
    allowProvision: true,
    adminUrl: admin.href,
    migratorUrl: account('migrator'),
    runtimeUrl: account('runtime'),
    database,
  };
}

async function cleanOwned(
  admin: Client,
  input: ProductionDatabaseInput,
  extraRoles: string[] = [],
) {
  if (!/^fluentduo_production_[a-f0-9]{16}_test$/.test(input.database))
    throw new Error('Unexpected production provisioning test target');
  const roles = [
    new URL(input.migratorUrl).username,
    new URL(input.runtimeUrl).username,
    ...extraRoles,
  ];
  if (
    roles.some((role) => !/^fd_prod_[a-f0-9]{16}_(?:migrator|runtime|conflict|grantor)$/.test(role))
  )
    throw new Error('Unexpected production provisioning cleanup role');
  const existing = await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [
    input.database,
  ]);
  if (existing.rowCount) await admin.query(`DROP DATABASE ${sqlIdentifier(input.database)}`);
  for (const role of roles) await admin.query(`DROP ROLE IF EXISTS ${sqlIdentifier(role)}`);
}

async function adminFor(input: ProductionDatabaseInput) {
  const admin = new Client({ connectionString: input.adminUrl });
  await admin.connect();
  return admin;
}

test('production provisioning validates explicit opt-in, exact target, credentials and server before connecting', async () => {
  const base: ProductionDatabaseInput = {
    allowProvision: true,
    adminUrl: `postgresql://postgres:${randomBytes(32).toString('hex')}@127.0.0.1:1/postgres`,
    migratorUrl: `postgresql://migrator:${randomBytes(32).toString('hex')}@127.0.0.1:1/fluentduo_probe_test`,
    runtimeUrl: `postgresql://runtime:${randomBytes(32).toString('hex')}@127.0.0.1:1/fluentduo_probe_test`,
    database: 'fluentduo_probe_test',
  };
  await assert.rejects(provisionProductionDatabase({ ...base, allowProvision: false }), /opt-in/);
  await assert.rejects(provisionProductionDatabase({ ...base, database: 'postgres' }), /fresh/);
  await assert.rejects(
    provisionProductionDatabase({
      ...base,
      runtimeUrl: base.runtimeUrl.replace('127.0.0.1', 'localhost'),
    }),
    /one server/,
  );
  await assert.rejects(
    provisionProductionDatabase({
      ...base,
      migratorUrl: base.migratorUrl.replace('_probe_test', '_other_test'),
    }),
    /exact database/,
  );
  const wrongMaintenanceDatabase = new URL(base.adminUrl);
  wrongMaintenanceDatabase.pathname = '/fluentduo_probe_test';
  await assert.rejects(
    provisionProductionDatabase({
      ...base,
      adminUrl: wrongMaintenanceDatabase.href,
    }),
    /exact database/,
  );
  const weak = new URL(base.runtimeUrl);
  weak.password = 'short';
  await assert.rejects(provisionProductionDatabase({ ...base, runtimeUrl: weak.href }), /strong/);
  const sameRole = new URL(base.runtimeUrl);
  sameRole.username = 'migrator';
  await assert.rejects(
    provisionProductionDatabase({ ...base, runtimeUrl: sameRole.href }),
    /distinct/,
  );
  const reserved = new URL(base.runtimeUrl);
  reserved.username = 'app_writer';
  await assert.rejects(
    provisionProductionDatabase({ ...base, runtimeUrl: reserved.href }),
    /application roles/,
  );
  await assert.rejects(
    provisionProductionDatabase({ ...base, runtimeUrl: `${base.runtimeUrl}?host=localhost` }),
    /connection configuration/,
  );
});

test('production provisioning never changes an existing database or creates its proposed roles', async () => {
  const input = inputForTest();
  const admin = await adminFor(input);
  const target = new URL(input.adminUrl);
  target.pathname = `/${input.database}`;
  try {
    await admin.query(`CREATE DATABASE ${sqlIdentifier(input.database)}`);
    const canary = new Client({ connectionString: target.href });
    await canary.connect();
    try {
      await canary.query('CREATE TABLE provisioning_canary(value TEXT NOT NULL)');
      const value = randomBytes(16).toString('hex');
      await canary.query('INSERT INTO provisioning_canary(value) VALUES($1)', [value]);
      await assert.rejects(provisionProductionDatabase(input), /already exists/);
      assert.deepEqual((await canary.query('SELECT value FROM provisioning_canary')).rows, [
        { value },
      ]);
      assert.equal(
        (
          await admin.query('SELECT 1 FROM pg_roles WHERE rolname=ANY($1::text[])', [
            [new URL(input.migratorUrl).username, new URL(input.runtimeUrl).username],
          ])
        ).rowCount,
        0,
      );
    } finally {
      await canary.end();
    }
  } finally {
    await cleanOwned(admin, input);
    await admin.end();
  }
});

test('production roles migrate all revisions with a constrained runtime and refuse retry without rotating credentials', async () => {
  const input = inputForTest();
  const admin = await adminFor(input);
  try {
    await provisionProductionDatabase(input);
    assert.equal((await migrate(input.migratorUrl)).length, 12);
    const roles = [new URL(input.migratorUrl).username, new URL(input.runtimeUrl).username];
    const flags = await admin.query<{
      rolname: string;
      rolcanlogin: boolean;
      rolinherit: boolean;
      privileged: boolean;
    }>(
      `SELECT rolname,rolcanlogin,rolinherit,(rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls) AS privileged
       FROM pg_roles WHERE rolname=ANY($1::text[]) ORDER BY rolname`,
      [roles],
    );
    assert.equal(flags.rows.length, 2);
    assert.ok(flags.rows.every((row) => row.rolcanlogin && row.rolinherit && !row.privileged));
    const ownership = await admin.query<{ owner: string; public_connect: boolean }>(
      `SELECT pg_get_userbyid(datdba) AS owner,EXISTS(
        SELECT 1 FROM aclexplode(COALESCE(datacl,acldefault('d',datdba))) permission
        WHERE permission.grantee=0 AND permission.privilege_type='CONNECT') AS public_connect
       FROM pg_database WHERE datname=$1`,
      [input.database],
    );
    assert.deepEqual(ownership.rows[0], { owner: roles[0], public_connect: false });
    const runtime = new Client({ connectionString: input.runtimeUrl });
    await runtime.connect();
    try {
      assert.equal((await runtime.query('SELECT count(*)::int AS n FROM users')).rows[0]?.n, 0);
      await assert.rejects(
        runtime.query('CREATE TABLE forbidden_ddl(id INTEGER)'),
        /permission denied/,
      );
      await assert.rejects(
        runtime.query('UPDATE credit_movements SET settlement_kind=NULL'),
        /permission denied/,
      );
      await assert.rejects(
        runtime.query("UPDATE audit_events SET action='forbidden'"),
        /permission denied/,
      );
      const membership = await runtime.query<{ parent: string; admin_option: boolean }>(
        `SELECT parent.rolname AS parent,membership.admin_option FROM pg_auth_members membership
         JOIN pg_roles parent ON parent.oid=membership.roleid JOIN pg_roles child ON child.oid=membership.member
         WHERE child.rolname=current_user ORDER BY parent.rolname`,
      );
      assert.deepEqual(membership.rows, [
        { parent: 'app_reader', admin_option: false },
        { parent: 'app_writer', admin_option: false },
      ]);
    } finally {
      await runtime.end();
    }
    const changed = new URL(input.runtimeUrl);
    changed.password = randomBytes(32).toString('hex');
    await assert.rejects(
      provisionProductionDatabase({ ...input, runtimeUrl: changed.href }),
      /already exists/,
    );
    const original = new Client({ connectionString: input.runtimeUrl });
    await original.connect();
    try {
      assert.equal((await original.query('SELECT count(*)::int AS n FROM users')).rows[0]?.n, 0);
    } finally {
      await original.end();
    }
  } finally {
    await cleanOwned(admin, input);
    await admin.end();
  }
});

test('production provisioning refuses an existing role before creating a database or another role', async () => {
  const input = inputForTest();
  const admin = await adminFor(input);
  const existingRole = new URL(input.migratorUrl).username;
  try {
    await admin.query(`CREATE ROLE ${sqlIdentifier(existingRole)} NOLOGIN`);
    await assert.rejects(provisionProductionDatabase(input), /role already exists/);
    assert.equal(
      (await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [input.database])).rowCount,
      0,
    );
    assert.equal(
      (
        await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [
          new URL(input.runtimeUrl).username,
        ])
      ).rowCount,
      0,
    );
    assert.equal(
      (
        await admin.query<{ login: boolean }>(
          'SELECT rolcanlogin AS login FROM pg_roles WHERE rolname=$1',
          [existingRole],
        )
      ).rows[0]?.login,
      false,
    );
  } finally {
    await cleanOwned(admin, input);
    await admin.end();
  }
});

test('production provisioning refuses an unexpected administrative application-group membership without changing targets', async () => {
  const input = inputForTest();
  const admin = await adminFor(input);
  const suffix = randomBytes(8).toString('hex');
  const grantor = `fd_prod_${suffix}_grantor`;
  try {
    assert.equal(
      (await admin.query("SELECT 1 FROM pg_roles WHERE rolname='app_writer'")).rowCount,
      1,
      'Test cluster application groups must be prepared',
    );
    await admin.query(
      `CREATE ROLE ${sqlIdentifier(grantor)} NOLOGIN PASSWORD ${sqlLiteral(randomBytes(32).toString('hex'))}`,
    );
    await admin.query(`GRANT app_writer TO ${sqlIdentifier(grantor)} WITH ADMIN OPTION`);
    await assert.rejects(
      provisionProductionDatabase(input),
      /Unexpected existing application group membership/,
    );
    assert.equal(
      (await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [input.database])).rowCount,
      0,
    );
    assert.equal(
      (
        await admin.query('SELECT 1 FROM pg_roles WHERE rolname=ANY($1::text[])', [
          [new URL(input.migratorUrl).username, new URL(input.runtimeUrl).username],
        ])
      ).rowCount,
      0,
    );
  } finally {
    await cleanOwned(admin, input, [grantor]);
    await admin.end();
  }
});

test('concurrent production provisioners create one database and one pair of roles', async () => {
  const input = inputForTest();
  const admin = await adminFor(input);
  try {
    const results = await Promise.allSettled([
      provisionProductionDatabase(input),
      provisionProductionDatabase(input),
    ]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    const failure = results.find((result) => result.status === 'rejected');
    assert.ok(failure?.status === 'rejected' && failure.reason instanceof Error);
    assert.match(failure.reason.message, /already exists/);
    assert.equal(
      (await admin.query('SELECT 1 FROM pg_database WHERE datname=$1', [input.database])).rowCount,
      1,
    );
    assert.equal(
      (
        await admin.query('SELECT 1 FROM pg_roles WHERE rolname=ANY($1::text[])', [
          [new URL(input.migratorUrl).username, new URL(input.runtimeUrl).username],
        ])
      ).rowCount,
      2,
    );
  } finally {
    await cleanOwned(admin, input);
    await admin.end();
  }
});
