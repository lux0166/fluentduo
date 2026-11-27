import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
  await ctx.fixtures.query("DELETE FROM throttle_hits WHERE key LIKE 'csrf:%'");
});
after(async () => {
  if (ctx) {
    await ctx.fixtures.query("DELETE FROM throttle_hits WHERE key LIKE 'csrf:%'");
    await ctx.close();
  }
});

const snippetSchema = z
  .object({
    id: z.uuid(),
    teacher_id: z.uuid(),
    title: z.string(),
    body: z.string(),
    skill: z.enum(['listening', 'speaking', 'reading', 'writing']).nullable(),
    category: z.string().nullable(),
    version: z.number().int().positive(),
    created_at: z.iso.datetime({ offset: true }),
    updated_at: z.iso.datetime({ offset: true }),
  })
  .strict();

const snippetListSchema = z
  .object({
    items: z.array(snippetSchema),
  })
  .strict();

const gradingQueueItemSchema = z
  .object({
    assignment_id: z.uuid(),
    submission_id: z.uuid(),
    submission_version: z.number().int().positive(),
    attempt_no: z.number().int().positive(),
    enrollment_id: z.uuid(),
    student_id: z.uuid(),
    student_name: z.string(),
    course_title: z.string(),
    title: z.string(),
    instructions: z.string(),
    focus_skill: z.enum(['listening', 'speaking', 'reading', 'writing']).nullable(),
    submitted_at: z.iso.datetime({ offset: true }),
    due_at: z.iso.datetime({ offset: true }),
    action_due_at: z.iso.datetime({ offset: true }),
    answer_text: z.string(),
    answer_url: z.string().nullable(),
    can_review: z.boolean(),
  })
  .strict();

const gradingQueueOutputSchema = z
  .object({
    total_pending: z.number().int().nonnegative(),
    items: z.array(gradingQueueItemSchema),
  })
  .strict();

