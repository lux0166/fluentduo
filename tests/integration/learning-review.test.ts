import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { z } from 'zod';
import { learningPathFixture } from '../helpers/learning-path-fixture';
import { valueId, valueVersion } from '../helpers/test-app';
import { learningReviewOutput } from '../../apps/api/src/modules/learning/presentation/learning-review.contract';

const key = () => ({ 'Idempotency-Key': randomUUID() });
type Fixture = Awaited<ReturnType<typeof learningPathFixture>>;
async function review(f: Fixture, client = f.s, enrollmentId = f.enrollmentId) {
  const response = await client.request(
    'GET',
    `/api/v1/enrollments/${enrollmentId}/learning-review`,
  );
  assert.equal(response.status, 200, JSON.stringify(response.body));
  return learningReviewOutput.parse(response.body);
}
async function createAssignment(f: Fixture, title: string, dueInMilliseconds = 3600000) {
  const response = await f.m.request('POST', '/api/v1/assignments', {
    enrollment_id: f.enrollmentId,
    title,
    instructions: 'Explain a past project',
    due_at: new Date(f.ctx.clock.now().getTime() + dueInMilliseconds).toISOString(),
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return valueId(response.body);
}
async function reviewedSource(f: Fixture, title: string) {
  const assignmentId = await createAssignment(f, title);
  const submitted = await f.s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
    version: 0,
    answer_text: 'I builded a project',
  });
  assert.equal(submitted.status, 201);
  const sourceId = valueId(submitted.body);
  const reviewed = await f.m.request('POST', `/api/v1/submissions/${sourceId}/reviews`, {
    version: 1,
    score: 50,
    feedback: 'Use the past form built',
  });
  assert.equal(reviewed.status, 200);
  return { id: sourceId, version: valueVersion(reviewed.body) };
}
async function errorCard(f: Fixture, source: { id: string; version: number }, contentId: string) {
  const response = await f.m.request(
    'POST',
    `/api/v1/enrollments/${f.enrollmentId}/learning-errors`,
    {
      source_kind: 'submission',
      source_id: source.id,
      source_version: source.version,
      competency_code: f.code,
      excerpt: 'builded',
      correction: 'built',
      content_id: contentId,
    },
    key(),
  );
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return z.object({ id: z.uuid(), item_id: z.uuid() }).parse(response.body);
}

