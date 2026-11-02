import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { PasswordHasher } from '../apps/api/src/modules/identity/application/password-hasher';
import { NotificationsService } from '../apps/api/src/modules/notifications/notifications.service';
import { learningPathFixture } from '../tests/helpers/learning-path-fixture';
import { valueId, valueVersion } from '../tests/helpers/test-app';
import { priorityUiFixture } from '../tests/helpers/priority-ui-fixture';
import { lessonJournalFixture } from '../tests/helpers/lesson-journal-fixture';

// Disposable identities on a dedicated local test DB; never reset or merge application data.
const FIXTURE_DIRECTORY = '.data/learning-live';
const LOCAL_ORIGIN = 'https://localhost:9443';
async function operationsFixture(
  f: Pick<
    Awaited<ReturnType<typeof learningPathFixture>>,
    'ctx' | 'a' | 'm' | 's' | 'student' | 'mentor'
  >,
) {
  const now = new Date();
  const course = await f.a.request('POST', '/api/v1/courses', {
    code: randomUUID(),
    title: 'Giao tiếp công việc 1–1',
    package_units: 12,
    price_vnd: 1200000,
  });
  if (course.status !== 201) throw new Error('Operations course fixture failed');
  const enrollment = await f.a.request('POST', '/api/v1/enrollments', {
    student_id: f.student.id,
    mentor_id: f.mentor.id,
    course_id: valueId(course.body),
  });
  if (enrollment.status !== 201) throw new Error('Operations enrollment fixture failed');
  const enrollmentId = valueId(enrollment.body);
  const payment = await f.a.request(
    'POST',
    '/api/v1/payment-records',
    {
      enrollment_id: enrollmentId,
      amount_vnd: 1200000,
      credit_units: 12,
      method: 'bank_transfer',
      reference: randomUUID(),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  if (payment.status !== 201) throw new Error('Operations payment fixture failed');
  const confirmed = await f.a.request(
    'POST',
    `/api/v1/payment-records/${valueId(payment.body)}/confirmations`,
    {
      version: valueVersion(payment.body),
      reason: 'Isolated local browser fixture',
    },
    { 'Idempotency-Key': randomUUID() },
  );
  if (confirmed.status !== 200) throw new Error('Operations payment confirmation fixture failed');
  // The injected clock prepares an ended scheduled lesson, without editing lesson/ledger rows.
  f.ctx.clock.instant = new Date(now.getTime() - 2 * 86400000);
  const pastStart = new Date(now.getTime() - 86400000);
  pastStart.setUTCMinutes(0, 0, 0);
  const past = await f.m.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: f.mentor.id,
    starts_at: pastStart.toISOString(),
    ends_at: new Date(pastStart.getTime() + 3600000).toISOString(),
  });
  if (past.status !== 201) throw new Error('Operations past availability fixture failed');
  const lesson = await f.s.request(
    'POST',
    '/api/v1/lessons',
    {
      enrollment_id: enrollmentId,
      availability_id: valueId(past.body),
      starts_at: pastStart.toISOString(),
    },
    { 'Idempotency-Key': randomUUID() },
  );
  if (lesson.status !== 201) throw new Error('Operations lesson fixture failed');
  f.ctx.clock.instant = now;
  const futureDate = new Date(now.getTime() + 7 * 3600000 + 86400000).toISOString().slice(0, 10);
  const future = await f.m.request('POST', '/api/v1/teacher-availabilities', {
    teacher_id: f.mentor.id,
    starts_at: `${futureDate}T19:00:00+07:00`,
    ends_at: `${futureDate}T21:00:00+07:00`,
  });
  if (future.status !== 201) throw new Error('Operations future availability fixture failed');
  const notificationId = randomUUID();
  await f.ctx.fixtures.query(
    `INSERT INTO notifications(id,user_id,lesson_id,dedupe_key,title,body,due_at) VALUES($1,$2,NULL,$3,$4,$5,$6)`,
    [
      notificationId,
      f.student.id,
      randomUUID(),
      'Lộ trình học đã sẵn sàng',
      'Xem mục tiêu học tập trong khóa của bạn.',
      now,
    ],
  );
  await f.ctx.app.get(NotificationsService).deliverDue();
  return {
    enrollmentId,
    lessonId: valueId(lesson.body),
    futureDate,
    notificationId,
    availabilityId: valueId(future.body),
  };
}
async function main() {
  for (const name of ['TEST_DATABASE_URL', 'TEST_MIGRATOR_DATABASE_URL']) {
    const connection = new URL(z.string().parse(process.env[name]));
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(connection.hostname) ||
      !connection.pathname.endsWith('_test')
    )
      throw new Error('Dedicated loopback test database required');
  }
  const f = await learningPathFixture();
  try {
    await f.assessment('needs_practice');
    const assignment = await f.m.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'Past project reflection',
      instructions: 'Describe a past project',
      due_at: new Date(f.ctx.clock.now().getTime() + 86400000).toISOString(),
    });
    const submission = await f.s.request(
      'PUT',
      `/api/v1/assignments/${valueId(assignment.body)}/submission`,
      {
        answer_text: 'I builded a project',
        version: 0,
      },
    );
    const reviewed = await f.m.request(
      'POST',
      `/api/v1/submissions/${valueId(submission.body)}/reviews`,
      {
        version: valueVersion(submission.body),
        score: 50,
        feedback: 'Use the correct past form',
      },
    );
    if (reviewed.status !== 200) throw new Error('Fixture review failed');
    const error = await f.m.request(
      'POST',
      `/api/v1/enrollments/${f.enrollmentId}/learning-errors`,
      {
        source_kind: 'submission',
        source_id: valueId(submission.body),
        source_version: valueVersion(reviewed.body),
        competency_code: f.code,
        excerpt: 'I builded',
        correction: 'I built',
        content_id: f.guided,
      },
      { 'Idempotency-Key': randomUUID() },
    );
    if (error.status !== 201) throw new Error('Fixture practice creation failed');
    // Independent actors keep the learning and operations suites from sharing per-user quotas.
    const operationsAdmin = await f.ctx.actor('admin'),
      operationsMentor = await f.ctx.actor('teacher'),
      operationsStudent = await f.ctx.actor('student');
    const operations = await operationsFixture({
      ctx: f.ctx,
      mentor: operationsMentor,
      student: operationsStudent,
      a: await f.ctx.client(operationsAdmin),
      m: await f.ctx.client(operationsMentor),
      s: await f.ctx.client(operationsStudent),
    });
    const priorities = await priorityUiFixture(f.ctx);
    const improvementAdmin = await f.ctx.actor('admin'),
      improvementMentor = await f.ctx.actor('teacher'),
      improvementStudent = await f.ctx.actor('student');
    const searchAdmin = await f.ctx.actor('admin'),
      searchMentor = await f.ctx.actor('teacher'),
      searchStudent = await f.ctx.actor('student');
    const searchSuffix = randomUUID().slice(0, 8);
    const searchStudentName = `Học viên tra cứu ${searchSuffix}`,
      searchMentorName = `Giáo viên tra cứu ${searchSuffix}`,
      searchCourseTitle = `Khóa tra cứu ${searchSuffix}`,
      searchCourseCode = `lookup_${searchSuffix}`;
    const searchCourse = await (
      await f.ctx.client(searchAdmin)
    ).request('POST', '/api/v1/courses', {
      code: searchCourseCode,
      title: searchCourseTitle,
      package_units: 12,
      price_vnd: 1200000,
    });
    if (searchCourse.status !== 201) throw new Error('Search course fixture failed');
    // Make these disposable records older than the accumulated catalogue, so search must find them.
    const searchFixtureDate = new Date('2020-01-01T00:00:00Z');
    await f.ctx.fixtures.query('UPDATE users SET display_name=$2,created_at=$3 WHERE id=$1', [
      searchStudent.id,
      searchStudentName,
      searchFixtureDate,
    ]);
    await f.ctx.fixtures.query('UPDATE users SET display_name=$2,created_at=$3 WHERE id=$1', [
      searchMentor.id,
      searchMentorName,
      searchFixtureDate,
    ]);
    await f.ctx.fixtures.query('UPDATE courses SET created_at=$2 WHERE id=$1', [
      valueId(searchCourse.body),
      searchFixtureDate,
    ]);
    // Independent journal actors use the same test DB through the primary HTTPS API.
    const journal = await lessonJournalFixture();
    await journal.ctx.close();
    const journalAssignment = await f.a.request(
      'GET',
      `/api/v1/assignments/${journal.assignmentId}`,
    );
    if (journalAssignment.status !== 200) throw new Error('Journal assignment fixture failed');
    const journalSourceLabel = z.object({ title: z.string() }).parse(journalAssignment.body).title;
    const password = `Live-${randomUUID()}-Aa1`;
    await f.ctx.fixtures.query('UPDATE users SET password_hash=$2 WHERE id=ANY($1::uuid[])', [
      [
        f.student.id,
        f.mentor.id,
        operationsAdmin.id,
        operationsMentor.id,
        operationsStudent.id,
        improvementAdmin.id,
        improvementMentor.id,
        improvementStudent.id,
        searchAdmin.id,
        searchMentor.id,
        searchStudent.id,
        journal.admin.id,
        journal.mentor.id,
        journal.student.id,
        journal.other.id,
        journal.studentB.id,
        ...priorities.actors.map((actor) => actor.id),
      ],
      await new PasswordHasher().hash(password),
    ]);
    const itemId = z.object({ item_id: z.uuid() }).parse(error.body).item_id;
    f.ctx.config.env.APP_ORIGIN = LOCAL_ORIGIN;
    await mkdir(FIXTURE_DIRECTORY, { recursive: true });
    await writeFile(
      `${FIXTURE_DIRECTORY}/live.env`,
      [
        `LIVE_BASE_URL=${LOCAL_ORIGIN}`,
        `LIVE_STUDENT_EMAIL=${f.student.email}`,
        `LIVE_MENTOR_EMAIL=${f.mentor.email}`,
        `LIVE_OPERATIONS_ADMIN_EMAIL=${operationsAdmin.email}`,
        `LIVE_OPERATIONS_STUDENT_EMAIL=${operationsStudent.email}`,
        `LIVE_OPERATIONS_MENTOR_EMAIL=${operationsMentor.email}`,
        `LIVE_OPERATIONS_STUDENT_ID=${operationsStudent.id}`,
        `LIVE_OPERATIONS_MENTOR_ID=${operationsMentor.id}`,
        `LIVE_OPERATIONS_ENROLLMENT_ID=${operations.enrollmentId}`,
        `LIVE_OPERATIONS_LESSON_ID=${operations.lessonId}`,
        `LIVE_OPERATIONS_DATE=${operations.futureDate}`,
        `LIVE_NOTIFICATION_ID=${operations.notificationId}`,
        `LIVE_AVAILABILITY_ID=${operations.availabilityId}`,
        `LIVE_PASSWORD=${password}`,
        `LIVE_ADMIN_SEARCH_ADMIN_EMAIL=${searchAdmin.email}`,
        `LIVE_ADMIN_SEARCH_MENTOR_EMAIL=${searchMentor.email}`,
        `LIVE_ADMIN_SEARCH_STUDENT_EMAIL=${searchStudent.email}`,
        `LIVE_ADMIN_SEARCH_MENTOR_ID=${searchMentor.id}`,
        `LIVE_ADMIN_SEARCH_STUDENT_ID=${searchStudent.id}`,
        `LIVE_ADMIN_SEARCH_MENTOR_NAME=${searchMentorName}`,
        `LIVE_ADMIN_SEARCH_STUDENT_NAME=${searchStudentName}`,
        `LIVE_ADMIN_SEARCH_COURSE_ID=${valueId(searchCourse.body)}`,
        `LIVE_ADMIN_SEARCH_COURSE_CODE=${searchCourseCode}`,
        `LIVE_ADMIN_SEARCH_COURSE_TITLE=${searchCourseTitle}`,
        `LIVE_JOURNAL_ADMIN_EMAIL=${journal.admin.email}`,
        `LIVE_JOURNAL_MENTOR_EMAIL=${journal.mentor.email}`,
        `LIVE_JOURNAL_TEACHER_EMAIL=${journal.mentor.email}`,
        `LIVE_JOURNAL_STUDENT_EMAIL=${journal.student.email}`,
        `LIVE_JOURNAL_SUBSTITUTE_EMAIL=${journal.other.email}`,
        `LIVE_JOURNAL_OUTSIDER_EMAIL=${journal.studentB.email}`,
        `LIVE_JOURNAL_STUDENT_ID=${journal.student.id}`,
        `LIVE_JOURNAL_MENTOR_ID=${journal.mentor.id}`,
        `LIVE_JOURNAL_FUTURE_LESSON_ID=${journal.futureLessonId}`,
        `LIVE_JOURNAL_PREP_LESSON_ID=${journal.futureLessonId}`,
        `LIVE_JOURNAL_COMPLETED_LESSON_ID=${journal.completedLessonId}`,
        `LIVE_JOURNAL_SUBSTITUTE_LESSON_ID=${journal.substituteLessonId}`,
        `LIVE_JOURNAL_ENROLLMENT_ID=${journal.enrollmentId}`,
        `LIVE_JOURNAL_CRITERION_ID=${journal.p.criterionId}`,
        `LIVE_JOURNAL_PLAN_VERSION=${journal.planVersion}`,
        `LIVE_JOURNAL_ERROR_ID=${journal.errorId}`,
        `LIVE_JOURNAL_ERROR_VERSION=${journal.errorVersion}`,
        `LIVE_JOURNAL_ASSIGNMENT_ID=${journal.assignmentId}`,
        `LIVE_JOURNAL_ASSIGNMENT_VERSION=${journal.assignmentVersion}`,
        `LIVE_JOURNAL_SOURCE_LABEL=${journalSourceLabel}`,
        `LIVE_IMPROVEMENT_ADMIN_EMAIL=${improvementAdmin.email}`,
        `LIVE_IMPROVEMENT_MENTOR_EMAIL=${improvementMentor.email}`,
        `LIVE_IMPROVEMENT_STUDENT_EMAIL=${improvementStudent.email}`,
        `LIVE_IMPROVEMENT_MENTOR_ID=${improvementMentor.id}`,
        `LIVE_IMPROVEMENT_STUDENT_ID=${improvementStudent.id}`,
        `LIVE_PRIORITY_ADMIN_EMAIL=${priorities.admin.email}`,
        ...(['plan', 'actions'] as const).flatMap((name) => {
          const group = priorities[name],
            prefix = `LIVE_PRIORITY_${name.toUpperCase()}`;
          return [
            `${prefix}_STUDENT_EMAIL=${group.student.email}`,
            `${prefix}_MENTOR_EMAIL=${group.mentor.email}`,
            `${prefix}_STUDENT_ID=${group.student.id}`,
            `${prefix}_MENTOR_ID=${group.mentor.id}`,
            `${prefix}_ENROLLMENT_ID=${group.enrollmentId}`,
            `${prefix}_PLAN_ID=${group.planId}`,
            `${prefix}_CODE=${group.code}`,
          ];
        }),
        `LIVE_ENROLLMENT_ID=${f.enrollmentId}`,
        `LIVE_ITEM_ID=${itemId}`,
        'LIVE_ANSWER_INDEX=0',
        `LIVE_PLAN_ID=${f.p.id}`,
        `LIVE_CRITERION_ID=${f.p.criterionId}`,
      ].join('\n') + '\n',
      { mode: 0o600 },
    );
    const apiPort = new URL(f.ctx.base).port;
    await writeFile(
      `${FIXTURE_DIRECTORY}/Caddyfile`,
      `{
 skip_install_trust
 auto_https disable_redirects
}
${LOCAL_ORIGIN} {
 bind 127.0.0.1
 tls internal
 @api path /api/* /health/*
 handle @api {
  reverse_proxy 127.0.0.1:${apiPort}
 }
 handle {
  reverse_proxy 127.0.0.1:5174
 }
}
`,
    );
    setInterval(() => {
      f.ctx.clock.instant = new Date();
    }, 1000).unref();
    const close = () => {
      void f.ctx.close().then(() => process.exit(0));
    };
    process.once('SIGINT', close);
    process.once('SIGTERM', close);
    console.log(
      JSON.stringify({
        api_port: apiPort,
        origin: LOCAL_ORIGIN,
        credentials_file: `${FIXTURE_DIRECTORY}/live.env`,
      }),
    );
  } catch (error) {
    await f.ctx.close();
    throw error;
  }
}
void main().catch(() => {
  console.error('Local learning fixture failed; verify dedicated test DB and migrations.');
  process.exitCode = 1;
});
