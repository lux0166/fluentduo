import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { z } from 'zod';
import { learningPathFixture } from '../helpers/learning-path-fixture';
import { objectBody, valueId, valueVersion } from '../helpers/test-app';
import {
  improvementOutput,
  improvementPage,
  reassessmentCandidates,
} from '../../apps/api/src/modules/learning/improvement/improvement.contract';

type Fixture = Awaited<ReturnType<typeof learningPathFixture>>;
type Cycle = z.infer<typeof improvementOutput>;
const key = () => ({ 'Idempotency-Key': randomUUID() });
const rootPath = (f: Fixture) => `/api/v1/enrollments/${f.enrollmentId}/improvement-cycles`;
const cyclePath = (cycle: Cycle) => `/api/v1/improvement-cycles/${cycle.id}`;
const future = (f: Fixture) => new Date(f.ctx.clock.now().getTime() + 86400000).toISOString();
function ok(response: { status: number; body: unknown }) {
  assert.ok(response.status >= 200 && response.status < 300, JSON.stringify(response));
}
async function getCycle(f: Fixture, cycle: Cycle, client = f.m) {
  const response = await client.request('GET', cyclePath(cycle));
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return improvementOutput.parse(response.body);
}
async function start(f: Fixture, outcome: 'needs_practice' | 'with_support' = 'needs_practice') {
  const baseline = await f.assessment(outcome);
  const input = {
    baseline_observation_id: baseline.observationId,
    practice_content_id: f.guided,
    due_at: future(f),
    reason: 'Work on the observed gap before a new independent task',
  };
  const headers = key();
  const response = await f.m.request('POST', rootPath(f), input, headers);
  ok(response);
  return { cycle: improvementOutput.parse(response.body), baseline, input, headers };
}
async function content(
  f: Fixture,
  prompt = `Choose how to describe the completed internship ${randomUUID()}`,
  level: 'independent' | 'guided' = 'independent',
) {
  const created = await f.m.request('POST', '/api/v1/learning-content', {
    competency_code: f.code,
    title: 'Independent follow-up task',
    prompt,
    options: ['I completed the internship', 'I completing the internship'],
    correct_index: 0,
    explanation: 'Private answer explanation never belongs to learner responses',
    support_level: level,
    estimated_minutes: 5,
  });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const id = valueId(created.body);
  const published = await f.m.request(
    'POST',
    `/api/v1/learning-content/${id}/publications`,
    { version: 1 },
    key(),
  );
  assert.equal(published.status, 200, JSON.stringify(published.body));
  return id;
}
async function reviewAssignment(f: Fixture, assignmentId: string, score = 60) {
  f.ctx.clock.instant = new Date(f.ctx.clock.now().getTime() + 1000);
  const submitted = await f.s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
    version: 0,
    answer_text: 'I completed a project during the internship.',
  });
  assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
  const id = valueId(submitted.body);
  const reviewed = await f.m.request('POST', `/api/v1/submissions/${id}/reviews`, {
    version: valueVersion(submitted.body),
    score,
    feedback: 'Evidence checked against the criterion',
  });
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body));
  return { id, version: valueVersion(reviewed.body) };
}
function task(cycle: Cycle, phase: 'practice' | 'reassessment') {
  const found = cycle.tasks.find((item) => item.phase === phase);
  assert.ok(found, `Missing ${phase} task`);
  return found;
}
async function prepareReassessment(f: Fixture, cycle: Cycle, selected?: string) {
  const practice = await reviewAssignment(f, task(cycle, 'practice').assignment_id);
  const contentId = selected ?? (await content(f));
  const response = await f.m.request(
    'POST',
    `${cyclePath(cycle)}/reassessments`,
    {
      version: cycle.version,
      content_id: contentId,
      due_at: future(f),
    },
    key(),
  );
  ok(response);
  return { cycle: improvementOutput.parse(response.body), practice };
}
async function observeSubmission(
  f: Fixture,
  source: { id: string; version: number },
  outcome: 'needs_practice' | 'with_support' | 'independent',
  supersedesId?: string,
) {
  f.ctx.clock.instant = new Date(f.ctx.clock.now().getTime() + 1000);
  const response = await f.m.request(
    'POST',
    `/api/v1/enrollments/${f.enrollmentId}/criterion-observations`,
    {
      criterion_id: f.p.criterionId,
      source_kind: 'submission',
      source_id: source.id,
      source_version: source.version,
      outcome,
      reason: 'Observed performance for the same criterion',
      ...(supersedesId ? { supersedes_id: supersedesId } : {}),
    },
  );
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return valueId(response.body);
}
async function counts(f: Fixture) {
  const result = await f.ctx.fixtures.query<{
    assignments: number;
    cycles: number;
    tasks: number;
    closures: number;
  }>(
    `SELECT
    (SELECT count(*)::int FROM assignments WHERE enrollment_id=$1) AS assignments,
    (SELECT count(*)::int FROM learning_improvement_cycles x JOIN criterion_observations o ON o.id=x.baseline_observation_id JOIN learning_criteria c ON c.id=o.criterion_id WHERE c.plan_id=$2) AS cycles,
    (SELECT count(*)::int FROM learning_improvement_tasks t JOIN learning_improvement_cycles x ON x.id=t.cycle_id JOIN criterion_observations o ON o.id=x.baseline_observation_id JOIN learning_criteria c ON c.id=o.criterion_id WHERE c.plan_id=$2) AS tasks,
    (SELECT count(*)::int FROM learning_improvement_closures z JOIN learning_improvement_cycles x ON x.id=z.cycle_id JOIN criterion_observations o ON o.id=x.baseline_observation_id JOIN learning_criteria c ON c.id=o.criterion_id WHERE c.plan_id=$2) AS closures`,
    [f.enrollmentId, f.p.id],
  );
  return result.rows[0];
}

