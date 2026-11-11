import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { parse } from '../../apps/api/src/bootstrap/input';
import { AppError } from '../../apps/api/src/shared/errors/app-error';

test('validation reports stable codes and exact nested field paths without submitted values', () => {
  const schema = z.object({
    scores: z.array(z.object({ score: z.number().min(0).max(100) })),
    temporary_password: z.string().min(12),
  });
  assert.throws(
    () =>
      parse(schema, {
        scores: [{ score: 'private-value' }, { score: -1 }],
        temporary_password: 'secret',
      }),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.equal(error.status, 422);
      assert.equal(error.code, 'VALIDATION_FAILED');
      const errors: unknown = Reflect.get(error, 'errors');
      assert.deepEqual(errors, [
        { path: ['scores', 0, 'score'], code: 'INVALID_TYPE' },
        { path: ['scores', 1, 'score'], code: 'TOO_SMALL' },
        { path: ['temporary_password'], code: 'TOO_SMALL' },
      ]);
      assert.doesNotMatch(JSON.stringify(errors), /private-value|secret|message|input/);
      return true;
    },
  );
});

test('validation reports format, enum and object errors without exposing unknown keys', () => {
  const schema = z.object({ email: z.email(), status: z.enum(['active', 'paused']) }).strict();
  assert.throws(
    () => parse(schema, { email: 'invalid-email', status: 'admin', 'private-key': 'secret' }),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.deepEqual(Reflect.get(error, 'errors'), [
        { path: ['email'], code: 'INVALID_FORMAT' },
        { path: ['status'], code: 'INVALID_VALUE' },
        { path: [], code: 'INVALID_INPUT' },
      ]);
      return true;
    },
  );
});

test('validation preserves successful parsing and object-level refinement errors', () => {
  const schema = z.object({ name: z.string().trim() }).refine((value) => value.name.length > 0);
  assert.deepEqual(parse(schema, { name: '  Minh  ' }), { name: 'Minh' });
  assert.throws(
    () => parse(schema, { name: '  ' }),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      assert.deepEqual(Reflect.get(error, 'errors'), [{ path: [], code: 'INVALID_INPUT' }]);
      return true;
    },
  );
});

test('validation bounds issue count while preserving the first failing array positions', () => {
  assert.throws(
    () =>
      parse(
        z.array(z.number()),
        Array.from({ length: 250 }, () => 'private-value'),
      ),
    (error: unknown) => {
      assert.ok(error instanceof AppError);
      const errors = error.errors;
      assert.equal(errors?.length, 100);
      assert.deepEqual(errors?.[0], { path: [0], code: 'INVALID_TYPE' });
      assert.deepEqual(errors?.[99], { path: [99], code: 'INVALID_TYPE' });
      return true;
    },
  );
});
