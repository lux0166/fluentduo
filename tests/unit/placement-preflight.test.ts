import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkPlacementConfig } from '../../scripts/placement-preflight';
const id = 'afa262ab-2a03-4b02-974d-ee8dadf6b610';
const pin = 'e'.repeat(64);
const url = 'https://integrate.api.nvidia.com/v1/chat/completions';
const a = 'nvidia/nemotron-3.5-lightning-30b-a3b';
const key = 'sensitive-example-123';
const parked = {
  NODE_ENV: 'production',
  PLACEMENT_PILOT_ENABLED: 'false',
  PLACEMENT_WORKER_ENABLED: 'false',
  PLACEMENT_EVIDENCE_ENABLED: 'false',
  PLACEMENT_RATERS_LIVE: 'false',
  PLACEMENT_WRITING_LIVE: 'false',
};
const candidate = {
  ...parked,
  PLACEMENT_STUDENT_IDS: id,
  PLACEMENT_CHALLENGE_STUDENT_IDS: id,
  PLACEMENT_BANK_SHA256: pin,
  FIRST_CONVERSATION_ENABLED: 'true',
  FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
  AI_ENABLED: 'true',
  AI_EXECUTION_MODE: 'live',
  AI_PROVIDER: 'openai_compatible',
  AI_API_URL: url,
  AI_API_KEY: key,
  PLACEMENT_WRITING_MODEL: a,
  PLACEMENT_RATER_A_URL: url,
  PLACEMENT_RATER_A_MODEL: a,
  PLACEMENT_RATER_A_KEY: key,
  PLACEMENT_RATER_B_URL: url,
  PLACEMENT_RATER_B_MODEL: 'qwen/qwen4-35b-a3b',
  PLACEMENT_RATER_B_KEY: key,
  R2_STORAGE_MODE: 'r2',
  R2_ENDPOINT: 'https://' + 'b'.repeat(32) + '.r2.cloudflarestorage.com',
  R2_BUCKET: 'private',
  R2_ACCESS_KEY_ID: key,
  R2_SECRET_ACCESS_KEY: key,
};
test('parked profile requires explicit stop switches and empty lists', () => {
  assert.deepEqual(checkPlacementConfig(parked), []);
  for (const k of Object.keys(parked))
    assert.ok(checkPlacementConfig({ ...parked, [k]: 'true' }).length);
  assert.ok(checkPlacementConfig(candidate).length);
});
test('offline QA preparation requires the intended account, exact pin and separate configured models with all switches off', () => {
  const expected = { studentId: id, bankSha256: pin };
  assert.deepEqual(checkPlacementConfig(candidate, expected), []);
  for (const change of [
    { PLACEMENT_STUDENT_IDS: id + ',' + id },
    { PLACEMENT_CHALLENGE_STUDENT_IDS: '*' },
    { PLACEMENT_BANK_SHA256: 'b'.repeat(64) },
    { PLACEMENT_PILOT_ENABLED: 'true' },
    { PLACEMENT_RATER_A_KEY: '' },
    { PLACEMENT_RATER_B_MODEL: a },
    { AI_API_URL: url + '.invalid' },
    { R2_ENDPOINT: 'https://example.invalid' },
    { R2_SECRET_ACCESS_KEY: '' },
    { PLACEMENT_WRITING_LIVE: 'true' },
    { PLACEMENT_WORKER_ENABLED: undefined },
  ]) {
    const issues = checkPlacementConfig({ ...candidate, ...change }, expected);
    assert.ok(issues.length, JSON.stringify(Object.keys(change)));
    assert.ok(!JSON.stringify(issues).includes(key));
  }
  assert.ok(
    checkPlacementConfig(
      { ...candidate, PLACEMENT_STUDENT_IDS: '*', PLACEMENT_CHALLENGE_STUDENT_IDS: '*' },
      { ...expected, studentId: '*' },
    ).length,
  );
});
