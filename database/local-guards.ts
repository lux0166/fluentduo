import { z } from 'zod';

export function localPostgres(value: string): URL {
  const url = new URL(value);
  if (
    url.protocol !== 'postgresql:' ||
    !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
    url.search ||
    url.hash
  )
    throw new Error('Explicit loopback PostgreSQL URL without query parameters required');
  return url;
}

export function demoDatabase(env: NodeJS.ProcessEnv): URL {
  if (env.NODE_ENV !== 'development' || env.ALLOW_DEMO_SEED !== 'true')
    throw new Error('Demo seed requires development and explicit ALLOW_DEMO_SEED=true');
  const url = localPostgres(z.string().parse(env.MIGRATOR_DATABASE_URL));
  if (!/^\/fluentduo_[a-z0-9_]+_demo$/.test(url.pathname))
    throw new Error('A dedicated fluentduo_*_demo database is required');
  return url;
}

export const demoPassword = z
  .string()
  .min(20)
  .max(128)
  .refine((value) => !/^(?:CHANGE_ME|REPLACE_)/.test(value));

export function sqlIdentifier(value: string): string {
  if (!/^[a-z][a-z0-9_]{0,62}$/.test(value)) throw new Error('Invalid SQL identifier');
  return `"${value}"`;
}

export function sqlLiteral(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}
