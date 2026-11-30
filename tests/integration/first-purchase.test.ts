import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { objectBody, testApp } from '../helpers/test-app';
import {
  paymentOrderOutput,
  webhookReceiptOutput,
} from '../../apps/api/src/modules/billing/billing.dto';

const learnerPath = '/api/v1/student/enrollment-request';
const adminPath = '/api/v1/admin/enrollment-requests';
const write = () => ({ 'idempotency-key': randomUUID() });

test('a first paid lesson requires a reviewed teacher selection and confirmed credits', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());
  const studentActor = await ctx.actor('student');
  const teacher = await ctx.actor('teacher');
  const alternate = await ctx.actor('teacher');
  const admin = await ctx.client(await ctx.actor('admin'));
  const learner = await ctx.client(studentActor);
  const courseId = randomUUID();
  await ctx.fixtures.query(
    'INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,4,400000)',
    [courseId, courseId, 'Pilot English'],
  );
  const selection = { course_id: courseId, mentor_id: teacher.id };
  assert.deepEqual((await learner.request('GET', learnerPath)).body, {
    course_id: null,
    request: null,
  });
  assert.equal((await learner.request('POST', learnerPath, selection, write())).status, 404);
  ctx.config.env.FIRST_PURCHASE_COURSE_ID = courseId;
  assert.equal((await learner.request('GET', adminPath)).status, 403);
  assert.equal((await learner.request('POST', learnerPath, selection, write())).status, 404);
  await ctx.fixtures.query(
    `INSERT INTO admission_requests(id,kind,display_name,email,motivation,availability,
       request_key,request_hash,status,user_id,reviewed_by,reviewed_at)
     VALUES($1,'student','Pilot learner',$2,'Work','Evenings',$3,$4,'accepted',$5,
       (SELECT user_id FROM user_roles WHERE role='admin' LIMIT 1),CURRENT_TIMESTAMP)`,
    [
      randomUUID(),
      studentActor.email,
      randomUUID(),
      randomUUID().replaceAll('-', '').repeat(2),
      studentActor.id,
    ],
  );
  const start = new Date(ctx.clock.now().getTime() + 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const slot = randomUUID();
  const alternateSlot = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at)
     VALUES($1,$2,$5,$6),($3,$4,$5,$6)`,
    [slot, teacher.id, alternateSlot, alternate.id, start, end],
  );
  const submitKey = write();
  const created = await learner.request('POST', learnerPath, selection, submitKey);
  assert.equal(created.status, 201);
  const retiredRequest = objectBody(created.body);
  assert.equal(retiredRequest.status, 'pending');
  assert.equal(retiredRequest.enrollment_id, null);
  assert.deepEqual(
    (await learner.request('POST', learnerPath, selection, submitKey)).body,
    created.body,
  );
  assert.equal((await learner.request('POST', learnerPath, selection, write())).status, 409);
  await ctx.fixtures.query('UPDATE courses SET active=FALSE,version=version+1 WHERE id=$1', [
    courseId,
  ]);
  const withdrawn = await learner.request(
    'PATCH',
    learnerPath + '/' + retiredRequest.id,
    {
      action: 'withdraw',
      version: 1,
    },
    write(),
  );
  assert.equal(withdrawn.status, 200);
  assert.equal(objectBody(withdrawn.body).status, 'withdrawn');
  assert.deepEqual((await learner.request('GET', learnerPath)).body, {
    course_id: null,
    request: null,
  });
  await ctx.fixtures.query('UPDATE courses SET active=TRUE,version=version+1 WHERE id=$1', [
    courseId,
  ]);
  const request = objectBody((await learner.request('POST', learnerPath, selection, write())).body);
  const reviewPath = `${adminPath}/${request.id}`;
  assert.equal(
    (await learner.request('PATCH', reviewPath, { action: 'approve', version: 1 }, write())).status,
    403,
  );
  assert.equal(
    (
      await admin.request(
        'POST',
        '/api/v1/enrollments',
        {
          ...selection,
          student_id: studentActor.id,
        },
        write(),
      )
    ).status,
    409,
  );
  const sentBack = await admin.request(
    'PATCH',
    reviewPath,
    {
      action: 'needs_change',
      version: 1,
      reason: 'Xin xác nhận lại giáo viên.',
    },
    write(),
  );
  assert.equal(sentBack.status, 200);
  assert.equal(objectBody(sentBack.body).status, 'needs_change');
  ctx.config.env.FIRST_PURCHASE_COURSE_ID = undefined;
  const learnerRequestPath = learnerPath + '/' + request.id;
  const resubmitted = await learner.request(
    'PATCH',
    learnerRequestPath,
    {
      ...selection,
      version: 2,
    },
    write(),
  );
  assert.equal(resubmitted.status, 200);
  assert.equal(objectBody(resubmitted.body).status, 'pending');
  const approved = await admin.request(
    'PATCH',
    reviewPath,
    { action: 'approve', version: 3 },
    write(),
  );
  assert.equal(approved.status, 200);
  const { enrollment_id: enrollment } = objectBody(approved.body);
  assert.equal(typeof enrollment, 'string');
  assert.equal(
    (await admin.request('PATCH', reviewPath, { action: 'approve', version: 1 }, write())).status,
    409,
  );
  const lesson = {
    enrollment_id: enrollment,
    availability_id: slot,
    starts_at: start.toISOString(),
  };
  assert.equal(
    objectBody((await learner.request('POST', '/api/v1/lessons', lesson, write())).body).code,
    'INSUFFICIENT_CREDITS',
  );
  const otherLesson = { ...lesson, availability_id: alternateSlot };
  assert.equal(
    objectBody((await learner.request('POST', '/api/v1/lessons', otherLesson, write())).body).code,
    'FIRST_LESSON_REQUIRES_MENTOR',
  );
  assert.equal(
    objectBody(
      (
        await learner.request('POST', '/api/v1/lesson-series/preview', {
          enrollment_id: enrollment,
          teacher_id: alternate.id,
          anchor_starts_at: start.toISOString(),
          weeks: 2,
        })
      ).body,
    ).code,
    'FIRST_LESSON_REQUIRES_MENTOR',
  );

  const orderInput = { enrollment_id: enrollment, credit_units: 2 };
  const orderPath = '/api/v1/payment-orders';
  const checkout = await learner.request(
    'GET',
    `/api/v1/enrollments/${enrollment}/payment-order-quote?credit_units=2`,
  );
  assert.equal(checkout.status, 200);
  assert.equal(objectBody(checkout.body).amount_vnd, 200000);
  assert.equal(
    objectBody(checkout.body).qr_valid_minutes,
    ctx.config.env.BILLING_ORDER_TTL_MINUTES,
  );
  const orderKey = write();
  const order = paymentOrderOutput.parse(
    (await learner.request('POST', orderPath, orderInput, orderKey)).body,
  );
  assert.equal(order.amount_vnd, 200000);
  assert.deepEqual((await learner.request('POST', orderPath, orderInput, orderKey)).body, order);
  assert.equal(
    objectBody((await learner.request('POST', orderPath, orderInput, write())).body).code,
    'FIRST_PURCHASE_PAYMENT_IN_PROGRESS',
  );
  const changeMentor = (mentorId = alternate.id, version = 1) =>
    admin.request('PATCH', `/api/v1/enrollments/${enrollment}`, {
      mentor_id: mentorId,
      version,
      reason: 'Requested by learner',
    });
  assert.equal(objectBody((await changeMentor()).body).code, 'FIRST_PURCHASE_PAYMENT_IN_PROGRESS');

  async function webhook(
    paymentOrder: typeof order,
    amount: number,
    txId = randomUUID(),
    occurredAt = ctx.clock.now(),
  ) {
    const raw = JSON.stringify({
      provider_tx_id: txId,
      account_number: ctx.config.env.BILLING_BANK_ACCOUNT,
      transfer_direction: 'in',
      currency: 'VND',
      amount_vnd: amount,
      transfer_content: paymentOrder.order_code,
      occurred_at: occurredAt.toISOString(),
    });
    const secret = ctx.config.env.BILLING_WEBHOOK_SECRET ?? 'fluentduo-sandbox-webhook-secret';
    const signature = 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex');
    const response = await fetch(
      ctx.base + '/api/v1/billing/webhooks/' + ctx.config.env.BILLING_WEBHOOK_PROVIDER,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-webhook-signature': signature },
        body: raw,
        signal: AbortSignal.timeout(10_000),
      },
    );
    assert.equal(response.status, 200);
    return webhookReceiptOutput.parse(await response.json());
  }

  const mismatch = await webhook(order, order.amount_vnd - 1);
  assert.equal(mismatch.status, 'needs_review');
  assert.equal(mismatch.exception_code, 'AMOUNT_MISMATCH');
  ctx.clock.instant = new Date(Date.parse(order.expires_at) + 1000);
  assert.equal(objectBody((await changeMentor()).body).code, 'FIRST_PURCHASE_PAYMENT_IN_PROGRESS');
  assert.equal(objectBody((await learner.request('GET', learnerPath)).body).paid, false);
  assert.equal(
    (
      await admin.request(
        'POST',
        `/api/v1/billing/webhook-events/${mismatch.id}/resolutions`,
        {
          action: 'ignore',
          version: 2,
          reason: 'Reviewed incorrect sandbox transfer',
        },
        write(),
      )
    ).status,
    200,
  );

  assert.equal((await changeMentor()).status, 200);
  const delayed = await webhook(
    order,
    order.amount_vnd,
    randomUUID(),
    new Date(Date.parse(order.expires_at) - 1000),
  );
  assert.equal(delayed.status, 'needs_review');
  assert.equal(delayed.exception_code, 'MENTOR_CHANGED');
  const reconcile = '/api/v1/billing/webhook-events/' + delayed.id + '/resolutions';
  assert.equal(
    objectBody(
      (
        await admin.request(
          'POST',
          reconcile,
          {
            action: 'reconcile',
            version: 2,
            order_id: order.id,
            reason: 'Check the original transfer',
          },
          write(),
        )
      ).body,
    ).code,
    'MENTOR_CHANGE_CONSENT_REQUIRED',
  );
  assert.equal(objectBody((await learner.request('GET', learnerPath)).body).paid, false);
  assert.equal(
    (
      await admin.request(
        'POST',
        reconcile,
        {
          action: 'ignore',
          version: 2,
          reason: 'Test alternate checkout',
        },
        write(),
      )
    ).status,
    200,
  );
  assert.equal((await changeMentor(teacher.id, 2)).status, 200);

  const nextOrder = paymentOrderOutput.parse(
    (await learner.request('POST', orderPath, orderInput, write())).body,
  );
  const txId = randomUUID();
  assert.equal((await webhook(nextOrder, nextOrder.amount_vnd, txId)).status, 'matched');
  assert.equal((await webhook(nextOrder, nextOrder.amount_vnd, txId)).duplicate, true);
  assert.equal(objectBody((await learner.request('GET', learnerPath)).body).paid, true);
  assert.equal(
    objectBody((await changeMentor(alternate.id, 3)).body).code,
    'MENTOR_CHANGE_CONSENT_REQUIRED',
  );
  const metricsPath = adminPath + '/metrics';
  const paidMetrics = await admin.request('GET', metricsPath);
  assert.equal(paidMetrics.status, 200, JSON.stringify(paidMetrics.body));
  const waitingToBook = Number(objectBody(paidMetrics.body).paid_without_booking);
  assert.ok(waitingToBook >= 1);

  const booked = await learner.request('POST', '/api/v1/lessons', lesson, write());
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  const lessonId = objectBody(booked.body).id;
  assert.equal(
    objectBody(
      (
        await admin.request('PATCH', `/api/v1/enrollments/${enrollment}`, {
          mentor_id: alternate.id,
          version: 3,
          reason: 'Requested by learner',
          learner_consented_to_mentor_change: true,
        })
      ).body,
    ).code,
    'FIRST_LESSON_ALREADY_BOOKED',
  );
  assert.equal(
    objectBody(
      (
        await learner.request(
          'POST',
          `/api/v1/lessons/${lessonId}/reschedules`,
          {
            availability_id: alternateSlot,
            starts_at: start.toISOString(),
            version: 1,
            reason: 'Try another teacher',
          },
          write(),
        )
      ).body,
    ).code,
    'FIRST_LESSON_REQUIRES_MENTOR',
  );
  assert.equal(
    Number(objectBody((await admin.request('GET', metricsPath)).body).paid_without_booking),
    waitingToBook - 1,
  );

  ctx.clock.instant = new Date(end.getTime() + 60_000);
  const mentor = await ctx.client(teacher);
  const learnerAfter = await ctx.client(studentActor);
  const completed = await mentor.request(
    'POST',
    `/api/v1/lessons/${lessonId}/completions`,
    {
      version: 1,
      attendance: 'attended',
      summary: 'Completed first lesson',
    },
    write(),
  );
  assert.equal(completed.status, 200, JSON.stringify(completed.body));
  const nextStart = new Date(ctx.clock.now().getTime() + 24 * 60 * 60 * 1000);
  const nextSlot = randomUUID();
  await ctx.fixtures.query(
    "INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3::timestamptz,$3::timestamptz+INTERVAL '1 hour')",
    [nextSlot, alternate.id, nextStart],
  );
  const regular = await learnerAfter.request(
    'POST',
    '/api/v1/lessons',
    {
      ...lesson,
      availability_id: nextSlot,
      starts_at: nextStart.toISOString(),
    },
    write(),
  );
  assert.equal(regular.status, 201, JSON.stringify(regular.body));
  assert.equal(objectBody(regular.body).teacher_id, alternate.id);
  assert.equal(
    objectBody(objectBody((await learnerAfter.request('GET', learnerPath)).body).request).mentor_id,
    teacher.id,
  );
});
