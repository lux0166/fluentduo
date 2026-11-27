import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Actor } from '../../apps/api/src/shared/authorization/actor';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { canonicalJson, Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';

const isInvalidJsonValue = (error: unknown) =>
  error instanceof AppError && error.status === 422 && error.code === 'INVALID_JSON_VALUE';
const isIdempotencyKeyRequired = (error: unknown) =>
  error instanceof AppError && error.status === 422 && error.code === 'IDEMPOTENCY_KEY_REQUIRED';

test('canonicalJson sorts keys and omits undefined object properties recursively', () => {
  assert.equal(canonicalJson({ b: 2, a: 1, opt: undefined }), '{"a":1,"b":2}');
  assert.equal(
    canonicalJson({
      z: { b: 2, skip: undefined, a: 1 },
      a: [1, { y: undefined, x: 'ok' }],
      drop: undefined,
    }),
    '{"a":[1,{"x":"ok"}],"z":{"a":1,"b":2}}',
  );
  assert.equal(canonicalJson({ opt: undefined }), '{}');
});

test('canonicalJson rejects top-level undefined and undefined array elements', () => {
  assert.throws(() => canonicalJson(undefined), isInvalidJsonValue);
  assert.throws(() => canonicalJson([1, undefined]), isInvalidJsonValue);
  assert.throws(() => canonicalJson({ list: [1, undefined] }), isInvalidJsonValue);
});

test('Idempotency lookupReplay and hasActiveRecord reject missing or non-UUID keys', async () => {
  const dummyDb = {
    query: async () => ({ rowCount: 0, rows: [] }),
    transaction: async () => null,
  };
  const idem = new Idempotency(dummyDb as never);
  const actor: Actor = {
    id: '00000000-0000-4000-8000-000000000001',
    roles: ['student'],
    permissions: [],
    session_id: '00000000-0000-4000-8000-000000000002',
    email: 'student@example.invalid',
    display_name: 'Student',
    must_change_password: false,
    csrf_token_hash: 'test-hash',
  };

  await assert.rejects(
    () => idem.lookupReplay(actor, 'POST /test', 'not-a-uuid', {}, () => undefined),
    isIdempotencyKeyRequired,
  );
  await assert.rejects(
    () => idem.hasActiveRecord(actor, 'POST /test', ''),
    isIdempotencyKeyRequired,
  );
});
