import { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import { FirstConversationService } from '../../apps/api/src/modules/first-conversation/first-conversation.service';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, before, after, type TestContext } from 'node:test';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import { PlacementJobsService } from '../../apps/api/src/modules/first-conversation/placement-jobs.service';
import { PlacementSimulators } from '../../apps/api/src/modules/first-conversation/placement-simulators';
import { testApp } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
let jobs: PlacementJobsService;
let models: PlacementSimulators;
before(async () => {
  ctx = await testApp(process.env, {
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
    PLACEMENT_PILOT_ENABLED: 'true',
    PLACEMENT_WORKER_ENABLED: 'false',
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'fixture',
    AI_PROVIDER: 'deterministic_fixture',
    R2_STORAGE_MODE: 'disabled',
  });
  jobs = ctx.app.get(PlacementJobsService);
  models = ctx.app.get(PlacementSimulators);
});
after(async () => ctx?.close());

async function setup(t: TestContext, writing = true) {
  const student = await ctx.actor('student');
  ctx.config.env.PLACEMENT_STUDENT_IDS.push(student.id);
  const service = ctx.app.get(FirstConversationAssessmentService);
  const read = () => service.get(student);
  await ctx.fixtures.query(
    `INSERT INTO first_conversation_sessions(student_id,step,assessment_mode,answers) VALUES($1,'portrait','ai_unique','{"goal":"work"}')`,
    [student.id],
  );
  ctx.config.env.AI_ENABLED = false;
  ctx.config.env.PLACEMENT_WORKER_ENABLED = false;
  await service.update(student, { action: 'start', mode: 'ai_unique' }, randomUUID());
  const initial = await read();
  assert.ok(initial.session && initial.attempt_id);
  const id = initial.attempt_id;
  const answers = Object.fromEntries(
    Array.from({ length: 30 }, (_, i) => ['q' + (i + 1), 'b' as const]),
  );
  await service.update(
    student,
    {
      action: 'submit_ai_assessment',
      version: initial.session.version,
      responses: answers,
      writing_drafts: {
        task1: writing
          ? 'Dear manager, please review this list of changes and confirm our next available meeting time tomorrow morning.'
          : '',
        task2: '',
      },
    },
    randomUUID(),
  );
  assert.equal(await jobs.claimJob('grade_writing', id), null);
  ctx.config.env.PLACEMENT_WORKER_ENABLED = true;
  ctx.config.env.AI_ENABLED = true;
  await jobs.schedule(id);
  t.after(async () => {
    await ctx.fixtures.query("UPDATE placement_attempts SET state='closed' WHERE id=$1", [id]);
  });
  const state = async () =>
    (
      await ctx.db.query<{
        state: string;
        tries: number;
        last_error_code: string | null;
        seconds: number;
      }>(
        `SELECT state,tries,last_error_code,round(extract(epoch from run_after-now()))::int seconds FROM placement_jobs WHERE attempt_id=$1 AND kind='grade_writing'`,
        [id],
      )
    ).rows[0];
  const retry = async () => {
    const v = (await read()).session;
    assert.ok(v);
    return service.update(
      student,
      { action: 'retry_ai_grading', version: v.version },
      randomUUID(),
    );
  };
  return { student, read, id, state, retry };
}

