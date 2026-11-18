import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readdir, rm, rmdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { Client, DatabaseError } from 'pg';
import { migrate } from '../../database/migration-runner';
import { expectedPublicTables } from '../helpers/schema';

const sqlCode = (code: string) => (error: unknown) =>
  error instanceof DatabaseError && error.code === code;

async function legacyFixture(db: Client) {
  const student = randomUUID(),
    teacher = randomUUID(),
    admin = randomUUID();
  for (const [id, role] of [
    [student, 'student'],
    [teacher, 'teacher'],
    [admin, 'admin'],
  ] as const) {
    await db.query('INSERT INTO users(id,email,password_hash,display_name) VALUES($1,$2,$3,$4)', [
      id,
      `${id}@example.invalid`,
      'not-a-login-fixture',
      role,
    ]);
    await db.query('INSERT INTO user_roles(user_id,role) VALUES($1,$2)', [id, role]);
  }
  await db.query('INSERT INTO student_profiles(user_id) VALUES($1)', [student]);
  await db.query('INSERT INTO teacher_profiles(user_id) VALUES($1)', [teacher]);
  const course = randomUUID(),
    enrollment = randomUUID(),
    availability = randomUUID(),
    payment = randomUUID(),
    grant = randomUUID();
  await db.query(
    "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,'UPGRADE','Historical course',5,500000)",
    [course],
  );
  await db.query(
    "INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,'Historical course',5,500000)",
    [enrollment, student, teacher, course],
  );
  await db.query(
    "INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,'2026-10-25T08:00:00Z','2026-10-25T20:00:00Z')",
    [availability, teacher],
  );
  await db.query(
    "INSERT INTO payment_records(id,enrollment_id,amount_vnd,credit_units,method,reference,status,confirmed_by,confirmed_at) VALUES($1,$2,500000,5,'cash','UPGRADE-PAYMENT','confirmed',$3,'2026-10-24T00:00:00Z')",
    [payment, enrollment, admin],
  );
  await db.query(
    "INSERT INTO credit_entries(id,enrollment_id,payment_id,kind,available_delta,reserved_delta,consumed_delta,actor_id) VALUES($1,$2,$3,'grant',5,0,0,$4)",
    [grant, enrollment, payment, admin],
  );
  const lessons = [];
  for (const [hour, status] of [
    [10, 'completed'],
    [12, 'cancelled'],
    [14, 'scheduled'],
  ] as const) {
    const id = randomUUID();
    await db.query(
      'INSERT INTO lessons(id,enrollment_id,student_id,teacher_id,availability_id,starts_at,ends_at,status,cancellation_policy,cancellation_reason,cancelled_at,ended_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
      [
        id,
        enrollment,
        student,
        teacher,
        availability,
        `2026-10-25T${hour}:00:00Z`,
        `2026-10-25T${hour + 1}:00:00Z`,
        status,
        status === 'cancelled' ? 'refundable' : null,
        status === 'cancelled' ? 'Historical cancellation' : null,
        status === 'cancelled' ? '2026-10-24T00:00:00Z' : null,
        status === 'completed' ? '2026-10-25T11:05:00Z' : null,
      ],
    );
    await db.query(
      "INSERT INTO credit_entries(id,enrollment_id,lesson_id,kind,available_delta,reserved_delta,consumed_delta,actor_id) VALUES($1,$2,$3,'reserve',-1,1,0,$4)",
      [randomUUID(), enrollment, id, student],
    );
    if (status !== 'scheduled')
      await db.query(
        'INSERT INTO credit_entries(id,enrollment_id,lesson_id,kind,available_delta,reserved_delta,consumed_delta,actor_id) VALUES($1,$2,$3,$4,$5,-1,$6,$7)',
        [
          randomUUID(),
          enrollment,
          id,
          status === 'completed' ? 'consume' : 'release',
          status === 'cancelled' ? 1 : 0,
          status === 'completed' ? 1 : 0,
          teacher,
        ],
      );
    lessons.push(id);
  }
  const lesson = lessons[0];
  assert.ok(lesson);
  await db.query(
    "INSERT INTO lesson_notes(lesson_id,teacher_id,summary) VALUES($1,$2,'Historical summary')",
    [lesson, teacher],
  );
  const assignment = randomUUID();
  await db.query(
    "INSERT INTO assignments(id,enrollment_id,lesson_id,teacher_id,title,instructions,due_at,created_at) VALUES($1,$2,$3,$4,'Historical task','Use examples','2026-11-10T00:00:00Z','2026-10-25T00:00:00Z')",
    [assignment, enrollment, lesson, teacher],
  );
  await db.query(
    "INSERT INTO submissions(id,assignment_id,student_id,answer_text,reviewer_id,reviewed_at,score,feedback) VALUES($1,$2,$3,'Historical answer',$4,'2026-10-26T00:00:00Z',70,'Historical review')",
    [randomUUID(), assignment, student, teacher],
  );
  const baseline = randomUUID(),
    correction = randomUUID();
  for (const [id, predecessor, status] of [
    [baseline, null, 'published'],
    [correction, baseline, 'draft'],
  ] as const) {
    await db.query(
      "INSERT INTO assessments(id,enrollment_id,lesson_id,assessor_id,rubric_version,status,assessed_at,published_at,supersedes_id,correction_reason,comment) VALUES($1,$2,$3,$4,'internal-v1',$5,'2026-10-25T11:00:00Z',$6,$7,$8,'Historical assessment')",
      [
        id,
        enrollment,
        lesson,
        teacher,
        status,
        status === 'published' ? '2026-10-26T00:00:00Z' : null,
        predecessor,
        predecessor ? 'Historical correction reason' : null,
      ],
    );
    for (const skill of ['listening', 'speaking', 'reading', 'writing'])
      await db.query(
        'INSERT INTO assessment_scores(assessment_id,skill,score,rationale) VALUES($1,$2,$3,$4)',
        [id, skill, predecessor ? 45 : 40, 'Historical evidence'],
      );
  }
  return {
    student,
    teacher,
    admin,
    course,
    enrollment,
    grant,
    payment,
    availability,
    lesson,
    assignment,
    baseline,
    correction,
  };
}

