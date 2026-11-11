import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { testApp, objectBody } from '../helpers/test-app';
import { problemOutput } from '../../apps/api/src/bootstrap/output-schemas';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

test('HTTP validation keeps the problem envelope and reports field paths without credentials', async () => {
  const admin = await ctx.client(await ctx.actor('admin'));
  const response = await admin.request('POST', '/api/v1/users', {
    email: 'private-invalid-email',
    display_name: '',
    roles: ['student'],
    temporary_password: 'secret',
  });
  assert.equal(response.status, 422);
  assert.match(response.headers.get('content-type') ?? '', /application\/problem\+json/);
  const problem = problemOutput.parse(response.body);
  assert.equal(problem.code, 'VALIDATION_FAILED');
  assert.equal(problem.trace_id, response.headers.get('x-trace-id'));
  assert.deepEqual(problem.errors, [
    { path: ['email'], code: 'INVALID_FORMAT' },
    { path: ['display_name'], code: 'TOO_SMALL' },
    { path: ['temporary_password'], code: 'TOO_SMALL' },
  ]);
  assert.doesNotMatch(
    JSON.stringify(response.body),
    /private-invalid-email|secret|Invalid email|minimum/,
  );
});

test('HTTP validation preserves numeric array positions and existing business error codes', async () => {
  const teacher = await ctx.client(await ctx.actor('teacher'));
  const nested = await teacher.request('POST', '/api/v1/assessments', {
    enrollment_id: randomUUID(),
    rubric_version: 'internal-v1',
    scores: [
      { skill: 'speaking', score: 101 },
      { skill: 'listening', score: 'private-answer' },
    ],
  });
  assert.equal(nested.status, 422);
  assert.deepEqual(problemOutput.parse(nested.body).errors, [
    { path: ['scores', 0, 'score'], code: 'TOO_BIG' },
    { path: ['scores', 1, 'score'], code: 'INVALID_TYPE' },
  ]);
  assert.doesNotMatch(JSON.stringify(nested.body), /private-answer/);
  const denied = await teacher.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'Not allowed',
    package_units: 1,
    price_vnd: 100000,
  });
  assert.equal(denied.status, 403);
  assert.equal(objectBody(denied.body).code, 'FORBIDDEN');
  assert.equal(Object.hasOwn(objectBody(denied.body), 'errors'), false);
  problemOutput.parse(denied.body);
});
