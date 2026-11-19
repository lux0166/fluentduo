import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody, valueId, valueVersion } from '../helpers/test-app';
import { StageProgressRepository } from '../../apps/api/src/modules/learning/infrastructure/stage-progress.repository';

async function fixture() {
  const ctx = await testApp();
  try {
    const admin = await ctx.actor('admin'),
      mentor = await ctx.actor('teacher'),
      student = await ctx.actor('student'),
      outsider = await ctx.actor('teacher');
    const a = await ctx.client(admin),
      m = await ctx.client(mentor),
      s = await ctx.client(student),
      o = await ctx.client(outsider);
    const course = await a.request('POST', '/api/v1/courses', {
      code: randomUUID(),
      title: 'Learning extension fixture',
      package_units: 12,
      price_vnd: 1200000,
    });
    assert.equal(course.status, 201);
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
    assert.equal(enrollment.status, 201);
    return {
      ctx,
      admin,
      mentor,
      student,
      outsider,
      a,
      m,
      s,
      o,
      enrollmentId: valueId(enrollment.body),
    };
  } catch (error) {
    await ctx.close();
    throw error;
  }
}
const itemsSchema = z.object({ items: z.array(z.object({ id: z.uuid() })) });

test('plan stage progress is scoped, versioned and independent of immutable plan revisions; adaptation creates only a draft', async () => {
  const { ctx, mentor, outsider, a, m, s, o, enrollmentId } = await fixture();
  try {
    const plansPath = `/api/v1/enrollments/${enrollmentId}/learning-plans`;
    const plan = await m.request('POST', plansPath, {
      goal: 'Improve work presentations',
      base_plan_id: null,
      base_version: 0,
      items: [
        { skill: 'speaking', objective: 'Introduce a topic', target_date: '2026-10-20' },
        { skill: 'writing', objective: 'Summarize the argument', target_date: '2026-10-24' },
      ],
    });
    assert.equal(plan.status, 201);
    const planId = valueId(plan.body),
      [first, second] = itemsSchema.parse(plan.body).items;
    assert.ok(first && second);
    const path = `/api/v1/learning-plans/${planId}/stage-progress`;
    assert.equal((await s.request('GET', path)).status, 404, 'Draft stays hidden');
    assert.equal(
      (
        await m.request('PUT', `${path}/${first.id}`, {
          status: 'completed',
          reason: 'Evidence from lesson',
          version: 0,
        })
      ).status,
      409,
      'Draft cannot receive progress',
    );
    const published = await m.request(
      'POST',
      `/api/v1/learning-plans/${planId}/publications`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(published.status, 200);
    const initial = await s.request('GET', path);
    assert.equal(initial.status, 200, JSON.stringify(initial.body));
    assert.deepEqual(objectBody(initial.body).summary, {
      total: 2,
      completed: 0,
      in_progress: 0,
      not_started: 2,
      overdue: 1,
      completion_percent: 0,
    });
    assert.equal((await o.request('GET', path)).status, 404);
    const stages = ctx.app.get(StageProgressRepository);
    const originalPut = stages.put.bind(stages);
    stages.put = async (...args) => {
      await originalPut(...args);
      throw new Error('Injected progress persistence failure');
    };
    try {
      assert.equal(
        (
          await m.request('PUT', `${path}/${first.id}`, {
            status: 'completed',
            reason: 'Rollback check',
            version: 0,
          })
        ).status,
        500,
      );
    } finally {
      stages.put = originalPut;
    }
    assert.deepEqual(
      objectBody((await s.request('GET', path)).body).summary,
      objectBody(initial.body).summary,
      'Failed transaction does not leave progress behind',
    );
    assert.equal(
      (
        await s.request('PUT', `${path}/${first.id}`, {
          status: 'completed',
          reason: 'No authority',
          version: 0,
        })
      ).status,
      404,
    );
    const races = await Promise.all(
      ['completed', 'in_progress'].map((status) =>
        m.request('PUT', `${path}/${first.id}`, {
          status,
          reason: 'Mentor observation',
          version: 0,
        }),
      ),
    );
    assert.deepEqual(races.map((r) => r.status).sort(), [200, 409]);
    const winning = races.find((r) => r.status === 200);
    assert.ok(winning);
    const done = await m.request('PUT', `${path}/${first.id}`, {
      status: 'completed',
      reason: 'Demonstrated independently',
      version: valueVersion(winning.body),
    });
    assert.equal(done.status, 200);
    assert.equal(
      (
        await m.request('PUT', `${path}/${randomUUID()}`, {
          status: 'completed',
          reason: 'Invalid child',
          version: 0,
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await m.request('PUT', `${path}/${second.id}`, {
          status: 'in_progress',
          reason: '',
          version: 0,
        })
      ).status,
      422,
    );
    assert.equal((await a.request('GET', path)).status, 200);
    const after = objectBody((await s.request('GET', path)).body);
    assert.deepEqual(after.summary, {
      total: 2,
      completed: 1,
      in_progress: 0,
      not_started: 1,
      overdue: 0,
      completion_percent: 50,
    });
    const adaptationPath = `/api/v1/learning-plans/${planId}/adaptations`;
    const key = { 'Idempotency-Key': randomUUID() };
    const input = {
      base_plan_id: planId,
      base_version: 2,
      shift_days: 7,
      reason: 'More time for writing practice',
    };
    const adapted = await m.request('POST', adaptationPath, input, key);
    assert.equal(adapted.status, 201, JSON.stringify(adapted.body));
    const adaptedId = valueId(adapted.body);
    assert.equal(objectBody(adapted.body).status, 'draft');
    const adaptedItems = z
      .object({
        items: z.array(z.object({ objective: z.string(), target_date: z.string().nullable() })),
      })
      .parse(adapted.body).items;
    assert.deepEqual(adaptedItems, [
      { objective: 'Summarize the argument', target_date: '2026-10-31' },
    ]);
    assert.deepEqual((await m.request('POST', adaptationPath, input, key)).body, adapted.body);
    assert.equal(
      (await m.request('POST', adaptationPath, { ...input, shift_days: 8 }, key)).status,
      409,
    );
    assert.equal(
      (await m.request('POST', adaptationPath, input, { 'Idempotency-Key': randomUUID() })).status,
      409,
      'Cannot overwrite a newer draft',
    );
    assert.equal(
      z.array(z.unknown()).parse(objectBody((await s.request('GET', plansPath)).body).items).length,
      1,
      'Unpublished adaptation stays hidden',
    );
    const next = await m.request(
      'POST',
      `/api/v1/learning-plans/${adaptedId}/publications`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(next.status, 200);
    assert.equal(
      (
        await m.request('PUT', `${path}/${second.id}`, {
          status: 'completed',
          reason: 'Old revision',
          version: 0,
        })
      ).status,
      409,
    );
    assert.equal((await s.request('GET', path)).status, 200, 'Retired progress is preserved');
    assert.equal(
      (await s.request('GET', `/api/v1/learning-plans/${adaptedId}/stage-progress`)).status,
      200,
    );
    const adaptedItem = itemsSchema.parse(adapted.body).items[0];
    assert.ok(adaptedItem);
    assert.equal(
      (
        await m.request(
          'PUT',
          `/api/v1/learning-plans/${adaptedId}/stage-progress/${adaptedItem.id}`,
          { status: 'completed', reason: 'New goal reached', version: 0 },
        )
      ).status,
      200,
    );
    const allCompleted = await m.request(
      'POST',
      `/api/v1/learning-plans/${adaptedId}/adaptations`,
      { base_plan_id: adaptedId, base_version: 2, shift_days: 7, reason: 'No remaining stages' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(allCompleted.status, 409);
    assert.equal(objectBody(allCompleted.body).code, 'ALL_STAGES_COMPLETED');
    const events = z
      // Audit timestamps come from PostgreSQL rather than the injected policy clock.
      .object({ items: z.array(z.object({ action: z.string() })) })
      .parse(
        (
          await m.request(
            'GET',
            `/api/v1/enrollments/${enrollmentId}/learning-history?from=${new Date(Date.now() - 86400000).toISOString()}&to=${new Date(Date.now() + 86400000).toISOString()}`,
          )
        ).body,
      );
    assert.ok(events.items.some((e) => e.action === 'learning_plan.stage_progress_updated'));
    assert.ok(events.items.some((e) => e.action === 'learning_plan.adapted'));
    await ctx.fixtures.query('UPDATE enrollments SET mentor_id=$2 WHERE id=$1', [
      enrollmentId,
      outsider.id,
    ]);
    assert.equal((await m.request('GET', path)).status, 404);
    assert.equal(
      (await m.request('POST', adaptationPath, input, key)).status,
      404,
      'Replay checks current mentor',
    );
    assert.equal((await o.request('GET', path)).status, 200);
    assert.notEqual(mentor.id, outsider.id);
  } finally {
    await ctx.close();
  }
});

test('post-lesson survey is student-only and single-submit; quality reports distinguish absence, cancellations and missing samples', async () => {
  const { ctx, mentor, student, a, m, s, o, enrollmentId } = await fixture();
  try {
    const payment = await a.request(
      'POST',
      '/api/v1/payment-records',
      {
        enrollment_id: enrollmentId,
        amount_vnd: 1200000,
        credit_units: 12,
        method: 'bank_transfer',
        reference: randomUUID(),
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(payment.status, 201);
    assert.equal(
      (
        await a.request(
          'POST',
          `/api/v1/payment-records/${valueId(payment.body)}/confirmations`,
          { version: 1, reason: 'Verified fixture' },
          { 'Idempotency-Key': randomUUID() },
        )
      ).status,
      200,
    );
    const ids: string[] = [];
    for (let hour = 2; hour < 7; hour++) {
      ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
      const starts = `2026-10-24T0${hour}:00:00Z`;
      const availability = await m.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: mentor.id,
        starts_at: starts,
        ends_at: `2026-10-24T0${hour + 1}:00:00Z`,
      });
      assert.equal(availability.status, 201);
      const booked = await s.request(
        'POST',
        '/api/v1/lessons',
        {
          enrollment_id: enrollmentId,
          availability_id: valueId(availability.body),
          starts_at: starts,
        },
        { 'Idempotency-Key': randomUUID() },
      );
      assert.equal(booked.status, 201, JSON.stringify(booked.body));
      const id = valueId(booked.body);
      ids.push(id);
      assert.equal(
        (
          await s.request('POST', `/api/v1/lessons/${id}/feedback`, {
            satisfaction: 5,
            content_fit: 4,
          })
        ).status,
        409,
      );
      ctx.clock.instant = new Date(`2026-10-24T0${hour + 1}:00:00Z`);
      if (hour === 6) {
        ctx.clock.instant = new Date('2026-10-24T05:59:00Z');
        assert.equal(
          (
            await s.request(
              'POST',
              `/api/v1/lessons/${id}/cancellations`,
              { version: 1, reason: 'Late fixture cancellation', accept_late_charge: true },
              { 'Idempotency-Key': randomUUID() },
            )
          ).status,
          200,
        );
      } else {
        assert.equal(
          (
            await m.request(
              'POST',
              `/api/v1/lessons/${id}/completions`,
              {
                version: 1,
                attendance: hour === 5 ? 'no_show' : 'attended',
                summary: 'Fixture evidence',
              },
              { 'Idempotency-Key': randomUUID() },
            )
          ).status,
          200,
        );
      }
    }
    // One unresolved past lesson and one future lesson must not distort completion rates.
    for (const hour of [7, 9]) {
      ctx.clock.instant = new Date('2026-10-24T00:00:00Z');
      const availability = await m.request('POST', '/api/v1/teacher-availabilities', {
        teacher_id: mentor.id,
        starts_at: `2026-10-24T0${hour}:00:00Z`,
        ends_at: `2026-10-24T${String(hour + 1).padStart(2, '0')}:00:00Z`,
      });
      assert.equal(availability.status, 201);
      assert.equal(
        (
          await s.request(
            'POST',
            '/api/v1/lessons',
            {
              enrollment_id: enrollmentId,
              availability_id: valueId(availability.body),
              starts_at: `2026-10-24T0${hour}:00:00Z`,
            },
            { 'Idempotency-Key': randomUUID() },
          )
        ).status,
        201,
      );
    }
    ctx.clock.instant = new Date('2026-10-24T08:00:00Z');
    const [first, second, third, noShow, cancelled] = ids;
    assert.ok(first && second && third && noShow && cancelled);
    const path = `/api/v1/lessons/${first}/feedback`;
    assert.equal((await m.request('POST', path, { satisfaction: 5, content_fit: 4 })).status, 403);
    assert.equal((await o.request('GET', path)).status, 403);
    assert.equal((await s.request('POST', path, { satisfaction: 0, content_fit: 4 })).status, 422);
    const stranger = await ctx.client(await ctx.actor('student'));
    assert.equal(
      (await stranger.request('POST', path, { satisfaction: 5, content_fit: 4 })).status,
      404,
    );
    const submissions = await Promise.all(
      [1, 2].map(() =>
        s.request('POST', path, {
          satisfaction: 5,
          content_fit: 4,
          comment: 'Private comment for management',
        }),
      ),
    );
    assert.deepEqual(submissions.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await s.request('GET', path)).status, 200);
    assert.equal((await a.request('GET', path)).status, 200);
    assert.equal((await m.request('GET', path)).status, 403);
    await assert.rejects(
      ctx.db.query('UPDATE lesson_feedback SET satisfaction=1 WHERE lesson_id=$1', [first]),
      /permission denied/,
    );
    await assert.rejects(
      ctx.db.query('DELETE FROM lesson_feedback WHERE lesson_id=$1', [first]),
      /permission denied/,
    );
    for (const id of [noShow, cancelled])
      assert.equal(
        (
          await s.request('POST', `/api/v1/lessons/${id}/feedback`, {
            satisfaction: 5,
            content_fit: 4,
          })
        ).status,
        409,
      );
    const reportPath = `/api/v1/reports/teaching-quality?teacher_id=${mentor.id}&from=2026-10-24T00:00:00Z&to=2026-10-25T00:00:00Z`;
    const sparse = await a.request('GET', reportPath);
    assert.equal(sparse.status, 200, JSON.stringify(sparse.body));
    assert.deepEqual(objectBody(sparse.body).lessons, {
      completed: 3,
      no_show: 1,
      cancelled: 1,
      pending_overdue: 1,
    });
    assert.equal(objectBody(sparse.body).completion_rate, 0.6);
    assert.equal(objectBody(sparse.body).feedback_count, 1);
    assert.equal(objectBody(sparse.body).average_satisfaction, null);
    assert.equal(objectBody(sparse.body).insufficient_data, true);
    assert.ok(!JSON.stringify(sparse.body).includes('Private comment'));
    for (const id of [second, third])
      assert.equal(
        (
          await s.request('POST', `/api/v1/lessons/${id}/feedback`, {
            satisfaction: 2,
            content_fit: 1,
          })
        ).status,
        201,
      );
    const full = await a.request('GET', reportPath);
    assert.equal(full.status, 200);
    assert.equal(objectBody(full.body).feedback_count, 3);
    assert.equal(objectBody(full.body).feedback_rate, 1);
    assert.equal(objectBody(full.body).average_satisfaction, 3);
    assert.equal(objectBody(full.body).average_content_fit, 2);
    assert.equal(objectBody(full.body).insufficient_data, false);
    assert.equal((await s.request('GET', reportPath)).status, 403);
    assert.equal((await o.request('GET', reportPath)).status, 404);
    assert.equal(
      (await a.request('GET', reportPath.replace('2026-10-24T00:00:00Z', '2025-01-01T00:00:00Z')))
        .status,
      422,
    );
    const empty = await a.request('GET', reportPath.replace(mentor.id, randomUUID()));
    assert.equal(empty.status, 404);
    const other = await ctx.actor('teacher');
    const zero = await a.request('GET', reportPath.replace(mentor.id, other.id));
    assert.equal(zero.status, 200);
    assert.equal(objectBody(zero.body).completion_rate, null);
    assert.equal(objectBody(zero.body).feedback_rate, null);
    ctx.clock.instant = new Date('2026-12-01T00:00:00.001Z');
    const renewed = await ctx.client(student);
    const more = await ctx.fixtures.query<{ id: string }>(
      'SELECT id FROM lessons WHERE enrollment_id=$1 AND status=$2 LIMIT 1',
      [enrollmentId, 'completed'],
    );
    const row = more.rows[0];
    assert.ok(row);
    const expired = await renewed.request('POST', `/api/v1/lessons/${row.id}/feedback`, {
      satisfaction: 5,
      content_fit: 4,
    });
    assert.equal(expired.status, 409);
    assert.equal(objectBody(expired.body).code, 'FEEDBACK_WINDOW_CLOSED');
    const teacher = await ctx.client(mentor);
    const privateMonth = await teacher.request(
      'GET',
      `/api/v1/reports/teaching-quality?teacher_id=${mentor.id}&from=2026-10-01T00:00:00Z&to=2026-11-01T00:00:00Z`,
    );
    assert.equal(privateMonth.status, 200);
    assert.equal(objectBody(privateMonth.body).insufficient_data, true);
    assert.equal(objectBody(privateMonth.body).feedback_count, null);
    assert.equal(objectBody(privateMonth.body).feedback_rate, null);
    assert.equal(objectBody(privateMonth.body).average_satisfaction, null);
  } finally {
    await ctx.close();
  }
});

test('teachers can read only finalized calendar months and cannot difference overlapping reports', async (t) => {
  const { ctx, mentor, m, enrollmentId } = await fixture();
  try {
    const path = `/api/v1/reports/teaching-quality?teacher_id=${mentor.id}`;
    const october = `${path}&from=2026-10-01T00:00:00Z&to=2026-11-01T00:00:00Z`;
    await t.test('an overlapping custom range is rejected', async () => {
      const response = await m.request(
        'GET',
        `${path}&from=2026-10-01T00:00:00Z&to=2026-10-31T00:00:00Z`,
      );
      assert.equal(response.status, 422);
      assert.equal(objectBody(response.body).code, 'INVALID_REPORT_WINDOW');
    });
    await t.test('the feedback collection period must finish first', async () => {
      const response = await m.request('GET', october);
      assert.equal(response.status, 409);
      assert.equal(objectBody(response.body).code, 'REPORT_NOT_FINAL');
    });
    const slot = randomUUID();
    await ctx.fixtures.query(
      "INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,'2026-10-24 00:00Z','2026-10-25 00:00Z')",
      [slot, mentor.id],
    );
    const lateLesson = randomUUID();
    for (const [index, score] of [2, 3, 4, 5].entries()) {
      const student = await ctx.actor('student');
      const id = randomUUID();
      await ctx.fixtures.query(
        `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd)
         SELECT $1,$2,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd FROM enrollments WHERE id=$3`,
        [id, student.id, enrollmentId],
      );
      const late = index === 3;
      const lesson = late ? lateLesson : randomUUID();
      const start = `2026-10-24T0${index + 2}:00:00Z`;
      await ctx.fixtures.query(
        "INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,ended_at,status) VALUES($1,$2,$3,$4,$5,'completed')",
        [lesson, id, slot, start, late ? '2026-12-02T00:00:00Z' : '2026-10-24T07:00:00Z'],
      );
      if (!late)
        await ctx.fixtures.query(
          "INSERT INTO lesson_feedback(lesson_id,satisfaction,content_fit,created_at) VALUES($1,$2,4,'2026-10-24 08:00Z')",
          [lesson, score],
        );
    }
    ctx.clock.instant = new Date('2026-12-02T00:00:00Z');
    const teacher = await ctx.client(mentor);
    const first = await teacher.request('GET', october);
    assert.equal(first.status, 200);
    assert.equal(objectBody(first.body).feedback_count, 3);
    assert.equal(objectBody(first.body).average_satisfaction, 3);
    await t.test('feedback entered after the cutoff does not change the cohort', async () => {
      await ctx.fixtures.query(
        "INSERT INTO lesson_feedback(lesson_id,satisfaction,content_fit,created_at) VALUES($1,5,5,'2026-12-02 00:00Z')",
        [lateLesson],
      );
      const after = await teacher.request('GET', october);
      assert.equal(after.status, 200);
      assert.equal(objectBody(after.body).feedback_count, 3);
      assert.equal(objectBody(after.body).average_satisfaction, 3);
    });
  } finally {
    await ctx.close();
  }
});
