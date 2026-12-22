import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import {
  appendObservation,
  saveSubmission,
  type PlacementObservation,
} from '../../apps/api/src/modules/first-conversation/placement.repository';
import { testApp } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp(undefined, {
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
  });
});
after(async () => ctx?.close());

async function openAttempt(studentId: string) {
  const id = randomUUID();
  await ctx.db.query(
    `INSERT INTO placement_attempts (id, student_id, source, form_version, snapshot_hash)
     VALUES ($1, $2, 'bank', 'v1', 'sample-hash')`,
    [id, studentId],
  );
  return id;
}

function submission(studentId: string) {
  return {
    studentId,
    snapshotHash: 'sample-hash',
    formSnapshot: { version: 'v1', items: [{ id: 'q1' }] },
    responses: { q1: 'A' },
    writingDrafts: { task1: 'The meeting is on Thursday.', task2: '' },
    objectiveResult: { correct: 1, total: 1 },
  };
}

async function lessonFixture(source: 'bank' | 'direct' = 'direct') {
  const student = await ctx.actor('student');
  const teacher = await ctx.actor('teacher');
  const course = randomUUID(),
    enrollment = randomUUID(),
    availability = randomUUID(),
    lesson = randomUUID();
  await ctx.fixtures.query(
    "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'Placement',4,1200000)",
    [course, 'PL-' + course.slice(0, 8)],
  );
  await ctx.fixtures.query(
    `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd)
     VALUES($1,$2,$3,$4,'Placement',4,1200000)`,
    [enrollment, student.id, teacher.id, course],
  );
  await ctx.fixtures.query(
    `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at)
     VALUES($1,$2,'2026-12-07T09:00:00Z','2026-12-07T10:00:00Z')`,
    [availability, teacher.id],
  );
  await ctx.fixtures.query(
    `INSERT INTO lessons(id,enrollment_id,availability_id,starts_at)
     VALUES($1,$2,$3,'2026-12-07T09:00:00Z')`,
    [lesson, enrollment, availability],
  );
  const attemptId = source === 'bank' ? await openAttempt(student.id) : randomUUID();
  if (source === 'direct') {
    await ctx.db.query(
      "INSERT INTO placement_attempts(id,student_id,source) VALUES($1,$2,'direct')",
      [attemptId, student.id],
    );
  }
  const observation: PlacementObservation = {
    attemptId,
    teacherId: teacher.id,
    expectedRevision: 0,
    skill: 'reading',
    taskVersion: 'meeting-v1',
    phase: 'independent',
    result: { correct: 3, total: 4, missedRequired: ['time'], completed: false },
    support: [],
  };
  return { lesson, student, observation };
}

test('preserveLegacy: optional link, original API reads old records and rollout defaults are off', async () => {
  const student = await ctx.actor('student');
  await ctx.fixtures.query(
    "INSERT INTO first_conversation_sessions(student_id,step) VALUES($1,'portrait')",
    [student.id],
  );
  await ctx.fixtures.query(
    'INSERT INTO first_conversation_assessments(student_id,version) VALUES($1,7)',
    [student.id],
  );
  const result = await ctx.app.get(FirstConversationAssessmentService).get(student);
  assert.equal(result.mode, 'legacy_quick');
  assert.equal(
    (
      await ctx.db.query(
        'SELECT active_attempt_id FROM first_conversation_assessments WHERE student_id=$1',
        [student.id],
      )
    ).rows[0]?.active_attempt_id,
    null,
  );
  assert.equal(ctx.config.env.PLACEMENT_PILOT_ENABLED, false);
  assert.equal(ctx.config.env.PLACEMENT_WORKER_ENABLED, false);
  assert.equal(ctx.config.env.PLACEMENT_EVIDENCE_ENABLED, false);
  const other = await ctx.actor('student');
  const otherId = await openAttempt(other.id);
  await assert.rejects(
    ctx.db.query(
      'UPDATE first_conversation_assessments SET active_attempt_id=$1 WHERE student_id=$2',
      [otherId, student.id],
    ),
    { code: '23503' },
  );
});

