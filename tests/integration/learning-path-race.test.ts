import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { z } from 'zod';
import { learningPathFixture } from '../helpers/learning-path-fixture';
import { objectBody, valueId, valueVersion } from '../helpers/test-app';
import { AssignmentsRepository } from '../../apps/api/src/modules/learning/infrastructure/assignments.repository';

const key = () => ({ 'Idempotency-Key': randomUUID() });
const candidatePage = z.object({
  items: z.array(z.object({ id: z.uuid(), version: z.number(), content_id: z.uuid().nullable() })),
});

async function reviewLockReached(pending: Promise<number>): Promise<number> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      pending,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('Review did not reach the row-lock barrier')),
          3000,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

test('unrelated published content does not invalidate a pending task and approved single-choice instructions retain options without the answer key', async () => {
  const f = await learningPathFixture();
  const { ctx, m, o, s, enrollmentId, code } = f;
  try {
    await f.assessment('needs_practice');
    const recommendation = await m.request(
      'POST',
      `/api/v1/enrollments/${enrollmentId}/task-recommendations`,
      {},
      key(),
    );
    assert.equal(recommendation.status, 200, JSON.stringify(recommendation.body));
    const candidate = candidatePage.parse(recommendation.body).items[0];
    assert.ok(candidate);
    assert.equal(candidate.content_id, f.guided);

    const unrelatedCode = `unrelated_${randomUUID().replaceAll('-', '').slice(0, 10)}`;
    await ctx.fixtures.query(
      'INSERT INTO learning_competencies(code,skill,label) VALUES($1,$2,$3)',
      [unrelatedCode, 'writing', 'Unrelated writing competency'],
    );
    const content = await o.request('POST', '/api/v1/learning-content', {
      competency_code: unrelatedCode,
      title: 'Unrelated teacher publication',
      prompt: 'Choose a greeting',
      options: ['Hello', 'Goodbye'],
      correct_index: 0,
      explanation: 'A greeting opens a conversation',
      support_level: 'guided',
      estimated_minutes: 5,
    });
    assert.equal(content.status, 201, JSON.stringify(content.body));
    assert.equal(
      (
        await o.request(
          'POST',
          `/api/v1/learning-content/${valueId(content.body)}/publications`,
          { version: 1 },
          key(),
        )
      ).status,
      200,
    );
    assert.notEqual(code, unrelatedCode);

    const approved = await m.request(
      'POST',
      `/api/v1/learning-recommendations/${candidate.id}/decisions`,
      {
        version: candidate.version,
        decision: 'approve',
        reason: 'Exercise matches observed gap',
        due_at: new Date(ctx.clock.now().getTime() + 86400000).toISOString(),
      },
      key(),
    );
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const assignmentId = z.object({ assignment_id: z.uuid() }).parse(approved.body).assignment_id;
    const assignment = await s.request('GET', `/api/v1/assignments/${assignmentId}`);
    assert.equal(assignment.status, 200);
    const instructions = z.object({ instructions: z.string() }).parse(assignment.body).instructions;
    assert.ok(instructions.includes('I built it'));
    assert.ok(instructions.includes('I builded it'));
    assert.ok(!JSON.stringify(assignment.body).includes('correct_index'));
    assert.ok(!JSON.stringify(assignment.body).includes('Built is the past form'));
  } finally {
    await ctx.close();
  }
});