test('learning review uses only the current published plan, preserves missing scores, scopes reads and writes nothing', async () => {
  const f = await learningPathFixture();
  try {
    const first = await review(f);
    assert.equal(first.plan?.id, f.p.id);
    assert.equal(first.as_of, f.ctx.clock.now().toISOString());
    assert.equal(first.progress.baseline, null);
    assert.equal(first.progress.latest, null);
    assert.equal(first.progress.comparison_available, false);
    assert.ok(
      first.progress.skills.every(
        (skill) => skill.baseline === null && skill.latest === null && skill.delta === null,
      ),
    );
    assert.deepEqual(first.criteria_summary, {
      total: 1,
      not_observed: 1,
      needs_practice: 0,
      with_support: 0,
      independent: 0,
      confirmed: 0,
      ready_for_review: 0,
      stale: 0,
    });
    assert.deepEqual(
      first.attention.map((item) => item.code),
      ['assessment_baseline_missing'],
    );
    assert.equal(first.stages?.summary.completion_percent, 0);
    const oldProgress = await f.s.request('GET', `/api/v1/enrollments/${f.enrollmentId}/progress`);
    assert.equal(oldProgress.status, 200);
    assert.deepEqual(
      first.progress,
      oldProgress.body,
      'Reuse the existing authoritative progress projection',
    );
    const hidden = await f.m.request(
      'POST',
      `/api/v1/enrollments/${f.enrollmentId}/learning-plans`,
      {
        goal: 'Unpublished private goal',
        items: [{ skill: 'writing', objective: 'Draft only' }],
        base_plan_id: f.p.id,
        base_version: first.plan?.version,
      },
    );
    assert.equal(hidden.status, 201);
    assert.equal(
      (await review(f, f.m)).plan?.id,
      f.p.id,
      'Mentor review also summarizes published rather than newest draft',
    );
    assert.equal((await review(f)).plan?.id, f.p.id);
    assert.equal((await review(f, f.a)).plan?.id, f.p.id);
    assert.equal(
      (await f.b.request('GET', `/api/v1/enrollments/${f.enrollmentId}/learning-review`)).status,
      404,
    );
    assert.equal(
      (await f.o.request('GET', `/api/v1/enrollments/${f.enrollmentId}/learning-review`)).status,
      404,
    );
    const count = async () =>
      (
        await f.ctx.fixtures.query(
          `SELECT
      (SELECT count(*)::int FROM audit_events WHERE actor_id=ANY($1::uuid[])) AS audit,
      (SELECT count(*)::int FROM learning_recommendations r JOIN learning_plans p ON p.id=r.base_plan_id WHERE p.enrollment_id=$2) AS recommendations,
      (SELECT count(*)::int FROM practice_attempts a JOIN practice_items i ON i.id=a.item_id JOIN learning_error_details e ON e.id=i.error_id WHERE e.enrollment_id=$2) AS attempts,
      (SELECT count(*)::int FROM practice_reviews r JOIN practice_items i ON i.id=r.item_id JOIN learning_error_details e ON e.id=i.error_id WHERE e.enrollment_id=$2) AS reviews`,
          [[f.student.id, f.mentor.id, f.admin.id], f.enrollmentId],
        )
      ).rows[0];
    const before = await count();
    assert.deepEqual(await review(f), await review(f));
    assert.deepEqual(await count(), before);
    await f.ctx.fixtures.query('UPDATE enrollments SET mentor_id=$2 WHERE id=$1', [
      f.enrollmentId,
      f.other.id,
    ]);
    assert.equal(
      (await f.m.request('GET', `/api/v1/enrollments/${f.enrollmentId}/learning-review`)).status,
      404,
    );
    assert.equal((await review(f, f.o)).plan?.id, f.p.id);
  } finally {
    await f.ctx.close();
  }
});

test('learning review handles legacy enrollments with no plan or assessment as missing rather than low ability', async () => {
  const f = await learningPathFixture();
  try {
    const course = await f.a.request('POST', '/api/v1/courses', {
      code: randomUUID(),
      title: 'No baseline yet',
      package_units: 5,
      price_vnd: 500000,
    });
    const enrollment = await f.a.request('POST', '/api/v1/enrollments', {
      student_id: f.student.id,
      mentor_id: f.mentor.id,
      course_id: valueId(course.body),
    });
    assert.equal(enrollment.status, 201);
    const result = await review(f, f.s, valueId(enrollment.body));
    assert.equal(result.plan, null);
    assert.equal(result.stages, null);
    assert.equal(result.criteria_summary.total, 0);
    assert.deepEqual(result.attention, [
      { code: 'plan_not_published', count: 1, resource_ids: [] },
      { code: 'assessment_baseline_missing', count: 1, resource_ids: [] },
    ]);
  } finally {
    await f.ctx.close();
  }
});

