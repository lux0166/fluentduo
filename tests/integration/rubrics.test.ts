import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { rubricsListOutput } from '../../apps/api/src/modules/learning/presentation/rubric.contract';
import { stageSummaryOutput } from '../../apps/api/src/modules/learning/presentation/stage-progress.contract';
import { testApp, objectBody, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

async function setupEnrollment() {
  const admin = await ctx.actor('admin'),
    mentor = await ctx.actor('teacher'),
    student = await ctx.actor('student'),
    outsider = await ctx.actor('student');
  const a = await ctx.client(admin),
    m = await ctx.client(mentor),
    s = await ctx.client(student),
    o = await ctx.client(outsider);
  const course = await a.request('POST', '/api/v1/courses', {
    code: `RB-${randomUUID().slice(0, 8)}`,
    title: 'IELTS & Communication Track',
    package_units: 8,
    price_vnd: 2400000,
  });
  assert.equal(course.status, 201, JSON.stringify(course.body));
  const enrollment = await a.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: student.id,
      mentor_id: mentor.id,
      course_id: valueId(course.body),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollment.status, 201, JSON.stringify(enrollment.body));
  return {
    admin,
    mentor,
    student,
    a,
    m,
    s,
    o,
    enrollmentId: valueId(enrollment.body),
  };
}

test('GET /api/v1/rubrics requires auth, returns active rubrics with criteria, and supports include_inactive=true', async () => {
  const unauth = await fetch(`${ctx.base}/api/v1/rubrics`);
  assert.equal(unauth.status, 401);

  const student = await ctx.client(await ctx.actor('student'));
  const activeRes = await student.request('GET', '/api/v1/rubrics');
  assert.equal(activeRes.status, 200, JSON.stringify(activeRes.body));
  const active = rubricsListOutput.parse(activeRes.body);
  assert.deepEqual(
    active.items.map((item) => item.version),
    ['internal-v1', 'general-comm-v1', 'ielts-academic-v1'],
  );
  const general = active.items.find((item) => item.version === 'general-comm-v1');
  const ielts = active.items.find((item) => item.version === 'ielts-academic-v1');
  assert.equal(general?.criteria.length, 16);
  assert.equal(ielts?.criteria.length, 20);
  assert.equal(ielts?.review_status, 'pending_specialist_review');

  const allRes = await student.request('GET', '/api/v1/rubrics?include_inactive=true');
  assert.equal(allRes.status, 200);
  const all = rubricsListOutput.parse(allRes.body);
  assert.ok(all.items.some((item) => item.version === 'historical-demo-v0' && !item.active));

  const badQuery = await student.request('GET', '/api/v1/rubrics?unknown=1');
  assert.equal(badQuery.status, 422);
});