test('improvement cycle closes the before-practice-new-task-after workflow without automatically achieving the goal', async () => {
  const f = await learningPathFixture();
  try {
    const opened = await start(f);
    assert.equal(opened.cycle.status, 'practicing');
    assert.equal(opened.cycle.baseline.id, opened.baseline.observationId);
    assert.equal(opened.cycle.tasks.length, 1);
    assert.equal(opened.cycle.closure, null);
    const replay = await f.m.request('POST', rootPath(f), opened.input, opened.headers);
    ok(replay);
    assert.deepEqual(replay.body, opened.cycle);
    const independent = await content(f);
    const premature = await f.m.request(
      'POST',
      `${cyclePath(opened.cycle)}/reassessments`,
      {
        version: opened.cycle.version,
        content_id: independent,
        due_at: future(f),
      },
      key(),
    );
    assert.equal(premature.status, 409);
    const { cycle: reassessing } = await prepareReassessment(f, opened.cycle, independent);
    assert.equal(reassessing.status, 'reassessing');
    assert.equal(reassessing.version, opened.cycle.version + 1);
    const afterSource = await reviewAssignment(
      f,
      task(reassessing, 'reassessment').assignment_id,
      80,
    );
    const afterObservation = await observeSubmission(f, afterSource, 'independent');
    const closeInput = {
      version: reassessing.version,
      after_observation_id: afterObservation,
      result: 'improved',
      reason: 'The new task shows independent use after guided practice',
    };
    const closeKey = key();
    const closedResponse = await f.m.request(
      'POST',
      `${cyclePath(reassessing)}/conclusions`,
      closeInput,
      closeKey,
    );
    ok(closedResponse);
    const closed = improvementOutput.parse(closedResponse.body);
    assert.equal(closed.status, 'concluded');
    assert.ok(closed.closure);
    assert.equal(closed.closure?.result, 'improved');
    assert.equal(closed.closure.after?.id, afterObservation);
    assert.ok(closed.closure.after);
    assert.equal(closed.closure.after.valid, true);
    assert.deepEqual(closed.stale_reasons, []);
    const closeReplay = await f.m.request(
      'POST',
      `${cyclePath(reassessing)}/conclusions`,
      closeInput,
      closeKey,
    );
    assert.deepEqual(closeReplay.body, closedResponse.body);
    const read = await getCycle(f, closed, f.s);
    assert.deepEqual(read, closed);
    assert.equal((await getCycle(f, closed, f.a)).id, closed.id);
    const page = await f.s.request('GET', rootPath(f));
    assert.equal(page.status, 200);
    assert.equal(improvementPage.parse(page.body).items[0]?.id, closed.id);
    assert.ok(!JSON.stringify(page.body).includes('correct_index'));
    assert.ok(!JSON.stringify(page.body).includes('Private answer explanation'));
    const workspace = await f.s.request(
      'GET',
      `/api/v1/enrollments/${f.enrollmentId}/learning-workspace`,
    );
    assert.equal(workspace.status, 200);
    const criteria = z
      .object({ criteria: z.array(z.object({ id: z.uuid(), achieved: z.boolean() })) })
      .parse(workspace.body).criteria;
    assert.equal(criteria.find((item) => item.id === f.p.criterionId)?.achieved, false);
    const history = await f.m.request(
      'GET',
      `/api/v1/enrollments/${f.enrollmentId}/learning-history?limit=100`,
    );
    assert.equal(history.status, 200);
    const events = z
      .object({
        items: z.array(
          z.object({
            action: z.string(),
            safe_metadata: z.object({ cycle_id: z.uuid().optional() }),
          }),
        ),
      })
      .parse(history.body).items;
    for (const action of [
      'learning_plan.improvement_started',
      'learning_plan.reassessment_released',
      'learning_plan.improvement_concluded',
    ]) {
      assert.ok(
        events.some(
          (event) => event.action === action && event.safe_metadata.cycle_id === closed.id,
        ),
      );
    }
  } finally {
    await f.ctx.close();
  }
});

