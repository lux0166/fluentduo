import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { testApp, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;

before(async () => {
  ctx = await testApp(process.env, { AI_EXECUTION_MODE: 'fixture' });
});

after(async () => {
  if (ctx) await ctx.close();
});

async function createScopedAdmin(
  superAdminClient: Awaited<ReturnType<typeof ctx.client>>,
  slug: string,
  name: string,
  permissions: string[],
) {
  const roleRes = await superAdminClient.request('POST', '/api/v1/admin/roles', {
    slug,
    name,
    permissions,
  });
  assert.equal(roleRes.status, 201, JSON.stringify(roleRes.body));
  const roleId = valueId(roleRes.body);

  const actor = await ctx.actor('admin');
  const detail = await superAdminClient.request('GET', `/api/v1/users/${actor.id}`);
  assert.equal(detail.status, 200);
  const updateRes = await superAdminClient.request('PUT', `/api/v1/users/${actor.id}/roles`, {
    version: valueVersion(detail.body),
    roles: ['admin'],
    admin_role_ids: [roleId],
    reason: `Scope admin ${slug}`,
  });
  assert.equal(updateRes.status, 200, JSON.stringify(updateRes.body));
  return ctx.client(actor);
}

test('BUG-02, BUG-20, BUG-25 & BUG-15 (HTTP + Postgres): exam read IDOR, hijack protection, adaptive DTO block, and adaptive enrollment gates', async () => {
  ctx.clock.instant = new Date('2026-12-06T09:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacherA = await ctx.actor('teacher');
  const teacherB = await ctx.actor('teacher');
  const student1 = await ctx.actor('student');
  const student2 = await ctx.actor('student');

  const a = await ctx.client(admin);
  const tA = await ctx.client(teacherA);
  const tB = await ctx.client(teacherB);
  const s1 = await ctx.client(student1);
  const s2 = await ctx.client(student2);

  const courseId = randomUUID();
  const enr1Id = randomUUID();
  const enr2Id = randomUUID();
  const pausedEnrId = randomUUID();
  await ctx.fixtures.query(
    "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'Exam Auth Course',4,1200000)",
    [courseId, `EXAUTH-${courseId.slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd,status) VALUES
       ($1,$4,$6,$8,'Exam Auth Course',4,1200000,'active'),
       ($2,$5,$7,$8,'Exam Auth Course',4,1200000,'active'),
       ($3,$4,$6,$8,'Exam Auth Course',4,1200000,'paused')`,
    [enr1Id, enr2Id, pausedEnrId, student1.id, student2.id, teacherA.id, teacherB.id, courseId],
  );

  // Seed exam papers across source_type / visibility / status combinations
  const draftLibraryId = randomUUID();
  const assignedPaperId = randomUUID();
  const publishedLibraryId = randomUUID();
  const privateAiPaperId = randomUUID();
  const orphanPrivateId = randomUUID();
  const bankPaperId = randomUUID();

  const insertPaper = async (p: {
    id: string;
    source_type: 'teacher' | 'ai' | 'bank';
    status: 'draft' | 'published';
    visibility: 'library' | 'assigned' | 'private';
    author_id: string | null;
    enrollment_id: string | null;
    title: string;
  }) => {
    await ctx.fixtures.query(
      `INSERT INTO exam_papers(
         id,source_type,status,visibility,title,summary,exam_track,cefr_level,focus_skills,
         duration_minutes,pass_percent,is_timed,author_id,enrollment_id,total_points
       ) VALUES($1,$2,$3,$4,$5,'summary','ielts','B2',ARRAY['reading']::text[],20,70,TRUE,$6,$7,1)`,
      [p.id, p.source_type, p.status, p.visibility, p.title, p.author_id, p.enrollment_id],
    );
    await ctx.fixtures.query(
      `INSERT INTO exam_questions(id,paper_id,order_index,skill,question_type,prompt,options,correct_answer,explanation,points)
       VALUES($1,$2,1,'reading','mcq','Q1?','[{"key":"A","text":"Yes"},{"key":"B","text":"No"}]'::jsonb,'A','Because',1)`,
      [randomUUID(), p.id],
    );
  };

  await insertPaper({
    id: draftLibraryId,
    source_type: 'teacher',
    status: 'draft',
    visibility: 'library',
    author_id: teacherA.id,
    enrollment_id: null,
    title: 'Teacher A Draft Library',
  });
  await insertPaper({
    id: assignedPaperId,
    source_type: 'teacher',
    status: 'published',
    visibility: 'assigned',
    author_id: teacherA.id,
    enrollment_id: null,
    title: 'Teacher A Assigned',
  });
  await insertPaper({
    id: publishedLibraryId,
    source_type: 'teacher',
    status: 'published',
    visibility: 'library',
    author_id: teacherA.id,
    enrollment_id: null,
    title: 'Teacher A Published Library',
  });
  await insertPaper({
    id: privateAiPaperId,
    source_type: 'ai',
    status: 'published',
    visibility: 'private',
    author_id: null,
    enrollment_id: enr1Id,
    title: 'Student 1 Private AI',
  });
  await insertPaper({
    id: orphanPrivateId,
    source_type: 'ai',
    status: 'published',
    visibility: 'private',
    author_id: null,
    enrollment_id: null,
    title: 'Orphan Private Null Enrollment',
  });
  await insertPaper({
    id: bankPaperId,
    source_type: 'bank',
    status: 'published',
    visibility: 'library',
    author_id: null,
    enrollment_id: null,
    title: 'System Bank Paper',
  });

  // BUG-02: Non-author Teacher B read matrix
  assert.equal((await tB.request('GET', `/api/v1/exams/papers/${draftLibraryId}`)).status, 403);
  assert.equal((await tB.request('GET', `/api/v1/exams/papers/${assignedPaperId}`)).status, 403);
  assert.equal((await tB.request('GET', `/api/v1/exams/papers/${privateAiPaperId}`)).status, 403);
  assert.equal((await tB.request('GET', `/api/v1/exams/papers/${publishedLibraryId}`)).status, 200);
  assert.equal((await tA.request('GET', `/api/v1/exams/papers/${draftLibraryId}`)).status, 200);

  // BUG-02: Student read matrix
  assert.equal((await s1.request('GET', `/api/v1/exams/papers/${draftLibraryId}`)).status, 403);
  assert.equal((await s1.request('GET', `/api/v1/exams/papers/${assignedPaperId}`)).status, 403);
  assert.equal((await s1.request('GET', `/api/v1/exams/papers/${orphanPrivateId}`)).status, 403);
  assert.equal((await s1.request('GET', `/api/v1/exams/papers/${privateAiPaperId}`)).status, 200);
  const s2Private = await s2.request('GET', `/api/v1/exams/papers/${privateAiPaperId}`);
  assert.ok(s2Private.status === 403 || s2Private.status === 404);

  // BUG-20: Assign & publish-and-assign hijack protections
  const assignPrivate = await tA.request(
    'POST',
    `/api/v1/exams/teacher/papers/${privateAiPaperId}/assignments`,
    { enrollment_id: enr1Id, max_attempts: 2, note: 'Hijack attempt' },
  );
  assert.equal(assignPrivate.status, 403, JSON.stringify(assignPrivate.body));

  const hijackBank = await tB.request(
    'POST',
    `/api/v1/exams/teacher/papers/${bankPaperId}/publish-and-assign`,
    { visibility: 'assigned', enrollment_ids: [enr2Id], max_attempts: 2, note: 'Hijack bank' },
  );
  assert.equal(hijackBank.status, 403, JSON.stringify(hijackBank.body));

  const hijackOtherTeacher = await tB.request(
    'POST',
    `/api/v1/exams/teacher/papers/${assignedPaperId}/publish-and-assign`,
    { visibility: 'assigned', enrollment_ids: [enr2Id], max_attempts: 2, note: 'Hijack peer' },
  );
  assert.equal(hijackOtherTeacher.status, 403, JSON.stringify(hijackOtherTeacher.body));

  const adminPublishAi = await a.request(
    'POST',
    `/api/v1/exams/teacher/papers/${privateAiPaperId}/publish-and-assign`,
    { visibility: 'library', enrollment_ids: [enr1Id], max_attempts: 2, note: 'No AI publish' },
  );
  assert.equal(adminPublishAi.status, 403, JSON.stringify(adminPublishAi.body));

  // BUG-25: Standard attempt endpoint rejects attempt_mode='adaptive' with 422
  const badAdaptiveMode = await s1.request(
    'POST',
    `/api/v1/exams/papers/${publishedLibraryId}/attempts`,
    {
      enrollment_id: enr1Id,
      attempt_mode: 'adaptive',
    },
  );
  assert.equal(badAdaptiveMode.status, 422, JSON.stringify(badAdaptiveMode.body));

  // BUG-15: startAdaptiveAttempt rejects paused enrollment with 409 INVALID_STATE
  const pausedAdaptive = await s1.request('POST', '/api/v1/exams/adaptive/start', {
    enrollment_id: pausedEnrId,
    exam_track: 'ielts',
    focus_skills: ['reading'],
  });
  assert.equal(pausedAdaptive.status, 409, JSON.stringify(pausedAdaptive.body));
  assert.equal((pausedAdaptive.body as { code?: string }).code, 'INVALID_STATE');

  // BUG-15: startAdaptiveAttempt rejects unpaid first-purchase enrollment with 409 FIRST_PURCHASE_PAYMENT_REQUIRED
  const unpaidEnrId = randomUUID();
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd,status)
     VALUES($1,$2,$3,$4,'Unpaid Self Course',4,1200000,'active')`,
    [unpaidEnrId, student1.id, teacherA.id, courseId],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollment_requests(id,student_id,course_id,mentor_id,enrollment_id,status,request_kind,reviewed_by,approved_at)
     VALUES($1,$2,$3,$4,$5,'approved','standard',$6,CURRENT_TIMESTAMP)`,
    [randomUUID(), student1.id, courseId, teacherA.id, unpaidEnrId, admin.id],
  );
  const unpaidAdaptive = await s1.request('POST', '/api/v1/exams/adaptive/start', {
    enrollment_id: unpaidEnrId,
    exam_track: 'ielts',
    focus_skills: ['reading'],
  });
  assert.equal(unpaidAdaptive.status, 409, JSON.stringify(unpaidAdaptive.body));
  assert.equal((unpaidAdaptive.body as { code?: string }).code, 'FIRST_PURCHASE_PAYMENT_REQUIRED');
});

test('BUG-15 (HTTP + Postgres): admin dashboard excludes complimentary 0 VND payments from receipts and previous_period counts', async () => {
  // Use an isolated future date window to avoid collisions with other tests
  ctx.clock.instant = new Date('2029-05-15T10:00:00.000Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const a = await ctx.client(admin);

  const beforeRes = await a.request('GET', '/api/v1/admin/dashboard?from=2029-05-15&to=2029-05-15');
  assert.equal(beforeRes.status, 200, JSON.stringify(beforeRes.body));
  const beforeBody = beforeRes.body as {
    receipts: { amount_vnd: number; count: number };
    previous_period: { receipts: { amount_vnd: number; count: number } };
  };

  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  await ctx.fixtures.query(
    "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'Dash Comp Course',4,1200000)",
    [courseId, `DCOMP-${courseId.slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd)
     VALUES($1,$2,$3,$4,'Dash Comp Course',4,1200000)`,
    [enrollmentId, student.id, teacher.id, courseId],
  );

  // Current window: 1 complimentary (0 VND) + 1 paid (600,000 VND)
  // Previous window (2029-05-14): 1 complimentary (0 VND)
  await ctx.fixtures.query(
    `INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at,created_at) VALUES
       ($1::uuid,$4,0,1,'complimentary',$1::text,'confirmed',$5,'2029-05-15T04:00:00Z','2029-05-15T04:00:00Z'),
       ($2::uuid,$4,600000,2,'bank_transfer',$2::text,'confirmed',$5,'2029-05-15T05:00:00Z','2029-05-15T05:00:00Z'),
       ($3::uuid,$4,0,1,'complimentary',$3::text,'confirmed',$5,'2029-05-14T05:00:00Z','2029-05-14T05:00:00Z')`,
    [randomUUID(), randomUUID(), randomUUID(), enrollmentId, admin.id],
  );

  const afterRes = await a.request('GET', '/api/v1/admin/dashboard?from=2029-05-15&to=2029-05-15');
  assert.equal(afterRes.status, 200, JSON.stringify(afterRes.body));
  const afterBody = afterRes.body as {
    receipts: { amount_vnd: number; count: number };
    previous_period: { receipts: { amount_vnd: number; count: number } };
  };

  assert.equal(afterBody.receipts.count - beforeBody.receipts.count, 1);
  assert.equal(afterBody.receipts.amount_vnd - beforeBody.receipts.amount_vnd, 600_000);
  assert.equal(
    afterBody.previous_period.receipts.count - beforeBody.previous_period.receipts.count,
    0,
  );
  assert.equal(
    afterBody.previous_period.receipts.amount_vnd - beforeBody.previous_period.receipts.amount_vnd,
    0,
  );
});

test('BUG-11 & BUG-28 (HTTP + Postgres): academics.view read-only admin cannot generate pre-lesson brief and adaptive CAT JSONB signals map estimated_cefr/target_track', async () => {
  ctx.clock.instant = new Date('2026-12-06T09:00:00.000Z');
  const superAdmin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const superClient = await ctx.client(superAdmin);
  const teacherClient = await ctx.client(teacher);

  const viewOnlyAdminClient = await createScopedAdmin(
    superClient,
    `acad_view_${randomUUID().slice(0, 8)}`,
    'Academics View Only',
    ['academics.view'],
  );

  const courseId = randomUUID();
  const enrollmentId = randomUUID();
  const availId = randomUUID();
  const lessonId = randomUUID();
  const paperId = randomUUID();
  const attemptId = randomUUID();

  await ctx.fixtures.query(
    "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'Brief CAT Course',4,1200000)",
    [courseId, `BCAT-${courseId.slice(0, 8)}`],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd)
     VALUES($1,$2,$3,$4,'Brief CAT Course',4,1200000)`,
    [enrollmentId, student.id, teacher.id, courseId],
  );
  await ctx.fixtures.query(
    "INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,'2026-12-07T09:00:00Z','2026-12-07T10:00:00Z')",
    [availId, teacher.id],
  );
  await ctx.fixtures.query(
    "INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status) VALUES($1,$2,$3,'2026-12-07T09:00:00Z','scheduled')",
    [lessonId, enrollmentId, availId],
  );
  await ctx.fixtures.query(
    `INSERT INTO exam_papers(
       id,source_type,status,visibility,title,summary,exam_track,cefr_level,focus_skills,
       duration_minutes,pass_percent,is_timed,total_points
     ) VALUES($1,'bank','published','library','Base Bank Paper B1','s','ielts','B1',ARRAY['reading']::text[],20,70,TRUE,10)`,
    [paperId],
  );
  await ctx.fixtures.query(
    `INSERT INTO exam_attempts(
       id,paper_id,enrollment_id,student_id,attempt_mode,status,
       auto_score,manual_score,total_score,max_score,percent_score,
       started_at,submitted_at,adaptive_state
     ) VALUES(
       $1,$2,$3,$4,'adaptive','graded',
       8,0,8,10,80,
       '2026-12-05T08:00:00Z','2026-12-05T08:15:00Z',
       '{"target_track":"ielts","estimated_cefr":"C1","theta":1.4,"se":0.31,"is_complete":true}'::jsonb
     )`,
    [attemptId, paperId, enrollmentId, student.id],
  );

  // Read-only admin CAN read GET pre-lesson-brief and sees BUG-28 CAT JSONB extraction
  const readRes = await viewOnlyAdminClient.request(
    'GET',
    `/api/v1/lessons/${lessonId}/pre-lesson-brief`,
  );
  assert.equal(readRes.status, 200, JSON.stringify(readRes.body));
  const briefData = readRes.body as {
    metrics: {
      latest_exam: { cefr_level: string; paper_title: string; percent_score: number } | null;
    };
  };
  assert.equal(briefData.metrics.latest_exam?.cefr_level, 'C1');
  assert.equal(briefData.metrics.latest_exam?.paper_title, 'Kiểm tra thích ứng (IELTS)');
  assert.equal(briefData.metrics.latest_exam?.percent_score, 80);

  // BUG-11: Read-only academics.view admin CANNOT trigger POST generate
  const genDenied = await viewOnlyAdminClient.request(
    'POST',
    `/api/v1/lessons/${lessonId}/pre-lesson-brief/generate`,
    {},
  );
  assert.equal(genDenied.status, 403, JSON.stringify(genDenied.body));

  // Assigned teacher CAN generate pre-lesson brief
  const genOk = await teacherClient.request(
    'POST',
    `/api/v1/lessons/${lessonId}/pre-lesson-brief/generate`,
    {},
  );
  assert.ok(genOk.status === 200 || genOk.status === 201, JSON.stringify(genOk.body));
});
