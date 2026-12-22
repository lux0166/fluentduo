import { PceAsyncTriggerService } from '../../apps/api/src/modules/pce/application/pce-async-trigger.service';
import { placementClass } from '../helpers/placement-class';
import { PceApprovalService } from '../../apps/api/src/modules/pce/application/pce-approval.service';
import { randomUUID } from 'node:crypto';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import assert from 'node:assert/strict';
import { LiveOpenAiCompatibleAdapter } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { PlacementJobsService } from '../../apps/api/src/modules/first-conversation/placement-jobs.service';
import { PlacementRatersService } from '../../apps/api/src/modules/first-conversation/placement-raters.service';
import { test, before, after } from 'node:test';
import { objectBody, testApp } from '../helpers/test-app';
import { PlansService } from '../../apps/api/src/modules/learning/application/plans.service';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp(process.env, {
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'disabled',
    R2_STORAGE_MODE: 'disabled',
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
    PLACEMENT_PILOT_ENABLED: 'true',
    PLACEMENT_EVIDENCE_ENABLED: 'true',
    PLACEMENT_WORKER_ENABLED: 'false',
  });
});
after(async () => ctx?.close());
const setup = (online = true) => placementClass(ctx, online);

test('sameScoreDifferentPlan, recognitionIsNotSpeech and publishedPlanStable for curriculum approval', async () => {
  const targets = [];
  for (const skill of ['reading', 'speaking']) {
    const f = await setup();
    const preview = await f.planner.generateStage1Framework(f.student.id);
    const row = (
      await ctx.db.query('SELECT learner_profile_json FROM curriculum_frameworks WHERE id=$1', [
        preview.framework_id,
      ])
    ).rows[0];
    assert.equal(objectBody(objectBody(row?.learner_profile_json).skill_scores).speaking, null);
    const pending = await f.draft();
    assert.ok(objectBody((await f.moduleRow(pending.module_id)).plan_json).warm_up);
    await assert.rejects(f.approve(pending.module_id), { status: 409 });
    await f.observe('reading', skill !== 'reading');
    await f.observe('speaking', skill !== 'speaking');
    const provisional = objectBody((await f.view()).recommendation);
    if (skill === 'speaking') {
      assert.equal(provisional.task_id, 'recheck-speaking');
      await f.observe('speaking', false, true);
    }
    await f.confirm();
    const rec = objectBody((await f.view()).recommendation);
    assert.equal(rec.source, 'rules');
    assert.equal(rec.task_id, skill === 'reading' ? 'read-changes' : 'confirm-aloud');
    assert.ok(rec.teacher_reason);
    targets.push(rec.success_criterion);
    await assert.rejects(f.approve(pending.module_id), { status: 409 });
    const module = await f.draft();
    const pendingView = await ctx.app
      .get(PceApprovalService)
      .getStudentRoadmap(f.student, { enrollment_id: f.enrollment });
    assert.doesNotMatch(JSON.stringify(pendingView), new RegExp(String(rec.task_id)));
    const data = await f.moduleRow(module.module_id);
    assert.equal(data.title, rec.title);
    const details = objectBody(data.plan_json);
    assert.equal((details.focus_skills as string[])[0], skill);
    assert.ok((details.core_tasks as string[]).includes(String(rec.activity)));
    assert.doesNotMatch(JSON.stringify(details), /private|attempt_id|evidence_ids/);
    const practice = await ctx.db.query(
      `SELECT i.payload_json FROM learning_packages p JOIN learning_package_items i ON i.package_id=p.id
      WHERE p.module_id=$1 AND p.review_status='pending_review' AND p.package_type='practice'
      AND i.payload_json->>'prompt'=$2`,
      [module.module_id, rec.activity],
    );
    assert.equal(practice.rowCount, 1);
    const published = await f.approve(module.module_id);
    assert.ok(published.synced_plan_id);
    const approvedRoadmap = await ctx.app
      .get(PceApprovalService)
      .getStudentRoadmap(f.student, { enrollment_id: f.enrollment });
    const first = objectBody(
      (objectBody(approvedRoadmap.framework?.roadmap).module_outlines as unknown[])[0],
    );
    assert.equal(first.title, rec.title);
    assert.doesNotMatch(
      JSON.stringify(approvedRoadmap),
      /private teacher note|private incorrect time|observation_ids|evidence_ids/,
    );
    const frozen = await f.moduleRow(module.module_id);
    await assert.rejects(f.draft(), { status: 409 });
    await ctx.app.get(FirstConversationAssessmentService).get(f.student);
    await f.planner.generateStage1Framework(f.student.id, { forceRefresh: true });
    assert.deepEqual(await f.moduleRow(module.module_id), frozen);
    assert.equal(
      (
        await ctx.db.query('SELECT status FROM learning_plans WHERE id=$1', [
          published.synced_plan_id,
        ])
      ).rows[0]?.status,
      'published',
    );
  }
  assert.equal(targets[0], targets[1]);
});

