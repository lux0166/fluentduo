import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { expectedAnswersForAiExam } from '../../apps/api/src/modules/first-conversation/ai-assessment.policy';
import type { AiExamSnapshotV2 } from '../../apps/api/src/modules/first-conversation/ai-assessment.types';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';
import { PlacementJobsService } from '../../apps/api/src/modules/first-conversation/placement-jobs.service';
import { testApp, objectBody } from '../helpers/test-app';

let ctx: Awaited<ReturnType<typeof testApp>>;
before(async () => {
  ctx = await testApp(process.env, {
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'fixture',
    AI_PROVIDER: 'deterministic_fixture',
    R2_STORAGE_MODE: 'disabled',
    PLACEMENT_PILOT_ENABLED: 'true',
    PLACEMENT_WORKER_ENABLED: 'false',
  });
});
after(async () => ctx?.close());

async function fixture(trial = false) {
  const student = await ctx.actor('student');
  ctx.config.env.PLACEMENT_STUDENT_IDS.push(student.id);
  const teacher = await ctx.actor('teacher');
  const tutor = await ctx.client(teacher);
  const learner = await ctx.client(student);
  async function enroll(kind: 'trial' | 'upgrade' | 'standard', mentor = teacher) {
    const course = randomUUID(),
      enrollment = randomUUID();
    await ctx.fixtures.query(
      "INSERT INTO courses(id,code,title,package_units,price_vnd) VALUES($1,$2,'Placement',4,1200000)",
      [course, 'PL-' + course.slice(0, 8)],
    );
    await ctx.fixtures.query(
      `INSERT INTO enrollments(id,student_id,mentor_id,course_id,course_title_snapshot,package_units_snapshot,agreed_price_vnd)
 VALUES($1,$2,$3,$4,'Placement',4,1200000)`,
      [enrollment, student.id, mentor.id, course],
    );
    await ctx.fixtures.query(
      `INSERT INTO enrollment_requests(id,student_id,mentor_id,course_id,request_kind,status,enrollment_id,approved_at,reviewed_by)
 VALUES($1,$2,$3,$4,$5,'approved',$6,now(),$3)`,
      [randomUUID(), student.id, mentor.id, course, kind, enrollment],
    );
    return async (day: number) => {
      const id = randomUUID(),
        availability = randomUUID(),
        date = new Date(Date.UTC(2026, 9, day, 9));
      await ctx.fixtures.query(
        `INSERT INTO teacher_availabilities(id,teacher_id,starts_at,ends_at) VALUES($1,$2,$3,$3::timestamptz+interval '1 hour')`,
        [availability, mentor.id, date],
      );
      await ctx.fixtures.query(
        'INSERT INTO lessons(id,enrollment_id,availability_id,starts_at) VALUES($1,$2,$3,$4)',
        [id, enrollment, availability, date],
      );
      return id;
    };
  }
  const book = await enroll(trial ? 'trial' : 'standard');
  const id = await book(12);
  const get = (client = tutor, lesson = id) => client.request('GET', path(lesson) + 'verification');
  const post = (body: unknown, client = tutor, key = randomUUID()) =>
    client.request('POST', path(id) + 'observations', body, { 'Idempotency-Key': key });
  const decide = (
    attempt_id: string,
    evidence_version: number,
    action = 'confirm',
    client = tutor,
    key = randomUUID(),
  ) =>
    client.request(
      'POST',
      path(id) + 'decision',
      { attempt_id, evidence_version, action, rationale: 'private teacher rationale' },
      { 'Idempotency-Key': key },
    );
  return { student, teacher, tutor, learner, book, id, enroll, get, post, decide };
}
const path = (lesson: string) => '/api/v1/lessons/' + lesson + '/placement-';
const reading = { day: 'Thursday', time: '2:30 PM', room: 'B', preparation: 'progress report' };
const speaking = { day: 'Friday', time: '10:00', room: 'C', preparation: 'budget' };
function observation(
  attempt_id: string | null,
  expected_revision: number,
  skill = 'reading',
  phase = 'independent',
) {
  return {
    attempt_id,
    expected_revision,
    skill,
    phase,
    task_version: skill + (phase === 'transfer' ? '-transfer' : '') + '-v1',
    fields: skill === 'reading' ? reading : speaking,
    support: phase === 'assisted' ? ['repeat the time'] : [],
  };
}
function ok(result: { status: number; body: unknown }) {
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return objectBody(result.body);
}

