import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { z } from 'zod';
import { testApp, objectBody, valueId, valueVersion } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp();
});
after(async () => {
  if (ctx) await ctx.close();
});

const scoreValues = (score: number) =>
  ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
    skill,
    score,
    rationale: 'Observed evidence.',
  }));

test('teacher workspace Phase 1 & Phase 2 APIs enforce has_notes, role scoping, closed reassessment guard, optional assignments, and dashboard read-only snapshot', async () => {
  ctx.clock.instant = new Date('2026-10-23T22:00:00Z');
  const admin = await ctx.actor('admin');
  const teacher = await ctx.actor('teacher');
  const otherTeacher = await ctx.actor('teacher');
  const student = await ctx.actor('student');
  const otherStudent = await ctx.actor('student');

  // Give `teacher` dual roles (admin + student) to test ?role=teacher scoping & self-student exclusion
  await ctx.fixtures.query(
    `INSERT INTO user_roles(user_id, role) VALUES($1, 'admin'), ($1, 'student') ON CONFLICT DO NOTHING`,
    [teacher.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO student_profiles(user_id) VALUES($1) ON CONFLICT DO NOTHING`,
    [teacher.id],
  );

  const a = await ctx.client(admin);
  const t = await ctx.client(teacher);
  const o = await ctx.client(otherTeacher);
  const s = await ctx.client(student);

  // 1. Setup courses + enrollments + confirmed payments
  const courseRes = await a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'IELTS Teacher Workspace Course',
    package_units: 6,
    price_vnd: 600000,
    onboarding_policy: 'diagnostic_required',
  });
  assert.equal(courseRes.status, 201, JSON.stringify(courseRes.body));
  const courseId = valueId(courseRes.body);

  async function enrollAndPay(studentId: string, mentorId: string) {
    const enr = await a.request(
      'POST',
      '/api/v1/enrollments',
      { student_id: studentId, mentor_id: mentorId, course_id: courseId },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(enr.status, 201, JSON.stringify(enr.body));
    const enrollmentId = valueId(enr.body);
    const pay = await a.request(
      'POST',
      '/api/v1/payment-records',
      {
        enrollment_id: enrollmentId,
        amount_vnd: 600000,
        credit_units: 6,
        method: 'bank_transfer',
        reference: randomUUID(),
      },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(pay.status, 201, JSON.stringify(pay.body));
    const conf = await a.request(
      'POST',
      `/api/v1/payment-records/${valueId(pay.body)}/confirmations`,
      { version: valueVersion(pay.body), reason: 'Confirmed in integration fixture' },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(conf.status, 200, JSON.stringify(conf.body));
    return { enrollmentId, version: valueVersion(enr.body) };
  }

  const mentored = await enrollAndPay(student.id, teacher.id);
  const unrelated = await enrollAndPay(otherStudent.id, otherTeacher.id);
  // Dual-role enrollment where `teacher` is enrolled as a student of `otherTeacher` (or even self-mentored edge)
  const selfStudent = await enrollAndPay(teacher.id, otherTeacher.id);

  // 2. Onboarding diagnostic & plan on unrelated vs mentored
  // Leave `mentored` in `awaiting_diagnostic` first, create diagnostic on `mentored`? Wait: let's test awaiting_onboarding on dashboard BEFORE publishing plan!
  // Book two lessons for `teacher`:
  // - One overdue lesson (02:00Z - 03:00Z, clock will advance to 04:00Z -> overdue + missing meeting link)
  // - One completed lesson with notes (01:00Z - 02:00Z -> test has_notes true vs false & feedback omission)
  const availRes = await t.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: teacher.id,
    starts_at: '2026-10-24T01:00:00Z',
    ends_at: '2026-10-24T10:00:00Z',
  });
  assert.equal(availRes.status, 201, JSON.stringify(availRes.body));
  const availabilityId = valueId(availRes.body);

  // Need learning plan published OR diagnostic lesson? `diagnostic_required` permits booking diagnostic lesson!
  // Let's also test `role=teacher` scoping on GET /enrollments right now:
  const adminEnr = await t.request('GET', '/api/v1/enrollments?q=IELTS');
  assert.equal(adminEnr.status, 200, 'Without role=teacher, dual admin+teacher can search');

  const scopedSearch = await t.request('GET', '/api/v1/enrollments?role=teacher&q=IELTS');
  assert.equal(scopedSearch.status, 403, 'role=teacher blocks admin ?q= search');

  const scopedList = await t.request('GET', '/api/v1/enrollments?role=teacher');
  assert.equal(scopedList.status, 200, JSON.stringify(scopedList.body));
  const scopedItems = z
    .object({
      items: z.array(
        z.object({
          id: z.uuid(),
          agreed_price_vnd: z.number().optional(),
          student_display_name: z.string().optional(),
        }),
      ),
    })
    .parse(scopedList.body).items;
  assert.ok(scopedItems.some((item) => item.id === mentored.enrollmentId));
  assert.ok(!scopedItems.some((item) => item.id === unrelated.enrollmentId));
  assert.ok(
    !scopedItems.some((item) => item.id === selfStudent.enrollmentId),
    'role=teacher enrollments excludes enrollment where actor is student',
  );
  for (const row of scopedItems) {
    assert.equal(row.agreed_price_vnd, undefined, 'teacher scope must omit agreed_price_vnd');
    assert.equal(
      row.student_display_name,
      undefined,
      'teacher scope must omit student_display_name',
    );
  }

  // Publish diagnostic assessment + learning plan on a separate enrollment for assignments/notes/reassessments,
  // while keeping `mentored` awaiting diagnostic for dashboard verification!
  const activeEnr = await enrollAndPay(student.id, teacher.id);
  const diagAssessment = await t.request('POST', '/api/v1/assessments', {
    enrollment_id: activeEnr.enrollmentId,
    rubric_version: 'internal-v1',
    scores: scoreValues(50),
    comment: 'Baseline diagnostic.',
  });
  assert.equal(diagAssessment.status, 201, JSON.stringify(diagAssessment.body));
  const diagId = valueId(diagAssessment.body);
  const pubDiag = await t.request(
    'POST',
    `/api/v1/assessments/${diagId}/publications`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pubDiag.status, 200, JSON.stringify(pubDiag.body));

  const planRes = await t.request(
    'POST',
    `/api/v1/enrollments/${activeEnr.enrollmentId}/learning-plans`,
    {
      goal: 'Master IELTS speaking & writing',
      items: [
        {
          skill: 'writing',
          objective: 'Write coherent Task 2 essays',
          target_score: 75,
          target_date: '2026-12-01',
        },
      ],
      base_plan_id: null,
      base_version: 0,
    },
  );
  assert.equal(planRes.status, 201, JSON.stringify(planRes.body));
  const pubPlan = await t.request(
    'POST',
    `/api/v1/learning-plans/${valueId(planRes.body)}/publications`,
    { version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(pubPlan.status, 200, JSON.stringify(pubPlan.body));

  // Book 2 lessons on `activeEnr`
  const lesson1Res = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: activeEnr.enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-24T01:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lesson1Res.status, 201, JSON.stringify(lesson1Res.body));
  const lesson1Id = valueId(lesson1Res.body);

  const lesson2Res = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: activeEnr.enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-24T02:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lesson2Res.status, 201, JSON.stringify(lesson2Res.body));
  const lesson2Id = valueId(lesson2Res.body);

  const lesson3Res = await s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: activeEnr.enrollmentId,
      availability_id: availabilityId,
      starts_at: '2026-10-24T08:00:00Z',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(lesson3Res.status, 201, JSON.stringify(lesson3Res.body));
  const lesson3Id = valueId(lesson3Res.body);

  // Verify has_notes is false initially on GET /lessons and has_feedback is omitted for teacher
  const lessonsBefore = await t.request(
    'GET',
    `/api/v1/lessons?teacher_id=${teacher.id}&from=2026-10-24T00:00:00Z&to=2026-10-25T00:00:00Z`,
  );
  assert.equal(lessonsBefore.status, 200);
  const listBefore = z
    .object({
      items: z.array(
        z.object({
          id: z.uuid(),
          has_notes: z.boolean().optional(),
          course_title_snapshot: z.string().optional(),
        }),
      ),
    })
    .parse(lessonsBefore.body).items;
  const row1Before = listBefore.find((r) => r.id === lesson1Id);
  assert.equal(row1Before?.has_notes, false);
  assert.equal(row1Before?.course_title_snapshot, 'IELTS Teacher Workspace Course');
  assert.equal('has_feedback' in (row1Before as object), false);

  // Advance clock past both lessons (04:00Z) and complete lesson1 WITH summary note; leave lesson2 scheduled (overdue + missing meeting link)
  ctx.clock.instant = new Date('2026-10-24T04:00:00Z');
  const complete1 = await t.request(
    'POST',
    `/api/v1/lessons/${lesson1Id}/completions`,
    {
      attendance: 'attended',
      summary: 'Strong essay structure, work on collocations.',
      version: 1,
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(complete1.status, 200, JSON.stringify(complete1.body));

  const lessonsAfter = await t.request(
    'GET',
    `/api/v1/lessons?teacher_id=${teacher.id}&from=2026-10-24T00:00:00Z&to=2026-10-25T00:00:00Z`,
  );
  assert.equal(lessonsAfter.status, 200);
  const rawItemsAfter = objectBody(lessonsAfter.body).items as Array<Record<string, unknown>>;
  const row1After = rawItemsAfter.find((r) => r.id === lesson1Id);
  const row2After = rawItemsAfter.find((r) => r.id === lesson2Id);
  assert.equal(row1After?.has_notes, true, 'completed lesson with note sets has_notes=true');
  assert.equal(row2After?.has_notes, false, 'scheduled lesson without note has_notes=false');
  assert.equal('has_feedback' in (row1After ?? {}), false, 'teacher never receives has_feedback');

  // 3. Reassessment checkpoints: due vs upcoming vs all + closed enrollment can_manage=false
  const cpDueRes = await t.request(
    'POST',
    `/api/v1/enrollments/${activeEnr.enrollmentId}/reassessment-checkpoints`,
    {
      baseline_assessment_id: diagId,
      trigger_kind: 'date',
      due_date: '2026-10-24',
      completed_lessons: null,
      reason: 'Due today checkpoint',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cpDueRes.status, 201, JSON.stringify(cpDueRes.body));
  const cpUpcomingRes = await t.request(
    'POST',
    `/api/v1/enrollments/${activeEnr.enrollmentId}/reassessment-checkpoints`,
    {
      baseline_assessment_id: diagId,
      trigger_kind: 'date',
      due_date: '2026-11-15',
      completed_lessons: null,
      reason: 'Future checkpoint',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cpUpcomingRes.status, 201, JSON.stringify(cpUpcomingRes.body));

  const cpListDefault = await t.request('GET', '/api/v1/reassessment-checkpoints?role=teacher');
  assert.equal(cpListDefault.status, 200);
  const cpDefaultItems = z
    .object({ items: z.array(z.object({ id: z.uuid(), status: z.string() })) })
    .parse(cpListDefault.body).items;
  assert.ok(cpDefaultItems.some((item) => item.id === valueId(cpDueRes.body)));
  assert.ok(!cpDefaultItems.some((item) => item.id === valueId(cpUpcomingRes.body)));

  const cpListUpcoming = await t.request(
    'GET',
    '/api/v1/reassessment-checkpoints?role=teacher&status=upcoming',
  );
  assert.equal(cpListUpcoming.status, 200);
  const cpUpcomingItems = z
    .object({ items: z.array(z.object({ id: z.uuid(), status: z.string() })) })
    .parse(cpListUpcoming.body).items;
  assert.ok(!cpUpcomingItems.some((item) => item.id === valueId(cpDueRes.body)));
  assert.ok(cpUpcomingItems.some((item) => item.id === valueId(cpUpcomingRes.body)));

  const cpListAll = await t.request(
    'GET',
    '/api/v1/reassessment-checkpoints?role=teacher&status=all',
  );
  assert.equal(cpListAll.status, 200);
  const cpAllItems = z
    .object({ items: z.array(z.object({ id: z.uuid() })) })
    .parse(cpListAll.body).items;
  assert.ok(cpAllItems.some((item) => item.id === valueId(cpDueRes.body)));
  assert.ok(cpAllItems.some((item) => item.id === valueId(cpUpcomingRes.body)));

  // 4. Assignments optional enrollment_id + filters + isolation
  const a1 = await t.request('POST', '/api/v1/assignments', {
    enrollment_id: activeEnr.enrollmentId,
    lesson_id: lesson1Id,
    title: 'Writing Essay Homework',
    instructions: 'Write 250 words',
    focus_skill: 'writing',
    due_at: '2026-10-26T12:00:00Z',
  });
  assert.equal(a1.status, 201, JSON.stringify(a1.body));
  const a1Id = valueId(a1.body);

  const a2 = await t.request('POST', '/api/v1/assignments', {
    enrollment_id: activeEnr.enrollmentId,
    title: 'Speaking Drill Homework',
    instructions: 'Record 2 minutes',
    focus_skill: 'speaking',
    due_at: '2026-10-27T12:00:00Z',
  });
  assert.equal(a2.status, 201, JSON.stringify(a2.body));
  const a2Id = valueId(a2.body);

  // Student submits a1 -> becomes pending grading
  const subA1 = await s.request('PUT', `/api/v1/assignments/${a1Id}/submission`, {
    version: 0,
    answer_text: 'My submitted Task 2 essay.',
    answer_url: null,
  });
  assert.equal(subA1.status, 201, JSON.stringify(subA1.body));

  // Teacher cross-enrollment assignment query without enrollment_id + filters
  const tAssignmentsAll = await t.request('GET', '/api/v1/assignments?role=teacher');
  assert.equal(tAssignmentsAll.status, 200, JSON.stringify(tAssignmentsAll.body));
  const tItemsAll = z
    .object({ items: z.array(z.object({ id: z.uuid() })) })
    .parse(tAssignmentsAll.body).items;
  assert.ok(tItemsAll.some((row) => row.id === a1Id));
  assert.ok(tItemsAll.some((row) => row.id === a2Id));

  const tAssignmentsSubmitted = await t.request(
    'GET',
    `/api/v1/assignments?role=teacher&submission_state=submitted&focus_skill=writing&lesson_id=${lesson1Id}`,
  );
  assert.equal(tAssignmentsSubmitted.status, 200);
  const filteredIds = z
    .object({ items: z.array(z.object({ id: z.uuid() })) })
    .parse(tAssignmentsSubmitted.body)
    .items.map((r) => r.id);
  assert.deepEqual(filteredIds, [a1Id]);

  // Student calling GET /assignments without enrollment_id fails the teacher-role check
  const sMissingEnr = await s.request('GET', '/api/v1/assignments');
  assert.equal(sMissingEnr.status, 403);

  // Other teacher sees 0 of `teacher`'s assignments
  const oAssignments = await o.request('GET', '/api/v1/assignments?role=teacher');
  assert.equal(oAssignments.status, 200);
  const oIds = z
    .object({ items: z.array(z.object({ id: z.uuid() })) })
    .parse(oAssignments.body)
    .items.map((r) => r.id);
  assert.ok(!oIds.includes(a1Id) && !oIds.includes(a2Id));

  // 5. Teaching quality & AI jobs ?role=teacher scoping
  const tQuality = await t.request(
    'GET',
    `/api/v1/reports/teaching-quality?teacher_id=${teacher.id}&from=2026-08-01T00:00:00Z&to=2026-09-01T00:00:00Z&role=teacher`,
  );
  assert.equal(tQuality.status, 200, JSON.stringify(tQuality.body));
  const tQualityNonMonth = await t.request(
    'GET',
    `/api/v1/reports/teaching-quality?teacher_id=${teacher.id}&from=2026-10-01T00:00:00Z&to=2026-10-20T00:00:00Z&role=teacher`,
  );
  assert.equal(
    tQualityNonMonth.status,
    422,
    'role=teacher enforces calendar-month cutoff even for dual admin+teacher',
  );
  const tAiJobs = await t.request('GET', '/api/v1/ai-jobs?role=teacher');
  assert.equal(tAiJobs.status, 200, JSON.stringify(tAiJobs.body));

  // 6. GET /api/v1/teacher/dashboard
  const studentDash = await s.request('GET', '/api/v1/teacher/dashboard');
  assert.equal(studentDash.status, 403);

  const dashRes = await t.request('GET', '/api/v1/teacher/dashboard');
  assert.equal(dashRes.status, 200, JSON.stringify(dashRes.body));
  const dash = z
    .object({
      today: z.string(),
      counts: z.object({
        active_students: z.number(),
        active_enrollments: z.number(),
        lessons_today: z.number(),
        overdue_lessons: z.number(),
        missing_meeting_links: z.number(),
        pending_grading: z.number(),
        awaiting_onboarding: z.number(),
        due_reassessments: z.number(),
        pending_ai_jobs: z.number(),
      }),
      lessons_today: z.object({ count: z.number(), items: z.array(z.object({ id: z.uuid() })) }),
      overdue_lessons: z.object({
        count: z.number(),
        items: z.array(z.object({ id: z.uuid() })),
      }),
      missing_meeting_link_lessons: z.object({
        count: z.number(),
        items: z.array(z.object({ id: z.uuid() })),
      }),
      pending_grading_assignments: z.object({
        count: z.number(),
        items: z.array(z.object({ id: z.uuid() })),
      }),
      awaiting_onboarding_enrollments: z.object({
        count: z.number(),
        items: z.array(z.object({ enrollment_id: z.uuid() })),
      }),
      due_reassessments: z.object({
        count: z.number(),
        items: z.array(z.object({ id: z.uuid() })),
      }),
      pending_ai_jobs: z.object({
        count: z.number(),
        items: z.array(z.record(z.string(), z.unknown())),
      }),
    })
    .parse(dashRes.body);

  assert.equal(dash.today, '2026-10-24');
  assert.equal(dash.counts.lessons_today, 3);
  assert.equal(dash.counts.overdue_lessons, 1);
  assert.equal(dash.counts.missing_meeting_links, 1);
  assert.equal(dash.counts.pending_grading, 1);
  assert.equal(dash.counts.awaiting_onboarding, 1);
  assert.equal(dash.counts.due_reassessments, 1);
  assert.ok(dash.overdue_lessons.items.some((l) => l.id === lesson2Id));
  assert.ok(dash.missing_meeting_link_lessons.items.some((l) => l.id === lesson3Id));
  assert.ok(dash.pending_grading_assignments.items.some((x) => x.id === a1Id));
  assert.ok(
    dash.awaiting_onboarding_enrollments.items.some(
      (x) => x.enrollment_id === mentored.enrollmentId,
    ),
  );
  assert.ok(dash.due_reassessments.items.some((x) => x.id === valueId(cpDueRes.body)));

  // Other teacher dashboard does NOT leak any of `teacher`'s items
  const otherDashRes = await o.request('GET', '/api/v1/teacher/dashboard');
  assert.equal(otherDashRes.status, 200);
  const otherDashBody = objectBody(otherDashRes.body);
  const otherCounts = objectBody(otherDashBody.counts);
  assert.equal(otherCounts.overdue_lessons, 0);
  assert.equal(otherCounts.pending_grading, 0);

  // 7. Resolve remaining scheduled lessons, close `activeEnr`, and assert reassessment checkpoints report can_manage = false
  const complete2 = await t.request(
    'POST',
    `/api/v1/lessons/${lesson2Id}/completions`,
    { attendance: 'attended', summary: 'Lesson 2 completed.', version: 1 },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(complete2.status, 200, JSON.stringify(complete2.body));
  const cancel3 = await t.request(
    'POST',
    `/api/v1/lessons/${lesson3Id}/cancellations`,
    { reason: 'Closing enrollment', version: 1, accept_late_charge: true },
    { 'Idempotency-Key': randomUUID() },
  );
  assert.equal(cancel3.status, 200, JSON.stringify(cancel3.body));

  const closeRes = await a.request('PATCH', `/api/v1/enrollments/${activeEnr.enrollmentId}`, {
    status: 'closed',
    version: activeEnr.version,
    reason: 'Course ended in integration test',
  });
  assert.equal(closeRes.status, 200, JSON.stringify(closeRes.body));

  const cpClosedRes = await t.request(
    'GET',
    `/api/v1/enrollments/${activeEnr.enrollmentId}/reassessment-checkpoints`,
  );
  assert.equal(cpClosedRes.status, 200, JSON.stringify(cpClosedRes.body));
  assert.equal(objectBody(cpClosedRes.body).can_manage, false);
});
