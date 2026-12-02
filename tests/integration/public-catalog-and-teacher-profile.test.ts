import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

// Minimal valid 1x1 PNG bytes
const VALID_PNG_BYTES = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082',
  'hex',
);

const SENSITIVE_TEACHER_KEYS = [
  'email',
  'hourly_rate_vnd',
  'bank_account_number',
  'bank_bin',
  'bank_account_holder',
  'default_meeting_url',
  'profile_url',
  'pending_profile_json',
  'profile_review_status',
  'profile_review_note',
  'password_hash',
  'phone',
  'contact',
] as const;

let ctx: Awaited<ReturnType<typeof testApp>>;
let localR2Dir: string;

before(async () => {
  localR2Dir = await mkdtemp(join(tmpdir(), 'fd-f07-r2-'));
  ctx = await testApp(process.env, {
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: localR2Dir,
  });
});

after(async () => {
  if (ctx) await ctx.close();
  if (localR2Dir) await rm(localR2Dir, { recursive: true, force: true });
});

async function uploadMultipart(
  baseUrl: string,
  path: string,
  headers: Record<string, string>,
  file: { name: string; mimeType: string; buffer: Buffer },
) {
  const form = new FormData();
  form.set('file', new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }), file.name);
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers,
    body: form,
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  return {
    status: res.status,
    body: text ? (JSON.parse(text) as unknown) : null,
  };
}