test('plan recommendation persists evidence and the reviewable proposal, then materializes those exact items once', async () => {
  const f = await learningPathFixture();
  const { ctx, m, enrollmentId, p } = f;
  try {
    const observed = await f.assessment('with_support');
    const response = await m.request(
      'POST',
      `/api/v1/enrollments/${enrollmentId}/plan-recommendations`,
      {},
      key(),
    );
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const candidate = z
      .object({
        id: z.uuid(),
        version: z.number(),
        evidence_snapshot: z.array(
          z.object({
            kind: z.string(),
            id: z.uuid(),
            source_id: z.uuid().optional(),
            source_version: z.number().optional(),
          }),
        ),
        proposed_items: z.array(
          z.object({
            skill: z.string(),
            objective: z.string(),
            target_score: z.number().nullable(),
            target_date: z.string().nullable(),
          }),
        ),
      })
      .parse(response.body);
    assert.ok(
      candidate.evidence_snapshot.some(
        (e) =>
          e.kind === 'observation' &&
          e.id === observed.observationId &&
          e.source_id === observed.id &&
          e.source_version === 2,
      ),
    );
    assert.ok(candidate.evidence_snapshot.some((e) => e.kind === 'plan' && e.id === p.id));
    assert.ok(candidate.proposed_items.length > 0);
    assert.ok(
      candidate.proposed_items.every((item) => item.objective.includes('Luyện có hướng dẫn')),
    );
    const stored = (
      await ctx.fixtures.query<{ evidence_snapshot: unknown; proposed_items: unknown }>(
        'SELECT evidence_snapshot,proposed_items FROM learning_recommendations WHERE id=$1',
        [candidate.id],
      )
    ).rows[0];
    assert.ok(stored);
    assert.deepEqual(stored.evidence_snapshot, objectBody(response.body).evidence_snapshot);
    assert.deepEqual(stored.proposed_items, candidate.proposed_items);

    const decisionKey = key();
    const input = {
      version: candidate.version,
      decision: 'approve',
      reason: 'Reviewed exact proposed objectives',
    };
    const approved = await m.request(
      'POST',
      `/api/v1/learning-recommendations/${candidate.id}/decisions`,
      input,
      decisionKey,
    );
    assert.equal(approved.status, 200, JSON.stringify(approved.body));
    const draftId = z.object({ draft_plan_id: z.uuid() }).parse(approved.body).draft_plan_id;
    const drafts = await m.request(
      'GET',
      `/api/v1/enrollments/${enrollmentId}/learning-plans?status=draft`,
    );
    assert.equal(drafts.status, 200);
    const created = z
      .array(
        z.object({
          id: z.uuid(),
          status: z.string(),
          items: z.array(
            z.object({
              skill: z.string(),
              objective: z.string(),
              target_score: z.number().nullable(),
              target_date: z.string().nullable(),
            }),
          ),
        }),
      )
      .parse(drafts.body)
      .find((plan) => plan.id === draftId);
    assert.ok(created);
    assert.equal(created.status, 'draft');
    assert.deepEqual(created.items, candidate.proposed_items);
    const replay = await m.request(
      'POST',
      `/api/v1/learning-recommendations/${candidate.id}/decisions`,
      input,
      decisionKey,
    );
    assert.equal(replay.status, 200);
    assert.deepEqual(replay.body, approved.body);
    assert.equal(
      (
        await ctx.fixtures.query<{ count: number }>(
          "SELECT count(*)::int AS count FROM learning_plans WHERE enrollment_id=$1 AND status='draft'",
          [enrollmentId],
        )
      ).rows[0]?.count,
      1,
    );
    assert.equal(
      (
        await ctx.fixtures.query<{ status: string }>(
          'SELECT status FROM learning_plans WHERE id=$1',
          [p.id],
        )
      ).rows[0]?.status,
      'published',
    );
  } finally {
    await ctx.close();
  }
});