const manual = {
  goal: 'Confirm the meeting',
  items: [
    {
      skill: 'reading' as const,
      objective: 'Read a notice',
      target_date: null,
      target_score: null,
    },
  ],
};
test('manual publication requires the exact confirmed decision and a fresh teacher edit', async () => {
  const f = await setup();
  const plans = ctx.app.get(PlansService);
  const draft = await plans.create(f.teacher, f.enrollment, {
    ...manual,
    base_plan_id: null,
    base_version: 0,
  });
  const publish = (version: number) =>
    plans.publish(f.teacher, draft.id, { version }, randomUUID());
  await assert.rejects(publish(draft.version), { status: 409 });
  await f.observe('reading', true);
  await f.observe('speaking', true);
  await f.confirm();
  await assert.rejects(publish(draft.version), { status: 409 });
  const edited = await plans.edit(f.teacher, draft.id, { ...manual, version: draft.version });
  await publish(edited.version);
  assert.equal(
    (await ctx.db.query('SELECT status FROM learning_plans WHERE id=$1', [draft.id])).rows[0]
      ?.status,
    'published',
  );
});
test('approving first module keeps the published teacher plan for the same verified decision', async () => {
  const f = await setup();
  await f.observe('reading', true);
  await f.observe('speaking', false);
  await f.confirm();
  const plans = ctx.app.get(PlansService);
  const draft = await plans.create(f.teacher, f.enrollment, {
    ...manual,
    items: [
      ...manual.items,
      {
        skill: 'speaking',
        objective: 'Nói lại lịch cho người nghe',
        target_date: null,
        target_score: 80,
      },
      { skill: 'writing', objective: 'Viết thư xác nhận', target_date: null, target_score: null },
    ],
    base_plan_id: null,
    base_version: 0,
  });
  await plans.publish(f.teacher, draft.id, { version: draft.version }, randomUUID());
  const snapshot = async () =>
    (
      await ctx.db.query(
        `SELECT p.id, p.goal, p.revision, i.id item_id, i.skill, i.objective, i.target_score
    FROM learning_plans p JOIN learning_plan_items i ON i.plan_id=p.id
    WHERE p.enrollment_id=$1 AND p.status='published' ORDER BY i.sequence_no`,
        [f.enrollment],
      )
    ).rows;
  const before = await snapshot();
  assert.equal(before.length, 3);
  const module = await f.draft();
  const evidence = objectBody((await f.view()).recommendation);
  const lessons = (
    await ctx.db.query(
      `SELECT title, plan_json FROM curriculum_lessons WHERE module_id=$1 ORDER BY lesson_index`,
      [module.module_id],
    )
  ).rows;
  assert.ok(lessons.length >= 3);
  for (const lesson of lessons) {
    const plan = objectBody(lesson.plan_json);
    assert.deepEqual(plan.focus_skills, [evidence.skill]);
    assert.doesNotMatch(
      JSON.stringify([lesson.title, plan.core_tasks, plan.warm_up, plan.homework_hint]),
      /warm-up|confirm-aloud|recheck-speaking/,
    );
  }
  const published = await f.approve(module.module_id);
  assert.equal(published.synced_plan_id, draft.id);
  assert.deepEqual(await snapshot(), before);
  assert.equal((await f.moduleRow(module.module_id)).status, 'approved');
});

