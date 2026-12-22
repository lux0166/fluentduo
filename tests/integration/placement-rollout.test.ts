import { enqueuePlacement } from '../../apps/api/src/modules/first-conversation/placement-queue';
import { placementClass } from '../helpers/placement-class';
import { PceApprovalService } from '../../apps/api/src/modules/pce/application/pce-approval.service';
import { PlacementRatersService } from '../../apps/api/src/modules/first-conversation/placement-raters.service';
import { PlansService } from '../../apps/api/src/modules/learning/application/plans.service';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { test, type TestContext } from 'node:test';
import { testApp } from '../helpers/test-app';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import { FirstConversationService } from '../../apps/api/src/modules/first-conversation/first-conversation.service';
import { assessmentOutput } from '../../apps/api/src/modules/first-conversation/assessment.schemas';
import { PlacementJobsService } from '../../apps/api/src/modules/first-conversation/placement-jobs.service';
import { PlacementSimulators } from '../../apps/api/src/modules/first-conversation/placement-simulators';

const route = '/api/v1/student/first-conversation/assessment';
const start = { action: 'start', mode: 'ai_unique' };
async function boot(t: TestContext, ai = false) {
  const ctx = await testApp(process.env, {
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
    AI_ENABLED: String(ai),
    AI_EXECUTION_MODE: 'fixture',
    AI_PROVIDER: 'deterministic_fixture',
    R2_STORAGE_MODE: 'disabled',
    PLACEMENT_RATERS_LIVE: 'false',
    PLACEMENT_BANK_SHA256: '',
    PLACEMENT_STUDENT_IDS: '',
    PLACEMENT_PILOT_ENABLED: undefined,
    PLACEMENT_EVIDENCE_ENABLED: undefined,
    PLACEMENT_WORKER_ENABLED: undefined,
  });
  t.after(() => ctx.close());
  return ctx;
}
type Context = Awaited<ReturnType<typeof boot>>;
async function learner(ctx: Context, eligible = true) {
  const student = await ctx.actor('student');
  if (eligible) ctx.config.env.PLACEMENT_STUDENT_IDS.push(student.id);
  await ctx.fixtures.query(
    "INSERT INTO first_conversation_sessions(student_id,step,assessment_mode) VALUES($1,'portrait','ai_unique')",
    [student.id],
  );
  const { request } = await ctx.client(student);
  const patch = async (body: unknown, key = randomUUID()) =>
    (await request('PATCH', route, body, { 'Idempotency-Key': key })).status;
  const read = async () => {
    const res = await request('GET', route);
    assert.equal(res.status, 200);
    return assessmentOutput.parse(res.body);
  };
  return { student, patch, read };
}

test('legacyOff: default flags preserve the legacy AI flow and a legacy attempt stays legacy after opt-in', async (t) => {
  const ctx = await boot(t, true);
  const env = ctx.config.env;
  assert.deepEqual(
    [env.PLACEMENT_PILOT_ENABLED, env.PLACEMENT_WORKER_ENABLED, env.PLACEMENT_EVIDENCE_ENABLED],
    [false, false, false],
  );
  assert.equal((await fetch(ctx.base + '/health/ready')).status, 200);
  const a = await learner(ctx);
  assert.equal((await a.read()).ai_assessment_available, true);
  assert.equal(await a.patch(start), 204);
  const legacy = await a.read();
  assert.equal(legacy.attempt_id, undefined);
  assert.equal(legacy.ai_exam?.questions.length, 30);
  env.PLACEMENT_PILOT_ENABLED = true;
  assert.equal(await a.patch(start), 204);
  assert.deepEqual(await a.read(), legacy);
  assert.equal(
    (await ctx.db.query('SELECT id FROM placement_attempts WHERE student_id=$1', [a.student.id]))
      .rowCount,
    0,
  );
});

test('intake is closed to unlisted learners even when the bank or AI is available', async (t) => {
  const ctx = await boot(t);
  const env = ctx.config.env;
  env.PLACEMENT_PILOT_ENABLED = true;
  const a = await learner(ctx, false);
  const onboarding = await ctx.app.get(FirstConversationService).get(a.student);
  assert.ok(onboarding.available);
  assert.equal(onboarding.ai_assessment_available, false);
  assert.equal((await a.read()).ai_assessment_available, false);
  assert.equal(await a.patch(start), 503);
  await learner(ctx);
  assert.equal(await a.patch(start), 503);
  const live = await boot(t, true);
  live.config.env.PLACEMENT_PILOT_ENABLED = true;
  const legacy = await learner(live, false);
  await learner(live);
  assert.equal(await legacy.patch(start), 204);
  assert.equal((await legacy.read()).attempt_id, undefined);
});
function submission(version: number) {
  return {
    action: 'submit_ai_assessment',
    version,
    responses: { q1: 'a' },
    writing_drafts: {
      task1:
        'Dear colleagues, please check the new date of our next meeting and confirm your availability by tomorrow afternoon.',
      task2: '',
    },
  };
}

