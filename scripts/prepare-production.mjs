import { randomBytes } from 'node:crypto';
import { mkdir, writeFile, realpath } from 'node:fs/promises';
import { dirname, resolve, join, relative, isAbsolute, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function within(parent, child) {
  const path = relative(parent, child);
  return path === '' || (!isAbsolute(path) && path !== '..' && !path.startsWith(`..${sep}`));
}
async function privateDestination(destination) {
  const repository = await realpath(fileURLToPath(new URL('..', import.meta.url)));
  let ancestor = dirname(destination);
  for (;;) {
    try {
      const canonical = resolve(await realpath(ancestor), relative(ancestor, destination));
      if (within(repository, canonical) && !within(join(repository, '.data'), canonical))
        throw new Error('In-repository secrets must stay under ignored .data');
      return;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const parent = dirname(ancestor);
      if (parent === ancestor) throw error;
      ancestor = parent;
    }
  }
}

function host(value) {
  const parsed = new URL(`https://${value}`);
  if (
    parsed.host !== value ||
    !/^[a-z0-9.-]+$/u.test(parsed.hostname) ||
    parsed.hostname.startsWith('.') ||
    parsed.hostname.endsWith('.')
  )
    throw new Error('Expected a DNS hostname with an optional port');
  return value;
}
async function main() {
  const destination = resolve(process.argv[2] ?? '');
  if (!process.argv[2] || /[\r\n$]/u.test(destination))
    throw new Error('New output directory required');
  await privateDestination(destination);
  const rootDomain = host(process.env.ROOT_DOMAIN ?? 'fluentduo.tech');
  const appDomain = host(process.env.APP_DOMAIN ?? `www.${rootDomain}`);
  const aliasDomain = host(process.env.ALIAS_DOMAIN ?? `app.${rootDomain}`);
  if (new Set([appDomain, rootDomain, aliasDomain]).size !== 3)
    throw new Error('Canonical, root and alias hosts must differ');
  const database = process.env.PRODUCTION_DATABASE_NAME ?? 'fluentduo_app_prod';
  if (!/^fluentduo_[a-z0-9_]{1,40}_(?:prod|test)$/u.test(database))
    throw new Error('Dedicated database required');
  const email =
    process.env.INITIAL_ADMIN_EMAIL ?? `admin@${new URL(`https://${rootDomain}`).hostname}`;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(email))
    throw new Error('Valid initial admin email required');
  const release =
    process.env.RELEASE_TAG ??
    execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  if (!/^[a-z0-9][a-z0-9_.-]{0,127}$/u.test(release)) throw new Error('Valid release tag required');
  const bind = process.env.WEB_BIND_IP ?? '0.0.0.0';
  if (!['0.0.0.0', '127.0.0.1'].includes(bind))
    throw new Error('Explicit public or loopback bind required');
  const port = (name, fallback) => {
    const value = process.env[name] ?? fallback;
    if (!/^\d+$/u.test(value) || Number(value) < 1 || Number(value) > 65535)
      throw new Error('Valid TCP port required');
    return value;
  };
  const ports = {
    HTTP_PORT: port('HTTP_PORT', '80'),
    HTTPS_PORT: port('HTTPS_PORT', '443'),
    CADDY_HTTPS_PORT: port('CADDY_HTTPS_PORT', '443'),
  };
  await mkdir(dirname(destination), { recursive: true });
  await mkdir(destination, { mode: 0o700 });
  if (process.platform === 'win32') {
    const owner = execFileSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8' });
    const sid = owner.match(/"(S-1-[0-9-]+)"/u)?.[1];
    if (!sid) throw new Error('Windows owner SID unavailable');
    execFileSync('icacls', [destination, '/inheritance:r', '/grant:r', `*${sid}:(OI)(CI)F`], {
      stdio: 'ignore',
    });
  }
  const secrets = join(destination, 'secrets');
  const hostSecrets = process.env.HOST_SECRETS_DIR ?? secrets.replaceAll('\\', '/');
  if (
    /[\r\n$]/u.test(hostSecrets) ||
    (!hostSecrets.startsWith('/') && !/^[A-Z]:\//iu.test(hostSecrets))
  )
    throw new Error('Absolute host secrets directory required');
  await mkdir(secrets, { mode: 0o700 });
  const adminPassword = randomBytes(32).toString('hex');
  const initialPassword = randomBytes(24).toString('base64url');
  const url = (user, password, name) => {
    const value = new URL(`postgresql://db:5432/${name}`);
    value.username = user;
    value.password = password;
    return value.href;
  };
  const values = {
    'db-admin-password': adminPassword,
    'db-admin-url': url('postgres', adminPassword, 'postgres'),
    'db-migrator-url': url('fluentduo_migrator', randomBytes(32).toString('hex'), database),
    'db-runtime-url': url('fluentduo_runtime', randomBytes(32).toString('hex'), database),
    'csrf-secret': randomBytes(48).toString('hex'),
    'backup-key': randomBytes(32).toString('hex'),
    'initial-admin-password': initialPassword,
  };
  // The directory is owner-only. Read-only secret files also work for non-root containers.
  for (const [name, value] of Object.entries(values))
    await writeFile(join(secrets, name), `${value}\n`, { flag: 'wx', mode: 0o444 });
  const configuration = {
    RELEASE_TAG: release,
    APP_DOMAIN: appDomain,
    ROOT_DOMAIN: rootDomain,
    ALIAS_DOMAIN: aliasDomain,
    PRODUCTION_DATABASE_NAME: database,
    INITIAL_ADMIN_EMAIL: email,
    SECRETS_DIR: hostSecrets,
    WEB_BIND_IP: bind,
    ...ports,
  };
  await writeFile(
    join(destination, 'production.env'),
    Object.entries(configuration)
      .map(([name, value]) => `${name}=${JSON.stringify(value)}`)
      .join('\n') + '\n',
    { flag: 'wx', mode: 0o600 },
  );
  await writeFile(
    join(destination, 'initial-admin.txt'),
    `Email: ${email}\nTemporary password: ${initialPassword}\nFirst login must change this password. No email mailbox is created.\n`,
    { flag: 'wx', mode: 0o600 },
  );
  console.log(
    JSON.stringify({
      configuration_directory: destination,
      secrets_generated: Object.keys(values).length,
    }),
  );
}
void main().catch(() => {
  console.error(
    'Production configuration refused or failed; use a fresh private directory and validated input. Existing files are never overwritten.',
  );
  process.exitCode = 1;
});
