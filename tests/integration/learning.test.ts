import 'reflect-metadata';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Pool } from 'pg';
import { AppConfig } from '../../apps/api/src/shared/config/app-config';
import { Database } from '../../apps/api/src/shared/database/database';
import { Pagination } from '../../apps/api/src/shared/database/pagination';
import { Idempotency } from '../../apps/api/src/shared/idempotency/idempotency';
import { Clock } from '../../apps/api/src/shared/clock/clock';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import type { Actor, Role } from '../../apps/api/src/shared/authorization/actor';
import { ADMIN_PERMISSIONS } from '../../apps/api/src/shared/authorization/permissions';
import { PlansService } from '../../apps/api/src/modules/learning/application/plans.service';
import { PlansRepository } from '../../apps/api/src/modules/learning/infrastructure/plans.repository';
import { StageProgressRepository } from '../../apps/api/src/modules/learning/infrastructure/stage-progress.repository';
import { AssessmentsService } from '../../apps/api/src/modules/learning/application/assessments.service';
import { AssessmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assessments.repository';
import { AssignmentsService } from '../../apps/api/src/modules/learning/application/assignments.service';
import { SubmissionCyclesRepository } from '../../apps/api/src/modules/learning/infrastructure/submission-cycles.repository';
import { AssignmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assignments.repository';
import { LessonNotesService } from '../../apps/api/src/modules/learning/application/lesson-notes.service';
import { NotesRepository } from '../../apps/api/src/modules/learning/infrastructure/notes.repository';
import { ProgressService } from '../../apps/api/src/modules/learning/application/progress.service';
import { ProgressRepository } from '../../apps/api/src/modules/learning/infrastructure/progress.repository';
import type { SkillScore } from '../../apps/api/src/modules/learning/domain/learning-policy';

class TestClock extends Clock {
  instant = new Date('2026-10-24T00:00:00Z');
  override now() {
    return new Date(this.instant);
  }
}
const clock = new TestClock();
class CountingDatabase extends Database {
  queries = 0;
  override query<T extends object = Record<string, unknown>>(
    sql: string,
    values: readonly unknown[] = [],
  ) {
    this.queries++;
    return super.query<T>(sql, values);
  }
}
let db: CountingDatabase;
let fixtures: Pool;
let plans: PlansService;
let assessments: AssessmentsService;
let assignments: AssignmentsService;
let notes: LessonNotesService;
let progress: ProgressService;
let mentor: Actor;
let student: Actor;
let outsider: Actor;
let admin: Actor;
let enrollmentId: string;
let lessonId: string;
const fail = (code: string) => (error: unknown) => error instanceof AppError && error.code === code;
const scores = (value: number): SkillScore[] =>
  ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
    skill: skill as SkillScore['skill'],
    score: value,
    rationale: 'Integration fixture rubric rationale',
  }));
const items = [
  {
    skill: 'speaking' as const,
    objective: 'Explain daily activities',
    target_score: 80,
    target_date: '2026-12-01',
  },
];

