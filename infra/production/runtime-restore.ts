import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { sqlIdentifier } from '../../database/local-guards';
import { restoreBackup } from '../backup/backup';

interface RestoreInput {
  adminUrl: string;
  migratorUrl: string;
  runtimeUrl: string;
  database: string;
  source: string;
  key: Buffer;
  pgBin: string;
}

async function inspectAccess(client: Client, runtime: string) {
  const relations = await client.query(
    `SELECT c.relname, c.relkind, pg_get_userbyid(c.relowner) AS owner,
       ARRAY(SELECT p FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
         WHERE has_table_privilege($1,c.oid,p) ORDER BY p) AS rights,
       ARRAY(SELECT a.attname || ':' || p
         FROM pg_attribute a CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) p
         WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped
           AND has_column_privilege($1,c.oid,a.attnum,p) ORDER BY a.attnum,p) AS column_rights
     FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
     WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m','f')
     ORDER BY c.relname`,
    [runtime],
  );
  const boundary = await client.query(
    `SELECT has_database_privilege($1,current_database(),'CONNECT') AS can_connect,
            has_database_privilege($1,current_database(),'CREATE') AS can_create_database_objects,
            has_database_privilege($1,current_database(),'TEMP') AS can_create_temp,
            has_schema_privilege($1,'public','USAGE') AS can_use_schema,
            has_schema_privilege($1,'public','CREATE') AS can_create_in_schema`,
    [runtime],
  );
  const routines = await client.query(
    `SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS arguments,
            pg_get_userbyid(p.proowner) AS owner, has_function_privilege($1,p.oid,'EXECUTE') AS can_execute
     FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='public' ORDER BY p.proname,arguments`,
    [runtime],
  );
  return { relations: relations.rows, boundary: boundary.rows, routines: routines.rows };
}

export async function drillRuntimeRestore(input: RestoreInput) {
  if (!/^fluentduo_[a-z0-9_]{1,40}_restore_(?:check|test)$/u.test(input.database))
    throw new Error('Expected a dedicated restore database');
  const [admin, migrator, runtime] = [input.adminUrl, input.migratorUrl, input.runtimeUrl].map(
    (value) => new URL(value),
  );
  if (!admin || !migrator || !runtime) throw new Error('Missing restore connections');
  if (
    [admin, migrator, runtime].some(
      (url) => url.protocol !== 'postgresql:' || url.host !== admin.host || url.search || url.hash,
    ) ||
    admin.pathname !== '/postgres' ||
    migrator.pathname !== runtime.pathname ||
    migrator.pathname === `/${input.database}`
  )
    throw new Error('Expected same-server restore connections and a separate target');
  const [adminRole, owner, runtimeRole] = [admin, migrator, runtime].map((url) =>
    decodeURIComponent(url.username),
  );
  if (!adminRole || !owner || !runtimeRole || new Set([adminRole, owner, runtimeRole]).size !== 3)
    throw new Error('Expected distinct maintenance, owner and runtime roles');

  const database = sqlIdentifier(input.database);
  const sourceOwner = new Client({ connectionString: migrator.href });
  const maintenance = new Client({ connectionString: admin.href });
  let created = false;
  try {
    await sourceOwner.connect();
    const role = await sourceOwner.query<{ allowed: boolean }>(
      `SELECT rolcanlogin AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
              AND NOT pg_has_role(rolname,$2,'MEMBER') AS allowed
       FROM pg_roles WHERE rolname=$1`,
      [runtimeRole, owner],
    );
    if (!role.rows[0]?.allowed) throw new Error('Expected an unprivileged application login');
    const expected = await inspectAccess(sourceOwner, runtimeRole);
    await maintenance.connect();
    await maintenance.query(
      `CREATE DATABASE ${database} OWNER ${sqlIdentifier(owner)} TEMPLATE template0 ALLOW_CONNECTIONS false`,
    );
    created = true;
    await maintenance.query(`REVOKE ALL ON DATABASE ${database} FROM PUBLIC`);
    await maintenance.query(
      `GRANT CONNECT ON DATABASE ${database} TO ${sqlIdentifier(runtimeRole)}`,
    );
    await maintenance.query(`ALTER DATABASE ${database} ALLOW_CONNECTIONS true`);
    migrator.pathname = runtime.pathname = `/${input.database}`;
    const verification = await restoreBackup({
      connectionString: migrator.href,
      source: input.source,
      key: input.key,
      pgBin: input.pgBin,
      restoreAcl: true,
    });
    const restoredOwner = new Client({ connectionString: migrator.href });
    try {
      await restoredOwner.connect();
      const actual = await inspectAccess(restoredOwner, runtimeRole);
      if (JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error('Restored relation owner or runtime privileges differ from the source');
    } finally {
      await restoredOwner.end();
    }
    const application = new Client({ connectionString: runtime.href });
    try {
      await application.connect();
      const login = await application.query<{ role: string; database: string }>(
        'SELECT current_user AS role,current_database() AS database',
      );
      if (login.rows[0]?.role !== runtimeRole || login.rows[0]?.database !== input.database)
        throw new Error('Restore runtime login did not reach the expected database');
      await application.query('BEGIN');
      try {
        await application.query('SELECT id FROM users LIMIT 1');
        await application.query('SELECT kind FROM credit_entries LIMIT 1');
        await application.query('SELECT version FROM lesson_agendas LIMIT 1');
        await application.query(
          `INSERT INTO audit_events(id,action,entity_type,trace_id) VALUES($1,'restore.probe','restore',$2)`,
          [randomUUID(), randomUUID()],
        );
      } finally {
        await application.query('ROLLBACK');
      }
    } finally {
      await application.end();
    }
    return { verification, relations: expected.relations.length };
  } finally {
    try {
      if (created) await maintenance.query(`DROP DATABASE ${database}`);
    } finally {
      await sourceOwner.end();
      await maintenance.end();
    }
  }
}