test('IELTS & General rubrics validate scale, task selection, criterion completeness, corrections, and cross-rubric progress isolation', async () => {
  const f = await setupEnrollment();
  const catalog = rubricsListOutput.parse((await f.m.request('GET', '/api/v1/rubrics')).body).items;
  const ielts = catalog.find((item) => item.version === 'ielts-academic-v1');
  const general = catalog.find((item) => item.version === 'general-comm-v1');
  assert.ok(ielts && general);

  const wTask1 = ielts.criteria.filter((c) => c.task_code === 'ielts_writing_task1');
  const wTask2 = ielts.criteria.filter((c) => c.task_code === 'ielts_writing_task2');
  const lCrit = ielts.criteria.filter((c) => c.task_code === 'ielts_listening_academic');
  const sCrit = ielts.criteria.filter((c) => c.task_code === 'ielts_speaking_full');
  const rCrit = ielts.criteria.filter((c) => c.task_code === 'ielts_reading_academic');
  assert.equal(wTask1.length, 4);
  assert.equal(wTask2.length, 4);

  // Reject invalid step (6.3 on 0.5 step)
  const badStep = await f.m.request('POST', '/api/v1/assessments', {
    enrollment_id: f.enrollmentId,
    rubric_version: 'ielts-academic-v1',
    scores: [{ skill: 'listening', score: 6.3, rationale: '' }],
    comment: '',
  });
  assert.equal(badStep.status, 422);
  assert.equal(objectBody(badStep.body).code, 'INVALID_RUBRIC_SCORE');

  // Reject mixed Writing Task 1 + Task 2 criteria
  const mixedTasks = await f.m.request('POST', '/api/v1/assessments', {
    enrollment_id: f.enrollmentId,
    rubric_version: 'ielts-academic-v1',
    scores: [],
    criterion_scores: [
      { criterion_id: wTask1[0]?.id, score: 6, rationale: '' },
      { criterion_id: wTask2[1]?.id, score: 6.5, rationale: '' },
    ],
    comment: '',
  });
  assert.equal(mixedTasks.status, 422);
  assert.equal(objectBody(mixedTasks.body).code, 'MIXED_RUBRIC_TASKS');

  // Reject foreign criterion from general-comm-v1
  const foreignCriterion = await f.m.request('POST', '/api/v1/assessments', {
    enrollment_id: f.enrollmentId,
    rubric_version: 'ielts-academic-v1',
    scores: [],
    criterion_scores: [{ criterion_id: general.criteria[0]?.id, score: 6, rationale: '' }],
    comment: '',
  });
  assert.equal(foreignCriterion.status, 422);
  assert.equal(objectBody(foreignCriterion.body).code, 'INVALID_CRITERION');

  // Partial draft computes only writing from task 2 criteria; never fabricates other 3 skills
  const partialDraft = await f.m.request('POST', '/api/v1/assessments', {
    enrollment_id: f.enrollmentId,
    rubric_version: 'ielts-academic-v1',
    scores: [],
    criterion_scores: [
      { criterion_id: wTask2[0]?.id, score: 6, rationale: 'Clear position' },
      { criterion_id: wTask2[1]?.id, score: 6.5, rationale: 'Cohesive' },
      { criterion_id: wTask2[2]?.id, score: 7, rationale: 'Good lexis' },
      { criterion_id: wTask2[3]?.id, score: 6.5, rationale: 'Complex clauses' },
    ],
    comment: 'Partial IELTS draft',
  });
  assert.equal(partialDraft.status, 201, JSON.stringify(partialDraft.body));
  const draftId = valueId(partialDraft.body);
  const partialParsed = z
    .object({
      scores: z.array(z.object({ skill: z.string(), score: z.number() })),
      criterion_scores: z.array(z.object({ criterion_id: z.uuid(), task_code: z.string() })),
    })
    .parse(partialDraft.body);
  assert.deepEqual(
    partialParsed.scores,
    [{ skill: 'writing', score: 6.5, rationale: undefined }].map(({ skill, score }) => ({
      skill,
      score,
    })),
  );
  assert.equal(partialParsed.criterion_scores.length, 4);

  // Publishing partial draft fails
  const prematurePublish = await f.m.request(
    'POST',
    `/api/v1/assessments/${draftId}/publications`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(prematurePublish.status, 422);

  // Mismatched manual score against criterion average is rejected
  const mismatch = await f.m.request('PATCH', `/api/v1/assessments/${draftId}`, {
    version: 1,
    scores: [{ skill: 'writing', score: 8, rationale: '' }],
    criterion_scores: [
      { criterion_id: wTask2[0]?.id, score: 6, rationale: '' },
      { criterion_id: wTask2[1]?.id, score: 6.5, rationale: '' },
      { criterion_id: wTask2[2]?.id, score: 7, rationale: '' },
      { criterion_id: wTask2[3]?.id, score: 6.5, rationale: '' },
    ],
    comment: 'Mismatch test',
  });
  assert.equal(mismatch.status, 422);
  assert.equal(objectBody(mismatch.body).code, 'SKILL_SCORE_MISMATCH');

  // Complete all 4 skills via PATCH and publish IELTS baseline (L=5.5, S=6, R=5.5, W=6.5)
  const buildIeltsCriteria = (l: number, s: number, r: number, w: number[]) => [
    ...lCrit.map((c) => ({ criterion_id: c.id, score: l, rationale: '' })),
    ...sCrit.map((c) => ({ criterion_id: c.id, score: s, rationale: '' })),
    ...rCrit.map((c) => ({ criterion_id: c.id, score: r, rationale: '' })),
    ...wTask2.map((c, idx) => ({
      criterion_id: c.id,
      score: w[idx] ?? 6,
      rationale: `W criterion ${idx + 1}`,
    })),
  ];
  const completedDraft = await f.m.request('PATCH', `/api/v1/assessments/${draftId}`, {
    version: 1,
    scores: [],
    criterion_scores: buildIeltsCriteria(5.5, 6, 5.5, [6, 6, 6.5, 6.5]),
    comment: 'IELTS baseline',
  });
  assert.equal(completedDraft.status, 200, JSON.stringify(completedDraft.body));
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/assessments/${draftId}/publications`,
        { version: 2 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  // Create & publish a second IELTS assessment later in time (within 12h session window)
  ctx.clock.instant = new Date('2026-10-24T01:00:00Z');
  const secondIelts = await f.m.request('POST', '/api/v1/assessments', {
    enrollment_id: f.enrollmentId,
    rubric_version: 'ielts-academic-v1',
    scores: [],
    criterion_scores: buildIeltsCriteria(7, 6.5, 7, [7, 7, 7.5, 7.5]),
    comment: 'IELTS follow-up',
  });
  assert.equal(secondIelts.status, 201);
  const secondIeltsId = valueId(secondIelts.body);
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/assessments/${secondIeltsId}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  // Create & publish an internal-v1 assessment and a general-comm-v1 assessment on the SAME enrollment
  const internalRes = await f.m.request('POST', '/api/v1/assessments', {
    enrollment_id: f.enrollmentId,
    rubric_version: 'internal-v1',
    scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
      skill,
      score: 90,
      rationale: '',
    })),
    comment: 'Internal check',
  });
  assert.equal(internalRes.status, 201);
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/assessments/${valueId(internalRes.body)}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const generalCrit = ['listening', 'speaking', 'reading', 'writing'].flatMap((skill) =>
    general.criteria
      .filter((c) => c.skill === skill)
      .map((c, idx) => ({
        criterion_id: c.id,
        score: idx === 3 ? 76 : idx === 0 ? 70 : idx === 1 ? 75 : 80,
        rationale: '',
      })),
  );
  const generalRes = await f.m.request('POST', '/api/v1/assessments', {
    enrollment_id: f.enrollmentId,
    rubric_version: 'general-comm-v1',
    scores: [],
    criterion_scores: generalCrit,
    comment: 'General comm check',
  });
  assert.equal(generalRes.status, 201, JSON.stringify(generalRes.body));
  const generalId = valueId(generalRes.body);
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/assessments/${generalId}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  const generalFetched = await f.s.request('GET', `/api/v1/assessments/${generalId}`);
  assert.equal(generalFetched.status, 200);
  assert.ok(
    z
      .object({
        scores: z.array(z.object({ score: z.literal(75) })).length(4),
        overall_score: z.literal(75),
        cefr_level: z.literal('B2'),
      })
      .parse(generalFetched.body),
  );
  const ieltsFetched = await f.s.request('GET', `/api/v1/assessments/${secondIeltsId}`);
  assert.equal(ieltsFetched.status, 200);
  const parsedIeltsFetched = z
    .object({
      overall_score: z.number(),
      cefr_level: z.enum(['Pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1', 'C2']),
    })
    .parse(ieltsFetched.body);
  assert.ok(parsedIeltsFetched.overall_score >= 0 && parsedIeltsFetched.overall_score <= 9);

  // Verify progress isolation per rubric_version
  const ieltsProgress = await f.s.request(
    'GET',
    `/api/v1/enrollments/${f.enrollmentId}/progress?rubric_version=ielts-academic-v1`,
  );
  assert.equal(ieltsProgress.status, 200);
  const parsedIeltsProg = z
    .object({
      rubric_version: z.literal('ielts-academic-v1'),
      rubric: z.object({ unit_label: z.literal('band'), scale_max: z.literal(9) }),
      comparison_available: z.literal(true),
      skills: z.array(z.object({ skill: z.string(), delta: z.number() })),
    })
    .parse(ieltsProgress.body);
  assert.equal(parsedIeltsProg.skills.find((s) => s.skill === 'listening')?.delta, 1.5);
  assert.equal(parsedIeltsProg.skills.find((s) => s.skill === 'writing')?.delta, 1);

  const internalProgress = await f.s.request(
    'GET',
    `/api/v1/enrollments/${f.enrollmentId}/progress?rubric_version=internal-v1`,
  );
  assert.equal(internalProgress.status, 200);
  assert.equal(objectBody(internalProgress.body).comparison_available, false);

  // Unknown rubric_version -> 422 for member, 404 for outsider
  assert.equal(
    (
      await f.s.request(
        'GET',
        `/api/v1/enrollments/${f.enrollmentId}/progress?rubric_version=nonexistent`,
      )
    ).status,
    422,
  );
  assert.equal(
    (
      await f.o.request(
        'GET',
        `/api/v1/enrollments/${f.enrollmentId}/progress?rubric_version=nonexistent`,
      )
    ).status,
    404,
  );

  // Correction on published IELTS assessment preserves original criterion_scores
  const correction = await f.m.request('POST', `/api/v1/assessments/${draftId}/corrections`, {
    reason: 'Re-scored listening section',
    scores: [],
    criterion_scores: buildIeltsCriteria(6, 6, 5.5, [6, 6, 6.5, 6.5]),
    comment: 'Corrected IELTS baseline',
  });
  assert.equal(correction.status, 201, JSON.stringify(correction.body));
  const correctionId = valueId(correction.body);
  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/assessments/${correctionId}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  const originalAfter = await f.s.request('GET', `/api/v1/assessments/${draftId}`);
  assert.equal(originalAfter.status, 200);
  assert.equal(
    z
      .object({ scores: z.array(z.object({ skill: z.string(), score: z.number() })) })
      .parse(originalAfter.body)
      .scores.find((s) => s.skill === 'listening')?.score,
    5.5,
  );

  const updatedProgress = await f.s.request(
    'GET',
    `/api/v1/enrollments/${f.enrollmentId}/progress?rubric_version=ielts-academic-v1`,
  );
  assert.equal(
    z
      .object({ skills: z.array(z.object({ skill: z.string(), delta: z.number() })) })
      .parse(updatedProgress.body)
      .skills.find((s) => s.skill === 'listening')?.delta,
    1,
  );

  // Reassessment checkpoint on IELTS cannot complete with internal-v1; succeeds with same-rubric IELTS
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
  const checkpoint = await f.m.request(
    'POST',
    `/api/v1/enrollments/${f.enrollmentId}/reassessment-checkpoints`,
    {
      baseline_assessment_id: draftId,
      trigger_kind: 'date',
      due_date: '2026-10-25',
      completed_lessons: null,
      reason: 'IELTS reassessment',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(checkpoint.status, 201, JSON.stringify(checkpoint.body));
  const checkpointId = valueId(checkpoint.body);

  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/reassessment-checkpoints/${checkpointId}/completions`,
        { assessment_id: valueId(internalRes.body) },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    409,
  );
  const cpDone = await f.m.request(
    'POST',
    `/api/v1/reassessment-checkpoints/${checkpointId}/completions`,
    { assessment_id: secondIeltsId },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cpDone.status, 200, JSON.stringify(cpDone.body));
  const cpParsed = z
    .object({
      rubric: z.object({ unit_label: z.literal('band') }),
      comparison: z.object({
        rubric: z.object({ unit_label: z.literal('band') }),
        skills: z.array(z.object({ skill: z.string(), delta: z.number() })),
      }),
    })
    .parse(cpDone.body);
  assert.equal(cpParsed.comparison.skills.find((s) => s.skill === 'listening')?.delta, 1);
  ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
});