async function loginCookieAndCsrf(email: string, password: string, baseUrl: string) {
  const cookies = new Map<string, string>();
  const collect = (res: Response) => {
    for (const c of res.headers.getSetCookie()) {
      const pair = c.split(';')[0];
      if (!pair) continue;
      const idx = pair.indexOf('=');
      cookies.set(pair.slice(0, idx), pair.slice(idx + 1));
    }
  };
  const csrfRes = await fetch(`${baseUrl}/api/v1/auth/csrf`, {
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  collect(csrfRes);
  let csrf = String(objectBody(await csrfRes.json()).csrf_token);
  const loginRes = await fetch(`${baseUrl}/api/v1/auth/sessions`, {
    method: 'POST',
    headers: {
      Origin: ctx.config.env.APP_ORIGIN,
      'Content-Type': 'application/json',
      Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
      'X-CSRF-Token': csrf,
    },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(loginRes.status, 201);
  collect(loginRes);
  csrf = String(objectBody(await loginRes.json()).csrf_token);
  return {
    Origin: ctx.config.env.APP_ORIGIN,
    Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
    'X-CSRF-Token': csrf,
  };
}

test('public courses catalog excludes inactive/non-public courses and admin can create/patch rich course fields', async () => {
  const admin = await ctx.client(await ctx.actor('admin'));

  const publicCode = 'PUB-' + randomUUID().slice(0, 6);
  const hiddenCode = 'HID-' + randomUUID().slice(0, 6);
  const inactiveCode = 'INA-' + randomUUID().slice(0, 6);

  // Reject non-HTTPS cover_image_url
  const badCover = await admin.request('POST', '/api/v1/courses', {
    code: 'BAD-' + randomUUID().slice(0, 6),
    title: 'Bad Cover Course',
    package_units: 8,
    price_vnd: 2400000,
    cover_image_url: 'http://insecure.example/cover.jpg',
  });
  assert.equal(badCover.status, 422, JSON.stringify(badCover.body));

  // Create rich public course
  const pubRes = await admin.request('POST', '/api/v1/courses', {
    code: publicCode,
    title: 'IELTS Intensive 1-1',
    package_units: 12,
    price_vnd: 4800000,
    onboarding_policy: 'diagnostic_required',
    description: 'Khóa học luyện thi IELTS chuyên sâu 1 kèm 1.',
    syllabus_json: [
      { title: 'Tuần 1-2: Phát âm & Fluency', description: 'Chuẩn hóa IPA', lessons_count: 4 },
      { title: 'Tuần 3-6: IELTS Speaking Part 2-3', lessons_count: 8 },
    ],
    cefr_from: 'B1',
    cefr_to: 'C1',
    lesson_duration_minutes: 50,
    credit_validity_days: 90,
    is_trial_eligible: true,
    is_public: true,
    cover_image_url: 'https://cdn.example.invalid/ielts-cover.jpg',
  });
  assert.equal(pubRes.status, 201, JSON.stringify(pubRes.body));
  const pubId = valueId(pubRes.body);
  const pubCourse = objectBody(pubRes.body);
  assert.equal(pubCourse.description, 'Khóa học luyện thi IELTS chuyên sâu 1 kèm 1.');
  assert.equal(pubCourse.cefr_from, 'B1');
  assert.equal(pubCourse.cefr_to, 'C1');
  assert.equal(pubCourse.lesson_duration_minutes, 50);
  assert.equal(pubCourse.credit_validity_days, 90);
  assert.equal(pubCourse.is_trial_eligible, true);
  assert.equal(pubCourse.is_public, true);
  assert.equal(pubCourse.cover_image_url, 'https://cdn.example.invalid/ielts-cover.jpg');
  assert.ok(Array.isArray(pubCourse.syllabus_json) && pubCourse.syllabus_json.length === 2);

  // Create hidden course (is_public: false)
  const hiddenRes = await admin.request('POST', '/api/v1/courses', {
    code: hiddenCode,
    title: 'Internal VIP Track',
    package_units: 10,
    price_vnd: 5000000,
    is_public: false,
  });
  assert.equal(hiddenRes.status, 201, JSON.stringify(hiddenRes.body));
  const hiddenId = valueId(hiddenRes.body);

  // Create course and deactivate it
  const inactiveRes = await admin.request('POST', '/api/v1/courses', {
    code: inactiveCode,
    title: 'Archived Course',
    package_units: 6,
    price_vnd: 1800000,
    is_public: true,
  });
  assert.equal(inactiveRes.status, 201);
  const inactiveId = valueId(inactiveRes.body);
  const deactivated = await admin.request('PATCH', `/api/v1/courses/${inactiveId}`, {
    active: false,
    version: valueVersion(inactiveRes.body),
    reason: 'Archive course for catalog test',
  });
  assert.equal(deactivated.status, 200);

  // Patch rich fields on public course
  const patched = await admin.request('PATCH', `/api/v1/courses/${pubId}`, {
    description: 'Cập nhật mô tả khóa IELTS 1 kèm 1.',
    lesson_duration_minutes: 60,
    credit_validity_days: 120,
    version: valueVersion(pubRes.body),
    reason: 'Update course details',
  });
  assert.equal(patched.status, 200, JSON.stringify(patched.body));
  assert.equal(objectBody(patched.body).description, 'Cập nhật mô tả khóa IELTS 1 kèm 1.');
  assert.equal(objectBody(patched.body).lesson_duration_minutes, 60);
  assert.equal(objectBody(patched.body).credit_validity_days, 120);

  // Unauthenticated public listing & detail
  const listRes = await fetch(`${ctx.base}/api/v1/public/courses?limit=50`);
  assert.equal(listRes.status, 200);
  const listBody = objectBody(await listRes.json());
  const items = listBody.items as Array<Record<string, unknown>>;
  assert.ok(items.some((item) => item.id === pubId));
  assert.equal(
    items.some((item) => item.id === hiddenId || item.id === inactiveId),
    false,
  );

  const detailPub = await fetch(`${ctx.base}/api/v1/public/courses/${pubId}`);
  assert.equal(detailPub.status, 200);
  const detailPubBody = objectBody(await detailPub.json());
  assert.equal(detailPubBody.id, pubId);
  assert.equal(detailPubBody.description, 'Cập nhật mô tả khóa IELTS 1 kèm 1.');

  assert.equal((await fetch(`${ctx.base}/api/v1/public/courses/${hiddenId}`)).status, 404);
  assert.equal((await fetch(`${ctx.base}/api/v1/public/courses/${inactiveId}`)).status, 404);
});

test('teacher self-profile pending_review, admin approval/rejection, public teachers zero PII leak, and filters', async () => {
  const adminActor = await ctx.actor('admin');
  const admin = await ctx.client(adminActor);
  const student = await ctx.client(await ctx.actor('student'));
  const teacherActor = await ctx.actor('teacher');
  const teacher = await ctx.client(teacherActor);
  const blockedTeacherActor = await ctx.actor('teacher');

  // Set sensitive teacher fields in DB / admin endpoint that MUST NEVER leak publicly
  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET hourly_rate_vnd = 450000,
         bank_bin = '970436',
         bank_name = 'Vietcombank',
         bank_account_number = '012345678999',
         bank_account_holder = 'SECRET HOLDER NAME',
         default_meeting_url = 'https://meet.google.com/secret-room-xyz',
         profile_url = 'https://internal.example/cv',
         avg_rating = 4.85,
         review_count = 14
     WHERE user_id = $1`,
    [teacherActor.id],
  );

  // Blocked teacher even if listed publicly must never appear on /public/teachers
  await ctx.fixtures.query(
    `UPDATE teacher_profiles SET is_listed_publicly = TRUE, bio = 'Blocked bio' WHERE user_id = $1`,
    [blockedTeacherActor.id],
  );
  await ctx.fixtures.query(`UPDATE users SET status = 'blocked' WHERE id = $1`, [
    blockedTeacherActor.id,
  ]);

  // 1. Teacher submits public profile edit -> goes into pending_profile_json + pending_review
  const meInitial = await teacher.request('GET', '/api/v1/teachers/me/profile');
  assert.equal(meInitial.status, 200, JSON.stringify(meInitial.body));
  const v1 = valueVersion(meInitial.body);

  // Reject non-HTTPS intro_video_url
  const badVideo = await teacher.request('PATCH', '/api/v1/teachers/me/profile', {
    intro_video_url: 'http://youtube.com/watch?v=123',
    version: v1,
  });
  assert.equal(badVideo.status, 422, JSON.stringify(badVideo.body));

  const submitDraft = await teacher.request('PATCH', '/api/v1/teachers/me/profile', {
    headline: 'IELTS 8.5 & Business English Coach',
    bio: 'Giảng viên 7 năm kinh nghiệm luyện thi IELTS Speaking và giao tiếp doanh nghiệp.',
    specialties: 'IELTS Speaking, Business English',
    experience_years: 7,
    languages: ['vi', 'en'],
    intro_video_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    certifications: [{ title: 'TESOL', issuer: 'Arizona State', year: 2021 }],
    is_listed_publicly: true,
    version: v1,
  });
  assert.equal(submitDraft.status, 200, JSON.stringify(submitDraft.body));
  const draftBody = objectBody(submitDraft.body);
  assert.equal(draftBody.profile_review_status, 'pending_review');
  assert.equal(draftBody.is_listed_publicly, false);
  assert.equal(draftBody.bio, '');
  assert.ok(draftBody.pending_profile_json && typeof draftBody.pending_profile_json === 'object');

  // Stale version fails 409
  const stalePatch = await teacher.request('PATCH', '/api/v1/teachers/me/profile', {
    headline: 'Stale',
    version: v1,
  });
  assert.equal(stalePatch.status, 409);

  // While pending_review & is_listed_publicly=false, teacher is NOT visible publicly
  const listBeforeApprove = await fetch(`${ctx.base}/api/v1/public/teachers?limit=50`);
  assert.equal(listBeforeApprove.status, 200);
  const beforeItems = objectBody(await listBeforeApprove.json()).items as Array<
    Record<string, unknown>
  >;
  assert.equal(
    beforeItems.some((item) => item.id === teacherActor.id || item.id === blockedTeacherActor.id),
    false,
  );
  assert.equal((await fetch(`${ctx.base}/api/v1/public/teachers/${teacherActor.id}`)).status, 404);

  // Student cannot call profile-approval
  const studentApprove = await student.request(
    'POST',
    `/api/v1/admin/teachers/${teacherActor.id}/profile-approval`,
    { decision: 'approve', version: valueVersion(submitDraft.body) },
  );
  assert.equal(studentApprove.status, 403);

  // 2. Admin rejects first -> notifies teacher & sets rejected
  const rejectRes = await admin.request(
    'POST',
    `/api/v1/admin/teachers/${teacherActor.id}/profile-approval`,
    {
      decision: 'reject',
      reason: 'Vui lòng bổ sung thông tin chứng chỉ rõ hơn.',
      version: valueVersion(submitDraft.body),
    },
  );
  assert.equal(rejectRes.status, 200, JSON.stringify(rejectRes.body));
  assert.equal(objectBody(rejectRes.body).profile_review_status, 'rejected');
  assert.equal(
    objectBody(rejectRes.body).profile_review_note,
    'Vui lòng bổ sung thông tin chứng chỉ rõ hơn.',
  );
  assert.equal(objectBody(rejectRes.body).is_listed_publicly, false);

  // 3. Teacher resubmits & Admin approves
  const resubmit = await teacher.request('PATCH', '/api/v1/teachers/me/profile', {
    certifications: [{ title: 'CELTA', issuer: 'Cambridge', year: 2022 }],
    version: valueVersion(rejectRes.body),
  });
  assert.equal(resubmit.status, 200, JSON.stringify(resubmit.body));
  assert.equal(objectBody(resubmit.body).profile_review_status, 'pending_review');

  const approveRes = await admin.request(
    'POST',
    `/api/v1/admin/teachers/${teacherActor.id}/profile-approval`,
    {
      decision: 'approve',
      version: valueVersion(resubmit.body),
    },
  );
  assert.equal(approveRes.status, 200, JSON.stringify(approveRes.body));
  const approvedBody = objectBody(approveRes.body);
  assert.equal(approvedBody.profile_review_status, 'approved');
  assert.equal(approvedBody.pending_profile_json, null);
  assert.equal(approvedBody.is_listed_publicly, true);
  assert.equal(approvedBody.headline, 'IELTS 8.5 & Business English Coach');
  assert.equal(approvedBody.specialties, 'IELTS Speaking, Business English');
  assert.equal(approvedBody.experience_years, 7);

  // Teacher receives notifications for both reject and approve
  const notifRes = await teacher.request('GET', '/api/v1/notifications?limit=20');
  assert.equal(notifRes.status, 200);
  const notifs = objectBody(notifRes.body).items as Array<Record<string, unknown>>;
  assert.ok(notifs.length >= 2);

  // 4. Public teachers list & detail return safe fields and NEVER leak PII
  const pubTeachersRes = await fetch(
    `${ctx.base}/api/v1/public/teachers?specialty=IELTS&language=en&min_rating=4.5&q=Coach`,
  );
  assert.equal(pubTeachersRes.status, 200);
  const pubTeachersRaw = await pubTeachersRes.text();
  const pubTeachersBody = JSON.parse(pubTeachersRaw) as { items: Array<Record<string, unknown>> };
  const found = pubTeachersBody.items.find((item) => item.id === teacherActor.id);
  assert.ok(found, 'Approved & publicly listed active teacher must appear on /public/teachers');
  assert.equal(
    pubTeachersBody.items.some((item) => item.id === blockedTeacherActor.id),
    false,
  );
  assert.equal(found.headline, 'IELTS 8.5 & Business English Coach');
  assert.equal(found.avg_rating, 4.85);
  assert.equal(found.review_count, 14);

  for (const forbiddenKey of SENSITIVE_TEACHER_KEYS) {
    assert.equal(forbiddenKey in found, false, `Public teacher must not expose ${forbiddenKey}`);
  }
  assert.equal(pubTeachersRaw.includes(teacherActor.email), false);
  assert.equal(pubTeachersRaw.includes('012345678999'), false);
  assert.equal(pubTeachersRaw.includes('SECRET HOLDER NAME'), false);
  assert.equal(pubTeachersRaw.includes('secret-room-xyz'), false);

  const pubDetailRes = await fetch(`${ctx.base}/api/v1/public/teachers/${teacherActor.id}`);
  assert.equal(pubDetailRes.status, 200);
  const pubDetailRaw = await pubDetailRes.text();
  const pubDetail = JSON.parse(pubDetailRaw) as Record<string, unknown>;
  for (const forbiddenKey of SENSITIVE_TEACHER_KEYS) {
    assert.equal(
      forbiddenKey in pubDetail,
      false,
      `Public teacher detail must not expose ${forbiddenKey}`,
    );
  }
  assert.equal(pubDetailRaw.includes(teacherActor.email), false);

  // Blocked teacher detail returns 404
  assert.equal(
    (await fetch(`${ctx.base}/api/v1/public/teachers/${blockedTeacherActor.id}`)).status,
    404,
  );
});

test('teacher avatar upload validates image magic bytes, stores in R2, serves public avatar, and handles disabled R2 cleanly', async () => {
  const teacherActor = await ctx.actor('teacher');
  const password = `Avatar-${randomUUID()}-aA1`;
  const hash = await new PasswordHasher().hash(password);
  await ctx.fixtures.query('UPDATE users SET password_hash=$2 WHERE id=$1', [
    teacherActor.id,
    hash,
  ]);

  // Make teacher listed publicly so public avatar endpoint can serve it
  await ctx.fixtures.query('UPDATE teacher_profiles SET is_listed_publicly=TRUE WHERE user_id=$1', [
    teacherActor.id,
  ]);

  const headers = await loginCookieAndCsrf(teacherActor.email, password, ctx.base);

  // 1. Reject non-image (PDF magic bytes disguised as .png)
  const fakePng = await uploadMultipart(ctx.base, '/api/v1/teachers/me/avatar', headers, {
    name: 'evil.png',
    mimeType: 'image/png',
    buffer: Buffer.from('%PDF-1.7\n'),
  });
  assert.equal(fakePng.status, 422, JSON.stringify(fakePng.body));

  // 2. Reject allowed non-image file (valid PDF)
  const realPdf = await uploadMultipart(ctx.base, '/api/v1/teachers/me/avatar', headers, {
    name: 'doc.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from('%PDF-1.7\n'),
  });
  assert.equal(realPdf.status, 415, JSON.stringify(realPdf.body));

  // 3. Valid PNG upload succeeds
  const okPng = await uploadMultipart(ctx.base, '/api/v1/teachers/me/avatar', headers, {
    name: 'avatar.png',
    mimeType: 'image/png',
    buffer: VALID_PNG_BYTES,
  });
  assert.equal(okPng.status, 200, JSON.stringify(okPng.body));
  const uploadedBody = objectBody(okPng.body);
  assert.ok(
    typeof uploadedBody.avatar_r2_key === 'string' && uploadedBody.avatar_r2_key.length > 0,
  );
  assert.equal(uploadedBody.avatar_url, `/api/v1/public/teachers/${teacherActor.id}/avatar`);

  // 4. Public avatar read returns PNG bytes
  const avatarGet = await fetch(`${ctx.base}/api/v1/public/teachers/${teacherActor.id}/avatar`);
  assert.equal(avatarGet.status, 200);
  assert.equal(avatarGet.headers.get('content-type'), 'image/png');
  const bytes = Buffer.from(await avatarGet.arrayBuffer());
  assert.deepEqual(bytes, VALID_PNG_BYTES);

  // 5. Disabled R2 returns clean 503 R2_STORAGE_DISABLED
  const disabledCtx = await testApp(process.env, { R2_STORAGE_MODE: 'disabled' });
  try {
    const disabledHeaders = await loginCookieAndCsrf(
      teacherActor.email,
      password,
      disabledCtx.base,
    );
    const disabledRes = await uploadMultipart(
      disabledCtx.base,
      '/api/v1/teachers/me/avatar',
      disabledHeaders,
      {
        name: 'avatar.png',
        mimeType: 'image/png',
        buffer: VALID_PNG_BYTES,
      },
    );
    assert.equal(disabledRes.status, 503, JSON.stringify(disabledRes.body));
    assert.equal(objectBody(disabledRes.body).code, 'R2_STORAGE_DISABLED');
  } finally {
    await disabledCtx.close();
  }
});
