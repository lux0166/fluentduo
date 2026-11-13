import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const args = ['git', '.', '--redact', '--no-banner'];
if (process.argv.includes('--staged')) {
  args.push('--pre-commit', '--staged');
}

let result = spawnSync('gitleaks', args, { stdio: 'inherit' });
// Existing terminals may still have the PATH from before Gitleaks was installed.
if (result.error?.code === 'ENOENT' && process.platform === 'win32' && process.env.LOCALAPPDATA) {
  result = spawnSync(join(process.env.LOCALAPPDATA, 'Programs', 'Gitleaks', 'gitleaks.exe'), args, {
    stdio: 'inherit',
  });
}

if (result.error) {
  console.error(
    'Cannot run Gitleaks. Install it from https://github.com/gitleaks/gitleaks/releases.',
  );
  console.error(result.error.message);
  process.exit(1);
}

if (result.status !== 0) {
  console.error('Secret scan failed. Resolve the findings or scanner error before committing.');
}
process.exit(result.status ?? 1);
