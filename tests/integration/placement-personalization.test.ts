import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { LiveOpenAiCompatibleAdapter } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { PlacementRatersService } from '../../apps/api/src/modules/first-conversation/placement-raters.service';
import { test, before, after } from 'node:test';
import { objectBody, testApp } from '../helpers/test-app';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import { expectedAnswersForAiExam } from '../../apps/api/src/modules/first-conversation/ai-assessment.policy';
import type { AiExamSnapshotV2 } from '../../apps/api/src/modules/first-conversation/ai-assessment.types';
import { CurriculumPlannerService } from '../../apps/api/src/modules/pce/application/curriculum-planner.service';
import { PceApprovalService } from '../../apps/api/src/modules/pce/application/pce-approval.service';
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
async function setup(online = true) {
  const student = await ctx.actor('student'),
    teacher = await ctx.actor('teacher');
  const course = randomUUID(),
    enrollment = randomUUID(),
    availability = randomUUID(),
    lesson = randomUUID();
  await ctx.fixtures.query(
    "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'English at work',8,1200000)",
    [course, 'WK-' + course.slice(0, 8)],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd)
 VALUES($1,$2,$3,$4,'English at work',8,1200000)`,
    [enrollment, student.id, teacher.id, course],
  );
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,'2026-10-20T09:00Z','2026-10-20T10:00Z')`,
    [availability, teacher.id],
  );
  await ctx.fixtures.query(
    "INSERT INTO lessons(id,enrollment_id,availability_id,starts_at) VALUES($1,$2,$3,'2026-10-20T09:00Z')",
    [lesson, enrollment, availability],
  );
  let id: string | null = null,
    rev = 0;
  if (online) {
    await ctx.fixtures.query(
      `INSERT INTO first_conversation_sessions(student_id,step,assessment_mode,answers) VALUES($1,'portrait','ai_unique','{"goal":"work"}')`,
      [student.id],
    );
    const service = ctx.app.get(FirstConversationAssessmentService);
    await service.update(student, { action: 'start', mode: 'ai_unique' }, randomUUID());
    const initial = await service.get(student);
    assert.ok(initial.session && initial.attempt_id);
    const snapshot = (
      await ctx.fixtures.query<{ ai_exam_snapshot: AiExamSnapshotV2 }>(
        'SELECT ai_exam_snapshot FROM first_conversation_assessments WHERE student_id=$1',
        [student.id],
      )
    ).rows[0]?.ai_exam_snapshot;
    assert.ok(snapshot);
    await service.update(
      student,
      {
        action: 'submit_ai_assessment',
        version: initial.session.version,
        responses: expectedAnswersForAiExam(snapshot, student.id),
        writing_drafts: { task1: '', task2: '' },
      },
      randomUUID(),
    );
    id = initial.attempt_id;
    rev = 1;
  }
  const tutor = await ctx.client(teacher);
  const route = '/api/v1/lessons/' + lesson + '/placement-';
  async function post(suffix: string, body: unknown) {
    const res = await tutor.request('POST', route + suffix, body, {
      'Idempotency-Key': randomUUID(),
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return objectBody(res.body);
  }
  async function observe(skill: 'reading' | 'speaking', pass: boolean, transfer = false) {
    const fields =
      skill === 'reading'
        ? transfer
          ? { day: 'Monday', time: '09:15' }
          : { day: 'Thursday', time: '14:30' }
        : transfer
          ? { day: 'Tuesday', time: '16:00' }
          : { day: 'Friday', time: '10:00' };
    const row = await post('observations', {
      attempt_id: id,
      expected_revision: rev,
      skill,
      phase: transfer ? 'transfer' : 'independent',
      task_version: skill + (transfer ? '-transfer' : '') + '-v1',
      fields: pass ? fields : { ...fields, time: 'private incorrect time' },
      support: [],
    });
    id = String(row.attempt_id);
    rev = Number(row.revision);
  }
  const confirm = () =>
    post('decision', {
      attempt_id: id,
      evidence_version: rev,
      action: 'confirm',
      rationale: 'private teacher note',
    });
  const planner = ctx.app.get(CurriculumPlannerService),
    approval = ctx.app.get(PceApprovalService);
  const draft = () => planner.triggerStage2Module1(enrollment, student.id);
  const moduleRow = async (mid: string) =>
    objectBody(
      (
        await ctx.db.query(
          'SELECT m.version,m.status,m.title,l.plan_json FROM curriculum_modules m JOIN curriculum_lessons l ON l.module_id=m.id WHERE m.id=$1 ORDER BY lesson_index LIMIT 1',
          [mid],
        )
      ).rows[0],
    );
  const approve = async (mid: string) =>
    approval.reviewModule(teacher, mid, {
      version: Number((await moduleRow(mid)).version),
      action: 'approve',
    });
  const view = async () => objectBody((await tutor.request('GET', route + 'verification')).body);
  return {
    student,
    teacher,
    lesson,
    enrollment,
    observe,
    confirm,
    planner,
    draft,
    moduleRow,
    approve,
    view,
    attempt: () => String(id),
  };
}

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
  let invalid = true,
    confirm = false;
  const mock = t.mock.method(
    LiveOpenAiCompatibleAdapter.prototype,
    'generateStructuredJson',
    async function (
      this: InstanceType<typeof LiveOpenAiCompatibleAdapter>,
      prompt: { user: string },
    ) {
      calls.push({ model: this.model, input: prompt.user });
      const input = objectBody(JSON.parse(prompt.user));
      if (confirm && this.model === 'model-a') await f.confirm();
      const field = objectBody((input.fields as unknown[])[0]);
      return {
        parsedContent: {
          skill: input.skill,
          prediction: this.model === 'model-a' ? 'pass' : 'fail',
          priority: input.skill,
          evidence_ids: [invalid && this.model === 'model-b' ? 'invented' : field.id],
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
    assert.notEqual(calls[0]?.model, calls[1]?.model);
    const ratings = async () =>
      (
        await ctx.db.query(
          'SELECT phase,rater_slot,prediction FROM placement_ratings WHERE attempt_id=$1 ORDER BY phase,rater_slot',
          [f.attempt()],
        )
      ).rows;
    assert.equal((await ratings()).length, 1);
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
    assert.equal((await ratings()).length, 4);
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
