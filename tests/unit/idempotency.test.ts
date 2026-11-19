import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { canonicalJson } from '../../apps/api/src/shared/idempotency/idempotency';

const isInvalidJsonValue = (error: unknown) =>
  error instanceof AppError && error.status === 422 && error.code === 'INVALID_JSON_VALUE';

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