test('cycle mutations require current mentor and idempotency; replays do not preserve a former mentor permission', async () => {
  const f = await learningPathFixture();
  try {
    const baseline = await f.assessment('needs_practice');
    const input = {
      baseline_observation_id: baseline.observationId,
      practice_content_id: f.guided,
      due_at: future(f),
      reason: 'Mentor reviewed gap',
    };
    assert.equal((await f.m.request('POST', rootPath(f), input)).status, 422);
    for (const client of [f.s, f.a, f.o, f.b]) {
      assert.ok(
        [403, 404].includes((await client.request('POST', rootPath(f), input, key())).status),
      );
    }
    const headers = key();
    const created = await f.m.request('POST', rootPath(f), input, headers);
    ok(created);
    const cycle = improvementOutput.parse(created.body);
    for (const client of [f.o, f.b])
      assert.equal((await client.request('GET', cyclePath(cycle))).status, 404);
    for (const client of [f.s, f.a]) {
      assert.ok(
        [403, 404].includes(
          (await client.request('GET', `${cyclePath(cycle)}/reassessment-candidates`)).status,
        ),
      );
      assert.ok(
        [403, 404].includes(
          (
            await client.request(
              'POST',
              `${cyclePath(cycle)}/cancellations`,
              { version: cycle.version, reason: 'Not a mentor' },
              key(),
            )
          ).status,
        ),
      );
    }
    assert.equal(
      (await f.m.request('POST', rootPath(f), { ...input, reason: 'Different body' }, headers))
        .status,
      409,
    );
    assert.equal(
      (
        await f.m.request(
          'POST',
          `${cyclePath(cycle)}/cancellations`,
          { version: cycle.version + 1, reason: 'Stale version' },
          key(),
        )
      ).status,
      409,
    );
    await f.ctx.fixtures.query('UPDATE enrollments SET mentor_id=$2 WHERE id=$1', [
      f.enrollmentId,
      f.other.id,
    ]);
    assert.equal((await f.m.request('POST', rootPath(f), input, headers)).status, 404);
    assert.equal((await f.m.request('GET', cyclePath(cycle))).status, 404);
    const cancelled = await f.o.request(
      'POST',
      `${cyclePath(cycle)}/cancellations`,
      { version: cycle.version, reason: 'Current mentor takes over' },
      key(),
    );
    ok(cancelled);
    assert.equal(improvementOutput.parse(cancelled.body).status, 'cancelled');
  } finally {
    await f.ctx.close();
  }
});

test('reassessment rejects previously assigned content, normalized clones and manual-task exposure without orphan writes', async () => {
  const f = await learningPathFixture();
  try {
    const { cycle } = await start(f);
    await reviewAssignment(f, task(cycle, 'practice').assignment_id);
    const clone = await content(f, '  Ｃｈｏｏｓｅ\n THE correct past tense  ');
    const manualPrompt = `Choose the completed task ${randomUUID()}`;
    const manualContent = await content(f, manualPrompt);
    const manual = await f.m.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'Previously assigned manually',
      instructions: `Read this question: ${manualPrompt}\nThen explain your answer.`,
      due_at: future(f),
    });
    assert.equal(manual.status, 201);
    const unseen = await content(f);
    const candidateResponse = await f.m.request(
      'GET',
      `${cyclePath(cycle)}/reassessment-candidates?limit=1`,
    );
    assert.equal(candidateResponse.status, 200, JSON.stringify(candidateResponse.body));
    const candidates = reassessmentCandidates.parse(candidateResponse.body);
    assert.deepEqual(
      candidates.items.map((item) => item.id),
      [unseen],
    );
    assert.equal(candidates.next_cursor, null);
    assert.ok(!JSON.stringify(candidateResponse.body).includes('correct_index'));
    const before = await counts(f);
    for (const contentId of [f.independent, clone, manualContent]) {
      const response = await f.m.request(
        'POST',
        `${cyclePath(cycle)}/reassessments`,
        { version: cycle.version, content_id: contentId, due_at: future(f) },
        key(),
      );
      assert.equal(response.status, 409, JSON.stringify(response.body));
      assert.deepEqual(await counts(f), before);
    }
    const released = await f.m.request(
      'POST',
      `${cyclePath(cycle)}/reassessments`,
      { version: cycle.version, content_id: unseen, due_at: future(f) },
      key(),
    );
    ok(released);
    assert.equal(task(improvementOutput.parse(released.body), 'reassessment').content_id, unseen);
  } finally {
    await f.ctx.close();
  }
});

