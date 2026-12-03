import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import type { Actor, Role } from '../../apps/api/src/shared/authorization/actor';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { BookingService } from '../../apps/api/src/modules/scheduling/booking.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { LessonSeriesService } from '../../apps/api/src/modules/scheduling/lesson-series.service';
import { objectBody, testApp, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
let admin: Actor;
let booking: BookingService;
let availability: AvailabilityService;
let series: LessonSeriesService;

before(async () => {
  ctx = await testApp();
  admin = await ctx.actor('admin');
  booking = ctx.app.get(BookingService);
  availability = ctx.app.get(AvailabilityService);
  series = ctx.app.get(LessonSeriesService);
});

after(async () => {
  if (ctx) await ctx.close();
});

interface SseEvent {
  id: string | null;
  event: string;
  data: Record<string, unknown>;
}

async function createActorWithPassword(roles: Role[]): Promise<{ actor: Actor; password: string }> {
  const id = randomUUID();
  const email = `sched-hardening-${id}@example.invalid`;
  const password = `Test-${randomUUID()}-aA1`;
  const hash = await new PasswordHasher().hash(password);
  await ctx.fixtures.query(
    `INSERT INTO users(id,email,password_hash,display_name,must_change_password) VALUES($1,$2,$3,$4,FALSE)`,
    [id, email, hash, `Hardening ${roles.join('+')}`],
  );
  for (const role of roles) {
    await ctx.fixtures.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [id, role]);
    if (role === 'student') {
      await ctx.fixtures.query('INSERT INTO student_profiles(user_id) VALUES($1)', [id]);
    }
    if (role === 'teacher') {
      await ctx.fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [id]);
    }
  }
  return {
    actor: {
      id,
      email,
      roles,
      permissions: roles.includes('admin') ? [...ADMIN_PERMISSIONS] : [],
      display_name: `Hardening ${roles.join('+')}`,
      session_id: randomUUID(),
      csrf_token_hash: 'hardening-fixture',
      must_change_password: false,
    },
    password,
  };
}

