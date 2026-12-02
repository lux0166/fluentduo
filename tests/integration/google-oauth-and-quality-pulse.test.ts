import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { generateTotpCode } from '../../apps/api/src/modules/identity/domain/totp';
import { objectBody, testApp } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

function extractCookies(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter(Boolean)
    .join('; ');
}

test('F18 integration: Google OAuth validates CSRF state, verifies email, links identity, and enforces TOTP MFA if enabled', async () => {
  ctx.clock.instant = new Date('2026-10-24T12:00:00.000Z');
  const student = await ctx.actor('student');
  const adminWithMfa = await ctx.actor('admin');

  // Start OAuth flow
  const startRes = await fetch(`${ctx.base}/api/v1/auth/oauth/google/start`, {
    redirect: 'manual',
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  assert.equal(startRes.status, 302);
  const location = startRes.headers.get('location');
  assert.ok(location);
  const state = new URL(location).searchParams.get('state');
  assert.ok(state);
  const oauthCookies = extractCookies(startRes);
  assert.ok(oauthCookies.includes('fd_oauth_state='));

  // 1. Tampered state rejected
  const badStateRes = await fetch(
    `${ctx.base}/api/v1/auth/oauth/google/callback?code=${encodeURIComponent(`fixture_email:${student.email}`)}&state=tampered`,
    {
      redirect: 'manual',
      headers: {
        Origin: ctx.config.env.APP_ORIGIN,
        Accept: 'application/json',
        Cookie: oauthCookies,
      },
    },
  );
  assert.equal(badStateRes.status, 401);

  // 2. Unverified email rejected
  const unverifiedRes = await fetch(
    `${ctx.base}/api/v1/auth/oauth/google/callback?code=${encodeURIComponent(`fixture_unverified:${student.email}`)}&state=${encodeURIComponent(state)}`,
    {
      redirect: 'manual',
      headers: {
        Origin: ctx.config.env.APP_ORIGIN,
        Accept: 'application/json',
        Cookie: oauthCookies,
      },
    },
  );
  assert.equal(unverifiedRes.status, 403);

  // 3. Unknown email rejected
  const unknownRes = await fetch(
    `${ctx.base}/api/v1/auth/oauth/google/callback?code=${encodeURIComponent('fixture_email:nobody@example.invalid')}&state=${encodeURIComponent(state)}`,
    {
      redirect: 'manual',
      headers: {
        Origin: ctx.config.env.APP_ORIGIN,
        Accept: 'application/json',
        Cookie: oauthCookies,
      },
    },
  );
  assert.equal(unknownRes.status, 404);

  // 4. Verified email links identity and creates active session
  const start2 = await fetch(`${ctx.base}/api/v1/auth/oauth/google/start`, {
    redirect: 'manual',
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  const location2 = start2.headers.get('location');
  assert.ok(location2);
  const state2 = new URL(location2).searchParams.get('state');
  assert.ok(state2);
  const cookies2 = extractCookies(start2);

  const okRes = await fetch(
    `${ctx.base}/api/v1/auth/oauth/google/callback?code=${encodeURIComponent(`fixture_email:${student.email}`)}&state=${encodeURIComponent(state2)}`,
    {
      redirect: 'manual',
      headers: {
        Origin: ctx.config.env.APP_ORIGIN,
        Accept: 'application/json',
        Cookie: cookies2,
      },
    },
  );
  assert.equal(okRes.status, 200, await okRes.clone().text());
  const sessionCookie = extractCookies(okRes);
  assert.ok(sessionCookie.includes('session='));

  const oauthRow = await ctx.fixtures.query<{ user_id: string; email: string }>(
    "SELECT user_id, email FROM user_oauth_identities WHERE provider = 'google' AND user_id = $1",
    [student.id],
  );
  assert.equal(oauthRow.rowCount, 1);
  assert.equal(oauthRow.rows[0]?.email, student.email);

  // 5. Admin with TOTP enabled logging in via Google OAuth still gets mfa_verified=false!
  const adminClient = await ctx.client(adminWithMfa);
  const setupRes = await adminClient.request('POST', '/api/v1/auth/mfa/setup', {});
  const secret = String(objectBody(setupRes.body).secret);
  const enableRes = await adminClient.request('POST', '/api/v1/auth/mfa/verify-enable', {
    code: generateTotpCode(secret, ctx.clock.now().getTime()),
  });
  assert.equal(enableRes.status, 200);

  const start3 = await fetch(`${ctx.base}/api/v1/auth/oauth/google/start`, {
    redirect: 'manual',
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  const location3 = start3.headers.get('location');
  assert.ok(location3);
  const state3 = new URL(location3).searchParams.get('state');
  assert.ok(state3);
  const cookies3 = extractCookies(start3);
  const adminOauthRes = await fetch(
    `${ctx.base}/api/v1/auth/oauth/google/callback?code=${encodeURIComponent(`fixture_email:${adminWithMfa.email}`)}&state=${encodeURIComponent(state3)}`,
    {
      redirect: 'manual',
      headers: {
        Origin: ctx.config.env.APP_ORIGIN,
        Accept: 'application/json',
        Cookie: cookies3,
      },
    },
  );
  assert.equal(adminOauthRes.status, 200);
  const adminOauthBody = objectBody(await adminOauthRes.json());
  assert.equal(adminOauthBody.mfa_required, true);
  const adminOauthCookie = adminOauthRes.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter((c) => c?.startsWith('session='))
    .join('; ');
  const blockedDash = await fetch(
    `${ctx.base}/api/v1/admin/dashboard?from=2026-10-24&to=2026-10-24`,
    {
      headers: { Origin: ctx.config.env.APP_ORIGIN, Cookie: adminOauthCookie },
    },
  );
  assert.equal(blockedDash.status, 403);
});

test('F18 integration: Teacher 30-day Quality Pulse enforces >= 5 feedbacks AND >= 3 distinct students anonymity gate', async () => {
  ctx.clock.instant = new Date('2026-10-30T10:00:00.000Z');
  const teacher = await ctx.actor('teacher');
  const teacherClient = await ctx.client(teacher);
  const student1 = await ctx.actor('student');
  const student2 = await ctx.actor('student');
  const student3 = await ctx.actor('student');
  const courseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses (id, code, title, package_units, price_vnd, active)
     VALUES ($1, $2, 'Pulse Course', 10, 4000000, TRUE)`,
    [courseId, `PLS-${courseId.slice(0, 8)}`],
  );

  // Student cannot call teacher quality-pulse
  const studentClient = await ctx.client(student1);
  const forbiddenRes = await studentClient.request('GET', '/api/v1/teacher/quality-pulse');
  assert.equal(forbiddenRes.status, 403);

  const enrollments = new Map<string, string>();
  for (const s of [student1, student2, student3]) {
    const enrId = randomUUID();
    enrollments.set(s.id, enrId);
    await ctx.fixtures.query(
      `INSERT INTO enrollments (id, student_id, mentor_id, course_id, course_title_snapshot, package_units_snapshot, agreed_price_vnd, status)
       VALUES ($1, $2, $3, $4, 'Pulse Course', 10, 4000000, 'active')`,
      [enrId, s.id, teacher.id, courseId],
    );
  }

  let slotHour = 0;
  async function addFeedback(
    studentId: string,
    daysAgo: number,
    satisfaction: number,
    contentFit: number,
    comment: string,
  ) {
    slotHour += 1;
    const startsAt = new Date(
      ctx.clock.now().getTime() - daysAgo * 86_400_000 + slotHour * 3_600_000,
    );
    const endsAt = new Date(startsAt.getTime() + 3_600_000);
    const avId = randomUUID();
    const lessonId = randomUUID();
    await ctx.fixtures.query(
      `INSERT INTO teacher_availabilities (id, teacher_id, starts_at, ends_at) VALUES ($1, $2, $3, $4)`,
      [avId, teacher.id, startsAt, endsAt],
    );
    await ctx.fixtures.query(
      `INSERT INTO lessons (id, enrollment_id, availability_id, starts_at, duration_minutes, status, ended_at)
       VALUES ($1, $2, $3, $4, 60, 'completed', $5)`,
      [lessonId, enrollments.get(studentId), avId, startsAt, endsAt],
    );
    await ctx.fixtures.query(
      `INSERT INTO lesson_feedback (lesson_id, satisfaction, content_fit, comment, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [lessonId, satisfaction, contentFit, comment, endsAt],
    );
  }

  // Old feedback (> 30 days ago) should NOT count toward rolling 30-day pulse
  await addFeedback(student3.id, 40, 1, 1, 'SECRET_OLD_COMMENT');

  // 5 feedbacks from ONLY 2 distinct students -> must still be insufficient!
  await addFeedback(student1.id, 10, 5, 5, 'SECRET_COMMENT_1');
  await addFeedback(student1.id, 9, 4, 5, 'SECRET_COMMENT_2');
  await addFeedback(student1.id, 8, 5, 4, 'SECRET_COMMENT_3');
  await addFeedback(student2.id, 7, 4, 4, 'SECRET_COMMENT_4');
  await addFeedback(student2.id, 6, 4, 4, 'SECRET_COMMENT_5');

  const belowStudentsRes = await teacherClient.request('GET', '/api/v1/teacher/quality-pulse');
  assert.equal(belowStudentsRes.status, 200, JSON.stringify(belowStudentsRes.body));
  const belowStudents = objectBody(belowStudentsRes.body);
  assert.equal(belowStudents.insufficient_data, true);
  assert.equal(belowStudents.average_satisfaction, null);
  assert.equal(belowStudents.average_content_fit, null);
  assert.equal(belowStudents.feedback_count, null);
  assert.equal(JSON.stringify(belowStudents).includes('SECRET_COMMENT'), false);

  // Add 3rd distinct student within 30 days -> now 6 feedbacks from 3 distinct students -> unlocked!
  await addFeedback(student3.id, 5, 5, 5, 'SECRET_COMMENT_6');
  const unlockedRes = await teacherClient.request('GET', '/api/v1/teacher/quality-pulse');
  assert.equal(unlockedRes.status, 200, JSON.stringify(unlockedRes.body));
  const unlocked = objectBody(unlockedRes.body);
  assert.equal(unlocked.insufficient_data, false);
  assert.equal(unlocked.feedback_count, 6);
  // (5+4+5+4+4+5)/6 = 27/6 = 4.5; (5+5+4+4+4+5)/6 = 27/6 = 4.5
  assert.equal(unlocked.average_satisfaction, 4.5);
  assert.equal(unlocked.average_content_fit, 4.5);
  assert.equal(JSON.stringify(unlocked).includes('SECRET_COMMENT'), false);
  assert.equal(JSON.stringify(unlocked).includes(student1.id), false);
});