test('stale baseline and practice sources block progression while cancellation keeps the historical cycle', async () => {
  const f = await learningPathFixture();
  try {
    const { cycle, baseline } = await start(f);
    const practice = await reviewAssignment(f, task(cycle, 'practice').assignment_id);
    const independent = await content(f);
    const superseding = await f.m.request(
      'POST',
      `/api/v1/enrollments/${f.enrollmentId}/criterion-observations`,
      {
        criterion_id: f.p.criterionId,
        source_kind: 'assessment',
        source_id: baseline.id,
        source_version: 2,
        outcome: 'with_support',
        reason: 'Correct the original observation',
        supersedes_id: baseline.observationId,
      },
    );
    assert.equal(superseding.status, 201);
    const stale = await getCycle(f, cycle, f.s);
    assert.equal(stale.baseline.valid, false);
    assert.ok(stale.stale_reasons.includes('baseline_changed'));
    const before = await counts(f);
    assert.equal(
      (
        await f.m.request(
          'POST',
          `${cyclePath(cycle)}/reassessments`,
          { version: cycle.version, content_id: independent, due_at: future(f) },
          key(),
        )
      ).status,
      409,
    );
    assert.deepEqual(await counts(f), before);
    const reReviewed = await f.m.request('POST', `/api/v1/submissions/${practice.id}/reviews`, {
      version: practice.version,
      score: 55,
      feedback: 'A later review is distinct evidence',
    });
    assert.equal(reReviewed.status, 200);
    const cancel = await f.m.request(
      'POST',
      `${cyclePath(cycle)}/cancellations`,
      { version: cycle.version, reason: 'Reopen on corrected baseline' },
      key(),
    );
    ok(cancel);
    const cancelled = improvementOutput.parse(cancel.body);
    assert.ok(cancelled.closure);
    assert.equal(cancelled.closure?.result, 'cancelled');
    assert.equal(cancelled.closure.after, null);
    assert.equal((await getCycle(f, cancelled)).baseline.id, baseline.observationId);
    const history = await f.m.request(
      'GET',
      `/api/v1/enrollments/${f.enrollmentId}/learning-history?limit=100`,
    );
    assert.equal(history.status, 200);
    assert.ok(JSON.stringify(history.body).includes('learning_plan.improvement_cancelled'));
  } finally {
    await f.ctx.close();
  }
});

test('conclusion checks the actual reassessment source and qualitative result; later review marks a preserved conclusion stale', async () => {
  const f = await learningPathFixture();
  try {
    const opened = await start(f, 'with_support');
    const { cycle, practice } = await prepareReassessment(f, opened.cycle);
    const otherObservation = await observeSubmission(f, practice, 'independent');
    const input = {
      version: cycle.version,
      after_observation_id: otherObservation,
      result: 'improved',
      reason: 'Mentor conclusion',
    };
    assert.equal(
      (await f.m.request('POST', `${cyclePath(cycle)}/conclusions`, input, key())).status,
      409,
    );
    const after = await reviewAssignment(f, task(cycle, 'reassessment').assignment_id, 60);
    const sameOutcome = await observeSubmission(f, after, 'with_support');
    assert.equal(
      (
        await f.m.request(
          'POST',
          `${cyclePath(cycle)}/conclusions`,
          { ...input, after_observation_id: sameOutcome },
          key(),
        )
      ).status,
      422,
    );
    const closedResponse = await f.m.request(
      'POST',
      `${cyclePath(cycle)}/conclusions`,
      {
        ...input,
        after_observation_id: sameOutcome,
        result: 'not_improved',
        reason: 'Still needs the same level of support',
      },
      key(),
    );
    ok(closedResponse);
    const closed = improvementOutput.parse(closedResponse.body);
    assert.equal(closed.closure?.result, 'not_improved');
    assert.equal(
      (
        await f.m.request(
          'POST',
          `${cyclePath(closed)}/cancellations`,
          { version: closed.version, reason: 'Cannot replace a conclusion' },
          key(),
        )
      ).status,
      409,
    );
    const updated = await f.m.request('POST', `/api/v1/submissions/${after.id}/reviews`, {
      version: after.version,
      score: 70,
      feedback: 'Revised review',
    });
    assert.equal(updated.status, 200);
    const stale = await getCycle(f, closed, f.s);
    assert.equal(stale.status, 'concluded');
    assert.equal(stale.closure?.after?.valid, false);
    assert.equal(stale.closure?.after?.source_version, after.version);
    assert.ok(stale.stale_reasons.includes('reassessment_changed'));
  } finally {
    await f.ctx.close();
  }
});

test('concurrent starts and releases serialize to one active cycle and one reassessment; idempotent release replays once', async () => {
  const f = await learningPathFixture();
  try {
    const baseline = await f.assessment('needs_practice');
    const input = {
      baseline_observation_id: baseline.observationId,
      practice_content_id: f.guided,
      due_at: future(f),
      reason: 'One active intervention',
    };
    const starts = await Promise.all([
      f.m.request('POST', rootPath(f), input, key()),
      f.m.request('POST', rootPath(f), input, key()),
    ]);
    assert.equal(
      starts.filter((response) => response.status >= 200 && response.status < 300).length,
      1,
    );
    assert.equal(starts.filter((response) => response.status === 409).length, 1);
    const successful = starts.find((response) => response.status >= 200 && response.status < 300);
    assert.ok(successful);
    const cycle = improvementOutput.parse(successful.body);
    assert.deepEqual(await counts(f), { assignments: 1, cycles: 1, tasks: 1, closures: 0 });
    await reviewAssignment(f, task(cycle, 'practice').assignment_id);
    const independent = await content(f);
    const releaseInput = { version: cycle.version, content_id: independent, due_at: future(f) };
    const headers = key();
    const releases = await Promise.all([
      f.m.request('POST', `${cyclePath(cycle)}/reassessments`, releaseInput, headers),
      f.m.request('POST', `${cyclePath(cycle)}/reassessments`, releaseInput, headers),
    ]);
    releases.forEach(ok);
    assert.deepEqual(releases[0]?.body, releases[1]?.body);
    assert.deepEqual(await counts(f), { assignments: 2, cycles: 1, tasks: 2, closures: 0 });
    assert.equal(
      (
        await f.m.request(
          'POST',
          `${cyclePath(cycle)}/reassessments`,
          {
            ...releaseInput,
            due_at: new Date(f.ctx.clock.now().getTime() + 172800000).toISOString(),
          },
          headers,
        )
      ).status,
      409,
    );
  } finally {
    await f.ctx.close();
  }
});