async function loginCookieHeader(email: string, password: string): Promise<string> {
  const cookies = new Map<string, string>();
  const absorb = (res: Response) => {
    for (const raw of res.headers.getSetCookie()) {
      const pair = raw.split(';')[0];
      if (!pair) continue;
      const eq = pair.indexOf('=');
      cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
  };
  const csrfRes = await fetch(`${ctx.base}/api/v1/auth/csrf`, {
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  absorb(csrfRes);
  const csrfData = (await csrfRes.json()) as { csrf_token: string };
  const loginRes = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
    method: 'POST',
    headers: {
      Origin: ctx.config.env.APP_ORIGIN,
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfData.csrf_token,
      Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
    },
    body: JSON.stringify({ email, password }),
  });
  absorb(loginRes);
  assert.equal(loginRes.status, 201);
  return [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function clientWithPassword(email: string, password: string) {
  const cookies = new Map<string, string>();
  let csrf = '';
  async function request(
    method: string,
    path: string,
    body?: unknown,
    extra: Record<string, string> = {},
  ) {
    const headers: Record<string, string> = { Origin: ctx.config.env.APP_ORIGIN, ...extra };
    if (cookies.size) headers.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (csrf) headers['X-CSRF-Token'] = csrf;
    if (body !== undefined && !(body instanceof FormData))
      headers['Content-Type'] = 'application/json';
    const response = await fetch(`${ctx.base}${path}`, {
      method,
      headers,
      signal: AbortSignal.timeout(10000),
      ...(body === undefined
        ? {}
        : { body: body instanceof FormData ? body : JSON.stringify(body) }),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      if (!pair) continue;
      const at = pair.indexOf('=');
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    const text = await response.text();
    const data: unknown = text ? JSON.parse(text) : null;
    return { status: response.status, headers: response.headers, body: data };
  }
  const initial = await request('GET', '/api/v1/auth/csrf');
  csrf = z.object({ csrf_token: z.string() }).parse(initial.body).csrf_token;
  const login = await request('POST', '/api/v1/auth/sessions', { email, password });
  assert.equal(login.status, 201, `Fixture login failed ${login.status}`);
  csrf = z.object({ csrf_token: z.string() }).parse(login.body).csrf_token;
  return { request };
}

async function openSseReader(cookieHeader: string) {
  const controller = new AbortController();
  const res = await fetch(`${ctx.base}/api/v1/realtime/stream`, {
    headers: { Accept: 'text/event-stream', Cookie: cookieHeader },
    signal: controller.signal,
  });
  assert.equal(res.status, 200);
  assert.ok(res.body);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const queued: SseEvent[] = [];

  async function nextEvent(
    predicate: (evt: SseEvent) => boolean = () => true,
    timeoutMs = 5000,
  ): Promise<SseEvent> {
    const deadline = Date.now() + timeoutMs;
    while (true) {
      const idx = queued.findIndex(predicate);
      if (idx !== -1) {
        return queued.splice(idx, 1)[0] as SseEvent;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error(`Timed out waiting for SSE event. Buffer=${JSON.stringify(buffer)}`);
      }
      const readResult = await Promise.race([
        reader.read(),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('SSE read timeout')), remaining),
        ),
      ]);
      if (readResult.done) throw new Error('SSE stream closed unexpectedly');
      buffer += decoder.decode(readResult.value, { stream: true });
      let sepIndex = buffer.indexOf('\n\n');
      while (sepIndex !== -1) {
        const block = buffer.slice(0, sepIndex);
        buffer = buffer.slice(sepIndex + 2);
        let eventName = '';
        let eventId: string | null = null;
        const dataLines: string[] = [];
        for (const line of block.split(/\r?\n/)) {
          if (!line || line.startsWith(':')) continue;
          if (line.startsWith('event:')) eventName = line.slice(6).trim();
          else if (line.startsWith('id:')) eventId = line.slice(3).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        if (eventName) {
          const rawData = dataLines.join('\n');
          queued.push({
            id: eventId,
            event: eventName,
            data: rawData ? (JSON.parse(rawData) as Record<string, unknown>) : {},
          });
        }
        sepIndex = buffer.indexOf('\n\n');
      }
    }
  }

  async function close() {
    controller.abort();
    await reader.cancel().catch(() => undefined);
  }
  return { nextEvent, close };
}

async function createFundedEnrollment(studentId: string, mentorId: string, units = 10) {
  const adminClient = await ctx.client(admin);
  const courseRes = await adminClient.request('POST', '/api/v1/courses', {
    code: `HARDEN-${randomUUID().slice(0, 8)}`,
    title: 'Hardening Course',
    package_units: units,
    price_vnd: 1_000_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const courseId = valueId(courseRes.body);
  const enrRes = await adminClient.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: studentId, mentor_id: mentorId, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrRes.status, 201);
  const enrollmentId = valueId(enrRes.body);
  const payRes = await adminClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1_000_000,
      credit_units: units,
      method: 'cash',
      reference: `PAY-${randomUUID()}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const confirmRes = await adminClient.request(
    'POST',
    `/api/v1/payment-records/${valueId(payRes.body)}/confirmations`,
    { version: 1, reason: 'Confirmed' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(confirmRes.status, 200);
  return enrollmentId;
}

test('dual-role cross-role overlap DB guard, concurrent lock serialization, and slots exclusion', async () => {
  ctx.clock.instant = new Date('2026-09-01T00:00:00Z');
  const dual = (await createActorWithPassword(['student', 'teacher'])).actor;
  const otherTeacher = (await createActorWithPassword(['teacher'])).actor;
  const otherStudent = (await createActorWithPassword(['student'])).actor;

  const enrDualAsStudent = await createFundedEnrollment(dual.id, otherTeacher.id);
  const enrOtherStudentWithDual = await createFundedEnrollment(otherStudent.id, dual.id);

  const availOtherTeacher = await availability.create(otherTeacher, {
    teacher_id: otherTeacher.id,
    starts_at: '2026-09-10T08:00:00Z',
    ends_at: '2026-09-10T12:00:00Z',
  });
  const availDualTeacher = await availability.create(dual, {
    teacher_id: dual.id,
    starts_at: '2026-09-10T08:00:00Z',
    ends_at: '2026-09-10T12:00:00Z',
  });

  // Concurrent bookings for dual-role user at the same hour must serialize and permit at most 1
  const concurrent = await Promise.allSettled([
    booking.book(
      dual,
      {
        enrollment_id: enrDualAsStudent,
        availability_id: availOtherTeacher.id,
        starts_at: '2026-09-10T09:00:00Z',
      },
      randomUUID(),
    ),
    booking.book(
      otherStudent,
      {
        enrollment_id: enrOtherStudentWithDual,
        availability_id: availDualTeacher.id,
        starts_at: '2026-09-10T09:00:00Z',
      },
      randomUUID(),
    ),
  ]);
  assert.equal(concurrent.filter((r) => r.status === 'fulfilled').length, 1);

  // Direct SQL overlap check when dual user is already booked at 09:00Z
  await assert.rejects(
    ctx.fixtures.query(
      `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, duration_minutes)
       VALUES($1, $2, $3, '2026-09-10T09:00:00Z', 60)`,
      [randomUUID(), enrDualAsStudent, availOtherTeacher.id],
    ),
  );
  await assert.rejects(
    ctx.fixtures.query(
      `INSERT INTO lessons(id, enrollment_id, availability_id, starts_at, duration_minutes)
       VALUES($1, $2, $3, '2026-09-10T09:00:00Z', 60)`,
      [randomUUID(), enrOtherStudentWithDual, availDualTeacher.id],
    ),
  );

  // Slots lookup excludes 09:00Z cross-role
  const slotsForDualTeacher = await availability.slots(otherStudent, {
    teacher_id: dual.id,
    from: '2026-09-10T08:00:00Z',
    to: '2026-09-10T12:00:00Z',
  });
  assert.equal(
    slotsForDualTeacher.some(
      (s) => new Date(s.starts_at).toISOString() === '2026-09-10T09:00:00.000Z',
    ),
    false,
  );
  const slotsForDualStudent = await availability.slots(dual, {
    teacher_id: otherTeacher.id,
    enrollment_id: enrDualAsStudent,
    from: '2026-09-10T08:00:00Z',
    to: '2026-09-10T12:00:00Z',
  });
  assert.equal(
    slotsForDualStudent.some(
      (s) => new Date(s.starts_at).toISOString() === '2026-09-10T09:00:00.000Z',
    ),
    false,
  );
});

test('same-teacher reschedule slots do not self-block buffer and guard_availability_context ignores substitute-reassigned lessons', async () => {
  ctx.clock.instant = new Date('2026-09-01T00:00:00Z');
  const teacherASetup = await createActorWithPassword(['teacher']);
  const teacherBSetup = await createActorWithPassword(['teacher']);
  const studentSetup = await createActorWithPassword(['student']);
  const teacherA = teacherASetup.actor;
  const teacherB = teacherBSetup.actor;
  const student = studentSetup.actor;
  const tA = await clientWithPassword(teacherA.email, teacherASetup.password);
  const tB = await clientWithPassword(teacherB.email, teacherBSetup.password);
  const aClient = await ctx.client(admin);

  const profA = objectBody((await tA.request('GET', '/api/v1/teachers/me/profile')).body);
  const patchProf = await tA.request('PATCH', '/api/v1/teachers/me/profile', {
    buffer_minutes: 15,
    version: profA.version,
  });
  assert.equal(patchProf.status, 200);

  const enrollmentId = await createFundedEnrollment(student.id, teacherA.id);
  const availA = await availability.create(teacherA, {
    teacher_id: teacherA.id,
    starts_at: '2026-09-12T08:00:00Z',
    ends_at: '2026-09-12T12:00:00Z',
  });

  const booked = await booking.book(
    student,
    {
      enrollment_id: enrollmentId,
      availability_id: availA.id,
      starts_at: '2026-09-12T09:00:00Z',
    },
    randomUUID(),
  );
  const lessonId = valueId(booked.body);

  // Reschedule slots with lesson_id must NOT self-block 08:00 or 10:00 due to teacher buffer_minutes=15
  const sClient = await clientWithPassword(student.email, studentSetup.password);
  const slotsRes = await sClient.request(
    'GET',
    `/api/v1/lesson-slots?teacher_id=${teacherA.id}&lesson_id=${lessonId}&from=2026-09-12T08:00:00Z&to=2026-09-12T12:00:00Z`,
  );
  assert.equal(slotsRes.status, 200);
  const starts = z
    .array(z.object({ starts_at: z.string() }))
    .parse(slotsRes.body)
    .map((s) => new Date(s.starts_at).toISOString());
  assert.ok(starts.includes('2026-09-12T08:00:00.000Z'));
  assert.ok(starts.includes('2026-09-12T10:00:00.000Z'));

  // Create and approve substitute request -> teacherA no longer owns the lesson
  const reqRes = await tA.request(
    'POST',
    `/api/v1/lessons/${lessonId}/substitute-requests`,
    { reason: 'Out of office' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(reqRes.status, 201);
  const reqId = valueId(reqRes.body);
  const claimRes = await tB.request(
    'POST',
    `/api/v1/substitute-requests/${reqId}/claim`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(claimRes.status, 200);
  const appRes = await aClient.request(
    'POST',
    `/api/v1/admin/substitute-requests/${reqId}/approve`,
    { version: 2 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(appRes.status, 200);

  // Direct DB shrink of availA excluding 09:00-10:00 must succeed because substitute_teacher_id IS NOT NULL
  await ctx.fixtures.query(
    `UPDATE teacher_availabilities SET starts_at='2026-09-12T10:00:00Z', version=version+1 WHERE id=$1`,
    [availA.id],
  );
});

test('series preview enforces buffer, daily cap, external busy blocks, and scheduling mutations push notification.created via SSE', async () => {
  ctx.clock.instant = new Date('2026-09-01T00:00:00Z');
  const teacherSetup = await createActorWithPassword(['teacher']);
  const subTeacherSetup = await createActorWithPassword(['teacher']);
  const studentSetup = await createActorWithPassword(['student']);
  const adminClient = await ctx.client(admin);
  const teacherClient = await clientWithPassword(teacherSetup.actor.email, teacherSetup.password);
  const subTeacherClient = await clientWithPassword(
    subTeacherSetup.actor.email,
    subTeacherSetup.password,
  );
  const studentClient = await clientWithPassword(studentSetup.actor.email, studentSetup.password);

  const prof = objectBody((await teacherClient.request('GET', '/api/v1/teachers/me/profile')).body);
  await teacherClient.request('PATCH', '/api/v1/teachers/me/profile', {
    timezone: 'UTC',
    buffer_minutes: 15,
    max_lessons_per_day: 2,
    version: prof.version,
  });

  const enrollmentId = await createFundedEnrollment(
    studentSetup.actor.id,
    teacherSetup.actor.id,
    12,
  );
  const availDates = ['2026-09-07', '2026-09-14', '2026-09-21'];
  const avails: string[] = [];
  for (const d of availDates) {
    const a = await availability.create(teacherSetup.actor, {
      teacher_id: teacherSetup.actor.id,
      starts_at: `${d}T08:00:00Z`,
      ends_at: `${d}T16:00:00Z`,
    });
    avails.push(a.id);
  }

  // Fill 2 lessons on 2026-09-14 so max_lessons_per_day=2 triggers DAILY_LESSON_LIMIT_REACHED
  await booking.book(
    studentSetup.actor,
    {
      enrollment_id: enrollmentId,
      availability_id: avails[1] as string,
      starts_at: '2026-09-14T08:00:00Z',
    },
    randomUUID(),
  );
  await booking.book(
    studentSetup.actor,
    {
      enrollment_id: enrollmentId,
      availability_id: avails[1] as string,
      starts_at: '2026-09-14T13:00:00Z',
    },
    randomUUID(),
  );

  // Add external busy block on 2026-09-21 10:30-11:30Z
  await ctx.fixtures.query(
    `INSERT INTO teacher_external_busy_blocks(id, teacher_id, external_event_id, starts_at, ends_at)
     VALUES($1, $2, $3, '2026-09-21T10:30:00Z', '2026-09-21T11:30:00Z')`,
    [randomUUID(), teacherSetup.actor.id, `ext-${randomUUID()}`],
  );

  const preview = await series.preview(studentSetup.actor, {
    enrollment_id: enrollmentId,
    teacher_id: teacherSetup.actor.id,
    anchor_starts_at: '2026-09-07T10:00:00Z',
    weeks: 3,
  });
  assert.deepEqual(
    preview.slots.map((s) => ({ status: s.status, reason: s.conflict_reason })),
    [
      { status: 'available', reason: null },
      { status: 'conflict', reason: 'DAILY_LESSON_LIMIT_REACHED' },
      { status: 'conflict', reason: 'SLOT_CONFLICT' },
    ],
  );

  // SSE realtime verification across book -> reschedule -> cancel -> series book -> substitute claim/approve/reject
  const teacherCookie = await loginCookieHeader(teacherSetup.actor.email, teacherSetup.password);
  const studentCookie = await loginCookieHeader(studentSetup.actor.email, studentSetup.password);
  const subCookie = await loginCookieHeader(subTeacherSetup.actor.email, subTeacherSetup.password);

  const teacherStream = await openSseReader(teacherCookie);
  const studentStream = await openSseReader(studentCookie);
  const subStream = await openSseReader(subCookie);

  try {
    // 1. Book lesson -> teacher receives lesson.booked
    const bookRes = await studentClient.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: enrollmentId,
        availability_id: avails[0],
        starts_at: '2026-09-07T10:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(bookRes.status, 201);
    const lesson1Id = valueId(bookRes.body);
    const bookedEvt = await teacherStream.nextEvent(
      (e) =>
        e.event === 'notification.created' &&
        e.data.kind === 'lesson.booked' &&
        e.data.lesson_id === lesson1Id,
    );
    assert.equal(bookedEvt.data.kind, 'lesson.booked');

    // 2. Reschedule lesson -> teacher receives lesson.rescheduled
    const reschRes = await studentClient.request(
      'POST',
      `/api/v1/lessons/${lesson1Id}/reschedules`,
      {
        availability_id: avails[0],
        starts_at: '2026-09-07T12:00:00Z',
        reason: 'Move later',
        version: 1,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(reschRes.status, 201);
    const lesson2Id = valueId(reschRes.body);
    const reschEvt = await teacherStream.nextEvent(
      (e) =>
        e.event === 'notification.created' &&
        e.data.kind === 'lesson.rescheduled' &&
        e.data.lesson_id === lesson2Id,
    );
    assert.equal(reschEvt.data.kind, 'lesson.rescheduled');

    // 3. Cancel lesson -> teacher receives lesson.cancelled
    const cancelRes = await studentClient.request(
      'POST',
      `/api/v1/lessons/${lesson2Id}/cancellations`,
      { version: 1, reason: 'Cancelled', accept_late_charge: false },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(cancelRes.status, 200);
    const cancelEvt = await teacherStream.nextEvent(
      (e) =>
        e.event === 'notification.created' &&
        e.data.kind === 'lesson.cancelled' &&
        e.data.lesson_id === lesson2Id,
    );
    assert.equal(cancelEvt.data.kind, 'lesson.cancelled');

    // 4. Series book -> teacher receives lesson_series.booked & email_outbox populated
    const seriesAvail1 = await availability.create(teacherSetup.actor, {
      teacher_id: teacherSetup.actor.id,
      starts_at: '2026-09-08T09:00:00Z',
      ends_at: '2026-09-08T11:00:00Z',
    });
    const seriesAvail2 = await availability.create(teacherSetup.actor, {
      teacher_id: teacherSetup.actor.id,
      starts_at: '2026-09-15T09:00:00Z',
      ends_at: '2026-09-15T11:00:00Z',
    });
    const seriesRes = await studentClient.request(
      'POST',
      '/api/v1/lesson-series',
      {
        enrollment_id: enrollmentId,
        teacher_id: teacherSetup.actor.id,
        anchor_starts_at: '2026-09-08T09:00:00Z',
        weeks_requested: 2,
        items: [
          { week_index: 1, availability_id: seriesAvail1.id, starts_at: '2026-09-08T09:00:00Z' },
          { week_index: 2, availability_id: seriesAvail2.id, starts_at: '2026-09-15T09:00:00Z' },
        ],
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(seriesRes.status, 201);
    const seriesId = valueId(seriesRes.body);
    const seriesEvt = await teacherStream.nextEvent(
      (e) =>
        e.event === 'notification.created' &&
        e.data.kind === 'lesson_series.booked' &&
        e.data.series_id === seriesId,
    );
    assert.equal(seriesEvt.data.kind, 'lesson_series.booked');
    const notifRow = (
      await ctx.db.query<{ id: string }>(`SELECT id FROM notifications WHERE dedupe_key = $1`, [
        `series:${seriesId}:booked:${teacherSetup.actor.id}`,
      ])
    ).rows[0];
    assert.ok(notifRow?.id, 'Expected in-app notification row for teacher series booking');
    const outboxCount = (
      await ctx.db.query<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM email_outbox WHERE dedupe_key = $1`,
        [`email:series:${seriesId}:booked:${teacherSetup.actor.id}`],
      )
    ).rows[0]?.n;
    assert.equal(
      outboxCount,
      0,
      'Series booking must not enqueue duplicate email_outbox alongside dispatchLessonScheduledEmails',
    );

    // 5. Substitute claim -> requested teacher receives substitute.claimed; approve -> student, old teacher, sub teacher receive substitute.approved
    const seriesLessonId = (seriesRes.body as { lessons: Array<{ id: string }> }).lessons[0]
      ?.id as string;
    const subReq1 = await teacherClient.request(
      'POST',
      `/api/v1/lessons/${seriesLessonId}/substitute-requests`,
      { reason: 'Conflict' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(subReq1.status, 201);
    const subReq1Id = valueId(subReq1.body);
    const claimRes = await subTeacherClient.request(
      'POST',
      `/api/v1/substitute-requests/${subReq1Id}/claim`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(claimRes.status, 200);
    await teacherStream.nextEvent(
      (e) =>
        e.event === 'notification.created' &&
        e.data.kind === 'substitute.claimed' &&
        e.data.substitute_request_id === subReq1Id,
    );
    const appRes = await adminClient.request(
      'POST',
      `/api/v1/admin/substitute-requests/${subReq1Id}/approve`,
      { version: 2 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(appRes.status, 200);
    await Promise.all([
      studentStream.nextEvent(
        (e) => e.event === 'notification.created' && e.data.kind === 'substitute.approved',
      ),
      teacherStream.nextEvent(
        (e) => e.event === 'notification.created' && e.data.kind === 'substitute.approved',
      ),
      subStream.nextEvent(
        (e) => e.event === 'notification.created' && e.data.kind === 'substitute.approved',
      ),
    ]);

    // 6. Substitute reject -> requested teacher receives substitute.rejected
    const seriesLesson2Id = (seriesRes.body as { lessons: Array<{ id: string }> }).lessons[1]
      ?.id as string;
    const subReq2 = await teacherClient.request(
      'POST',
      `/api/v1/lessons/${seriesLesson2Id}/substitute-requests`,
      { reason: 'Conflict 2' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(subReq2.status, 201);
    const subReq2Id = valueId(subReq2.body);
    const rejRes = await adminClient.request(
      'POST',
      `/api/v1/admin/substitute-requests/${subReq2Id}/reject`,
      { version: 1, review_note: 'No sub needed' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(rejRes.status, 200);
    await teacherStream.nextEvent(
      (e) =>
        e.event === 'notification.created' &&
        e.data.kind === 'substitute.rejected' &&
        e.data.substitute_request_id === subReq2Id,
    );
  } finally {
    await teacherStream.close();
    await studentStream.close();
    await subStream.close();
  }
});