test('direct entry uses transfer evidence and legacy enrollments remain available', async () => {
  const legacy = await setup(false);
  const plans = ctx.app.get(PlansService);
  const draft = await plans.create(legacy.teacher, legacy.enrollment, {
    ...manual,
    base_plan_id: null,
    base_version: 0,
  });
  await plans.publish(legacy.teacher, draft.id, { version: draft.version }, randomUUID());
  const f = await setup(false);
  ctx.config.env.PLACEMENT_STUDENT_IDS.push(f.student.id);
  await f.observe('reading', true);
  await f.observe('speaking', true);
  await f.observe('reading', true, true);
  await f.observe('speaking', true, true);
  await f.confirm();
  assert.equal(objectBody((await f.view()).recommendation).task_id, 'conditional-schedule');
  const module = await f.draft();
  await ctx.app.get(PceApprovalService).reviewModule(f.teacher, module.module_id, {
    action: 'approve',
    version: Number((await f.moduleRow(module.module_id)).version),
    learning_objectives: ['X'],
    topics: [],
  });
});

test('strict placement channels reject unverifiable model aliases without changing legacy adapters', async () => {
  const call = (strict: boolean, model?: string) =>
    new LiveOpenAiCompatibleAdapter(
      'https://api.example.invalid/v1/chat/completions',
      'test-test-test',
      'model-a',
      2000,
      async () => Response.json({ model, choices: [{ message: { content: '{"ok":true}' } }] }),
      undefined,
      { maxRetries: 0, requireExactModel: strict },
    ).generateStructuredJson({
      system: 'test',
      user: 'test',
      schemaName: 'test',
      jsonSchema: { type: 'object' },
    });
  await call(false, 'canonical');
  await call(true, 'model-a');
  await assert.rejects(call(true, 'canonical'), { code: 'AI_INVALID_OUTPUT' });
  await assert.rejects(call(true), { code: 'AI_INVALID_OUTPUT' });
});

