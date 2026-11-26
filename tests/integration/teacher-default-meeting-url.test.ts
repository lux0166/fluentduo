import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

test('teacher owns GET/PATCH /api/v1/teachers/me/profile with optimistic version, allowlist, and private default_meeting_url', async () => {
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const t = await ctx.client(teacher);
  const s = await ctx.client(student);

  // 1. Initial GET returns default_meeting_url: null, version: 1
  const initial = await t.request('GET', '/api/v1/teachers/me/profile');
  assert.equal(initial.status, 200, JSON.stringify(initial.body));
  const initialBody = objectBody(initial.body);
  assert.deepEqual(initialBody, {
    user_id: teacher.id,
    display_name: teacher.display_name,
    bio: '',
    timezone: 'Asia/Ho_Chi_Minh',
    default_meeting_url: null,
    version: 1,
  });

  // 2. PATCH with allowed HTTPS URL succeeds (200, version: 2)
  const updated = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: 'https://meet.google.com/room-one',
    version: 1,
  });
  assert.equal(updated.status, 200, JSON.stringify(updated.body));
  assert.deepEqual(objectBody(updated.body), {
    user_id: teacher.id,
    display_name: teacher.display_name,
    bio: '',
    timezone: 'Asia/Ho_Chi_Minh',
    default_meeting_url: 'https://meet.google.com/room-one',
    version: 2,
  });

  // 3. Stale version returns 409 VERSION_CONFLICT
  const conflict = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: 'https://zoom.us/j/999',
    version: 1,
  });
  assert.equal(conflict.status, 409, JSON.stringify(conflict.body));
  assert.equal(objectBody(conflict.body).code, 'VERSION_CONFLICT');

  // 4. Invalid host returns 422 INVALID_MEETING_URL
  const badHost = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: 'https://evil.example/room',
    version: 2,
  });
  assert.equal(badHost.status, 422, JSON.stringify(badHost.body));
  assert.equal(objectBody(badHost.body).code, 'INVALID_MEETING_URL');

  // 5. Clearing with null succeeds (version: 3, default_meeting_url: null)
  const clearedNull = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: null,
    version: 2,
  });
  assert.equal(clearedNull.status, 200, JSON.stringify(clearedNull.body));
  assert.equal(objectBody(clearedNull.body).version, 3);
  assert.equal(objectBody(clearedNull.body).default_meeting_url, null);

  // Set again and clear with "" (version: 4 -> 5)
  const reSet = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: 'https://zoom.us/j/123456',
    version: 3,
  });
  assert.equal(reSet.status, 200, JSON.stringify(reSet.body));
  assert.equal(objectBody(reSet.body).version, 4);

  const clearedEmpty = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: '',
    version: 4,
  });
  assert.equal(clearedEmpty.status, 200, JSON.stringify(clearedEmpty.body));
  assert.equal(objectBody(clearedEmpty.body).version, 5);
  assert.equal(objectBody(clearedEmpty.body).default_meeting_url, null);

  // 6. Student calling GET or PATCH /api/v1/teachers/me/profile gets 403
  const studentGet = await s.request('GET', '/api/v1/teachers/me/profile');
  assert.equal(studentGet.status, 403, JSON.stringify(studentGet.body));
  const studentPatch = await s.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: 'https://meet.google.com/student-attempt',
    version: 1,
  });
  assert.equal(studentPatch.status, 403, JSON.stringify(studentPatch.body));

  // 7. Public GET /api/v1/teachers never exposes default_meeting_url
  const listRes = await s.request('GET', '/api/v1/teachers');
  assert.equal(listRes.status, 200, JSON.stringify(listRes.body));
  const items = z
    .object({ items: z.array(z.record(z.string(), z.unknown())) })
    .parse(listRes.body).items;
  assert.ok(items.length >= 1);
  for (const item of items) {
    assert.equal('default_meeting_url' in item, false);
  }
});