test('trialOrFirstPaid excludes cancelled lessons and both kinds of absence', async () => {
  const f = await fixture();
  const second = await f.book(13);
  assert.equal(ok(await f.get()).context, 'first_paid');
  assert.equal((await f.get(f.tutor, second)).status, 404);
  for (const status of ['no_show', 'teacher_no_show']) {
    await ctx.fixtures.query('UPDATE lessons SET status=$2,ended_at=now() WHERE id=$1', [
      f.id,
      status,
    ]);
    assert.equal((await f.get()).status, 404);
    assert.equal((await f.post(observation(null, 0))).status, 404);
    assert.equal(ok(await f.get(f.tutor, second)).context, 'first_paid');
  }
  await ctx.fixtures.query(
    "UPDATE lessons SET status='cancelled',ended_at=null,cancelled_at=now(),cancellation_policy='refundable',cancellation_reason='rescheduled' WHERE id=$1",
    [f.id],
  );
  assert.equal((await f.get()).status, 404);
  assert.equal(ok(await f.get(f.tutor, second)).context, 'first_paid');
});

test('otherTeacherDenied, learnerCannotWrite and replay checks current substitute', async () => {
  const f = await fixture();
  const sub = await ctx.actor('teacher');
  const other = await ctx.client(sub);
  const key = randomUUID(),
    body = observation(null, 0);
  assert.equal((await f.get(other)).status, 404);
  assert.equal((await f.get(await ctx.client(await ctx.actor('student')))).status, 404);
  assert.equal((await f.post(body, other)).status, 404);
  assert.equal((await f.post(body, f.learner)).status, 403);
  assert.equal((await f.post({ ...body, teacher_id: sub.id })).status, 422);
  assert.equal((await f.post({ ...body, task_version: 'speaking-v1' })).status, 422);
  assert.equal((await f.post({ ...body, support: ['hint'] })).status, 422);
  const first = ok(await f.post(body, f.tutor, key));
  assert.deepEqual(ok(await f.post(body, f.tutor, key)), first);
  assert.equal((await f.decide(String(first.attempt_id), 1, 'confirm', f.learner)).status, 403);
  await ctx.fixtures.query('UPDATE lessons SET substitute_teacher_id=$2 WHERE id=$1', [
    f.id,
    sub.id,
  ]);
  assert.equal((await f.post(body, f.tutor, key)).status, 404);
  assert.equal((await f.get()).status, 404);
  assert.equal(ok(await f.get(other)).revision, 1);
  assert.deepEqual(ok(await f.get(other)).observations, []);
  ok(await f.post(observation(String(first.attempt_id), 1, 'speaking'), other));
});