test('database guards reject mismatched task context and preserve immutable cycle evidence', async () => {
  const f = await learningPathFixture();
  try {
    const { cycle } = await start(f);
    const unrelated = await f.m.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentB,
      title: 'Another enrollment',
      instructions: 'Different task',
      due_at: future(f),
    });
    assert.equal(unrelated.status, 201);
    await assert.rejects(
      f.ctx.fixtures.query(
        'INSERT INTO learning_improvement_tasks(cycle_id,phase,assignment_id,content_id,practice_version) VALUES($1,$2,$3,$4,$5)',
        [cycle.id, 'reassessment', valueId(unrelated.body), f.independent, 2],
      ),
      (error: unknown) =>
        error instanceof Error && error.message.includes('Improvement task context mismatch'),
    );
    await assert.rejects(
      f.ctx.fixtures.query(
        'UPDATE learning_improvement_tasks SET content_id=$2 WHERE cycle_id=$1',
        [cycle.id, f.independent],
      ),
    );
    await assert.rejects(
      f.ctx.fixtures.query('DELETE FROM learning_improvement_cycles WHERE id=$1', [cycle.id]),
    );
    await assert.rejects(
      f.ctx.fixtures.query('UPDATE learning_improvement_cycles SET reason=$2 WHERE id=$1', [
        cycle.id,
        'Rewrite the original rationale',
      ]),
    );
    const cancelled = await f.m.request(
      'POST',
      `${cyclePath(cycle)}/cancellations`,
      { version: cycle.version, reason: 'Preserve closure' },
      key(),
    );
    ok(cancelled);
    await assert.rejects(
      f.ctx.fixtures.query('UPDATE learning_improvement_closures SET reason=$2 WHERE cycle_id=$1', [
        cycle.id,
        'Rewrite history',
      ]),
    );
    await assert.rejects(
      f.ctx.fixtures.query('DELETE FROM learning_improvement_closures WHERE cycle_id=$1', [
        cycle.id,
      ]),
    );
    assert.equal(objectBody(cancelled.body).status, 'cancelled');
  } finally {
    await f.ctx.close();
  }
});

test('unseen reassessment scope includes other enrollments of the same learner and candidates paginate without answer keys', async () => {
  const f = await learningPathFixture();
  try {
    const { cycle } = await start(f);
    await reviewAssignment(f, task(cycle, 'practice').assignment_id);
    const course = await f.a.request('POST', '/api/v1/courses', {
      code: randomUUID(),
      title: 'Second course for the same learner',
      package_units: 4,
      price_vnd: 400000,
    });
    assert.equal(course.status, 201);
    const enrollment = await f.a.request('POST', '/api/v1/enrollments', {
      student_id: f.student.id,
      mentor_id: f.mentor.id,
      course_id: valueId(course.body),
    });
    assert.equal(enrollment.status, 201);
    const prompt = `New internship task ${randomUUID()}`;
    const reused = await content(f, prompt);
    const exposure = await f.m.request('POST', '/api/v1/assignments', {
      enrollment_id: valueId(enrollment.body),
      title: 'Already assigned in the other course',
      instructions: prompt,
      due_at: future(f),
    });
    assert.equal(exposure.status, 201);
    const novelIds = [await content(f), await content(f)];
    const first = await f.m.request('GET', `${cyclePath(cycle)}/reassessment-candidates?limit=1`);
    assert.equal(first.status, 200);
    const pageOne = reassessmentCandidates.parse(first.body);
    assert.equal(pageOne.items.length, 1);
    assert.ok(pageOne.next_cursor);
    const second = await f.m.request(
      'GET',
      `${cyclePath(cycle)}/reassessment-candidates?limit=1&cursor=${encodeURIComponent(pageOne.next_cursor)}`,
    );
    assert.equal(second.status, 200, JSON.stringify(second.body));
    const pageTwo = reassessmentCandidates.parse(second.body);
    assert.equal(pageTwo.next_cursor, null);
    assert.deepEqual(
      new Set([...pageOne.items, ...pageTwo.items].map((item) => item.id)),
      new Set(novelIds),
    );
    assert.ok(!JSON.stringify([first.body, second.body]).includes('correct_index'));
    const before = await counts(f);
    assert.equal(
      (
        await f.m.request(
          'POST',
          `${cyclePath(cycle)}/reassessments`,
          {
            version: cycle.version,
            content_id: reused,
            due_at: future(f),
          },
          key(),
        )
      ).status,
      409,
    );
    assert.deepEqual(await counts(f), before);
  } finally {
    await f.ctx.close();
  }
});