test('blindRatings, unknownEvidenceRejected and staleRater use the same redacted input and preserve teacher control', async (t) => {
  const f = await setup();

  const raters = ctx.app.get(PlacementRatersService);
  const calls: { model: string; input: string }[] = [];
  const requests: { jsonSchema: unknown }[] = [];
  let invalid = true,
    confirm = false;
  const mock = t.mock.method(
    LiveOpenAiCompatibleAdapter.prototype,
    'generateStructuredJson',
    async function (
      this: InstanceType<typeof LiveOpenAiCompatibleAdapter>,
      prompt: { user: string; jsonSchema: unknown },
    ) {
      requests.push(prompt);
      calls.push({ model: this.model, input: prompt.user });
      const input = objectBody(JSON.parse(prompt.user));
      if (confirm && this.model === 'model-a') await f.confirm();
      const field = objectBody((input.fields as unknown[])[0]);
      return {
        parsedContent: {
          skill: input.skill,
          prediction: this.model === 'model-a' ? 'pass' : 'fail',
          priority: input.skill,
          evidence_ids: input.independent
            ? ['reading-day', 'reading-time']
            : [invalid && this.model === 'model-b' ? 'invented' : field.id],
          next_task_id:
            input.skill === 'reading' ? 'verify-office-reading' : 'verify-office-speaking',
          reason_vi: 'Dự đoán riêng của ' + this.model,
        },
        model: this.model,
        usage: {},
      };
    },
  );
  const old = { ...ctx.config.env };
  Object.assign(ctx.config.env, {
    AI_EXECUTION_MODE: 'live',
    AI_ENABLED: true,
    PLACEMENT_WORKER_ENABLED: true,
    PLACEMENT_RATERS_LIVE: true,
    PLACEMENT_RATER_A_URL: 'https://a.example.invalid/v1',
    PLACEMENT_RATER_A_KEY: 'test-only-a',
    PLACEMENT_RATER_A_MODEL: 'model-a',
    PLACEMENT_RATER_B_URL: 'https://b.example.invalid/v1',
    PLACEMENT_RATER_B_KEY: 'test-only-b',
    PLACEMENT_RATER_B_MODEL: 'model-b',
  });
  try {
    await raters.run(f.attempt(), 'before', 'reading');
    assert.equal(calls.length, 0);
    await ctx.fixtures.query(
      `INSERT INTO ai_consents(enrollment_id,student_id,allowed,version,updated_by)
 VALUES($1,$2,true,1,$2) ON CONFLICT(enrollment_id) DO UPDATE SET allowed=true`,
      [f.enrollment, f.student.id],
    );
    const listed = ctx.config.env.PLACEMENT_STUDENT_IDS;
    ctx.config.env.PLACEMENT_STUDENT_IDS = [];
    await raters.drain();
    await raters.run(f.attempt(), 'before', 'reading');
    assert.equal(calls.length, 0, 'revoked QA access blocks both scheduled and direct calls');
    ctx.config.env.PLACEMENT_STUDENT_IDS = listed;
    ctx.config.env.PLACEMENT_RATERS_LIVE = false;
    const jobs = ctx.app.get(PlacementJobsService);
    assert.equal(
      await jobs.claimJob('rate_reading_before', f.attempt()),
      null,
      'paused live grading preserves retry budget',
    );
    ctx.config.env.PLACEMENT_RATERS_LIVE = true;
    // Eight older attempts waiting for consent must not starve a consented pair.
    for (let n = 0; n < 8; n++) {
      const student = await ctx.actor('student');
      await ctx.fixtures.query(
        `WITH a AS (INSERT INTO placement_attempts(student_id,source) VALUES($1,'direct') RETURNING id)
        INSERT INTO placement_jobs(attempt_id,kind,input_revision,rater_slot,run_after)
        SELECT id,'rate_reading_after',0,'A',now()-interval '1 day' FROM a`,
        [student.id],
      );
    }
    await ctx.fixtures.query(
      `INSERT INTO placement_jobs(attempt_id,kind,input_revision,rater_slot)
      VALUES($1,'rate_reading_before',0,'A'),($1,'rate_reading_before',0,'B') ON CONFLICT DO NOTHING`,
      [f.attempt()],
    );
    await raters.drain();
    assert.equal(mock.mock.callCount(), 2);
    assert.equal(calls[0]?.input, calls[1]?.input);
    assert.ok(calls[0]);
    const quiz = JSON.parse(calls[0].input);
    assert.equal(quiz.quiz.answered, quiz.fields.length);
    assert.equal(quiz.quiz.correct, quiz.fields.length);
    assert.equal(quiz.independent, null);
    assert.notEqual(calls[0]?.model, calls[1]?.model);
    const ratings = async () =>
      (
        await ctx.db.query(
          'SELECT phase,rater_slot,prediction,reason_vi FROM placement_ratings WHERE attempt_id=$1 ORDER BY phase,rater_slot',
          [f.attempt()],
        )
      ).rows;
    assert.equal((await ratings()).length, 1);
    assert.equal(
      (
        await ctx.db.query(
          "SELECT last_error_code FROM placement_jobs WHERE attempt_id=$1 AND kind='rate_reading_before' AND rater_slot='B'",
          [f.attempt()],
        )
      ).rows[0]?.last_error_code,
      'RATING_EVIDENCE_INVALID',
    );
    invalid = false;
    await ctx.fixtures.query('UPDATE placement_jobs SET run_after=now() WHERE attempt_id=$1', [
      f.attempt(),
    ]);
    await raters.run(f.attempt(), 'before', 'reading');
    assert.equal(mock.mock.callCount(), 3);
    assert.equal((await ratings()).length, 2);
    assert.equal((await f.view()).online, undefined);
    await f.observe('reading', false);
    await f.observe('speaking', true);
    await raters.run(f.attempt(), 'after', 'reading');
    assert.equal(calls[3]?.input, calls[4]?.input);
    assert.ok(calls[3]);
    const observed = JSON.parse(calls[3].input);
    assert.deepEqual(observed.independent, {
      required: ['day', 'time'],
      required_correct: 1,
      correct: 1,
      total: 4,
      completed: false,
    });
    assert.equal(
      observed.fields.find((item: { id: string }) => item.id === 'reading-time').correct,
      false,
    );
    const evidence = objectBody(
      objectBody(objectBody(requests[3]?.jsonSchema).properties).evidence_ids,
    );
    assert.deepEqual(objectBody(evidence.items).enum, ['reading-day', 'reading-time']);
    assert.equal(evidence.minItems, 2);
    assert.equal(evidence.maxItems, 2);
    assert.equal((await ratings()).length, 4);
    for (const row of await ratings()) {
      assert.doesNotMatch(row.reason_vi, /Dự đoán riêng|model-/);
      assert.ok(row.reason_vi.includes(`Đọc đúng ${quiz.quiz.correct}/${quiz.quiz.total}`));
      if (row.phase === 'after') {
        assert.match(row.reason_vi, /Tự làm đúng 1\/4/);
        assert.match(row.reason_vi, /ngày đúng, giờ chưa đúng/);
      }
    }
    for (const c of calls) {
      assert.ok(!c.input.includes(f.student.id) && !c.input.includes(f.attempt()));
      assert.doesNotMatch(
        c.input,
        /private|model-|reason_vi|prediction|transfer|user_answer|correct_answer/,
      );
    }
    await f.observe('reading', true, true);
    const visible = await f.view();
    assert.equal(objectBody(visible.recommendation).ai_state, 'disagreement');
    assert.equal(objectBody(visible.online).simulation, false);
    confirm = true;
    await raters.drain();
    assert.equal(mock.mock.callCount(), 7);
    assert.equal(
      (await ratings()).filter((row) => row.phase === 'after' && row.rater_slot === 'A').length,
      1,
    );
    const discarded = await ctx.db.query(
      "select state,last_error_code,lease_token from placement_jobs where attempt_id=$1 and kind='rate_speaking_after' and rater_slot='A'",
      [f.attempt()],
    );
    assert.deepEqual(discarded.rows, [
      { state: 'superseded', last_error_code: 'STALE', lease_token: null },
    ]);
    await raters.drain();
    assert.equal(mock.mock.callCount(), 7);
    assert.equal((await f.view()).status, 'confirmed');
  } finally {
    Object.assign(ctx.config.env, old);
    ctx.config.env.PLACEMENT_RATERS_LIVE = false;
  }
});