async function snapshot(db: Client, normalized: boolean) {
  const pairs = [
    ['lessons', 'lesson_details', 'id'],
    ['credit_entries', 'credit_entries', 'id'],
    ['assessments', 'assessment_details', 'id'],
    ['assignments', 'assignment_details', 'id'],
    ['submissions', 'submission_details', 'id'],
    ['lesson_notes', 'lesson_note_details', 'lesson_id'],
  ] as const;
  const result: Record<string, unknown> = {};
  for (const [oldName, view, key] of pairs)
    result[oldName] = (
      await db.query(
        `SELECT to_jsonb(t)${
          normalized && oldName === 'submissions'
            ? " - 'attempt_no' - 'revision_request_id' - 'revision_instructions' - 'revision_due_at'"
            : normalized && oldName === 'lessons'
              ? " - 'lesson_kind' - 'rescheduled_from_id' - 'reschedule_count' - 'series_id'"
              : normalized && oldName === 'assignments'
                ? " - 'focus_skill'"
                : ''
        } AS row FROM ${normalized ? view : oldName} t ORDER BY ${key}`,
      )
    ).rows;
  return result;
}

async function concurrentInsert(
  db: Client,
  connectionString: string,
  leftInput: readonly string[],
  rightInput: readonly string[],
) {
  const left = new Client({ connectionString, statement_timeout: 5000 });
  const right = new Client({ connectionString, statement_timeout: 5000 });
  await left.connect();
  await right.connect();
  const insert =
    'INSERT INTO lessons(id,enrollment_id,availability_id,starts_at) VALUES($1,$2,$3,$4)';
  try {
    await left.query('BEGIN');
    await right.query('BEGIN');
    const rightPid = (await right.query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]
      ?.pid;
    await left.query(insert, [...leftInput]);
    const pending = right.query(insert, [...rightInput]).then(
      () => 'inserted',
      (error: unknown) => (error instanceof DatabaseError ? error.code : 'unexpected'),
    );
    let waiting = false;
    const deadline = Date.now() + 2000;
    while (!waiting && Date.now() < deadline) {
      const state = (
        await db.query<{ wait_event: string }>(
          'SELECT wait_event FROM pg_stat_activity WHERE pid=$1',
          [rightPid],
        )
      ).rows[0];
      waiting = state?.wait_event === 'advisory';
      if (!waiting) await delay(10);
    }
    await left.query('COMMIT');
    const result = await pending;
    assert.equal(
      waiting,
      true,
      'The second independent SQL writer must wait on the participant advisory lock',
    );
    assert.equal(
      result,
      '23P01',
      'The waiting writer must observe and reject the committed overlap',
    );
  } finally {
    await left.query('ROLLBACK');
    await right.query('ROLLBACK');
    await left.end();
    await right.end();
  }
}