test('a changed practice review invalidates the release evidence even when the new reassessment observation is valid', async () => {
  const f = await learningPathFixture();
  try {
    const { cycle: opened } = await start(f);
    const { cycle, practice } = await prepareReassessment(f, opened);
    const after = await reviewAssignment(f, task(cycle, 'reassessment').assignment_id, 80);
    const observation = await observeSubmission(f, after, 'independent');
    const review = await f.m.request('POST', `/api/v1/submissions/${practice.id}/reviews`, {
      version: practice.version,
      score: 20,
      feedback: 'Revised practice evidence requires a new mentor decision',
    });
    assert.equal(review.status, 200);
    const stale = await getCycle(f, cycle, f.s);
    assert.ok(stale.stale_reasons.includes('practice_changed'));
    const before = await counts(f);
    assert.equal(
      (
        await f.m.request(
          'POST',
          `${cyclePath(cycle)}/conclusions`,
          {
            version: cycle.version,
            after_observation_id: observation,
            result: 'improved',
            reason: 'Cannot use the stale release context',
          },
          key(),
        )
      ).status,
      409,
    );
    assert.deepEqual(await counts(f), before);
    const cancelled = await f.m.request(
      'POST',
      `${cyclePath(cycle)}/cancellations`,
      {
        version: cycle.version,
        reason: 'Practice evidence changed after release',
      },
      key(),
    );
    ok(cancelled);
    assert.equal(improvementOutput.parse(cancelled.body).status, 'cancelled');
  } finally {
    await f.ctx.close();
  }
});

test('manual assignment locks enrollment before waiting for learner exposure so cycle locking cannot invert the foreign-key order', async () => {
  const f = await learningPathFixture();
  const barrier = await f.ctx.fixtures.connect();
  let pending: ReturnType<typeof f.m.request> | undefined;
  try {
    await barrier.query('BEGIN');
    const owner = await barrier.query<{ pid: number }>('SELECT pg_backend_pid() AS pid');
    const ownerPid = owner.rows[0]?.pid;
    assert.ok(ownerPid);
    await barrier.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      `learning-content-exposure:${f.student.id}`,
    ]);
    pending = f.m.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      title: 'Manual assignment lock-order regression',
      instructions: 'Explain one completed project',
      due_at: future(f),
    });
    let waiting = false;
    for (let attempt = 0; attempt < 60; attempt++) {
      const wait = await f.ctx.fixtures.query(
        `SELECT waiting.pid FROM pg_locks waiting
        JOIN pg_locks held ON held.pid=$1 AND held.granted AND held.locktype='advisory'
          AND held.database IS NOT DISTINCT FROM waiting.database
          AND held.classid=waiting.classid AND held.objid=waiting.objid AND held.objsubid=waiting.objsubid
        WHERE waiting.locktype='advisory' AND NOT waiting.granted`,
        [ownerPid],
      );
      if (wait.rowCount) {
        waiting = true;
        break;
      }
      await delay(50);
    }
    assert.equal(waiting, true, 'Manual assignment must reach the learner exposure barrier');
    await assert.rejects(
      f.ctx.fixtures.query('SELECT id FROM enrollments WHERE id=$1 FOR KEY SHARE NOWAIT', [
        f.enrollmentId,
      ]),
      (error: unknown) =>
        typeof error === 'object' && error !== null && 'code' in error && error.code === '55P03',
      'The manual issuer must already hold enrollment FOR UPDATE before waiting on exposure',
    );
    await barrier.query('COMMIT');
    const response = await pending;
    assert.equal(response.status, 201, JSON.stringify(response.body));
  } finally {
    await barrier.query('ROLLBACK');
    barrier.release();
    if (pending) await pending;
    await f.ctx.close();
  }
});