test('learning review explains actual overdue work and valid due cards with bounded samples; completed stages are not mastery', async () => {
  const f = await learningPathFixture();
  try {
    const overdue: string[] = [];
    for (let index = 0; index < 6; index++)
      overdue.push(await createAssignment(f, `Past-due ${index}`, 1000));
    const awaiting: string[] = [];
    for (let index = 0; index < 2; index++) {
      const assignmentId = await createAssignment(f, `Awaiting teacher ${index}`, 1000);
      assert.equal(
        (
          await f.s.request('PUT', `/api/v1/assignments/${assignmentId}/submission`, {
            version: 0,
            answer_text: 'Submitted before the deadline',
          })
        ).status,
        201,
      );
      awaiting.push(assignmentId);
    }
    const source = await reviewedSource(f, 'Valid correction source');
    const valid = await errorCard(f, source, f.guided);
    const archived = await errorCard(f, source, f.guided);
    assert.equal(
      (
        await f.m.request('PATCH', `/api/v1/learning-errors/${archived.id}`, {
          version: 1,
          status: 'archived',
        })
      ).status,
      200,
    );
    const supersededSource = await reviewedSource(f, 'Reassessed source');
    await errorCard(f, supersededSource, f.diagnostic);
    assert.equal(
      (
        await f.m.request('POST', `/api/v1/submissions/${supersededSource.id}/reviews`, {
          version: supersededSource.version,
          score: 60,
          feedback: 'Corrected original review',
        })
      ).status,
      200,
    );
    await errorCard(f, source, f.independent);
    assert.equal(
      (
        await f.m.request(
          'POST',
          `/api/v1/learning-content/${f.independent}/retirements`,
          { version: 2 },
          key(),
        )
      ).status,
      200,
    );
    const initial = await review(f);
    const draft = await f.m.request(
      'POST',
      `/api/v1/enrollments/${f.enrollmentId}/learning-plans`,
      {
        goal: 'A plan with accountable stages',
        base_plan_id: f.p.id,
        base_version: initial.plan?.version,
        items: [
          { skill: 'speaking', objective: 'Overdue stage', target_date: '2020-01-01' },
          { skill: 'speaking', objective: 'Completed stage', target_date: '2020-01-01' },
          { skill: 'writing', objective: 'No target date', target_date: null },
        ],
      },
    );
    assert.equal(draft.status, 201);
    const planId = valueId(draft.body);
    const criteria = await f.m.request('PUT', `/api/v1/learning-plans/${planId}/criteria`, {
      version: 1,
      criteria: [
        { competency_code: f.code, skill: 'speaking', label: 'Demonstrate the goal independently' },
      ],
    });
    assert.equal(criteria.status, 200);
    assert.equal(
      (
        await f.m.request(
          'POST',
          `/api/v1/learning-plans/${planId}/publications`,
          { version: valueVersion(criteria.body) },
          key(),
        )
      ).status,
      200,
    );
    const rows = z
      .object({ items: z.array(z.object({ item_id: z.uuid(), sequence_no: z.number() })) })
      .parse(
        (await f.m.request('GET', `/api/v1/learning-plans/${planId}/stage-progress`)).body,
      ).items;
    const completed = rows.find((row) => row.sequence_no === 2);
    assert.ok(completed);
    assert.equal(
      (
        await f.m.request(
          'PUT',
          `/api/v1/learning-plans/${planId}/stage-progress/${completed.item_id}`,
          { version: 0, status: 'completed', reason: 'The planned lesson activity was completed' },
        )
      ).status,
      200,
    );
    f.ctx.clock.instant = new Date(f.ctx.clock.now().getTime() + 1000);
    const result = await review(f);
    assert.deepEqual(result.workload, {
      overdue_assignments: 6,
      awaiting_review: 2,
      due_reviews: 1,
    });
    assert.equal(result.stages?.summary.overdue, 1);
    assert.equal(result.stages?.summary.completed, 1);
    assert.equal(result.stages?.summary.completion_percent, 33.33);
    assert.equal(result.criteria_summary.confirmed, 0);
    assert.equal(result.criteria_summary.not_observed, 1);
    const overdueAttention = result.attention.find((item) => item.code === 'overdue_assignments');
    assert.equal(overdueAttention?.count, 6);
    assert.deepEqual(overdueAttention?.resource_ids, [...overdue].sort().slice(0, 5));
    assert.deepEqual(
      result.attention.find((item) => item.code === 'awaiting_review')?.resource_ids,
      [...awaiting].sort(),
    );
    assert.deepEqual(result.attention.find((item) => item.code === 'reviews_due')?.resource_ids, [
      valid.item_id,
    ]);
    assert.deepEqual(
      result.attention.map((item) => item.code),
      [
        'assessment_baseline_missing',
        'overdue_assignments',
        'stages_overdue',
        'reviews_due',
        'awaiting_review',
      ],
    );
  } finally {
    await f.ctx.close();
  }
});

