import { z } from 'zod';

// Offline preparation only. Never read, print or mutate the running service's environment.
export function checkPlacementConfig(
  env: Readonly<Record<string, string | undefined>>,
  expected?: { studentId: string; bankSha256: string },
) {
  const issues: string[] = [];
  function exact(name: string, value: string) {
    if (env[name] !== value) issues.push(name);
  }
  exact('NODE_ENV', 'production');
  for (const name of [
    'PLACEMENT_PILOT_ENABLED',
    'PLACEMENT_WORKER_ENABLED',
    'PLACEMENT_EVIDENCE_ENABLED',
    'PLACEMENT_RATERS_LIVE',
    'PLACEMENT_WRITING_LIVE',
  ])
    exact(name, 'false');
  if (!expected) {
    for (const name of ['PLACEMENT_STUDENT_IDS', 'PLACEMENT_CHALLENGE_STUDENT_IDS'])
      if (env[name]) issues.push(name);
    return issues;
  }
  if (!z.uuid().safeParse(expected.studentId).success) issues.push('expected student');
  if (!/^[a-f0-9]{64}$/.test(expected.bankSha256)) issues.push('expected digest');
  exact('PLACEMENT_STUDENT_IDS', expected.studentId);
  exact('PLACEMENT_CHALLENGE_STUDENT_IDS', expected.studentId);
  exact('PLACEMENT_BANK_SHA256', expected.bankSha256);
  for (const name of [
    'FIRST_CONVERSATION_ENABLED',
    'FIRST_CONVERSATION_ASSESSMENT_ENABLED',
    'AI_ENABLED',
  ])
    exact(name, 'true');
  exact('R2_STORAGE_MODE', 'r2');
  if (!/^https:\/\/[a-f0-9]{32}\.r2\.cloudflarestorage\.com\/?$/.test(env.R2_ENDPOINT ?? ''))
    issues.push('R2_ENDPOINT');
  if (!env.R2_BUCKET?.trim()) issues.push('R2_BUCKET');
  exact('AI_EXECUTION_MODE', 'live');
  exact('AI_PROVIDER', 'openai_compatible');
  for (const name of ['AI_API_URL', 'PLACEMENT_RATER_A_URL', 'PLACEMENT_RATER_B_URL'])
    exact(name, 'https://integrate.api.nvidia.com/v1/chat/completions');
  const lightning = 'nvidia/nemotron-3.5-lightning-30b-a3b';
  exact('PLACEMENT_RATER_A_MODEL', lightning);
  exact('PLACEMENT_RATER_B_MODEL', 'qwen/qwen4-35b-a3b');
  exact('PLACEMENT_WRITING_MODEL', lightning);
  for (const name of [
    'PLACEMENT_RATER_A_KEY',
    'PLACEMENT_RATER_B_KEY',
    'AI_API_KEY',
    'R2_ACCESS_KEY_ID',
    'R2_SECRET_ACCESS_KEY',
  ]) {
    const value = env[name]?.trim();
    if (!value || value.length < 8 || value.startsWith('REPLACE_')) issues.push(name);
  }
  return issues;
}

if (require.main === module) {
  // Read credentials only from the process. The expected digest is supplied independently of the deployment config.
  const args = process.argv.slice(2);
  const issues =
    args.length === 0
      ? checkPlacementConfig(process.env)
      : args.length === 1 && args[0] === '--qa'
        ? checkPlacementConfig(process.env, {
            studentId: process.env.EXPECTED_QA_ID ?? '',
            bankSha256: process.env.EXPECTED_BANK_SHA256 ?? '',
          })
        : ['usage: placement-preflight.ts [--qa]'];
  console.log(JSON.stringify({ offline: true, activation: false, issues }));
  if (issues.length) process.exitCode = 1;
}