test('direct pilot list gates the first publication while flags off preserve existing manual publication', async () => {
  const f = await setup(false);
  const old = ctx.config.env.PLACEMENT_STUDENT_IDS;
  ctx.config.env.PLACEMENT_STUDENT_IDS = [f.student.id];
  try {
    const plans = ctx.app.get(PlansService);
    const draft = await plans.create(f.teacher, f.enrollment, {
      ...manual,
      base_plan_id: null,
      base_version: 0,
    });
    const publish = () =>
      plans.publish(f.teacher, draft.id, { version: draft.version }, randomUUID());
    await assert.rejects(publish(), { status: 409 });
    ctx.config.env.PLACEMENT_EVIDENCE_ENABLED = false;
    await publish();
  } finally {
    ctx.config.env.PLACEMENT_EVIDENCE_ENABLED = true;
    ctx.config.env.PLACEMENT_STUDENT_IDS = old;
  }
});
test('perfect online submission cannot bypass either challenge and conflicting transfer changes the lesson', async () => {
  const f = await setup();
  ctx.config.env.PLACEMENT_CHALLENGE_STUDENT_IDS = [f.student.id];
  await f.observe('reading', true);
  await f.observe('speaking', true);
  const state = await f.view();
  assert.equal((state.required as unknown[]).length, 2);
  const tutor = await ctx.client(f.teacher);
  const call = (op: string, body: unknown) =>
    tutor.request('POST', '/api/v1/lessons/' + f.lesson + '/placement-' + op, body, {
      'Idempotency-Key': randomUUID(),
    });
  const confirm = async () =>
    call('decision', {
      attempt_id: f.attempt(),
      evidence_version: (await f.view()).revision,
      action: 'confirm',
      rationale: 'Reviewed both skills',
    });
  assert.equal((await confirm()).status, 409);
  const record = async (skill: string, fields: Record<string, string>) => {
    const response = await call('observations', {
      attempt_id: f.attempt(),
      expected_revision: (await f.view()).revision,
      skill,
      phase: 'transfer',
      task_version: skill + '-transfer-v2',
      fields,
      support: [],
    });
    assert.equal(response.status, 200);
  };
  await record('reading', { day: 'Friday', time: '10:30' });
  assert.equal((await confirm()).status, 409);
  await record('speaking', { day: 'Tuesday', time: '15:45' });
  const rec = objectBody((await f.view()).recommendation);
  assert.equal(rec.task_id, 'recheck-reading');
  assert.ok(rec.material);
  assert.equal((await confirm()).status, 200);
  const module = await f.draft();
  const plan = objectBody((await f.moduleRow(module.module_id)).plan_json);
  assert.ok((plan.core_tasks as string[]).includes(String(rec.material)));
});