async function createActor(role: Role): Promise<Actor> {
  const id = randomUUID();
  const email = `learning-${id}@example.invalid`;
  await fixtures.query(
    'INSERT INTO users (id,email,password_hash,display_name,must_change_password) VALUES ($1,$2,$3,$4,false)',
    [id, email, 'fixture-not-a-login-hash', `Learning fixture ${role}`],
  );
  await fixtures.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [id, role]);
  if (role === 'student')
    await fixtures.query('INSERT INTO student_profiles(user_id) VALUES($1)', [id]);
  if (role === 'teacher')
    await fixtures.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [id]);
  return {
    id,
    email,
    roles: [role],
    permissions: role === 'admin' ? [...ADMIN_PERMISSIONS] : [],
    display_name: `Learning fixture ${role}`,
    must_change_password: false,
    session_id: randomUUID(),
    csrf_token_hash: 'fixture-not-used-by-service',
  };
}
before(async () => {
  const runtime = process.env.TEST_DATABASE_URL;
  const migrator = process.env.TEST_MIGRATOR_DATABASE_URL;
  if (!runtime || !migrator)
    throw new Error('TEST_DATABASE_URL and TEST_MIGRATOR_DATABASE_URL are required');
  const config = new AppConfig({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: runtime,
    APP_ORIGIN: 'https://learning.example.invalid',
    CSRF_SECRET: randomUUID() + randomUUID(),
  });
  db = new CountingDatabase(config);
  fixtures = new Pool({ connectionString: migrator, max: 2 });
  const pagination = new Pagination(config);
  const idem = new Idempotency(db);
  const assessmentsRepo = new AssessmentsRepository();
  plans = new PlansService(
    db,
    clock,
    new PlansRepository(),
    idem,
    new StageProgressRepository(),
    pagination,
  );
  assessments = new AssessmentsService(db, clock, assessmentsRepo, idem, pagination);
  assignments = new AssignmentsService(
    db,
    clock,
    new AssignmentsRepository(),
    pagination,
    new SubmissionCyclesRepository(),
  );
  notes = new LessonNotesService(db, clock, new NotesRepository());
  progress = new ProgressService(db, assessmentsRepo, new ProgressRepository());
  mentor = await createActor('teacher');
  student = await createActor('student');
  outsider = await createActor('student');
  admin = await createActor('admin');
  const courseId = randomUUID();
  enrollmentId = randomUUID();
  lessonId = randomUUID();
  const availabilityId = randomUUID();
  await fixtures.query(
    'INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,12,1200000)',
    [courseId, `L-${courseId}`, 'Integration learning'],
  );
  await fixtures.query(
    'INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,$5,12,1200000)',
    [enrollmentId, student.id, mentor.id, courseId, 'Integration learning'],
  );
  await fixtures.query(
    'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
    [availabilityId, mentor.id, '2026-10-23T08:00:00Z', '2026-10-23T09:00:00Z'],
  );
  await fixtures.query(
    'INSERT INTO lessons(id,enrollment_id,availability_id,starts_at) VALUES($1,$2,$3,$4)',
    [lessonId, enrollmentId, availabilityId, '2026-10-23T08:00:00Z'],
  );
});
after(async () => {
  if (db) await db.onApplicationShutdown();
  if (fixtures) await fixtures.end();
});

test('plan publication races serialize and student cannot obtain drafts', async () => {
  const draft = await plans.create(mentor, enrollmentId, {
    goal: 'First published goal',
    items,
    base_plan_id: null,
    base_version: 0,
  });
  assert.deepEqual((await plans.list(student, enrollmentId)).items, []);
  await assert.rejects(
    plans.list(student, enrollmentId, 'draft'),
    fail('INVALID_PLAN_STATUS_FILTER'),
  );
  await assert.rejects(
    plans.create(admin, enrollmentId, {
      goal: 'Unauthorized',
      items,
      base_plan_id: draft.id,
      base_version: 1,
    }),
    fail('NOT_FOUND'),
  );
  const results = await Promise.allSettled([
    plans.publish(mentor, draft.id, { version: 1 }, randomUUID()),
    plans.publish(mentor, draft.id, { version: 1 }, randomUUID()),
  ]);
  assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
  const loser = results.find((result) => result.status === 'rejected');
  assert.ok(loser?.status === 'rejected' && fail('VERSION_CONFLICT')(loser.reason));
  const next = await plans.create(mentor, enrollmentId, {
    goal: 'Updated goal',
    items,
    base_plan_id: draft.id,
    base_version: 2,
  });
  await plans.publish(mentor, next.id, { version: 1 }, randomUUID());
  const published = await plans.list(student, enrollmentId);
  const history = await plans.list(student, enrollmentId, 'retired');
  assert.equal(published.items.length, 1);
  assert.equal(published.items[0]?.id, next.id);
  assert.equal(history.items[0]?.id, draft.id);
  await assert.rejects(
    plans.edit(mentor, draft.id, { goal: 'Overwrite', items, version: 3 }),
    fail('IMMUTABLE_PUBLISHED'),
  );
  await assert.rejects(plans.list(outsider, enrollmentId), fail('NOT_FOUND'));
});