test('submitOnceEvenAfterReplayWindow: concurrent and late replays retain one submission and one job', async () => {
  const student = await ctx.actor('student');
  const id = await openAttempt(student.id);
  await assert.rejects(openAttempt(student.id), { code: '23505' });
  const payload = submission(student.id);
  const submit = () => ctx.db.transaction((tx) => saveSubmission(tx, id, 0, payload));
  const [first, second] = await Promise.all([submit(), submit()]);
  assert.deepEqual(first, second);
  assert.equal(first.attempt_id, id);
  assert.equal(first.input_revision, 0);
  assert.ok(first.submitted_at);
  // No HTTP idempotency key exists for this call. The persistent attempt is the replay guard.
  assert.deepEqual(await submit(), first);
  await assert.rejects(
    ctx.db.transaction((tx) => saveSubmission(tx, id, 0, { ...payload, responses: { q1: 'B' } })),
    { status: 409 },
  );
  const rows = await ctx.db.query(
    `SELECT a.revision, s.responses, s.writing_drafts, j.kind, j.rater_slot
     FROM placement_attempts a JOIN placement_submissions s ON a.id=s.attempt_id
     JOIN placement_jobs j ON j.attempt_id=a.id WHERE a.id=$1`,
    [id],
  );
  assert.deepEqual(rows.rows, [
    {
      revision: 1,
      responses: payload.responses,
      writing_drafts: payload.writingDrafts,
      kind: 'grade_writing',
      rater_slot: 'system',
    },
  ]);
  await assert.rejects(
    ctx.db.query('UPDATE placement_submissions SET responses=$1 WHERE attempt_id=$2', [{}, id]),
    { code: '42501' },
  );
  await assert.rejects(
    ctx.db.query(
      "INSERT INTO placement_jobs(attempt_id,kind,input_revision,rater_slot) VALUES($1,'grade_writing',0,'system')",
      [id],
    ),
    { code: '23505' },
  );
});

test('failed transactions roll back submission, attempt version and job together', async () => {
  const student = await ctx.actor('student');
  const id = await openAttempt(student.id);
  await assert.rejects(
    ctx.db.transaction(async (tx) => {
      await saveSubmission(tx, id, 0, submission(student.id));
      assert.equal(
        (await tx.query('SELECT 1 FROM placement_jobs WHERE attempt_id=$1', [id])).rowCount,
        1,
      );
      throw new Error('abort placement transaction');
    }),
    /abort placement transaction/,
  );
  const state = await ctx.db.query(
    `SELECT state, revision, (SELECT count(*)::int FROM placement_jobs WHERE attempt_id=$1) jobs,
     (SELECT count(*)::int FROM placement_submissions WHERE attempt_id=$1) submissions
     FROM placement_attempts WHERE id=$1`,
    [id],
  );
  assert.deepEqual(state.rows, [{ state: 'open', revision: 0, jobs: 0, submissions: 0 }]);
});

test('a different owner, changed snapshot or stale input cannot submit, and blank writing needs no job', async () => {
  const student = await ctx.actor('student');
  const id = await openAttempt(student.id);
  const payload = submission(student.id);
  await assert.rejects(
    ctx.db.transaction((tx) => saveSubmission(tx, id, 0, submission(randomUUID()))),
    { status: 404 },
  );
  await assert.rejects(
    ctx.db.transaction((tx) => saveSubmission(tx, id, 0, { ...payload, snapshotHash: 'stale' })),
    { status: 409 },
  );
  await assert.rejects(
    ctx.db.transaction((tx) => saveSubmission(tx, id, 2, payload)),
    { status: 409 },
  );
  await ctx.db.transaction((tx) =>
    saveSubmission(tx, id, 0, { ...payload, writingDrafts: { task1: '  ', task2: '' } }),
  );
  assert.equal(
    (await ctx.db.query('SELECT * FROM placement_jobs WHERE attempt_id=$1', [id])).rowCount,
    0,
  );
});

test('rejectCrossStudent: observation must match both student and assigned teacher of the lesson', async () => {
  const { lesson, observation } = await lessonFixture();
  const another = await lessonFixture();
  const append = (lessonId: string, teacherId: string) =>
    ctx.db.transaction((tx) => appendObservation(tx, lessonId, { ...observation, teacherId }));
  await assert.rejects(append(another.lesson, another.observation.teacherId), { status: 404 });
  await assert.rejects(append(lesson, another.observation.teacherId), { status: 404 });
  await assert.rejects(
    ctx.db.query(
      `INSERT INTO placement_observations(attempt_id,lesson_id,teacher_id,skill,task_version,phase,result,support,revision)
     VALUES ($1,$2,$3,'reading','v1','independent','{}','[]',1)`,
      [observation.attemptId, another.lesson, another.observation.teacherId],
    ),
    { code: '23514' },
  );
  assert.equal(await append(lesson, observation.teacherId), 1);
});

