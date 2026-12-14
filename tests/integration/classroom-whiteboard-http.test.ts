import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { objectBody, testApp, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp(process.env, {
    AI_EXECUTION_MODE: 'fixture',
  });
});

after(async () => {
  if (ctx) await ctx.close();
});

async function openSseReader(
  baseUrl: string,
  cookieHeader: string,
): Promise<{
  status: number;
  close: () => void;
  nextEvent: (
    predicate: (ev: { event: string; data: unknown }) => boolean,
    timeoutMs?: number,
  ) => Promise<{ event: string; data: unknown }>;
}> {
  const controller = new AbortController();
  const res = await fetch(`${baseUrl}/api/v1/realtime/stream`, {
    headers: { Cookie: cookieHeader },
    signal: controller.signal,
  });
  if (res.status !== 200 || !res.body) {
    return {
      status: res.status,
      close: () => controller.abort(),
      nextEvent: async () => {
        throw new Error(`SSE stream not open (status=${res.status})`);
      },
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const queue: Array<{ event: string; data: unknown }> = [];
  const waiters: Array<() => void> = [];

  const pump = (async () => {
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let sep = buffer.indexOf('\n\n');
        while (sep !== -1) {
          const frame = buffer.slice(0, sep);
          buffer = buffer.slice(sep + 2);
          let eventName = 'message';
          let dataText = '';
          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) eventName = line.slice(6).trim();
            if (line.startsWith('data:')) dataText += line.slice(5).trim();
          }
          if (dataText) {
            try {
              queue.push({ event: eventName, data: JSON.parse(dataText) as unknown });
            } catch {
              queue.push({ event: eventName, data: dataText });
            }
            for (const w of waiters.splice(0)) w();
          }
          sep = buffer.indexOf('\n\n');
        }
      }
    } catch {
      // Closed via abort
    }
  })();
  void pump;

  return {
    status: res.status,
    close: () => {
      controller.abort();
      void reader.cancel().catch(() => undefined);
    },
    nextEvent: async (predicate, timeoutMs = 4000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const idx = queue.findIndex(predicate);
        if (idx !== -1) {
          const [matched] = queue.splice(idx, 1);
          if (matched) return matched;
        }
        await new Promise<void>((resolve) => {
          const t = setTimeout(resolve, Math.min(150, Math.max(10, deadline - Date.now())));
          waiters.push(() => {
            clearTimeout(t);
            resolve();
          });
        });
      }
      throw new Error(`Timed out waiting for matching SSE event. Seen=${JSON.stringify(queue)}`);
    },
  };
}