test('assessment publish validates rubric and corrections change effective series only after publication', async () => {
  const draft = await assessments.create(mentor, {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: scores(0).slice(0, 1),
    comment: '',
  });
  await assert.rejects(
    assessments.publish(mentor, draft.id, { version: 1 }, randomUUID()),
    fail('INCOMPLETE_RUBRIC'),
  );
  await assert.rejects(assessments.get(student, draft.id), fail('NOT_FOUND'));
  const edited = await assessments.edit(mentor, draft.id, {
    scores: scores(0),
    comment: 'Baseline',
    version: 1,
  });
  const outcomes = await Promise.allSettled([
    assessments.publish(mentor, draft.id, { version: edited.version }, randomUUID()),
    assessments.publish(mentor, draft.id, { version: edited.version }, randomUUID()),
  ]);
  assert.equal(outcomes.filter((result) => result.status === 'fulfilled').length, 1);
  clock.instant = new Date('2026-10-24T00:00:01Z');
  const latest = await assessments.create(mentor, {
    enrollment_id: enrollmentId,
    rubric_version: 'internal-v1',
    scores: scores(80),
    comment: 'Latest',
  });
  await assessments.publish(mentor, latest.id, { version: 1 }, randomUUID());
  let result = await progress.get(student, enrollmentId, 'internal-v1');
  assert.equal(result.skills[0]?.delta, 80);
  const correction = await assessments.correct(mentor, draft.id, {
    reason: 'Correct scoring evidence',
    scores: scores(20),
    comment: 'Correction',
  });
  result = await progress.get(student, enrollmentId, 'internal-v1');
  assert.equal(result.baseline?.id, draft.id);
  await assessments.publish(mentor, correction.id, { version: 1 }, randomUUID());
  result = await progress.get(student, enrollmentId, 'internal-v1');
  assert.equal(result.baseline?.id, correction.id);
  assert.equal(result.skills[0]?.delta, 60);
  assert.equal(correction.assessed_at.toISOString(), draft.assessed_at.toISOString());
  assert.equal((await assessments.get(student, draft.id)).status, 'published');
  await assert.rejects(
    assessments.correct(mentor, draft.id, {
      reason: 'Stale correction',
      scores: scores(30),
      comment: '',
    }),
    fail('ALREADY_SUPERSEDED'),
  );
});

test('submission editing and review share one locked version; the losing action cannot attach a stale score', async () => {
  const assignment = await assignments.create(mentor, {
    enrollment_id: enrollmentId,
    title: 'Race assignment',
    instructions: 'Write an example',
    due_at: '2026-11-01T00:00:00Z',
  });
  const submitted = await assignments.submit(student, assignment.id, {
    answer_text: 'Original content',
    answer_url: null,
    version: 0,
  });
  await assert.rejects(
    assignments.submit(outsider, assignment.id, {
      answer_text: 'Foreign content',
      answer_url: null,
      version: 0,
    }),
    fail('NOT_FOUND'),
  );
  const outcomes = await Promise.allSettled([
    assignments.submit(student, assignment.id, {
      answer_text: 'Edited content',
      answer_url: null,
      version: 1,
    }),
    assignments.review(mentor, submitted.body.id, {
      score: 70,
      feedback: 'Evidence for original answer',
      version: 1,
    }),
  ]);
  assert.equal(outcomes.filter((result) => result.status === 'fulfilled').length, 1);
  const loser = outcomes.find((result) => result.status === 'rejected');
  assert.ok(loser?.status === 'rejected' && fail('VERSION_CONFLICT')(loser.reason));
  const current = await assignments.submission(student, assignment.id);
  assert.equal(current.version, 2);
  if (current.answer_text === 'Edited content') {
    assert.equal(current.score, null);
    assert.equal(current.reviewed_at, null);
  } else {
    assert.equal(current.answer_text, 'Original content');
    assert.equal(current.score, 70);
    await assert.rejects(
      assignments.submit(student, assignment.id, {
        answer_text: 'After review',
        answer_url: null,
        version: 2,
      }),
      fail('SUBMISSION_ALREADY_REVIEWED'),
    );
  }
});

test('simultaneous first submissions cannot silently overwrite version0 intent', async () => {
  const assignment = await assignments.create(mentor, {
    enrollment_id: enrollmentId,
    title: 'First submission',
    instructions: 'Write once',
    due_at: '2026-11-01T00:00:00Z',
  });
  const outcomes = await Promise.allSettled(
    ['First', 'Second'].map((answer_text) =>
      assignments.submit(student, assignment.id, { answer_text, answer_url: null, version: 0 }),
    ),
  );
  assert.equal(outcomes.filter((result) => result.status === 'fulfilled').length, 1);
  assert.equal((await assignments.submission(student, assignment.id)).version, 1);
});

test('completion note and audit roll back with the owning transaction', async () => {
  await assert.rejects(
    db.transaction(async (tx) => {
      await notes.complete(tx, mentor, lessonId, 'Rolled back summary');
      throw new Error('Expected rollback');
    }),
    /Expected rollback/,
  );
  await assert.rejects(notes.get(student, lessonId), fail('NOT_FOUND'));
  await db.transaction((tx) => notes.complete(tx, mentor, lessonId, 'Committed summary'));
  const note = await notes.get(student, lessonId);
  assert.equal(note.summary, 'Committed summary');
  assert.equal(note.version, 1);
  await assert.rejects(
    notes.put(mentor, lessonId, { summary: 'Stale', strengths: '', improvements: '', version: 0 }),
    fail('VERSION_CONFLICT'),
  );
  const events = await fixtures.query<{ count: string }>(
    "SELECT count(*)::text AS count FROM audit_events WHERE entity_id=$1 AND action='lesson_note.completed'",
    [lessonId],
  );
  assert.equal(events.rows[0]?.count, '1');
});