test('observation and confirmation wait for an actual concurrent submission review, then reject its superseded version', async () => {
  const f = await learningPathFixture();
  const { ctx, m, s, enrollmentId, p } = f;
  let releaseReview = () => {};
  const reviewGate = new Promise<void>((resolve) => {
    releaseReview = resolve;
  });
  let reviewReached: (pid: number) => void = () => {};
  const reached = new Promise<number>((resolve) => {
    reviewReached = resolve;
  });
  const repo = ctx.app.get(AssignmentsRepository);
  const originalReview = repo.review.bind(repo);
  try {
    const first = await f.assessment('independent');
    const assignment = await m.request('POST', '/api/v1/assignments', {
      enrollment_id: enrollmentId,
      title: 'Independent second task',
      instructions: 'Describe a different project',
      due_at: new Date(ctx.clock.now().getTime() + 86400000).toISOString(),
    });
    assert.equal(assignment.status, 201);
    const submitted = await s.request(
      'PUT',
      `/api/v1/assignments/${valueId(assignment.body)}/submission`,
      { answer_text: 'I built a new project independently.', version: 0 },
    );
    assert.equal(submitted.status, 201);
    const submissionId = valueId(submitted.body);
    const reviewed = await m.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
      score: 80,
      feedback: 'Independent performance',
      version: valueVersion(submitted.body),
    });
    assert.equal(reviewed.status, 200);
    const oldVersion = valueVersion(reviewed.body);
    const second = await m.request(
      'POST',
      `/api/v1/enrollments/${enrollmentId}/criterion-observations`,
      {
        criterion_id: p.criterionId,
        source_kind: 'submission',
        source_id: submissionId,
        source_version: oldVersion,
        outcome: 'independent',
        reason: 'Observed independently on another task',
      },
    );
    assert.equal(second.status, 201, JSON.stringify(second.body));

    // Pause the real review collaborator after its SQL update while its transaction holds both row locks.
    repo.review = async (...args) => {
      await originalReview(...args);
      const pid = (await args[0].query<{ pid: number }>('SELECT pg_backend_pid() AS pid')).rows[0]
        ?.pid;
      assert.ok(pid);
      reviewReached(pid);
      await reviewGate;
    };
    const changing = m.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
      score: 60,
      feedback: 'Corrected assessment of the same evidence',
      version: oldVersion,
    });
    const pid = await reviewLockReached(reached);
    const confirming = m.request(
      'POST',
      `/api/v1/learning-criteria/${p.criterionId}/confirmations`,
      {
        observation_ids: [first.observationId, valueId(second.body)],
        reason: 'Try to confirm old evidence while review changes it',
      },
      key(),
    );
    const observing = m.request(
      'POST',
      `/api/v1/enrollments/${enrollmentId}/criterion-observations`,
      {
        criterion_id: p.criterionId,
        source_kind: 'submission',
        source_id: submissionId,
        source_version: oldVersion,
        outcome: 'independent',
        reason: 'Try to append observation using the old version',
      },
    );
    let blocked = false;
    for (let retry = 0; retry < 50; retry++) {
      const result = await ctx.fixtures.query<{ blocked: boolean }>(
        'SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND $1::int=ANY(pg_blocking_pids(pid))) AS blocked',
        [pid],
      );
      if (result.rows[0]?.blocked) {
        blocked = true;
        break;
      }
      await delay(10);
    }
    releaseReview();
    const [changed, confirmation, observation] = await Promise.all([
      changing,
      confirming,
      observing,
    ]);
    assert.ok(blocked, 'A source consumer must wait on the real in-flight review transaction');
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.equal(confirmation.status, 409, JSON.stringify(confirmation.body));
    assert.equal(objectBody(confirmation.body).code, 'INSUFFICIENT_INDEPENDENT_EVIDENCE');
    assert.equal(observation.status, 409, JSON.stringify(observation.body));
    assert.equal(objectBody(observation.body).code, 'INVALID_EVIDENCE_SOURCE');
    assert.equal(
      (
        await ctx.fixtures.query<{ count: number }>(
          'SELECT count(*)::int AS count FROM criterion_decisions WHERE criterion_id=$1',
          [p.criterionId],
        )
      ).rows[0]?.count,
      0,
    );
    assert.equal(
      (
        await ctx.fixtures.query<{ count: number }>(
          'SELECT count(*)::int AS count FROM criterion_observations WHERE criterion_id=$1',
          [p.criterionId],
        )
      ).rows[0]?.count,
      2,
    );
    const workspace = await s.request(
      'GET',
      `/api/v1/enrollments/${enrollmentId}/learning-workspace`,
    );
    const criterion = z
      .object({
        criteria: z.array(
          z.object({
            achieved: z.boolean(),
            ready_for_review: z.boolean(),
            observations: z.array(z.object({ id: z.uuid(), valid: z.boolean() })),
          }),
        ),
      })
      .parse(workspace.body).criteria[0];
    assert.ok(criterion);
    assert.equal(criterion.achieved, false);
    assert.equal(criterion.ready_for_review, false);
    assert.equal(criterion.observations.find((o) => o.id === valueId(second.body))?.valid, false);
  } finally {
    releaseReview();
    repo.review = originalReview;
    await ctx.close();
  }
});

