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

test('self-serve checkout matches the selected package and requires a ready classroom', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());
  const studentActor = await ctx.actor('student');
  const teacher = await ctx.actor('teacher');
  const alternate = await ctx.actor('teacher');
  const admin = await ctx.client(await ctx.actor('admin'));
  const learner = await ctx.client(studentActor);
  const courseId = randomUUID();
  await ctx.fixtures.query(
    'INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,6,600000)',
    [courseId, courseId, 'Pilot English'],
  );
  const selection = { course_id: courseId, mentor_id: teacher.id };
  assert.deepEqual((await learner.request('GET', learnerPath)).body, {
    course_id: null,
    request: null,
  });
  // Active student without admission_requests is eligible for self-enrollment; blocked when teacher is not publicly listed
  const beforeListedEarly = await learner.request('POST', learnerPath, selection, write());
  assert.equal(beforeListedEarly.status, 409);
  assert.equal(objectBody(beforeListedEarly.body).code, 'TEACHER_UNAVAILABLE');
  ctx.config.env.FIRST_PURCHASE_COURSE_ID = courseId;
  assert.equal((await learner.request('GET', adminPath)).status, 403);
  const beforeListedWithConfig = await learner.request('POST', learnerPath, selection, write());
  assert.equal(beforeListedWithConfig.status, 409);
  assert.equal(objectBody(beforeListedWithConfig.body).code, 'TEACHER_UNAVAILABLE');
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
  const unlistedTeacher = await learner.request('POST', learnerPath, selection, write());
  assert.equal(unlistedTeacher.status, 409);
  assert.equal(objectBody(unlistedTeacher.body).code, 'TEACHER_UNAVAILABLE');
  const firstTeacherList = '/api/v1/teachers?first_purchase=true&limit=100';
  const beforeListed = (await learner.request('GET', firstTeacherList)).body as {
    items: { id: string }[];
  };
  assert.ok(beforeListed.items.every((item) => item.id !== teacher.id));
  // UAT-02: once listed publicly, teacher is eligible even with default_meeting_url = NULL (built-in WebRTC classroom)
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET is_listed_publicly=TRUE WHERE user_id IN ($1,$2)',
    [teacher.id, alternate.id],
  );
  const listedWithoutMeet = (await learner.request('GET', firstTeacherList)).body as {
    items: Record<string, unknown>[];
  };
  const listedTeacherNoMeet = listedWithoutMeet.items.find((item) => item.id === teacher.id);
  assert.ok(listedTeacherNoMeet);
  assert.equal('default_meeting_url' in listedTeacherNoMeet, false);
  const meetingUrl = 'https://meet.google.com/test-room-url';
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET default_meeting_url=$1 WHERE user_id IN ($2,$3)',
    [meetingUrl, teacher.id, alternate.id],
  );
  const afterRoom = (await learner.request('GET', firstTeacherList)).body as {
    items: Record<string, unknown>[];
  };
  const listedTeacher = afterRoom.items.find((item) => item.id === teacher.id);
  assert.ok(listedTeacher);
  assert.equal('default_meeting_url' in listedTeacher, false);
  const retiredId = randomUUID();
  await ctx.fixtures.query(
    'INSERT INTO enrollment_requests(id,student_id,course_id,mentor_id) VALUES($1,$2,$3,$4)',
    [retiredId, studentActor.id, courseId, teacher.id],
  );
  await ctx.fixtures.query('UPDATE courses SET active=FALSE,version=version+1 WHERE id=$1', [
    courseId,
  ]);
  const withdrawn = await learner.request(
    'PATCH',
    learnerPath + '/' + retiredId,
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
  const submitKey = write();
  const created = await learner.request('POST', learnerPath, selection, submitKey);
  assert.equal(created.status, 201);
  const request = objectBody(created.body);
  assert.equal(request.status, 'approved');
  assert.equal(typeof request.enrollment_id, 'string');
  assert.deepEqual(
    (await learner.request('POST', learnerPath, selection, submitKey)).body,
    created.body,
  );
  assert.equal((await learner.request('POST', learnerPath, selection, write())).status, 409);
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
  const { enrollment_id: enrollment } = request;
  for (const [path, input] of [
    ['/api/v1/ai-practice/sessions', { skill: 'reading', mode: 'skill_practice' }],
    ['/api/v1/ai-practice/conversations', {}],
  ] as const) {
    const result = await learner.request(
      'POST',
      path,
      { enrollment_id: enrollment, ...input },
      write(),
    );
    assert.equal(result.status, 409);
    assert.equal(objectBody(result.body).code, 'FIRST_PURCHASE_PAYMENT_REQUIRED');
  }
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
  const defaultQuote = await learner.request(
    'GET',
    `/api/v1/enrollments/${enrollment}/payment-order-quote`,
  );
  assert.equal(defaultQuote.status, 200);
  assert.equal(objectBody(defaultQuote.body).credit_units, 6);
  assert.equal(objectBody(defaultQuote.body).amount_vnd, 600000);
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
  const mentorBeforePayment = await ctx.client(teacher);
  // UAT-02: clearing optional external backup Meet link succeeds cleanly because built-in WebRTC is primary
  const removal = await mentorBeforePayment.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: null,
    version: 1,
  });
  assert.equal(removal.status, 200, JSON.stringify(removal.body));
  assert.equal(objectBody(removal.body).default_meeting_url, null);
  const restored = await mentorBeforePayment.request('PATCH', '/api/v1/teachers/me/profile', {
    default_meeting_url: meetingUrl,
    version: 2,
  });
  assert.equal(restored.status, 200, JSON.stringify(restored.body));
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

  // UAT-02: booking succeeds cleanly even when teacher has no external default_meeting_url (built-in WebRTC classroom)
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET default_meeting_url=NULL WHERE user_id=$1',
    [teacher.id],
  );
  const booked = await learner.request('POST', '/api/v1/lessons', lesson, write());
  assert.equal(booked.status, 201, JSON.stringify(booked.body));
  assert.equal(objectBody(booked.body).meeting_url, null);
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
  const learnerAfter = await ctx.client(studentActor);
  const mentor = await ctx.client(teacher);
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