test('assessment pagination preserves PostgreSQL microseconds and rejects tampered cursors', async () => {
  const ids: string[] = [];
  for (const fraction of ['000001', '000002', '000003']) {
    const draft = await assessments.create(mentor, {
      enrollment_id: enrollmentId,
      rubric_version: 'internal-v1',
      scores: [],
      comment: 'Pagination fixture',
    });
    ids.push(draft.id);
    await fixtures.query('UPDATE assessments SET created_at=$2 WHERE id=$1', [
      draft.id,
      `2026-10-24T00:01:00.${fraction}Z`,
    ]);
  }
  const seen: string[] = [];
  let cursor: string | undefined;
  for (let count = 0; count < 20; count++) {
    const page = await assessments.list(mentor, enrollmentId, 1, cursor);
    seen.push(...page.items.map((item) => item.id));
    if (!page.next_cursor) break;
    cursor = page.next_cursor;
  }
  assert.equal(new Set(seen).size, seen.length);
  assert.deepEqual(
    seen.filter((id) => ids.includes(id)),
    [...ids].reverse(),
  );
  const page = await assessments.list(mentor, enrollmentId, 1);
  assert.ok(page.next_cursor);
  await assert.rejects(
    assessments.list(mentor, enrollmentId, 1, `${page.next_cursor}tampered`),
    fail('INVALID_CURSOR'),
  );
});

test('learning read query counts stay constant as plan and published assessment history grows', async () => {
  const course = randomUUID(),
    enrollment = randomUUID();
  await fixtures.query(
    "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'Read-count fixture',12,1200000)",
    [course, randomUUID()],
  );
  await fixtures.query(
    "INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,'Read-count fixture',12,1200000)",
    [enrollment, student.id, mentor.id, course],
  );
  let latest: { id: string; version: number } | null = null;
  const originalTime = clock.instant;
  try {
    async function addHistory(index: number) {
      latest = await plans.create(mentor, enrollment, {
        goal: `Goal ${index}`,
        items,
        base_plan_id: latest?.id ?? null,
        base_version: latest?.version ?? 0,
      });
      clock.instant = new Date(originalTime.getTime() + index * 1000);
      const measurement = await assessments.create(mentor, {
        enrollment_id: enrollment,
        rubric_version: 'internal-v1',
        scores: scores(40 + index),
        comment: `Measurement ${index}`,
      });
      await assessments.publish(mentor, measurement.id, { version: 1 }, randomUUID());
    }
    async function reads() {
      db.queries = 0;
      const planRows = await plans.list(mentor, enrollment);
      const planQueries = db.queries;
      db.queries = 0;
      const assessmentPage = await assessments.list(mentor, enrollment, 20);
      const assessmentQueries = db.queries;
      db.queries = 0;
      const comparison = await progress.get(student, enrollment, 'internal-v1');
      const progressQueries = db.queries;
      return {
        planRows,
        assessmentPage,
        comparison,
        counts: { planQueries, assessmentQueries, progressQueries },
      };
    }
    await addHistory(0);
    const small = await reads();
    for (let i = 1; i < 10; i++) await addHistory(i);
    const large = await reads();
    assert.deepEqual(
      large.counts,
      small.counts,
      'History growth must not add one database query per parent row',
    );
    assert.equal(large.planRows.items.length, 10);
    assert.equal(large.assessmentPage.items.length, 10);
    assert.ok(
      large.planRows.items.every(
        (plan) => plan.items.length === 1 && plan.items[0]?.objective === items[0]?.objective,
      ),
    );
    assert.ok(large.assessmentPage.items.every((row) => row.scores.length === 4));
    assert.equal(large.comparison.skills[0]?.baseline, 40);
    assert.equal(large.comparison.skills[0]?.latest, 49);
    assert.equal(large.comparison.skills[0]?.delta, 9);
  } finally {
    clock.instant = originalTime;
  }
});

