import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import { createApplication } from '../../apps/api/src/bootstrap/create-app';
import { wrapPcm16LeToWavBuffer } from '../../apps/api/src/modules/ai/domain/audio-inspector';
import { PasswordHasher } from '../../apps/api/src/modules/identity/application/password-hasher';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';

const database = process.env.TEST_DATABASE_URL;
const migrator = process.env.TEST_MIGRATOR_DATABASE_URL;
if (
  !database ||
  !migrator ||
  !new URL(database).pathname.endsWith('_test') ||
  !new URL(migrator).pathname.endsWith('_test')
) {
  throw new Error('HTTP audio integration requires explicitly provisioned *_test databases');
}

const origin = 'https://audio-http.example.invalid';
const password = 'Audio-http-test-password-012345';

function buildToneWav(durationSeconds: number, sampleRate = 8000, amplitude = 8000): Buffer {
  const numSamples = Math.round(sampleRate * durationSeconds);
  const pcm = Buffer.alloc(numSamples * 2);
  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amplitude);
    pcm.writeInt16LE(sample, i * 2);
  }
  return wrapPcm16LeToWavBuffer(pcm, sampleRate, 1);
}

function wavBlob(buf: Buffer): Blob {
  return new Blob([new Uint8Array(buf)], { type: 'audio/wav' });
}

let app: Awaited<ReturnType<typeof createApplication>>;
let sql: Pool;
let base: string;
let studentAuth: { origin: string; cookie: string; 'x-csrf-token': string };
let teacherAuth: { origin: string; cookie: string; 'x-csrf-token': string };
let enrollmentId: string;

async function preloginHeaders() {
  const response = await fetch(base + '/auth/csrf');
  const body = (await response.json()) as { csrf_token: string };
  const cookie = response.headers
    .getSetCookie()
    .find((v) => v.startsWith('prelogin_csrf='))
    ?.split(';')[0];
  assert.ok(cookie);
  return { 'content-type': 'application/json', origin, cookie, 'x-csrf-token': body.csrf_token };
}

async function loginAs(email: string) {
  const res = await fetch(base + '/auth/sessions', {
    method: 'POST',
    headers: await preloginHeaders(),
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 201);
  const body = (await res.json()) as { csrf_token: string };
  const cookie = res.headers
    .getSetCookie()
    .find((v) => v.startsWith('session='))
    ?.split(';')[0];
  assert.ok(cookie);
  return { origin, cookie, 'x-csrf-token': body.csrf_token };
}

async function pollSession(
  auth: { origin: string; cookie: string; 'x-csrf-token': string },
  sessionId: string,
  predicate: (session: Record<string, unknown>) => boolean,
) {
  for (let i = 0; i < 60; i += 1) {
    const res = await fetch(`${base}/ai-practice/sessions/${sessionId}`, {
      headers: { origin: auth.origin, cookie: auth.cookie },
    });
    assert.equal(res.status, 200);
    const data = (await res.json()) as Record<string, unknown>;
    if (predicate(data)) return data;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`Timed out waiting for session ${sessionId}`);
}

before(async () => {
  sql = new Pool({ connectionString: migrator });
  const hash = await new PasswordHasher().hash(password);
  const suffix = randomUUID().slice(0, 8);
  const teacherId = randomUUID();
  const studentId = randomUUID();
  const courseId = randomUUID();
  enrollmentId = randomUUID();

  const teacherEmail = `teacher-audio-${suffix}@example.invalid`;
  const studentEmail = `student-audio-${suffix}@example.invalid`;

  await sql.query(
    'INSERT INTO users(id,email,display_name,password_hash,must_change_password) VALUES($1,$2,$3,$4,FALSE),($5,$6,$7,$8,FALSE)',
    [
      teacherId,
      teacherEmail,
      'Audio Teacher',
      hash,
      studentId,
      studentEmail,
      'Audio Student',
      hash,
    ],
  );
  await sql.query("INSERT INTO user_roles(user_id,role) VALUES($1,'teacher'),($2,'student')", [
    teacherId,
    studentId,
  ]);
  await sql.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [teacherId]);
  await sql.query('INSERT INTO student_profiles(user_id) VALUES($1)', [studentId]);
  await sql.query(
    `INSERT INTO courses(id,code,title,package_units,price_vnd,onboarding_policy)
     VALUES($1,$2,'IELTS HTTP Audio',8,3200000,'flexible')`,
    [courseId, `AUD-${suffix}`],
  );
  await sql.query(
    `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd,status,onboarding_policy_snapshot)
     VALUES($1,$2,$3,$4,'IELTS HTTP Audio',8,3200000,'active','flexible')`,
    [enrollmentId, studentId, teacherId, courseId],
  );

  app = await createApplication(
    new AppConfig({
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: database,
      APP_ORIGIN: origin,
      CSRF_SECRET: randomUUID() + randomUUID(),
      AI_ENABLED: 'true',
      AI_EXECUTION_MODE: 'fixture',
      AI_AUDIO_MODE: 'provider_audio',
      AI_MAX_AUDIO_BYTES: '102400',
    }),
  );
  await app.listen(0, '127.0.0.1');
  base = (await app.getUrl()) + '/api/v1';

  teacherAuth = await loginAs(teacherEmail);
  studentAuth = await loginAs(studentEmail);
});

