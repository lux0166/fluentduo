import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import { learningPathFixture } from '../helpers/learning-path-fixture';
import { valueId } from '../helpers/test-app';

const page = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      correct_index: z.number().nullable(),
      explanation: z.string().nullable(),
    }),
  ),
  next_cursor: z.string().nullable(),
});
test('content catalogue searches literal titles, binds every filter and actor to cursors, and keeps private answers private', async () => {
  const f = await learningPathFixture();
  try {
    const input = {
      competency_code: f.code,
      title: 'Case %_\\ literal',
      prompt: 'Pick one',
      options: ['A', 'B'],
      correct_index: 0,
      explanation: 'Private answer',
      support_level: 'guided',
      estimated_minutes: 5,
    };
    const draft = await f.m.request('POST', '/api/v1/learning-content', input);
    assert.equal(draft.status, 201);
    const draftId = valueId(draft.body);
    const exact = await f.m.request(
      'GET',
      '/api/v1/learning-content?' +
        new URLSearchParams({
          q: '  %_\\  ',
          status: 'draft',
          support_level: 'guided',
          competency_code: f.code,
        }),
    );
    assert.equal(exact.status, 200);
    assert.deepEqual(
      page.parse(exact.body).items.map((x) => x.id),
      [draftId],
    );
    for (const actor of [f.o, f.a])
      assert.equal((await actor.request('GET', `/api/v1/learning-content/${draftId}`)).status, 404);
    assert.equal((await f.s.request('GET', `/api/v1/learning-content/${draftId}`)).status, 403);
    assert.equal(
      (await f.m.request('GET', `/api/v1/learning-content/${randomUUID()}`)).status,
      404,
    );
    assert.equal((await f.m.request('GET', `/api/v1/learning-content/${draftId}`)).status, 200);
    const published = await f.o.request('GET', `/api/v1/learning-content/${f.guided}`);
    assert.equal(published.status, 200);
    assert.equal(page.shape.items.element.parse(published.body).correct_index, null);
    assert.equal(page.shape.items.element.parse(published.body).explanation, null);
    const base = {
      competency_code: f.code,
      q: 'Interview',
      status: 'published',
      support_level: 'guided',
      limit: '1',
    };
    const another = await f.m.request('POST', '/api/v1/learning-content', {
      ...input,
      title: 'Interview second',
    });
    assert.equal(
      (
        await f.m.request(
          'POST',
          `/api/v1/learning-content/${valueId(another.body)}/publications`,
          { version: 1 },
          { 'Idempotency-Key': randomUUID() },
        )
      ).status,
      200,
    );
    const first = await f.m.request('GET', '/api/v1/learning-content?' + new URLSearchParams(base));
    const cursor = page.parse(first.body).next_cursor;
    assert.ok(cursor);
    for (const changes of [
      { q: 'second' },
      { status: 'draft' },
      { support_level: 'independent' },
      { competency_code: 'other_code' },
    ]) {
      assert.equal(
        (
          await f.m.request(
            'GET',
            '/api/v1/learning-content?' + new URLSearchParams({ ...base, ...changes, cursor }),
          )
        ).status,
        422,
      );
    }
    assert.equal(
      (
        await f.o.request(
          'GET',
          '/api/v1/learning-content?' + new URLSearchParams({ ...base, cursor }),
        )
      ).status,
      422,
    );
    const second = await f.m.request(
      'GET',
      '/api/v1/learning-content?' + new URLSearchParams({ ...base, cursor }),
    );
    assert.equal(second.status, 200);
    assert.notEqual(page.parse(first.body).items[0]?.id, page.parse(second.body).items[0]?.id);
    for (const query of [
      'q=',
      'q=' + 'x'.repeat(101),
      'status=unknown',
      'support_level=unknown',
      'unexpected=yes',
    ])
      assert.equal((await f.m.request('GET', '/api/v1/learning-content?' + query)).status, 422);
  } finally {
    await f.ctx.close();
  }
});