test('stopIntakeResumeExisting: bank outage, open and pending work survive rollback and lost HTTP response', async (t) => {
  const ctx = await boot(t);
  const env = ctx.config.env;
  env.PLACEMENT_PILOT_ENABLED = true;
  const a = await learner(ctx),
    b = await learner(ctx);
  assert.equal(await a.patch(start), 204);
  assert.equal(await b.patch(start), 204);
  const first = await a.read(),
    second = await b.read();
  assert.ok(first.session && second.session && first.attempt_id && second.attempt_id);
  assert.equal(first.exam_source, 'bank');
  assert.equal(await b.patch(submission(second.session.version)), 204);
  const queued = await b.read();
  assert.equal(queued.grading_state, 'pending');
  env.PLACEMENT_BANK_SHA256 = '0'.repeat(64);
  const c = await learner(ctx);
  assert.equal(await c.patch(start), 503);
  assert.equal((await c.read()).session, null);
  env.PLACEMENT_PILOT_ENABLED = false;
  env.PLACEMENT_EVIDENCE_ENABLED = false;
  env.PLACEMENT_STUDENT_IDS = [];
  assert.equal(await a.patch(start), 204);
  assert.deepEqual(await a.read(), first);
  const resumed = await ctx.app.get(FirstConversationService).get(a.student);
  assert.ok(resumed.available);
  assert.equal(resumed.ai_assessment_available, true);
  assert.equal(await c.patch(start), 503);
  assert.deepEqual(await b.read(), queued);
  const key = randomUUID(),
    input = submission(first.session.version);
  const service = ctx.app.get(FirstConversationAssessmentService);
  const real = service.update.bind(service);
  const server: Server = ctx.app.getHttpServer();
  let outgoing: ServerResponse | undefined;
  const intercept = (req: IncomingMessage, res: ServerResponse) => {
    if (req.headers['idempotency-key'] === key) outgoing = res;
  };
  server.prependListener('request', intercept);
  const once = t.mock.method(service, 'update', async (...args: Parameters<typeof real>) => {
    const result = await real(...args);
    assert.ok(outgoing);
    outgoing.destroy();
    return result;
  });
  try {
    await assert.rejects(a.patch(input, key), /fetch failed/);
  } finally {
    server.off('request', intercept);
    once.mock.restore();
  }
  assert.equal((await a.read()).grading_state, 'pending');
  assert.equal(await a.patch(input, key), 204);
  const persisted = await ctx.db.query(
    "SELECT s.attempt_id FROM placement_submissions s JOIN placement_jobs j ON j.attempt_id=s.attempt_id AND j.kind='grade_writing' WHERE s.attempt_id=ANY($1::uuid[]) AND j.state='pending'",
    [[first.attempt_id, second.attempt_id]],
  );
  assert.deepEqual(
    persisted.rows.map((r) => r.attempt_id).sort(),
    [first.attempt_id, second.attempt_id].sort(),
  );
  assert.deepEqual(await b.read(), queued);
});

test('workerRestart: pause claims and recover the same submission with one accepted result', async (t) => {
  const ctx = await boot(t),
    env = ctx.config.env;
  env.PLACEMENT_PILOT_ENABLED = true;
  const a = await learner(ctx);
  assert.equal(await a.patch(start), 204);
  const initial = await a.read();
  assert.ok(initial.attempt_id && initial.session);
  const id = initial.attempt_id;
  assert.equal(await a.patch(submission(initial.session.version)), 204);
  env.PLACEMENT_PILOT_ENABLED = false;
  env.AI_ENABLED = true;
  const jobs = ctx.app.get(PlacementJobsService);
  env.PLACEMENT_WORKER_ENABLED = true;
  const claim = await jobs.claimJob('grade_writing', id);
  assert.ok(claim);
  env.PLACEMENT_WORKER_ENABLED = false;
  await ctx.fixtures.query(
    "UPDATE placement_jobs SET lease_until=now()-interval '61 seconds' WHERE attempt_id=$1 AND state='running'",
    [id],
  );
  assert.equal(await jobs.claimJob('grade_writing', id), null);
  const next = await boot(t);
  next.config.env.AI_ENABLED = true;
  next.config.env.PLACEMENT_WORKER_ENABLED = true;
  const restarted = next.app.get(PlacementJobsService);
  const retry = await restarted.claimJob('grade_writing', id);
  assert.ok(retry);
  const simulated = next.app.get(PlacementSimulators);
  assert.equal(await restarted.finishJob(claim, await simulated.grade(claim)), 'stale');
  const result = await simulated.grade(retry);
  assert.equal(await restarted.finishJob(retry, result), 'applied');
  assert.equal(await restarted.finishJob(retry, result), 'stale');
  assert.equal((await a.read()).grading_state, 'scored');
  assert.equal(
    (await ctx.db.query('SELECT attempt_id FROM placement_submissions WHERE attempt_id=$1', [id]))
      .rowCount,
    1,
  );
});

