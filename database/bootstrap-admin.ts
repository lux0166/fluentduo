import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { z } from 'zod';
import { PasswordHasher } from '../apps/api/src/modules/identity/application/password-hasher';

async function main(): Promise<void> {
  if (process.env.ALLOW_ADMIN_BOOTSTRAP !== 'true')
    throw new Error('Explicit ALLOW_ADMIN_BOOTSTRAP=true required');
  const input = z
    .object({
      MIGRATOR_DATABASE_URL: z.string().startsWith('postgresql://'),
      BOOTSTRAP_ADMIN_EMAIL: z
        .string()
        .trim()
        .pipe(z.email().max(254))
        .transform((v) => v.toLowerCase()),
      BOOTSTRAP_ADMIN_NAME: z.string().trim().min(1).max(200),
      BOOTSTRAP_ADMIN_PASSWORD: z
        .string()
        .min(12)
        .max(128)
        .refine((v) => v.trim().length > 0),
    })
    .parse(process.env);
  const hash = await new PasswordHasher().hash(input.BOOTSTRAP_ADMIN_PASSWORD);
  const client = new Client({ connectionString: input.MIGRATOR_DATABASE_URL });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [741902312]);
    if ((await client.query("SELECT user_id FROM user_roles WHERE role='admin' LIMIT 1")).rowCount)
      throw new Error('An admin already exists; use authenticated account management');
    const id = randomUUID();
    await client.query(
      'INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,TRUE)',
      [id, input.BOOTSTRAP_ADMIN_EMAIL, hash, input.BOOTSTRAP_ADMIN_NAME],
    );
    await client.query("INSERT INTO user_roles(user_id,role) VALUES($1,'admin')", [id]);
    await client.query(
      "INSERT INTO user_admin_roles(user_id,role_id) VALUES($1,'00000000-0000-4000-a000-000000000001') ON CONFLICT DO NOTHING",
      [id],
    );
    await client.query(
      `INSERT INTO audit_events(id,actor_id,action,entity_type,entity_id,trace_id) VALUES($1,$2,'admin.bootstrapped','user',$2,$3)`,
      [randomUUID(), id, randomUUID()],
    );
    await client.query('COMMIT');
    console.log(JSON.stringify({ created_admin_id: id, must_change_password: true }));
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}
void main().catch(() => {
  console.error(
    'Admin bootstrap refused or failed; check safe input, permissions and existing administrators.',
  );
  process.exitCode = 1;
});
