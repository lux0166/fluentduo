import { PlacementRecommendationService } from '../../apps/api/src/modules/first-conversation/placement-recommendation.service';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { livePlacementCanary } from '../../apps/api/src/shared/config/placement-canary';
import {
  admitsPlacement,
  isolatedPlacementQa,
} from '../../apps/api/src/modules/first-conversation/placement-start.policy';
import { workerEnabled } from '../../apps/api/src/modules/first-conversation/placement-queue';
import { writingChannel } from '../../apps/api/src/modules/first-conversation/placement-writing';
import { randomUUID, randomBytes } from 'node:crypto';

const student = randomUUID(),
  teacher = randomUUID();
const endpoint = 'https://integrate.api.nvidia.com/v1/chat/completions';
const secret = () => randomBytes(32).toString('hex');
const env = {
  NODE_ENV: 'production',
  PORT: '35981',
  APP_HOST: '127.0.0.1',
  APP_ORIGIN: 'https://www.fluentduo.tech',
  TRUST_PROXY_HOPS: '1',
  DATABASE_URL: 'postgresql://p01_runtime:' + secret() + '@127.0.0.1:57981/fd_p01',
  CSRF_SECRET: secret(),
  PLACEMENT_CANARY_TEACHER_ID: teacher,
  PLACEMENT_STUDENT_IDS: student,
  PLACEMENT_CHALLENGE_STUDENT_IDS: student,
  FIRST_CONVERSATION_ENABLED: 'true',
  FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
  PLACEMENT_PILOT_ENABLED: 'true',
  PLACEMENT_WORKER_ENABLED: 'true',
  PLACEMENT_EVIDENCE_ENABLED: 'true',
  PLACEMENT_RATERS_LIVE: 'true',
  PLACEMENT_DUAL_WRITING_ENABLED: 'true',
  PLACEMENT_WRITING_LIVE: 'true',
  AI_API_URL: endpoint,
  AI_API_KEY: secret(),
  AI_ENABLED: 'true',
  AI_EXECUTION_MODE: 'live',
  AI_PROVIDER: 'openai_compatible',
  PLACEMENT_RATER_A_KEY: secret(),
  PLACEMENT_RATER_B_KEY: secret(),
  PLACEMENT_RATER_A_MODEL: 'nvidia/nemotron-3.5-lightning-30b-a3b',
  PLACEMENT_RATER_B_MODEL: 'qwen/qwen4-35b-a3b',
  PLACEMENT_RATER_A_URL: endpoint,
  PLACEMENT_RATER_B_URL: endpoint,
  BILLING_COLLECTION_ENABLED: 'false',
  BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
  BILLING_WEBHOOK_SECRET: secret(),
  BILLING_BANK_ACCOUNT: 'P01DISABLED',
  BILLING_BANK_BIN: '000000',
  BILLING_BANK_ACCOUNT_NAME: 'QA DISABLED',
  R2_STORAGE_MODE: 'disabled',
  SIGNUP_EMAIL_TRANSPORT: 'disabled',
  GOOGLE_OAUTH_MODE: 'disabled',
};
test('live canary only admits its one student and remains distinct from the offline relay', () => {
  const config = new AppConfig(env);
  assert.ok(livePlacementCanary(config.env));
  assert.ok(workerEnabled(config));
  assert.ok(writingChannel(config.env));
  assert.ok(admitsPlacement(config.env, student));
  assert.ok(!admitsPlacement(config.env, teacher));
  assert.ok(!admitsPlacement(config.env, randomUUID()));
  assert.ok(!isolatedPlacementQa(config.env));
});
test('no opt-in keeps live placement disabled even on the canary host', () => {
  const config = new AppConfig({ ...env, PLACEMENT_CANARY_TEACHER_ID: undefined });
  assert.ok(!workerEnabled(config));
  assert.equal(writingChannel(config.env), null);
  assert.ok(!admitsPlacement(config.env, student));
});
test('canary rejects a shared database, wrong listener, extra identities or outbound side effects', () => {
  for (const change of [
    { DATABASE_URL: env.DATABASE_URL.replace('57981/fd_p01', '5432/fluentduo') },
    { APP_HOST: '0.0.0.0' },
    { PORT: '3000' },
    { PLACEMENT_STUDENT_IDS: student + ',' + randomUUID() },
    { PLACEMENT_CANARY_TEACHER_ID: student },
    { PLACEMENT_CHALLENGE_STUDENT_IDS: randomUUID() },
    { BILLING_COLLECTION_ENABLED: 'true' },
    { PLACEMENT_RATER_A_URL: 'https://example.com' },
    { PLACEMENT_RATER_B_MODEL: env.PLACEMENT_RATER_A_MODEL },
    { PLACEMENT_ISOLATED_QA: 'true' },
    { PLACEMENT_EVIDENCE_ENABLED: 'false' },
    { SIGNUP_EMAIL_TRANSPORT: 'local' },
  ])
    assert.throws(() => new AppConfig({ ...env, ...change }));
});

