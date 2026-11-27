import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { stageSummaryOutput } from '../../apps/api/src/modules/learning/presentation/stage-progress.contract';
import { teachingContextOutput } from '../../apps/api/src/modules/learning/presentation/teaching-context.contract';
import { testApp, valueId } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

async function seedFixture(baseIso: string) {
  ctx.clock.instant = new Date(baseIso);
  const admin = await ctx.actor('admin'),
    student = await ctx.actor('student'),
    mentor = await ctx.actor('teacher');
  const academics = ctx.app.get(AcademicsService);
  const course = await academics.createCourse(admin, {
    code: randomUUID(),
    title: 'Adaptive mastery course',
    package_units: 10,
    price_vnd: 1000000,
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
      amount_vnd: 1000000,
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
  return { admin, student, mentor, a, s, m, enrollment };
}

test('pace_delay preserves backward compatibility and supports anchor_missing_dates_from', async () => {
  const f = await seedFixture('2026-11-18T05:00:00Z');
  const created = await f.m.request(
    'POST',
    `/api/v1/enrollments/${f.enrollment.id}/learning-plans`,
    {
      goal: 'Giao tiếp công việc',
      base_plan_id: null,
      base_version: 0,
      items: [
        {
          skill: 'speaking',
          objective: 'Thuyết trình ngắn.',
          target_score: 75,
          target_date: '2026-11-20',
        },
        {
          skill: 'writing',
          objective: 'Viết email tổng hợp.',
          target_score: null,
          target_date: null,
        },
        {
          skill: 'reading',
          objective: 'Đọc tài liệu kỹ thuật.',
          target_score: 80,
          target_date: null,
        },
      ],
    },
  );
  assert.equal(created.status, 201);
  const planId = valueId(created.body);
  const pub = await f.m.request(
    'POST',
    `/api/v1/learning-plans/${planId}/publications`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pub.status, 200);

  // Student is denied (404 notFoundOnDenied for non-mentor)
  const forbidden = await f.s.request(
    'POST',
    `/api/v1/learning-plans/${planId}/adaptations`,
    { base_plan_id: planId, base_version: 2, shift_days: 7, reason: 'Student attempt' },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(forbidden.status, 404);

  // Cross-mode validation rejection
  const invalid = await f.m.request(
    'POST',
    `/api/v1/learning-plans/${planId}/adaptations`,
    {
      mode: 'pace_delay',
      base_plan_id: planId,
      base_version: 2,
      shift_days: 7,
      advance_days: 5,
      reason: 'Mixed mode',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(invalid.status, 422);

  // Backward compatible payload omitting mode + anchoring missing dates sequentially (+7d)
  const idemKey = randomUUID();
  const adapted = await f.m.request(
    'POST',
    `/api/v1/learning-plans/${planId}/adaptations`,
    {
      base_plan_id: planId,
      base_version: 2,
      shift_days: 4,
      anchor_missing_dates_from: '2026-11-25',
      reason: 'Dời 4 ngày và đặt mốc cho mục tiêu còn trống.',
    },
    { 'Idempotency-Key': idemKey },
  );
  assert.equal(adapted.status, 201, JSON.stringify(adapted.body));
  const draftId = valueId(adapted.body);

  // Idempotent retry yields the same draft without duplicate DB rows
  const replay = await f.m.request(
    'POST',
    `/api/v1/learning-plans/${planId}/adaptations`,
    {
      base_plan_id: planId,
      base_version: 2,
      shift_days: 4,
      anchor_missing_dates_from: '2026-11-25',
      reason: 'Dời 4 ngày và đặt mốc cho mục tiêu còn trống.',
    },
    { 'Idempotency-Key': idemKey },
  );
  assert.equal(replay.status, 201);
  assert.equal(valueId(replay.body), draftId);

  const body = adapted.body as { items: Array<{ target_date: string | null }> };
  assert.deepEqual(
    body.items.map((item) => item.target_date),
    ['2026-11-24', '2026-11-25', '2026-12-02'],
  );

  const row = await ctx.db.query<{
    mode: string;
    shift_days: number;
    focus_skill: string | null;
    source_plan_id: string;
  }>(
    'SELECT mode, shift_days, focus_skill, source_plan_id FROM learning_plan_adaptations WHERE plan_id = $1',
    [draftId],
  );
  assert.deepEqual(row.rows[0], {
    mode: 'pace_delay',
    shift_days: 4,
    focus_skill: null,
    source_plan_id: planId,
  });
});

test('skill_gap suggests from needs_practice evidence, splits target into remedial lineage steps, and tracks prior_completed_count', async () => {
  const endMs = Math.floor(Date.now() / 3_600_000) * 3_600_000;
  const startMs = endMs - 3_600_000;
  const afterCompletionMs = Date.now() + 60_000;
  const vnDatePlus = (offsetDays: number) =>
    new Date(afterCompletionMs + 7 * 3_600_000 + offsetDays * 86_400_000)
      .toISOString()
      .slice(0, 10);
  const listeningTarget = vnDatePlus(7);
  const speakingTarget = vnDatePlus(10);
  const writingTarget = vnDatePlus(14);
  const remedialDate1 = vnDatePlus(8);
  const remedialDate2 = vnDatePlus(11);
  const remedialDate3 = vnDatePlus(13);
  const shiftedWritingTarget = vnDatePlus(21);
  const f = await seedFixture(new Date(startMs - 3 * 3_600_000).toISOString());
  const startIso = new Date(startMs).toISOString();
  const endIso = new Date(endMs).toISOString();
  const avail = await ctx.app.get(AvailabilityService).create(f.mentor, {
    teacher_id: f.mentor.id,
    starts_at: startIso,
    ends_at: endIso,
  });
  const booked = await f.s.request(
    'POST',
    '/api/v1/lessons',
    { enrollment_id: f.enrollment.id, availability_id: avail.id, starts_at: startIso },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(booked.status, 201);
  const lessonId = valueId(booked.body);

  const plan = await f.m.request('POST', `/api/v1/enrollments/${f.enrollment.id}/learning-plans`, {
    goal: 'Chuẩn bị phỏng vấn tiếng Anh',
    base_plan_id: null,
    base_version: 0,
    items: [
      {
        skill: 'listening',
        objective: 'Nghe câu hỏi nhanh.',
        target_score: 70,
        target_date: listeningTarget,
      },
      {
        skill: 'speaking',
        objective: 'Trả lời theo cấu trúc STAR.',
        target_score: 80,
        target_date: speakingTarget,
      },
      {
        skill: 'writing',
        objective: 'Viết thư cảm ơn.',
        target_score: 75,
        target_date: writingTarget,
      },
    ],
  });
  const planId = valueId(plan.body);
  const items = (plan.body as { items: Array<{ id: string }> }).items;
  const [listeningItem, speakingItem, writingItem] = items;
  assert.ok(listeningItem && speakingItem && writingItem);
  const listeningId = listeningItem.id;
  const speakingId = speakingItem.id;
  const writingId = writingItem.id;

  await f.m.request(
    'POST',
    `/api/v1/learning-plans/${planId}/publications`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );

  // Mark stage 1 completed -> suggested_mode should become 'accelerated' before evidence gap is logged
  assert.equal(
    (
      await f.m.request('PUT', `/api/v1/learning-plans/${planId}/stage-progress/${listeningId}`, {
        status: 'completed',
        reason: 'Đã đạt mục tiêu nghe.',
        version: 0,
      })
    ).status,
    200,
  );
  const beforeGap = await f.m.request('GET', `/api/v1/learning-plans/${planId}/stage-progress`);
  assert.equal(stageSummaryOutput.parse(beforeGap.body).suggested_mode, 'accelerated');

  // Complete lesson and record needs_practice evidence on stage 2 (speaking)
  assert.equal(
    (
      await f.m.request('PUT', `/api/v1/lessons/${lessonId}/learning-goals`, {
        version: 1,
        item_ids: [speakingId],
      })
    ).status,
    200,
  );
  ctx.clock.instant = new Date(afterCompletionMs);
  const m2 = await ctx.client(f.mentor);
  assert.equal(
    (
      await m2.request(
        'POST',
        `/api/v1/lessons/${lessonId}/completions`,
        {
          attendance: 'attended',
          summary: 'Cần thêm luyện tập cấu trúc STAR.',
          version: 2,
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await m2.request(
        'POST',
        `/api/v1/learning-plan-items/${speakingId}/evidence`,
        {
          source_kind: 'lesson',
          source_id: lessonId,
          source_version: 1,
          attainment: 'needs_practice',
          comment: 'Cần chia nhỏ phần mở bài và dẫn chứng STAR.',
        },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    201,
  );

  // Both StageProgressService and TeachingContextService report suggested_mode='skill_gap' and prior_completed_count=0
  const stageGap = await m2.request('GET', `/api/v1/learning-plans/${planId}/stage-progress`);
  const parsedStageGap = stageSummaryOutput.parse(stageGap.body);
  assert.equal(parsedStageGap.suggested_mode, 'skill_gap');
  assert.equal(parsedStageGap.prior_completed_count, 0);

  const tcGap = await m2.request('GET', `/api/v1/enrollments/${f.enrollment.id}/teaching-context`);
  const parsedTcGap = teachingContextOutput.parse(tcGap.body);
  assert.equal(parsedTcGap.current_plan?.progress.suggested_mode, 'skill_gap');
  assert.equal(parsedTcGap.current_plan?.progress.prior_completed_count, 0);

  // Reject splitting completed stage
  const splitCompleted = await m2.request(
    'POST',
    `/api/v1/learning-plans/${planId}/adaptations`,
    {
      mode: 'skill_gap',
      base_plan_id: planId,
      base_version: 2,
      split_item_id: listeningId,
      remedial_steps: [
        { objective: 'Bước 1', target_score: 70, target_date: null },
        { objective: 'Bước 2', target_score: 75, target_date: null },
      ],
      reason: 'Thử tách mục đã xong',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(splitCompleted.status, 409);

  // Valid skill_gap adaptation splitting speaking into 3 remedial steps + shifting writing by 7d
  const adapted = await m2.request(
    'POST',
    `/api/v1/learning-plans/${planId}/adaptations`,
    {
      mode: 'skill_gap',
      base_plan_id: planId,
      base_version: 2,
      split_item_id: speakingId,
      remedial_steps: [
        {
          objective: 'Nêu bối cảnh Situation-Task ngắn gọn',
          target_score: 72,
          target_date: remedialDate1,
        },
        { objective: 'Trình bày Action có số liệu', target_score: 76, target_date: remedialDate2 },
        { objective: 'Chốt Result mạch lạc', target_score: 80, target_date: remedialDate3 },
      ],
      shift_days: 7,
      reason: 'Chia nhỏ kỹ năng nói sau bằng chứng cần luyện thêm.',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(adapted.status, 201, JSON.stringify(adapted.body));
  const draft = adapted.body as {
    id: string;
    version: number;
    items: Array<{
      id: string;
      skill: string;
      source_item_id: string | null;
      target_date: string | null;
    }>;
  };
  assert.equal(draft.items.length, 4);
  assert.deepEqual(
    draft.items.map((item) => [item.skill, item.source_item_id, item.target_date]),
    [
      ['speaking', speakingId, remedialDate1],
      ['speaking', speakingId, remedialDate2],
      ['speaking', speakingId, remedialDate3],
      ['writing', writingId, shiftedWritingTarget],
    ],
  );

  // Verify learning_plan_adaptations & learning-history audit metadata
  const adaptRow = await ctx.db.query<{
    mode: string;
    shift_days: number;
    focus_skill: string | null;
  }>('SELECT mode, shift_days, focus_skill FROM learning_plan_adaptations WHERE plan_id = $1', [
    draft.id,
  ]);
  assert.deepEqual(adaptRow.rows[0], {
    mode: 'skill_gap',
    shift_days: 7,
    focus_skill: 'speaking',
  });

  const history = await m2.request(
    'GET',
    `/api/v1/enrollments/${f.enrollment.id}/learning-history?entity_type=learning_plan&entity_id=${draft.id}`,
  );
  assert.equal(history.status, 200);
  const adaptedEvent = (
    history.body as { items: Array<{ action: string; safe_metadata: Record<string, unknown> }> }
  ).items.find((e) => e.action === 'learning_plan.adapted');
  assert.equal(adaptedEvent?.safe_metadata.mode, 'skill_gap');
  assert.equal(adaptedEvent?.safe_metadata.focus_skill, 'speaking');
  assert.equal(adaptedEvent?.safe_metadata.shift_days, 7);

  // Publish draft -> StageProgressService and TeachingContextService report prior_completed_count = 1!
  assert.equal(
    (
      await m2.request(
        'POST',
        `/api/v1/learning-plans/${draft.id}/publications`,
        { version: draft.version },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  const afterPubStage = await m2.request(
    'GET',
    `/api/v1/learning-plans/${draft.id}/stage-progress`,
  );
  assert.equal(stageSummaryOutput.parse(afterPubStage.body).prior_completed_count, 1);
  assert.equal(stageSummaryOutput.parse(afterPubStage.body).suggested_mode, null);

  const afterPubTc = await m2.request(
    'GET',
    `/api/v1/enrollments/${f.enrollment.id}/teaching-context`,
  );
  assert.equal(
    teachingContextOutput.parse(afterPubTc.body).current_plan?.progress.prior_completed_count,
    1,
  );
});

test('accelerated clamps early target_date >= today VN, clamps score <= 100, and stores negative shift_days', async () => {
  const f = await seedFixture('2026-11-18T10:00:00Z'); // 17:00 VN on 2026-11-18
  const plan = await f.m.request('POST', `/api/v1/enrollments/${f.enrollment.id}/learning-plans`, {
    goal: 'Tăng tốc mục tiêu IELTS',
    base_plan_id: null,
    base_version: 0,
    items: [
      {
        skill: 'reading',
        objective: 'Đọc hiểu nhanh.',
        target_score: 95,
        target_date: '2026-11-22',
      },
      {
        skill: 'listening',
        objective: 'Nghe bài giảng.',
        target_score: 80,
        target_date: '2026-12-05',
      },
      {
        skill: 'writing',
        objective: 'Viết luận học thuật.',
        target_score: null,
        target_date: null,
      },
    ],
  });
  const planId = valueId(plan.body);
  await f.m.request(
    'POST',
    `/api/v1/learning-plans/${planId}/publications`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );

  const accelerated = await f.m.request(
    'POST',
    `/api/v1/learning-plans/${planId}/adaptations`,
    {
      mode: 'accelerated',
      base_plan_id: planId,
      base_version: 2,
      advance_days: 10,
      target_score_boost: 10,
      reason: 'Học viên vượt tiến độ.',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(accelerated.status, 201, JSON.stringify(accelerated.body));
  const draft = accelerated.body as {
    id: string;
    items: Array<{ target_score: number | null; target_date: string | null }>;
  };
  assert.deepEqual(
    draft.items.map((item) => [item.target_score, item.target_date]),
    [
      [100, '2026-11-18'],
      [90, '2026-11-25'],
      [null, null],
    ],
  );

  const row = await ctx.db.query<{ mode: string; shift_days: number; focus_skill: string | null }>(
    'SELECT mode, shift_days, focus_skill FROM learning_plan_adaptations WHERE plan_id = $1',
    [draft.id],
  );
  assert.deepEqual(row.rows[0], {
    mode: 'accelerated',
    shift_days: -10,
    focus_skill: null,
  });
});
