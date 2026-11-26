import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody } from '../helpers/test-app';
import { auditOutput, pageOf } from '../../apps/api/src/bootstrap/output-schemas';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

test('teacher owns GET/PATCH /api/v1/teachers/me/profile with optimistic version, allowlist, and private default_meeting_url', async () => {
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(admin);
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

  // 4. Invalid host, non-HTTPS URL, and malformed URL return 422
  const badHost = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: 'https://evil.example/room',
    version: 2,
  });
  assert.equal(badHost.status, 422, JSON.stringify(badHost.body));
  assert.equal(objectBody(badHost.body).code, 'INVALID_MEETING_URL');

  const nonHttps = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: 'http://meet.google.com/room-one',
    version: 2,
  });
  assert.equal(nonHttps.status, 422, JSON.stringify(nonHttps.body));
  assert.equal(objectBody(nonHttps.body).code, 'INVALID_MEETING_URL');

  const malformed = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: 'not a url',
    version: 2,
  });
  assert.equal(malformed.status, 422, JSON.stringify(malformed.body));
  assert.equal(objectBody(malformed.body).code, 'VALIDATION_FAILED');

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

  // 8. Admin reading audit-events receives safe_metadata.has_url cleanly
  const from = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const to = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const auditRes = await a.request(
    'GET',
    `/api/v1/audit-events?entity_type=teacher_profile&entity_id=${teacher.id}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  assert.equal(auditRes.status, 200, JSON.stringify(auditRes.body));
  const auditPage = pageOf(auditOutput).parse(auditRes.body);
  const profileEvents = auditPage.items.filter(
    (event) => event.action === 'teacher_profile.meeting_url_updated',
  );
  assert.equal(profileEvents.length, 4);
  assert.deepEqual(
    profileEvents.map((event) => ({
      version: event.safe_metadata.version,
      has_url: event.safe_metadata.has_url,
    })),
    [
      { version: 5, has_url: false },
      { version: 4, has_url: true },
      { version: 3, has_url: false },
      { version: 2, has_url: true },
    ],
  );
});
