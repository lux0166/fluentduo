import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import { testApp } from '../helpers/test-app';

test('availability list enforces owner/admin, range and scoped pagination without losing versions', async () => {
  const f = await testApp();
  try {
    const mentor = await f.actor('teacher'),
      other = await f.actor('teacher'),
      student = await f.actor('student'),
      admin = await f.actor('admin');
    const m = await f.client(mentor),
      o = await f.client(other),
      s = await f.client(student),
      a = await f.client(admin);
    for (const day of [25, 26]) {
      const response = await m.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: mentor.id,
        starts_at: `2026-10-${day}T10:00:00Z`,
        ends_at: `2026-10-${day}T12:00:00Z`,
      });
      assert.equal(response.status, 201);
    }
    const path = `/api/v1/teacher-availabilities?teacher_id=${mentor.id}&from=2026-10-24T00:00:00Z&to=2026-10-30T00:00:00Z&limit=1`;
    assert.equal((await o.request('GET', path)).status, 404);
    assert.equal((await s.request('GET', path)).status, 403);
    const schema = z.object({
      items: z.array(
        z.object({
          id: z.uuid(),
          teacher_id: z.uuid(),
          version: z.number(),
          starts_at: z.string(),
        }),
      ),
      next_cursor: z.string().nullable(),
    });
    const first = await m.request('GET', path);
    assert.equal(first.status, 200);
    const page = schema.parse(first.body);
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0]?.teacher_id, mentor.id);
    assert.equal(page.items[0]?.version, 1);
    assert.ok(page.next_cursor);
    const second = await m.request('GET', `${path}&cursor=${encodeURIComponent(page.next_cursor)}`);
    assert.equal(second.status, 200);
    const next = schema.parse(second.body);
    assert.equal(next.items.length, 1);
    assert.notEqual(next.items[0]?.id, page.items[0]?.id);
    assert.equal(next.next_cursor, null);
    assert.equal((await a.request('GET', path)).status, 200);
    assert.equal(
      (await a.request('GET', `${path}&cursor=${encodeURIComponent(page.next_cursor)}`)).status,
      422,
    );
    assert.equal((await m.request('GET', path.replace('2026-10-30', '2027-10-30'))).status, 422);
  } finally {
    await f.close();
  }
});