test('learning review reuses effective published corrections and invalidates stale criterion confirmations', async () => {
  const f = await learningPathFixture();
  try {
    const baseline = await f.assessment('needs_practice');
    let result = await review(f);
    assert.equal(result.progress.baseline?.id, baseline.id);
    assert.ok(result.attention.some((item) => item.code === 'assessment_comparison_missing'));
    f.ctx.clock.instant = new Date(f.ctx.clock.now().getTime() + 1000);
    const assessment = await f.m.request('POST', '/api/v1/assessments', {
      enrollment_id: f.enrollmentId,
      rubric_version: 'internal-v1',
      comment: 'Reassessment',
      scores: [
        { skill: 'listening', score: 40 },
        { skill: 'speaking', score: 50 },
        { skill: 'reading', score: 70 },
        { skill: 'writing', score: 45 },
      ],
    });
    const latestId = valueId(assessment.body);
    assert.equal(
      (
        await f.m.request(
          'POST',
          `/api/v1/assessments/${latestId}/publications`,
          { version: 1 },
          key(),
        )
      ).status,
      200,
    );
    result = await review(f);
    assert.equal(result.progress.latest?.id, latestId);
    assert.deepEqual(
      result.progress.skills.map((skill) => skill.delta),
      [-10, 0, 20, -5],
    );
    assert.equal(result.attention.find((item) => item.code === 'skill_score_declined')?.count, 2);
    const correction = await f.m.request('POST', `/api/v1/assessments/${latestId}/corrections`, {
      reason: 'Correct scoring error',
      comment: 'Corrected latest measurement',
      scores: ['listening', 'speaking', 'reading', 'writing'].map((skill) => ({
        skill,
        score: 60,
      })),
    });
    assert.equal(correction.status, 201);
    assert.equal(
      (await review(f)).progress.latest?.id,
      latestId,
      'Draft correction must not affect comparisons',
    );
    assert.equal(
      (
        await f.m.request(
          'POST',
          `/api/v1/assessments/${valueId(correction.body)}/publications`,
          { version: 1 },
          key(),
        )
      ).status,
      200,
    );
    result = await review(f);
    assert.equal(result.progress.latest?.id, valueId(correction.body));
    assert.ok(result.progress.skills.every((skill) => skill.delta === 10));
    assert.ok(!result.attention.some((item) => item.code === 'skill_score_declined'));
    f.ctx.clock.instant = new Date(f.ctx.clock.now().getTime() + 1000);
    const first = await f.assessment('independent');
    f.ctx.clock.instant = new Date(f.ctx.clock.now().getTime() + 1000);
    const second = await f.assessment('independent');
    result = await review(f);
    assert.equal(result.criteria_summary.ready_for_review, 1);
    assert.ok(result.attention.some((item) => item.code === 'criteria_ready'));
    assert.equal(
      (
        await f.m.request(
          'POST',
          `/api/v1/learning-criteria/${f.p.criterionId}/confirmations`,
          {
            observation_ids: [first.observationId, second.observationId],
            reason: 'Independent evidence reviewed',
          },
          key(),
        )
      ).status,
      201,
    );
    assert.equal((await review(f)).criteria_summary.confirmed, 1);
    f.ctx.clock.instant = new Date(f.ctx.clock.now().getTime() + 1000);
    await f.assessment('with_support');
    result = await review(f);
    assert.equal(result.criteria_summary.confirmed, 0);
    assert.equal(result.criteria_summary.stale, 1);
    assert.deepEqual(
      result.attention.find((item) => item.code === 'evidence_stale')?.resource_ids,
      [f.p.criterionId],
    );
  } finally {
    await f.ctx.close();
  }
});
