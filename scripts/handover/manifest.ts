import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { demoDatabase, demoPassword, localPostgres } from '../../database/local-guards';

const account = z.object({ id: z.uuid(), email: z.email() });
const manifestSchema = z.object({
  database: z.string(),
  seeded_at: z.iso.datetime(),
  accounts: z.object({ teacher: account, student: account, other_student: account }),
  enrollments: z
    .array(
      z.object({
        id: z.uuid(),
        student_id: z.uuid(),
        teacher_id: z.uuid(),
        past_lesson_id: z.uuid(),
      }),
    )
    .min(1),
  published_plan_id: z.uuid(),
  draft_plan_id: z.uuid(),
  baseline_correction_id: z.uuid(),
  future_from: z.iso.datetime(),
  future_to: z.iso.datetime(),
});
export type DemoManifest = z.infer<typeof manifestSchema>;

export async function handoverConfiguration(env: NodeJS.ProcessEnv) {
  const target = demoDatabase(env);
  const database = target.pathname.slice(1);
  if (env.ALLOW_HANDOVER_JOURNEY !== 'true') throw new Error('Explicit handover opt-in required');
  const runtime = localPostgres(z.string().parse(env.DATABASE_URL));
  if (
    runtime.pathname !== target.pathname ||
    runtime.hostname !== target.hostname ||
    runtime.port !== target.port
  )
    throw new Error('Runtime and demo target must match');
  const origin = z.url().parse(env.APP_ORIGIN);
  const url = new URL(origin);
  if (
    url.protocol !== 'https:' ||
    !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) ||
    url.origin !== origin
  )
    throw new Error('Collection runs only against a local HTTPS origin');
  const manifest = manifestSchema.parse(
    JSON.parse(await readFile(resolve('.data/demo', `${database}.json`), 'utf8')),
  );
  if (manifest.database !== database) throw new Error('Demo manifest target mismatch');
  return {
    origin,
    manifest,
    password: demoPassword.parse(env.DEMO_PASSWORD),
    adminEmail: z.email().parse(env.BOOTSTRAP_ADMIN_EMAIL),
    adminPassword: z.string().min(12).parse(env.BOOTSTRAP_ADMIN_PASSWORD),
    ca: env.HANDOVER_CA_FILE ? await readFile(env.HANDOVER_CA_FILE) : undefined,
  };
}