test('atomic trial submission books initial_slot in one transaction and rolls back cleanly on slot conflict or wrong teacher', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());
  const studentA = await ctx.actor('student');
  const studentB = await ctx.actor('student');
  const teacherWithSlot = await ctx.actor('teacher');
  const teacherNoSlot = await ctx.actor('teacher');
  const learnerA = await ctx.client(studentA);
  const learnerB = await ctx.client(studentB);

  const trialCourseId = randomUUID();
  const paidCourseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id,code,title,package_units,price_vnd,is_trial_eligible,lesson_duration_minutes)
     VALUES($1,$2,'Trial 1-1',1,0,TRUE,60),($3,$4,'Paid 12',12,3600000,FALSE,60)`,
    [
      trialCourseId,
      'TR-' + trialCourseId.slice(0, 8),
      paidCourseId,
      'PD-' + paidCourseId.slice(0, 8),
    ],
  );

  const meetingUrl = 'https://meet.google.com/atomic-trial-room';
  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET default_meeting_url=$1, is_listed_publicly=TRUE WHERE user_id IN ($2,$3)',
    [meetingUrl, teacherWithSlot.id, teacherNoSlot.id],
  );

  const start = new Date(ctx.clock.now().getTime() + 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const slotId = randomUUID();
  await ctx.fixtures.query(
    'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
    [slotId, teacherWithSlot.id, start, end],
  );

  // GET /api/v1/teachers?first_purchase=true returns exact upcoming_slots_count & next_slot_at
  const teachersRes = await learnerA.request(
    'GET',
    '/api/v1/teachers?first_purchase=true&duration_minutes=60&limit=100',
  );
  assert.equal(teachersRes.status, 200);
  const teacherItems = (teachersRes.body as { items: Array<Record<string, unknown>> }).items;
  const openTeacher = teacherItems.find((row) => row.id === teacherWithSlot.id);
  const emptyTeacher = teacherItems.find((row) => row.id === teacherNoSlot.id);
  assert.equal(openTeacher?.upcoming_slots_count, 1);
  assert.equal(openTeacher?.next_slot_at, start.toISOString());
  assert.equal(emptyTeacher?.upcoming_slots_count, 0);
  assert.equal(emptyTeacher?.next_slot_at, null);

  // initial_slot rejected for non-trial request_kind
  const paidWithSlot = await learnerA.request(
    'POST',
    learnerPath,
    {
      course_id: paidCourseId,
      mentor_id: teacherWithSlot.id,
      request_kind: 'standard',
      initial_slot: { availability_id: slotId, starts_at: start.toISOString() },
    },
    write(),
  );
  assert.equal(paidWithSlot.status, 422);

  // Mismatched slot teacher rolls back completely (zero enrollments, trial_used remains false)
  const wrongStart = new Date(start.getTime() + 2 * 60 * 60 * 1000);
  const secondTeacherSlotId = randomUUID();
  await ctx.fixtures.query(
    'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
    [
      secondTeacherSlotId,
      teacherNoSlot.id,
      wrongStart,
      new Date(wrongStart.getTime() + 60 * 60 * 1000),
    ],
  );
  const wrongTeacherRes = await learnerA.request(
    'POST',
    learnerPath,
    {
      course_id: trialCourseId,
      mentor_id: teacherWithSlot.id,
      request_kind: 'trial',
      initial_slot: { availability_id: secondTeacherSlotId, starts_at: wrongStart.toISOString() },
    },
    write(),
  );
  assert.equal(wrongTeacherRes.status, 409);
  assert.equal(objectBody(wrongTeacherRes.body).code, 'FIRST_LESSON_REQUIRES_MENTOR');
  const catalogAfterWrong = objectBody(
    (await learnerA.request('GET', '/api/v1/student/catalog')).body,
  );
  assert.equal(catalogAfterWrong.trial_used, false);
  const enrollsAfterWrong = (
    await ctx.fixtures.query('SELECT id FROM enrollments WHERE student_id=$1', [studentA.id])
  ).rows;
  assert.equal(enrollsAfterWrong.length, 0);

  // Happy path: learnerA atomically claims trial + books slotId in 1 request
  const submitKey = write();
  const atomicRes = await learnerA.request(
    'POST',
    learnerPath,
    {
      course_id: trialCourseId,
      mentor_id: teacherWithSlot.id,
      request_kind: 'trial',
      initial_slot: { availability_id: slotId, starts_at: start.toISOString() },
    },
    submitKey,
  );
  assert.equal(atomicRes.status, 201, JSON.stringify(atomicRes.body));
  const atomicBody = objectBody(atomicRes.body);
  assert.equal(atomicBody.status, 'approved');
  assert.equal(typeof atomicBody.enrollment_id, 'string');
  assert.equal(typeof atomicBody.booked_lesson_id, 'string');

  // Idempotent replay returns exact same body
  const replay = await learnerA.request(
    'POST',
    learnerPath,
    {
      course_id: trialCourseId,
      mentor_id: teacherWithSlot.id,
      request_kind: 'trial',
      initial_slot: { availability_id: slotId, starts_at: start.toISOString() },
    },
    submitKey,
  );
  assert.deepEqual(replay.body, atomicRes.body);

  // Verify credit reserved and lesson exists
  const ledger = objectBody(
    (
      await learnerA.request(
        'GET',
        `/api/v1/enrollments/${atomicBody.enrollment_id}/credit-ledger?limit=5`,
      )
    ).body,
  );
  assert.deepEqual(ledger.totals, { available: 0, reserved: 1, consumed: 0 });

  // Slot conflict: learnerB trying to book the already-taken slotId gets 409 and full rollback
  const conflictRes = await learnerB.request(
    'POST',
    learnerPath,
    {
      course_id: trialCourseId,
      mentor_id: teacherWithSlot.id,
      request_kind: 'trial',
      initial_slot: { availability_id: slotId, starts_at: start.toISOString() },
    },
    write(),
  );
  assert.equal(conflictRes.status, 409);
  assert.ok(
    ['ENROLLMENT_NO_TEACHER_SLOTS', 'SLOT_CONFLICT'].includes(
      String(objectBody(conflictRes.body).code),
    ),
  );
  const enrollsB = (
    await ctx.fixtures.query('SELECT id FROM enrollments WHERE student_id=$1', [studentB.id])
  ).rows;
  assert.equal(enrollsB.length, 0);
  const catalogB = objectBody((await learnerB.request('GET', '/api/v1/student/catalog')).body);
  assert.equal(catalogB.trial_used, false);
});