test('leaseRecovery: concurrent claims, expiry, restart and late results are fenced', async (t) => {
  const { read, id, state } = await setup(t);
  const before = await read();
  assert.equal(before.grading_state, 'pending');
  const claim = () => jobs.claimJob('grade_writing', id);
  const claims = await Promise.all([claim(), claim()]);
  assert.equal(claims.filter(Boolean).length, 1);
  const first = claims[0] ?? claims[1];
  assert.ok(first);
  assert.equal((await read()).grading_state, 'running');
  const result = await models.grade(first);
  await ctx.fixtures.query(
    "UPDATE placement_jobs SET lease_until=now()-interval '61 seconds' WHERE attempt_id=$1 AND state='running'",
    [id],
  );
  assert.equal(await jobs.finishJob(first, result), 'stale');
  const next = await claim();
  assert.ok(next);
  assert.notEqual(next.lease_token, first.lease_token);
  assert.equal(await jobs.finishJob(first, result), 'stale');
  assert.equal(await jobs.finishJob(next, await models.grade(next)), 'applied');
  assert.equal(await jobs.finishJob(next, result), 'stale');
  const after = await read();
  assert.equal(after.grading_state, 'scored');
  assert.equal(after.session?.ai_evaluation?.writing.status, 'scored');
  assert.equal(after.session?.ai_evaluation?.writing.tasks?.[1]?.status, 'not_attempted');
  assert.deepEqual(
    after.session?.ai_evaluation?.section_breakdown,
    before.session?.ai_evaluation?.section_breakdown,
  );
  assert.equal(
    after.session?.ai_evaluation?.total_correct,
    before.session?.ai_evaluation?.total_correct,
  );
  assert.deepEqual(after.session?.writing_drafts, before.session?.writing_drafts);
  assert.equal((await state())?.tries, 2);
  assert.equal(await claim(), null);
});

test('fallbackIsNotSuccess and manualRetry: retain drafts, back off and resume just once', async (t) => {
  const { id, state, retry, read } = await setup(t);
  const before = await read();
  const fallback = before.session?.ai_evaluation;
  assert.ok(fallback);
  const mock = t.mock.method(models, 'grade', async () => fallback);
  await jobs.runNext('grade_writing', id);
  assert.equal((await read()).grading_state, 'retryable');
  assert.equal((await state())?.last_error_code, 'INVALID_RESULT');
  assert.deepEqual((await read()).session, before.session);
  mock.mock.restore();
  ctx.config.env.AI_ENABLED = false;
  for (const delay of [60, 300, 900]) {
    const job = await state();
    assert.ok(job && Math.abs(job.seconds - delay) < 10);
    assert.equal(await jobs.claimJob('grade_writing', id), null);
    await ctx.fixtures.query(
      "UPDATE placement_jobs SET run_after=now() WHERE attempt_id=$1 AND kind='grade_writing'",
      [id],
    );
    await jobs.runNext('grade_writing', id);
  }
  assert.equal((await state())?.state, 'failed');
  ctx.config.env.AI_ENABLED = true;
  await Promise.all([retry(), retry()]);
  assert.equal((await state())?.state, 'pending');
  assert.equal((await state())?.tries, 0);
  await Promise.all([jobs.runNext('grade_writing', id), jobs.runNext('grade_writing', id)]);
  assert.equal((await state())?.state, 'done');
  assert.equal((await state())?.tries, 1);
  await assert.rejects(retry(), { status: 409 });
});

test('singleRaterTimeout: same anonymized input, retry only B and keep one provisional comparison', async (t) => {
  const { id, student, read } = await setup(t, false);
  assert.equal((await read()).grading_state, 'not_applicable');
  const original = models.rate.bind(models);
  const calls: string[] = [];
  const inputs: string[] = [];
  t.mock.method(models, 'rate', async (...args: Parameters<typeof models.rate>) => {
    const [slot, input] = args;
    calls.push(slot);
    inputs.push(JSON.stringify(input));
    if (slot === 'B' && calls.filter((x) => x === 'B').length === 1)
      throw new Error('timeout ' + student.email);
    return original(...args);
  });
  const pair = () =>
    Promise.all([jobs.runNext('rate_reading_before', id), jobs.runNext('rate_reading_before', id)]);
  await pair();
  assert.deepEqual([...calls].sort(), ['A', 'B']);
  assert.equal(new Set(inputs).size, 1);
  assert.ok(inputs[0]);
  assert.doesNotMatch(
    inputs[0],
    /student|email|draft|correct_answer|prompt|reason_vi|rater_slot|model_version/,
  );
  assert.ok(!inputs[0].includes(student.id));
  assert.equal((await jobs.crossCheck(id)).status, 'unavailable');
  const missing = (
    await ctx.db.query("SELECT * FROM placement_jobs WHERE attempt_id=$1 AND rater_slot='B'", [id])
  ).rows[0];
  assert.equal(missing?.state, 'retryable');
  assert.ok(!JSON.stringify(missing).includes(student.email));
  await ctx.fixtures.query(
    "UPDATE placement_jobs SET run_after=now() WHERE attempt_id=$1 AND rater_slot='B'",
    [id],
  );
  await pair();
  assert.equal(calls.filter((x) => x === 'A').length, 1);
  assert.equal(calls.filter((x) => x === 'B').length, 2);
  assert.ok(['agreement', 'disagreement'].includes((await jobs.crossCheck(id)).status));
  const rows = await ctx.db.query('SELECT * FROM placement_decisions WHERE attempt_id=$1', [id]);
  assert.equal(rows.rowCount, 1);
  assert.equal(rows.rows[0]?.status, 'review_required');
  assert.equal(
    (
      await ctx.db.query(
        'SELECT DISTINCT model_version FROM placement_ratings WHERE attempt_id=$1',
        [id],
      )
    ).rowCount,
    2,
  );
});

