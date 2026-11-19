import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(0).max(65535).default(3000),
  APP_HOST: z.enum(['127.0.0.1', '0.0.0.0']).default('127.0.0.1'),
  APP_ORIGIN: z
    .url()
    .refine((value) => new URL(value).protocol === 'https:', 'HTTPS origin required'),
  DATABASE_URL: z.string().startsWith('postgresql://'),
  CSRF_SECRET: z
    .string()
    .min(32)
    .refine((value) => !value.startsWith('REPLACE_'), 'Replace example secret'),
  MEETING_HOSTS: z.string().default('meet.google.com,zoom.us'),
  DB_POOL_MAX: z.coerce.number().int().min(1).max(30).default(10),
  SESSION_HOURS: z.coerce.number().int().min(1).max(24).default(12),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(2).default(0),
});

export class AppConfig {
  readonly env: z.infer<typeof envSchema>;
  constructor(input: NodeJS.ProcessEnv = process.env) {
    const result = envSchema.safeParse(input);
    if (!result.success) {
      throw new Error(
        `Invalid configuration keys: ${result.error.issues.map((i) => i.path.join('.')).join(', ')}`,
      );
    }
    if (new URL(result.data.APP_ORIGIN).origin !== result.data.APP_ORIGIN) {
      throw new Error('APP_ORIGIN must be an origin without path/trailing slash');
    }
    if (
      result.data.NODE_ENV === 'production' &&
      (input.TRUST_PROXY_HOPS === undefined || input.TRUST_PROXY_HOPS.trim() === '')
    ) {
      throw new Error('TRUST_PROXY_HOPS must be set explicitly in production');
    }
    this.env = result.data;
  }
}