test('a confirmed pilot enrollment refreshes only the initial, unpublished module once', async () => {
  const f = await setup();
  await ctx.fixtures.query(
    `INSERT INTO enrollment_requests(id,student_id,course_id,mentor_id,status,enrollment_id,reviewed_by,approved_at,request_kind)
 SELECT $1,student_id,course_id,mentor_id,'approved',id,student_id,now(),'trial' FROM enrollments WHERE id=$2`,
    [randomUUID(), f.enrollment],
  );
  const worker = ctx.app.get(PlacementJobsService);
  const pce = ctx.app.get(PceAsyncTriggerService);
  const initial = await pce.triggerStage2Module1(f.enrollment, f.student.id);
  await pce.drain();
  const mid = String(
    (
      await ctx.db.query('SELECT result_module_id FROM pce_generation_jobs WHERE id=$1', [
        initial.job_id,
      ])
    ).rows[0]?.result_module_id,
  );
  const version = Number((await f.moduleRow(mid)).version);
  await f.observe('reading', true);
  await f.observe('speaking', false);
  await f.observe('speaking', false, true);
  await f.confirm();
  const prior = ctx.config.env.PLACEMENT_WORKER_ENABLED;
  ctx.config.env.PLACEMENT_WORKER_ENABLED = true;
  try {
    await worker.drain();
    await pce.drain();
    assert.equal(Number((await f.moduleRow(mid)).version), version + 1);
    await worker.drain();
    await pce.drain();
    assert.equal(Number((await f.moduleRow(mid)).version), version + 1);
    await f.approve(mid);
    await worker.drain();
    await pce.drain();
    assert.equal((await f.moduleRow(mid)).status, 'approved');
  } finally {
    ctx.config.env.PLACEMENT_WORKER_ENABLED = prior;
  }
});