test('learner exposure locking preserves assignment permission for a lesson teacher who is not the current mentor', async () => {
  const f = await learningPathFixture();
  try {
    const payment = await f.a.request(
      'POST',
      '/api/v1/payment-records',
      {
        enrollment_id: f.enrollmentId,
        amount_vnd: 1200000,
        credit_units: 12,
        method: 'bank_transfer',
        reference: randomUUID(),
      },
      key(),
    );
    assert.equal(payment.status, 201, JSON.stringify(payment.body));
    const confirmed = await f.a.request(
      'POST',
      `/api/v1/payment-records/${valueId(payment.body)}/confirmations`,
      {
        version: valueVersion(payment.body),
        reason: 'Verified lesson-teacher permission fixture payment',
      },
      key(),
    );
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    const starts = new Date(
      Math.ceil((f.ctx.clock.now().getTime() + 14400000) / 1800000) * 1800000,
    );
    const available = await f.o.request('POST', '/api/v1/teacher-availabilities', {
      teacher_id: f.other.id,
      starts_at: starts.toISOString(),
      ends_at: new Date(starts.getTime() + 3600000).toISOString(),
    });
    assert.equal(available.status, 201, JSON.stringify(available.body));
    const booked = await f.s.request(
      'POST',
      '/api/v1/lessons',
      {
        enrollment_id: f.enrollmentId,
        availability_id: valueId(available.body),
        starts_at: starts.toISOString(),
      },
      key(),
    );
    assert.equal(booked.status, 201, JSON.stringify(booked.body));
    assert.equal((await f.o.request('GET', `/api/v1/enrollments/${f.enrollmentId}`)).status, 404);
    const assigned = await f.o.request('POST', '/api/v1/assignments', {
      enrollment_id: f.enrollmentId,
      lesson_id: valueId(booked.body),
      title: 'Follow-up from my own lesson',
      instructions: 'Reflect on our lesson',
      due_at: future(f),
    });
    assert.equal(assigned.status, 201, JSON.stringify(assigned.body));
    assert.equal(objectBody(assigned.body).teacher_id, f.other.id);
    assert.equal(
      (await f.s.request('GET', `/api/v1/assignments/${valueId(assigned.body)}`)).status,
      200,
    );
  } finally {
    await f.ctx.close();
  }
});

test('a cycle on a retired plan preserves its original evidence and assignment but only permits cancellation', async () => {
  const f = await learningPathFixture();
  try {
    const { cycle } = await start(f);
    const practiceTask = task(cycle, 'practice');
    const oldAssignment = await f.s.request(
      'GET',
      `/api/v1/assignments/${practiceTask.assignment_id}`,
    );
    assert.equal(oldAssignment.status, 200);
    const workspace = await f.m.request(
      'GET',
      `/api/v1/enrollments/${f.enrollmentId}/learning-workspace`,
    );
    assert.equal(workspace.status, 200);
    const current = z
      .object({ plan: z.object({ id: z.uuid(), version: z.number() }) })
      .parse(workspace.body).plan;
    const draft = await f.m.request(
      'POST',
      `/api/v1/enrollments/${f.enrollmentId}/learning-plans`,
      {
        base_plan_id: current.id,
        base_version: current.version,
        goal: 'A new revision with its own criterion identity',
        items: [{ skill: 'speaking', objective: 'Explain another completed project' }],
      },
    );
    assert.equal(draft.status, 201, JSON.stringify(draft.body));
    const newPlanId = valueId(draft.body);
    const criteria = await f.m.request('PUT', `/api/v1/learning-plans/${newPlanId}/criteria`, {
      version: valueVersion(draft.body),
      criteria: [
        {
          competency_code: f.code,
          skill: 'speaking',
          label: 'New revision of the project criterion',
        },
      ],
    });
    assert.equal(criteria.status, 200, JSON.stringify(criteria.body));
    const newCriterion = z
      .object({ criteria: z.array(z.object({ id: z.uuid() })) })
      .parse(criteria.body).criteria[0];
    assert.ok(newCriterion);
    assert.notEqual(newCriterion.id, cycle.criterion_id);
    const published = await f.m.request(
      'POST',
      `/api/v1/learning-plans/${newPlanId}/publications`,
      {
        version: valueVersion(criteria.body),
      },
      key(),
    );
    assert.equal(published.status, 200, JSON.stringify(published.body));
    const retired = await getCycle(f, cycle, f.s);
    assert.equal(retired.plan_id, f.p.id);
    assert.equal(retired.criterion_id, f.p.criterionId);
    assert.equal(retired.baseline.valid, true);
    assert.deepEqual(retired.stale_reasons, ['plan_not_current']);
    const independent = await content(f);
    assert.equal(
      (
        await f.m.request(
          'POST',
          `${cyclePath(cycle)}/reassessments`,
          {
            version: cycle.version,
            content_id: independent,
            due_at: future(f),
          },
          key(),
        )
      ).status,
      409,
    );
    assert.equal(
      (
        await f.m.request(
          'POST',
          `${cyclePath(cycle)}/conclusions`,
          {
            version: cycle.version,
            after_observation_id: cycle.baseline.id,
            result: 'improved',
            reason: 'Cannot conclude an intervention on a retired plan',
          },
          key(),
        )
      ).status,
      409,
    );
    const cancelledResponse = await f.m.request(
      'POST',
      `${cyclePath(cycle)}/cancellations`,
      {
        version: cycle.version,
        reason: 'The current plan revision supersedes this intervention',
      },
      key(),
    );
    assert.equal(cancelledResponse.status, 201, JSON.stringify(cancelledResponse.body));
    const cancelled = improvementOutput.parse(cancelledResponse.body);
    assert.equal(cancelled.status, 'cancelled');
    assert.equal(cancelled.plan_id, f.p.id);
    assert.equal(cancelled.criterion_id, f.p.criterionId);
    assert.equal(cancelled.tasks[0]?.assignment_id, practiceTask.assignment_id);
    const preservedAssignment = await f.s.request(
      'GET',
      `/api/v1/assignments/${practiceTask.assignment_id}`,
    );
    assert.equal(preservedAssignment.status, 200);
    assert.deepEqual(preservedAssignment.body, oldAssignment.body);
    const submitted = await f.s.request(
      'PUT',
      `/api/v1/assignments/${practiceTask.assignment_id}/submission`,
      {
        version: 0,
        answer_text: 'My existing assignment remains submittable before its original deadline.',
      },
    );
    assert.equal(submitted.status, 201, JSON.stringify(submitted.body));
    const visible = await getCycle(f, cancelled, f.s);
    assert.equal(visible.tasks[0]?.submission_id, valueId(submitted.body));
    assert.equal(visible.plan_id, f.p.id);
    assert.notEqual(visible.plan_id, newPlanId);
  } finally {
    await f.ctx.close();
  }
});

