import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { relative, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { z } from 'zod';
import { DemoFailure, runTarget } from './config';

const digest = z.string().regex(/^[a-f0-9]{64}$/);
export const sourceSchema = z
  .object({ commit: z.string().regex(/^[a-f0-9]{40}$/), fingerprint: digest, dirty: z.boolean() })
  .strict();
export const manifestSchema = z
  .object({
    version: z.literal(1),
    runId: z.string(),
    mode: z.enum(['qa', 'preview']),
    state: z.enum(['preparing', 'prepared', 'running', 'stopped', 'failed']),
    source: sourceSchema,
    origin: z.string(),
    apiPort: z.number(),
    database: z.string(),
    envFile: z.string(),
    clockFile: z.string().nullable(),
    caddy: z.string(),
    browser: z.string().optional(),
    apiHash: digest.nullable(),
    webHash: digest.nullable(),
    migrations: z.array(z.object({ name: z.string(), checksum: digest }).strict()),
    createdAt: z.iso.datetime(),
    startedAt: z.iso.datetime().nullable(),
    controlPort: z.number().int().min(1024).max(65535).nullable(),
  })
  .strict()
  .superRefine((value, ctx) => {
    let target;
    try {
      target = runTarget(value.runId);
    } catch {
      ctx.addIssue({ code: 'custom', message: 'run ID' });
      return;
    }
    for (const key of ['mode', 'origin', 'apiPort', 'database', 'envFile', 'clockFile'] as const)
      if (value[key] !== target[key])
        ctx.addIssue({ code: 'custom', message: 'target mismatch', path: [key] });
  });
export type Manifest = z.infer<typeof manifestSchema>;
export function runDirectory(id: string) {
  runTarget(id);
  return resolve('.data/local-demo', id);
}
export async function sourceState() {
  const git = (args: string[]) =>
    execFileSync('git', args, { encoding: 'utf8', windowsHide: true });
  const paths = [
    ...new Set(
      git(['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
        .split('\0')
        .filter(Boolean),
    ),
  ].sort();
  const hash = createHash('sha256');
  for (const path of paths) {
    hash.update(path + '\0');
    try {
      hash.update(await readFile(path));
    } catch {
      hash.update('[missing]');
    }
  }
  return {
    commit: git(['rev-parse', 'HEAD']).trim(),
    dirty: Boolean(git(['status', '--porcelain']).trim()),
    fingerprint: hash.digest('hex'),
  };
}
export async function treeHash(directory: string): Promise<string> {
  const hash = createHash('sha256');
  async function visit(path: string) {
    for (const file of (await readdir(path, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const child = resolve(path, file.name);
      if (file.isSymbolicLink())
        throw new DemoFailure('Build snapshots cannot contain symbolic links.');
      if (file.isDirectory()) await visit(child);
      else {
        hash.update(relative(directory, child).replaceAll('\\', '/') + '\0');
        hash.update(await readFile(child));
      }
    }
  }
  await visit(directory);
  return hash.digest('hex');
}
export async function loadManifest(id: string): Promise<Manifest> {
  const directory = runDirectory(id);
  if ((await realpath(directory)).toLowerCase() !== directory.toLowerCase())
    throw new DemoFailure(
      'Run directory must stay inside this workspace without symlink redirects.',
    );
  const result = manifestSchema.safeParse(
    JSON.parse(await readFile(resolve(directory, 'manifest.json'), 'utf8')),
  );
  if (!result.success || result.data.runId !== id)
    throw new DemoFailure('Run manifest is invalid. Preserve its logs and create a fresh run.');
  return result.data;
}
export async function saveManifest(manifest: Manifest, exclusive = false) {
  const value = manifestSchema.parse(manifest),
    directory = runDirectory(value.runId);
  await mkdir(directory, { recursive: true });
  if ((await realpath(directory)).toLowerCase() !== directory.toLowerCase())
    throw new DemoFailure('Unsafe run directory.');
  await writeFile(resolve(directory, 'manifest.json'), JSON.stringify(value, null, 2) + '\n', {
    flag: exclusive ? 'wx' : 'w',
    mode: 0o600,
  });
}
export async function readEnvironment(manifest: Manifest) {
  const path = resolve(manifest.envFile);
  if ((await realpath(path)).toLowerCase() !== path.toLowerCase())
    throw new DemoFailure('Unsafe environment file.');
  const values = parseEnv(await readFile(path, 'utf8'));
  for (const key of ['DATABASE_URL', 'MIGRATOR_DATABASE_URL']) {
    const url = new URL(values[key] ?? '');
    if (
      url.protocol !== 'postgresql:' ||
      url.pathname !== '/' + manifest.database ||
      !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
    )
      throw new DemoFailure('Run environment and manifest database do not match.');
  }
  if (
    values.APP_HOST !== '127.0.0.1' ||
    values.APP_ORIGIN !== manifest.origin ||
    values.PORT !== String(manifest.apiPort) ||
    !values.LOCAL_DEMO_CONTROL_KEY
  )
    throw new DemoFailure('Run environment and manifest service configuration do not match.');
  return values;
}
