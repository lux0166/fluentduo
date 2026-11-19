import { access } from 'node:fs/promises';
import { promisify } from 'node:util';
import { execFile } from 'node:child_process';
import { createServer } from 'node:net';
import { Client } from 'pg';
import { localPostgres } from '../../database/local-guards';

export class DemoFailure extends Error {
  override name = 'DemoFailure';
  constructor(
    message: string,
    readonly exitCode = 1,
  ) {
    super(message);
  }
}
export const safeFailure = (error: unknown) =>
  error instanceof DemoFailure
    ? error.message
    : 'Demo command failed. Inspect the private run logs; credentials are withheld.';
export type Command = {
  mode: 'qa' | 'preview' | 'stop';
  suite: 'capstone' | 'all' | null;
  run: string | null;
};
export function parseCommand(args: string[]): Command {
  const [mode, ...rest] = args;
  if (!['qa', 'preview', 'stop'].includes(mode ?? ''))
    throw new DemoFailure('Choose qa, preview or stop.');
  const options = new Map<string, string>();
  for (let i = 0; i < rest.length; i += 2) {
    const key = rest[i],
      value = rest[i + 1];
    if (!key || !value || !['--run', '--suite'].includes(key) || options.has(key))
      throw new DemoFailure('Use --run <run_id> or --suite capstone|all once.');
    options.set(key, value);
  }
  const run = options.get('--run') ?? null,
    suite = options.get('--suite') ?? null;
  if (run) runTarget(run);
  if (
    (mode === 'qa' && (run || (suite !== null && !['capstone', 'all'].includes(suite)))) ||
    (mode !== 'qa' && suite !== null) ||
    (mode === 'stop' && !run) ||
    (mode === 'preview' && run && !run.startsWith('preview-'))
  )
    throw new DemoFailure('The mode, run and suite do not match.');
  return {
    mode: mode as Command['mode'],
    run,
    suite: mode === 'qa' ? ((suite ?? 'capstone') as 'capstone' | 'all') : null,
  };
}
export function runTarget(runId: string) {
  if (!/^(qa|preview)-\d{13}$/.test(runId)) throw new DemoFailure('Invalid local demo run ID.');
  const [mode, stamp] = runId.split('-'),
    qa = mode === 'qa';
  return {
    runId,
    mode: qa ? ('qa' as const) : ('preview' as const),
    apiPort: qa ? 3001 : 3002,
    httpsPort: qa ? 8444 : 8445,
    origin: qa ? 'https://localhost:8444' : 'https://localhost:8445',
    database: qa ? `fluentduo_phase5web_${stamp}_demo` : `fluentduo_p16_${stamp}_demo`,
    envFile: `.env.local-demo-${runId}.local`,
    clockFile: qa ? `.data/phase5-clock-${stamp}.txt` : null,
  };
}
export type Target = ReturnType<typeof runTarget>;
export function redact(text: string, env: NodeJS.ProcessEnv) {
  for (const [key, value] of Object.entries(env).sort(
    (a, b) => (b[1]?.length ?? 0) - (a[1]?.length ?? 0),
  ))
    if (value && value.length >= 8 && /(PASSWORD|SECRET|TOKEN|DATABASE_URL)/i.test(key))
      text = text.replaceAll(value, '[redacted]');
  return text.replace(/((?:cookie|x-csrf-token|authorization)\s*[:=])[^\r\n]*/gi, '$1 [redacted]');
}
export async function freePort(port: number) {
  await new Promise<void>((resolve, reject) => {
    const server = createServer();
    server.once('error', () =>
      reject(
        new DemoFailure(`Port ${port} is occupied. Stop its owner or choose a separate session.`),
      ),
    );
    server.listen(port, '127.0.0.1', () =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  });
}
export async function preflight(
  target: Target,
  env: NodeJS.ProcessEnv,
  needsBrowser: boolean,
  existing = false,
) {
  if (env.NODE_ENV === 'production')
    throw new DemoFailure('Local demos refuse NODE_ENV=production.');
  if (
    !/^24\./.test(process.versions.node) ||
    process.versions.node.localeCompare('24.22.1', undefined, { numeric: true }) < 0
  )
    throw new DemoFailure('Use Node24.22.1 or newer within Node24.');
  let url: URL;
  try {
    url = localPostgres(
      existing ? (env.MIGRATOR_DATABASE_URL ?? '') : (env.LOCAL_ADMIN_DATABASE_URL ?? ''),
    );
  } catch {
    throw new DemoFailure(
      'Set LOCAL_ADMIN_DATABASE_URL to an explicit loopback PostgreSQL17.11 administrator URL.',
    );
  }
  await freePort(target.apiPort);
  await freePort(target.httpsPort);
  const caddy = env.CADDY_BIN || 'caddy';
  try {
    const output = await promisify(execFile)(caddy, ['version'], {
      windowsHide: true,
      timeout: 10000,
    });
    if (!/^v2\./.test(output.stdout)) throw new Error('version');
  } catch {
    throw new DemoFailure('Set CADDY_BIN to an installed Caddy2 executable, or add caddy to PATH.');
  }
  let browser = env.FLUENTDUO_CHROMIUM;
  if (needsBrowser) {
    try {
      browser ??= (await import('@playwright/test')).chromium.executablePath();
      await access(browser);
    } catch {
      throw new DemoFailure(
        'Install Playwright Chromium, or set FLUENTDUO_CHROMIUM to an installed browser executable.',
      );
    }
  }
  const db = new Client({ connectionString: url.href, connectionTimeoutMillis: 3000 });
  try {
    await db.connect();
    const version = (
      await db.query<{ version: string }>("SELECT current_setting('server_version') AS version")
    ).rows[0]?.version;
    if (version !== '17.11')
      throw new DemoFailure(
        'This reproducible demo requires PostgreSQL17.11. Use a separate compatible instance.',
      );
    if (
      !existing &&
      (await db.query('SELECT 1 FROM pg_database WHERE datname=$1', [target.database])).rowCount
    )
      throw new DemoFailure(
        'The target database already exists. Resume its preview run or create a fresh run.',
      );
  } catch (error) {
    if (error instanceof DemoFailure) throw error;
    throw new DemoFailure(
      'Cannot reach the configured local PostgreSQL instance. Check its service and private connection configuration.',
    );
  } finally {
    await db.end();
  }
  return { caddy, ...(browser && { browser }) };
}