test('a late audit failure rolls back cycle tasks assignments and the idempotency claim so the same intent can retry', async () => {
  const f = await learningPathFixture();
  const removeFailureProbe = async () => {
    await f.ctx.fixtures.query(
      'DROP TRIGGER IF EXISTS test_improvement_started_failure ON audit_events',
    );
    await f.ctx.fixtures.query('DROP FUNCTION IF EXISTS test_improvement_started_failure()');
  };
  try {
    const baseline = await f.assessment('needs_practice');
    const input = {
      baseline_observation_id: baseline.observationId,
      practice_content_id: f.guided,
      due_at: future(f),
      reason: 'All intervention writes must commit together',
    };
    const headers = key();
    const before = await counts(f);
    const auditCount = async () =>
      (
        await f.ctx.fixtures.query<{ total: number }>(
          'SELECT count(*)::int AS total FROM audit_events WHERE actor_id=ANY($1::uuid[])',
          [[f.mentor.id, f.student.id]],
        )
      ).rows[0]?.total;
    const beforeAudit = await auditCount();
    const claimCount = async () =>
      (
        await f.ctx.fixtures.query<{ total: number }>(
          'SELECT count(*)::int AS total FROM idempotency_records WHERE actor_id=$1 AND key=$2',
          [f.mentor.id, headers['Idempotency-Key']],
        )
      ).rows[0]?.total;
    assert.equal(await claimCount(), 0);
    await f.ctx.fixtures
      .query(`CREATE FUNCTION test_improvement_started_failure() RETURNS TRIGGER LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.action='learning_plan.improvement_started' THEN
          RAISE EXCEPTION 'Improvement test late audit failure' USING ERRCODE='P0001';
        END IF;
        RETURN NEW;
      END $$`);
    await f.ctx.fixtures
      .query(`CREATE TRIGGER test_improvement_started_failure BEFORE INSERT ON audit_events
      FOR EACH ROW EXECUTE FUNCTION test_improvement_started_failure()`);
    const failed = await f.m.request('POST', rootPath(f), input, headers);
    assert.equal(failed.status, 500, JSON.stringify(failed.body));
    assert.match(failed.headers.get('content-type') ?? '', /^application\/problem\+json/);
    const problem = z
      .object({
        code: z.literal('INTERNAL_ERROR'),
        status: z.literal(500),
        trace_id: z.string().min(1),
      })
      .parse(failed.body);
    assert.equal(problem.trace_id, failed.headers.get('x-trace-id'));
    const serialized = JSON.stringify(failed.body);
    for (const privateDetail of [
      'Improvement test late audit failure',
      'P0001',
      'test_improvement_started_failure',
      'audit_events',
      'stack',
    ]) {
      assert.ok(
        !serialized.includes(privateDetail),
        `Public error must not expose ${privateDetail}`,
      );
    }
    assert.deepEqual(await counts(f), before);
    assert.equal(await auditCount(), beforeAudit);
    assert.equal(await claimCount(), 0);
    await removeFailureProbe();
    const retried = await f.m.request('POST', rootPath(f), input, headers);
    assert.equal(retried.status, 201, JSON.stringify(retried.body));
    const cycle = improvementOutput.parse(retried.body);
    assert.equal(cycle.status, 'practicing');
    assert.deepEqual(await counts(f), { assignments: 1, cycles: 1, tasks: 1, closures: 0 });
    assert.equal(await claimCount(), 1);
    const replay = await f.m.request('POST', rootPath(f), input, headers);
    assert.equal(replay.status, 201);
    assert.deepEqual(replay.body, retried.body);
    assert.deepEqual(await counts(f), { assignments: 1, cycles: 1, tasks: 1, closures: 0 });
  } finally {
    try {
      await removeFailureProbe();
    } finally {
      await f.ctx.close();
    }
  }
});
