import { execFileSync } from 'node:child_process';

const MAX_GIT_BUFFER = 64 * 1024 * 1024;
const paths = execFileSync('git', ['ls-files', '-z'], {
  encoding: 'utf8',
  maxBuffer: MAX_GIT_BUFFER,
})
  .split('\0')
  .filter(Boolean);
const allowedDocs = new Set(['README.md']);
const forbidden =
  /(?:\.(?:md|docx?|pdf|pptx|pem|key|p12|pfx|dump|backup|encrypted|enc)$)|(?:^|\/)(?:plan|tasks|docs|BaoCao|node_modules|\.data)\/|(?:^|\/)\.env(?:$|\.(?!.*example$))/i;
const secret =
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}/;
function hasTrackedSecret(path) {
  const blob = execFileSync('git', ['show', `:${path}`], { maxBuffer: MAX_GIT_BUFFER });
  if (blob.includes(0)) return false;
  return secret.test(blob.toString('utf8'));
}
const violations = paths.filter(
  (path) => (!allowedDocs.has(path) && forbidden.test(path)) || hasTrackedSecret(path),
);
if (violations.length) {
  console.error('Blocked files in Git index:', violations.join(', '));
  process.exitCode = 1;
} else {
  console.log(
    `Repository policy passed: ${paths.length} tracked files; no documents, env secrets or private keys.`,
  );
}
