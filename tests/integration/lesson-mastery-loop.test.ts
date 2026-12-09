import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { NotificationsService } from '../../apps/api/src/modules/notifications/notifications.service';
import { AvailabilityService } from '../../apps/api/src/modules/scheduling/availability.service';
import { BillingService } from '../../apps/api/src/modules/billing/billing.service';
import { teachingContextOutput } from '../../apps/api/src/modules/learning/presentation/teaching-context.contract';
import { testApp, objectBody, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

async function fixture(baseInstant: string) {
  ctx.clock.instant = new Date(baseInstant);
  const admin = await ctx.actor('admin'),
    student = await ctx.actor('student'),
    mentor = await ctx.actor('teacher'),
    teacher = await ctx.actor('teacher'),
    outsider = await ctx.actor('teacher');
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly = TRUE WHERE user_id = $1',
    [teacher.id],
  );
  const academics = ctx.app.get(AcademicsService);
  const course = await academics.createCourse(admin, {
    code: randomUUID(),
    title: 'Mastery loop course',
    package_units: 12,
    price_vnd: 1200000,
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
      amount_vnd: 1200000,
      credit_units: 12,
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
  const t = await ctx.client(teacher);
  const o = await ctx.client(outsider);
  async function bookAt(startIso: string, teacherId = teacher.id) {
    const endIso = new Date(Date.parse(startIso) + 3_600_000).toISOString();
    const availability = await ctx.app
      .get(AvailabilityService)
      .create(teacherId === mentor.id ? mentor : teacher, {
        teacher_id: teacherId,
        starts_at: startIso,
        ends_at: endIso,
      });
    const booked = await s.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: enrollment.id,
        availability_id: availability.id,
        starts_at: startIso,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(booked.status, 201, JSON.stringify(booked.body));
    return valueId(booked.body);
  }
  return { admin, student, mentor, teacher, outsider, a, s, m, t, o, enrollment, bookAt };
}

test('agenda synthesizes default focus from first incomplete stage and enforces role/time windows', async () => {
  const f = await fixture('2026-10-25T04:00:00Z');
  const lessonId = await f.bookAt('2026-10-25T08:00:00Z');
  const agendaPath = `/api/v1/lessons/${lessonId}/agenda`;

  const emptyPlanAgenda = objectBody((await f.t.request('GET', agendaPath)).body);
  assert.equal(emptyPlanAgenda.focus_prompt, '');
  assert.equal(emptyPlanAgenda.version, 0);

  const plan = await f.m.request('POST', `/api/v1/enrollments/${f.enrollment.id}/learning-plans`, {
    goal: 'Speak clearly in meetings',
    base_plan_id: null,
    base_version: 0,
    items: [
      { skill: 'speaking', objective: 'Stage 1: Open a meeting', target_date: '2026-11-01' },
      { skill: 'listening', objective: 'Stage 2: Clarify questions', target_date: '2026-11-08' },
    ],
  });
  assert.equal(plan.status, 201);
  const planId = valueId(plan.body);
  assert.equal(
    objectBody((await f.t.request('GET', agendaPath)).body).focus_prompt,
    '',
    'Draft plan goals must not leak into suggested agenda',
  );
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
  const items = z.object({ items: z.array(z.object({ id: z.uuid() })) }).parse(plan.body).items;
  const firstStageId = items[0]?.id;
  assert.ok(firstStageId);
  assert.equal(
    (
      await f.m.request('PUT', `/api/v1/learning-plans/${planId}/stage-progress/${firstStageId}`, {
        status: 'completed',
        reason: 'Done earlier',
        version: 0,
      })
    ).status,
    200,
  );

  const suggested = objectBody((await f.t.request('GET', agendaPath)).body);
  assert.equal(suggested.focus_prompt, 'Stage 2: Clarify questions');
  assert.equal(suggested.version, 0);
  assert.equal(suggested.can_edit_focus, true);
  assert.equal(suggested.can_edit_questions, false);

  assert.equal((await f.o.request('GET', agendaPath)).status, 404);
  assert.equal(
    (await f.s.request('PUT', agendaPath, { focus_prompt: 'Hack', version: 0 })).status,
    403,
  );
  assert.equal(
    (await f.t.request('PUT', agendaPath, { student_questions: 'Hack', version: 0 })).status,
    403,
  );

  const studentSaved = await f.s.request('PUT', agendaPath, {
    student_questions: 'How do I ask politely for clarification?',
    version: 0,
  });
  assert.equal(studentSaved.status, 200);
  assert.equal(valueVersion(studentSaved.body), 1);
  assert.equal(
    objectBody(studentSaved.body).focus_prompt,
    'Stage 2: Clarify questions',
    'Student question at version 0 must preserve synthesized default focus_prompt',
  );
  assert.equal(
    objectBody((await f.t.request('GET', agendaPath)).body).focus_prompt,
    'Stage 2: Clarify questions',
  );

  const mentorSaved = await f.m.request('PUT', agendaPath, {
    focus_prompt: 'Practice clarifying questions with real phrases',
    warmup_tasks: 'Read 3 polite clarification prompts before class',
    version: 1,
  });
  assert.equal(mentorSaved.status, 200);
  assert.equal(valueVersion(mentorSaved.body), 2);
  assert.equal(
    objectBody(mentorSaved.body).student_questions,
    'How do I ask politely for clarification?',
  );

  assert.equal(
    (
      await f.t.request('PUT', agendaPath, {
        focus_prompt: 'Stale write',
        version: 1,
      })
    ).status,
    409,
  );

  ctx.clock.instant = new Date('2026-10-25T08:00:00Z');
  assert.equal(
    objectBody(
      (
        await f.s.request('PUT', agendaPath, {
          student_questions: 'Too late at starts_at',
          version: 2,
        })
      ).body,
    ).code,
    'AGENDA_WINDOW_CLOSED',
  );
  const teacherDuringLesson = await f.t.request('PUT', agendaPath, {
    focus_prompt: 'Updated during class before ends_at',
    version: 2,
  });
  assert.equal(teacherDuringLesson.status, 200);

  ctx.clock.instant = new Date('2026-10-25T09:00:00Z');
  const teacherAfterEnd = await f.t.request('PUT', agendaPath, {
    focus_prompt: 'Too late at ends_at',
    version: 3,
  });
  assert.equal(teacherAfterEnd.status, 409);
  assert.equal(objectBody(teacherAfterEnd.body).code, 'AGENDA_WINDOW_CLOSED');
});

test('error_items and takeaways persist, appear in teaching context, and drive +24h spaced review cancelled on pause/close', async () => {
  const f = await fixture('2026-10-26T00:00:00Z');
  const lesson1 = await f.bookAt('2026-10-26T02:00:00Z');
  const lesson2 = await f.bookAt('2026-10-26T04:00:00Z');
  const notifications = ctx.app.get(NotificationsService);

  ctx.clock.instant = new Date('2026-10-26T06:00:00Z');
  assert.equal(
    (
      await f.t.request(
        'POST',
        `/api/v1/lessons/${lesson1}/completions`,
        { attendance: 'attended', summary: 'Lesson 1 summary', version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await ctx.fixtures.query(
        'SELECT id FROM notifications WHERE lesson_id=$1 AND dedupe_key LIKE $2',
        [lesson1, `lesson:${lesson1}:spaced_24h:%`],
      )
    ).rowCount,
    0,
  );

  const tooMany = Array.from({ length: 21 }, (_, idx) => ({
    category: 'grammar',
    learner_expression: `I go ${idx}`,
    corrected_expression: `I went ${idx}`,
    explanation: '',
  }));
  assert.equal(
    (
      await f.t.request('PUT', `/api/v1/lessons/${lesson1}/notes`, {
        summary: 'Lesson 1 summary',
        error_items: tooMany,
        version: 1,
      })
    ).status,
    422,
  );

  const updatedNote = await f.t.request('PUT', `/api/v1/lessons/${lesson1}/notes`, {
    summary: 'Lesson 1 detailed summary',
    strengths: 'Confident tone',
    improvements: 'Check past tense',
    error_items: [
      {
        category: 'pronunciation',
        learner_expression: 'wery good',
        corrected_expression: 'very good',
        explanation: 'Practice /v/ sound',
      },
      {
        category: 'grammar',
        learner_expression: 'He go yesterday',
        corrected_expression: 'He went yesterday',
        explanation: 'Use past simple',
      },
      {
        category: 'vocabulary',
        learner_expression: 'make a meeting',
        corrected_expression: 'hold a meeting',
        explanation: '',
      },
      {
        category: 'fluency',
        learner_expression: 'Um... so... basically',
        corrected_expression: 'To summarize,',
        explanation: 'Use clear transition markers',
      },
    ],
    takeaways: [{ phrase: 'Let us circle back', usage_note: 'Revisit a topic later in a meeting' }],
    version: 1,
  });
  assert.equal(updatedNote.status, 200, JSON.stringify(updatedNote.body));
  const noteObj = objectBody(updatedNote.body);
  assert.equal(z.array(z.unknown()).parse(noteObj.error_items).length, 4);
  assert.equal(z.array(z.unknown()).parse(noteObj.takeaways).length, 1);

  const contextData = teachingContextOutput.parse(
    (await f.m.request('GET', `/api/v1/enrollments/${f.enrollment.id}/teaching-context`)).body,
  );
  assert.equal(contextData.recent_lessons.length, 1);
  assert.equal(contextData.recent_lessons[0]?.note.error_items.length, 4);
  assert.equal(contextData.recent_lessons[0]?.note.takeaways[0]?.phrase, 'Let us circle back');

  const spacedRows = (
    await ctx.fixtures.query<{ dedupe_key: string; due_at: Date; status: string }>(
      `SELECT dedupe_key,due_at,status FROM notifications WHERE lesson_id=$1 AND dedupe_key LIKE '%:spaced_%'`,
      [lesson1],
    )
  ).rows;
  assert.equal(spacedRows.length, 1);
  assert.equal(spacedRows[0]?.dedupe_key, `lesson:${lesson1}:spaced_24h:${f.student.id}`);
  assert.equal(spacedRows[0]?.due_at.toISOString(), '2026-10-27T06:00:00.000Z');
  assert.equal(spacedRows[0]?.status, 'pending');

  // Complete lesson2 at 07:00 (due +24h at 2026-10-27T07:00:00Z), deliver lesson1 at 06:00 while active, then pause before 07:00.
  ctx.clock.instant = new Date('2026-10-26T07:00:00Z');
  assert.equal(
    (
      await f.t.request(
        'POST',
        `/api/v1/lessons/${lesson2}/completions`,
        { attendance: 'attended', summary: 'Lesson 2 summary', version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.t.request('PUT', `/api/v1/lessons/${lesson2}/notes`, {
        summary: 'Lesson 2 summary',
        takeaways: [{ phrase: 'Touch base', usage_note: '' }],
        version: 1,
      })
    ).status,
    200,
  );

  const drainDue = async () => {
    for (let i = 0; i < 20; i++) {
      const batch = await notifications.deliverDue();
      if (batch.delivered + batch.cancelled === 0) break;
    }
  };

  ctx.clock.instant = new Date('2026-10-27T06:00:00Z');
  await drainDue();
  f.s = await ctx.client(f.student);
  const studentNotifs = objectBody((await f.s.request('GET', '/api/v1/notifications')).body);
  assert.ok(
    z
      .array(z.object({ lesson_id: z.string().nullable(), status: z.string() }))
      .parse(studentNotifs.items)
      .some((item) => item.lesson_id === lesson1 && item.status === 'delivered'),
  );

  f.a = await ctx.client(f.admin);
  assert.equal(
    (
      await f.a.request('PATCH', `/api/v1/enrollments/${f.enrollment.id}`, {
        status: 'paused',
        version: 1,
        reason: 'Learner pausing',
      })
    ).status,
    200,
  );

  ctx.clock.instant = new Date('2026-10-27T07:00:00Z');
  await drainDue();
  const cancelledRow = (
    await ctx.fixtures.query<{ status: string }>(
      `SELECT status FROM notifications WHERE dedupe_key=$1`,
      [`lesson:${lesson2}:spaced_24h:${f.student.id}`],
    )
  ).rows[0];
  assert.equal(cancelledRow?.status, 'cancelled');
});

test('assignments support optional standalone or goal-derived focus_skill, and low content_fit alerts active admins immediately', async () => {
  const f = await fixture('2026-10-28T00:00:00Z');
  const notifications = ctx.app.get(NotificationsService);

  // Blocked admin must NOT receive low_fit_alert
  const blockedAdmin = await ctx.actor('admin');
  await ctx.fixtures.query("UPDATE users SET status='blocked' WHERE id=$1", [blockedAdmin.id]);

  // 1. Standalone assignment without a plan
  const standalone = await f.m.request('POST', '/api/v1/assignments', {
    enrollment_id: f.enrollment.id,
    focus_skill: 'writing',
    title: 'Standalone essay',
    instructions: 'Write 150 words',
    due_at: '2026-10-30T00:00:00Z',
  });
  assert.equal(standalone.status, 201);
  assert.equal(objectBody(standalone.body).focus_skill, 'writing');

  // 2. Assignment derived from linked goal skill
  const plan = await f.m.request('POST', `/api/v1/enrollments/${f.enrollment.id}/learning-plans`, {
    goal: 'Improve reading',
    base_plan_id: null,
    base_version: 0,
    items: [{ skill: 'reading', objective: 'Skim news articles', target_date: null }],
  });
  assert.equal(plan.status, 201);
  const planId = valueId(plan.body);
  await f.m.request(
    'POST',
    `/api/v1/learning-plans/${planId}/publications`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  const goalId = z.object({ items: z.array(z.object({ id: z.uuid() })) }).parse(plan.body)
    .items[0]?.id;
  assert.ok(goalId);
  const unlinked = await f.m.request('POST', '/api/v1/assignments', {
    enrollment_id: f.enrollment.id,
    title: 'Read article',
    instructions: 'Summarize the main point',
    due_at: '2026-10-30T00:00:00Z',
  });
  assert.equal(unlinked.status, 201);
  assert.equal(objectBody(unlinked.body).focus_skill, null);
  const unlinkedId = valueId(unlinked.body);
  assert.equal(
    (
      await f.m.request('PUT', `/api/v1/assignments/${unlinkedId}/learning-goals`, {
        version: 1,
        item_ids: [goalId],
      })
    ).status,
    200,
  );
  assert.equal(
    objectBody((await f.m.request('GET', `/api/v1/assignments/${unlinkedId}`)).body).focus_skill,
    'reading',
  );

  // 3. Low content_fit <= 2 alerts active admins immediately while preserving teacher privacy / minimum_feedback_count = 3
  const lessonId = await f.bookAt('2026-10-28T03:00:00Z');
  ctx.clock.instant = new Date('2026-10-28T04:00:00Z');
  assert.equal(
    (
      await f.t.request(
        'POST',
        `/api/v1/lessons/${lessonId}/completions`,
        { attendance: 'attended', summary: 'Covered reading', version: 1 },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await f.s.request('POST', `/api/v1/lessons/${lessonId}/feedback`, {
        satisfaction: 3,
        content_fit: 2,
        comment: 'Too difficult for my level',
      })
    ).status,
    201,
  );
  await notifications.deliverDue();
  const adminAlerts = objectBody((await f.a.request('GET', '/api/v1/notifications')).body);
  const alertItems = z
    .array(z.object({ lesson_id: z.string().nullable(), title: z.string(), body: z.string() }))
    .parse(adminAlerts.items);
  assert.ok(alertItems.some((item) => item.lesson_id === lessonId));
  assert.ok(
    !JSON.stringify(adminAlerts).includes('Too difficult for my level'),
    'Low-fit alert must not leak raw student comment text',
  );
  assert.equal(
    (
      await ctx.fixtures.query('SELECT id FROM notifications WHERE user_id=$1 AND lesson_id=$2', [
        blockedAdmin.id,
        lessonId,
      ])
    ).rowCount,
    0,
  );
  assert.equal((await f.t.request('GET', `/api/v1/lessons/${lessonId}/feedback`)).status, 403);
  const sparseReport = objectBody(
    (
      await f.a.request(
        'GET',
        `/api/v1/reports/teaching-quality?teacher_id=${f.teacher.id}&from=2026-10-28T00:00:00Z&to=2026-10-29T00:00:00Z`,
      )
    ).body,
  );
  assert.equal(sparseReport.minimum_feedback_count, 3);
  assert.equal(sparseReport.insufficient_data, true);
});