test('v5 to 3NF upgrade is lossless, rolls back bad legacy data and enforces normalized SQL invariants under concurrent writers', async () => {
  const adminUrl = process.env.RESTORE_ADMIN_DATABASE_URL ?? process.env.TEST_ADMIN_DATABASE_URL;
  assert.ok(adminUrl, 'Explicit test admin URL required');
  const suffix = randomUUID().replaceAll('-', '');
  const database = `fluentduo_norm_${suffix}_test`;
  const target = new URL(adminUrl);
  target.pathname = `/${database}`;
  const legacyDir = resolve('.data', `normalization-${suffix}`);
  const legacyFiles = (await readdir('database/migrations')).filter((name) =>
    /^000[1-5]_.*\.sql$/.test(name),
  );
  assert.equal(legacyFiles.length, 5);
  await mkdir(legacyDir, { recursive: true });
  for (const file of legacyFiles)
    await copyFile(resolve('database/migrations', file), resolve(legacyDir, file));
  const admin = new Client({ connectionString: adminUrl });
  const db = new Client({ connectionString: target.href });
  await admin.connect();
  let created = false,
    connected = false;
  try {
    if (!/^fluentduo_norm_[a-f0-9]{32}_test$/.test(database)) throw new Error('Unsafe test target');
    await admin.query(`CREATE DATABASE "${database}"`);
    created = true;
    await migrate(target.href, legacyDir);
    await db.connect();
    connected = true;
    await db.query("SET TIME ZONE 'UTC'");
    const ids = await legacyFixture(db);
    const before = await snapshot(db, false);
    await db.query('UPDATE credit_entries SET available_delta=99 WHERE id=$1', [ids.grant]);
    await assert.rejects(migrate(target.href), /Normalization preflight/);
    assert.equal(
      (
        await db.query<{ name: string | null }>(
          "SELECT to_regclass('public.credit_movements')::text AS name",
        )
      ).rows[0]?.name,
      null,
    );
    assert.equal(
      (await db.query<{ n: number }>('SELECT count(*)::int AS n FROM schema_migrations')).rows[0]
        ?.n,
      5,
    );
    await db.query('UPDATE credit_entries SET available_delta=5 WHERE id=$1', [ids.grant]);
    assert.deepEqual(await migrate(target.href), [
      '0006_normalize_business_facts.sql',
      '0007_learning_extensions.sql',
      '0008_admissions.sql',
      '0009_guard_credit_settlement.sql',
      '0010_idempotency_retention.sql',
      '0011_goal_evidence.sql',
      '0012_learning_cycles.sql',
      '0013_onboarding_gate.sql',
      '0014_lesson_mastery_loop.sql',
      '0015_adaptive_mastery_plans.sql',
      '0016_reschedule_and_cadence.sql',
    ]);
    assert.deepEqual(
      await snapshot(db, true),
      before,
      'All legacy event IDs, timestamps, notes, grades and API read shapes must survive',
    );
    const imported = await db.query<{
      answer_text: string;
      attempt_no: number;
      imported: boolean;
      score: string;
      feedback: string;
      review_imported: boolean;
    }>(
      `SELECT a.answer_text,a.attempt_no,a.imported,r.score,r.feedback,r.imported AS review_imported FROM submission_attempts a JOIN submission_attempt_reviews r ON r.attempt_id=a.id`,
    );
    assert.deepEqual(imported.rows, [
      {
        answer_text: 'Historical answer',
        attempt_no: 1,
        imported: true,
        score: '70.00',
        feedback: 'Historical review',
        review_imported: true,
      },
    ]);
    assert.deepEqual(
      (
        await db.query<{ tablename: string }>(
          "SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename",
        )
      ).rows.map((row) => row.tablename),
      expectedPublicTables,
    );
    const removed = await db.query(
      "SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND ((table_name='lessons' AND column_name IN ('student_id','teacher_id','ends_at')) OR (table_name='credit_movements' AND column_name IN ('enrollment_id','kind','available_delta','reserved_delta','consumed_delta')) OR (table_name='assessments' AND column_name IN ('lesson_id','supersedes_id','correction_reason')) OR (table_name='assignments' AND column_name='lesson_id') OR (table_name='submissions' AND column_name='student_id') OR (table_name='lesson_notes' AND column_name='teacher_id'))",
    );
    assert.equal(
      removed.rowCount,
      0,
      'Derived identities/context and deltas must not remain stored',
    );
    assert.equal(
      (
        await db.query<{ kind: string }>(
          "SELECT relkind AS kind FROM pg_class WHERE oid='credit_entries'::regclass",
        )
      ).rows[0]?.kind,
      'v',
    );
    await assert.rejects(
      db.query('UPDATE payment_records SET credit_units=99 WHERE id=$1', [ids.payment]),
      sqlCode('23514'),
    );
    const unchanged = (
      await db.query<{ available_delta: number }>(
        'SELECT available_delta FROM credit_entries WHERE id=$1',
        [ids.grant],
      )
    ).rows[0];
    assert.equal(unchanged?.available_delta, 5);

    const otherStudent = randomUUID(),
      otherTeacher = randomUUID();
    for (const [id, role] of [
      [otherStudent, 'student'],
      [otherTeacher, 'teacher'],
    ] as const) {
      await db.query('INSERT INTO users(id,email,password_hash,display_name) VALUES($1,$2,$3,$4)', [
        id,
        `${id}@example.invalid`,
        'not-a-login-fixture',
        role,
      ]);
      await db.query(
        `INSERT INTO ${role === 'student' ? 'student_profiles' : 'teacher_profiles'}(user_id) VALUES($1)`,
        [id],
      );
    }
    const otherEnrollment = randomUUID(),
      secondEnrollment = randomUUID();
    for (const [id, student] of [
      [otherEnrollment, ids.student],
      [secondEnrollment, otherStudent],
    ] as const)
      await db.query(
        "INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd) VALUES($1,$2,$3,$4,'Historical course',5,500000)",
        [id, student, otherTeacher, ids.course],
      );
    const a = randomUUID(),
      b = randomUUID();
    for (const [id, teacher] of [
      [a, ids.teacher],
      [b, otherTeacher],
    ] as const)
      await db.query(
        "INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,'2026-10-28T08:00:00Z','2026-10-28T12:00:00Z')",
        [id, teacher],
      );
    await concurrentInsert(
      db,
      target.href,
      [randomUUID(), ids.enrollment, a, '2026-10-28T08:00:00Z'],
      [randomUUID(), otherEnrollment, b, '2026-10-28T08:30:00Z'],
    );
    await concurrentInsert(
      db,
      target.href,
      [randomUUID(), ids.enrollment, a, '2026-10-28T10:00:00Z'],
      [randomUUID(), secondEnrollment, a, '2026-10-28T10:30:00Z'],
    );
    await assert.rejects(
      db.query("UPDATE teacher_availabilities SET starts_at='2026-10-28T09:00:00Z' WHERE id=$1", [
        a,
      ]),
      sqlCode('23514'),
    );
    await assert.rejects(
      db.query('UPDATE enrollments SET student_id=$2 WHERE id=$1', [ids.enrollment, otherStudent]),
      sqlCode('23514'),
    );
    await assert.rejects(
      db.query(
        "INSERT INTO lessons(id,enrollment_id,availability_id,starts_at) VALUES($1,$2,$3,'2026-10-28T13:00:00Z')",
        [randomUUID(), ids.enrollment, a],
      ),
      sqlCode('23514'),
    );
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await assert.rejects(
      db.query(
        "INSERT INTO lessons(id,enrollment_id,availability_id,starts_at) VALUES($1,$2,$3,'2026-10-28T11:00:00Z')",
        [randomUUID(), ids.enrollment, a],
      ),
      sqlCode('0A000'),
    );
    await db.query('ROLLBACK');
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await assert.rejects(
      db.query('UPDATE teacher_availabilities SET version=version+1 WHERE id=$1', [a]),
      sqlCode('0A000'),
    );
    await db.query('ROLLBACK');
    await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    await assert.rejects(
      db.query('INSERT INTO credit_movements(id,lesson_id) VALUES($1,$2)', [
        randomUUID(),
        ids.lesson,
      ]),
      sqlCode('0A000'),
    );
    await db.query('ROLLBACK');
    const wrongAssignment = randomUUID();
    await db.query(
      "INSERT INTO assignments(id,enrollment_id,teacher_id,title,instructions,due_at) VALUES($1,$2,$3,'Wrong scope','Fixture','2099-01-01T00:00:00Z')",
      [wrongAssignment, otherEnrollment, ids.teacher],
    );
    await assert.rejects(
      db.query('INSERT INTO assignment_lessons(assignment_id,lesson_id) VALUES($1,$2)', [
        wrongAssignment,
        ids.lesson,
      ]),
      sqlCode('23514'),
    );
    const privileges = (
      await db.query<{ can_insert: boolean; can_update: boolean; can_delete: boolean }>(
        "SELECT has_table_privilege('app_writer','credit_movements','INSERT') AS can_insert,has_table_privilege('app_writer','credit_movements','UPDATE') AS can_update,has_table_privilege('app_writer','credit_movements','DELETE') AS can_delete",
      )
    ).rows[0];
    assert.deepEqual(privileges, { can_insert: true, can_update: false, can_delete: false });
  } finally {
    if (connected) await db.end();
    if (created && /^fluentduo_norm_[a-f0-9]{32}_test$/.test(database))
      await admin.query(`DROP DATABASE "${database}"`);
    await admin.end();
    for (const file of legacyFiles) await rm(resolve(legacyDir, file), { force: true });
    await rmdir(legacyDir);
  }
});