test('noFalseConsensus: reject a duplicate model, invented evidence and wrong skill', async (t) => {
  for (const override of [
    { model_version: models.identity('A') },
    { evidence_ids: ['unknown'] },
    { skill: 'speaking' },
  ]) {
    const { id } = await setup(t, false);
    const a = await jobs.claimJob('rate_reading_before', id);
    const b = await jobs.claimJob('rate_reading_before', id);
    assert.ok(a && b);
    assert.equal(a.rater_slot, 'A');
    assert.equal(b.rater_slot, 'B');
    const first = await models.rate('A', a.evidence);
    assert.equal(await jobs.finishJob(a, first), 'applied');
    await jobs.finishJob(b, { ...(await models.rate('B', b.evidence)), ...override });
    assert.equal((await jobs.crossCheck(id)).status, 'unavailable');
    assert.equal(
      (await ctx.db.query('SELECT * FROM placement_ratings WHERE attempt_id=$1', [id])).rowCount,
      1,
    );
  }
});

test('lateWriting: approved curriculum and confirmed decisions cannot be replaced', async (t) => {
  const { id, student } = await setup(t);
  const job = await jobs.claimJob('grade_writing', id);
  assert.ok(job);
  const teacher = await ctx.actor('teacher');
  await ctx.fixtures.query(
    "INSERT INTO placement_decisions(attempt_id,evidence_version,status,skill_profile,recommendation,reviewer_id,reviewed_at) VALUES($1,1,'confirmed','{}','{}',$2,now())",
    [id, teacher.id],
  );
  await ctx.fixtures.query(
    "INSERT INTO curriculum_frameworks(student_id,status,entry_cefr,target_cefr,learner_profile_json,roadmap_json,validation_report_json,provenance) VALUES($1,'approved','A2','B1','{}','{}','{}','deterministic_fallback')",
    [student.id],
  );
  assert.equal(await jobs.finishJob(job, await models.grade(job)), 'stale');
  await jobs.runNext('stage1_preview', id);
  assert.deepEqual(
    (
      await ctx.db.query('SELECT status,version FROM curriculum_frameworks WHERE student_id=$1', [
        student.id,
      ])
    ).rows,
    [{ status: 'approved', version: 1 }],
  );
});

test('preview requests coalesce per evidence revision and one preview is saved', async (t) => {
  const { id, student } = await setup(t, false);
  await Promise.all([jobs.schedule(id), jobs.schedule(id)]);
  await Promise.all([jobs.runNext('stage1_preview', id), jobs.runNext('stage1_preview', id)]);
  await jobs.schedule(id);
  assert.equal(await jobs.claimJob('stage1_preview', id), null);
  assert.deepEqual(
    (
      await ctx.db.query('SELECT status FROM curriculum_frameworks WHERE student_id=$1', [
        student.id,
      ])
    ).rows,
    [{ status: 'draft_preview' }],
  );
});