test('lesson notes updates reject cancelled lessons and closed enrollments, and allow completed active lessons', async () => {
  const courseId = randomUUID();
  const activeEnrollmentId = randomUUID();
  const closedEnrollmentId = randomUUID();
  const availabilityId = randomUUID();
  const cancelledLessonId = randomUUID();
  const closedLessonId = randomUUID();
  const completedActiveLessonId = randomUUID();

  await fixtures.query(
    'INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,12,1200000)',
    [courseId, `LN-${courseId}`, 'Lesson notes state fixture'],
  );
  for (const id of [activeEnrollmentId, closedEnrollmentId]) {
    await fixtures.query(
      'INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,$5,12,1200000)',
      [id, student.id, mentor.id, courseId, 'Lesson notes state fixture'],
    );
  }
  await fixtures.query(
    'INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$4)',
    [availabilityId, mentor.id, '2026-10-23T10:00:00Z', '2026-10-23T14:00:00Z'],
  );
  await fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,cancellation_policy,cancellation_reason,cancelled_at)
     VALUES($1,$2,$3,'2026-10-23T10:00:00Z','cancelled','refundable','Cancelled fixture','2026-10-23T00:00:00Z')`,
    [cancelledLessonId, activeEnrollmentId, availabilityId],
  );
  await fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,ended_at)
     VALUES($1,$2,$3,'2026-10-23T11:00:00Z','completed','2026-10-23T12:00:00Z')`,
    [closedLessonId, closedEnrollmentId, availabilityId],
  );
  await fixtures.query(`UPDATE enrollments SET status='closed' WHERE id=$1`, [closedEnrollmentId]);
  await fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at,status,ended_at)
     VALUES($1,$2,$3,'2026-10-23T12:00:00Z','completed','2026-10-23T13:00:00Z')`,
    [completedActiveLessonId, activeEnrollmentId, availabilityId],
  );

  await assert.rejects(
    notes.put(mentor, cancelledLessonId, {
      summary: 'Should fail on cancelled lesson',
      strengths: '',
      improvements: '',
      version: 0,
    }),
    fail('INVALID_STATE'),
  );
  await assert.rejects(
    notes.put(mentor, closedLessonId, {
      summary: 'Should fail on closed enrollment',
      strengths: '',
      improvements: '',
      version: 0,
    }),
    fail('INVALID_STATE'),
  );
  const created = await notes.put(mentor, completedActiveLessonId, {
    summary: 'Post-lesson summary',
    strengths: 'Clear structure',
    improvements: 'Pronunciation of endings',
    version: 0,
  });
  assert.equal(created.summary, 'Post-lesson summary');
  assert.equal(created.version, 1);

  const updated = await notes.put(mentor, completedActiveLessonId, {
    summary: 'Updated post-lesson summary',
    strengths: 'Clear structure',
    improvements: 'Pacing',
    version: 1,
  });
  assert.equal(updated.summary, 'Updated post-lesson summary');
  assert.equal(updated.version, 2);
});

test('assessment and assignment pagination cursors are bound to the requesting actor', async () => {
  const courseId = randomUUID();
  const scopedEnrollmentId = randomUUID();
  await fixtures.query(
    'INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,$3,12,1200000)',
    [courseId, `SC-${courseId}`, 'Cursor scope fixture'],
  );
  await fixtures.query(
    'INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,$5,12,1200000)',
    [scopedEnrollmentId, student.id, mentor.id, courseId, 'Cursor scope fixture'],
  );

  const a1 = await assessments.create(mentor, {
    enrollment_id: scopedEnrollmentId,
    rubric_version: 'internal-v1',
    scores: scores(55),
    comment: 'First',
  });
  await assessments.publish(mentor, a1.id, { version: 1 }, randomUUID());
  const a2 = await assessments.create(mentor, {
    enrollment_id: scopedEnrollmentId,
    rubric_version: 'internal-v1',
    scores: scores(65),
    comment: 'Second',
  });
  await assessments.publish(mentor, a2.id, { version: 1 }, randomUUID());

  const assessPage = await assessments.list(mentor, scopedEnrollmentId, 1);
  assert.ok(assessPage.next_cursor);
  await assert.rejects(
    assessments.list(student, scopedEnrollmentId, 1, assessPage.next_cursor),
    fail('INVALID_CURSOR'),
  );

  await assignments.create(mentor, {
    enrollment_id: scopedEnrollmentId,
    title: 'Scoped assignment 1',
    instructions: 'Task 1',
    due_at: '2026-11-01T00:00:00Z',
  });
  await assignments.create(mentor, {
    enrollment_id: scopedEnrollmentId,
    title: 'Scoped assignment 2',
    instructions: 'Task 2',
    due_at: '2026-11-02T00:00:00Z',
  });

  const assignPage = await assignments.list(mentor, scopedEnrollmentId, 1);
  assert.ok(assignPage.next_cursor);
  await assert.rejects(
    assignments.list(student, scopedEnrollmentId, 1, assignPage.next_cursor),
    fail('INVALID_CURSOR'),
  );
});
