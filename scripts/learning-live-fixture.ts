import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { PasswordHasher } from '../apps/api/src/modules/identity/application/password-hasher';
import { learningPathFixture } from '../tests/helpers/learning-path-fixture';
import { valueId, valueVersion } from '../tests/helpers/test-app';

// Disposable identities on a dedicated local test DB; never reset or merge application data.
const FIXTURE_DIRECTORY = '.data/learning-live';
const LOCAL_ORIGIN = 'https://localhost:9443';
async function main() {
  for (const name of ['TEST_DATABASE_URL', 'TEST_MIGRATOR_DATABASE_URL']) {
    const connection = new URL(z.string().parse(process.env[name]));
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(connection.hostname) ||
      !connection.pathname.endsWith('_test')
    )
      throw new Error('Dedicated loopback test database required');
  }
  const f = await learningPathFixture();
  try {
    await f.assessment('needs_practice');
    const assignment = await f.m.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'Past project reflection',
      instructions: 'Describe a past project',
      due_at: new Date(f.ctx.clock.now().getTime() + 86400000).toISOString(),
    });
    const submission = await f.s.request(
      'PUT',
      `/api/v1/assignments/${valueId(assignment.body)}/submission`,
      {
        answer_text: 'I builded a project',
        version: 0,
      },
    );
    const reviewed = await f.m.request(
      'POST',
      `/api/v1/submissions/${valueId(submission.body)}/reviews`,
      {
        version: valueVersion(submission.body),
        score: 50,
        feedback: 'Use the correct past form',
      },
    );
    if (reviewed.status !== 200) throw new Error('Fixture review failed');
    const error = await f.m.request(
      'POST',
      `/api/v1/enrollments/${f.enrollmentId}/learning-errors`,
      {
        source_kind: 'submission',
        source_id: valueId(submission.body),
        source_version: valueVersion(reviewed.body),
        competency_code: f.code,
        excerpt: 'I builded',
        correction: 'I built',
        content_id: f.guided,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    if (error.status !== 201) throw new Error('Fixture practice creation failed');
    const password = `Live-${randomUUID()}-Aa1`;
    await f.ctx.fixtures.query('UPDATE users SET password_hash=$2 WHERE id=ANY($1::uuid[])', [
      [f.student.id, f.mentor.id],
      await new PasswordHasher().hash(password),
    ]);
    const itemId = z.object({ item_id: z.uuid() }).parse(error.body).item_id;
    f.ctx.config.env.APP_ORIGIN = LOCAL_ORIGIN;
    await mkdir(FIXTURE_DIRECTORY, { recursive: true });
    await writeFile(
      `${FIXTURE_DIRECTORY}/live.env`,
      [
        `LIVE_BASE_URL=${LOCAL_ORIGIN}`,
        `LIVE_STUDENT_EMAIL=${f.student.email}`,
        `LIVE_MENTOR_EMAIL=${f.mentor.email}`,
        `LIVE_PASSWORD=${password}`,
        `LIVE_ENROLLMENT_ID=${f.enrollmentId}`,
        `LIVE_ITEM_ID=${itemId}`,
        'LIVE_ANSWER_INDEX=0',
        `LIVE_PLAN_ID=${f.p.id}`,
        `LIVE_CRITERION_ID=${f.p.criterionId}`,
      ].join('\n') + '\n',
      { mode: 0o600 },
    );
    const apiPort = new URL(f.ctx.base).port;
    await writeFile(
      `${FIXTURE_DIRECTORY}/Caddyfile`,
      `{
 skip_install_trust
 auto_https disable_redirects
}
${LOCAL_ORIGIN} {
 bind 127.0.0.1
 tls internal
 @api path /api/* /health/*
 handle @api {
  reverse_proxy 127.0.0.1:${apiPort}
 }
 handle {
  reverse_proxy 127.0.0.1:5174
 }
}
`,
    );
    setInterval(() => {
      f.ctx.clock.instant = new Date();
    }, 1000).unref();
    const close = () => {
      void f.ctx.close().then(() => process.exit(0));
    };
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
    console.log(
      JSON.stringify({
        api_port: apiPort,
        origin: LOCAL_ORIGIN,
        credentials_file: `${FIXTURE_DIRECTORY}/live.env`,
      }),
    );
  } catch (error) {
    await f.ctx.close();
    throw error;
  }
}
void main().catch(() => {
  console.error('Local learning fixture failed; verify dedicated test DB and migrations.');
  process.exitCode = 1;
});
