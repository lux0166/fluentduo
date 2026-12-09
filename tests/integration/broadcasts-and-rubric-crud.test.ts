import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { SYSTEM_ROLE_IDS } from '../../apps/api/src/shared/authorization/permissions';
import { objectBody, testApp } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp();
});

after(async () => {
  if (ctx) await ctx.close();
});

test('admin broadcasts: RBAC, audience targeting (students/teachers/all), idempotency, and email outbox enqueue', async () => {
  const adminActor = await ctx.actor('admin');
  const studentActor = await ctx.actor('student');
  const teacherActor = await ctx.actor('teacher');
  const blockedStudent = await ctx.actor('student');
  await ctx.fixtures.query(`UPDATE users SET status = 'blocked' WHERE id = $1`, [
    blockedStudent.id,
  ]);

  const auditorActor = await ctx.actor('admin');
  auditorActor.permissions = ['dashboard.view', 'audit.view'];
  await ctx.fixtures.query('DELETE FROM user_admin_roles WHERE user_id = $1', [auditorActor.id]);
  await ctx.fixtures.query(`INSERT INTO user_admin_roles (user_id, role_id) VALUES ($1, $2)`, [
    auditorActor.id,
    SYSTEM_ROLE_IDS.auditor,
  ]);

  const admin = await ctx.client(adminActor);
  const auditor = await ctx.client(auditorActor);
  const student = await ctx.client(studentActor);

  assert.equal(
    (
      await student.request(
        'POST',
        '/api/v1/admin/broadcasts',
        { target_audience: 'all', title: 'Forbidden', body: 'Should fail', send_email: false },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    403,
  );
  assert.equal((await auditor.request('GET', '/api/v1/admin/broadcasts')).status, 403);

  // 1. Broadcast to students only without email
  const studentTitle = `Student Notice ${randomUUID().slice(0, 8)}`;
  const studentKey = randomUUID();
  const studentBroadcastRes = await admin.request(
    'POST',
    '/api/v1/admin/broadcasts',
    {
      target_audience: 'students',
      title: studentTitle,
      body: 'Lịch nghỉ lễ dành riêng cho học viên.',
      send_email: false,
    },
    { 'Idempotency-Key': studentKey },
  );
  assert.equal(studentBroadcastRes.status, 201, JSON.stringify(studentBroadcastRes.body));
  const studentBroadcast = objectBody(studentBroadcastRes.body);
  assert.equal(studentBroadcast.target_audience, 'students');
  assert.equal(studentBroadcast.send_email, false);
  assert.ok(Number(studentBroadcast.recipient_count) >= 1);

  // Idempotent replay returns identical result without duplicating notifications
  const replayRes = await admin.request(
    'POST',
    '/api/v1/admin/broadcasts',
    {
      target_audience: 'students',
      title: studentTitle,
      body: 'Lịch nghỉ lễ dành riêng cho học viên.',
      send_email: false,
    },
    { 'Idempotency-Key': studentKey },
  );
  assert.equal(replayRes.status, 201);
  assert.equal(objectBody(replayRes.body).id, studentBroadcast.id);

  const studentNotifs = await ctx.fixtures.query<{ user_id: string }>(
    `SELECT user_id FROM notifications WHERE dedupe_key LIKE $1`,
    [`broadcast:${studentBroadcast.id}:%`],
  );
  assert.ok(studentNotifs.rows.some((row) => row.user_id === studentActor.id));
  assert.ok(!studentNotifs.rows.some((row) => row.user_id === teacherActor.id));
  assert.ok(!studentNotifs.rows.some((row) => row.user_id === blockedStudent.id));

  const studentEmails = await ctx.fixtures.query<{ id: string }>(
    `SELECT id FROM email_outbox WHERE dedupe_key LIKE $1`,
    [`email:broadcast:${studentBroadcast.id}:%`],
  );
  assert.equal(studentEmails.rows.length, 0);

  // 2. Broadcast to teachers with send_email=true (respects email_marketing_enabled opt-in)
  const optedOutTeacher = await ctx.actor('teacher');
  await ctx.fixtures.query(
    `INSERT INTO notification_preferences (user_id, email_marketing_enabled)
     VALUES ($1, TRUE)
     ON CONFLICT (user_id) DO UPDATE SET email_marketing_enabled = TRUE`,
    [teacherActor.id],
  );
  const teacherTitle = `Teacher Notice ${randomUUID().slice(0, 8)}`;
  const teacherBroadcastRes = await admin.request(
    'POST',
    '/api/v1/admin/broadcasts',
    {
      target_audience: 'teachers',
      title: teacherTitle,
      body: 'Cập nhật quy trình giảng dạy mới.',
      send_email: true,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(teacherBroadcastRes.status, 201, JSON.stringify(teacherBroadcastRes.body));
  const teacherBroadcast = objectBody(teacherBroadcastRes.body);
  const teacherNotifs = await ctx.fixtures.query<{ user_id: string }>(
    `SELECT user_id FROM notifications WHERE dedupe_key LIKE $1`,
    [`broadcast:${teacherBroadcast.id}:%`],
  );
  assert.ok(teacherNotifs.rows.some((row) => row.user_id === teacherActor.id));
  assert.ok(teacherNotifs.rows.some((row) => row.user_id === optedOutTeacher.id));
  assert.ok(!teacherNotifs.rows.some((row) => row.user_id === studentActor.id));

  const teacherEmails = await ctx.fixtures.query<{ user_id: string; template_key: string }>(
    `SELECT user_id, template_key FROM email_outbox WHERE dedupe_key LIKE $1`,
    [`email:broadcast:${teacherBroadcast.id}:%`],
  );
  assert.ok(
    teacherEmails.rows.some(
      (row) => row.user_id === teacherActor.id && row.template_key === 'admin.broadcast',
    ),
  );
  assert.ok(
    !teacherEmails.rows.some((row) => row.user_id === optedOutTeacher.id),
    'Teachers with default email_marketing_enabled=false must NOT receive broadcast email',
  );

  // 3. Broadcast to all active users
  const allTitle = `All Notice ${randomUUID().slice(0, 8)}`;
  const allBroadcastRes = await admin.request(
    'POST',
    '/api/v1/admin/broadcasts',
    {
      target_audience: 'all',
      title: allTitle,
      body: 'Bảo trì hệ thống lúc 23:00.',
      send_email: false,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(allBroadcastRes.status, 201);
  const allBroadcast = objectBody(allBroadcastRes.body);
  const allNotifs = await ctx.fixtures.query<{ user_id: string }>(
    `SELECT user_id FROM notifications WHERE dedupe_key LIKE $1`,
    [`broadcast:${allBroadcast.id}:%`],
  );
  assert.ok(allNotifs.rows.some((row) => row.user_id === studentActor.id));
  assert.ok(allNotifs.rows.some((row) => row.user_id === teacherActor.id));
  assert.ok(allNotifs.rows.some((row) => row.user_id === adminActor.id));
  assert.ok(!allNotifs.rows.some((row) => row.user_id === blockedStudent.id));

  // 4. List history
  const listRes = await admin.request('GET', '/api/v1/admin/broadcasts?limit=10');
  assert.equal(listRes.status, 200);
  const listBody = objectBody(listRes.body) as { items: Array<{ id: string }> };
  assert.ok(listBody.items.some((item) => item.id === allBroadcast.id));
  assert.ok(listBody.items.some((item) => item.id === teacherBroadcast.id));
  assert.ok(listBody.items.some((item) => item.id === studentBroadcast.id));
});

test('admin rubrics CRUD: create, clone, edit unused criteria, block edit with 409 RUBRIC_IN_USE once published, and archive', async () => {
  const adminActor = await ctx.actor('admin');
  const teacherActor = await ctx.actor('teacher');
  const studentActor = await ctx.actor('student');
  const admin = await ctx.client(adminActor);
  const teacher = await ctx.client(teacherActor);

  const customVersion = `custom-crud-${randomUUID().slice(0, 8)}`;
  const clonedVersion = `cloned-crud-${randomUUID().slice(0, 8)}`;

  assert.equal(
    (
      await teacher.request('POST', '/api/v1/admin/rubrics', {
        version: customVersion,
        program: 'general_communication',
        title: 'Teacher Denied',
        scale_min: 0,
        scale_max: 100,
        step: 1,
        unit_label: 'điểm',
        aggregation_rule: 'mean_integer',
        source_reference: 'Teacher test',
        criteria: [],
      })
    ).status,
    403,
  );

  // Create custom rubric
  const createRes = await admin.request('POST', '/api/v1/admin/rubrics', {
    version: customVersion,
    program: 'general_communication',
    title: 'Custom Analytic Rubric',
    scale_min: 0,
    scale_max: 100,
    step: 1,
    unit_label: 'điểm',
    aggregation_rule: 'mean_integer',
    source_reference: 'Internal Curriculum v2',
    review_status: 'approved',
    criteria: [
      {
        skill: 'listening',
        task_code: 'custom_listening',
        criterion_code: 'comprehension',
        title: 'Listening Comprehension',
        description: 'Understands main ideas.',
        display_order: 1,
        weight: 1,
      },
      {
        skill: 'speaking',
        task_code: 'custom_speaking',
        criterion_code: 'fluency',
        title: 'Speaking Fluency',
        description: 'Speaks smoothly.',
        display_order: 1,
        weight: 1,
      },
      {
        skill: 'reading',
        task_code: 'custom_reading',
        criterion_code: 'gist',
        title: 'Reading Gist',
        description: 'Identifies gist.',
        display_order: 1,
        weight: 1,
      },
      {
        skill: 'writing',
        task_code: 'custom_writing',
        criterion_code: 'clarity',
        title: 'Writing Clarity',
        description: 'Clear sentences.',
        display_order: 1,
        weight: 1,
      },
    ],
  });
  assert.equal(createRes.status, 201, JSON.stringify(createRes.body));
  const createdRubric = objectBody(createRes.body) as {
    version: string;
    criteria: Array<{ id: string; skill: string; criterion_code: string }>;
  };
  assert.equal(createdRubric.version, customVersion);
  assert.equal(createdRubric.criteria.length, 4);

  // Duplicate version returns 409
  const dupRes = await admin.request('POST', '/api/v1/admin/rubrics', {
    version: customVersion,
    program: 'general_communication',
    title: 'Dup',
    scale_min: 0,
    scale_max: 100,
    step: 1,
    unit_label: 'điểm',
    aggregation_rule: 'mean_integer',
    source_reference: 'Dup',
  });
  assert.equal(dupRes.status, 409);
  assert.equal(objectBody(dupRes.body).code, 'RUBRIC_VERSION_EXISTS');

  // Clone from existing rubric
  const cloneRes = await admin.request('POST', '/api/v1/admin/rubrics', {
    version: clonedVersion,
    clone_from_version: 'general-comm-v1',
    program: 'general_communication',
    title: 'Cloned General Rubric',
    scale_min: 0,
    scale_max: 100,
    step: 1,
    unit_label: 'điểm',
    aggregation_rule: 'mean_integer',
    source_reference: 'Cloned from general-comm-v1',
  });
  assert.equal(cloneRes.status, 201, JSON.stringify(cloneRes.body));
  assert.equal((objectBody(cloneRes.body) as { criteria: unknown[] }).criteria.length, 16);

  // Edit unused custom rubric criteria
  const patchUnusedRes = await admin.request(
    'PATCH',
    `/api/v1/admin/rubrics/${encodeURIComponent(customVersion)}`,
    {
      title: 'Custom Analytic Rubric Updated',
      criteria: [
        {
          skill: 'listening',
          task_code: 'custom_listening',
          criterion_code: 'comprehension_v2',
          title: 'Listening Comprehension V2',
          description: 'Updated description.',
          display_order: 1,
          weight: 1,
        },
        {
          skill: 'speaking',
          task_code: 'custom_speaking',
          criterion_code: 'fluency',
          title: 'Speaking Fluency',
          description: 'Speaks smoothly.',
          display_order: 1,
          weight: 1,
        },
        {
          skill: 'reading',
          task_code: 'custom_reading',
          criterion_code: 'gist',
          title: 'Reading Gist',
          description: 'Identifies gist.',
          display_order: 1,
          weight: 1,
        },
        {
          skill: 'writing',
          task_code: 'custom_writing',
          criterion_code: 'clarity',
          title: 'Writing Clarity',
          description: 'Clear sentences.',
          display_order: 1,
          weight: 1,
        },
      ],
    },
  );
  assert.equal(patchUnusedRes.status, 200, JSON.stringify(patchUnusedRes.body));
  const patchedRubric = objectBody(patchUnusedRes.body) as {
    title: string;
    criteria: Array<{ id: string; skill: string; criterion_code: string }>;
  };
  assert.equal(patchedRubric.title, 'Custom Analytic Rubric Updated');
  assert.ok(patchedRubric.criteria.some((c) => c.criterion_code === 'comprehension_v2'));

  // Create and publish an assessment using customVersion
  const course = await ctx.app.get(AcademicsService).createCourse(adminActor, {
    code: 'RUB-' + randomUUID().slice(0, 6),
    title: 'Rubric Course',
    package_units: 10,
    price_vnd: 1_000_000,
    onboarding_policy: 'flexible',
  });
  const enrollment = await ctx.app.get(AcademicsService).createEnrollment(adminActor, {
    student_id: studentActor.id,
    mentor_id: teacherActor.id,
    course_id: course.id,
  });

  const createAssessmentRes = await teacher.request('POST', '/api/v1/assessments', {
    enrollment_id: enrollment.id,
    rubric_version: customVersion,
    comment: 'Initial assessment',
    scores: [
      { skill: 'listening', score: 75, rationale: 'Good' },
      { skill: 'speaking', score: 70, rationale: 'Good' },
      { skill: 'reading', score: 80, rationale: 'Good' },
      { skill: 'writing', score: 72, rationale: 'Good' },
    ],
    criterion_scores: ['listening', 'speaking', 'reading', 'writing'].map((skill, idx) => {
      const criterion = patchedRubric.criteria.find((c) => c.skill === skill);
      assert.ok(criterion, `Missing criterion for ${skill}`);
      return {
        criterion_id: criterion.id,
        score: [75, 70, 80, 72][idx] ?? 75,
        rationale: 'Ok',
      };
    }),
  });
  assert.equal(createAssessmentRes.status, 201, JSON.stringify(createAssessmentRes.body));
  const assessmentId = String(objectBody(createAssessmentRes.body).id);

  const publishRes = await teacher.request(
    'POST',
    `/api/v1/assessments/${assessmentId}/publications`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(publishRes.status, 200, JSON.stringify(publishRes.body));

  // Now editing criteria on customVersion MUST return 409 RUBRIC_IN_USE
  const patchInUseRes = await admin.request(
    'PATCH',
    `/api/v1/admin/rubrics/${encodeURIComponent(customVersion)}`,
    {
      title: 'Attempted Mutate',
      criteria: [
        {
          skill: 'listening',
          task_code: 'custom_listening',
          criterion_code: 'mutated',
          title: 'Mutated',
          description: 'Nope',
          display_order: 1,
          weight: 1,
        },
      ],
    },
  );
  assert.equal(patchInUseRes.status, 409, JSON.stringify(patchInUseRes.body));
  assert.equal(objectBody(patchInUseRes.body).code, 'RUBRIC_IN_USE');

  // Archive rubric (even when in use) succeeds and disables new assessments
  const archiveRes = await admin.request(
    'POST',
    `/api/v1/admin/rubrics/${encodeURIComponent(customVersion)}/archive`,
  );
  assert.equal(archiveRes.status, 200, JSON.stringify(archiveRes.body));
  assert.equal(objectBody(archiveRes.body).active, false);

  const newAssessmentAfterArchive = await teacher.request('POST', '/api/v1/assessments', {
    enrollment_id: enrollment.id,
    rubric_version: customVersion,
    comment: 'Should fail because archived',
    scores: [
      { skill: 'listening', score: 75, rationale: 'Good' },
      { skill: 'speaking', score: 70, rationale: 'Good' },
      { skill: 'reading', score: 80, rationale: 'Good' },
      { skill: 'writing', score: 72, rationale: 'Good' },
    ],
    criterion_scores: [],
  });
  assert.equal(newAssessmentAfterArchive.status, 422);
  assert.equal(objectBody(newAssessmentAfterArchive.body).code, 'INVALID_RUBRIC');

  const archiveCloneRes = await admin.request(
    'POST',
    `/api/v1/admin/rubrics/${encodeURIComponent(clonedVersion)}/archive`,
  );
  assert.equal(archiveCloneRes.status, 200, JSON.stringify(archiveCloneRes.body));
});
