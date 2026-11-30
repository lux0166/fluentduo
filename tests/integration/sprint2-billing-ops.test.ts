import { strict as assert } from 'node:assert';
import { createHmac, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody, valueId } from '../helpers/test-app';
import { creditBalance } from '../../apps/api/src/modules/billing/billing.public';
import {
  demoCardCheckoutOutput,
  paymentOrderOutput,
  webhookReceiptOutput,
} from '../../apps/api/src/modules/billing/billing.dto';

const SEPAY_SECRET = 'sepay-integration-test-secret-32-chars-minimum';

let sandboxCtx: Awaited<ReturnType<typeof testApp>>;
let sepayCtx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  sandboxCtx = await testApp(process.env, {
    BILLING_WEBHOOK_PROVIDER: 'vietqr_sandbox',
    BILLING_WEBHOOK_SECRET: undefined,
  });
  sepayCtx = await testApp(process.env, {
    BILLING_WEBHOOK_PROVIDER: 'vietqr_sepay',
    BILLING_WEBHOOK_SECRET: SEPAY_SECRET,
  });
});

after(async () => {
  if (sepayCtx) await sepayCtx.close();
  if (sandboxCtx) await sandboxCtx.close();
});

async function createCourseAndEnrollment(
  adminClient: Awaited<ReturnType<typeof sandboxCtx.client>>,
  studentId: string,
  teacherId: string,
  title: string,
  packageUnits = 8,
  priceVnd = 2_400_000,
) {
  const course = await adminClient.request('POST', '/api/v1/courses', {
    code: `S2-${randomUUID().slice(0, 10)}`,
    title,
    package_units: packageUnits,
    price_vnd: priceVnd,
  });
  assert.equal(course.status, 201, JSON.stringify(course.body));
  const courseId = valueId(course.body);
  const enrollment = await adminClient.request(
    'POST',
    '/api/v1/enrollments',
    {
      student_id: studentId,
      mentor_id: teacherId,
      course_id: courseId,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(enrollment.status, 201, JSON.stringify(enrollment.body));
  return { courseId, enrollmentId: valueId(enrollment.body) };
}

test('F2.1: vietqr_sepay accepts SePay Apikey + camelCase VN timestamp, preserves legacy HMAC, and rejects invalid auth before DB', async () => {
  sepayCtx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const admin = await sepayCtx.actor('admin');
  const teacher = await sepayCtx.actor('teacher');
  const student = await sepayCtx.actor('student');
  const a = await sepayCtx.client(admin);
  const s = await sepayCtx.client(student);

  const { enrollmentId } = await createCourseAndEnrollment(
    a,
    student.id,
    teacher.id,
    'SePay Adapter Course',
    4,
    1_200_000,
  );

  const orderRes1 = await s.request(
    'POST',
    '/api/v1/payment-orders',
    { enrollment_id: enrollmentId, credit_units: 2 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(orderRes1.status, 201, JSON.stringify(orderRes1.body));
  const order1 = paymentOrderOutput.parse(orderRes1.body);
  assert.equal(order1.provider, 'vietqr_sepay');
  assert.equal(order1.sandbox_checkout_available, false);

  const sepayPayload = {
    id: 927041,
    gateway: 'MBBank',
    transactionDate: '2026-10-24 07:05:00',
    accountNumber: order1.account_number,
    code: null,
    content: `MBVCB.888 ${order1.order_code} HOC PHI`,
    transferType: 'in',
    transferAmount: order1.amount_vnd,
    accumulated: 5_000_000,
    subAccount: null,
    referenceCode: 'FT261024001',
    description: '',
  };

  // Missing auth header -> 401 before touching DB
  const missingAuth = await fetch(`${sepayCtx.base}/api/v1/billing/webhooks/vietqr_sepay`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sepayPayload),
  });
  assert.equal(missingAuth.status, 401);
  assert.equal(objectBody(await missingAuth.json()).code, 'INVALID_WEBHOOK_SIGNATURE');

  // Wrong Apikey -> 401 before touching DB
  const wrongKey = await fetch(`${sepayCtx.base}/api/v1/billing/webhooks/vietqr_sepay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: 'Apikey wrong-sepay-secret',
    },
    body: JSON.stringify(sepayPayload),
  });
  assert.equal(wrongKey.status, 401);
  assert.equal(objectBody(await wrongKey.json()).code, 'INVALID_WEBHOOK_SIGNATURE');

  const countBefore = await sepayCtx.db.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM payment_webhook_events WHERE provider_tx_id=$1`,
    ['927041'],
  );
  assert.equal(countBefore.rows[0]?.n, 0);

  // Valid SePay Apikey + camelCase payload -> 200 matched + credits granted
  const sepayOk = await fetch(`${sepayCtx.base}/api/v1/billing/webhooks/vietqr_sepay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Apikey ${SEPAY_SECRET}`,
    },
    body: JSON.stringify(sepayPayload),
  });
  assert.equal(sepayOk.status, 200);
  const receipt1 = webhookReceiptOutput.parse(await sepayOk.json());
  assert.equal(receipt1.status, 'matched');
  assert.equal(receipt1.order_id, order1.id);
  assert.ok(receipt1.payment_id);

  const eventRow = (
    await sepayCtx.db.query<{ occurred_at: Date; verification_mode: string }>(
      `SELECT occurred_at, verification_mode FROM payment_webhook_events WHERE id=$1`,
      [receipt1.id],
    )
  ).rows[0];
  assert.equal(eventRow?.verification_mode, 'live_hmac');
  assert.equal(eventRow?.occurred_at.toISOString(), '2026-10-24T00:05:00.000Z');
  assert.deepEqual(await creditBalance(sepayCtx.db, enrollmentId), {
    available: 2,
    reserved: 0,
    consumed: 0,
  });

  // Legacy HMAC header + snake_case payload also works on vietqr_sepay
  const orderRes2 = await s.request(
    'POST',
    '/api/v1/payment-orders',
    { enrollment_id: enrollmentId, credit_units: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(orderRes2.status, 201);
  const order2 = paymentOrderOutput.parse(orderRes2.body);
  const legacyPayload = {
    provider_tx_id: `LEGACY-${randomUUID().slice(0, 8)}`,
    account_number: order2.account_number,
    transfer_direction: 'in',
    currency: 'VND',
    amount_vnd: order2.amount_vnd,
    transfer_content: order2.order_code,
    occurred_at: '2026-10-24T00:10:00.000Z',
  };
  const rawLegacy = JSON.stringify(legacyPayload);
  const hmacSig = `sha256=${createHmac('sha256', SEPAY_SECRET).update(rawLegacy).digest('hex')}`;
  const hmacOk = await fetch(`${sepayCtx.base}/api/v1/billing/webhooks/vietqr_sepay`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-webhook-signature': hmacSig,
    },
    body: rawLegacy,
  });
  assert.equal(hmacOk.status, 200);
  const receipt2 = webhookReceiptOutput.parse(await hmacOk.json());
  assert.equal(receipt2.status, 'matched');
  assert.equal(receipt2.order_id, order2.id);

  // Demo checkout is strictly 404 on vietqr_sepay
  const orderRes3 = await s.request(
    'POST',
    '/api/v1/payment-orders',
    { enrollment_id: enrollmentId, credit_units: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  const order3 = paymentOrderOutput.parse(orderRes3.body);
  const demoBlocked = await s.request(
    'POST',
    `/api/v1/payment-orders/${order3.id}/demo-checkout`,
    {
      version: order3.version,
      card_number: '4242 4242 4242 4242',
      cardholder_name: 'NGUYEN VAN DEMO',
      expiry: '12/29',
      cvv: '123',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(demoBlocked.status, 404);
});

test('F2.2: sandbox demo card checkout handles approved, declined, amount_mismatch, rejects real cards, and never stores PAN/CVV', async () => {
  sandboxCtx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const admin = await sandboxCtx.actor('admin');
  const teacher = await sandboxCtx.actor('teacher');
  const student = await sandboxCtx.actor('student');
  const stranger = await sandboxCtx.actor('student');
  const a = await sandboxCtx.client(admin);
  const t = await sandboxCtx.client(teacher);
  const s = await sandboxCtx.client(student);
  const o = await sandboxCtx.client(stranger);

  const { enrollmentId } = await createCourseAndEnrollment(
    a,
    student.id,
    teacher.id,
    'Demo Card Course',
    4,
    1_200_000,
  );

  const created = await s.request(
    'POST',
    '/api/v1/payment-orders',
    { enrollment_id: enrollmentId, credit_units: 2 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(created.status, 201);
  const order = paymentOrderOutput.parse(created.body);
  assert.equal(order.sandbox_checkout_available, true);

  // Teacher forbidden, stranger 404
  const teacherTry = await t.request(
    'POST',
    `/api/v1/payment-orders/${order.id}/demo-checkout`,
    {
      version: order.version,
      card_number: '4242 4242 4242 4242',
      cardholder_name: 'NGUYEN VAN DEMO',
      expiry: '12/29',
      cvv: '123',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(teacherTry.status, 403);

  const strangerTry = await o.request(
    'POST',
    `/api/v1/payment-orders/${order.id}/demo-checkout`,
    {
      version: order.version,
      card_number: '4242 4242 4242 4242',
      cardholder_name: 'NGUYEN VAN DEMO',
      expiry: '12/29',
      cvv: '123',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(strangerTry.status, 404);

  // Real card rejected with 422 DEMO_CARD_UNSUPPORTED
  const realCard = await s.request(
    'POST',
    `/api/v1/payment-orders/${order.id}/demo-checkout`,
    {
      version: order.version,
      card_number: '4111 1111 1111 1111',
      cardholder_name: 'REAL USER',
      expiry: '12/29',
      cvv: '123',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(realCard.status, 422);
  assert.equal(objectBody(realCard.body).code, 'DEMO_CARD_UNSUPPORTED');

  // Declined card returns 422 DEMO_CARD_DECLINED and leaves order pending
  const declined = await s.request(
    'POST',
    `/api/v1/payment-orders/${order.id}/demo-checkout`,
    {
      version: order.version,
      card_number: '4000 0000 0000 0002',
      cardholder_name: 'NGUYEN VAN DEMO',
      expiry: '12/29',
      cvv: '000',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(declined.status, 422);
  assert.equal(objectBody(declined.body).code, 'DEMO_CARD_DECLINED');

  // Amount mismatch card pushes needs_review event with AMOUNT_MISMATCH, order stays pending
  const mismatch = await s.request(
    'POST',
    `/api/v1/payment-orders/${order.id}/demo-checkout`,
    {
      version: order.version,
      card_number: '4000 0000 0000 0099',
      cardholder_name: 'NGUYEN VAN DEMO',
      expiry: '12/29',
      cvv: '999',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(mismatch.status, 200, JSON.stringify(mismatch.body));
  const mismatchDto = demoCardCheckoutOutput.parse(mismatch.body);
  assert.equal(mismatchDto.scenario, 'amount_mismatch');
  assert.equal(mismatchDto.order.status, 'pending');
  assert.equal(mismatchDto.webhook_event.status, 'needs_review');
  assert.equal(mismatchDto.webhook_event.exception_code, 'AMOUNT_MISMATCH');

  // Approved card settles order immediately and grants credits
  const approveKey = randomUUID();
  const approved = await s.request(
    'POST',
    `/api/v1/payment-orders/${order.id}/demo-checkout`,
    {
      version: order.version,
      card_number: '4242 4242 4242 4242',
      cardholder_name: 'NGUYEN VAN DEMO',
      expiry: '12/29',
      cvv: '123',
    },
    { 'Idempotency-Key': approveKey },
  );
  assert.equal(approved.status, 200, JSON.stringify(approved.body));
  const approvedDto = demoCardCheckoutOutput.parse(approved.body);
  assert.equal(approvedDto.scenario, 'approved');
  assert.equal(approvedDto.order.status, 'paid');
  assert.equal(approvedDto.order.sandbox_checkout_available, false);
  assert.equal(approvedDto.webhook_event.status, 'matched');

  // Verify idempotent replay
  const replay = await s.request(
    'POST',
    `/api/v1/payment-orders/${order.id}/demo-checkout`,
    {
      version: order.version,
      card_number: '4242 4242 4242 4242',
      cardholder_name: 'NGUYEN VAN DEMO',
      expiry: '12/29',
      cvv: '123',
    },
    { 'Idempotency-Key': approveKey },
  );
  assert.equal(replay.status, 200);
  assert.equal(
    demoCardCheckoutOutput.parse(replay.body).webhook_event.id,
    approvedDto.webhook_event.id,
  );

  assert.deepEqual(await creditBalance(sandboxCtx.db, enrollmentId), {
    available: 2,
    reserved: 0,
    consumed: 0,
  });

  // Never store PAN or CVV in raw_payload
  const rawPayloads = (
    await sandboxCtx.db.query<{ raw_payload: Record<string, unknown> }>(
      `SELECT raw_payload FROM payment_webhook_events WHERE id IN ($1, $2)`,
      [mismatchDto.webhook_event.id, approvedDto.webhook_event.id],
    )
  ).rows;
  for (const row of rawPayloads) {
    const serialized = JSON.stringify(row.raw_payload);
    assert.equal(serialized.includes('4242424242424242'), false);
    assert.equal(serialized.includes('4000000000000099'), false);
    assert.equal(serialized.includes('"cvv"'), false);
  }
});

test('F2.3: Admin overdue completion, 15m early no-show, teacher_display_name, enrollment_id lesson filter, enrollment course search, and course PATCH', async () => {
  sandboxCtx.clock.instant = new Date('2026-10-24T00:00:00.000Z');
  const admin = await sandboxCtx.actor('admin');
  const teacher = await sandboxCtx.actor('teacher');
  const student1 = await sandboxCtx.actor('student');
  const student2 = await sandboxCtx.actor('student');
  await sandboxCtx.fixtures.query(`UPDATE users SET display_name=$2 WHERE id=$1`, [
    teacher.id,
    'Cô Lan Phương',
  ]);
  const a = await sandboxCtx.client(admin);
  const t = await sandboxCtx.client(teacher);
  const s1 = await sandboxCtx.client(student1);
  const s2 = await sandboxCtx.client(student2);

  // Create two distinct courses and enrollments
  const first = await createCourseAndEnrollment(
    a,
    student1.id,
    teacher.id,
    'IELTS Speaking Accelerator 2026',
    6,
    3_000_000,
  );
  const second = await createCourseAndEnrollment(
    a,
    student2.id,
    teacher.id,
    'Business Presentation Mastery',
    4,
    2_000_000,
  );

  // Enrollment search by course title snapshot (case-insensitive)
  const searchRes = await a.request('GET', '/api/v1/enrollments?q=speaking%20accelerator');
  assert.equal(searchRes.status, 200);
  const searchIds = z
    .object({ items: z.array(z.object({ id: z.string() })) })
    .parse(searchRes.body)
    .items.map((item) => item.id);
  assert.equal(searchIds.includes(first.enrollmentId), true);
  assert.equal(searchIds.includes(second.enrollmentId), false);

  // PATCH /courses/:id updates title, package_units, price_vnd without mutating existing enrollment snapshot
  const patchCourse = await a.request('PATCH', `/api/v1/courses/${first.courseId}`, {
    title: 'IELTS Speaking Pro 2027',
    package_units: 12,
    price_vnd: 6_600_000,
    version: 1,
    reason: 'New cohort package pricing',
  });
  assert.equal(patchCourse.status, 200, JSON.stringify(patchCourse.body));
  const patchedCourseBody = objectBody(patchCourse.body);
  assert.equal(patchedCourseBody.title, 'IELTS Speaking Pro 2027');
  assert.equal(patchedCourseBody.package_units, 12);
  assert.equal(patchedCourseBody.price_vnd, 6_600_000);
  assert.equal(patchedCourseBody.version, 2);

  const existingEnrollment = await a.request('GET', `/api/v1/enrollments/${first.enrollmentId}`);
  assert.equal(existingEnrollment.status, 200);
  const snap = objectBody(existingEnrollment.body);
  assert.equal(snap.course_title_snapshot, 'IELTS Speaking Accelerator 2026');
  assert.equal(snap.package_units_snapshot, 6);
  assert.equal(snap.agreed_price_vnd, 3_000_000);

  // Fund both enrollments so lessons can be booked
  for (const enrollmentId of [first.enrollmentId, second.enrollmentId]) {
    const pay = await a.request(
      'POST',
      '/api/v1/payment-records',
      {
        enrollment_id: enrollmentId,
        amount_vnd: 1_000_000,
        credit_units: 3,
        method: 'bank_transfer',
        reference: `REF-${randomUUID().slice(0, 8)}`,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(pay.status, 201);
    const confirm = await a.request(
      'POST',
      `/api/v1/payment-records/${valueId(pay.body)}/confirmations`,
      { version: 1, reason: 'Confirmed' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(confirm.status, 200);
  }

  const avail = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-25T08:00:00Z',
    ends_at: '2026-10-25T13:00:00Z',
  });
  assert.equal(avail.status, 201);
  const availabilityId = valueId(avail.body);

  // Book lesson 1 (enrollment 1, 08:00-09:00), lesson 2 (enrollment 1, 09:00-10:00), lesson 3 (enrollment 2, 10:00-11:00)
  const book1 = await s1.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: first.enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-25T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(book1.status, 201);
  const lesson1Id = valueId(book1.body);

  const book2 = await s1.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: first.enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-25T09:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(book2.status, 201);
  const lesson2Id = valueId(book2.body);

  const book3 = await s2.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: second.enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-25T10:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(book3.status, 201);
  const lesson3Id = valueId(book3.body);

  // GET /lessons/:id returns teacher_display_name
  const detail = await a.request('GET', `/api/v1/lessons/${lesson1Id}`);
  assert.equal(detail.status, 200);
  assert.equal(objectBody(detail.body).teacher_display_name, 'Cô Lan Phương');

  // GET /lessons?enrollment_id=<first> filters strictly to enrollment 1
  const filtered = await a.request(
    'GET',
    `/api/v1/lessons?from=2026-10-25T00:00:00Z&to=2026-10-26T00:00:00Z&enrollment_id=${first.enrollmentId}`,
  );
  assert.equal(filtered.status, 200);
  const filteredIds = z
    .object({ items: z.array(z.object({ id: z.string() })) })
    .parse(filtered.body)
    .items.map((item) => item.id);
  assert.deepEqual(filteredIds.sort(), [lesson1Id, lesson2Id].sort());
  assert.equal(filteredIds.includes(lesson3Id), false);

  // 15m Early No-Show check on lesson 1 (08:00-09:00)
  sandboxCtx.clock.instant = new Date('2026-10-25T08:14:00.000Z');
  const tDay2 = await sandboxCtx.client(teacher);
  const aDay2 = await sandboxCtx.client(admin);
  const tooEarlyNoShow = await tDay2.request(
    'POST',
    `/api/v1/lessons/${lesson1Id}/completions`,
    { attendance: 'no_show', summary: 'Too early check', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(tooEarlyNoShow.status, 409);
  assert.equal(objectBody(tooEarlyNoShow.body).code, 'TOO_EARLY');

  // At starts_at + 15m: attended is STILL 409 TOO_EARLY, but no_show succeeds!
  sandboxCtx.clock.instant = new Date('2026-10-25T08:15:00.000Z');
  const tooEarlyAttended = await tDay2.request(
    'POST',
    `/api/v1/lessons/${lesson1Id}/completions`,
    { attendance: 'attended', summary: 'Early attended blocked', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(tooEarlyAttended.status, 409);
  assert.equal(objectBody(tooEarlyAttended.body).code, 'TOO_EARLY');

  const earlyNoShow = await tDay2.request(
    'POST',
    `/api/v1/lessons/${lesson1Id}/completions`,
    { attendance: 'no_show', summary: 'Student did not join after 15m', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(earlyNoShow.status, 200, JSON.stringify(earlyNoShow.body));
  assert.equal(objectBody(earlyNoShow.body).status, 'no_show');

  // Admin overdue completion on lesson 2 (09:00-10:00) at 10:30 consumes credit without refunding
  sandboxCtx.clock.instant = new Date('2026-10-25T10:30:00.000Z');
  const adminComplete = await aDay2.request(
    'POST',
    `/api/v1/lessons/${lesson2Id}/completions`,
    { attendance: 'attended', summary: 'Admin closed out overdue lesson', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(adminComplete.status, 200, JSON.stringify(adminComplete.body));
  assert.equal(objectBody(adminComplete.body).status, 'completed');

  // Credits for enrollment 1: started with 3, booked 2 (lesson1 no_show + lesson2 admin completed) => available: 1, reserved: 0, consumed: 2
  assert.deepEqual(await creditBalance(sandboxCtx.db, first.enrollmentId), {
    available: 1,
    reserved: 0,
    consumed: 2,
  });

  // Note saved for admin-completed lesson
  const noteRes = await aDay2.request('GET', `/api/v1/lessons/${lesson2Id}/notes`);
  assert.equal(noteRes.status, 200);
  assert.equal(objectBody(noteRes.body).summary, 'Admin closed out overdue lesson');
});