test('superseding an attempt or switching the worker off fences in-flight processing', async (t) => {
  const { id, read } = await setup(t);
  const job = await jobs.claimJob('grade_writing', id);
  assert.ok(job);
  const result = await models.grade(job);
  ctx.config.env.PLACEMENT_WORKER_ENABLED = false;
  assert.equal(await jobs.finishJob(job, result), 'stale');
  ctx.config.env.PLACEMENT_WORKER_ENABLED = true;
  await ctx.fixtures.query('UPDATE placement_attempts SET revision=revision+1 WHERE id=$1', [id]);
  assert.equal(await jobs.finishJob(job, result), 'stale');
  assert.equal((await read()).session?.ai_evaluation?.writing.status, 'pending_ai_retry');
});

test('restart: replacement worker takes an expired lease and does not hold DB locks during grading', async (t) => {
  const { id, read } = await setup(t);
  const old = await jobs.claimJob('grade_writing', id);
  assert.ok(old);
  await ctx.fixtures.query(
    "UPDATE placement_jobs SET lease_until=now()-interval '1 minute' WHERE attempt_id=$1 AND state='running'",
    [id],
  );
  const restarted = await testApp(process.env, {
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
    PLACEMENT_PILOT_ENABLED: 'false',
    PLACEMENT_WORKER_ENABLED: 'true',
    AI_ENABLED: 'true',
    AI_EXECUTION_MODE: 'fixture',
    AI_PROVIDER: 'deterministic_fixture',
    R2_STORAGE_MODE: 'disabled',
    DB_POOL_MAX: '1',
  });
  t.after(() => restarted.close());
  const worker = restarted.app.get(PlacementJobsService);
  const restartedModels = restarted.app.get(PlacementSimulators);
  const grade = restartedModels.grade.bind(restartedModels);
  let released = false;
  t.mock.method(restartedModels, 'grade', async (input: Parameters<typeof grade>[0]) => {
    await restarted.db.query(
      'SELECT 1 FROM first_conversation_assessments WHERE active_attempt_id=$1 FOR UPDATE NOWAIT',
      [id],
    );
    released = true;
    return grade(input);
  });
  await worker.runNext('grade_writing', id);
  assert.equal(released, true);
  assert.equal((await read()).grading_state, 'scored');
  assert.equal(await jobs.finishJob(old, await models.grade(old)), 'stale');
  assert.equal(await worker.runNext('grade_writing', id), false);
});

test('a late preview cannot replace a curriculum approved while the job was in flight', async (t) => {
  const { id, student } = await setup(t, false);
  const insertApproved = async () =>
    ctx.fixtures.query(
      "INSERT INTO curriculum_frameworks(student_id,status,entry_cefr,target_cefr,learner_profile_json,roadmap_json,validation_report_json,provenance) VALUES($1,'approved','A2','B1','{}','{}','{}','deterministic_fallback')",
      [student.id],
    );
  await insertApproved();
  await jobs.runNext('stage1_preview', id);
  await jobs.schedule(id);
  const previews = await ctx.db.query(
    "select state,last_error_code from placement_jobs where attempt_id=$1 and kind='stage1_preview'",
    [id],
  );
  assert.deepEqual(previews.rows, [{ state: 'superseded', last_error_code: 'STALE' }]);
  assert.equal(await jobs.runNext('stage1_preview', id), false);
  const frameworks = await ctx.db.query(
    'SELECT status,version FROM curriculum_frameworks WHERE student_id=$1',
    [student.id],
  );
  assert.deepEqual(frameworks.rows, [{ status: 'approved', version: 1 }]);
  assert.equal(
    (
      await ctx.db.query(
        "SELECT last_error_code FROM placement_jobs WHERE attempt_id=$1 AND kind='stage1_preview'",
        [id],
      )
    ).rows[0]?.last_error_code,
    'STALE',
  );
});

test('a partial or fabricated writing score is not accepted as a complete result', async (t) => {
  const { id, read } = await setup(t);
  const job = await jobs.claimJob('grade_writing', id);
  assert.ok(job);
  const result = await models.grade(job);
  const task = result.writing.tasks?.[0];
  assert.ok(task);
  task.score = null;
  assert.equal(await jobs.finishJob(job, result), 'stale');
  assert.equal((await read()).grading_state, 'retryable');
});

