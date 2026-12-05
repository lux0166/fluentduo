import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { objectBody, testApp } from '../helpers/test-app';

const requestPath = '/api/v1/student/enrollment-request';
const write = () => ({ 'idempotency-key': randomUUID() });

test('upgrading from a trial enrollment transfers the existing PCE framework and exposes teacher headline/specialties', async (t) => {
  const ctx = await testApp();
  t.after(() => ctx.close());

  const studentActor = await ctx.actor('student');
  const teacherActor = await ctx.actor('teacher');
  const studentClient = await ctx.client(studentActor);

  await ctx.fixtures.query(
    `INSERT INTO admission_requests(id,kind,display_name,email,motivation,availability,
       request_key,request_hash,status,user_id,reviewed_by,reviewed_at)
     VALUES($1,'student',$2,$3,'Work','Evenings',$4,$5,'accepted',$6,
       (SELECT user_id FROM user_roles WHERE role='admin' LIMIT 1),CURRENT_TIMESTAMP)`,
    [
      randomUUID(),
      studentActor.display_name,
      studentActor.email,
      randomUUID(),
      randomUUID().replaceAll('-', '').repeat(2),
      studentActor.id,
    ],
  );

  await ctx.fixtures.query(
    `UPDATE teacher_profiles
     SET default_meeting_url = $1,
         headline = $2,
         specialties = $3
     WHERE user_id = $4`,
    [
      'https://meet.google.com/pce-trial-continuity',
      'Chuyên luyện giao tiếp công việc A2–B1',
      'Business English, A2, phỏng vấn',
      teacherActor.id,
    ],
  );

  const start = new Date(ctx.clock.now().getTime() + 24 * 60 * 60 * 1000);
  const end = new Date(start.getTime() + 60 * 60 * 1000);
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at)
     VALUES($1,$2,$3,$4)`,
    [randomUUID(), teacherActor.id, start, end],
  );

  // Verify GET /api/v1/teachers returns headline and specialties
  const teachersRes = await studentClient.request('GET', '/api/v1/teachers?first_purchase=true');
  assert.equal(teachersRes.status, 200, JSON.stringify(teachersRes.body));
  const teacherItems = objectBody(teachersRes.body).items as Array<Record<string, unknown>>;
  const matchedTeacher = teacherItems.find((row) => row.id === teacherActor.id);
  assert.ok(matchedTeacher, 'expected teacher with meeting room in first_purchase list');
  assert.equal(matchedTeacher.headline, 'Chuyên luyện giao tiếp công việc A2–B1');
  assert.equal(matchedTeacher.specialties, 'Business English, A2, phỏng vấn');

  const trialCourseId = randomUUID();
  const paidCourseId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO courses(id,code,title,package_units,price_vnd,is_trial_eligible,active) VALUES
       ($1,$3,'Học thử 1-1 miễn phí',2,0,TRUE,TRUE),
       ($2,$4,'Giao tiếp công việc 1-1',12,3600000,FALSE,TRUE)`,
    [
      trialCourseId,
      paidCourseId,
      'TRIAL-' + randomUUID().slice(0, 6),
      'PAID-' + randomUUID().slice(0, 6),
    ],
  );

  // Step 1: Student enrolls in the complimentary trial course
  const trialRes = await studentClient.request(
    'POST',
    requestPath,
    {
      course_id: trialCourseId,
      mentor_id: teacherActor.id,
      request_kind: 'trial',
    },
    write(),
  );
  assert.equal(trialRes.status, 201, JSON.stringify(trialRes.body));
  const trialEnrollmentId = String(objectBody(trialRes.body).enrollment_id);
  assert.ok(trialEnrollmentId);

  const afterTrialFrameworks = await ctx.fixtures.query<{
    id: string;
    enrollment_id: string | null;
  }>(
    `SELECT id, enrollment_id FROM curriculum_frameworks
     WHERE student_id = $1 AND status <> 'superseded'`,
    [studentActor.id],
  );
  assert.equal(afterTrialFrameworks.rows.length, 1);
  const trialFw = afterTrialFrameworks.rows[0];
  assert.ok(trialFw);
  const frameworkId = trialFw.id;
  assert.equal(trialFw.enrollment_id, trialEnrollmentId);

  const modulesAfterTrial = await ctx.fixtures.query<{ id: string }>(
    `SELECT id FROM curriculum_modules WHERE framework_id = $1`,
    [frameworkId],
  );
  assert.ok(modulesAfterTrial.rows.length >= 1, 'expected Stage 2 Module 1 after trial enrollment');
  const trialModuleCount = modulesAfterTrial.rows.length;

  // Step 2: Student upgrades to paid course — existing framework must transfer without creating a duplicate
  const paidRes = await studentClient.request(
    'POST',
    requestPath,
    {
      course_id: paidCourseId,
      mentor_id: teacherActor.id,
      request_kind: 'upgrade',
    },
    write(),
  );
  assert.equal(paidRes.status, 201, JSON.stringify(paidRes.body));
  const paidEnrollmentId = String(objectBody(paidRes.body).enrollment_id);
  assert.ok(paidEnrollmentId);
  assert.notEqual(paidEnrollmentId, trialEnrollmentId);

  const afterPaidFrameworks = await ctx.fixtures.query<{
    id: string;
    enrollment_id: string | null;
  }>(
    `SELECT id, enrollment_id FROM curriculum_frameworks
     WHERE student_id = $1 AND status <> 'superseded'`,
    [studentActor.id],
  );
  assert.equal(
    afterPaidFrameworks.rows.length,
    1,
    'upgrading from trial must not create a second curriculum_framework',
  );
  const paidFw = afterPaidFrameworks.rows[0];
  assert.ok(paidFw);
  assert.equal(paidFw.id, frameworkId);
  assert.equal(paidFw.enrollment_id, paidEnrollmentId);

  const modulesAfterPaid = await ctx.fixtures.query<{ id: string }>(
    `SELECT id FROM curriculum_modules WHERE framework_id = $1`,
    [frameworkId],
  );
  assert.equal(
    modulesAfterPaid.rows.length,
    trialModuleCount,
    'existing trial modules must be preserved without regenerating duplicates',
  );
});