test('direct entry also requires a listed student before the first observation', async (t) => {
  const ctx = await boot(t);
  ctx.config.env.PLACEMENT_PILOT_ENABLED = true;
  const f = await placementClass(ctx, false);
  const tutor = await ctx.client(f.teacher);
  const path = '/api/v1/lessons/' + f.lesson + '/placement-';
  assert.equal((await tutor.request('GET', path + 'verification')).status, 404);
  const write = () =>
    tutor.request(
      'POST',
      path + 'observations',
      {
        attempt_id: null,
        expected_revision: 0,
        skill: 'reading',
        phase: 'independent',
        task_version: 'reading-v1',
        fields: { day: 'Thursday', time: '14:30' },
        support: [],
      },
      { 'Idempotency-Key': randomUUID() },
    );
  assert.equal((await write()).status, 404);
  ctx.config.env.PLACEMENT_STUDENT_IDS.push(f.student.id);
  assert.equal((await write()).status, 200);
  ctx.config.env.PLACEMENT_STUDENT_IDS = [];
  assert.equal((await tutor.request('GET', path + 'verification')).status, 200);
});

test('publishedSurvivesRollback: approved lesson, roadmap and decision remain intact when all pilot flags are off', async (t) => {
  const ctx = await boot(t),
    env = ctx.config.env;
  env.PLACEMENT_PILOT_ENABLED = true;
  env.PLACEMENT_EVIDENCE_ENABLED = true;
  const f = await placementClass(ctx);
  await f.planner.generateStage1Framework(f.student.id);
  await f.observe('reading', false);
  await f.observe('speaking', true);
  await f.confirm();
  const draft = await f.draft();
  const published = await f.approve(draft.module_id);
  assert.ok(published.synced_plan_id);
  const read = async () => ({
    module: await f.moduleRow(draft.module_id),
    plan: (
      await ctx.db.query(
        "SELECT id,status,placement_decision_id,version FROM learning_plans WHERE enrollment_id=$1 AND status='published'",
        [f.enrollment],
      )
    ).rows,
    roadmap: await ctx.app
      .get(PceApprovalService)
      .getStudentRoadmap(f.student, { enrollment_id: f.enrollment }),
  });
  const frozen = await read();
  assert.equal(frozen.plan.length, 1);
  assert.ok(frozen.plan[0]?.placement_decision_id);
  assert.equal(frozen.plan[0]?.id, published.synced_plan_id);
  env.PLACEMENT_STUDENT_IDS = [];
  env.PLACEMENT_EVIDENCE_ENABLED = false;
  env.PLACEMENT_PILOT_ENABLED = false;
  env.PLACEMENT_WORKER_ENABLED = false;
  await assert.rejects(f.draft(), { status: 409 });
  assert.deepEqual(await read(), frozen);
});

test('paused intake cannot remove the pending review requirement on either kind of draft', async (t) => {
  const ctx = await boot(t),
    env = ctx.config.env;
  env.PLACEMENT_PILOT_ENABLED = true;
  env.PLACEMENT_EVIDENCE_ENABLED = true;
  const f = await placementClass(ctx);
  await f.planner.generateStage1Framework(f.student.id);
  const draft = await f.draft();
  const plans = ctx.app.get(PlansService);
  const manual = await plans.create(f.teacher, f.enrollment, {
    goal: 'Confirm a meeting',
    items: [
      { skill: 'reading', objective: 'Read a notice', target_date: null, target_score: null },
    ],
    base_plan_id: null,
    base_version: 0,
  });
  env.PLACEMENT_PILOT_ENABLED = false;
  env.PLACEMENT_EVIDENCE_ENABLED = false;
  env.PLACEMENT_STUDENT_IDS = [];
  await assert.rejects(f.approve(draft.module_id), { status: 409 });
  await assert.rejects(
    plans.publish(f.teacher, manual.id, { version: manual.version }, randomUUID()),
    { status: 409 },
  );
  assert.equal(
    (
      await ctx.db.query(
        "SELECT id FROM learning_plans WHERE enrollment_id=$1 AND status='published'",
        [f.enrollment],
      )
    ).rowCount,
    0,
  );
});