test('feedback snippets CRUD enforces teacher auth, owner isolation, optimistic version, 50-item cap, and audit trail', async () => {
  ctx.clock.instant = new Date('2026-09-20T00:00:00Z');
  const admin = await ctx.actor('admin');
  const teacherA = await ctx.actor('teacher');
  const teacherB = await ctx.actor('teacher');
  const student = await ctx.actor('student');

  const a = await ctx.client(admin);
  let tA = await ctx.client(teacherA);
  const tB = await ctx.client(teacherB);
  const s = await ctx.client(student);

  // Student rejected on all snippet endpoints -> 403
  assert.equal((await s.request('GET', '/api/v1/teacher/feedback-snippets')).status, 403);
  assert.equal(
    (
      await s.request('POST', '/api/v1/teacher/feedback-snippets', {
        title: 'Nope',
        body: 'Student cannot create',
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await s.request('PATCH', `/api/v1/teacher/feedback-snippets/${randomUUID()}`, {
        title: 'Nope',
        version: 1,
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await s.request('DELETE', `/api/v1/teacher/feedback-snippets/${randomUUID()}`, {
        version: 1,
      })
    ).status,
    403,
  );

  // Validation checks: blank title, unknown key, empty patch
  const badCreate = await tA.request('POST', '/api/v1/teacher/feedback-snippets', {
    title: '   ',
    body: 'Valid body',
  });
  assert.equal(badCreate.status, 422);

  // Create first snippet with whitespace category normalized to null
  const created1Res = await tA.request('POST', '/api/v1/teacher/feedback-snippets', {
    title: '  Task Response Tip  ',
    body: '  Answer every part of the prompt clearly.  ',
    skill: 'writing',
    category: '   ',
  });
  assert.equal(created1Res.status, 201, JSON.stringify(created1Res.body));
  const snippet1 = snippetSchema.parse(created1Res.body);
  assert.equal(snippet1.teacher_id, teacherA.id);
  assert.equal(snippet1.title, 'Task Response Tip');
  assert.equal(snippet1.body, 'Answer every part of the prompt clearly.');
  assert.equal(snippet1.skill, 'writing');
  assert.equal(snippet1.category, null);
  assert.equal(snippet1.version, 1);

  // Create second snippet for Teacher A at later timestamp
  ctx.clock.instant = new Date('2026-09-20T01:00:00Z');
  tA = await ctx.client(teacherA);
  const created2Res = await tA.request('POST', '/api/v1/teacher/feedback-snippets', {
    title: 'Pronunciation Drill',
    body: 'Slow down on final consonant clusters.',
    skill: 'speaking',
    category: 'phonology',
  });
  assert.equal(created2Res.status, 201, JSON.stringify(created2Res.body));
  const snippet2 = snippetSchema.parse(created2Res.body);

  // Teacher A lists snippets ordered updated_at DESC, id DESC
  const listA = snippetListSchema.parse(
    (await tA.request('GET', '/api/v1/teacher/feedback-snippets')).body,
  );
  assert.deepEqual(
    listA.items.map((item) => item.id),
    [snippet2.id, snippet1.id],
  );

  // Teacher B isolation: GET returns empty, PATCH/DELETE on Teacher A snippet returns 404
  const listB = snippetListSchema.parse(
    (await tB.request('GET', '/api/v1/teacher/feedback-snippets')).body,
  );
  assert.equal(listB.items.length, 0);

  assert.equal(
    (
      await tB.request('PATCH', `/api/v1/teacher/feedback-snippets/${snippet1.id}`, {
        title: 'Hijacked',
        version: 1,
      })
    ).status,
    404,
  );
  assert.equal(
    (
      await tB.request('DELETE', `/api/v1/teacher/feedback-snippets/${snippet1.id}`, {
        version: 1,
      })
    ).status,
    404,
  );

  // Empty PATCH (no mutable field) -> 422
  assert.equal(
    (
      await tA.request('PATCH', `/api/v1/teacher/feedback-snippets/${snippet1.id}`, {
        version: 1,
      })
    ).status,
    422,
  );

  // Patch snippet1 -> bumps version to 2 and moves it to top of list (updated_at DESC)
  ctx.clock.instant = new Date('2026-09-20T02:00:00Z');
  tA = await ctx.client(teacherA);
  const patchedRes = await tA.request('PATCH', `/api/v1/teacher/feedback-snippets/${snippet1.id}`, {
    title: 'Task Response & Cohesion',
    category: 'structure',
    version: 1,
  });
  assert.equal(patchedRes.status, 200, JSON.stringify(patchedRes.body));
  const patched1 = snippetSchema.parse(patchedRes.body);
  assert.equal(patched1.version, 2);
  assert.equal(patched1.title, 'Task Response & Cohesion');
  assert.equal(patched1.body, 'Answer every part of the prompt clearly.');
  assert.equal(patched1.skill, 'writing');
  assert.equal(patched1.category, 'structure');

  // Stale PATCH -> 409 VERSION_CONFLICT
  const stalePatch = await tA.request('PATCH', `/api/v1/teacher/feedback-snippets/${snippet1.id}`, {
    title: 'Stale write',
    version: 1,
  });
  assert.equal(stalePatch.status, 409, JSON.stringify(stalePatch.body));
  assert.equal(objectBody(stalePatch.body).code, 'VERSION_CONFLICT');

  // List reflects updated_at DESC ordering (snippet1 now first)
  const listAfterPatch = snippetListSchema.parse(
    (await tA.request('GET', '/api/v1/teacher/feedback-snippets')).body,
  );
  assert.deepEqual(
    listAfterPatch.items.map((item) => item.id),
    [snippet1.id, snippet2.id],
  );

  // Stale DELETE -> 409 VERSION_CONFLICT
  const staleDelete = await tA.request(
    'DELETE',
    `/api/v1/teacher/feedback-snippets/${snippet1.id}`,
    { version: 1 },
  );
  assert.equal(staleDelete.status, 409, JSON.stringify(staleDelete.body));
  assert.equal(objectBody(staleDelete.body).code, 'VERSION_CONFLICT');

  // Delete snippet2 -> 204
  const delRes = await tA.request('DELETE', `/api/v1/teacher/feedback-snippets/${snippet2.id}`, {
    version: 1,
  });
  assert.equal(delRes.status, 204);

  const listAfterDel = snippetListSchema.parse(
    (await tA.request('GET', '/api/v1/teacher/feedback-snippets')).body,
  );
  assert.deepEqual(
    listAfterDel.items.map((item) => item.id),
    [snippet1.id],
  );

  // Cap at 50 snippets per teacher: Teacher A currently has 1; create 49 more -> 50 total
  for (let i = 2; i <= 50; i += 1) {
    const res = await tA.request('POST', '/api/v1/teacher/feedback-snippets', {
      title: `Snippet ${i}`,
      body: `Feedback body ${i}`,
    });
    assert.equal(res.status, 201, `Expected 201 for snippet #${i}: ${JSON.stringify(res.body)}`);
  }

  // 51st returns 409 SNIPPET_LIMIT_REACHED
  const overCap = await tA.request('POST', '/api/v1/teacher/feedback-snippets', {
    title: 'Snippet 51',
    body: 'Over cap',
  });
  assert.equal(overCap.status, 409, JSON.stringify(overCap.body));
  assert.equal(objectBody(overCap.body).code, 'SNIPPET_LIMIT_REACHED');

  // Teacher B can still create (cap is per teacher)
  const bCreate = await tB.request('POST', '/api/v1/teacher/feedback-snippets', {
    title: 'Teacher B Snippet',
    body: 'Independent quota',
  });
  assert.equal(bCreate.status, 201, JSON.stringify(bCreate.body));

  // Deleting snippet1 frees a slot so Teacher A can create again
  const del1 = await tA.request('DELETE', `/api/v1/teacher/feedback-snippets/${snippet1.id}`, {
    version: 2,
  });
  assert.equal(del1.status, 204);
  const replacement = await tA.request('POST', '/api/v1/teacher/feedback-snippets', {
    title: 'Replacement 50',
    body: 'Fits within cap again',
  });
  assert.equal(replacement.status, 201, JSON.stringify(replacement.body));

  // Verify audit events were recorded safely
  const from = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const to = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const auditRes = await a.request(
    'GET',
    `/api/v1/audit-events?entity_type=teacher_snippet&entity_id=${snippet1.id}&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
  );
  assert.equal(auditRes.status, 200, JSON.stringify(auditRes.body));
  const auditItems = z
    .object({
      items: z.array(
        z.object({
          action: z.string(),
          safe_metadata: z.record(z.string(), z.unknown()),
        }),
      ),
    })
    .parse(auditRes.body).items;
  assert.deepEqual(
    auditItems.map((e) => ({ action: e.action, meta: e.safe_metadata })),
    [
      { action: 'teacher_snippet.deleted', meta: { version: 2 } },
      { action: 'teacher_snippet.updated', meta: { previous_version: 1, version: 2 } },
      { action: 'teacher_snippet.created', meta: { version: 1 } },
    ],
  );
});

test('GET /api/v1/teacher/grading-queue returns FIFO pending submissions with filters, exclusions, and review conflict guard', async () => {
  ctx.clock.instant = new Date('2026-10-01T00:00:00Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const otherTeacher = await ctx.actor('teacher');
  const student1 = await ctx.actor('student');
  const student2 = await ctx.actor('student');
  const unrelatedStudent = await ctx.actor('student');

  for (const [user, name] of [
    [student1, 'Nguyen Van An'],
    [student2, 'Tran Thi Binh'],
    [unrelatedStudent, 'Le Van Cuong'],
  ] as const) {
    await ctx.fixtures.query('UPDATE users SET display_name=$2 WHERE id=$1', [user.id, name]);
  }

  // Give `teacher` a dual student role so we can verify self-enrollment exclusion
  await ctx.fixtures.query(
    "INSERT INTO user_roles(user_id, role) VALUES($1, 'student') ON CONFLICT DO NOTHING",
    [teacher.id],
  );
  await ctx.fixtures.query(
    'INSERT INTO student_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING',
    [teacher.id],
  );

  let a = await ctx.client(admin);
  let t = await ctx.client(teacher);
  const o = await ctx.client(otherTeacher);
  let s1 = await ctx.client(student1);
  let s2 = await ctx.client(student2);
  let sUnrelated = await ctx.client(unrelatedStudent);

  // Student rejected -> 403
  assert.equal((await s1.request('GET', '/api/v1/teacher/grading-queue')).status, 403);

  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'IELTS Grading Track',
    package_units: 10,
    price_vnd: 1_000_000,
    onboarding_policy: 'flexible',
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = valueId(courseRes.body);

  async function createEnrollment(studentId: string, mentorId: string) {
    const enr = await a.request(
      'POST',
      '/api/v1/enrollments',
      { student_id: studentId, mentor_id: mentorId, course_id: courseId },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(enr.status, 201, JSON.stringify(enr.body));
    return { id: valueId(enr.body), version: valueVersion(enr.body) };
  }

  const enr1 = await createEnrollment(student1.id, teacher.id);
  const enr2 = await createEnrollment(student2.id, teacher.id);
  const enrClosed = await createEnrollment(student1.id, teacher.id);
  const enrOther = await createEnrollment(unrelatedStudent.id, otherTeacher.id);
  const enrSelfStudent = await createEnrollment(teacher.id, otherTeacher.id);

  async function createAssignment(
    client: typeof t,
    enrollmentId: string,
    title: string,
    focusSkill: 'listening' | 'speaking' | 'reading' | 'writing' | null,
    dueAt: string,
  ) {
    const res = await client.request('POST', '/api/v1/assignments', {
      enrollment_id: enrollmentId,
      title,
      instructions: `Instructions for ${title}`,
      focus_skill: focusSkill,
      due_at: dueAt,
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    return valueId(res.body);
  }

  async function submitAssignment(
    client: typeof s1,
    assignmentId: string,
    answerText: string,
    answerUrl: string | null = null,
    version = 0,
  ) {
    const res = await client.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
      version,
      answer_text: answerText,
      answer_url: answerUrl,
    });
    assert.ok(res.status === 200 || res.status === 201, JSON.stringify(res.body));
    return objectBody(res.body);
  }

  // 1) Oldest pending item (writing, enr1) submitted at 2026-10-02T01:00:00Z
  const assignOldestId = await createAssignment(
    t,
    enr1.id,
    'Essay #1 (Oldest)',
    'writing',
    '2026-10-20T00:00:00Z',
  );
  // 2) Two items with IDENTICAL submitted_at (2026-10-02T03:00:00Z) to verify tie-break assignment_id ASC
  const assignTieAId = await createAssignment(
    t,
    enr2.id,
    'Speaking Tie A',
    'speaking',
    '2026-10-21T00:00:00Z',
  );
  const assignTieBId = await createAssignment(
    t,
    enr1.id,
    'Reading Tie B',
    'reading',
    '2026-10-22T00:00:00Z',
  );
  // 3) Newest pending item (writing, enr2) submitted at 2026-10-02T05:00:00Z
  const assignNewestId = await createAssignment(
    t,
    enr2.id,
    'Essay #2 (Newest)',
    'writing',
    '2026-10-23T00:00:00Z',
  );

  // Exclusions:
  // A) not_submitted
  await createAssignment(t, enr1.id, 'Not Submitted', 'writing', '2026-10-24T00:00:00Z');
  // B) reviewed
  const assignReviewedId = await createAssignment(
    t,
    enr1.id,
    'Already Reviewed',
    'writing',
    '2026-10-24T00:00:00Z',
  );
  // C) revision_requested (open)
  const assignRevOpenId = await createAssignment(
    t,
    enr1.id,
    'Open Revision',
    'writing',
    '2026-10-24T00:00:00Z',
  );
  // D) revision_expired
  const assignRevExpiredId = await createAssignment(
    t,
    enr1.id,
    'Expired Revision',
    'writing',
    '2026-10-24T00:00:00Z',
  );
  // E) Closed enrollment with unreviewed submission
  const assignClosedEnrId = await createAssignment(
    t,
    enrClosed.id,
    'Closed Enrollment Unreviewed',
    'writing',
    '2026-10-24T00:00:00Z',
  );
  // F) Other teacher's assignment
  const assignOtherTeacherId = await createAssignment(
    o,
    enrOther.id,
    'Other Teacher Assignment',
    'writing',
    '2026-10-24T00:00:00Z',
  );
  // G) Self-student assignment (teacher is student on enrSelfStudent)
  const assignSelfStudentId = await createAssignment(
    o,
    enrSelfStudent.id,
    'Self Student Assignment',
    'writing',
    '2026-10-24T00:00:00Z',
  );

  // Submit at controlled times
  ctx.clock.instant = new Date('2026-10-02T01:00:00Z');
  s1 = await ctx.client(student1);
  const subOldest = await submitAssignment(
    s1,
    assignOldestId,
    'My oldest essay submission',
    'https://example.invalid/essay-1',
  );

  ctx.clock.instant = new Date('2026-10-02T03:00:00Z');
  s1 = await ctx.client(student1);
  s2 = await ctx.client(student2);
  await submitAssignment(s2, assignTieAId, 'Speaking tie submission');
  await submitAssignment(s1, assignTieBId, 'Reading tie submission');

  ctx.clock.instant = new Date('2026-10-02T05:00:00Z');
  s2 = await ctx.client(student2);
  await submitAssignment(s2, assignNewestId, 'My newest essay submission');

  // Submit and review / request revisions for excluded cases
  ctx.clock.instant = new Date('2026-10-02T02:00:00Z');
  s1 = await ctx.client(student1);
  sUnrelated = await ctx.client(unrelatedStudent);
  t = await ctx.client(teacher);
  const subReviewed = await submitAssignment(s1, assignReviewedId, 'Reviewed answer');
  const subRevOpen = await submitAssignment(s1, assignRevOpenId, 'Open rev answer');
  const subRevExpired = await submitAssignment(s1, assignRevExpiredId, 'Expired rev answer');
  await submitAssignment(s1, assignClosedEnrId, 'Unreviewed on soon-to-close enrollment');
  await submitAssignment(sUnrelated, assignOtherTeacherId, 'Other teacher answer');
  await submitAssignment(t, assignSelfStudentId, 'Self student answer');

  assert.equal(
    (
      await t.request('POST', `/api/v1/submissions/${subReviewed.id}/reviews`, {
        version: 1,
        score: 88,
        feedback: 'Well done.',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await t.request('POST', `/api/v1/submissions/${subRevOpen.id}/reviews`, {
        version: 1,
        score: 50,
        feedback: 'Needs work.',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await t.request(
        'POST',
        `/api/v1/submissions/${subRevOpen.id}/revision-requests`,
        { version: 2, instructions: 'Fix intro.', due_at: '2026-10-15T00:00:00Z' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    201,
  );
  assert.equal(
    (
      await t.request('POST', `/api/v1/submissions/${subRevExpired.id}/reviews`, {
        version: 1,
        score: 45,
        feedback: 'Revise.',
      })
    ).status,
    200,
  );
  assert.equal(
    (
      await t.request(
        'POST',
        `/api/v1/submissions/${subRevExpired.id}/revision-requests`,
        { version: 2, instructions: 'Fix body.', due_at: '2026-10-03T00:00:00Z' },
        { 'Idempotency-Key': randomUUID() },
      )
    ).status,
    201,
  );

  // Close enrClosed
  a = await ctx.client(admin);
  assert.equal(
    (
      await a.request('PATCH', `/api/v1/enrollments/${enrClosed.id}`, {
        status: 'closed',
        version: enrClosed.version,
        reason: 'Closed before grading',
      })
    ).status,
    200,
  );

  // Advance clock past 2026-10-03 so assignRevExpiredId is 'revision_expired'
  ctx.clock.instant = new Date('2026-10-04T00:00:00Z');
  t = await ctx.client(teacher);

  const expectedTieOrder = [assignTieAId, assignTieBId].sort((x, y) => x.localeCompare(y));

  // 1. Fetch full FIFO grading queue
  const queueRes = await t.request('GET', '/api/v1/teacher/grading-queue');
  assert.equal(queueRes.status, 200, JSON.stringify(queueRes.body));
  const queue = gradingQueueOutputSchema.parse(queueRes.body);
  assert.equal(queue.total_pending, 4);
  assert.deepEqual(
    queue.items.map((item) => item.assignment_id),
    [assignOldestId, ...expectedTieOrder, assignNewestId],
  );

  const firstItem = queue.items[0];
  assert.ok(firstItem);
  assert.equal(firstItem.submission_id, subOldest.id);
  assert.equal(firstItem.submission_version, 1);
  assert.equal(firstItem.attempt_no, 1);
  assert.equal(firstItem.enrollment_id, enr1.id);
  assert.equal(firstItem.student_id, student1.id);
  assert.equal(firstItem.student_name, 'Nguyen Van An');
  assert.equal(firstItem.course_title, 'IELTS Grading Track');
  assert.equal(firstItem.title, 'Essay #1 (Oldest)');
  assert.equal(firstItem.instructions, 'Instructions for Essay #1 (Oldest)');
  assert.equal(firstItem.focus_skill, 'writing');
  assert.equal(firstItem.answer_text, 'My oldest essay submission');
  assert.equal(firstItem.answer_url, 'https://example.invalid/essay-1');
  assert.equal(firstItem.can_review, true);

  // 2. Filter by focus_skill=writing
  const writingOnly = gradingQueueOutputSchema.parse(
    (await t.request('GET', '/api/v1/teacher/grading-queue?focus_skill=writing')).body,
  );
  assert.equal(writingOnly.total_pending, 2);
  assert.deepEqual(
    writingOnly.items.map((item) => item.assignment_id),
    [assignOldestId, assignNewestId],
  );

  // 3. Filter by enrollment_id=enr2.id
  const enr2Only = gradingQueueOutputSchema.parse(
    (await t.request('GET', `/api/v1/teacher/grading-queue?enrollment_id=${enr2.id}`)).body,
  );
  assert.equal(enr2Only.total_pending, 2);
  assert.deepEqual(
    enr2Only.items.map((item) => item.assignment_id),
    [assignTieAId, assignNewestId],
  );

  // 4. Limit parameter returns up to limit items while total_pending reflects full filtered count
  const limited = gradingQueueOutputSchema.parse(
    (await t.request('GET', '/api/v1/teacher/grading-queue?limit=1')).body,
  );
  assert.equal(limited.total_pending, 4);
  assert.equal(limited.items.length, 1);
  assert.equal(limited.items[0]?.assignment_id, assignOldestId);

  // 5. Grade item #1 with submission_version -> 200, removes item #1 from next queue fetch
  const gradeRes = await t.request(
    'POST',
    `/api/v1/submissions/${firstItem.submission_id}/reviews`,
    {
      version: firstItem.submission_version,
      score: 82,
      feedback: 'Clear thesis and supporting examples.',
    },
  );
  assert.equal(gradeRes.status, 200, JSON.stringify(gradeRes.body));

  // Grading again with stale submission_version returns 409 VERSION_CONFLICT
  const staleGrade = await t.request(
    'POST',
    `/api/v1/submissions/${firstItem.submission_id}/reviews`,
    {
      version: firstItem.submission_version,
      score: 85,
      feedback: 'Duplicate stale review.',
    },
  );
  assert.equal(staleGrade.status, 409, JSON.stringify(staleGrade.body));
  assert.equal(objectBody(staleGrade.body).code, 'VERSION_CONFLICT');

  const queueAfterGrade = gradingQueueOutputSchema.parse(
    (await t.request('GET', '/api/v1/teacher/grading-queue')).body,
  );
  assert.equal(queueAfterGrade.total_pending, 3);
  assert.deepEqual(
    queueAfterGrade.items.map((item) => item.assignment_id),
    [...expectedTieOrder, assignNewestId],
  );
});
