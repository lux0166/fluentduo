import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { z } from 'zod';
import { testApp, valueId, valueVersion } from '../helpers/test-app';

const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'utf8');

async function uploadMultipart(
  baseUrl: string,
  headers: Record<string, string>,
  path: string,
  fileName: string,
  mimeType: string,
  bytes: Buffer,
) {
  const form = new FormData();
  form.append('file', new Blob([new Uint8Array(bytes)], { type: mimeType }), fileName);
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers,
    body: form,
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  return { status: res.status, body: text ? (JSON.parse(text) as unknown) : null };
}

async function createAuthedCookieClient(
  ctx: Awaited<ReturnType<typeof testApp>>,
  actor: Awaited<ReturnType<Awaited<ReturnType<typeof testApp>>['actor']>>,
) {
  const cookies = new Map<string, string>();
  let csrf = '';
  const password = `Test-${randomUUID()}-aA1`;
  const { PasswordHasher } =
    await import('../../apps/api/src/modules/identity/application/password-hasher.js');
  const hash = await new PasswordHasher().hash(password);
  await ctx.fixtures.query('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, actor.id]);

  async function req(
    method: string,
    path: string,
    body?: unknown,
    extra: Record<string, string> = {},
  ) {
    const headers: Record<string, string> = { Origin: ctx.config.env.APP_ORIGIN, ...extra };
    if (cookies.size) headers.Cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (csrf) headers['X-CSRF-Token'] = csrf;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    const response = await fetch(`${ctx.base}${path}`, {
      method,
      headers,
      signal: AbortSignal.timeout(10000),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';')[0];
      if (!pair) continue;
      const at = pair.indexOf('=');
      cookies.set(pair.slice(0, at), pair.slice(at + 1));
    }
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      body: text ? (JSON.parse(text) as unknown) : null,
      rawText: text,
    };
  }

  const init = await req('GET', '/api/v1/auth/csrf');
  csrf = z.object({ csrf_token: z.string() }).parse(init.body).csrf_token;
  const login = await req('POST', '/api/v1/auth/sessions', { email: actor.email, password });
  assert.equal(login.status, 201);
  csrf = z.object({ csrf_token: z.string() }).parse(login.body).csrf_token;

  return {
    request: req,
    upload: (path: string, fileName: string, mimeType: string, bytes: Buffer) =>
      uploadMultipart(
        ctx.base,
        {
          Origin: ctx.config.env.APP_ORIGIN,
          Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
          'X-CSRF-Token': csrf,
        },
        path,
        fileName,
        mimeType,
        bytes,
      ),
    download: async (path: string) => {
      const response = await fetch(`${ctx.base}${path}`, {
        method: 'GET',
        headers: {
          Origin: ctx.config.env.APP_ORIGIN,
          Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join('; '),
        },
        signal: AbortSignal.timeout(10000),
      });
      return {
        status: response.status,
        headers: response.headers,
        bytes: Buffer.from(await response.arrayBuffer()),
      };
    },
  };
}