test('learning goal requirements enforce qualifying evidence counts across lineage and return 409 GOAL_EVIDENCE_REQUIRED', async () => {
  const f = await setupEnrollment();
  const plan = await f.m.request('POST', `/api/v1/enrollments/${f.enrollmentId}/learning-plans`, {
    goal: 'Master IELTS Task 2 essays',
    base_plan_id: null,
    base_version: 0,
    items: [
      {
        skill: 'writing',
        objective: 'Write coherent Task 2 argument paragraphs',
        target_score: 7,
        target_date: '2026-12-01',
        goal_requirement: {
          min_evidence_count: 2,
          required_attainment: 'independent',
        },
      },
    ],
  });
  assert.equal(plan.status, 201, JSON.stringify(plan.body));
  const planId = valueId(plan.body);
  const item1Id = z.object({ items: z.array(z.object({ id: z.uuid() })) }).parse(plan.body)
    .items[0]?.id;
  assert.ok(item1Id);

  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/learning-plans/${planId}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  // 0 evidence -> blocked with 409 GOAL_EVIDENCE_REQUIRED
  const blocked0 = await f.m.request(
    'PUT',
    `/api/v1/learning-plans/${planId}/stage-progress/${item1Id}`,
    { status: 'completed', reason: 'Premature completion', version: 0 },
  );
  assert.equal(blocked0.status, 409);
  assert.equal(objectBody(blocked0.body).code, 'GOAL_EVIDENCE_REQUIRED');

  // Create two assignments & submissions to record 1 with_support and 1 independent evidence
  const recordSubmissionEvidence = async (
    itemId: string,
    attainment: 'with_support' | 'independent',
    title: string,
  ) => {
    const asg = await f.m.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      title,
      instructions: 'Write 250 words',
      due_at: '2026-11-01T00:00:00Z',
    });
    assert.equal(asg.status, 201);
    const asgId = valueId(asg.body);
    assert.equal(
      (
        await f.m.request('PUT', `/api/v1/assignments/${asgId}/learning-goals`, {
          version: 1,
          item_ids: [itemId],
        })
      ).status,
      200,
    );
    const sub = await f.s.request('PUT', `/api/v1/assignments/${asgId}/submission`, {
      answer_text: `Essay body for ${title}`,
      answer_url: null,
      version: 0,
    });
    assert.equal(sub.status, 201);
    const subId = valueId(sub.body);
    assert.equal(
      (
        await f.m.request('POST', `/api/v1/submissions/${subId}/reviews`, {
          score: 75,
          feedback: 'Reviewed',
          version: 1,
        })
      ).status,
      200,
    );
    const ev = await f.m.request(
      'POST',
      `/api/v1/learning-plan-items/${itemId}/evidence`,
      {
        source_kind: 'submission',
        source_id: subId,
        source_version: 2,
        attainment,
        comment: `Evidence (${attainment})`,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(ev.status, 201);
  };

  await recordSubmissionEvidence(item1Id, 'with_support', 'Draft 1');
  await recordSubmissionEvidence(item1Id, 'independent', 'Draft 2');

  const stage1 = stageSummaryOutput.parse(
    (await f.m.request('GET', `/api/v1/learning-plans/${planId}/stage-progress`)).body,
  );
  assert.equal(stage1.items[0]?.qualifying_evidence_count, 1);
  assert.deepEqual(stage1.items[0]?.goal_requirement, {
    min_evidence_count: 2,
    required_attainment: 'independent',
  });

  // Still only 1 independent (with_support does not count) -> 409 GOAL_EVIDENCE_REQUIRED
  const blocked1 = await f.m.request(
    'PUT',
    `/api/v1/learning-plans/${planId}/stage-progress/${item1Id}`,
    { status: 'completed', reason: 'Only 1 independent', version: 0 },
  );
  assert.equal(blocked1.status, 409);
  assert.equal(objectBody(blocked1.body).code, 'GOAL_EVIDENCE_REQUIRED');

  // Adapt plan -> preserves goal_requirement and lineage
  const adapted = await f.m.request(
    'POST',
    `/api/v1/learning-plans/${planId}/adaptations`,
    {
      base_plan_id: planId,
      base_version: 2,
      shift_days: 7,
      reason: 'Need one more independent essay',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(adapted.status, 201, JSON.stringify(adapted.body));
  const adaptedPlanId = valueId(adapted.body);
  const adaptedItem = z
    .object({
      items: z.array(
        z.object({
          id: z.uuid(),
          source_item_id: z.uuid().nullable(),
          goal_requirement: z
            .object({
              min_evidence_count: z.number(),
              required_attainment: z.string(),
            })
            .nullable(),
        }),
      ),
    })
    .parse(adapted.body).items[0];
  assert.ok(adaptedItem);
  assert.equal(adaptedItem.source_item_id, item1Id);
  assert.deepEqual(adaptedItem.goal_requirement, {
    min_evidence_count: 2,
    required_attainment: 'independent',
  });

  assert.equal(
    (
      await f.m.request(
        'POST',
        `/api/v1/learning-plans/${adaptedPlanId}/publications`,
        { version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  // Record 2nd independent evidence on adapted item -> lineage total = 2 -> completion succeeds!
  await recordSubmissionEvidence(adaptedItem.id, 'independent', 'Draft 3');
  const stage2 = stageSummaryOutput.parse(
    (await f.m.request('GET', `/api/v1/learning-plans/${adaptedPlanId}/stage-progress`)).body,
  );
  assert.equal(stage2.items[0]?.qualifying_evidence_count, 2);

  const completed = await f.m.request(
    'PUT',
    `/api/v1/learning-plans/${adaptedPlanId}/stage-progress/${adaptedItem.id}`,
    { status: 'completed', reason: '2 independent evidences across lineage', version: 0 },
  );
  assert.equal(completed.status, 200, JSON.stringify(completed.body));
});