test('invited production rollout stays closed unless both rosters and a private bank are configured', async () => {
  const another = randomUUID();
  const invited = {
    ...env,
    PORT: '3000',
    DATABASE_URL: 'postgresql://app:' + secret() + '@127.0.0.1:5432/fluentduo',
    PLACEMENT_CANARY_TEACHER_ID: undefined,
    PLACEMENT_INVITED_ENABLED: 'true',
    PLACEMENT_TEACHER_IDS: teacher,
    PLACEMENT_STUDENT_IDS: [student, another].join(','),
    PLACEMENT_CHALLENGE_STUDENT_IDS: student,
    PLACEMENT_BANK_SHA256: secret(),
    AI_CONSENT_DEFAULT: 'required',
    PLACEMENT_WRITING_MODEL: env.PLACEMENT_RATER_A_MODEL,
    R2_STORAGE_MODE: 'r2',
    R2_ENDPOINT: 'https://' + secret().slice(0, 32) + '.r2.cloudflarestorage.com',
    R2_BUCKET: 'test-placements',
    R2_ACCESS_KEY_ID: secret(),
    R2_SECRET_ACCESS_KEY: secret(),
  };
  const config = new AppConfig(invited);
  assert.ok(!livePlacementCanary(config.env));
  assert.ok(admitsPlacement(config.env, student) && admitsPlacement(config.env, another));
  assert.ok(workerEnabled(config) && writingChannel(config.env));
  assert.ok(!admitsPlacement(config.env, teacher) && !admitsPlacement(config.env, randomUUID()));
  const service = new PlacementRecommendationService(config);
  const lesson = randomUUID();
  const row = { teacher_id: teacher, student_id: student };
  const db = { query: async () => ({ rows: [row] }) } as unknown as Parameters<
    typeof service.invitedLesson
  >[0];
  assert.ok(await service.invitedLesson(db, lesson, { id: teacher, roles: ['teacher'] }));
  assert.ok(await service.invitedLesson(db, lesson, { id: student, roles: ['student'] }));
  assert.ok(!(await service.invitedLesson(db, lesson, { id: another, roles: ['student'] })));
  assert.ok(!(await service.invitedLesson(db, lesson, { id: teacher, roles: ['student'] })));
  row.teacher_id = randomUUID();
  assert.ok(!(await service.invitedLesson(db, lesson, { id: student, roles: ['student'] })));
  const published = {
    ...invited,
    PLACEMENT_INVITED_ENABLED: 'false',
    PLACEMENT_PUBLIC_ENABLED: 'true',
    PLACEMENT_STUDENT_IDS: '',
    PLACEMENT_TEACHER_IDS: '',
    PLACEMENT_CHALLENGE_STUDENT_IDS: '',
  };
  const live = new AppConfig(published);
  assert.ok(admitsPlacement(live.env, another));
  assert.ok(workerEnabled(live) && writingChannel(live.env));
  const publicService = new PlacementRecommendationService(live);
  assert.ok(
    await publicService.invitedLesson(db, lesson, { id: row.teacher_id, roles: ['teacher'] }),
  );
  assert.ok(await publicService.invitedLesson(db, lesson, { id: student, roles: ['student'] }));
  assert.ok(!(await publicService.invitedLesson(db, lesson, { id: teacher, roles: ['teacher'] })));
  assert.ok(!(await publicService.invitedLesson(db, lesson, { id: another, roles: ['student'] })));
  for (const bad of [
    { PLACEMENT_INVITED_ENABLED: 'true' },
    { PLACEMENT_STUDENT_IDS: student },
    { PLACEMENT_TEACHER_IDS: teacher },
    { PLACEMENT_ISOLATED_QA: 'true' },
    { PLACEMENT_BANK_SHA256: '' },
    { PLACEMENT_CANARY_TEACHER_ID: teacher },
    { DATABASE_URL: env.DATABASE_URL },
    { PLACEMENT_WRITING_LIVE: 'false' },
    { PLACEMENT_RATER_B_MODEL: 'other' },
  ])
    assert.throws(() => new AppConfig({ ...published, ...bad }));
  const off = new AppConfig({ ...invited, PLACEMENT_INVITED_ENABLED: 'false' });
  assert.ok(!admitsPlacement(off.env, student) && !workerEnabled(off) && !writingChannel(off.env));
  for (const invalid of [
    { PLACEMENT_STUDENT_IDS: '' },
    { PLACEMENT_TEACHER_IDS: '' },
    { PLACEMENT_TEACHER_IDS: student },
    { PLACEMENT_CHALLENGE_STUDENT_IDS: teacher },
    { PLACEMENT_BANK_SHA256: '' },
    { PLACEMENT_DUAL_WRITING_ENABLED: 'false' },
    { PLACEMENT_CANARY_TEACHER_ID: teacher },
    { PLACEMENT_WRITING_MODEL: 'other' },
    { AI_CONSENT_DEFAULT: 'allowed' },
    { PLACEMENT_RATER_B_MODEL: env.PLACEMENT_RATER_A_MODEL },
    { R2_STORAGE_MODE: 'disabled' },
  ]) {
    assert.throws(() => new AppConfig({ ...invited, ...invalid }));
  }
});
