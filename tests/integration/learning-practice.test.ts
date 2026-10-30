import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { testApp, objectBody, valueId, valueVersion } from '../helpers/test-app';
import { AcademicsService } from '../../apps/api/src/modules/academics/academics.service';
import { PracticeRepository } from '../../apps/api/src/modules/learning/path/practice.repository';

test('personal practice preserves answer secrecy, source validity, student ownership and atomic replay-safe grading', async () => {
  const ctx = await testApp();
  ctx.clock.instant = new Date();
  try {
    const admin = await ctx.actor('admin'),
      mentor = await ctx.actor('teacher'),
      student = await ctx.actor('student'),
      otherTeacher = await ctx.actor('teacher'),
      stranger = await ctx.actor('student');
    const academics = ctx.app.get(AcademicsService);
    const course = await academics.createCourse(admin, {
      code: randomUUID(),
      title: 'Practice fixture',
      package_units: 12,
      price_vnd: 1200000,
    });
    const enrollment = await academics.createEnrollment(admin, {
      student_id: student.id,
      mentor_id: mentor.id,
      course_id: course.id,
    });
    const m = await ctx.client(mentor),
      s = await ctx.client(student),
      o = await ctx.client(otherTeacher),
      x = await ctx.client(stranger);
    const competency = 'practice_' + randomUUID().replaceAll('-', '');
    await ctx.fixtures.query(
      "INSERT INTO learning_competencies(code,skill,label) VALUES($1,'writing','Past tense')",
      [competency],
    );
    const contentInput = {
      competency_code: competency,
      title: 'Past experience',
      prompt: 'Which sentence describes a past event?',
      options: ['I worked on a project.', 'I workeds on a project.'],
      correct_index: 0,
      explanation: 'Use the regular past form worked.',
      support_level: 'guided',
      estimated_minutes: 6,
    };
    assert.equal((await s.request('POST', '/api/v1/learning-content', contentInput)).status, 403);
    const created = await m.request('POST', '/api/v1/learning-content', contentInput);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const contentId = valueId(created.body);
    const published = await m.request(
      'POST',
      `/api/v1/learning-content/${contentId}/publications`,
      { version: 1 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(published.status, 200, JSON.stringify(published.body));
    assert.equal(
      (
        await m.request('PATCH', `/api/v1/learning-content/${contentId}`, {
          ...contentInput,
          version: 2,
          title: 'Rewrite history',
        })
      ).status,
      409,
    );
    assert.equal((await s.request('GET', '/api/v1/learning-content')).status, 403);
    const publicBank = objectBody(
      (await o.request('GET', `/api/v1/learning-content?competency_code=${competency}`)).body,
    );
    const publicRows = publicBank.items;
    assert.ok(Array.isArray(publicRows));
    assert.equal(publicRows.length, 1);
    assert.equal(objectBody(publicRows[0]).correct_index, null);
    assert.equal(objectBody(publicRows[0]).explanation, null);
    const assignment = await m.request('POST', '/api/v1/assignments', {
      enrollment_id: enrollment.id,
      title: 'Tell your experience',
      instructions: 'Describe your past project.',
      due_at: new Date(ctx.clock.now().getTime() + 86400000).toISOString(),
    });
    assert.equal(assignment.status, 201, JSON.stringify(assignment.body));
    const submission = await s.request(
      'PUT',
      `/api/v1/assignments/${valueId(assignment.body)}/submission`,
      { answer_text: 'I workeds on a project.', version: 0 },
    );
    assert.equal(submission.status, 201, JSON.stringify(submission.body));
    const submissionId = valueId(submission.body);
    const review = await m.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
      score: 50,
      feedback: 'Use worked for a past event.',
      version: 1,
    });
    assert.equal(review.status, 200, JSON.stringify(review.body));
    const errorPath = `/api/v1/enrollments/${enrollment.id}/learning-errors`;
    const errorInput = {
      source_kind: 'submission',
      source_id: submissionId,
      source_version: valueVersion(review.body),
      competency_code: competency,
      excerpt: 'I workeds',
      correction: 'I worked',
      content_id: contentId,
    };
    assert.equal(
      (await o.request('POST', errorPath, errorInput, { 'Idempotency-Key': randomUUID() })).status,
      404,
    );
    assert.equal(
      (
        await m.request(
          'POST',
          errorPath,
          { ...errorInput, source_version: 1 },
          { 'Idempotency-Key': randomUUID() },
        )
      ).status,
      409,
    );
    const errorKey = { 'Idempotency-Key': randomUUID() };
    const error = await m.request('POST', errorPath, errorInput, errorKey);
    assert.equal(error.status, 201, JSON.stringify(error.body));
    const errorId = valueId(error.body),
      itemId = objectBody(error.body).item_id;
    assert.equal(typeof itemId, 'string');
    assert.deepEqual((await m.request('POST', errorPath, errorInput, errorKey)).body, error.body);
    const path = `/api/v1/practice-items/${String(itemId)}`;
    const item = await s.request('GET', path);
    assert.equal(item.status, 200);
    assert.equal('correct_index' in objectBody(item.body), false);
    assert.equal('explanation' in objectBody(item.body), false);
    assert.equal(objectBody(item.body).latest_attempt, null);
    assert.equal((await x.request('GET', path)).status, 404);
    const today = `/api/v1/enrollments/${enrollment.id}/today-study-plan`;
    assert.equal(
      objectBody((await s.request('GET', today + '?budget_minutes=5')).body).reason_code,
      'budget_too_small',
    );
    assert.equal(
      objectBody((await s.request('GET', today + '?budget_minutes=15')).body).used_minutes,
      6,
    );
    assert.equal(
      (
        await m.request(
          'POST',
          path + '/attempts',
          { answer_index: 0 },
          { 'Idempotency-Key': randomUUID() },
        )
      ).status,
      403,
    );
    assert.equal(
      (
        await s.request(
          'POST',
          path + '/attempts',
          { answer_index: 5 },
          { 'Idempotency-Key': randomUUID() },
        )
      ).status,
      422,
    );
    const repo = ctx.app.get(PracticeRepository),
      original = repo.attempt.bind(repo);
    repo.attempt = async (...args) => {
      await original(...args);
      throw new Error('Injected scheduler persistence failure');
    };
    try {
      assert.equal(
        (
          await s.request(
            'POST',
            path + '/attempts',
            { answer_index: 0 },
            { 'Idempotency-Key': randomUUID() },
          )
        ).status,
        500,
      );
    } finally {
      repo.attempt = original;
    }
    assert.equal(
      objectBody((await s.request('GET', path)).body).latest_attempt,
      null,
      'Attempt+schedule must roll back together',
    );
    const attemptKey = { 'Idempotency-Key': randomUUID() };
    const attempts = await Promise.all(
      [1, 2].map(() => s.request('POST', path + '/attempts', { answer_index: 1 }, attemptKey)),
    );
    assert.deepEqual(
      attempts.map((a) => a.status),
      [201, 201],
    );
    assert.deepEqual(attempts[0]?.body, attempts[1]?.body);
    const graded = objectBody(attempts[0]?.body);
    assert.equal(graded.correct, false);
    assert.equal(graded.stage, 0);
    assert.equal(graded.next_due_at, new Date(ctx.clock.now().getTime() + 86400000).toISOString());
    const counts = await ctx.fixtures.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM practice_attempts WHERE item_id=$1',
      [itemId],
    );
    assert.equal(counts.rows[0]?.n, 1);
    assert.equal(
      (await s.request('POST', path + '/attempts', { answer_index: 0 }, attemptKey)).status,
      409,
    );
    assert.equal(objectBody((await s.request('GET', today)).body).reason_code, 'no_due_items');
    const early = await s.request(
      'POST',
      path + '/attempts',
      { answer_index: 0 },
      { 'Idempotency-Key': randomUUID() },
    );
    assert.equal(early.status, 201);
    assert.equal(objectBody(early.body).correct, true);
    assert.equal(objectBody(early.body).stage, 0, 'Free practice before due cannot advance stage');
    assert.equal(
      objectBody(early.body).next_due_at,
      graded.next_due_at,
      'Free practice cannot postpone due time',
    );
    assert.deepEqual(
      objectBody((await s.request('GET', path)).body).latest_attempt,
      {
        id: valueId(early.body),
        correct: true,
        created_at: ctx.clock.now().toISOString(),
      },
      'Latest attempt follows the committed schedule pointer even when Clock timestamps tie',
    );
    const changed = await m.request('POST', `/api/v1/submissions/${submissionId}/reviews`, {
      score: 70,
      feedback: 'Reassessed the original source.',
      version: valueVersion(review.body),
    });
    assert.equal(changed.status, 200);
    assert.equal(objectBody((await s.request('GET', path)).body).source_valid, false);
    assert.equal(
      (
        await s.request(
          'POST',
          path + '/attempts',
          { answer_index: 0 },
          { 'Idempotency-Key': randomUUID() },
        )
      ).status,
      409,
    );
    const archived = await m.request('PATCH', `/api/v1/learning-errors/${errorId}`, {
      version: 1,
      status: 'archived',
    });
    assert.equal(archived.status, 200);
    assert.equal((await x.request('GET', errorPath)).status, 404);
    await assert.rejects(
      ctx.db.query('UPDATE practice_attempts SET correct=TRUE WHERE item_id=$1', [itemId]),
      /permission denied/,
    );
  } finally {
    await ctx.close();
  }
});
