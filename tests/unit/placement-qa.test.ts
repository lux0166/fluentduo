import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomUUID, createHash } from 'node:crypto';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import {
  admitsPlacement,
  challengeEnabled,
  readBank,
} from '../../apps/api/src/modules/first-conversation/placement-start.policy';
import { PlacementRecommendationService } from '../../apps/api/src/modules/first-conversation/placement-recommendation.service';
import { workerEnabled } from '../../apps/api/src/modules/first-conversation/placement-queue';
import { workplacePilotForm } from '../../apps/api/src/modules/first-conversation/bank/approved-placement-v2';
const id = randomUUID();
const raw = Buffer.from(JSON.stringify(workplacePilotForm));
const pin = createHash('sha256').update(raw).digest('hex');
const base = {
  TRUST_PROXY_HOPS: '1',
  NODE_ENV: 'production',
  APP_ORIGIN: 'https://127.0.0.1:59495',
  DATABASE_URL: 'postgresql://qa@127.0.0.1:57915/fd_placement_qa',
  CSRF_SECRET: randomUUID(),
  BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
  BILLING_COLLECTION_ENABLED: 'false',
  BILLING_WEBHOOK_SECRET: randomUUID(),
  MEETING_LINK_PROVIDER: 'manual',
  AI_ENABLED: 'false',
  AI_EXECUTION_MODE: 'disabled',
  FIRST_CONVERSATION_ENABLED: 'true',
  FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
  PLACEMENT_PILOT_ENABLED: 'true',
  PLACEMENT_ISOLATED_QA: 'true',
  PLACEMENT_STUDENT_IDS: id,
  PLACEMENT_CHALLENGE_STUDENT_IDS: id,
  PLACEMENT_BANK_SHA256: pin,
};
test('only a single learner can start in the isolated, offline production QA profile', () => {
  const config = new AppConfig(base);
  assert.equal(admitsPlacement(config.env, id), true);
  assert.equal(challengeEnabled(config.env, id), true);
  assert.equal(admitsPlacement(config.env, randomUUID()), false);
  assert.equal(workerEnabled(config), false);
  config.env.PLACEMENT_EVIDENCE_ENABLED = true;
  const recommendations = new PlacementRecommendationService(config);
  assert.equal(recommendations.enabled(), true);
  config.env.PLACEMENT_ISOLATED_QA = false;
  assert.equal(recommendations.enabled(), false);
  for (const change of [
    { PLACEMENT_ISOLATED_QA: 'false' },
    { APP_HOST: '0.0.0.0' },
    { APP_ORIGIN: 'https://fluentduo.tech' },
    { DATABASE_URL: 'postgresql://qa@127.0.0.1:5432/main' },
    { DATABASE_URL: base.DATABASE_URL + '?host=remote.invalid' },
    { PLACEMENT_BANK_SHA256: '' },
    { PLACEMENT_STUDENT_IDS: id + ',' + randomUUID() },
    { PLACEMENT_CHALLENGE_STUDENT_IDS: randomUUID() },
    { AI_ENABLED: 'true' },
    { PLACEMENT_WORKER_ENABLED: 'true' },
    { PLACEMENT_RATERS_LIVE: 'true' },
    { PLACEMENT_WRITING_LIVE: 'true' },
    { BILLING_COLLECTION_ENABLED: 'true' },
  ]) {
    assert.equal(
      admitsPlacement(new AppConfig({ ...base, ...change }).env, id),
      false,
      Object.keys(change).join(),
    );
  }
});
test('QA bank accepts only the pinned private copy and never falls back to the development form', async () => {
  const env = new AppConfig(base).env;
  assert.equal((await readBank(env, undefined, async () => raw))?.source, 'bank');
  assert.equal(
    await readBank(env, undefined, async () => Buffer.concat([raw, Buffer.from(' ')])),
    null,
  );
  assert.equal(
    await readBank(env, undefined, async () => {
      throw new Error('missing file');
    }),
    null,
  );
  assert.equal(
    await readBank({ ...env, PLACEMENT_ISOLATED_QA: false }, undefined, async () => raw),
    null,
  );
});

test('the practice form cannot be promoted to the invited bank by reformatting it', async () => {
  const body = Buffer.from(JSON.stringify(workplacePilotForm, null, 2));
  const storage = {
    isEnabled: () => true,
    buildKey: (key: string) => key,
    getObject: async () => ({ body }),
  } as unknown as Parameters<typeof readBank>[1];
  const bank = {
    NODE_ENV: 'production' as const,
    PLACEMENT_PILOT_ENABLED: true,
    PLACEMENT_BANK_SHA256: createHash('sha256').update(body).digest('hex'),
  };
  assert.ok(await readBank(bank, storage));
  assert.equal(await readBank({ ...bank, PLACEMENT_INVITED_ENABLED: true }, storage), null);
});

test('public placement reads a private pinned local copy without promoting QA or reading the reviewed prefix', async () => {
  const body = Buffer.from(
    JSON.stringify({ ...workplacePilotForm, theme_label: 'Second office form for schema testing' }),
  );
  const pin = createHash('sha256').update(body).digest('hex');
  const config = {
    NODE_ENV: 'production' as const,
    PLACEMENT_PILOT_ENABLED: true,
    PLACEMENT_PUBLIC_ENABLED: true,
    PLACEMENT_BANK_SHA256: pin,
  };
  assert.equal(
    (
      await readBank(config, undefined, async (path) => {
        assert.equal(path, 'placement-bank/' + pin + '.json');
        return body;
      })
    )?.source,
    'bank',
  );
  assert.equal(await readBank(config, undefined, async () => raw), null);
  assert.equal(
    await readBank(
      { ...config, PLACEMENT_BANK_SHA256: createHash('sha256').update(raw).digest('hex') },
      undefined,
      async () => raw,
    ),
    null,
  );
  assert.equal(
    await readBank(config, undefined, async () => {
      throw Error('offline');
    }),
    null,
  );
});
