import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { objectBody, testApp } from '../helpers/test-app';

const catalogPath = '/api/v1/student/catalog';
const requestPath = '/api/v1/student/enrollment-request';
const write = () => ({ 'idempotency-key': randomUUID() });

test('student catalog lists active courses with trial status and allows multi-course + single trial self-enrollment', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());

  const studentActor = await ctx.actor('student');
  const freeTrialStudentActor = await ctx.actor('student');
  const teacher1 = await ctx.actor('teacher');
  const teacher2 = await ctx.actor('teacher');

  const studentClient = await ctx.client(studentActor);
  const freeTrialClient = await ctx.client(freeTrialStudentActor);
  const teacherClient = await ctx.client(teacher1);

  for (const s of [studentActor, freeTrialStudentActor]) {
    await ctx.fixtures.query(
      `INSERT INTO admission_requests(id,kind,display_name,email,motivation,availability,
         request_key,request_hash,status,user_id,reviewed_by,reviewed_at)
       VALUES($1,'student',$2,$3,'Work','Evenings',$4,$5,'accepted',$6,
         (SELECT user_id FROM user_roles WHERE role='admin' LIMIT 1),CURRENT_TIMESTAMP)`,
      [
        randomUUID(),
        s.display_name,
        s.email,
        randomUUID(),
        randomUUID().replaceAll('-', '').repeat(2),
        s.id,
      ],
    );
  }

  await ctx.fixtures.query(
    'UPDATE teacher_profiles SET default_meeting_url=$1, is_listed_publicly=TRUE WHERE user_id IN ($2,$3)',
    ['https://meet.google.com/f08-test-room', teacher1.id, teacher2.id],
  );

  const start = new Date(ctx.clock.now().getTime() + 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  const slot1 = randomUUID();
  const slot2 = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at)
     VALUES($1,$2,$5,$6),($3,$4,$5,$6)`,
    [slot1, teacher1.id, slot2, teacher2.id, start, end],
  );

  const courseStd1 = randomUUID();
  const courseStd2 = randomUUID();
  const courseTrial1 = randomUUID();
  const courseTrial2 = randomUUID();
  const courseFreeTrial = randomUUID();
  const courseInactive = randomUUID();

  await ctx.fixtures.query(
    `INSERT INTO courses(id,code,title,package_units,price_vnd,is_trial_eligible,active) VALUES
       ($1,$7,'Giao tiếp cơ bản',12,3600000,FALSE,TRUE),
       ($2,$8,'IELTS chuyên sâu',16,4800000,FALSE,TRUE),
       ($3,$9,'Học thử 1-1',1,99000,TRUE,TRUE),
       ($4,$10,'Học thử IELTS',2,149000,TRUE,TRUE),
       ($5,$11,'Học thử miễn phí',1,0,TRUE,TRUE),
       ($6,$12,'Khóa ẩn',8,2400000,FALSE,FALSE)`,
    [
      courseStd1,
      courseStd2,
      courseTrial1,
      courseTrial2,
      courseFreeTrial,
      courseInactive,
      'COMM-' + randomUUID().slice(0, 6),
      'IELTS-' + randomUUID().slice(0, 6),
      'TRIAL-' + randomUUID().slice(0, 6),
      'TRIAL2-' + randomUUID().slice(0, 6),
      'TRIAL-FREE-' + randomUUID().slice(0, 6),
      'INACTIVE-' + randomUUID().slice(0, 6),
    ],
  );

  // Teacher cannot access student catalog
  assert.equal((await teacherClient.request('GET', catalogPath)).status, 403);

  // Student sees active courses only, trial_used = false
  const initialCatalog = await studentClient.request('GET', catalogPath);
  assert.equal(initialCatalog.status, 200, JSON.stringify(initialCatalog.body));
  const catalogBody = objectBody(initialCatalog.body);
  assert.equal(catalogBody.trial_used, false);
  const catalogItems = catalogBody.items as Array<Record<string, unknown>>;
  assert.ok(catalogItems.some((c) => c.id === courseStd1 && c.is_trial_eligible === false));
  assert.ok(catalogItems.some((c) => c.id === courseStd2 && c.is_trial_eligible === false));
  assert.ok(catalogItems.some((c) => c.id === courseTrial1 && c.is_trial_eligible === true));
  assert.equal(
    catalogItems.some((c) => c.id === courseInactive),
    false,
  );

  // 1. Self-enroll in 1st standard course (no FIRST_PURCHASE_COURSE_ID required)
  const firstEnroll = await studentClient.request(
    'POST',
    requestPath,
    { course_id: courseStd1, mentor_id: teacher1.id, request_kind: 'standard' },
    write(),
  );
  assert.equal(firstEnroll.status, 201, JSON.stringify(firstEnroll.body));
  const req1 = objectBody(firstEnroll.body);
  assert.equal(req1.status, 'approved');
  assert.equal(req1.request_kind, 'standard');
  assert.equal(typeof req1.enrollment_id, 'string');

  // 2. Same course again -> 409
  const duplicateCourse = await studentClient.request(
    'POST',
    requestPath,
    { course_id: courseStd1, mentor_id: teacher1.id },
    write(),
  );
  assert.equal(duplicateCourse.status, 409);

  // 3. Student holding active enrollment for courseStd1 can self-enroll in 2nd course courseStd2
  const secondEnroll = await studentClient.request(
    'POST',
    requestPath,
    { course_id: courseStd2, mentor_id: teacher2.id, request_kind: 'upgrade' },
    write(),
  );
  assert.equal(secondEnroll.status, 201, JSON.stringify(secondEnroll.body));
  const req2 = objectBody(secondEnroll.body);
  assert.equal(req2.status, 'approved');
  assert.equal(req2.request_kind, 'upgrade');
  assert.notEqual(req2.enrollment_id, req1.enrollment_id);

  const enrollmentsRes = await studentClient.request('GET', '/api/v1/enrollments');
  assert.equal(enrollmentsRes.status, 200);
  const enrolledItems = objectBody(enrollmentsRes.body).items as Array<Record<string, unknown>>;
  assert.equal(enrolledItems.length, 2);

  // 4. Student submits 1st trial request -> succeeds
  const firstTrial = await studentClient.request(
    'POST',
    requestPath,
    { course_id: courseTrial1, mentor_id: teacher1.id, request_kind: 'trial' },
    write(),
  );
  assert.equal(firstTrial.status, 201, JSON.stringify(firstTrial.body));
  assert.equal(objectBody(firstTrial.body).request_kind, 'trial');

  // Catalog now reports trial_used = true and already_enrolled = true for enrolled courses
  const afterTrialCatalog = await studentClient.request('GET', catalogPath);
  assert.equal(afterTrialCatalog.status, 200);
  const afterBody = objectBody(afterTrialCatalog.body);
  assert.equal(afterBody.trial_used, true);
  const afterItems = afterBody.items as Array<Record<string, unknown>>;
  assert.equal(afterItems.find((c) => c.id === courseStd1)?.already_enrolled, true);
  assert.equal(afterItems.find((c) => c.id === courseTrial2)?.already_enrolled, false);

  // 5. 2nd trial request for another trial course -> 409 TRIAL_ALREADY_USED
  const secondTrial = await studentClient.request(
    'POST',
    requestPath,
    { course_id: courseTrial2, mentor_id: teacher2.id, request_kind: 'trial' },
    write(),
  );
  assert.equal(secondTrial.status, 409);
  assert.equal(objectBody(secondTrial.body).code, 'TRIAL_ALREADY_USED');

  // 6. Free (0 VND) trial auto-grants complimentary credits so student can book right away
  const freeTrial = await freeTrialClient.request(
    'POST',
    requestPath,
    { course_id: courseFreeTrial, mentor_id: teacher1.id, request_kind: 'trial' },
    write(),
  );
  assert.equal(freeTrial.status, 201, JSON.stringify(freeTrial.body));
  const freeEnrollmentId = String(objectBody(freeTrial.body).enrollment_id);
  const ledgerRes = await freeTrialClient.request(
    'GET',
    `/api/v1/enrollments/${freeEnrollmentId}/credit-ledger`,
  );
  assert.equal(ledgerRes.status, 200);
  assert.equal((objectBody(ledgerRes.body).totals as Record<string, unknown>).available, 1);
});
