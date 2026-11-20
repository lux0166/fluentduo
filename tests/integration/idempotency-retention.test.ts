import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { testApp } from '../helpers/test-app';
import { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

test('idempotency cleanup is bounded and preserves live responses and locked records', async () => {
  const actor = await ctx.actor('student');
  const idem = ctx.app.get(Idempotency);
  const scope = 'retention:' + randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO idempotency_records(actor_id,request_scope,key,request_hash,response_status,response_body,created_at,expires_at)
     SELECT $1,$2,gen_random_uuid(),repeat('a',64),201,'{}',CURRENT_TIMESTAMP-INTERVAL '2 days',CURRENT_TIMESTAMP-INTERVAL '1 day'
     FROM generate_series(1,1002)`,
    [actor.id, scope],
  );
  const liveKey = randomUUID();
  await idem.execute(
    actor,
    scope,
    liveKey,
    {},
    async () => ({ status: 201, body: { receipt: 'live' } }),
    () => {},
  );
  const expired = async () =>
    Number(
      (
        await ctx.fixtures.query(
          'SELECT count(*) AS n FROM idempotency_records WHERE expires_at<=CURRENT_TIMESTAMP',
        )
      ).rows[0].n,
    );
  const beforeCount = await expired();
  assert.equal(await idem.purgeExpired(), 1000);
  assert.equal(await expired(), beforeCount - 1000);
  assert.ok((await expired()) >= 2);
  for (let batch = 0; batch < 20 && (await expired()); batch++)
    assert.ok((await idem.purgeExpired()) <= 1000);
  assert.equal(await expired(), 0);
  assert.deepEqual(
    await idem.execute(
      actor,
      scope,
      liveKey,
      {},
      async () => {
        throw Error('Live replay executed twice');
      },
      () => {},
    ),
    { status: 201, body: { receipt: 'live' } },
  );
  const key = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO idempotency_records(actor_id,request_scope,key,request_hash,created_at,expires_at)
     VALUES($1,$2,$3,repeat('a',64),CURRENT_TIMESTAMP-INTERVAL '2 days',CURRENT_TIMESTAMP-INTERVAL '1 day')`,
    [actor.id, scope, key],
  );
  const holder = await ctx.fixtures.connect();
  try {
    await holder.query('BEGIN');
    await holder.query(
      'SELECT key FROM idempotency_records WHERE actor_id=$1 AND request_scope=$2 AND key=$3 FOR UPDATE',
      [actor.id, scope, key],
    );
    assert.equal(await idem.purgeExpired(), 0);
  } finally {
    await holder.query('ROLLBACK');
    holder.release();
  }
  assert.equal(await idem.purgeExpired(), 1);
});

test('a retry remains valid when cleanup removes its expired row between claim and lock', async () => {
  const actor = await ctx.actor('student');
  const idem = ctx.app.get(Idempotency);
  const key = randomUUID(),
    scope = 'cleanup-race:' + randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO idempotency_records(actor_id,request_scope,key,request_hash,created_at,expires_at)
     VALUES($1,$2,$3,repeat('a',64),CURRENT_TIMESTAMP-INTERVAL '2 days',CURRENT_TIMESTAMP-INTERVAL '1 day')`,
    [actor.id, scope, key],
  );
  const transaction = ctx.db.transaction.bind(ctx.db);
  let removed = false;
  ctx.db.transaction = (work) =>
    transaction(async (tx) => {
      const query = tx.query.bind(tx);
      tx.query = async <T extends object = Record<string, unknown>>(
        sql: string,
        values?: readonly unknown[],
      ) => {
        const result = await query<T>(sql, values);
        if (!removed && sql.includes('INSERT INTO idempotency_records')) {
          assert.equal(result.rowCount, 0);
          const deleted = await ctx.fixtures.query(
            'DELETE FROM idempotency_records WHERE actor_id=$1 AND request_scope=$2 AND key=$3 AND expires_at<=CURRENT_TIMESTAMP',
            [actor.id, scope, key],
          );
          assert.equal(deleted.rowCount, 1);
          removed = true;
        }
        return result;
      };
      return work(tx);
    });
  let executions = 0;
  try {
    const work = async () => {
      executions++;
      return { status: 201, body: { receipt: 'once' } };
    };
    const execute = () => idem.execute(actor, scope, key, {}, work, () => {});
    const first = await execute();
    assert.ok(removed);
    const replays = await Promise.all(Array.from({ length: 3 }, execute));
    assert.equal(executions, 1);
    assert.deepEqual(first, { status: 201, body: { receipt: 'once' } });
    assert.deepEqual(replays, [first, first, first]);
  } finally {
    ctx.db.transaction = transaction;
  }
});