test('correct practice from a corrected source or retired content cannot raise the next recommendation level', async () => {
  const f = await learningPathFixture();
  const { ctx, m, s, enrollmentId, code } = f;
  try {
    await f.assessment('needs_practice');
    const assignment = await m.request('POST', '/api/v1/assignments', {
      enrollment_id: enrollmentId,
      title: 'Practice source with versioned review',
      instructions: 'Describe your past project',
      due_at: new Date(ctx.clock.now().getTime() + 86400000).toISOString(),
    });
    assert.equal(assignment.status, 201);
    const submission = await s.request(
      'PUT',
      `/api/v1/assignments/${valueId(assignment.body)}/submission`,
      { answer_text: 'I builded a project.', version: 0 },
    );
    assert.equal(submission.status, 201);
    const submissionId = valueId(submission.body);
    const reviewed = await m.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
      score: 50,
      feedback: 'Past tense requires practice',
      version: valueVersion(submission.body),
    });
    assert.equal(reviewed.status, 200);
    async function practice(contentId: string, sourceVersion: number) {
      const error = await m.request(
        'POST',
        `/api/v1/enrollments/${enrollmentId}/learning-errors`,
        {
          source_kind: 'submission',
          source_id: submissionId,
          source_version: sourceVersion,
          competency_code: code,
          excerpt: 'I builded',
          correction: 'I built',
          content_id: contentId,
        },
        key(),
      );
      assert.equal(error.status, 201, JSON.stringify(error.body));
      const itemId = z.object({ item_id: z.uuid() }).parse(error.body).item_id;
      const attempt = await s.request(
        'POST',
        `/api/v1/practice-items/${itemId}/attempts`,
        { answer_index: 0 },
        key(),
      );
      assert.equal(attempt.status, 201, JSON.stringify(attempt.body));
      assert.equal(objectBody(attempt.body).correct, true);
      return valueId(attempt.body);
    }
    async function recommend() {
      const response = await m.request(
        'POST',
        `/api/v1/enrollments/${enrollmentId}/task-recommendations`,
        {},
        key(),
      );
      assert.equal(response.status, 200, JSON.stringify(response.body));
      const candidate = candidatePage.parse(response.body).items[0];
      assert.ok(candidate);
      return { candidate, body: response.body };
    }
    const firstAttempt = await practice(f.guided, valueVersion(reviewed.body));
    const raised = await recommend();
    assert.equal(raised.candidate.content_id, f.independent);
    assert.ok(JSON.stringify(raised.body).includes(firstAttempt));

    const corrected = await m.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
      score: 40,
      feedback: 'Correction changes the source version of the old practice',
      version: valueVersion(reviewed.body),
    });
    assert.equal(corrected.status, 200);
    const stale = await m.request(
      'POST',
      `/api/v1/learning-recommendations/${raised.candidate.id}/decisions`,
      {
        version: raised.candidate.version,
        decision: 'approve',
        reason: 'An old successful practice must not justify this recommendation',
        due_at: new Date(ctx.clock.now().getTime() + 86400000).toISOString(),
      },
      key(),
    );
    assert.equal(stale.status, 409, JSON.stringify(stale.body));
    assert.equal(objectBody(stale.body).code, 'STALE_RECOMMENDATION');
    const afterCorrection = await recommend();
    assert.equal(afterCorrection.candidate.content_id, f.guided);
    assert.ok(!JSON.stringify(afterCorrection.body).includes(firstAttempt));

    ctx.clock.instant = new Date(ctx.clock.now().getTime() + 1000);
    const secondAttempt = await practice(f.independent, valueVersion(corrected.body));
    const beforeRetirement = await recommend();
    assert.equal(beforeRetirement.candidate.content_id, f.independent);
    assert.ok(JSON.stringify(beforeRetirement.body).includes(secondAttempt));
    const retired = await m.request(
      'POST',
      `/api/v1/learning-content/${f.independent}/retirements`,
      { version: 2 },
      key(),
    );
    assert.equal(retired.status, 200, JSON.stringify(retired.body));
    const afterRetirement = await recommend();
    assert.equal(afterRetirement.candidate.content_id, f.guided);
    assert.ok(!JSON.stringify(afterRetirement.body).includes(secondAttempt));
  } finally {
    await ctx.close();
  }
});