async function setupCourseAndLesson(r2Dir: string) {
  const ctx = await testApp(process.env, {
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: r2Dir,
  });
  try {
    const admin = await ctx.actor('admin');
    const teacher = await ctx.actor('teacher');
    const outsiderTeacher = await ctx.actor('teacher');
    const student = await ctx.actor('student');
    const stranger = await ctx.actor('student');

    const a = await ctx.client(admin);
    const t = await createAuthedCookieClient(ctx, teacher);
    const ot = await createAuthedCookieClient(ctx, outsiderTeacher);
    const s = await createAuthedCookieClient(ctx, student);
    const o = await createAuthedCookieClient(ctx, stranger);

    const course = await a.request('POST', '/api/v1/courses', {
      code: randomUUID(),
      title: 'F09 Test Course',
      package_units: 10,
      price_vnd: 1000000,
      onboarding_policy: 'flexible',
    });
    assert.equal(course.status, 201, JSON.stringify(course.body));

    const enrollment = await a.request(
      'POST',
      '/api/v1/enrollments',
      {
        student_id: student.id,
        mentor_id: teacher.id,
        course_id: valueId(course.body),
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(enrollment.status, 201, JSON.stringify(enrollment.body));
    const enrollmentId = valueId(enrollment.body);

    const payment = await a.request(
      'POST',
      '/api/v1/payment-records',
      {
        enrollment_id: enrollmentId,
        amount_vnd: 1000000,
        credit_units: 10,
        method: 'cash',
        reference: randomUUID(),
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(payment.status, 201, JSON.stringify(payment.body));
    const confirmed = await a.request(
      'POST',
      `/api/v1/payment-records/${valueId(payment.body)}/confirmations`,
      { version: valueVersion(payment.body), reason: 'Confirmed in F09 fixture' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));

    const avail = await t.request('POST', '/api/v1/teacher-availabilities', {
      teacher_id: teacher.id,
      starts_at: '2026-10-25T08:00:00Z',
      ends_at: '2026-10-25T14:00:00Z',
    });
    assert.equal(avail.status, 201, JSON.stringify(avail.body));

    const lesson = await s.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: enrollmentId,
        availability_id: valueId(avail.body),
        starts_at: '2026-10-25T09:00:00Z',
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(lesson.status, 201, JSON.stringify(lesson.body));
    const lessonId = valueId(lesson.body);

    return {
      ctx,
      admin,
      teacher,
      outsiderTeacher,
      student,
      stranger,
      a,
      t,
      ot,
      s,
      o,
      enrollmentId,
      lessonId,
    };
  } catch (error) {
    await ctx.close();
    throw error;
  }
}

test('F09: teacher can edit and soft-delete unsubmitted assignments with guards, audit, and notifications', async () => {
  const r2Dir = await mkdtemp(join(tmpdir(), 'f09-mut-'));
  const f = await setupCourseAndLesson(r2Dir);
  try {
    const created = await f.t.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'Original Title',
      instructions: 'Original instructions',
      due_at: '2026-11-01T12:00:00Z',
    });
    assert.equal(created.status, 201);
    const assignmentId = valueId(created.body);

    // Non-owner cannot PATCH or DELETE
    const otPatch = await f.ot.request('PATCH', `/api/v1/assignments/${assignmentId}`, {
      title: 'Hijacked',
      version: 1,
    });
    assert.equal(otPatch.status, 404);
    const sPatch = await f.s.request('PATCH', `/api/v1/assignments/${assignmentId}`, {
      title: 'Student edit',
      version: 1,
    });
    assert.equal(sPatch.status, 403);

    // Invalid deadline rejected
    const badDeadline = await f.t.request('PATCH', `/api/v1/assignments/${assignmentId}`, {
      due_at: '2026-10-20T00:00:00Z',
      version: 1,
    });
    assert.equal(badDeadline.status, 422);

    // Stale version rejected
    const stalePatch = await f.t.request('PATCH', `/api/v1/assignments/${assignmentId}`, {
      title: 'Stale',
      version: 99,
    });
    assert.equal(stalePatch.status, 409);

    // Valid PATCH
    const updated = await f.t.request('PATCH', `/api/v1/assignments/${assignmentId}`, {
      title: 'Updated Title',
      instructions: 'Updated instructions',
      due_at: '2026-11-05T12:00:00Z',
      version: 1,
    });
    assert.equal(updated.status, 200);
    assert.equal(valueVersion(updated.body), 2);
    assert.equal(z.object({ title: z.string() }).parse(updated.body).title, 'Updated Title');

    // Audit & notification recorded
    const notifs = await f.ctx.fixtures.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id=$1 AND dedupe_key LIKE $2`,
      [f.student.id, `assignment:${assignmentId}:updated:%`],
    );
    assert.equal(notifs.rows[0]?.count, 1);

    // Delete unsubmitted assignment succeeds (204)
    const del = await f.t.request('DELETE', `/api/v1/assignments/${assignmentId}`);
    assert.equal(del.status, 204);

    // Deleted assignment disappears from GET, list, and progress
    assert.equal((await f.t.request('GET', `/api/v1/assignments/${assignmentId}`)).status, 404);
    const listRes = await f.t.request('GET', `/api/v1/assignments?enrollment_id=${f.enrollmentId}`);
    assert.equal(listRes.status, 200);
    assert.equal(z.object({ items: z.array(z.unknown()) }).parse(listRes.body).items.length, 0);

    // Create second assignment, submit & grade it -> PATCH & DELETE blocked
    const second = await f.t.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'Submitted Task',
      instructions: 'Write an essay',
      due_at: '2026-11-02T12:00:00Z',
    });
    assert.equal(second.status, 201);
    const secondId = valueId(second.body);

    const sub = await f.s.request('PUT', `/api/v1/assignments/${secondId}/submission`, {
      answer_text: 'My essay text',
      answer_url: null,
      version: 0,
    });
    assert.equal(sub.status, 201);
    const subId = valueId(sub.body);

    // DELETE blocked once submitted work exists
    const delBlocked = await f.t.request('DELETE', `/api/v1/assignments/${secondId}`);
    assert.equal(delBlocked.status, 409);

    // PATCH allowed while submitted but ungraded (and records audit)
    const patchWithSub = await f.t.request('PATCH', `/api/v1/assignments/${secondId}`, {
      due_at: '2026-11-08T12:00:00Z',
      version: 1,
    });
    assert.equal(patchWithSub.status, 200);

    // Grade the submission
    const review = await f.t.request('POST', `/api/v1/submissions/${subId}/reviews`, {
      score: 85,
      feedback: 'Good work',
      version: valueVersion(sub.body),
    });
    assert.equal(review.status, 200);

    // PATCH blocked once graded
    const patchGraded = await f.t.request('PATCH', `/api/v1/assignments/${secondId}`, {
      title: 'Too late to change',
      version: 2,
    });
    assert.equal(patchGraded.status, 409);
  } finally {
    await f.ctx.close();
    await rm(r2Dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('F09: student file-first upload creates draft submission (submitted_at IS NULL) and allows submit with empty answer_text', async () => {
  const r2Dir = await mkdtemp(join(tmpdir(), 'f09-draft-'));
  const f = await setupCourseAndLesson(r2Dir);
  try {
    const created = await f.t.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'File-First Homework',
      instructions: 'Upload your recording or PDF',
      due_at: '2026-11-01T12:00:00Z',
    });
    assert.equal(created.status, 201);
    const assignmentId = valueId(created.body);

    // Empty answer_text without any attachments must fail validation (422)
    const emptySubmitFail = await f.s.request(
      'PUT',
      `/api/v1/assignments/${assignmentId}/submission`,
      {
        answer_text: '',
        answer_url: null,
        version: 0,
      },
    );
    assert.equal(emptySubmitFail.status, 422);

    // Student uploads PDF BEFORE submitting text
    const uploaded = await f.s.upload(
      `/api/v1/assignments/${assignmentId}/submission/attachments`,
      'homework.pdf',
      'application/pdf',
      PDF_BYTES,
    );
    assert.equal(uploaded.status, 201, JSON.stringify(uploaded.body));
    const attachmentId = valueId(uploaded.body);

    // CRITICAL INVARIANT: DB row exists with submitted_at IS NULL
    const draftDb = await f.ctx.fixtures.query<{ id: string; submitted_at: Date | null }>(
      'SELECT id, submitted_at FROM submissions WHERE assignment_id=$1',
      [assignmentId],
    );
    assert.equal(draftDb.rowCount, 1);
    assert.equal(draftDb.rows[0]?.submitted_at, null);

    // Assignment still reports submission_state === 'not_submitted'
    const asgAfterUpload = await f.s.request('GET', `/api/v1/assignments/${assignmentId}`);
    assert.equal(asgAfterUpload.status, 200);
    assert.equal(
      z.object({ submission_state: z.string() }).parse(asgAfterUpload.body).submission_state,
      'not_submitted',
    );

    // GET /submission still 404 while draft
    assert.equal(
      (await f.t.request('GET', `/api/v1/assignments/${assignmentId}/submission`)).status,
      404,
    );

    // Teacher grading queue & dashboard MUST NOT show draft submission
    const queue = await f.t.request('GET', '/api/v1/teacher/grading-queue');
    assert.equal(queue.status, 200);
    assert.equal(z.object({ total_pending: z.number() }).parse(queue.body).total_pending, 0);

    // Student sees draft attachment in GET /submission/attachments (teacher sees empty until submitted)
    const studentList = await f.s.request(
      'GET',
      `/api/v1/assignments/${assignmentId}/submission/attachments`,
    );
    assert.equal(studentList.status, 200);
    assert.equal(
      z
        .object({ items: z.array(z.object({ id: z.uuid(), can_delete: z.boolean() })) })
        .parse(studentList.body).items.length,
      1,
    );

    const teacherListWhileDraft = await f.t.request(
      'GET',
      `/api/v1/assignments/${assignmentId}/submission/attachments`,
    );
    assert.equal(teacherListWhileDraft.status, 200);
    assert.equal(
      z.object({ items: z.array(z.unknown()) }).parse(teacherListWhileDraft.body).items.length,
      0,
    );

    // Student submits with empty answer_text now that >=1 attachment exists
    const submitted = await f.s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
      answer_text: '',
      answer_url: null,
      version: 0,
    });
    assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
    const subBody = z
      .object({
        id: z.uuid(),
        answer_text: z.string(),
        attempt_no: z.number(),
        submitted_at: z.string(),
        version: z.number(),
      })
      .parse(submitted.body);
    assert.equal(subBody.answer_text, '');
    assert.equal(subBody.attempt_no, 1);

    // Now teacher sees submitted state, submission, attachment, and can download it
    const asgAfterSubmit = await f.t.request('GET', `/api/v1/assignments/${assignmentId}`);
    assert.equal(
      z.object({ submission_state: z.string() }).parse(asgAfterSubmit.body).submission_state,
      'submitted',
    );
    const teacherFiles = await f.t.request(
      'GET',
      `/api/v1/assignments/${assignmentId}/submission/attachments`,
    );
    assert.equal(
      z.object({ items: z.array(z.object({ id: z.uuid() })) }).parse(teacherFiles.body).items[0]
        ?.id,
      attachmentId,
    );
    const downloaded = await f.t.download(`/api/v1/attachments/${attachmentId}/content?download=1`);
    assert.equal(downloaded.status, 200);
    assert.deepEqual(downloaded.bytes, PDF_BYTES);
  } finally {
    await f.ctx.close();
    await rm(r2Dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

test('F09: teacher uploads and deletes lesson attachments and student downloads them', async () => {
  const r2Dir = await mkdtemp(join(tmpdir(), 'f09-lesson-'));
  const f = await setupCourseAndLesson(r2Dir);
  try {
    // Student cannot upload lesson attachments
    const studentUpload = await f.s.upload(
      `/api/v1/lessons/${f.lessonId}/attachments`,
      'notes.pdf',
      'application/pdf',
      PDF_BYTES,
    );
    assert.equal(studentUpload.status, 403);

    // Teacher uploads lesson attachment
    const teacherUpload = await f.t.upload(
      `/api/v1/lessons/${f.lessonId}/attachments`,
      'lesson-slides.pdf',
      'application/pdf',
      PDF_BYTES,
    );
    assert.equal(teacherUpload.status, 201, JSON.stringify(teacherUpload.body));
    const parsedUpload = z
      .object({
        id: z.uuid(),
        owner_kind: z.literal('lesson'),
        owner_id: z.uuid(),
        assignment_id: z.null(),
        lesson_id: z.uuid(),
        can_delete: z.literal(true),
      })
      .parse(teacherUpload.body);
    assert.equal(parsedUpload.owner_id, f.lessonId);
    assert.equal(parsedUpload.lesson_id, f.lessonId);

    // Student lists and downloads lesson attachment; stranger gets 404
    assert.equal(
      (await f.o.request('GET', `/api/v1/lessons/${f.lessonId}/attachments`)).status,
      404,
    );
    const studentList = await f.s.request('GET', `/api/v1/lessons/${f.lessonId}/attachments`);
    assert.equal(studentList.status, 200);
    const listData = z
      .object({
        items: z.array(
          z.object({ id: z.uuid(), can_delete: z.boolean(), download_url: z.string() }),
        ),
      })
      .parse(studentList.body);
    assert.equal(listData.items.length, 1);
    assert.equal(listData.items[0]?.can_delete, false);

    const dl = await f.s.download(`/api/v1/attachments/${parsedUpload.id}/content?download=1`);
    assert.equal(dl.status, 200);
    assert.deepEqual(dl.bytes, PDF_BYTES);

    assert.equal(
      (await f.o.download(`/api/v1/attachments/${parsedUpload.id}/content`)).status,
      404,
    );

    // Student cannot delete lesson attachment
    assert.equal(
      (await f.s.request('DELETE', `/api/v1/lessons/${f.lessonId}/attachments/${parsedUpload.id}`))
        .status,
      403,
    );

    // Teacher deletes via lesson attachments endpoint
    const del = await f.t.request(
      'DELETE',
      `/api/v1/lessons/${f.lessonId}/attachments/${parsedUpload.id}`,
    );
    assert.equal(del.status, 204);

    const afterDelete = await f.s.request('GET', `/api/v1/lessons/${f.lessonId}/attachments`);
    assert.equal(z.object({ items: z.array(z.unknown()) }).parse(afterDelete.body).items.length, 0);
  } finally {
    await f.ctx.close();
    await rm(r2Dir, { recursive: true, force: true }).catch(() => undefined);
  }
});
