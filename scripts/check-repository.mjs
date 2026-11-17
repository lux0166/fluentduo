import { execFileSync } from 'node:child_process';

const maxBuffer = 16 * 1024 * 1024;
const paths = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer })
  .split('\0')
  .filter(Boolean);
const forbidden =
  /(?:\.(?:md|docx?|pdf|pptx|pem|key|p12|pfx|dump|backup|encrypted|enc)$)|(?:^|\/)(?:plan|tasks|docs|BaoCao|node_modules|\.data)\/|(?:^|\/)\.env(?:$|\.(?!.*example$))/i;
const secret =
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/;
const violations = paths.filter(
  (path) =>
    forbidden.test(path) ||
    secret.test(execFileSync('git', ['show', `:${path}`], { encoding: 'utf8', maxBuffer })),
);
if (violations.length) {
  console.error('Blocked files in Git index:', violations.join(', '));
  process.exitCode = 1;
} else {
  console.log(
    `Repository policy passed: ${paths.length} tracked files; no documents, env secrets or private keys.`,
  );
}
