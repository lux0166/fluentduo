import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import { objectBody, testApp, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
let r2Dir = '';

before(async () => {
  r2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-sprint2-r2-'));
  ctx = await testApp(process.env, {
    AI_EXECUTION_MODE: 'fixture',
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: r2Dir,
  });
});

after(async () => {
  if (ctx) await ctx.close();
  if (r2Dir) await rm(r2Dir, { recursive: true, force: true });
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

async function createListedEnrollmentAndLesson() {
  ctx.clock.instant = new Date('2026-12-09T06:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const outsider = await ctx.actor('student');

  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET is_listed_publicly = TRUE, profile_review_status = 'approved'
     WHERE user_id = $1`,
    [teacher.id],
  );
  await ctx.fixtures.query(`UPDATE users SET display_name = 'Nguyễn Văn Học' WHERE id = $1`, [
    student.id,
  ]);

  const adminC = await ctx.client(admin);
  const teacherC = await ctx.client(teacher);
  const studentC = await ctx.client(student);
  const outsiderC = await ctx.client(outsider);

  const suffix = randomUUID().slice(0, 8);
  const courseRes = await adminC.request('POST', '/api/v1/courses', {
    code: `S2-${suffix}`,
    title: 'Sprint 2 1-on-1 Course',
    package_units: 6,
    price_vnd: 1_800_000,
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
      amount_vnd: 1_800_000,
      credit_units: 6,
      method: 'cash',
      reference: `S2-PAY-${suffix}`,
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
        { version: 1, reason: 'ok' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const startsAt = '2026-12-09T10:00:00.000Z';
  const endsAt = '2026-12-09T11:00:00.000Z';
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

  return {
    admin,
    teacher,
    student,
    outsider,
    adminC,
    teacherC,
    studentC,
    outsiderC,
    courseId,
    enrollmentId,
    lessonId,
  };
}

test('Sprint 2 E2E: /health + aligned Helmet headers + SSE per-user cap (max 5)', async () => {
  const healthRes = await fetch(`${ctx.base}/health`);
  assert.equal(healthRes.status, 200);
  assert.deepEqual(await healthRes.json(), { status: 'ok' });
  assert.equal(healthRes.headers.get('x-frame-options'), 'DENY');
  assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');

  // Test SSE per-user connection cap of 5
  const user = await ctx.actor('student');
  const pwd = `SseCap-${randomUUID()}-aA1`;
  await ctx.fixtures.query('UPDATE users SET password_hash = $2 WHERE id = $1', [
    user.id,
    await new PasswordHasher().hash(pwd),
  ]);
  const cookie = await loginCookie(user.email, pwd);

  const streams: Array<Awaited<ReturnType<typeof openSseReader>>> = [];
  try {
    for (let i = 0; i < 5; i += 1) {
      const s = await openSseReader(ctx.base, cookie);
      assert.equal(s.status, 200, `Stream ${i + 1} should succeed`);
      streams.push(s);
    }
    const sixth = await openSseReader(ctx.base, cookie);
    assert.equal(sixth.status, 429, '6th concurrent SSE stream must return 429');
    sixth.close();
  } finally {
    for (const s of streams) s.close();
  }
});

test('Sprint 2 E2E: Native WebRTC P2P Classroom token, SSE signaling, presence attendance duration, scratchpad, and Range recording streaming', async () => {
  const f = await createListedEnrollmentAndLesson();

  // Open SSE stream for student
  const studentPwd = `Room-${randomUUID()}-aA1`;
  await ctx.fixtures.query('UPDATE users SET password_hash = $2 WHERE id = $1', [
    f.student.id,
    await new PasswordHasher().hash(studentPwd),
  ]);
  const studentCookie = await loginCookie(f.student.email, studentPwd);
  const studentSse = await openSseReader(ctx.base, studentCookie);
  assert.equal(studentSse.status, 200);

  try {
    ctx.clock.instant = new Date('2026-12-09T09:50:00.000Z');

    // Token returns webrtc_p2p with Google STUN ICE servers
    const tokRes = await f.studentC.request(
      'POST',
      `/api/v1/lessons/${f.lessonId}/classroom/token`,
    );
    assert.equal(tokRes.status, 200, JSON.stringify(tokRes.body));
    const tok = objectBody(tokRes.body);
    assert.equal(tok.mode, 'webrtc_p2p');
    assert.equal(tok.participant_role, 'student');
    assert.ok(Array.isArray(tok.ice_servers) && tok.ice_servers.length >= 1);
    assert.equal(tok.room_url, null);

    // Outsider blocked on signal, presence, and scratchpad
    assert.equal(
      (
        await f.outsiderC.request('POST', `/api/v1/lessons/${f.lessonId}/classroom/signal`, {
          kind: 'offer',
          payload: { sdp: 'v=0' },
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await f.outsiderC.request('POST', `/api/v1/lessons/${f.lessonId}/classroom/presence`, {
          action: 'join',
        })
      ).status,
      404,
    );
    assert.equal(
      (await f.outsiderC.request('GET', `/api/v1/lessons/${f.lessonId}/classroom/scratchpad`))
        .status,
      404,
    );

    // Teacher sends offer -> Student receives classroom.signal via SSE
    const sigRes = await f.teacherC.request(
      'POST',
      `/api/v1/lessons/${f.lessonId}/classroom/signal`,
      { kind: 'offer', payload: { type: 'offer', sdp: 'v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111' } },
    );
    assert.equal(sigRes.status, 200, JSON.stringify(sigRes.body));
    const sigEv = await studentSse.nextEvent((ev) => ev.event === 'classroom.signal');
    assert.equal((sigEv.data as { kind: string }).kind, 'offer');

    // Teacher records join -> heartbeat (+10m) -> leave (+15m total = 900s)
    ctx.clock.instant = new Date('2026-12-09T10:00:00.000Z');
    assert.equal(
      (
        await f.teacherC.request('POST', `/api/v1/lessons/${f.lessonId}/classroom/presence`, {
          action: 'join',
          media: { audio: true, video: true },
        })
      ).status,
      200,
    );
    const peerEv = await studentSse.nextEvent((ev) => ev.event === 'classroom.peer');
    assert.equal((peerEv.data as { action: string }).action, 'join');

    ctx.clock.instant = new Date('2026-12-09T10:10:00.000Z');
    assert.equal(
      (
        await f.teacherC.request('POST', `/api/v1/lessons/${f.lessonId}/classroom/presence`, {
          action: 'heartbeat',
        })
      ).status,
      200,
    );

    ctx.clock.instant = new Date('2026-12-09T10:15:00.000Z');
    assert.equal(
      (
        await f.teacherC.request('POST', `/api/v1/lessons/${f.lessonId}/classroom/presence`, {
          action: 'leave',
        })
      ).status,
      200,
    );

    const attLogRes = await f.studentC.request(
      'GET',
      `/api/v1/lessons/${f.lessonId}/attendance-log`,
    );
    assert.equal(attLogRes.status, 200);
    const attLog = attLogRes.body as {
      summary: { teacher: { total_present_seconds: number } };
    };
    assert.equal(attLog.summary.teacher.total_present_seconds, 900);

    // Scratchpad save -> Student receives classroom.scratchpad via SSE + persists
    const padRes = await f.teacherC.request(
      'PUT',
      `/api/v1/lessons/${f.lessonId}/classroom/scratchpad`,
      {
        shared_notes: 'Focus on linking words: however, moreover.',
        vocab_items: [
          { term: 'moreover', meaning: 'hơn nữa', example: 'Moreover, it saves time.' },
        ],
        version: 0,
      },
    );
    assert.equal(padRes.status, 200, JSON.stringify(padRes.body));
    assert.equal(objectBody(padRes.body).version, 1);
    const padEv = await studentSse.nextEvent((ev) => ev.event === 'classroom.scratchpad');
    assert.equal((padEv.data as { version: number }).version, 1);

    // Teacher updates agenda & notes & uploads lesson attachment -> Student receives live notification.created SSE + deep-link action_url
    const agendaRes = await f.teacherC.request('PUT', `/api/v1/lessons/${f.lessonId}/agenda`, {
      focus_prompt: 'Speaking fluency drill',
      version: 0,
    });
    assert.equal(agendaRes.status, 200);
    const agendaNotifEv = await studentSse.nextEvent(
      (ev) =>
        ev.event === 'notification.created' &&
        String((ev.data as { title?: string }).title ?? '').includes('Nội dung buổi học'),
    );
    assert.equal(
      (agendaNotifEv.data as { action_url?: string }).action_url,
      `/student/lich-hoc/${f.lessonId}`,
    );

    // Recording HTTP Range 206 + 416
    const r2 = ctx.app.get(R2StorageService);
    const recStored = await r2.putObject({
      relativeKey: `recordings/${f.lessonId}.webm`,
      body: Buffer.from('0123456789ABCDEFGH', 'ascii'),
      contentType: 'video/webm',
    });
    await ctx.fixtures.query(
      `UPDATE lesson_classroom_sessions
       SET recording_status = 'ready', recording_r2_key = $2, duration_seconds = 900
       WHERE lesson_id = $1`,
      [f.lessonId, recStored.key],
    );

    const rec206 = await f.studentC.rawRequest(
      'GET',
      `/api/v1/lessons/${f.lessonId}/recording/content`,
      { Range: 'bytes=0-7' },
    );
    assert.equal(rec206.status, 206);
    assert.equal(rec206.headers.get('accept-ranges'), 'bytes');
    assert.equal(rec206.headers.get('content-range'), 'bytes 0-7/18');
    assert.equal(rec206.bytes.toString('ascii'), '01234567');

    const rec416 = await f.studentC.rawRequest(
      'GET',
      `/api/v1/lessons/${f.lessonId}/recording/content`,
      { Range: 'bytes=999-1000' },
    );
    assert.equal(rec416.status, 416);
  } finally {
    studentSse.close();
  }
});

test('Sprint 2 E2E: Chat attachments upload + FK validation, 15m email debounce, unread-count, closed-enrollment block, ratings sync + public reviews, clone attachments, and graded attachment lock', async () => {
  const f = await createListedEnrollmentAndLesson();

  // 1. Chat thread + invalid attachment_id -> 422
  const threadsRes = await f.studentC.request('GET', '/api/v1/chat/threads');
  assert.equal(threadsRes.status, 200);
  const firstThread = (threadsRes.body as { items: Array<{ id: string }> }).items[0];
  assert.ok(firstThread);
  const threadId = firstThread.id;

  const badAttMsg = await f.studentC.request(
    'POST',
    `/api/v1/chat/threads/${threadId}/messages`,
    { body: 'bad uuid', attachment_id: '00000000-0000-4000-8000-000000000001' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(badAttMsg.status, 422);

  // 2. Upload real chat attachment -> attach to message -> Range 206 download works & outsider gets 404
  const form = new FormData();
  form.append(
    'file',
    new Blob(['Hello Chat Attachment Bytes 0123456789'], { type: 'text/plain' }),
    'chat.txt',
  );
  const uploadRes = await f.studentC.request(
    'POST',
    `/api/v1/chat/threads/${threadId}/attachments`,
    form,
  );
  assert.equal(uploadRes.status, 201, JSON.stringify(uploadRes.body));
  const chatAttachmentId = valueId(uploadRes.body);

  ctx.clock.instant = new Date('2026-12-09T10:00:00.000Z');
  const msg1 = await f.studentC.request(
    'POST',
    `/api/v1/chat/threads/${threadId}/messages`,
    { body: 'Gửi thầy file ạ', attachment_id: chatAttachmentId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(msg1.status, 201);

  // Range 206 on attachment content + outsider 404
  const rangeRes = await f.teacherC.rawRequest(
    'GET',
    `/api/v1/attachments/${chatAttachmentId}/content`,
    { Range: 'bytes=0-4' },
  );
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get('accept-ranges'), 'bytes');
  assert.equal(rangeRes.bytes.toString('ascii'), 'Hello');

  const outsiderDl = await f.outsiderC.rawRequest(
    'GET',
    `/api/v1/attachments/${chatAttachmentId}/content`,
  );
  assert.equal(outsiderDl.status, 404);

  // 3. Chat email debounce: 2nd message 2 min later MUST NOT enqueue a 2nd email
  ctx.clock.instant = new Date('2026-12-09T10:02:00.000Z');
  const msg2 = await f.studentC.request(
    'POST',
    `/api/v1/chat/threads/${threadId}/messages`,
    { body: 'Tin nhắn nối tiếp sau 2 phút' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(msg2.status, 201);

  const chatEmails = await ctx.fixtures.query<{ id: string }>(
    `SELECT id FROM email_outbox WHERE user_id = $1 AND template_key = 'chat.message_received'`,
    [f.teacher.id],
  );
  assert.equal(chatEmails.rowCount, 1, '2 rapid chat messages must produce only 1 debounced email');

  // 4. Unread count badge endpoint
  const unreadBefore = await f.teacherC.request('GET', '/api/v1/chat/unread-count');
  assert.equal(unreadBefore.status, 200);
  assert.equal(objectBody(unreadBefore.body).unread_chat_count, 2);

  await f.teacherC.request('POST', `/api/v1/chat/threads/${threadId}/reads`);
  const unreadAfter = await f.teacherC.request('GET', '/api/v1/chat/unread-count');
  assert.equal(objectBody(unreadAfter.body).unread_chat_count, 0);

  // 5. Complete lesson -> submit public feedback -> teacher_profiles.avg_rating synced + public reviews API
  ctx.clock.instant = new Date('2026-12-09T11:05:00.000Z');
  const compRes = await f.teacherC.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/completions`,
    { attendance: 'attended', summary: 'Completed lesson', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(compRes.status, 200, JSON.stringify(compRes.body));

  const fbRes = await f.studentC.request('POST', `/api/v1/lessons/${f.lessonId}/feedback`, {
    satisfaction: 5,
    content_fit: 5,
    comment: 'Thầy sửa phát âm rất kỹ và dễ hiểu!',
    is_public: true,
  });
  assert.equal(fbRes.status, 201, JSON.stringify(fbRes.body));

  const publicTeacherRes = await fetch(`${ctx.base}/api/v1/public/teachers/${f.teacher.id}`);
  assert.equal(publicTeacherRes.status, 200);
  const publicTeacher = (await publicTeacherRes.json()) as {
    avg_rating: number | null;
    review_count: number;
  };
  assert.equal(publicTeacher.avg_rating, 5);
  assert.equal(publicTeacher.review_count, 1);

  const reviewsRes = await fetch(`${ctx.base}/api/v1/public/teachers/${f.teacher.id}/reviews`);
  assert.equal(reviewsRes.status, 200);
  const reviewsBody = (await reviewsRes.json()) as {
    avg_rating: number | null;
    review_count: number;
    items: Array<{ reviewer_name: string; satisfaction: number; comment: string }>;
  };
  assert.equal(reviewsBody.avg_rating, 5);
  assert.equal(reviewsBody.review_count, 1);
  assert.equal(reviewsBody.items.length, 1);
  assert.equal(reviewsBody.items[0]?.reviewer_name, 'Học N.');
  assert.equal(reviewsBody.items[0]?.comment, 'Thầy sửa phát âm rất kỹ và dễ hiểu!');

  // 6. Teaching resource attachment -> cloneToAssignment copies attachment -> grade submission -> lock assignment attachments (409)
  const resCreate = await f.teacherC.request('POST', '/api/v1/teaching-resources', {
    visibility: 'private',
    kind: 'assignment_template',
    title: 'Template with PDF',
    content_json: { instructions: 'Read the attached sheet.' },
  });
  assert.equal(resCreate.status, 201, JSON.stringify(resCreate.body));
  const resourceId = valueId(resCreate.body);

  const resForm = new FormData();
  resForm.append(
    'file',
    new Blob(['Template handout text'], { type: 'text/plain' }),
    'handout.txt',
  );
  const resAttUpload = await f.teacherC.request(
    'POST',
    `/api/v1/teaching-resources/${resourceId}/attachments`,
    resForm,
  );
  assert.equal(resAttUpload.status, 201, JSON.stringify(resAttUpload.body));

  const cloneRes = await f.teacherC.request(
    'POST',
    `/api/v1/assignments/from-template/${resourceId}`,
    {
      enrollment_id: f.enrollmentId,
      due_at: '2026-12-20T10:00:00.000Z',
    },
  );
  assert.equal(cloneRes.status, 201, JSON.stringify(cloneRes.body));
  const clonedAssignmentId = valueId(cloneRes.body);

  const clonedAttList = await f.teacherC.request(
    'GET',
    `/api/v1/assignments/${clonedAssignmentId}/attachments`,
  );
  assert.equal(clonedAttList.status, 200);
  const clonedItems = (clonedAttList.body as { items: Array<{ id: string; file_name: string }> })
    .items;
  assert.equal(clonedItems.length, 1);
  const firstCloned = clonedItems[0];
  assert.ok(firstCloned);
  assert.equal(firstCloned.file_name, 'handout.txt');
  const clonedAttId = firstCloned.id;

  // Submit and grade -> lock adding & deleting assignment attachments
  const subRes = await f.studentC.request(
    'PUT',
    `/api/v1/assignments/${clonedAssignmentId}/submission`,
    { answer_text: 'My completed homework submission.', version: 0 },
  );
  assert.ok(subRes.status === 200 || subRes.status === 201, JSON.stringify(subRes.body));
  const submissionId = valueId(subRes.body);

  const reviewRes = await f.teacherC.request(
    'POST',
    `/api/v1/submissions/${submissionId}/reviews`,
    { score: 90, feedback: 'Great work!', version: 1 },
  );
  assert.equal(reviewRes.status, 200, JSON.stringify(reviewRes.body));

  const delGradedAtt = await f.teacherC.request('DELETE', `/api/v1/attachments/${clonedAttId}`);
  assert.equal(delGradedAtt.status, 409);
  assert.equal(objectBody(delGradedAtt.body).code, 'ASSIGNMENT_ALREADY_GRADED');

  const extraForm = new FormData();
  extraForm.append('file', new Blob(['Extra'], { type: 'text/plain' }), 'extra.txt');
  const addGradedAtt = await f.teacherC.request(
    'POST',
    `/api/v1/assignments/${clonedAssignmentId}/attachments`,
    extraForm,
  );
  assert.equal(addGradedAtt.status, 409);
  assert.equal(objectBody(addGradedAtt.body).code, 'ASSIGNMENT_ALREADY_GRADED');

  // 7. Close enrollment -> chat message blocked with 409 ENROLLMENT_CLOSED
  await ctx.fixtures.query(`UPDATE enrollments SET status = 'closed' WHERE id = $1`, [
    f.enrollmentId,
  ]);
  const closedMsg = await f.studentC.request(
    'POST',
    `/api/v1/chat/threads/${threadId}/messages`,
    { body: 'Should be blocked' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(closedMsg.status, 409);
  assert.equal(objectBody(closedMsg.body).code, 'ENROLLMENT_CLOSED');
});