test('the lesson substitute can record observations instead of the original teacher', async () => {
  const { lesson, observation } = await lessonFixture();
  const teacher = await ctx.actor('teacher');
  await ctx.fixtures.query('UPDATE lessons SET substitute_teacher_id=$1 WHERE id=$2', [
    teacher.id,
    lesson,
  ]);
  await assert.rejects(
    ctx.db.transaction((tx) => appendObservation(tx, lesson, observation)),
    { status: 404 },
  );
  assert.equal(
    await ctx.db.transaction((tx) =>
      appendObservation(tx, lesson, { ...observation, teacherId: teacher.id }),
    ),
    1,
  );
});

test('staleRevision: only one concurrent observer wins and later evidence preserves the baseline', async () => {
  const { lesson, observation } = await lessonFixture();
  const append = () => ctx.db.transaction((tx) => appendObservation(tx, lesson, observation));
  const results = await Promise.allSettled([append(), append()]);
  assert.equal(results.filter((r) => r.status === 'fulfilled' && r.value === 1).length, 1);
  assert.ok(results.some((r) => r.status === 'rejected' && r.reason.status === 409));
  const revision = await ctx.db.transaction((tx) =>
    appendObservation(tx, lesson, {
      ...observation,
      phase: 'assisted',
      expectedRevision: 1,
      support: ['time cue'],
    }),
  );
  assert.equal(revision, 2);
  const rows = await ctx.db.query(
    'SELECT revision, phase FROM placement_observations WHERE attempt_id=$1 ORDER BY revision',
    [observation.attemptId],
  );
  assert.deepEqual(rows.rows, [
    { revision: 1, phase: 'independent' },
    { revision: 2, phase: 'assisted' },
  ]);
  await assert.rejects(
    ctx.db.query("UPDATE placement_observations SET result='{}' WHERE attempt_id=$1", [
      observation.attemptId,
    ]),
    { code: '42501' },
  );
});

test('separateRatingSlots: retain A and B per condition, phase and revision, reject replay and duplicate decisions', async () => {
  const student = await ctx.actor('student');
  const id = await openAttempt(student.id);
  const rate = (slot: string, condition: string) =>
    ctx.db.query(
      `INSERT INTO placement_ratings(attempt_id,input_revision,phase,condition_id,rater_slot,model_version,rubric_version,evidence_hash,prediction,priority,reason_vi,latency_ms,status)
     VALUES($1,0,'before',$2,$3,'mock-'||$3,'v1','sample','pass','reading','test',1,'scored')`,
      [id, condition, slot],
    );
  await rate('A', 'solo');
  await rate('B', 'solo');
  await rate('A', 'assisted');
  await assert.rejects(rate('A', 'solo'), { code: '23505' });
  assert.equal(
    (await ctx.db.query('SELECT * FROM placement_ratings WHERE attempt_id=$1', [id])).rowCount,
    3,
  );
  const decide = () =>
    ctx.db.query(
      "INSERT INTO placement_decisions(attempt_id,evidence_version,status,skill_profile,recommendation) VALUES($1,0,'provisional','{}','{}')",
      [id],
    );
  await decide();
  await assert.rejects(decide(), { code: '23505' });
});

test('one lesson cannot mix evidence across two attempts for the same student', async () => {
  const { student, observation, lesson } = await lessonFixture('bank');
  await ctx.db.transaction((tx) =>
    saveSubmission(tx, observation.attemptId, 0, submission(student.id)),
  );
  await ctx.db.transaction((tx) =>
    appendObservation(tx, lesson, { ...observation, expectedRevision: 1 }),
  );
  const next = await openAttempt(student.id);
  await assert.rejects(
    ctx.db.transaction((tx) => appendObservation(tx, lesson, { ...observation, attemptId: next })),
    { status: 409 },
  );
  await assert.rejects(
    ctx.db.query(
      `INSERT INTO placement_observations(attempt_id,lesson_id,teacher_id,skill,task_version,phase,result,support,revision)
     VALUES ($1,$2,$3,'reading','v1','independent','{}','[]',1)`,
      [next, lesson, observation.teacherId],
    ),
    { code: '23P01' },
  );
});