async function loginCookie(email: string, password: string): Promise<string> {
  const cookies = new Map<string, string>();
  const csrfRes = await fetch(`${ctx.base}/api/v1/auth/csrf`, {
    headers: { Origin: ctx.config.env.APP_ORIGIN },
  });
  for (const c of csrfRes.headers.getSetCookie()) {
    const p = c.split(';')[0] ?? '';
    const at = p.indexOf('=');
    if (at > 0) cookies.set(p.slice(0, at), p.slice(at + 1));
  }
  const csrfBody = (await csrfRes.json()) as { csrf_token: string };
  const loginRes = await fetch(`${ctx.base}/api/v1/auth/sessions`, {
    method: 'POST',
    headers: {
      Origin: ctx.config.env.APP_ORIGIN,
      'Content-Type': 'application/json',
      'X-CSRF-Token': csrfBody.csrf_token,
      Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
    },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(loginRes.status, 201);
  for (const c of loginRes.headers.getSetCookie()) {
    const p = c.split(';')[0] ?? '';
    const at = p.indexOf('=');
    if (at > 0) cookies.set(p.slice(0, at), p.slice(at + 1));
  }
  return [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
}

async function setupLessonFixture() {
  ctx.clock.instant = new Date('2026-12-14T06:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const outsider = await ctx.actor('student');

  const adminC = await ctx.client(admin);
  const teacherC = await ctx.client(teacher);
  const studentC = await ctx.client(student);
  const outsiderC = await ctx.client(outsider);

  const suffix = randomUUID().slice(0, 8);
  const courseRes = await adminC.request('POST', '/api/v1/courses', {
    code: `WB-${suffix}`,
    title: 'Whiteboard 1-1 Test Course',
    package_units: 4,
    price_vnd: 1_200_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const courseId = valueId(courseRes.body);

  const enrRes = await adminC.request(
    'POST',
    '/api/v1/enrollments',
    { student_id: student.id, mentor_id: teacher.id, course_id: courseId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrRes.status, 201);
  const enrollmentId = valueId(enrRes.body);

  const payRes = await adminC.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1_200_000,
      credit_units: 4,
      method: 'cash',
      reference: `WB-PAY-${suffix}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const payId = valueId(payRes.body);
  assert.equal(
    (
      await adminC.request(
        'POST',
        `/api/v1/payment-records/${payId}/confirmations`,
        { version: 1, reason: 'Confirmed' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const startsAt = '2026-12-14T10:00:00.000Z';
  const endsAt = '2026-12-14T11:00:00.000Z';
  const availRes = await teacherC.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: startsAt,
    ends_at: endsAt,
  });
  assert.equal(availRes.status, 201);
  const availabilityId = valueId(availRes.body);

  const lessonRes = await studentC.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: enrollmentId, availability_id: availabilityId, starts_at: startsAt },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lessonRes.status, 201);
  const lessonId = valueId(lessonRes.body);

  const hasher = new PasswordHasher();
  const studentPwd = `WbStu-${randomUUID()}-aA1`;
  const teacherPwd = `WbTch-${randomUUID()}-aA1`;
  await ctx.fixtures.query('UPDATE users SET password_hash = $2 WHERE id = $1', [
    student.id,
    await hasher.hash(studentPwd),
  ]);
  await ctx.fixtures.query('UPDATE users SET password_hash = $2 WHERE id = $1', [
    teacher.id,
    await hasher.hash(teacherPwd),
  ]);

  const studentCookie = await loginCookie(student.email, studentPwd);
  const teacherCookie = await loginCookie(teacher.email, teacherPwd);

  return {
    admin,
    teacher,
    student,
    outsider,
    adminC,
    teacherC,
    studentC,
    outsiderC,
    enrollmentId,
    lessonId,
    studentCookie,
    teacherCookie,
  };
}

test('Classroom whiteboard HTTP E2E: RBAC, bounds validation, optimistic locking, post-completion archive lock, and live SSE broadcasts', async () => {
  const f = await setupLessonFixture();
  const studentSse = await openSseReader(ctx.base, f.studentCookie);
  const teacherSse = await openSseReader(ctx.base, f.teacherCookie);
  assert.equal(studentSse.status, 200);
  assert.equal(teacherSse.status, 200);

  try {
    // 1. Unauthenticated requests -> 401
    const unauthGet = await fetch(`${ctx.base}/api/v1/lessons/${f.lessonId}/classroom/whiteboard`);
    assert.equal(unauthGet.status, 401);

    // 2. Initial GET returns empty whiteboard for student, teacher, and admin
    for (const client of [f.studentC, f.teacherC, f.adminC]) {
      const res = await client.request('GET', `/api/v1/lessons/${f.lessonId}/classroom/whiteboard`);
      assert.equal(res.status, 200);
      assert.deepEqual(res.body, {
        lesson_id: f.lessonId,
        strokes: [],
        texts: [],
        version: 0,
        updated_by: null,
        updated_at: null,
      });
    }

    // 3. Outsider GET & PUT -> 404; Admin PUT -> 404 (not lesson participant)
    assert.equal(
      (await f.outsiderC.request('GET', `/api/v1/lessons/${f.lessonId}/classroom/whiteboard`))
        .status,
      404,
    );
    assert.equal(
      (
        await f.outsiderC.request('PUT', `/api/v1/lessons/${f.lessonId}/classroom/whiteboard`, {
          strokes: [],
          texts: [],
          version: 0,
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await f.adminC.request('PUT', `/api/v1/lessons/${f.lessonId}/classroom/whiteboard`, {
          strokes: [],
          texts: [],
          version: 0,
        })
      ).status,
      404,
    );

    // 4. Bounds validation -> 422 VALIDATION_FAILED
    const invalidPayloads = [
      {
        strokes: [
          {
            id: 'bad-coord',
            tool: 'pen',
            color: '#ea580c',
            width: 3,
            points: [{ x: 1.5, y: 0.5 }],
          },
        ],
        texts: [],
        version: 0,
      },
      {
        strokes: [
          {
            id: 'bad-color',
            tool: 'pen',
            color: 'orange',
            width: 3,
            points: [{ x: 0.2, y: 0.3 }],
          },
        ],
        texts: [],
        version: 0,
      },
      {
        strokes: [
          {
            id: 'bad-width',
            tool: 'pen',
            color: '#2563eb',
            width: 30,
            points: [{ x: 0.2, y: 0.3 }],
          },
        ],
        texts: [],
        version: 0,
      },
      {
        strokes: [],
        texts: [
          {
            id: 'bad-font',
            x: 0.2,
            y: 0.2,
            text: 'Too small',
            color: '#000000',
            font_size: 8,
          },
        ],
        version: 0,
      },
      {
        strokes: [],
        texts: [],
        version: -1,
      },
    ];
    for (const bad of invalidPayloads) {
      const res = await f.teacherC.request(
        'PUT',
        `/api/v1/lessons/${f.lessonId}/classroom/whiteboard`,
        bad,
      );
      assert.equal(res.status, 422, `Expected 422 for payload ${JSON.stringify(bad)}`);
      assert.equal(objectBody(res.body).code, 'VALIDATION_FAILED');
    }

    // 5. Teacher saves v1 -> persisted + SSE classroom.whiteboard sent to BOTH student and teacher
    const v1Stroke = {
      id: 'stroke-1',
      tool: 'arrow',
      color: '#ea580c',
      width: 4,
      points: [
        { x: 0.1, y: 0.2 },
        { x: 0.8, y: 0.6 },
      ],
    };
    const v1Text = {
      id: 'text-1',
      x: 0.25,
      y: 0.15,
      text: 'Subject + have/has + V3',
      color: '#2563eb',
      font_size: 20,
    };
    const put1 = await f.teacherC.request(
      'PUT',
      `/api/v1/lessons/${f.lessonId}/classroom/whiteboard`,
      {
        strokes: [v1Stroke],
        texts: [v1Text],
        version: 0,
      },
    );
    assert.equal(put1.status, 200, JSON.stringify(put1.body));
    const put1Body = objectBody(put1.body);
    assert.equal(put1Body.version, 1);
    assert.equal(put1Body.updated_by, f.teacher.id);

    const [stuWb1, tchWb1] = await Promise.all([
      studentSse.nextEvent(
        (ev) =>
          ev.event === 'classroom.whiteboard' &&
          (ev.data as { lesson_id?: string; version?: number }).lesson_id === f.lessonId &&
          (ev.data as { version?: number }).version === 1,
      ),
      teacherSse.nextEvent(
        (ev) =>
          ev.event === 'classroom.whiteboard' &&
          (ev.data as { lesson_id?: string; version?: number }).lesson_id === f.lessonId &&
          (ev.data as { version?: number }).version === 1,
      ),
    ]);
    assert.equal((stuWb1.data as { updated_by?: string }).updated_by, f.teacher.id);
    assert.equal((tchWb1.data as { updated_by?: string }).updated_by, f.teacher.id);

    // 6. Stale version -> 409 VERSION_CONFLICT
    const conflictRes = await f.studentC.request(
      'PUT',
      `/api/v1/lessons/${f.lessonId}/classroom/whiteboard`,
      { strokes: [], texts: [], version: 0 },
    );
    assert.equal(conflictRes.status, 409);
    assert.equal(objectBody(conflictRes.body).code, 'VERSION_CONFLICT');

    // 7. Student saves v2 with >64KB payload (verifies 512KB whiteboard body limit) -> 200 + SSE to both
    const largeStrokes = Array.from({ length: 45 }, (_, i) => ({
      id: `freehand-${i}`,
      tool: 'pen',
      color: '#16a34a',
      width: 2,
      points: Array.from({ length: 80 }, (__, j) => ({
        x: Number(((j / 80) * 0.9 + 0.05).toFixed(4)),
        y: Number((((i % 10) / 10) * 0.8 + 0.1).toFixed(4)),
      })),
    }));
    const v2Payload = {
      strokes: [v1Stroke, ...largeStrokes],
      texts: [v1Text],
      version: 1,
    };
    assert.ok(
      Buffer.byteLength(JSON.stringify(v2Payload), 'utf8') > 64 * 1024,
      'Test payload should exceed 64KB global JSON limit',
    );
    const put2 = await f.studentC.request(
      'PUT',
      `/api/v1/lessons/${f.lessonId}/classroom/whiteboard`,
      v2Payload,
    );
    assert.equal(put2.status, 200, JSON.stringify(put2.body));
    assert.equal(objectBody(put2.body).version, 2);
    assert.equal(objectBody(put2.body).updated_by, f.student.id);

    const [stuWb2, tchWb2] = await Promise.all([
      studentSse.nextEvent(
        (ev) =>
          ev.event === 'classroom.whiteboard' &&
          (ev.data as { lesson_id?: string; version?: number }).lesson_id === f.lessonId &&
          (ev.data as { version?: number }).version === 2,
      ),
      teacherSse.nextEvent(
        (ev) =>
          ev.event === 'classroom.whiteboard' &&
          (ev.data as { lesson_id?: string; version?: number }).lesson_id === f.lessonId &&
          (ev.data as { version?: number }).version === 2,
      ),
    ]);
    assert.equal((stuWb2.data as { truncated?: boolean }).truncated, true);
    assert.equal((tchWb2.data as { truncated?: boolean }).truncated, true);

    // 8. Live classroom SSE gap fixes: agenda, notes, assignment linked to lesson -> BOTH receive SSE
    ctx.clock.instant = new Date('2026-12-14T09:55:00.000Z');
    const agendaRes = await f.teacherC.request('PUT', `/api/v1/lessons/${f.lessonId}/agenda`, {
      focus_prompt: 'Live fluency drill',
      version: 0,
    });
    assert.equal(agendaRes.status, 200);
    await Promise.all([
      studentSse.nextEvent(
        (ev) =>
          ev.event === 'classroom.agenda' &&
          (ev.data as { lesson_id?: string }).lesson_id === f.lessonId,
      ),
      teacherSse.nextEvent(
        (ev) =>
          ev.event === 'classroom.agenda' &&
          (ev.data as { lesson_id?: string }).lesson_id === f.lessonId,
      ),
    ]);

    const notesRes = await f.teacherC.request('PUT', `/api/v1/lessons/${f.lessonId}/notes`, {
      summary: 'Great speaking confidence',
      strengths: 'Pronunciation clarity',
      improvements: 'Linking words',
      version: 0,
    });
    assert.equal(notesRes.status, 200);
    const [stuNotes, tchNotes] = await Promise.all([
      studentSse.nextEvent(
        (ev) =>
          ev.event === 'classroom.notes' &&
          (ev.data as { lesson_id?: string }).lesson_id === f.lessonId,
      ),
      teacherSse.nextEvent(
        (ev) =>
          ev.event === 'classroom.notes' &&
          (ev.data as { lesson_id?: string }).lesson_id === f.lessonId,
      ),
    ]);
    assert.equal((stuNotes.data as { has_notes?: boolean }).has_notes, true);
    assert.equal((tchNotes.data as { has_notes?: boolean }).has_notes, true);

    const assignRes = await f.teacherC.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      lesson_id: f.lessonId,
      title: 'In-class Shadowing Drill',
      instructions: 'Shadow the 2-minute audio clip and upload your answer.',
      due_at: '2026-12-18T10:00:00.000Z',
    });
    assert.equal(assignRes.status, 201, JSON.stringify(assignRes.body));
    const assignmentId = valueId(assignRes.body);
    const [stuAssign, tchAssign] = await Promise.all([
      studentSse.nextEvent(
        (ev) =>
          ev.event === 'classroom.assignment' &&
          (ev.data as { assignment_id?: string }).assignment_id === assignmentId,
      ),
      teacherSse.nextEvent(
        (ev) =>
          ev.event === 'classroom.assignment' &&
          (ev.data as { assignment_id?: string }).assignment_id === assignmentId,
      ),
    ]);
    assert.equal((stuAssign.data as { lesson_id?: string }).lesson_id, f.lessonId);
    assert.equal((stuAssign.data as { enrollment_id?: string }).enrollment_id, f.enrollmentId);
    assert.equal((stuAssign.data as { title?: string }).title, 'In-class Shadowing Drill');
    assert.equal((tchAssign.data as { assignment_id?: string }).assignment_id, assignmentId);

    // 9. Post-completion lock: PUT -> 409 INVALID_STATE, GET -> 200 persisted archive
    ctx.clock.instant = new Date('2026-12-14T11:05:00.000Z');
    const completeRes = await f.teacherC.request(
      'POST',
      `/api/v1/lessons/${f.lessonId}/completions`,
      {
        attendance: 'attended',
        summary: 'Completed whiteboard lesson',
        version: 1,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(completeRes.status, 200, JSON.stringify(completeRes.body));

    for (const participant of [f.teacherC, f.studentC]) {
      const lockedPut = await participant.request(
        'PUT',
        `/api/v1/lessons/${f.lessonId}/classroom/whiteboard`,
        { strokes: [], texts: [], version: 2 },
      );
      assert.equal(lockedPut.status, 409);
      assert.equal(objectBody(lockedPut.body).code, 'INVALID_STATE');
    }

    for (const reader of [f.studentC, f.teacherC, f.adminC]) {
      const archiveGet = await reader.request(
        'GET',
        `/api/v1/lessons/${f.lessonId}/classroom/whiteboard`,
      );
      assert.equal(archiveGet.status, 200);
      const body = objectBody(archiveGet.body);
      assert.equal(body.version, 2);
      assert.equal((body.strokes as unknown[]).length, 46);
      assert.equal((body.texts as unknown[]).length, 1);
    }
  } finally {
    studentSse.close();
    teacherSse.close();
  }
});
