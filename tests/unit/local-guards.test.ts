import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  demoDatabase,
  demoPassword,
  localPostgres,
  sqlIdentifier,
} from '../../database/local-guards';

test('demo seed refuses production, missing opt-in, non-demo and remote databases before connecting', () => {
  const env = {
    NODE_ENV: 'development',
    ALLOW_DEMO_SEED: 'true',
    MIGRATOR_DATABASE_URL: 'postgresql://fixture:unused@127.0.0.1/fluentduo_handover_demo',
  };
  assert.equal(demoDatabase(env).pathname, '/fluentduo_handover_demo');
  for (const patch of [
    { NODE_ENV: 'production' },
    { ALLOW_DEMO_SEED: 'false' },
    { MIGRATOR_DATABASE_URL: 'postgresql://fixture:unused@127.0.0.1/fluentduo_dev' },
    { MIGRATOR_DATABASE_URL: 'postgresql://fixture:unused@db.example.invalid/fluentduo_demo' },
  ])
    assert.throws(() => demoDatabase({ ...env, ...patch }));
  assert.throws(() => localPostgres(env.MIGRATOR_DATABASE_URL + '?host=remote'));
  assert.throws(() => localPostgres('https://127.0.0.1/database'));
  assert.throws(() => sqlIdentifier('target";DROP DATABASE other;--'));
  assert.equal(demoPassword.safeParse('CHANGE_ME_CHANGE_ME_CHANGE_ME').success, false);
});
