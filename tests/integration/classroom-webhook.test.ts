import { strict as assert } from 'node:assert';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { SANDBOX_CLASSROOM_WEBHOOK_SECRET } from '../../apps/api/src/shared/config/app-config';
import { signHmacSha256Hex } from '../../apps/api/src/modules/scheduling/classroom-provider';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import { testApp, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
let r2Dir = '';

before(async () => {
  r2Dir = await mkdtemp(join(tmpdir(), 'fluentduo-classroom-r2-'));
  ctx = await testApp(process.env, {
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: r2Dir,
    CLASSROOM_EXECUTION_MODE: 'fixture',
    CLASSROOM_PROVIDER: 'livekit',
  });
});

after(async () => {
  if (ctx) await ctx.close();
  if (r2Dir) await rm(r2Dir, { recursive: true, force: true });
});

async function setupLessonFixture() {
  ctx.clock.instant = new Date('2026-10-25T05:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const outsider = await ctx.actor('student');
  const adminClient = await ctx.client(admin);
  const teacherClient = await ctx.client(teacher);
  const studentClient = await ctx.client(student);
  const outsiderClient = await ctx.client(outsider);

  const suffix = randomUUID().slice(0, 8);
  const courseRes = await adminClient.request('POST', '/api/v1/courses', {
    code: `CLS-${suffix}`,
    title: 'Classroom 1-1 Test Course',
    package_units: 4,
    price_vnd: 1_200_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201);
  const courseId = valueId(courseRes.body);

  const enrollRes = await adminClient.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: teacher.id,
      course_id: courseId,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollRes.status, 201);
  const enrollmentId = valueId(enrollRes.body);

  const payRes = await adminClient.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1_200_000,
      credit_units: 4,
      method: 'cash',
      reference: `CLS-PAY-${suffix}`,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(payRes.status, 201);
  const payId = valueId(payRes.body);
  assert.equal(
    (
      await adminClient.request(
        'POST',
        `/api/v1/payment-records/${payId}/confirmations`,
        { version: 1, reason: 'Confirmed' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const startsAt = '2026-10-25T10:00:00.000Z';
  const endsAt = '2026-10-25T11:00:00.000Z';
  const availRes = await teacherClient.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: startsAt,
    ends_at: endsAt,
  });
  assert.equal(availRes.status, 201);
  const availabilityId = valueId(availRes.body);

  const lessonRes = await studentClient.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: availabilityId,
      starts_at: startsAt,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lessonRes.status, 201);
  const lessonId = valueId(lessonRes.body);

  return {
    admin,
    teacher,
    student,
    outsider,
    adminClient,
    teacherClient,
    studentClient,
    outsiderClient,
    lessonId,
  };
}

test('F13: student early classroom entry, teacher [starts_at-15m, ends_at+30m] window, 3rd user 404, webhook HMAC & attendance/recording', async () => {
  const f = await setupLessonFixture();

  // 3 hours before lesson -> teacher blocked with 409 CLASSROOM_NOT_OPEN_YET, student can enter early
  ctx.clock.instant = new Date('2026-10-25T07:00:00.000Z');
  const teacherEarlyRes = await f.teacherClient.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/classroom/token`,
  );
  assert.equal(teacherEarlyRes.status, 409);
  assert.equal((teacherEarlyRes.body as { code: string }).code, 'CLASSROOM_NOT_OPEN_YET');

  const studentEarlyTokenRes = await f.studentClient.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/classroom/token`,
  );
  assert.equal(studentEarlyTokenRes.status, 200);
  const earlyStudentBody = studentEarlyTokenRes.body as {
    provider: string;
    room_url: string;
    token: string;
    expires_at: string;
  };
  assert.equal(earlyStudentBody.provider, 'livekit');
  assert.ok(earlyStudentBody.token.split('.').length === 3);
  assert.ok(Date.parse(earlyStudentBody.expires_at) > ctx.clock.instant.getTime());

  const teacherEarlyPresenceRes = await f.teacherClient.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/classroom/presence`,
    { action: 'join' },
  );
  assert.equal(teacherEarlyPresenceRes.status, 409);
  assert.equal((teacherEarlyPresenceRes.body as { code: string }).code, 'CLASSROOM_NOT_OPEN_YET');

  const studentEarlyPresenceRes = await f.studentClient.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/classroom/presence`,
    { action: 'join' },
  );
  assert.equal(studentEarlyPresenceRes.status, 200);

  const studentEarlySignalRes = await f.studentClient.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/classroom/signals`,
    { kind: 'media_state', payload: { audio: false, video: false, screen: false } },
  );
  assert.equal(studentEarlySignalRes.status, 200);

  const studentEarlyLeaveRes = await f.studentClient.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/classroom/presence`,
    { action: 'leave' },
  );
  assert.equal(studentEarlyLeaveRes.status, 200);

  // Inside window (10 minutes before start)
  ctx.clock.instant = new Date('2026-10-25T09:50:00.000Z');
  const studentTokenRes = await f.studentClient.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/classroom/token`,
  );
  assert.equal(studentTokenRes.status, 200);
  const tokenBody = studentTokenRes.body as {
    provider: string;
    room_url: string;
    token: string;
    expires_at: string;
  };
  assert.equal(tokenBody.provider, 'livekit');
  assert.ok(tokenBody.room_url.length > 0);
  assert.ok(tokenBody.token.split('.').length === 3);
  assert.ok(Date.parse(tokenBody.expires_at) > ctx.clock.instant.getTime());

  const teacherTokenRes = await f.teacherClient.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/classroom/token`,
  );
  assert.equal(teacherTokenRes.status, 200);

  // 3rd user (another student AND even admin) -> 404
  const outsiderTokenRes = await f.outsiderClient.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/classroom/token`,
  );
  assert.equal(outsiderTokenRes.status, 404);

  const adminTokenRes = await f.adminClient.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/classroom/token`,
  );
  assert.equal(adminTokenRes.status, 404);

  // After ends_at + 30m -> 409 CLASSROOM_NOT_OPEN_YET
  ctx.clock.instant = new Date('2026-10-25T11:31:00.000Z');
  const lateTokenRes = await f.studentClient.request(
    'POST',
    `/api/v1/lessons/${f.lessonId}/classroom/token`,
  );
  assert.equal(lateTokenRes.status, 409);
  assert.equal((lateTokenRes.body as { code: string }).code, 'CLASSROOM_NOT_OPEN_YET');

  const roomName = `fd-lesson-${f.lessonId}`;

  // Webhook with invalid/missing signature -> 401 BEFORE parsing payload
  const badSigRes = await fetch(`${ctx.base}/api/v1/webhooks/classroom/livekit`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-webhook-signature': 'deadbeef'.repeat(8),
    },
    body: JSON.stringify({ malformed: true }),
  });
  assert.equal(badSigRes.status, 401);

  const missingSigRes = await fetch(`${ctx.base}/api/v1/webhooks/classroom/livekit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ event: 'participant_joined' }),
  });
  assert.equal(missingSigRes.status, 401);

  async function postSignedWebhook(payload: Record<string, unknown>) {
    const raw = JSON.stringify(payload);
    const sig = signHmacSha256Hex(raw, SANDBOX_CLASSROOM_WEBHOOK_SECRET);
    const res = await fetch(`${ctx.base}/api/v1/webhooks/classroom/livekit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-webhook-signature': sig,
      },
      body: raw,
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  // Record joined/left events idempotently
  const joinEventPayload = {
    id: `lk-join-${f.lessonId}`,
    event: 'participant_joined',
    createdAt: '2026-10-25T10:00:00.000Z',
    room: { name: roomName },
    participant: { identity: f.student.id },
  };
  const w1 = await postSignedWebhook(joinEventPayload);
  assert.equal(w1.status, 200);
  assert.equal(w1.body.duplicate, false);

  const w1Dup = await postSignedWebhook(joinEventPayload);
  assert.equal(w1Dup.status, 200);
  assert.equal(w1Dup.body.duplicate, true);

  const w2 = await postSignedWebhook({
    id: `lk-leave-${f.lessonId}`,
    event: 'participant_left',
    createdAt: '2026-10-25T10:45:00.000Z',
    room: { name: roomName },
    participant: { identity: f.student.id },
  });
  assert.equal(w2.status, 200);

  const w3 = await postSignedWebhook({
    id: `lk-t-join-${f.lessonId}`,
    event: 'participant_joined',
    createdAt: '2026-10-25T09:59:00.000Z',
    room: { name: roomName },
    participant: { identity: f.teacher.id },
  });
  assert.equal(w3.status, 200);

  const w4 = await postSignedWebhook({
    id: `lk-t-leave-${f.lessonId}`,
    event: 'participant_left',
    createdAt: '2026-10-25T10:59:00.000Z',
    room: { name: roomName },
    participant: { identity: f.teacher.id },
  });
  assert.equal(w4.status, 200);

  // Store a recording file in local R2 and mark recording ready via webhook
  const r2 = ctx.app.get(R2StorageService);
  const stored = await r2.putObject({
    relativeKey: `classroom-recordings/${f.lessonId}.webm`,
    body: Buffer.from('WEBM_RECORDING_BYTES', 'utf8'),
    contentType: 'video/webm',
  });

  const recWebhook = await postSignedWebhook({
    id: `lk-rec-${f.lessonId}`,
    event: 'egress_ended',
    room: { name: roomName },
    egressInfo: {
      status: 'EGRESS_COMPLETE',
      r2_key: stored.key,
      duration_seconds: 3540,
    },
  });
  assert.equal(recWebhook.status, 200);

  // Attendance log check
  const attRes = await f.studentClient.request(
    'GET',
    `/api/v1/lessons/${f.lessonId}/attendance-log`,
  );
  assert.equal(attRes.status, 200);
  const attBody = attRes.body as {
    summary: {
      student: { total_present_seconds: number };
      teacher: { total_present_seconds: number };
    };
    events: Array<{ event_type: string; role: string }>;
  };
  // 2 early presence events (join + leave at 07:00) + 4 webhook events (student + teacher)
  assert.equal(attBody.events.length, 6);
  assert.equal(attBody.summary.student.total_present_seconds, 2700);
  assert.equal(attBody.summary.teacher.total_present_seconds, 3600);

  // Recording metadata & protected content stream check
  const recMetaRes = await f.studentClient.request(
    'GET',
    `/api/v1/lessons/${f.lessonId}/recording`,
  );
  assert.equal(recMetaRes.status, 200);
  const recMeta = recMetaRes.body as {
    recording_status: string;
    duration_seconds: number;
    stream_url: string;
  };
  assert.equal(recMeta.recording_status, 'ready');
  assert.equal(recMeta.duration_seconds, 3540);
  assert.equal(recMeta.stream_url, `/api/v1/lessons/${f.lessonId}/recording/content`);

  // Unauthenticated GET recording -> 401
  const unauthRec = await fetch(`${ctx.base}/api/v1/lessons/${f.lessonId}/recording`);
  assert.equal(unauthRec.status, 401);

  // Outsider GET recording & attendance -> 404
  const outsiderRec = await f.outsiderClient.request(
    'GET',
    `/api/v1/lessons/${f.lessonId}/recording`,
  );
  assert.equal(outsiderRec.status, 404);
  const outsiderAtt = await f.outsiderClient.request(
    'GET',
    `/api/v1/lessons/${f.lessonId}/attendance-log`,
  );
  assert.equal(outsiderAtt.status, 404);

  // Admin can inspect recording & attendance
  const adminAtt = await f.adminClient.request(
    'GET',
    `/api/v1/lessons/${f.lessonId}/attendance-log`,
  );
  assert.equal(adminAtt.status, 200);

  // Outsider cannot stream recording content -> 404
  const outsiderStream = await f.outsiderClient.request(
    'GET',
    `/api/v1/lessons/${f.lessonId}/recording/content`,
  );
  assert.equal(outsiderStream.status, 404);

  // Unauthenticated stream -> 401
  const unauthStream = await fetch(`${ctx.base}/api/v1/lessons/${f.lessonId}/recording/content`);
  assert.equal(unauthStream.status, 401);
});