test('withoutOnlineAttempt requires extra evidence, request_more and staleReview409, trial upgrade preserves provenance', async () => {
  const f = await fixture(true);
  const initial = ok(await f.get());
  assert.equal(initial.context, 'trial');
  assert.equal(initial.attempt_id, null);
  assert.equal(initial.status, 'provisional');
  assert.equal((await f.post(observation(null, 0, 'reading', 'assisted'))).status, 409);
  const first = ok(await f.post(observation(null, 0)));
  const id = String(first.attempt_id);
  assert.equal((await f.decide(id, 1)).status, 409);
  ok(await f.post(observation(id, 1, 'speaking')));
  assert.equal((await f.decide(id, 1)).status, 409);
  assert.equal((await f.decide(id, 2)).status, 409);
  assert.equal(ok(await f.decide(id, 2, 'request_more')).status, 'review_required');
  assert.equal((await f.decide(id, 2)).status, 409);
  for (const [i, skill] of ['reading', 'speaking'].entries())
    ok(await f.post(observation(id, 2 + i, skill, 'transfer')));
  const key = randomUUID();
  const final = ok(await f.decide(id, 4, 'confirm', f.tutor, key));
  assert.equal(final.status, 'confirmed');
  assert.deepEqual(ok(await f.decide(id, 4, 'confirm', f.tutor, key)), final);
  assert.equal((await f.post(observation(id, 4, 'reading', 'assisted'))).status, 409);
  const shared = ok(await f.get(f.learner));
  assert.deepEqual(Object.keys(shared).sort(), ['skill_profile', 'status']);
  assert.doesNotMatch(JSON.stringify(shared), /private teacher|budget|Thursday|fields|support/);
  await ctx.fixtures.query("UPDATE lessons SET status='completed',ended_at=now() WHERE id=$1", [
    f.id,
  ]);
  const next = await ctx.actor('teacher');
  const paid = await (await f.enroll('upgrade', next))(16);
  const upgraded = ok(await f.get(await ctx.client(next), paid));
  assert.equal(upgraded.attempt_id, id);
  assert.deepEqual(upgraded.skill_profile, shared.skill_profile);
  assert.deepEqual(upgraded.observations, []);
  assert.equal((await f.get(f.tutor, paid)).status, 404);
  assert.equal(
    (
      await ctx.db.query('SELECT lesson_id FROM placement_observations WHERE attempt_id=$1', [id])
    ).rows.every((r) => r.lesson_id === f.id),
    true,
  );
});

