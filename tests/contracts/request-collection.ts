import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { paths } from '@fluentduo/contracts';
import { HandoverClient } from '../../scripts/handover/http-client';
import type { handoverConfiguration } from '../../scripts/handover/manifest';
import type { RequestEvidence } from '../../scripts/handover/http-client';

const entity = z.object({ id: z.uuid(), version: z.number().int().positive() });
const credits = z.object({ available: z.number(), reserved: z.number(), consumed: z.number() });
const withCredits = entity.extend({ credits });
const idempotency = () => ({ 'idempotency-key': randomUUID() });

export async function runRequestCollection(
  config: Awaited<ReturnType<typeof handoverConfiguration>>,
  evidence: RequestEvidence[],
) {
  const { manifest, origin, ca } = config;
  const main = manifest.enrollments[0];
  assert.ok(main, 'Seed must provide an enrollment');
  const admin = new HandoverClient(origin, 'admin', evidence, ca);
  const teacher = new HandoverClient(origin, 'teacher', evidence, ca);
  const student = new HandoverClient(origin, 'student', evidence, ca);
  const outsider = new HandoverClient(origin, 'other_student', evidence, ca);
  await admin.call('GET', '/health/live', 200);
  await admin.call('GET', '/health/ready', 200);
  const signedIn = await admin.login(config.adminEmail, config.adminPassword);
  assert.equal(
    signedIn.must_change_password,
    true,
    'Use a fresh demo for each handover acceptance run',
  );
  await admin.call('GET', '/api/v1/courses', 403);
  await admin.call('POST', '/api/v1/auth/password-changes', 204, {
    old_password: config.adminPassword,
    new_password: config.password,
  });
  await admin.refreshCsrf();
  const me = await admin.call('GET', '/api/v1/auth/me', 200);
  assert.equal(
    z.object({ must_change_password: z.boolean() }).parse(me).must_change_password,
    false,
  );
  assert.equal(
    (await teacher.login(manifest.accounts.teacher.email, config.password)).id,
    main.teacher_id,
  );
  assert.equal(
    (await student.login(manifest.accounts.student.email, config.password)).id,
    main.student_id,
  );
  await outsider.login(manifest.accounts.other_student.email, config.password);

  // Preserve a true end-to-end boundary: this collection has no DB connection or runtime imports.
  const past = entity
    .extend({ status: z.string() })
    .parse(await teacher.call('GET', `/api/v1/lessons/${main.past_lesson_id}`, 200));
  assert.equal(past.status, 'scheduled', 'Historical seed lesson must still be scheduled');
  const ledgerPath = `/api/v1/enrollments/${main.id}/credit-ledger`;
  const before = z
    .object({ totals: credits })
    .parse(await student.call('GET', ledgerPath, 200)).totals;
  assert.deepEqual(before, { available: 11, reserved: 1, consumed: 0 });
  const payment = entity.parse(
    await admin.call(
      'POST',
      '/api/v1/payment-records',
      201,
      {
        enrollment_id: main.id,
        amount_vnd: 300000,
        credit_units: 3,
        method: 'cash',
        reference: `HANDOVER-${randomUUID()}`,
      },
      idempotency(),
    ),
  );
  const confirmationKey = idempotency();
  const confirmationBody = {
    version: payment.version,
    reason: 'Synthetic handover receipt checked',
  };
  const paid = withCredits.parse(
    await admin.call(
      'POST',
      `/api/v1/payment-records/${payment.id}/confirmations`,
      200,
      confirmationBody,
      confirmationKey,
    ),
  );
  assert.deepEqual(paid.credits, { available: 14, reserved: 1, consumed: 0 });
  const replay = withCredits.parse(
    await admin.call(
      'POST',
      `/api/v1/payment-records/${payment.id}/confirmations`,
      200,
      confirmationBody,
      confirmationKey,
    ),
  );
  assert.deepEqual(replay, paid, 'Confirmation replay must not grant credits twice');
  await admin.call(
    'POST',
    `/api/v1/payment-records/${payment.id}/confirmations`,
    409,
    { ...confirmationBody, reason: 'Different intent' },
    confirmationKey,
  );

  const slots = z
    .array(z.object({ availability_id: z.uuid(), starts_at: z.iso.datetime() }))
    .parse(
      await student.call(
        'GET',
        `/api/v1/lesson-slots?teacher_id=${main.teacher_id}&from=${encodeURIComponent(manifest.future_from)}&to=${encodeURIComponent(manifest.future_to)}`,
        200,
      ),
    );
  const slot = slots[0];
  assert.ok(slot, 'Relative future demo availability must provide an open slot');
  const booking: paths['/api/v1/lessons']['post']['requestBody']['content']['application/json'] = {
    enrollment_id: main.id,
    availability_id: slot.availability_id,
    starts_at: slot.starts_at,
  };
  const bookingKey = idempotency();
  const booked = withCredits.parse(
    await student.call('POST', '/api/v1/lessons', 201, booking, bookingKey),
  );
  assert.deepEqual(booked.credits, { available: 13, reserved: 2, consumed: 0 });
  assert.equal(
    entity.parse(await student.call('POST', '/api/v1/lessons', 201, booking, bookingKey)).id,
    booked.id,
  );
  await outsider.call('GET', `/api/v1/lessons/${booked.id}`, 404);
  const cancelled = withCredits.parse(
    await student.call(
      'POST',
      `/api/v1/lessons/${booked.id}/cancellations`,
      200,
      {
        version: booked.version,
        reason: 'Handover cancellation at least twelve hours in advance',
        accept_late_charge: false,
      },
      idempotency(),
    ),
  );
  assert.deepEqual(cancelled.credits, paid.credits, 'Timely cancellation releases the reservation');
  const completed = withCredits.parse(
    await teacher.call(
      'POST',
      `/api/v1/lessons/${past.id}/completions`,
      200,
      {
        version: past.version,
        attendance: 'attended',
        summary: 'Synthetic demo lesson completed through HTTPS API',
      },
      idempotency(),
    ),
  );
  assert.deepEqual(completed.credits, { available: 14, reserved: 0, consumed: 1 });
  const note = z
    .object({ summary: z.string() })
    .parse(await student.call('GET', `/api/v1/lessons/${past.id}/notes`, 200));
  assert.equal(note.summary, 'Synthetic demo lesson completed through HTTPS API');

  const planPath = `/api/v1/enrollments/${main.id}/learning-plans`;
  const publicPlans = z
    .array(entity.extend({ status: z.string() }))
    .parse(
      z.object({ items: z.array(z.unknown()) }).parse(await student.call('GET', planPath, 200))
        .items,
    );
  assert.ok(publicPlans.every((plan) => plan.status !== 'draft'));
  assert.ok(!publicPlans.some((plan) => plan.id === manifest.draft_plan_id));
  await student.call('GET', `${planPath}?status=draft`, 422);
  const published = entity.parse(
    await teacher.call(
      'POST',
      `/api/v1/learning-plans/${manifest.draft_plan_id}/publications`,
      200,
      { version: 1 },
      idempotency(),
    ),
  );
  const planHistory = z
    .array(entity.extend({ revision: z.number() }))
    .parse(
      z.object({ items: z.array(z.unknown()) }).parse(await teacher.call('GET', planPath, 200))
        .items,
    );
  const latestPlan = planHistory[0];
  assert.ok(latestPlan, 'Teacher must see the latest plan base');
  const nextPlan: paths['/api/v1/enrollments/{id}/learning-plans']['post']['requestBody']['content']['application/json'] =
    {
      goal: 'Synthetic follow-up draft',
      items: [
        {
          skill: 'speaking',
          objective: 'Explain a familiar subject',
          target_score: 80,
          target_date: null,
        },
      ],
      base_plan_id: latestPlan.id,
      base_version: latestPlan.version,
    };
  await teacher.call('POST', planPath, 201, nextPlan);
  await teacher.call('POST', planPath, 409, nextPlan);
  await teacher.call('POST', planPath, 422, {
    goal: nextPlan.goal,
    items: nextPlan.items,
    base_version: nextPlan.base_version,
  });
  const afterPlans = z
    .array(entity)
    .parse(await student.call('GET', `${planPath}?status=published`, 200));
  assert.deepEqual(
    afterPlans.map((plan) => plan.id),
    [published.id],
  );
  await student.call(
    'PATCH',
    `/api/v1/students/${main.student_id}`,
    403,
    { version: 1, contact: 'Rejected CSRF fixture' },
    { 'x-csrf-token': '0'.repeat(64) },
  );

  const assignment = entity.parse(
    await teacher.call('POST', '/api/v1/assignments', 201, {
      enrollment_id: main.id,
      lesson_id: past.id,
      title: 'Handover reflection',
      instructions: 'Describe a familiar subject in your own words',
      due_at: new Date(Date.now() + 7 * 86400000).toISOString(),
    }),
  );
  const submission = entity.parse(
    await student.call('PUT', `/api/v1/assignments/${assignment.id}/submission`, 201, {
      version: 0,
      answer_text: 'Synthetic learner answer',
      answer_url: null,
    }),
  );
  const review = entity.parse(
    await teacher.call('POST', `/api/v1/submissions/${submission.id}/reviews`, 200, {
      version: submission.version,
      score: 80,
      feedback: 'Clear examples in the synthetic answer',
    }),
  );
  await student.call('PUT', `/api/v1/assignments/${assignment.id}/submission`, 409, {
    version: review.version,
    answer_text: 'Must not overwrite reviewed work',
    answer_url: null,
  });
  await outsider.call('GET', `/api/v1/assignments/${assignment.id}/submission`, 404);
  const assessment = entity.parse(
    await teacher.call('POST', '/api/v1/assessments', 201, {
      enrollment_id: main.id,
      lesson_id: past.id,
      rubric_version: 'internal-v1',
      scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
        skill,
        score: 80,
        rationale: 'Synthetic assessment evidence',
      })),
      comment: 'Handover follow-up',
    }),
  );
  await student.call('GET', `/api/v1/assessments/${assessment.id}`, 404);
  await teacher.call(
    'POST',
    `/api/v1/assessments/${assessment.id}/publications`,
    200,
    { version: assessment.version },
    idempotency(),
  );
  const progressPath = `/api/v1/enrollments/${main.id}/progress`;
  const progress = z
    .object({
      baseline: z.object({ id: z.uuid() }),
      latest: z.object({ id: z.uuid() }),
      skills: z.array(z.object({ delta: z.number() })).length(4),
      lessons: z.object({ completed: z.number() }),
      assignments: z.object({ reviewed: z.number() }),
    })
    .parse(await student.call('GET', progressPath, 200));
  assert.equal(
    progress.baseline.id,
    manifest.baseline_correction_id,
    'Published correction must replace the original baseline',
  );
  assert.equal(
    progress.latest.id,
    assessment.id,
    'Draft and different-rubric seed rows must not replace the latest result',
  );
  assert.ok(
    progress.skills.every((skill) => skill.delta === 35),
    '80 minus corrected baseline 45 must equal 35',
  );
  assert.equal(progress.lessons.completed, 1);
  assert.equal(progress.assignments.reviewed, 1);
  await outsider.call('GET', progressPath, 404);
  await student.call('GET', '/api/v1/notifications', 200);
  const finalBalance = z
    .object({ totals: credits })
    .parse(await student.call('GET', ledgerPath, 200)).totals;
  assert.deepEqual(finalBalance, { available: 14, reserved: 0, consumed: 1 });
  for (const client of [outsider, student, teacher, admin]) {
    await client.call('DELETE', '/api/v1/auth/sessions/current', 204);
    await client.call('GET', '/api/v1/auth/me', 401);
  }
  return {
    enrollment_id: main.id,
    final_credits: finalBalance,
    lesson_id: past.id,
    assessment_id: assessment.id,
  };
}