test('a new lesson cannot attach to a superseded online attempt', async () => {
  const { student, observation, lesson } = await lessonFixture('bank');
  await ctx.db.transaction((tx) =>
    saveSubmission(tx, observation.attemptId, 0, submission(student.id)),
  );
  const next = await openAttempt(student.id);
  await ctx.fixtures.query('INSERT INTO first_conversation_sessions(student_id) VALUES($1)', [
    student.id,
  ]);
  await ctx.fixtures.query(
    'INSERT INTO first_conversation_assessments(student_id,active_attempt_id) VALUES($1,$2)',
    [student.id, next],
  );
  await assert.rejects(
    ctx.db.transaction((tx) =>
      appendObservation(tx, lesson, { ...observation, expectedRevision: 1 }),
    ),
    { status: 409 },
  );
  assert.equal(
    await ctx.db.transaction((tx) =>
      appendObservation(tx, lesson, { ...observation, attemptId: next }),
    ),
    1,
  );
});

test('corrections must keep the lesson, skill, phase and task, with one successor per observation', async () => {
  const { observation, lesson } = await lessonFixture();
  await ctx.db.transaction((tx) => appendObservation(tx, lesson, observation));
  const {
    rows: [first],
  } = await ctx.db.query<{ id: string }>(
    'SELECT id FROM placement_observations WHERE attempt_id=$1',
    [observation.attemptId],
  );
  assert.ok(first);
  const correction = { ...observation, replacesId: first.id, expectedRevision: 1 };
  for (const changes of [
    { skill: 'speaking' },
    { phase: 'transfer' },
    { taskVersion: 'different' },
  ] as const) {
    await assert.rejects(
      ctx.db.transaction((tx) => appendObservation(tx, lesson, { ...correction, ...changes })),
      { status: 409 },
    );
  }
  const otherLesson = randomUUID(),
    slot = randomUUID();
  await ctx.fixtures.query(
    "INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,'2026-12-09T09:00:00Z','2026-12-09T10:00:00Z')",
    [slot, observation.teacherId],
  );
  await ctx.fixtures.query(
    "INSERT INTO lessons(id,enrollment_id,availability_id,starts_at) SELECT $1,enrollment_id,$2,'2026-12-09T09:00:00Z' FROM lessons WHERE id=$3",
    [otherLesson, slot, lesson],
  );
  await assert.rejects(
    ctx.db.transaction((tx) => appendObservation(tx, otherLesson, correction)),
    { status: 409 },
  );
  assert.equal(await ctx.db.transaction((tx) => appendObservation(tx, lesson, correction)), 2);
  await assert.rejects(
    ctx.db.transaction((tx) =>
      appendObservation(tx, lesson, { ...correction, expectedRevision: 2 }),
    ),
    { status: 409 },
  );
});

test('review can confirm the current evidence once and late changes cannot overwrite it', async () => {
  const { lesson, observation } = await lessonFixture();
  const id = observation.attemptId;
  const propose = (version: number) =>
    ctx.db.query(
      `INSERT INTO placement_decisions(attempt_id,evidence_version,status,skill_profile,recommendation)
     VALUES($1,$2,'review_required','{}','{}')`,
      [id, version],
    );
  const confirm = (version: number) =>
    ctx.db.query(
      `UPDATE placement_decisions SET status='confirmed', reviewer_id=$2, reviewed_at=now()
     WHERE attempt_id=$1 AND evidence_version=$3`,
      [id, observation.teacherId, version],
    );
  await propose(0);
  await ctx.db.transaction((tx) => appendObservation(tx, lesson, observation));
  await propose(1);
  assert.equal((await confirm(1)).rowCount, 1);
  await assert.rejects(confirm(0), { code: '23514' });
  await assert.rejects(
    ctx.db.query(
      "UPDATE placement_decisions SET recommendation='{}' WHERE attempt_id=$1 AND evidence_version=1",
      [id],
    ),
    { code: '23514' },
  );
});