test('both simulated ratings can disagree without labelling the learner or revealing verdicts', async (t) => {
  const { id, read } = await setup(t, false);
  const original = models.rate.bind(models);
  t.mock.method(models, 'rate', async (...args: Parameters<typeof original>) => ({
    ...(await original(...args)),
    prediction: args[0] === 'A' ? 'pass' : 'fail',
  }));
  await Promise.all([
    jobs.runNext('rate_reading_before', id),
    jobs.runNext('rate_reading_before', id),
  ]);
  assert.equal((await jobs.crossCheck(id)).status, 'disagreement');
  const stored = (
    await ctx.db.query(
      'SELECT skill_profile,recommendation FROM placement_decisions WHERE attempt_id=$1',
      [id],
    )
  ).rows[0];
  assert.ok(stored);
  assert.doesNotMatch(JSON.stringify(stored.skill_profile), /speaking/);
  assert.doesNotMatch(
    JSON.stringify(await read()),
    /reason_vi|rater_slot|agreement|review_required|model_version/,
  );
});

test('a recovered rater retries only failed work, not its completed peer', async (t) => {
  const { id } = await setup(t, false);
  await jobs.runNext('rate_reading_before', id);
  await ctx.fixtures.query(
    "UPDATE placement_jobs SET state='failed', tries=4 WHERE attempt_id=$1 AND rater_slot='B'",
    [id],
  );
  await jobs.retryFailedRatings(id);
  assert.equal(await jobs.runNext('rate_reading_before', id), true);
  assert.equal(await jobs.runNext('rate_reading_before', id), false);
  const counts = await ctx.db.query(
    "SELECT rater_slot,tries FROM placement_jobs WHERE attempt_id=$1 AND kind='rate_reading_before' ORDER BY rater_slot",
    [id],
  );
  assert.deepEqual(counts.rows, [
    { rater_slot: 'A', tries: 1 },
    { rater_slot: 'B', tries: 1 },
  ]);
});
test('expired leases observe backoff and exhaust after four claims without another provider call', async (t) => {
  const { id, state, retry } = await setup(t);
  const claim = () => jobs.claimJob('grade_writing', id);
  for (const delay of [60, 300, 900, 0]) {
    const job = await claim();
    assert.ok(job);
    const expire = async (seconds: number) =>
      ctx.fixtures.query(
        "UPDATE placement_jobs SET lease_until=now()-$2::int*interval '1 second' WHERE attempt_id=$1 AND kind='grade_writing' AND state='running'",
        [id, seconds],
      );
    await expire(1);
    assert.equal(Boolean(await claim()), false);
    if (delay) {
      await expire(delay + 1);
    }
  }
  assert.equal((await state())?.state, 'failed');
  assert.equal((await state())?.tries, 4);
  assert.equal((await state())?.last_error_code, 'TIMEOUT');
  await retry();
  assert.equal((await claim())?.tries, 1);
});

test('an unsubmitted pilot attempt does not suppress an independent onboarding proposal', async (t) => {
  const student = await ctx.actor('student');
  ctx.config.env.PLACEMENT_STUDENT_IDS.push(student.id);
  ctx.config.env.PLACEMENT_WORKER_ENABLED = true;
  ctx.config.env.AI_ENABLED = false;
  await ctx.fixtures.query(
    `INSERT INTO first_conversation_sessions(student_id,step,assessment_mode,answers) VALUES($1,'portrait','ai_unique','{"goal":"work","capacity":{"mode":"unknown"}}')`,
    [student.id],
  );
  await ctx.app
    .get(FirstConversationAssessmentService)
    .update(student, { action: 'start', mode: 'ai_unique' }, randomUUID());
  const trigger = t.mock.method(
    ctx.app.get(CurriculumPlannerService),
    'generateStage1Framework',
    async () => ({}),
  );
  const conversation = ctx.app.get(FirstConversationService);
  const session = await conversation.get(student);
  assert.ok(session.available);
  await conversation.update(student, { action: 'confirm', version: session.version }, randomUUID());
  assert.equal(trigger.mock.callCount(), 1);
});
