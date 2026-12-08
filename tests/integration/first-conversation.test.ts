import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { AdmissionsService } from '../../apps/api/src/modules/admissions/admissions.service';
import type { AdmissionInput } from '../../apps/api/src/modules/admissions/admissions.schemas';
import { FirstConversationService } from '../../apps/api/src/modules/first-conversation/first-conversation.service';
import type { FirstConversationInput } from '../../apps/api/src/modules/first-conversation/first-conversation.schemas';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { testApp } from '../helpers/test-app';

const endpoint = '/api/v1/student/first-conversation';
const temporaryPassword = 'First-conversation-temporary-fixture';
const motivation = 'Trình bày ý kiến trong cuộc họp.';

test('admissions invite eligible owners and the first conversation resumes and changes atomically', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());
  ctx.config.env.FIRST_CONVERSATION_ENABLED = false;
  const admissions = ctx.app.get(AdmissionsService);
  const service = ctx.app.get(FirstConversationService);
  const admin = await ctx.actor('admin');
  const existingStudent = await ctx.actor('student');

  async function approve(kind: AdmissionInput['kind']) {
    const common = {
      display_name: 'First conversation fixture',
      email: `first-conversation-${randomUUID()}@example.invalid`,
      motivation,
      availability: 'Thứ Hai',
      consent: true as const,
    };
    const submission = await admissions.submit(
      kind === 'student'
        ? { kind, ...common }
        : { kind, ...common, specialties: 'Giao tiếp', experience_years: 3 },
      randomUUID(),
    );
    const decision = await admissions.decide(admin, submission.receipt_code, {
      status: 'accepted',
      note: 'Reviewed in an isolated test',
      temporary_password: temporaryPassword,
      version: 1,
    });
    assert.ok(decision.user_id);
    return decision.user_id;
  }

  const previousStudent = await approve('student');
  ctx.config.env.FIRST_CONVERSATION_ENABLED = true;
  const teacherId = await approve('tutor');
  const owner = { ...existingStudent, id: await approve('student') };
  const teacherActor = await ctx.actor('teacher');
  const enrolledStudent = await ctx.actor('student');
  const courseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'Already Enrolled',6,1200000)`,
    [courseId, `FC-${randomUUID().slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd)
     VALUES($1,$2,$3,$4,'Already Enrolled',6,1200000)`,
    [randomUUID(), enrolledStudent.id, teacherActor.id, courseId],
  );
  const existing = await ctx.client(existingStudent);
  const enrolled = await ctx.client(enrolledStudent);
  const teacher = await ctx.client(teacherActor);
  // Non-admission active student without enrollment auto-bootstraps an onboarding session (Review Focus #3)
  const existingSession = (await existing.request('GET', endpoint)).body as Record<string, unknown>;
  assert.equal(existingSession.available, true);
  assert.equal(existingSession.step, 'goal');
  assert.equal(existingSession.goal_hint, null);
  assert.equal(existingSession.assessment_mode, 'full');
  assert.equal(existingSession.assessment_satisfied, false);
  // Already-enrolled student without a session does not auto-bootstrap onboarding
  assert.deepEqual((await enrolled.request('GET', endpoint)).body, { available: false });
  assert.equal((await teacher.request('GET', endpoint)).status, 403);
  assert.equal((await fetch(ctx.base + endpoint)).status, 401);
  assert.equal(
    (
      await enrolled.request(
        'PATCH',
        endpoint,
        { action: 'defer', version: 1 },
        {
          'idempotency-key': randomUUID(),
        },
      )
    ).status,
    404,
  );
  const excluded = await ctx.fixtures.query(
    'SELECT 1 FROM first_conversation_sessions WHERE student_id=ANY($1::uuid[])',
    [[previousStudent, teacherId, enrolledStudent.id]],
  );
  assert.equal(excluded.rowCount, 0);

  const read = async () => {
    const session = await service.get(owner);
    assert.equal(session.available, true);
    return session;
  };
  const send = (input: FirstConversationInput, key = randomUUID()) =>
    service.update(owner, input, key);
  const opening = await read();
  assert.equal(opening.step, 'goal');
  assert.equal(opening.offer_pending, true);
  assert.equal(opening.goal_hint, motivation);
  await assert.rejects(() => send({ action: 'confirm', version: 1 }), { code: 'INVALID_STATE' });

  const initialAnswer = {
    action: 'answer',
    version: 1,
    answer: { step: 'goal', goal: 'work' },
  } as const;
  const key = randomUUID();
  await send(initialAnswer, key);
  await send(initialAnswer, key);
  assert.equal((await read()).version, 2);
  assert.ok((await read()).guidance?.scenarios.some((option) => option.id === 'work_interview'));
  const replay = await ctx.fixtures.query<{ response_body: unknown }>(
    'SELECT response_body FROM idempotency_records WHERE actor_id=$1 AND key=$2',
    [owner.id, key],
  );
  assert.equal(replay.rows[0]?.response_body, null);
  await assert.rejects(() => send({ action: 'defer', version: 2 }, key), {
    code: 'IDEMPOTENCY_MISMATCH',
  });

  const draft = { step: 'scenario', scenario: 'Hỏi lại đồng nghiệp bằng tiếng Anh.' } as const;
  const concurrent = await Promise.allSettled([
    send({ action: 'defer', version: 2, draft }),
    send({ action: 'defer', version: 2, draft }),
  ]);
  assert.equal(concurrent.filter((result) => result.status === 'fulfilled').length, 1);
  const conflict = concurrent.find((result) => result.status === 'rejected');
  assert.ok(conflict?.reason instanceof AppError);
  assert.equal(conflict.reason.code, 'VERSION_CONFLICT');
  const resumed = await read();
  assert.equal(resumed.step, 'scenario');
  assert.equal(resumed.offer_pending, false);
  assert.equal(resumed.goal_hint, null);
  assert.equal(resumed.answers.scenario, draft.scenario);

  await send({ action: 'answer', version: 3, answer: draft });
  await send({
    action: 'answer',
    version: 4,
    answer: { step: 'time', capacity: { mode: 'known', days: 2, minutes: 5 } },
  });
  await send({ action: 'confirm', version: 5 });
  assert.equal((await read()).proposal?.activities.length, 2);
  assert.equal((await read()).proposal?.activities[0]?.title, 'Giới thiệu công việc của bạn');
  await send({ action: 'edit', version: 6, target: 'portrait' });
  assert.equal((await read()).proposal, null);
  assert.equal((await read()).answers.scenario, draft.scenario);
  await assert.rejects(
    () =>
      send({
        action: 'update_portrait',
        version: 7,
        answer: { ...draft, scenario_choice: 'travel_directions' },
      }),
    { code: 'VALIDATION_FAILED' },
  );
  await send({
    action: 'update_portrait',
    version: 7,
    answer: { ...draft, scenario_choice: 'work_presentation' },
  });
  assert.equal((await read()).step, 'portrait');
  assert.deepEqual((await read()).answers.capacity, { mode: 'known', days: 2, minutes: 5 });
  await send({ action: 'confirm', version: 8 });
  assert.match((await read()).proposal?.activities[0]?.title ?? '', /thuyết trình/i);
  await send({ action: 'edit', version: 9, target: 'portrait' });
  await send({ action: 'update_portrait', version: 10, answer: { step: 'goal', goal: 'explore' } });
  assert.equal((await read()).answers.scenario_choice, null);
  assert.equal((await read()).answers.scenario, draft.scenario);
  await send({
    action: 'update_portrait',
    version: 11,
    answer: { step: 'time', capacity: { mode: 'unknown' } },
  });
  await send({ action: 'confirm', version: 12 });
  assert.equal((await read()).proposal?.kind, 'optional');
  await send({ action: 'complete', version: 13 });
  assert.equal((await read()).step, 'completed');
  await assert.rejects(() => send({ action: 'edit', version: 14 }), { code: 'INVALID_STATE' });

  ctx.config.env.FIRST_CONVERSATION_ENABLED = false;
  assert.deepEqual(await service.get(owner), { available: false });
  await assert.rejects(() => send(initialAnswer, key), { code: 'NOT_FOUND' });
  ctx.config.env.FIRST_CONVERSATION_ENABLED = true;
  assert.equal((await read()).step, 'completed');
  assert.equal(
    (await ctx.fixtures.query('SELECT 1 FROM enrollments WHERE student_id=$1', [owner.id]))
      .rowCount,
    0,
  );
});

test('V3-06: multi-step onboarding progressively refines student_profiles while version=1 and preserves manual edits once version>1', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());
  ctx.config.env.FIRST_CONVERSATION_ENABLED = true;
  const student = await ctx.actor('student');
  const client = await ctx.client(student);

  // Start onboarding session
  const startRes = await client.request('GET', endpoint);
  assert.equal(startRes.status, 200);

  // Q1: goal = work -> sets initial target_description & inferred skills
  const q1 = await client.request(
    'PATCH',
    endpoint,
    { action: 'answer', version: 1, answer: { step: 'goal', goal: 'work' } },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(q1.status, 204);

  // Q2: scenario_choice = work_email -> MUST refine target_description AND preferred_skills while version = 1
  const q2 = await client.request(
    'PATCH',
    endpoint,
    {
      action: 'answer',
      version: 2,
      answer: { step: 'scenario', scenario_choice: 'work_email', scenario: '' },
    },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(q2.status, 204);

  // Q3: capacity = 3 days/week
  const q3 = await client.request(
    'PATCH',
    endpoint,
    {
      action: 'answer',
      version: 3,
      answer: { step: 'time', capacity: { mode: 'known', days: 3, minutes: 30 } },
    },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(q3.status, 204);

  const synced = (
    await ctx.fixtures.query<{
      target_description: string;
      weekly_study_goal_days: number;
      preferred_skills: string[];
      version: number;
    }>(
      'SELECT target_description, weekly_study_goal_days, preferred_skills, version FROM student_profiles WHERE user_id = $1',
      [student.id],
    )
  ).rows[0];
  assert.ok(synced);
  assert.equal(synced.target_description, 'Tiếng Anh công việc: Viết email công việc');
  assert.equal(synced.weekly_study_goal_days, 3);
  assert.deepEqual(synced.preferred_skills, ['writing']);
  assert.equal(synced.version, 1);

  // Manual student profile edit bumps version = 2 -> subsequent onboarding updates must NOT overwrite it
  const manualPatch = await client.request('PATCH', `/api/v1/students/${student.id}`, {
    target_description: 'Mục tiêu tự viết',
    weekly_study_goal_days: 6,
    preferred_skills: ['speaking'],
    version: 1,
  });
  assert.equal(manualPatch.status, 200);

  const q4 = await client.request(
    'PATCH',
    endpoint,
    {
      action: 'update_portrait',
      version: 4,
      answer: { step: 'goal', goal: 'travel' },
    },
    { 'idempotency-key': randomUUID() },
  );
  assert.equal(q4.status, 204);

  const afterManual = (
    await ctx.fixtures.query<{
      target_description: string;
      weekly_study_goal_days: number;
      preferred_skills: string[];
      version: number;
    }>(
      'SELECT target_description, weekly_study_goal_days, preferred_skills, version FROM student_profiles WHERE user_id = $1',
      [student.id],
    )
  ).rows[0];
  assert.ok(afterManual);
  assert.equal(afterManual.version, 2);
  assert.equal(afterManual.target_description, 'Mục tiêu tự viết');
  assert.equal(afterManual.weekly_study_goal_days, 6);
  assert.deepEqual(afterManual.preferred_skills, ['speaking']);
});
