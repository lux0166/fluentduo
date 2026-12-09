import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import type { Role } from '../../apps/api/src/shared/authorization/actor';
import { objectBody, testApp, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

const summarySchema = z
  .object({
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
    timezone: z.literal('Asia/Ho_Chi_Minh'),
    completed_lessons: z.number().int().nonnegative(),
    taught_hours: z.number().nonnegative(),
    upcoming_scheduled_lessons: z.number().int().nonnegative(),
    upcoming_booked_hours: z.number().nonnegative(),
    overdue_unconfirmed_lessons: z.number().int().nonnegative(),
    no_show_lessons: z.number().int().nonnegative(),
    cancelled_lessons: z.number().int().nonnegative(),
    completed_missing_notes: z.number().int().nonnegative(),
  })
  .strict();

async function createActorWithRawClient(role: Role, displayName: string) {
  const id = randomUUID();
  const email = `ics-${id}@example.invalid`;
  const password = `Test-${randomUUID()}-aA1`;
  const hash = await new PasswordHasher().hash(password);
  await ctx.fixtures.query(
    `INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)`,
    [id, email, hash, displayName],
  );
  await ctx.fixtures.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [id, role]);
  if (role === 'student') {
    await ctx.fixtures.query('INSERT INTO student_profiles(user_id) VALUES($1)', [id]);
  }
  if (role === 'teacher') {
    await ctx.fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [id]);
  }

  const cookies = new Map<string, string>();
  let csrf = '';
  const origin = ctx.config.env.APP_ORIGIN;

  function updateCookies(res: Response) {
    for (const cookie of res.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      if (!pair) continue;
      const at = pair.indexOf('=');
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
  }

  async function requestRaw(method: string, path: string, body?: unknown) {
    const headers: Record<string, string> = { Origin: origin };
    if (cookies.size) headers.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (csrf) headers['X-CSRF-Token'] = csrf;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${ctx.base}${path}`, {
      method,
      headers,
      signal: AbortSignal.timeout(10000),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    updateCookies(response);
    const text = await response.text();
    return { status: response.status, headers: response.headers, text };
  }

  async function loginSession() {
    const initial = await requestRaw('GET', '/api/v1/auth/csrf');
    csrf = z.object({ csrf_token: z.string() }).parse(JSON.parse(initial.text)).csrf_token;
    const login = await requestRaw('POST', '/api/v1/auth/sessions', { email, password });
    assert.equal(login.status, 201);
    csrf = z.object({ csrf_token: z.string() }).parse(JSON.parse(login.text)).csrf_token;
  }

  await loginSession();

  async function request(method: string, path: string, body?: unknown) {
    const res = await requestRaw(method, path, body);
    return {
      status: res.status,
      headers: res.headers,
      body: res.text ? (JSON.parse(res.text) as unknown) : null,
    };
  }

  return { id, email, request, requestRaw, loginSession };
}

async function seedLesson(params: {
  enrollmentId: string;
  teacherId: string;
  startsAt: string;
  endsAt: string;
  status: 'scheduled' | 'completed' | 'no_show' | 'cancelled';
  lessonKind?: 'regular' | 'diagnostic';
  meetingUrl?: string | null;
  withNotes?: boolean;
}) {
  const availabilityId = randomUUID();
  const lessonId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)`,
    [availabilityId, params.teacherId, params.startsAt, params.endsAt],
  );
  await ctx.fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,lesson_kind,meeting_url,ended_at,cancelled_at,cancellation_policy,cancellation_reason)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [
      lessonId,
      params.enrollmentId,
      availabilityId,
      params.startsAt,
      params.status,
      params.lessonKind ?? 'regular',
      params.meetingUrl ?? null,
      params.status === 'completed' || params.status === 'no_show' ? params.endsAt : null,
      params.status === 'cancelled' ? params.startsAt : null,
      params.status === 'cancelled' ? 'refundable' : null,
      params.status === 'cancelled' ? 'Cancelled in test fixture' : null,
    ],
  );
  if (params.withNotes) {
    await ctx.fixtures.query(
      `INSERT INTO lesson_notes(lesson_id,summary,strengths,improvements)
       VALUES($1,'Completed lesson summary','Good pacing','Keep practicing')`,
      [lessonId],
    );
  }
  return lessonId;
}

