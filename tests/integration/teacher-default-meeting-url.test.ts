import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody, valueId, valueVersion } from '../helpers/test-app';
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
    headline: null,
    specialties: '',
    experience_years: 0,
    languages: ['vi', 'en'],
    intro_video_url: null,
    certifications: [],
    avatar_r2_key: null,
    avatar_url: null,
    is_listed_publicly: false,
    pending_profile_json: null,
    profile_review_status: 'approved',
    profile_review_note: null,
    avg_rating: null,
    review_count: 0,
    timezone: 'Asia/Ho_Chi_Minh',
    buffer_minutes: 0,
    max_lessons_per_day: null,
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
    headline: null,
    specialties: '',
    experience_years: 0,
    languages: ['vi', 'en'],
    intro_video_url: null,
    certifications: [],
    avatar_r2_key: null,
    avatar_url: null,
    is_listed_publicly: false,
    pending_profile_json: null,
    profile_review_status: 'approved',
    profile_review_note: null,
    avg_rating: null,
    review_count: 0,
    timezone: 'Asia/Ho_Chi_Minh',
    default_meeting_url: 'https://meet.google.com/room-one',
    buffer_minutes: 0,
    max_lessons_per_day: null,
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

async function setupFlexibleEnrollment(
  adminClient: Awaited<ReturnType<typeof ctx.client>>,
  studentId: string,
  mentorId: string,
  units = 10,
) {
  const courseRes = await adminClient.request('POST', '/api/v1/courses', {
    code: 'DMU-' + randomUUID().slice(0, 8),
    title: 'Default Meeting URL Course',
    package_units: units,
    price_vnd: units * 200000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = valueId(courseRes.body);

  const enrollRes = await adminClient.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: studentId, mentor_id: mentorId, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollRes.status, 201, JSON.stringify(enrollRes.body));
  const enrollmentId = valueId(enrollRes.body);

  const payRes = await adminClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: units * 200000,
      credit_units: units,
      method: 'cash',
      reference: 'DMU-' + randomUUID().slice(0, 8),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201, JSON.stringify(payRes.body));
  const payId = valueId(payRes.body);
  const confirmRes = await adminClient.request(
    'POST',
    `/api/v1/payment-records/${payId}/confirmations`,
    { version: valueVersion(payRes.body), reason: 'Confirmed' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmRes.status, 200, JSON.stringify(confirmRes.body));
  return enrollmentId;
}

test('auto-fills meeting_url from teacher default_meeting_url on single booking, 2-week series, and reschedule', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const admin = await ctx.actor('admin');
  const student = await ctx.actor('student');
  const mentor = await ctx.actor('teacher');
  const teacherWithDefault = await ctx.actor('teacher');
  const teacherWithoutDefault = await ctx.actor('teacher');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = ANY($1::uuid[])',
    [[teacherWithDefault.id, teacherWithoutDefault.id]],
  );

  const a = await ctx.client(admin);
  const s = await ctx.client(student);
  const tWith = await ctx.client(teacherWithDefault);
  const tWithout = await ctx.client(teacherWithoutDefault);

  const defaultUrl = 'https://meet.google.com/auto-fill-room';
  const patchRes = await tWith.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: defaultUrl,
    version: 1,
  });
  assert.equal(patchRes.status, 200, JSON.stringify(patchRes.body));

  const enrollmentId = await setupFlexibleEnrollment(a, student.id, mentor.id, 10);

  const availW1Res = await tWith.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherWithDefault.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T13:00:00Z',
  });
  assert.equal(availW1Res.status, 201, JSON.stringify(availW1Res.body));
  const availW1Id = valueId(availW1Res.body);

  const availW2Res = await tWith.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherWithDefault.id,
    starts_at: '2026-11-01T10:00:00Z',
    ends_at: '2026-11-01T12:00:00Z',
  });
  assert.equal(availW2Res.status, 201, JSON.stringify(availW2Res.body));
  const availW2Id = valueId(availW2Res.body);

  const availWithoutRes = await tWithout.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacherWithoutDefault.id,
    starts_at: '2026-10-26T08:00:00Z',
    ends_at: '2026-10-26T10:00:00Z',
  });
  assert.equal(availWithoutRes.status, 201, JSON.stringify(availWithoutRes.body));
  const availWithoutId = valueId(availWithoutRes.body);

  // 1. Single booking with teacherWithDefault auto-fills meeting_url
  const singleRes = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: availW1Id,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(singleRes.status, 201, JSON.stringify(singleRes.body));
  assert.equal(objectBody(singleRes.body).meeting_url, defaultUrl);

  // 2. Single booking with teacherWithoutDefault leaves meeting_url as null
  const noDefaultRes = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: availWithoutId,
      starts_at: '2026-10-26T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(noDefaultRes.status, 201, JSON.stringify(noDefaultRes.body));
  const noDefaultLesson = objectBody(noDefaultRes.body);
  assert.equal(noDefaultLesson.meeting_url, null);

  // 3. 2-week series booking with teacherWithDefault auto-fills both lessons
  const seriesRes = await s.request(
    'POST',
    '/api/v1/lesson-series',
    {
      enrollment_id: enrollmentId,
      teacher_id: teacherWithDefault.id,
      anchor_starts_at: '2026-10-25T10:00:00Z',
      weeks_requested: 2,
      items: [
        { week_index: 1, availability_id: availW1Id, starts_at: '2026-10-25T10:00:00Z' },
        { week_index: 2, availability_id: availW2Id, starts_at: '2026-11-01T10:00:00Z' },
      ],
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(seriesRes.status, 201, JSON.stringify(seriesRes.body));
  const seriesLessons = z
    .object({ lessons: z.array(z.record(z.string(), z.unknown())) })
    .parse(seriesRes.body).lessons;
  assert.equal(seriesLessons.length, 2);
  for (const lesson of seriesLessons) {
    assert.equal(lesson.meeting_url, defaultUrl);
  }

  // 4. Reschedule lesson (without URL) to teacherWithDefault auto-fills new lesson's meeting_url
  const reschedRes = await s.request(
    'POST',
    `/api/v1/lessons/${noDefaultLesson.id}/reschedules`,
    {
      availability_id: availW1Id,
      starts_at: '2026-10-25T09:00:00Z',
      version: noDefaultLesson.version,
      reason: 'Switch to teacher with default meeting room',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(reschedRes.status, 201, JSON.stringify(reschedRes.body));
  assert.equal(objectBody(reschedRes.body).meeting_url, defaultUrl);
});

test('POST /api/v1/lessons/bulk-meeting-link updates eligible lessons idempotently with canonical lock ordering and preserves custom links', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const otherTeacher = await ctx.actor('teacher');
  const student1 = await ctx.actor('student');
  const student2 = await ctx.actor('student');

  // Make `teacher` dual-role with student profile to test self-lesson exclusion
  await ctx.fixtures.query(
    `INSERT INTO user_roles(user_id, role) VALUES($1, 'student') ON CONFLICT DO NOTHING`,
    [teacher.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO student_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING`,
    [teacher.id],
  );

  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const s1 = await ctx.client(student1);
  const s2 = await ctx.client(student2);

  // Student calling bulk-meeting-link gets 403
  const forbiddenStudent = await s1.request(
    'POST',
    '/api/v1/lessons/bulk-meeting-link',
    { only_missing: true },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(forbiddenStudent.status, 403, JSON.stringify(forbiddenStudent.body));

  // Missing Idempotency-Key returns 422 IDEMPOTENCY_KEY_REQUIRED
  const missingKey = await t.request('POST', '/api/v1/lessons/bulk-meeting-link', {
    meeting_url: 'https://meet.google.com/bulk-test',
  });
  assert.equal(missingKey.status, 422, JSON.stringify(missingKey.body));
  assert.equal(objectBody(missingKey.body).code, 'IDEMPOTENCY_KEY_REQUIRED');

  // Omitted meeting_url when profile has no default_meeting_url returns 422 DEFAULT_MEETING_URL_NOT_SET
  const noDefault = await t.request(
    'POST',
    '/api/v1/lessons/bulk-meeting-link',
    { only_missing: true },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(noDefault.status, 422, JSON.stringify(noDefault.body));
  assert.equal(objectBody(noDefault.body).code, 'DEFAULT_MEETING_URL_NOT_SET');

  // Disallowed host returns 422 INVALID_MEETING_URL
  const badHost = await t.request(
    'POST',
    '/api/v1/lessons/bulk-meeting-link',
    { meeting_url: 'https://evil.example/room' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(badHost.status, 422, JSON.stringify(badHost.body));
  assert.equal(objectBody(badHost.body).code, 'INVALID_MEETING_URL');

  // Setup enrollments and availabilities while teacher's default_meeting_url is still null
  const enr1 = await setupFlexibleEnrollment(a, student1.id, teacher.id, 6);
  const enr2 = await setupFlexibleEnrollment(a, student2.id, teacher.id, 6);
  const selfEnr = await setupFlexibleEnrollment(a, teacher.id, otherTeacher.id, 2);

  const availRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-26T20:00:00Z',
  });
  assert.equal(availRes.status, 201, JSON.stringify(availRes.body));
  const availId = valueId(availRes.body);

  async function book(
    client: Awaited<ReturnType<typeof ctx.client>>,
    enrollmentId: string,
    startsAt: string,
  ) {
    const res = await client.request(
      'POST',
      '/api/v1/lessons',
      { enrollment_id: enrollmentId, availability_id: availId, starts_at: startsAt },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return objectBody(res.body);
  }

  // Missing URL future scheduled lessons (to be updated)
  const missing1 = await book(s1, enr1, '2026-10-26T08:00:00Z');
  const missing2 = await book(s2, enr2, '2026-10-26T09:00:00Z');
  // Lesson with custom URL (preserved when only_missing: true)
  const customLesson = await book(s1, enr1, '2026-10-26T10:00:00Z');
  const customUrl = 'https://zoom.us/j/custom-room';
  assert.equal(
    (
      await t.request('PATCH', `/api/v1/lessons/${customLesson.id}/meeting-link`, {
        meeting_url: customUrl,
        version: customLesson.version,
      })
    ).status,
    200,
  );
  // Lesson already matching targetUrl (skipped, no version bump)
  const targetUrl = 'https://meet.google.com/bulk-default-room';
  const alreadyMatching = await book(s2, enr2, '2026-10-26T11:00:00Z');
  assert.equal(
    (
      await t.request('PATCH', `/api/v1/lessons/${alreadyMatching.id}/meeting-link`, {
        meeting_url: targetUrl,
        version: alreadyMatching.version,
      })
    ).status,
    200,
  );
  // Cancelled lesson (excluded)
  const cancelled = await book(s1, enr1, '2026-10-26T12:00:00Z');
  assert.equal(
    (
      await s1.request(
        'POST',
        `/api/v1/lessons/${cancelled.id}/cancellations`,
        { reason: 'Cancel before bulk', version: cancelled.version, accept_late_charge: false },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  // Lesson that will be completed before bulk-apply (excluded)
  const toComplete = await book(s1, enr1, '2026-10-25T08:00:00Z');
  // Lesson that will be past (ends_at < now) but still scheduled (excluded)
  const pastScheduled = await book(s2, enr2, '2026-10-25T10:00:00Z');
  // Dual-role self-lesson (teacher_id === student_id === teacher.id) is now rejected at DB trigger level
  await assert.rejects(
    ctx.fixtures.query(
      `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, lesson_kind) VALUES($1, $2, $3, $4, 'regular')`,
      [randomUUID(), selfEnr, availId, new Date('2026-10-26T14:00:00Z')],
    ),
    /Lesson student and teacher cannot match/,
  );

  // Advance clock to 2026-10-25T12:00:00Z so toComplete & pastScheduled have ended, while 2026-10-26 lessons remain future
  ctx.clock.instant = new Date('2026-10-25T12:00:00Z');
  const tAfterAdvance = await ctx.client(teacher);
  const completeRes = await tAfterAdvance.request(
    'POST',
    `/api/v1/lessons/${toComplete.id}/completions`,
    { attendance: 'attended', summary: 'Completed before bulk', version: toComplete.version },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(completeRes.status, 200, JSON.stringify(completeRes.body));

  // Set teacher's default_meeting_url
  const setDefaultRes = await tAfterAdvance.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: targetUrl,
    version: 1,
  });
  assert.equal(setDefaultRes.status, 200, JSON.stringify(setDefaultRes.body));

  // Count notifications before bulk-apply for student1 & student2 on matching/missing lessons
  const notifCountBefore = async (lessonId: unknown, userId: string) =>
    Number(
      (
        await ctx.fixtures.query<{ c: string }>(
          `SELECT COUNT(*)::text AS c FROM notifications WHERE lesson_id=$1 AND user_id=$2 AND dedupe_key LIKE 'lesson:%:meeting:%'`,
          [lessonId, userId],
        )
      ).rows[0]?.c ?? '0',
    );
  assert.equal(await notifCountBefore(missing1.id, student1.id), 0);
  assert.equal(await notifCountBefore(alreadyMatching.id, student2.id), 1);

  // Bulk apply using profile default (omitting meeting_url) with Idempotency-Key
  const bulkKey = randomUUID();
  const bulkRes = await tAfterAdvance.request(
    'POST',
    '/api/v1/lessons/bulk-meeting-link',
    { only_missing: true },
    { 'Idempotency-Key': bulkKey },
  );
  assert.equal(bulkRes.status, 200, JSON.stringify(bulkRes.body));
  const bulkBody = z
    .object({
      updated_count: z.number().int(),
      skipped_count: z.number().int(),
      lesson_ids: z.array(z.uuid()),
    })
    .parse(bulkRes.body);
  assert.equal(bulkBody.updated_count, 2);
  assert.equal(bulkBody.skipped_count, 2); // customLesson + alreadyMatching
  assert.deepEqual(
    new Set(bulkBody.lesson_ids),
    new Set([String(missing1.id), String(missing2.id)]),
  );

  // Verify updated vs preserved vs excluded in DB
  const fetchLesson = async (id: unknown) =>
    (
      await ctx.fixtures.query<{ meeting_url: string | null; version: number }>(
        'SELECT meeting_url, version FROM lessons WHERE id=$1',
        [id],
      )
    ).rows[0];
  assert.deepEqual(await fetchLesson(missing1.id), { meeting_url: targetUrl, version: 2 });
  assert.deepEqual(await fetchLesson(missing2.id), { meeting_url: targetUrl, version: 2 });
  assert.deepEqual(await fetchLesson(customLesson.id), { meeting_url: customUrl, version: 2 });
  assert.deepEqual(await fetchLesson(alreadyMatching.id), { meeting_url: targetUrl, version: 2 });
  assert.deepEqual(await fetchLesson(cancelled.id), { meeting_url: null, version: 2 });
  assert.deepEqual(await fetchLesson(toComplete.id), { meeting_url: null, version: 2 });
  assert.deepEqual(await fetchLesson(pastScheduled.id), { meeting_url: null, version: 1 });

  // Verify notifications and audit events created
  assert.equal(await notifCountBefore(missing1.id, student1.id), 1);
  assert.equal(await notifCountBefore(missing2.id, student2.id), 1);
  assert.equal(await notifCountBefore(alreadyMatching.id, student2.id), 1);

  const bulkAudit = await ctx.fixtures.query<{ entity_id: string }>(
    `SELECT entity_id FROM audit_events WHERE action='lesson.meeting_bulk_updated' AND actor_id=$1`,
    [teacher.id],
  );
  assert.deepEqual(
    new Set(bulkAudit.rows.map((r) => r.entity_id)),
    new Set([String(missing1.id), String(missing2.id)]),
  );

  // Replay with same Idempotency-Key returns cached result without bumping version or double-notifying
  const replayRes = await tAfterAdvance.request(
    'POST',
    '/api/v1/lessons/bulk-meeting-link',
    { only_missing: true },
    { 'Idempotency-Key': bulkKey },
  );
  assert.equal(replayRes.status, 200, JSON.stringify(replayRes.body));
  assert.deepEqual(replayRes.body, bulkBody);
  assert.deepEqual(await fetchLesson(missing1.id), { meeting_url: targetUrl, version: 2 });
  assert.equal(await notifCountBefore(missing1.id, student1.id), 1);

  // Reusing key with different payload returns 409 IDEMPOTENCY_MISMATCH
  const mismatchRes = await tAfterAdvance.request(
    'POST',
    '/api/v1/lessons/bulk-meeting-link',
    { only_missing: false },
    { 'Idempotency-Key': bulkKey },
  );
  assert.equal(mismatchRes.status, 409, JSON.stringify(mismatchRes.body));
  assert.equal(objectBody(mismatchRes.body).code, 'IDEMPOTENCY_MISMATCH');

  // Overwrite custom link when only_missing: false (while skipping lessons already matching targetUrl)
  const overwriteRes = await tAfterAdvance.request(
    'POST',
    '/api/v1/lessons/bulk-meeting-link',
    { only_missing: false },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(overwriteRes.status, 200, JSON.stringify(overwriteRes.body));
  const overwriteBody = z
    .object({
      updated_count: z.number().int(),
      skipped_count: z.number().int(),
      lesson_ids: z.array(z.uuid()),
    })
    .parse(overwriteRes.body);
  assert.equal(overwriteBody.updated_count, 1);
  assert.equal(overwriteBody.skipped_count, 3); // missing1, missing2, alreadyMatching all already match targetUrl
  assert.deepEqual(overwriteBody.lesson_ids, [String(customLesson.id)]);
  assert.deepEqual(await fetchLesson(customLesson.id), { meeting_url: targetUrl, version: 3 });
});

test('POST /api/v1/lessons/bulk-meeting-link updates missing lessons beyond the first 500 already-linked lessons', async () => {
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);

  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'Bulk Meeting URL 505 Course',
    package_units: 600,
    price_vnd: 6000000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const enrRes = await a.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: teacher.id,
      course_id: valueId(courseRes.body),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrRes.status, 201);
  const enrollmentId = valueId(enrRes.body);
  const payRes = await a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 6000000,
      credit_units: 600,
      method: 'bank_transfer',
      reference: randomUUID(),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const confRes = await a.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: valueVersion(payRes.body), reason: 'Confirmed' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confRes.status, 200);

  const defaultUrl = 'https://meet.google.com/bulk-default-room';
  const patchRes = await t.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: defaultUrl,
    version: 1,
  });
  assert.equal(patchRes.status, 200);

  // Seed 505 future scheduled lessons: first 500 have custom URL, last 5 have NULL
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
     SELECT gen_random_uuid(),
            $1,
            ('2026-10-25T00:00:00Z'::timestamptz + (i * interval '2 hours')),
            ('2026-10-25T01:00:00Z'::timestamptz + (i * interval '2 hours'))
     FROM generate_series(0, 504) AS i`,
    [teacher.id],
  );
  await ctx.fixtures.query(
    `WITH ordered_av AS (
       SELECT id, starts_at, ROW_NUMBER() OVER (ORDER BY starts_at ASC) AS rn
       FROM teacher_availabilities
       WHERE teacher_id = $2
     )
     INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, status, lesson_kind, meeting_url)
     SELECT gen_random_uuid(),
            $1,
            id,
            starts_at,
            'scheduled',
            'regular',
            CASE WHEN rn <= 500 THEN 'https://meet.google.com/existing-room' ELSE NULL END
     FROM ordered_av`,
    [enrollmentId, teacher.id],
  );

  const bulkRes = await t.request(
    'POST',
    '/api/v1/lessons/bulk-meeting-link',
    { only_missing: true },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(bulkRes.status, 200, JSON.stringify(bulkRes.body));
  const bulkBody = z
    .object({
      updated_count: z.number().int(),
      skipped_count: z.number().int(),
      lesson_ids: z.array(z.uuid()),
    })
    .parse(bulkRes.body);
  assert.equal(bulkBody.updated_count, 5);
  assert.equal(bulkBody.skipped_count, 500);

  const populatedTail = await ctx.fixtures.query<{ c: number }>(
    `SELECT COUNT(*)::int AS c FROM lessons WHERE enrollment_id=$1 AND meeting_url=$2`,
    [enrollmentId, defaultUrl],
  );
  assert.equal(populatedTail.rows[0]?.c, 5);
});