test('interrupted final classroom rating expires once with no fifth claim or remote request', async (t) => {
  const ctx = await boot(t);
  const student = await ctx.actor('student');
  const jobs = ctx.app.get(PlacementRatersService);
  Object.assign(ctx.config.env, {
    PLACEMENT_PILOT_ENABLED: true,
    PLACEMENT_EVIDENCE_ENABLED: true,
    PLACEMENT_WORKER_ENABLED: true,
    PLACEMENT_RATERS_LIVE: true,
    AI_ENABLED: true,
    AI_EXECUTION_MODE: 'live',
  });
  // No endpoints or credentials. Retirement must be independent of provider availability.
  const attempt = (
    await ctx.fixtures.query<{ id: string }>(
      "INSERT INTO placement_attempts(student_id,source) VALUES($1,'direct') RETURNING id",
      [student.id],
    )
  ).rows[0];
  assert.ok(attempt);
  await ctx.fixtures.query(
    `INSERT INTO placement_jobs(attempt_id,kind,input_revision,rater_slot,state,tries,lease_token,lease_until)
 VALUES ($1,'rate_speaking_after',1,'A','running',4,gen_random_uuid(),now()-interval '1 minute'),
 ($1,'rate_speaking_after',1,'B','running',4,gen_random_uuid(),now()+interval '1 hour')`,
    [attempt.id],
  );
  await jobs.drain();
  await jobs.drain();
  const result = await ctx.db.query(
    'SELECT state,tries,last_error_code,lease_token IS NULL AS free FROM placement_jobs WHERE attempt_id=$1 ORDER BY rater_slot',
    [attempt.id],
  );
  assert.deepEqual(result.rows, [
    { state: 'failed', tries: 4, last_error_code: 'TIMEOUT', free: true },
    { state: 'running', tries: 4, last_error_code: null, free: false },
  ]);
});

test('eight simultaneous intakes keep submissions isolated and only queue the selected roster', async (t) => {
  const ctx = await boot(t);
  ctx.config.env.PLACEMENT_PILOT_ENABLED = true;
  // Establish independent sessions first. The burst under test is assessment traffic.
  const group: Awaited<ReturnType<typeof learner>>[] = [];
  for (let i = 0; i < 8; i++) group.push(await learner(ctx));
  const ready = await Promise.all(
    group.map(async (a) => {
      assert.equal(await a.patch(start), 204);
      const form = await a.read();
      assert.ok(form.session && form.attempt_id);
      return { a, attempt: form.attempt_id, version: form.session.version };
    }),
  );
  const attempts = await Promise.all(
    ready.map(async ({ a, attempt, version }) => {
      assert.equal(await a.patch(submission(version)), 204);
      const state = await a.read();
      assert.equal(state.attempt_id, attempt);
      assert.equal(state.grading_state, 'pending');
      return attempt;
    }),
  );
  assert.equal(new Set(attempts).size, 8);
  const roster = group.slice(0, 4).map((a) => a.student.id);
  await Promise.all([
    enqueuePlacement(ctx.db, undefined, roster),
    enqueuePlacement(ctx.db, undefined, roster),
  ]);
  const rows = await ctx.db.query<{
    student_id: string;
    attempt_id: string;
    writing: number;
    reading: number;
  }>(
    `
 SELECT p.student_id,p.id AS attempt_id,count(*) FILTER (WHERE j.kind='grade_writing')::int writing,
 count(*) FILTER(WHERE j.kind='rate_reading_before')::int reading
 FROM placement_attempts p JOIN placement_submissions s ON s.attempt_id=p.id JOIN placement_jobs j ON j.attempt_id=p.id
 WHERE p.id=ANY($1::uuid[]) GROUP BY p.id,p.student_id`,
    [attempts],
  );
  assert.equal(rows.rows.length, 8);
  for (const row of rows.rows) {
    assert.equal(row.student_id, group[attempts.indexOf(row.attempt_id)]?.student.id);
    assert.equal(row.writing, 1);
    assert.equal(row.reading, roster.includes(row.student_id) ? 2 : 0);
  }
});