test('GET /teacher/schedule.ics enforces auth, 90-day range, RFC 5545 formatting, escaping, and lesson scoping', async () => {
  ctx.clock.instant = new Date('2026-11-15T10:00:00Z');
  const admin = await ctx.actor('admin');
  const a = await ctx.client(admin);
  const teacher = await createActorWithRawClient('teacher', 'Giảng viên Lan');
  const otherTeacher = await createActorWithRawClient('teacher', 'Giảng viên Khác');
  const student = await createActorWithRawClient(
    'student',
    'Minh\r\nBEGIN:VALARM\r\nACTION:DISPLAY',
  );

  // Enroll student with teacher, otherTeacher, and teacher as self-student
  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'IELTS Speaking; Fluency, Pronunciation',
    package_units: 12,
    price_vnd: 1200000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = valueId(courseRes.body);

  async function enroll(studentId: string, mentorId: string) {
    const enr = await a.request(
      'POST',
      '/api/v1/enrollments',
      { student_id: studentId, mentor_id: mentorId, course_id: courseId },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(enr.status, 201, JSON.stringify(enr.body));
    const enrollmentId = valueId(enr.body);
    const pay = await a.request(
      'POST',
      '/api/v1/payment-records',
      {
        enrollment_id: enrollmentId,
        amount_vnd: 1200000,
        credit_units: 12,
        method: 'bank_transfer',
        reference: randomUUID(),
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(pay.status, 201);
    const conf = await a.request(
      'POST',
      `/api/v1/payment-records/${valueId(pay.body)}/confirmations`,
      { version: valueVersion(pay.body), reason: 'Confirmed' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(conf.status, 200);
    return enrollmentId;
  }

  // Also give teacher student_profiles so we can test self-student exclusion
  await ctx.fixtures.query(
    `INSERT INTO user_roles(user_id,role) VALUES($1,'student') ON CONFLICT DO NOTHING`,
    [teacher.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO student_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING`,
    [teacher.id],
  );

  const enrollmentId = await enroll(student.id, teacher.id);
  const otherEnrollmentId = await enroll(student.id, otherTeacher.id);
  const selfEnrollmentId = await enroll(teacher.id, otherTeacher.id);

  const scheduledId = await seedLesson({
    enrollmentId,
    teacherId: teacher.id,
    startsAt: '2026-11-18T02:00:00Z',
    endsAt: '2026-11-18T03:00:00Z',
    status: 'scheduled',
    meetingUrl: 'https://meet.google.com/abc-defg-hij',
  });
  const completedId = await seedLesson({
    enrollmentId,
    teacherId: teacher.id,
    startsAt: '2026-11-10T02:00:00Z',
    endsAt: '2026-11-10T03:00:00Z',
    status: 'completed',
    lessonKind: 'diagnostic',
    meetingUrl: null,
  });
  const cancelledId = await seedLesson({
    enrollmentId,
    teacherId: teacher.id,
    startsAt: '2026-11-12T02:00:00Z',
    endsAt: '2026-11-12T03:00:00Z',
    status: 'cancelled',
  });
  await assert.rejects(
    seedLesson({
      enrollmentId: selfEnrollmentId,
      teacherId: teacher.id,
      startsAt: '2026-11-13T02:00:00Z',
      endsAt: '2026-11-13T03:00:00Z',
      status: 'scheduled',
    }),
    /Lesson student and teacher cannot match/,
  );
  const otherLessonId = await seedLesson({
    enrollmentId: otherEnrollmentId,
    teacherId: otherTeacher.id,
    startsAt: '2026-11-14T02:00:00Z',
    endsAt: '2026-11-14T03:00:00Z',
    status: 'scheduled',
  });
  const outOfRangeId = await seedLesson({
    enrollmentId,
    teacherId: teacher.id,
    startsAt: '2026-12-05T02:00:00Z',
    endsAt: '2026-12-05T03:00:00Z',
    status: 'scheduled',
  });

  // 1. Unauthenticated -> 401
  const unauthRes = await fetch(
    `${ctx.base}/api/v1/teacher/schedule.ics?from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z`,
  );
  assert.equal(unauthRes.status, 401);

  // 2. Student -> 403
  const studentRes = await student.requestRaw(
    'GET',
    '/api/v1/teacher/schedule.ics?from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z',
  );
  assert.equal(studentRes.status, 403);

  // 3. Range > 90 days -> 422 INVALID_TIME_RANGE
  const overRangeRes = await teacher.requestRaw(
    'GET',
    '/api/v1/teacher/schedule.ics?from=2026-09-01T00:00:00Z&to=2026-12-02T00:00:00Z',
  );
  assert.equal(overRangeRes.status, 422);
  assert.equal(objectBody(JSON.parse(overRangeRes.text)).code, 'INVALID_TIME_RANGE');

  // 4. End <= Start -> 422 INVALID_TIME_RANGE
  const invertedRes = await teacher.requestRaw(
    'GET',
    '/api/v1/teacher/schedule.ics?from=2026-11-10T00:00:00Z&to=2026-11-10T00:00:00Z',
  );
  assert.equal(invertedRes.status, 422);

  // 5. Valid teacher export
  const okRes = await teacher.requestRaw(
    'GET',
    '/api/v1/teacher/schedule.ics?from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z',
  );
  assert.equal(okRes.status, 200, okRes.text);
  const contentType = okRes.headers.get('content-type') ?? '';
  assert.ok(contentType.includes('text/calendar'), `Unexpected Content-Type: ${contentType}`);
  assert.ok(contentType.toLowerCase().includes('charset=utf-8'));
  assert.equal(
    okRes.headers.get('content-disposition'),
    'attachment; filename="fluentduo-schedule-2026-11-01.ics"',
  );

  const rawLines = okRes.text.slice(0, -2).split('\r\n');
  for (const line of rawLines) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `Line exceeded 75 bytes: ${line}`);
    assert.ok(!line.startsWith('BEGIN:VALARM'), 'Injected BEGIN:VALARM must be escaped');
  }
  const unfolded = okRes.text.replaceAll('\r\n ', '');
  assert.ok(unfolded.includes(`UID:lesson-${scheduledId}@fluentduo.local`));
  assert.ok(unfolded.includes(`UID:lesson-${completedId}@fluentduo.local`));
  assert.ok(!unfolded.includes(cancelledId), 'Cancelled lesson must be excluded');
  assert.ok(!unfolded.includes(otherLessonId), 'Other teacher lesson must be excluded');
  assert.ok(!unfolded.includes(outOfRangeId), 'Out-of-range lesson must be excluded');
  assert.ok(unfolded.includes('LOCATION:https://meet.google.com/abc-defg-hij'));
  assert.ok(unfolded.includes('URL:https://meet.google.com/abc-defg-hij'));
});

test('GET /teacher/teaching-summary enforces Vietnam UTC+7 month boundaries and never leaks lesson_feedback', async () => {
  ctx.clock.instant = new Date('2026-11-15T10:00:00Z');
  const admin = await ctx.actor('admin');
  const a = await ctx.client(admin);
  const teacher = await createActorWithRawClient('teacher', 'Teacher Summary');
  const otherTeacher = await createActorWithRawClient('teacher', 'Other Teacher');
  const student = await createActorWithRawClient('student', 'Student Summary');

  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'IELTS Monthly Summary Course',
    package_units: 12,
    price_vnd: 1200000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const courseId = valueId(courseRes.body);

  async function enroll(studentId: string, mentorId: string) {
    const enr = await a.request(
      'POST',
      '/api/v1/enrollments',
      { student_id: studentId, mentor_id: mentorId, course_id: courseId },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(enr.status, 201);
    const enrollmentId = valueId(enr.body);
    const pay = await a.request(
      'POST',
      '/api/v1/payment-records',
      {
        enrollment_id: enrollmentId,
        amount_vnd: 1200000,
        credit_units: 12,
        method: 'bank_transfer',
        reference: randomUUID(),
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(pay.status, 201);
    const conf = await a.request(
      'POST',
      `/api/v1/payment-records/${valueId(pay.body)}/confirmations`,
      { version: valueVersion(pay.body), reason: 'Confirmed' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(conf.status, 200);
    return enrollmentId;
  }

  await ctx.fixtures.query(
    `INSERT INTO user_roles(user_id,role) VALUES($1,'student') ON CONFLICT DO NOTHING`,
    [teacher.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO student_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING`,
    [teacher.id],
  );

  const enrollmentId = await enroll(student.id, teacher.id);
  const otherEnrollmentId = await enroll(student.id, otherTeacher.id);
  const selfEnrollmentId = await enroll(teacher.id, otherTeacher.id);

  // Completed with notes at exact Vietnam 2026-11-01 00:00:00+07:00 (2026-10-31T17:00:00Z -> counts in 2026-11!)
  const completedWithNotesId = await seedLesson({
    enrollmentId,
    teacherId: teacher.id,
    startsAt: '2026-10-31T17:00:00Z',
    endsAt: '2026-10-31T18:00:00Z',
    status: 'completed',
    withNotes: true,
  });
  // Completed WITHOUT notes in 2026-11
  await seedLesson({
    enrollmentId,
    teacherId: teacher.id,
    startsAt: '2026-11-05T02:00:00Z',
    endsAt: '2026-11-05T03:00:00Z',
    status: 'completed',
    withNotes: false,
  });
  // Upcoming scheduled (ends_at >= now 2026-11-15T10:00:00Z)
  await seedLesson({
    enrollmentId,
    teacherId: teacher.id,
    startsAt: '2026-11-20T02:00:00Z',
    endsAt: '2026-11-20T03:00:00Z',
    status: 'scheduled',
  });
  // Overdue unconfirmed (scheduled with ends_at < now)
  await seedLesson({
    enrollmentId,
    teacherId: teacher.id,
    startsAt: '2026-11-10T02:00:00Z',
    endsAt: '2026-11-10T03:00:00Z',
    status: 'scheduled',
  });
  // No show
  await seedLesson({
    enrollmentId,
    teacherId: teacher.id,
    startsAt: '2026-11-11T02:00:00Z',
    endsAt: '2026-11-11T03:00:00Z',
    status: 'no_show',
  });
  // Cancelled
  await seedLesson({
    enrollmentId,
    teacherId: teacher.id,
    startsAt: '2026-11-12T02:00:00Z',
    endsAt: '2026-11-12T03:00:00Z',
    status: 'cancelled',
  });
  // Vietnam boundary: 2026-11-30T17:00:00Z is 2026-12-01 00:00:00+07:00 -> MUST count in 2026-12, NOT 2026-11!
  await seedLesson({
    enrollmentId,
    teacherId: teacher.id,
    startsAt: '2026-11-30T17:00:00Z',
    endsAt: '2026-11-30T18:00:00Z',
    status: 'completed',
    withNotes: false,
  });
  // Excluded: self-student (rejected by guard_lesson_schedule) & other teacher in 2026-11
  await assert.rejects(
    seedLesson({
      enrollmentId: selfEnrollmentId,
      teacherId: teacher.id,
      startsAt: '2026-11-08T02:00:00Z',
      endsAt: '2026-11-08T03:00:00Z',
      status: 'completed',
    }),
    /Lesson student and teacher cannot match/,
  );
  await seedLesson({
    enrollmentId: otherEnrollmentId,
    teacherId: otherTeacher.id,
    startsAt: '2026-11-08T04:00:00Z',
    endsAt: '2026-11-08T05:00:00Z',
    status: 'completed',
  });

  // Insert lesson_feedback row for 2026-11 completed lesson
  await ctx.fixtures.query(
    `INSERT INTO lesson_feedback(lesson_id,satisfaction,content_fit,comment,created_at)
     VALUES($1,5,5,'Great lesson','2026-11-01T00:00:00Z')`,
    [completedWithNotesId],
  );

  // Auth & validation checks
  const unauth = await fetch(`${ctx.base}/api/v1/teacher/teaching-summary?month=2026-11`);
  assert.equal(unauth.status, 401);

  const studentRes = await student.request('GET', '/api/v1/teacher/teaching-summary?month=2026-11');
  assert.equal(studentRes.status, 403);

  const invalidMonth = await teacher.request(
    'GET',
    '/api/v1/teacher/teaching-summary?month=2026-13',
  );
  assert.equal(invalidMonth.status, 422);

  // Verify 2026-11 metrics
  const novRes = await teacher.request('GET', '/api/v1/teacher/teaching-summary?month=2026-11');
  assert.equal(novRes.status, 200, JSON.stringify(novRes.body));
  const novSummary = summarySchema.parse(novRes.body);
  assert.deepEqual(novSummary, {
    month: '2026-11',
    timezone: 'Asia/Ho_Chi_Minh',
    completed_lessons: 2,
    taught_hours: 2,
    upcoming_scheduled_lessons: 1,
    upcoming_booked_hours: 1,
    overdue_unconfirmed_lessons: 1,
    no_show_lessons: 1,
    cancelled_lessons: 1,
    completed_missing_notes: 1,
  });

  // Verify strictly zero feedback keys exist
  const rawKeys = Object.keys(objectBody(novRes.body)).sort();
  assert.deepEqual(rawKeys, [
    'cancelled_lessons',
    'completed_lessons',
    'completed_missing_notes',
    'month',
    'no_show_lessons',
    'overdue_unconfirmed_lessons',
    'taught_hours',
    'timezone',
    'upcoming_booked_hours',
    'upcoming_scheduled_lessons',
  ]);

  // Verify 2026-12 includes the 2026-11-30T17:00:00Z boundary lesson
  const decRes = await teacher.request('GET', '/api/v1/teacher/teaching-summary?month=2026-12');
  assert.equal(decRes.status, 200, JSON.stringify(decRes.body));
  assert.deepEqual(summarySchema.parse(decRes.body), {
    month: '2026-12',
    timezone: 'Asia/Ho_Chi_Minh',
    completed_lessons: 1,
    taught_hours: 1,
    upcoming_scheduled_lessons: 0,
    upcoming_booked_hours: 0,
    overdue_unconfirmed_lessons: 0,
    no_show_lessons: 0,
    cancelled_lessons: 0,
    completed_missing_notes: 1,
  });

  // Verify GET /reports/teaching-quality for 2026-11 STILL returns 409 REPORT_NOT_FINAL
  const qualityRes = await teacher.request(
    'GET',
    `/api/v1/reports/teaching-quality?teacher_id=${teacher.id}&from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z`,
  );
  assert.equal(qualityRes.status, 409, JSON.stringify(qualityRes.body));
  assert.equal(objectBody(qualityRes.body).code, 'REPORT_NOT_FINAL');

  // Default ?month= uses current Vietnam UTC+7 month (2026-11-30T17:00:00Z = 2026-12-01T00:00:00+07:00)
  ctx.clock.instant = new Date('2026-11-30T17:00:00Z');
  await teacher.loginSession();
  const defaultDecRes = await teacher.request('GET', '/api/v1/teacher/teaching-summary');
  assert.equal(defaultDecRes.status, 200);
  assert.equal(summarySchema.parse(defaultDecRes.body).month, '2026-12');
});

test('GET /teacher/schedule.ics exports more than 500 lessons in a bounded 90-day range without truncation', async () => {
  ctx.clock.instant = new Date('2026-08-01T00:00:00Z');
  const admin = await ctx.actor('admin');
  const a = await ctx.client(admin);
  const teacher = await createActorWithRawClient('teacher', 'Teacher Bulk ICS');
  const student = await createActorWithRawClient('student', 'Student Bulk ICS');

  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'Bulk ICS Export Course',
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

  // Seed 505 non-overlapping 1-hour lessons spaced every 2 hours across 43 days (< 90-day range)
  const seededCount = 505;
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id, teacher_id, starts_at, ends_at)
     SELECT gen_random_uuid(),
            $1,
            ('2026-08-02T00:00:00Z'::timestamptz + (i * interval '2 hours')),
            ('2026-08-02T01:00:00Z'::timestamptz + (i * interval '2 hours'))
     FROM generate_series(0, $2 - 1) AS i`,
    [teacher.id, seededCount],
  );
  await ctx.fixtures.query(
    `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, status, lesson_kind)
     SELECT gen_random_uuid(), $1, a.id, a.starts_at, 'scheduled', 'regular'
     FROM teacher_availabilities a
     WHERE a.teacher_id = $2
     ORDER BY a.starts_at ASC`,
    [enrollmentId, teacher.id],
  );

  const res = await teacher.requestRaw(
    'GET',
    '/api/v1/teacher/schedule.ics?from=2026-08-01T00:00:00Z&to=2026-10-20T00:00:00Z',
  );
  assert.equal(res.status, 200, res.text);
  const veventCount = res.text.match(/BEGIN:VEVENT\r\n/g)?.length ?? 0;
  assert.equal(veventCount, seededCount);
});