test('technical failure is missing evidence, corrections append and never silently replace a baseline', async () => {
  const f = await fixture();
  const first = ok(await f.post({ ...observation(null, 0), technical_issue: true, fields: {} }));
  assert.equal(objectBody(first.result).completed, null);
  const id = String(first.attempt_id);
  assert.equal((await f.post(observation(id, 1, 'reading', 'assisted'))).status, 409);
  const replacement = { ...observation(id, 1), replaces_id: first.id };
  const results = await Promise.all([f.post(replacement), f.post(replacement)]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  assert.equal((await f.post(observation(id, 2))).status, 409);
  assert.equal((await f.post({ ...replacement, expected_revision: 2 })).status, 409);
  assert.equal(ok(await f.get()).revision, 2);
});

test('twoSkillsOnly and supportDoesNotReplaceBaseline distinguish two perfect online attempts', async () => {
  const profiles = [];
  for (const strong of [true, false]) {
    const f = await fixture();
    await ctx.fixtures.query(
      "INSERT INTO first_conversation_sessions(student_id,step,assessment_mode) VALUES($1,'portrait','ai_unique')",
      [f.student.id],
    );
    const service = ctx.app.get(FirstConversationAssessmentService);
    await service.update(f.student, { action: 'start', mode: 'ai_unique' }, randomUUID());
    const initial = await service.get(f.student);
    assert.ok(initial.session && initial.attempt_id);
    const snapshot = (
      await ctx.fixtures.query<{ ai_exam_snapshot: AiExamSnapshotV2 }>(
        'SELECT ai_exam_snapshot FROM first_conversation_assessments WHERE student_id=$1',
        [f.student.id],
      )
    ).rows[0]?.ai_exam_snapshot;
    assert.ok(snapshot);
    await service.update(
      f.student,
      {
        action: 'submit_ai_assessment',
        version: initial.session.version,
        responses: expectedAnswersForAiExam(snapshot, f.student.id),
        writing_drafts: { task1: '', task2: '' },
      },
      randomUUID(),
    );
    const id = initial.attempt_id;
    assert.equal(ok(await f.get()).attempt_id, id);
    assert.equal(ok(await f.get()).online, undefined);
    ok(await f.post(observation(id, 1)));
    assert.equal((await f.decide(id, 2)).status, 409);
    ok(
      await f.post({
        ...observation(id, 2, 'speaking'),
        fields: strong ? speaking : { ...speaking, time: '12:00' },
      }),
    );
    const online = objectBody(ok(await f.get()).online);
    assert.equal(online.correct, 30);
    assert.equal(online.total, 30);
    ok(await f.post(observation(id, 3, 'speaking', 'assisted')));
    assert.deepEqual(ok(await f.get(f.learner)), { status: 'provisional' });
    const decision = ok(await f.decide(id, 4));
    const profile = objectBody(decision.skill_profile);
    assert.deepEqual(Object.keys(profile).sort(), ['reading', 'speaking']);
    const oral = objectBody(profile.speaking);
    assert.equal(objectBody(oral.independent).completed, strong);
    assert.equal(objectBody(oral.assisted).completed, true);
    profiles.push(profile);
    if (strong) {
      await ctx.fixtures.query(
        "UPDATE lessons SET status='teacher_no_show',ended_at=now() WHERE id=$1",
        [f.id],
      );
      const next = await f.book(14);
      const fresh = ok(await f.get(f.tutor, next));
      assert.deepEqual(fresh.skill_profile, {});
      assert.equal(fresh.status, 'provisional');
      ok(
        await f.tutor.request('POST', path(next) + 'observations', observation(id, 4), {
          'Idempotency-Key': randomUUID(),
        }),
      );
      assert.equal(
        (
          await ctx.db.query(
            "SELECT 1 FROM placement_decisions WHERE attempt_id=$1 AND status='confirmed' AND evidence_version=4",
            [id],
          )
        ).rowCount,
        1,
      );
    }
  }
  assert.notDeepEqual(profiles[0], profiles[1]);
});

test('late writing for the frozen submission can finish without changing the verified profile or preview', async () => {
  const f = await fixture();
  await ctx.fixtures.query(
    "INSERT INTO first_conversation_sessions(student_id,step,assessment_mode) VALUES($1,'portrait','ai_unique')",
    [f.student.id],
  );
  const service = ctx.app.get(FirstConversationAssessmentService);
  await service.update(f.student, { action: 'start', mode: 'ai_unique' }, randomUUID());
  const initial = await service.get(f.student);
  assert.ok(initial.session && initial.attempt_id);
  const id = initial.attempt_id;
  assert.equal((await f.post(observation(id, 0))).status, 409);
  await service.update(
    f.student,
    {
      action: 'submit_ai_assessment',
      version: initial.session.version,
      responses: Object.fromEntries(
        Array.from({ length: 30 }, (_, i) => ['q' + (i + 1), 'b' as const]),
      ),
      writing_drafts: {
        task1:
          'Dear manager, please review this list of changes and confirm our next available meeting time tomorrow morning.',
        task2: '',
      },
    },
    randomUUID(),
  );
  const jobs = ctx.app.get(PlacementJobsService);
  ctx.config.env.PLACEMENT_WORKER_ENABLED = true;
  ctx.config.env.AI_ENABLED = true;
  try {
    await jobs.schedule(id);
    assert.ok(await jobs.runNext('rate_reading_before', id));
    assert.ok(await jobs.runNext('rate_reading_before', id));
    ok(await f.post(observation(id, 1)));
    assert.equal(ok(await f.get()).online, undefined);
    ok(await f.post(observation(id, 2, 'speaking')));
    const view = ok(await f.get());
    const ratings = objectBody(view.online).reading_ratings;
    assert.ok(Array.isArray(ratings) && ratings.length === 2);
    assert.ok(objectBody(ratings[0]).reason_vi);
    ok(await f.decide(id, 3));
    const shared = ok(await f.get(f.learner));
    assert.ok(await jobs.runNext('grade_writing', id));
    assert.equal((await service.get(f.student)).grading_state, 'scored');
    assert.deepEqual(ok(await f.get(f.learner)), shared);
    assert.equal(await jobs.claimJob('stage1_preview', id), null);
  } finally {
    ctx.config.env.PLACEMENT_WORKER_ENABLED = false;
    ctx.config.env.AI_ENABLED = false;
  }
});

test('a substitute can repeat a failed microphone check without changing the original teacher record', async () => {
  const f = await fixture();
  const first = ok(
    await f.post({ ...observation(null, 0, 'speaking'), technical_issue: true, fields: {} }),
  );
  const id = String(first.attempt_id);
  const sub = await ctx.actor('teacher');
  const other = await ctx.client(sub);
  await ctx.fixtures.query('UPDATE lessons SET substitute_teacher_id=$2 WHERE id=$1', [
    f.id,
    sub.id,
  ]);
  assert.equal(
    (await f.post({ ...observation(id, 1, 'speaking'), replaces_id: first.id }, other)).status,
    409,
  );
  ok(await f.post(observation(id, 1, 'speaking'), other));
  assert.equal((await f.post(observation(id, 2, 'speaking'), other)).status, 409);
  assert.deepEqual(
    (
      await ctx.db.query(
        'SELECT teacher_id,replaces_id FROM placement_observations WHERE attempt_id=$1 ORDER BY revision',
        [id],
      )
    ).rows,
    [
      { teacher_id: f.teacher.id, replaces_id: null },
      { teacher_id: sub.id, replaces_id: null },
    ],
  );
});

test('a valid attempt cannot be confirmed using another student or an invalidated observation', async () => {
  const f = await fixture();
  const other = await fixture();
  const id = String(ok(await f.post(observation(null, 0))).attempt_id);
  assert.equal((await other.post(observation(id, 1, 'speaking'))).status, 409);
  assert.equal((await other.decide(id, 1, 'request_more')).status, 409);
  ok(await f.decide(id, 1, 'request_more'));
  await ctx.fixtures.query("UPDATE lessons SET status='no_show',ended_at=now() WHERE id=$1", [
    f.id,
  ]);
  const replacement = await f.book(15);
  const fresh = ok(await f.get(f.tutor, replacement));
  assert.deepEqual(fresh.skill_profile, {});
  assert.deepEqual(fresh.observations, []);
  assert.equal(fresh.status, 'provisional');
  ok(
    await f.tutor.request('POST', path(replacement) + 'observations', observation(id, 1), {
      'Idempotency-Key': randomUUID(),
    }),
  );
});

test('an incomplete trial stays readable without leaking later paid evidence to its teacher', async () => {
  const f = await fixture(true);
  const id = String(ok(await f.post(observation(null, 0))).attempt_id);
  await ctx.fixtures.query("UPDATE lessons SET status='completed',ended_at=now() WHERE id=$1", [
    f.id,
  ]);
  const next = await ctx.actor('teacher');
  const paid = await (await f.enroll('upgrade', next))(17);
  const client = await ctx.client(next);
  const paidPost = (action: string, body: unknown) =>
    client.request('POST', path(paid) + action, body, { 'Idempotency-Key': randomUUID() });
  assert.equal(ok(await f.get(client, paid)).attempt_id, id);
  assert.equal(
    (
      await paidPost('decision', {
        attempt_id: id,
        evidence_version: 1,
        action: 'request_more',
        rationale: 'no paid evidence yet',
      })
    ).status,
    409,
  );
  ok(await paidPost('observations', observation(id, 1, 'speaking')));
  assert.deepEqual(Object.keys(objectBody(ok(await f.get()).skill_profile)), ['reading']);
  assert.equal((await f.post(observation(id, 2, 'reading', 'transfer'))).status, 409);
  ok(await paidPost('observations', observation(id, 2, 'reading', 'transfer')));
  ok(await paidPost('observations', observation(id, 3, 'speaking', 'transfer')));
  ok(
    await paidPost('decision', {
      attempt_id: id,
      evidence_version: 4,
      action: 'confirm',
      rationale: 'verified after upgrade',
    }),
  );
  const history = ok(await f.get());
  assert.equal(history.status, 'provisional');
  assert.deepEqual(Object.keys(objectBody(history.skill_profile)), ['reading']);
  assert.deepEqual(ok(await f.get(f.learner)), { status: 'provisional' });
  assert.equal(ok(await f.get(f.learner, paid)).status, 'confirmed');
});

test('a newer online attempt takes precedence on an upgrade and preserves the old trial', async () => {
  const f = await fixture(true);
  const id = String(ok(await f.post(observation(null, 0))).attempt_id);
  ok(await f.post(observation(id, 1, 'speaking')));
  ok(await f.post(observation(id, 2, 'reading', 'transfer')));
  ok(await f.post(observation(id, 3, 'speaking', 'transfer')));
  ok(await f.decide(id, 4));
  await ctx.fixtures.query("UPDATE lessons SET status='completed',ended_at=now() WHERE id=$1", [
    f.id,
  ]);
  await ctx.fixtures.query(
    "INSERT INTO first_conversation_sessions(student_id,step,assessment_mode) VALUES($1,'portrait','ai_unique')",
    [f.student.id],
  );
  const service = ctx.app.get(FirstConversationAssessmentService);
  await service.update(f.student, { action: 'start', mode: 'ai_unique' }, randomUUID());
  const initial = await service.get(f.student);
  assert.ok(initial.attempt_id);
  const paid = await (await f.enroll('upgrade'))(17);
  const current = ok(await f.get(f.tutor, paid));
  assert.equal(current.attempt_id, initial.attempt_id);
  assert.equal(current.status, 'provisional');
  assert.equal(ok(await f.get()).status, 'confirmed');
});
test('request_more needs new usable evidence even when both baselines already exist', async () => {
  const f = await fixture();
  const id = String(ok(await f.post(observation(null, 0))).attempt_id);
  ok(await f.post(observation(id, 1, 'speaking')));
  ok(await f.post(observation(id, 2, 'reading', 'transfer')));
  ok(await f.post(observation(id, 3, 'speaking', 'transfer')));
  ok(await f.decide(id, 4, 'request_more'));
  ok(
    await f.post({
      ...observation(id, 4, 'speaking', 'assisted'),
      technical_issue: true,
      fields: {},
    }),
  );
  assert.equal((await f.decide(id, 5)).status, 409);
  ok(await f.post(observation(id, 5, 'speaking', 'assisted')));
  const competing = await Promise.all([f.decide(id, 6), f.decide(id, 6)]);
  assert.deepEqual(competing.map((r) => r.status).sort(), [200, 409]);
});

test('pilot disabled leaves verification inaccessible', async () => {
  const f = await fixture();
  ctx.config.env.PLACEMENT_PILOT_ENABLED = false;
  try {
    assert.equal((await f.get()).status, 404);
    assert.equal((await f.post(observation(null, 0))).status, 404);
  } finally {
    ctx.config.env.PLACEMENT_PILOT_ENABLED = true;
  }
});
test('challenge is scoped to invited learners, requires unseen tasks and rejects substituted versions', async () => {
  const f = await fixture();
  const other = await fixture();
  ctx.config.env.PLACEMENT_CHALLENGE_STUDENT_IDS = [f.student.id];
  const read = ok(await f.post(observation(null, 0)));
  const id = String(read.attempt_id);
  const saved = ok(await f.post(observation(id, 1, 'speaking')));
  assert.equal(saved.revision, 2);
  const view = ok(await f.get());
  const versions = (v: Record<string, unknown>) =>
    (v.tasks as { phase: string; task_version: string }[])
      .filter((x) => x.phase === 'transfer')
      .map((x) => x.task_version);
  assert.deepEqual(versions(view), ['reading-transfer-v2', 'speaking-transfer-v2']);
  assert.equal((await f.post(observation(id, 2, 'reading', 'transfer'))).status, 422);
  const submit = {
    ...observation(id, 2, 'reading', 'transfer'),
    task_version: 'reading-transfer-v2',
    fields: { day: 'Thursday', time: '10:30' },
  };
  const wrong = ok(await f.post(submit));
  assert.equal(objectBody(wrong.result).completed, false);
  assert.equal((await f.decide(id, 3)).status, 409);
  const right = ok(
    await f.post({
      ...observation(id, 3, 'speaking', 'transfer'),
      task_version: 'speaking-transfer-v2',
      fields: { day: 'this Tuesday', time: '15:45' },
    }),
  );
  assert.equal(objectBody(right.result).completed, true);
  ctx.config.env.PLACEMENT_CHALLENGE_STUDENT_IDS = [];
  const correction = {
    ...submit,
    expected_revision: 4,
    replaces_id: wrong.id,
    fields: { day: 'Friday', time: '16:00' },
  };
  assert.equal((await f.post({ ...correction, task_version: 'reading-transfer-v1' })).status, 422);
  assert.equal(objectBody(ok(await f.post(correction)).result).completed, true);
  assert.equal(ok(await f.decide(id, 5)).status, 'confirmed');
  ctx.config.env.PLACEMENT_CHALLENGE_STUDENT_IDS = [f.student.id];
  ok(await other.post(observation(null, 0)));
  assert.deepEqual(versions(ok(await other.get())), ['reading-transfer-v1']);
});

test('dual review is consent bound, blind until observed, versioned and private after publication', async () => {
  const f = await fixture();
  await ctx.fixtures.query(
    "INSERT INTO first_conversation_sessions(student_id,step,assessment_mode) VALUES($1,'portrait','ai_unique')",
    [f.student.id],
  );
  const service = ctx.app.get(FirstConversationAssessmentService);
  await service.update(f.student, { action: 'start', mode: 'ai_unique' }, randomUUID());
  const initial = await service.get(f.student);
  assert.ok(initial.session && initial.attempt_id);
  const id = initial.attempt_id;
  assert.equal((await f.post(observation(id, 0))).status, 409);
  await service.update(
    f.student,
    {
      action: 'submit_ai_assessment',
      version: initial.session.version,
      responses: Object.fromEntries(
        Array.from({ length: 30 }, (_, i) => ['q' + (i + 1), 'b' as const]),
      ),
      writing_drafts: {
        task1:
          'Dear manager, please review this list of changes and confirm our next available meeting time tomorrow morning.',
        task2: '',
      },
    },
    randomUUID(),
  );

  const enrollment = (
    await ctx.fixtures.query('SELECT enrollment_id FROM lessons WHERE id=$1', [f.id])
  ).rows[0].enrollment_id;
  const key = 'c'.repeat(64);
  const result = {
    key,
    rubric: 'office-dual-v2',
    gap: null,
    maxCriterionGap: null,
    missingSources: null,
    models: [
      { model: 'A', writing: null },
      { model: 'B', writing: null },
    ],
  };
  ctx.config.env.PLACEMENT_DUAL_WRITING_ENABLED = true;
  try {
    await ctx.fixtures.query(
      'INSERT INTO ai_consents(enrollment_id,student_id,allowed,version,updated_by) VALUES($1,$2,true,1,$2)',
      [enrollment, f.student.id],
    );
    await ctx.fixtures.query(
      'INSERT INTO placement_writing_comparisons(attempt_id,enrollment_id,consent_version,result,recorded_at) VALUES($1,$2,1,$3,now())',
      [id, enrollment, JSON.stringify(result)],
    );
    assert.equal(ok(await f.get()).comparison, undefined);
    ok(await f.post(observation(id, 1)));
    const listening = ok(
      await f.post({
        ...observation(id, 2, 'listening'),
        fields: { day: 'Thứ tư', time: '11:00', room: 'B', preparation: 'hóa đơn' },
      }),
    );
    assert.equal(objectBody(listening.result).correct, 4);
    assert.equal(ok(await f.get()).comparison, undefined);
    ok(await f.post(observation(id, 3, 'speaking')));
    assert.equal(objectBody(ok(await f.get()).comparison).key, key);
    assert.equal(ok(await f.get(f.learner)).comparison, undefined);
    assert.equal((await f.decide(id, 4)).status, 409);
    const decide = (action: string, hash = key) =>
      f.tutor.request(
        'POST',
        path(f.id) + 'decision',
        {
          attempt_id: id,
          evidence_version: 4,
          action: 'confirm',
          rationale: 'Confirm after observing the independent tasks.',
          writing_review: { key: hash, action },
        },
        { 'Idempotency-Key': randomUUID() },
      );
    assert.equal((await decide('recheck', 'b'.repeat(64))).status, 409);
    assert.equal((await decide('accept')).status, 409);
    ok(await decide('recheck'));
    assert.equal(ok(await f.get()).writing_action, 'recheck');
    const shared = ok(await f.get(f.learner));
    assert.equal(shared.comparison, undefined);
    assert.equal(shared.writing_action, undefined);
    assert.equal(shared.status, 'confirmed');
    await ctx.fixtures.query(
      'UPDATE ai_consents SET version=version+1,allowed=false WHERE enrollment_id=$1',
      [enrollment],
    );
    assert.equal(ok(await f.get()).comparison, undefined);
  } finally {
    ctx.config.env.PLACEMENT_DUAL_WRITING_ENABLED = false;
  }
});
