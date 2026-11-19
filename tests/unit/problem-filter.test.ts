import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseError } from 'pg';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import {
  isDatabaseUnavailable,
  ProblemFilter,
} from '../../apps/api/src/shared/errors/problem.filter';

type Host = Parameters<ProblemFilter['catch']>[1];

function invokeFilter(error: unknown) {
  const filter = new ProblemFilter();
  const headers: Record<string, string> = {};
  let statusCode = 0;
  let contentType = '';
  let body: Record<string, unknown> = {};
  const response = {
    getHeader: (name: string) => (name.toLowerCase() === 'x-trace-id' ? 'trace-test-1' : undefined),
    setHeader: (name: string, value: string) => {
      headers[name.toLowerCase()] = value;
    },
    status: (code: number) => {
      statusCode = code;
      return response;
    },
    type: (mime: string) => {
      contentType = mime;
      return response;
    },
    json: (payload: Record<string, unknown>) => {
      body = payload;
      return response;
    },
  };
  const host = {
    switchToHttp: () => ({
      getRequest: () => ({ path: '/api/v1/test' }),
      getResponse: () => response,
    }),
  } as unknown as Host;
  const logs: string[] = [];
  const origError = console.error;
  console.error = (...args: unknown[]) => {
    logs.push(args.map((arg) => String(arg)).join(' '));
  };
  try {
    filter.catch(error, host);
  } finally {
    console.error = origError;
  }
  return { statusCode, contentType, body, headers, logs };
}

function dbError(code: string, message = 'db error'): DatabaseError {
  const err = new DatabaseError(message, 0, 'error');
  err.code = code;
  return err;
}

function codedError(code: string, message = code): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

test('ProblemFilter maps unavailable database, network, aggregate and pool errors to 503', () => {
  const cases: unknown[] = [
    dbError('08006'),
    dbError('57P01'),
    dbError('57P02'),
    dbError('57P03'),
    dbError('53300'),
    codedError('ECONNREFUSED'),
    codedError('ETIMEDOUT'),
    codedError('ECONNRESET'),
    codedError('EPIPE'),
    codedError('EHOSTUNREACH'),
    codedError('ENETUNREACH'),
    codedError('ENOTFOUND'),
    new AggregateError([codedError('ECONNREFUSED')], 'Aggregate connection failure'),
    new AggregateError(
      [new AggregateError([codedError('ETIMEDOUT')], 'Inner')],
      'Nested aggregate',
    ),
    new Error('Cannot use a pool after calling end on the pool'),
    new Error('Connection terminated unexpectedly'),
    new Error('Connection terminated due to connection timeout'),
    new Error('timeout exceeded when trying to connect'),
  ];
  for (const error of cases) {
    assert.equal(isDatabaseUnavailable(error), true);
    const result = invokeFilter(error);
    assert.equal(result.statusCode, 503);
    assert.equal(result.contentType, 'application/problem+json');
    assert.equal(result.headers['retry-after'], '5');
    assert.deepEqual(result.body, {
      type: 'urn:fluentduo:problem:service-unavailable',
      title: 'SERVICE_UNAVAILABLE',
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      instance: '/api/v1/test',
      trace_id: 'trace-test-1',
    });
    assert.equal(result.logs.length, 1);
    const logged = JSON.parse(result.logs[0] ?? '{}') as Record<string, unknown>;
    assert.equal(logged.event, 'request_failed');
    assert.equal(logged.status, 503);
    assert.equal(logged.trace_id, 'trace-test-1');
  }
});

test('ProblemFilter keeps 500 for generic errors and 409 for database conflicts', () => {
  const generic = invokeFilter(new Error('unexpected bug'));
  assert.equal(isDatabaseUnavailable(new Error('unexpected bug')), false);
  assert.equal(generic.statusCode, 500);
  assert.equal(generic.body.code, 'INTERNAL_ERROR');
  assert.equal(generic.headers['retry-after'], undefined);
  assert.equal(generic.logs.length, 1);
  assert.equal((JSON.parse(generic.logs[0] ?? '{}') as { status: number }).status, 500);

  const emptyAgg = invokeFilter(new AggregateError([], 'empty'));
  assert.equal(emptyAgg.statusCode, 500);
  assert.equal(emptyAgg.body.code, 'INTERNAL_ERROR');

  const uniqueErr = dbError('23505');
  assert.equal(isDatabaseUnavailable(uniqueErr), false);
  const uniqueRes = invokeFilter(uniqueErr);
  assert.equal(uniqueRes.statusCode, 409);
  assert.equal(uniqueRes.body.code, 'RESOURCE_CONFLICT');
  assert.equal(uniqueRes.logs.length, 0);

  const deadlockErr = dbError('40P01');
  assert.equal(isDatabaseUnavailable(deadlockErr), false);
  const deadlockRes = invokeFilter(deadlockErr);
  assert.equal(deadlockRes.statusCode, 409);
  assert.equal(deadlockRes.body.code, 'REQUEST_IN_PROGRESS');
  assert.equal(deadlockRes.headers['retry-after'], '1');
  assert.equal(deadlockRes.logs.length, 0);

  const appErr = invokeFilter(new AppError(422, 'VALIDATION_FAILED'));
  assert.equal(appErr.statusCode, 422);
  assert.equal(appErr.body.code, 'VALIDATION_FAILED');
  assert.equal(appErr.logs.length, 0);
});