after(async () => {
  await app?.close();
  await sql?.end();
});

test('HTTP multipart/form-data enforces pre-upload RBAC (M1), rejects JSON 415 (M2), rejects silent WAV, grades 4/4 Speaking audio, and serves Listening WAV', async () => {
  // 1. Create a Speaking session via HTTP
  const createSpeak = await fetch(`${base}/ai-practice/sessions`, {
    method: 'POST',
    headers: {
      ...studentAuth,
      'content-type': 'application/json',
      'idempotency-key': randomUUID(),
    },
    body: JSON.stringify({
      enrollment_id: enrollmentId,
      skill: 'speaking',
      mode: 'skill_practice',
    }),
  });
  assert.equal(createSpeak.status, 201);
  const createdSpeak = (await createSpeak.json()) as { id: string };
  await pollSession(studentAuth, createdSpeak.id, (s) => s['status'] === 'ready');

  // M1: Teacher receives 403 FORBIDDEN BEFORE upload buffering
  const teacherForm = new FormData();
  teacherForm.append('audio', wavBlob(buildToneWav(2)), 'teacher.wav');
  const teacherAttempt = await fetch(
    `${base}/ai-practice/sessions/${createdSpeak.id}/attempts/audio`,
    {
      method: 'POST',
      headers: {
        ...teacherAuth,
        'idempotency-key': randomUUID(),
      },
      body: teacherForm,
    },
  );
  assert.equal(teacherAttempt.status, 403);
  const teacherProblem = (await teacherAttempt.json()) as { code: string };
  assert.equal(teacherProblem.code, 'FORBIDDEN');

  // M2: Student sending JSON instead of multipart/form-data receives 415 UNSUPPORTED_MEDIA_TYPE
  const jsonAttempt = await fetch(
    `${base}/ai-practice/sessions/${createdSpeak.id}/attempts/audio`,
    {
      method: 'POST',
      headers: {
        ...studentAuth,
        'content-type': 'application/json',
        'idempotency-key': randomUUID(),
      },
      body: JSON.stringify({ audio_base64: 'UklGRg==', audio_mime_type: 'audio/wav' }),
    },
  );
  assert.equal(jsonAttempt.status, 415);
  const jsonProblem = (await jsonAttempt.json()) as { code: string };
  assert.equal(jsonProblem.code, 'UNSUPPORTED_MEDIA_TYPE');

  // C2/C4: Silent WAV rejected with 422 AUDIO_SILENT
  const silentForm = new FormData();
  silentForm.append('audio', wavBlob(buildToneWav(2, 8000, 0)), 'silent.wav');
  const silentAttempt = await fetch(
    `${base}/ai-practice/sessions/${createdSpeak.id}/attempts/audio`,
    {
      method: 'POST',
      headers: {
        ...studentAuth,
        'idempotency-key': randomUUID(),
      },
      body: silentForm,
    },
  );
  assert.equal(silentAttempt.status, 422);
  const silentProblem = (await silentAttempt.json()) as { code: string };
  assert.equal(silentProblem.code, 'AUDIO_SILENT');

  // Valid 3s WAV upload via real multipart/form-data with NO client transcript
  const validForm = new FormData();
  validForm.append('audio', wavBlob(buildToneWav(3)), 'answer.wav');
  const uploadRes = await fetch(`${base}/ai-practice/sessions/${createdSpeak.id}/attempts/audio`, {
    method: 'POST',
    headers: {
      ...studentAuth,
      'idempotency-key': randomUUID(),
    },
    body: validForm,
  });
  assert.equal(uploadRes.status, 201);
  const uploadedBody = (await uploadRes.json()) as {
    attempt: { id: string; grading_mode: string; transcript_text: string | null };
  };
  assert.equal(uploadedBody.attempt.grading_mode, 'ai_rubric');
  assert.equal(uploadedBody.attempt.transcript_text, null);

  const gradedSession = await pollSession(studentAuth, createdSpeak.id, (s) => {
    const attempts = Array.isArray(s['attempts'])
      ? (s['attempts'] as Array<{ status: string }>)
      : [];
    return attempts[0]?.status === 'succeeded';
  });
  const attempts = gradedSession['attempts'] as Array<{
    id: string;
    grading_mode: string;
    criteria_evaluated: string[];
    criteria_omitted: string[];
  }>;
  assert.equal(attempts[0]?.grading_mode, 'ai_rubric');
  assert.equal(attempts[0]?.criteria_evaluated.length, 4);
  assert.ok(attempts[0]?.criteria_evaluated.includes('pronunciation'));
  assert.deepEqual(attempts[0]?.criteria_omitted, []);

  // Ephemeral voice bytes scrubbed from DB after grading
  const left = await sql.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM ai_practice_attempt_audio WHERE attempt_id=$1',
    [uploadedBody.attempt.id],
  );
  assert.equal(Number(left.rows[0]?.count ?? 0), 0);

  // 2. Listening session audio endpoint returns valid 2s WAV via HTTP without leaking audio_script
  const createListen = await fetch(`${base}/ai-practice/sessions`, {
    method: 'POST',
    headers: {
      ...studentAuth,
      'content-type': 'application/json',
      'idempotency-key': randomUUID(),
    },
    body: JSON.stringify({
      enrollment_id: enrollmentId,
      skill: 'listening',
      mode: 'skill_practice',
    }),
  });
  assert.equal(createListen.status, 201);
  const createdListen = (await createListen.json()) as { id: string };
  await pollSession(studentAuth, createdListen.id, (s) => s['status'] === 'ready');

  const listenAudioRes = await fetch(`${base}/ai-practice/sessions/${createdListen.id}/audio`, {
    headers: { origin: studentAuth.origin, cookie: studentAuth.cookie },
  });
  assert.equal(listenAudioRes.status, 200);
  const listenAudio = (await listenAudioRes.json()) as {
    mime_type: string;
    audio_base64: string;
    duration_seconds: number;
    provider_name: string;
  };
  assert.equal(listenAudio.mime_type, 'audio/wav');
  assert.equal(listenAudio.duration_seconds, 2);
  assert.equal(listenAudio.provider_name, 'deterministic_fixture');
  const wavBytes = Buffer.from(listenAudio.audio_base64, 'base64');
  assert.equal(wavBytes.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(wavBytes.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.ok(!JSON.stringify(listenAudio).includes('42 participants'));
});
