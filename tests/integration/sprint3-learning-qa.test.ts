import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { stageSummaryOutput } from '../../apps/api/src/modules/learning/presentation/stage-progress.contract';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { objectBody, testApp, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

async function seedEnrollmentAndLesson(baseIso: string, lessonStartIso: string) {
  ctx.clock.instant = new Date(baseIso);
  const admin = await ctx.actor('admin');
  const student = await ctx.actor('student');
  const mentor = await ctx.actor('teacher');
  const academics = ctx.app.get(AcademicsService);
  const course = await academics.createCourse(admin, {
    code: `S3-${randomUUID().slice(0, 8)}`,
    title: 'Sprint 3 Learning QA Course',
    package_units: 10,
    price_vnd: 1_000_000,
    onboarding_policy: 'flexible',
  });
  const enrollment = await academics.createEnrollment(admin, {
    student_id: student.id,
    mentor_id: mentor.id,
    course_id: course.id,
  });
  const billing = ctx.app.get(BillingService);
  const payment = await billing.create(
    admin,
    {
      enrollment_id: enrollment.id,
      amount_vnd: 1_000_000,
      credit_units: 10,
      method: 'cash',
      reference: randomUUID(),
    },
    randomUUID(),
  );
  await billing.action(
    admin,
    valueId(payment.body),
    { version: 1, reason: 'Confirmed' },
    'confirm',
    randomUUID(),
  );
  const a = await ctx.client(admin);
  const s = await ctx.client(student);
  const m = await ctx.client(mentor);

  const lessonEndIso = new Date(Date.parse(lessonStartIso) + 3_600_000).toISOString();
  const avail = await ctx.app.get(AvailabilityService).create(mentor, {
    teacher_id: mentor.id,
    starts_at: lessonStartIso,
    ends_at: lessonEndIso,
  });
  const booked = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollment.id,
      availability_id: avail.id,
      starts_at: lessonStartIso,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  const lessonId = valueId(booked.body);
  return { admin, student, mentor, a, s, m, enrollment, lessonId };
}

test('F3.1: editing lesson notes preserves item UUIDs, avoids FSRS card duplication, and syncs cards on write-path', async () => {
  const f = await seedEnrollmentAndLesson('2026-10-25T00:00:00Z', '2026-10-26T08:00:00Z');

  // Initial note save with 2 error items and 2 takeaways
  const put1 = await f.m.request('PUT', `/api/v1/lessons/${f.lessonId}/notes`, {
    summary: 'Initial lesson summary',
    strengths: 'Good fluency',
    improvements: 'Past tense verbs',
    error_items: [
      {
        category: 'grammar',
        learner_expression: 'I go yesterday',
        corrected_expression: 'I went yesterday',
        explanation: 'Use past simple',
      },
      {
        category: 'pronunciation',
        learner_expression: 'wery nice',
        corrected_expression: 'very nice',
        explanation: 'Practice /v/',
      },
    ],
    takeaways: [
      { phrase: 'circle back', usage_note: 'Revisit a topic later' },
      { phrase: 'touch base', usage_note: 'Check in briefly' },
    ],
    version: 0,
  });
  assert.equal(put1.status, 200, JSON.stringify(put1.body));
  const note1 = put1.body as {
    version: number;
    error_items: Array<{ id: string; sequence_no: number }>;
    takeaways: Array<{ id: string; sequence_no: number }>;
  };
  assert.equal(note1.error_items.length, 2);
  assert.equal(note1.takeaways.length, 2);
  const err1Id = note1.error_items[0]?.id;
  const err2Id = note1.error_items[1]?.id;
  const take1Id = note1.takeaways[0]?.id;
  const take2Id = note1.takeaways[1]?.id;
  assert.ok(err1Id && err2Id && take1Id && take2Id);

  // Write-path sync: ai_practice_review_cards rows must exist IMMEDIATELY without calling GET /ai-practice/review-cards!
  const cardsAfterPut1 = await ctx.fixtures.query<{
    id: string;
    source_type: string;
    source_id: string;
  }>(
    `SELECT id, source_type, source_id FROM ai_practice_review_cards WHERE enrollment_id=$1 ORDER BY source_type, source_id`,
    [f.enrollment.id],
  );
  assert.equal(
    cardsAfterPut1.rows.length,
    4,
    `Expected 4 synced review cards immediately after note put, got ${cardsAfterPut1.rows.length}`,
  );

  // Dashboard teaching-context due_review_count must also be fresh immediately (4)
  const tcRes = await f.m.request('GET', `/api/v1/enrollments/${f.enrollment.id}/teaching-context`);
  assert.equal(tcRes.status, 200);
  const tcBody = tcRes.body as { recent_practice_summary: { due_review_count: number } };
  assert.equal(tcBody.recent_practice_summary.due_review_count, 4);

  // Edit summary + fix typo in item 1 + trim item 2 (1 error item, 1 takeaway remaining)
  const put2 = await f.m.request('PUT', `/api/v1/lessons/${f.lessonId}/notes`, {
    summary: 'Edited summary fixing typo',
    strengths: 'Great fluency',
    improvements: 'Past tense verbs',
    error_items: [
      {
        category: 'grammar',
        learner_expression: 'I go yesterday',
        corrected_expression: 'I went yesterday.',
        explanation: 'Use past simple tense',
      },
    ],
    takeaways: [{ phrase: 'circle back', usage_note: 'Revisit a topic later in meetings' }],
    version: note1.version,
  });
  assert.equal(put2.status, 200, JSON.stringify(put2.body));
  const note2 = put2.body as {
    version: number;
    error_items: Array<{ id: string; sequence_no: number }>;
    takeaways: Array<{ id: string; sequence_no: number }>;
  };
  assert.equal(note2.error_items.length, 1);
  assert.equal(note2.takeaways.length, 1);
  // Existing sequence_no=1 items MUST keep their exact original UUIDs!
  assert.equal(note2.error_items[0]?.id, err1Id, 'error_items[0].id must be preserved on edit');
  assert.equal(note2.takeaways[0]?.id, take1Id, 'takeaways[0].id must be preserved on edit');

  // Calling GET /ai-practice/review-cards must NOT duplicate cards for preserved items
  const listRes = await f.s.request(
    'GET',
    `/api/v1/ai-practice/review-cards?enrollment_id=${f.enrollment.id}`,
  );
  assert.equal(listRes.status, 200, JSON.stringify(listRes.body));
  const cardsAfterEdit = await ctx.fixtures.query<{
    id: string;
    source_type: string;
    source_id: string;
  }>(`SELECT id, source_type, source_id FROM ai_practice_review_cards WHERE enrollment_id=$1`, [
    f.enrollment.id,
  ]);
  // Still 4 total cards (no duplicate created for sequence_no=1 error or takeaway!)
  assert.equal(cardsAfterEdit.rows.length, 4);
  assert.equal(
    cardsAfterEdit.rows.filter((r) => r.source_id === err1Id).length,
    1,
    'Preserved error item must have exactly 1 FSRS card',
  );
  assert.equal(
    cardsAfterEdit.rows.filter((r) => r.source_id === take1Id).length,
    1,
    'Preserved takeaway must have exactly 1 FSRS card',
  );

  // Adding a new sequence_no=2 item gets a fresh UUID and syncs as a 5th card
  const put3 = await f.m.request('PUT', `/api/v1/lessons/${f.lessonId}/notes`, {
    summary: 'Added second error item',
    strengths: 'Great fluency',
    improvements: 'Past tense verbs',
    error_items: [
      {
        category: 'grammar',
        learner_expression: 'I go yesterday',
        corrected_expression: 'I went yesterday.',
        explanation: 'Use past simple tense',
      },
      {
        category: 'vocabulary',
        learner_expression: 'do a mistake',
        corrected_expression: 'make a mistake',
        explanation: 'Collocation',
      },
    ],
    takeaways: [{ phrase: 'circle back', usage_note: 'Revisit a topic later in meetings' }],
    version: note2.version,
  });
  assert.equal(put3.status, 200);
  const note3 = objectBody(put3.body) as {
    error_items: Array<{ id: string }>;
  };
  assert.equal(note3.error_items[0]?.id, err1Id);
  assert.notEqual(note3.error_items[1]?.id, err2Id);
  const cardsAfterPut3 = await ctx.fixtures.query<{ id: string }>(
    `SELECT id FROM ai_practice_review_cards WHERE enrollment_id=$1`,
    [f.enrollment.id],
  );
  assert.equal(cardsAfterPut3.rows.length, 5);
});

test('F3.2: late stage completion does not suggest accelerated, skill_gap preserves parent goal_requirement on last step, and hasSkillGap traverses lineage with required_attainment check', async () => {
  const f = await seedEnrollmentAndLesson('2026-11-01T00:00:00Z', '2026-11-01T08:00:00Z');

  // Create plan with 3 stages:
  // stage 1 (listening): target 2026-11-02 (will complete LATE on 2026-11-04)
  // stage 2 (reading): goal_requirement required_attainment='with_support' (with_support evidence must NOT trigger skill_gap!)
  // stage 3 (speaking): goal_requirement required_attainment='independent', min_evidence_count=2 (with_support MUST trigger skill_gap, and survive 1:1 pace_delay lineage!)
  const planRes = await f.m.request(
    'POST',
    `/api/v1/enrollments/${f.enrollment.id}/learning-plans`,
    {
      goal: 'F3.2 pace and lineage test',
      base_plan_id: null,
      base_version: 0,
      items: [
        {
          skill: 'listening',
          objective: 'Stage 1 listening',
          target_score: 70,
          target_date: '2026-11-02',
        },
        {
          skill: 'reading',
          objective: 'Stage 2 reading with support',
          target_score: 75,
          target_date: '2026-11-20',
          goal_requirement: { min_evidence_count: 1, required_attainment: 'with_support' },
        },
        {
          skill: 'speaking',
          objective: 'Stage 3 speaking independent',
          target_score: 80,
          target_date: '2026-11-25',
          goal_requirement: { min_evidence_count: 2, required_attainment: 'independent' },
        },
      ],
    },
  );
  assert.equal(planRes.status, 201, JSON.stringify(planRes.body));
  const planId = valueId(planRes.body);
  const planItems = (planRes.body as { items: Array<{ id: string }> }).items;
  const [stage1, stage2, stage3] = planItems;
  assert.ok(stage1 && stage2 && stage3);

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

  // Link lesson to stage2 & stage3, then complete lesson on 2026-11-04 (2 days AFTER stage 1 target_date 2026-11-02!)
  assert.equal(
    (
      await f.m.request('PUT', `/api/v1/lessons/${f.lessonId}/learning-goals`, {
        version: 1,
        item_ids: [stage2.id, stage3.id],
      })
    ).status,
    200,
  );
  ctx.clock.instant = new Date('2026-11-04T05:00:00Z');
  const mLate = await ctx.client(f.mentor);
  assert.equal(
    (
      await mLate.request(
        'POST',
        `/api/v1/lessons/${f.lessonId}/completions`,
        { attendance: 'attended', summary: 'Completed lesson on Nov 4', version: 2 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );

  // Complete stage 1 LATE (Nov 4 > Nov 2). Remaining stages (Nov 20, Nov 25) are NOT overdue.
  assert.equal(
    (
      await mLate.request('PUT', `/api/v1/learning-plans/${planId}/stage-progress/${stage1.id}`, {
        status: 'completed',
        reason: 'Completed 2 days late',
        version: 0,
      })
    ).status,
    200,
  );
  const afterLateComplete = await mLate.request(
    'GET',
    `/api/v1/learning-plans/${planId}/stage-progress`,
  );
  assert.equal(afterLateComplete.status, 200);
  const parsedLate = stageSummaryOutput.parse(afterLateComplete.body);
  assert.equal(
    parsedLate.suggested_mode,
    null,
    'Late completion must NOT falsely suggest accelerated',
  );
  assert.deepEqual(parsedLate.learning_pace, {
    on_time_completed: 0,
    late_completed: 1,
    status: 'slow',
  });

  // Record with_support evidence on stage 2 (whose required_attainment IS 'with_support') -> must NOT flag skill_gap!
  assert.equal(
    (
      await mLate.request(
        'POST',
        `/api/v1/learning-plan-items/${stage2.id}/evidence`,
        {
          source_kind: 'lesson',
          source_id: f.lessonId,
          source_version: 1,
          attainment: 'with_support',
          comment: 'Met with_support requirement',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    201,
  );
  const afterSupportMet = stageSummaryOutput.parse(
    (await mLate.request('GET', `/api/v1/learning-plans/${planId}/stage-progress`)).body,
  );
  assert.equal(
    afterSupportMet.suggested_mode,
    null,
    'with_support evidence on a stage requiring with_support must NOT trigger skill_gap',
  );

  // Record with_support evidence on stage 3 (whose required_attainment is 'independent') -> MUST trigger skill_gap!
  assert.equal(
    (
      await mLate.request(
        'POST',
        `/api/v1/learning-plan-items/${stage3.id}/evidence`,
        {
          source_kind: 'lesson',
          source_id: f.lessonId,
          source_version: 1,
          attainment: 'with_support',
          comment: 'Still needs support for independent speaking goal',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    201,
  );
  const afterSupportGap = stageSummaryOutput.parse(
    (await mLate.request('GET', `/api/v1/learning-plans/${planId}/stage-progress`)).body,
  );
  assert.equal(afterSupportGap.suggested_mode, 'skill_gap');

  // Adapt via pace_delay (1:1 lineage) -> publish rev 2 -> hasSkillGap MUST traverse learning_item_lineage!
  const delayDraftRes = await mLate.request(
    'POST',
    `/api/v1/learning-plans/${planId}/adaptations`,
    {
      mode: 'pace_delay',
      base_plan_id: planId,
      base_version: 2,
      shift_days: 7,
      reason: 'Shift remaining milestones by 1 week',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(delayDraftRes.status, 201, JSON.stringify(delayDraftRes.body));
  const rev2 = delayDraftRes.body as {
    id: string;
    version: number;
    items: Array<{ id: string; skill: string; goal_requirement: unknown }>;
  };
  assert.equal(
    (
      await mLate.request(
        'POST',
        `/api/v1/learning-plans/${rev2.id}/publications`,
        { version: rev2.version },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  const rev2Progress = stageSummaryOutput.parse(
    (await mLate.request('GET', `/api/v1/learning-plans/${rev2.id}/stage-progress`)).body,
  );
  assert.equal(
    rev2Progress.suggested_mode,
    'skill_gap',
    'hasSkillGap must traverse learning_item_lineage across 1:1 plan revisions',
  );

  // Now split rev2's speaking item via skill_gap -> last remedial step MUST preserve goal_requirement!
  const rev2Speaking = rev2.items.find((i) => i.skill === 'speaking');
  assert.ok(rev2Speaking);
  const splitRes = await mLate.request(
    'POST',
    `/api/v1/learning-plans/${rev2.id}/adaptations`,
    {
      mode: 'skill_gap',
      base_plan_id: rev2.id,
      base_version: rev2.version + 1,
      split_item_id: rev2Speaking.id,
      remedial_steps: [
        { objective: 'Remedial 1: outline', target_score: 72, target_date: '2026-12-01' },
        {
          objective: 'Remedial 2: independent delivery',
          target_score: 80,
          target_date: '2026-12-05',
        },
      ],
      shift_days: 0,
      reason: 'Break down speaking goal',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(splitRes.status, 201, JSON.stringify(splitRes.body));
  const rev3 = splitRes.body as {
    items: Array<{ objective: string; goal_requirement: unknown }>;
  };
  const rem1 = rev3.items.find((i) => i.objective === 'Remedial 1: outline');
  const rem2 = rev3.items.find((i) => i.objective === 'Remedial 2: independent delivery');
  assert.equal(rem1?.goal_requirement, null);
  assert.deepEqual(rem2?.goal_requirement, {
    min_evidence_count: 2,
    required_attainment: 'independent',
  });
});
