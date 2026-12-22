import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { testApp } from '../helpers/test-app';
import { placementClass } from '../helpers/placement-class';
import {
  AiProviderException,
  LiveOpenAiCompatibleAdapter,
} from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { PlacementJobsService } from '../../apps/api/src/modules/first-conversation/placement-jobs.service';
import { FirstConversationAssessmentService } from '../../apps/api/src/modules/first-conversation/assessment.service';

const first =
  'Hello team, please move our planning meeting to Friday because I need to finish the report tomorrow. Contact learner@example.com.';
const second =
  'I would choose the later appointment because it gives the whole team more time to prepare their reports.';
function evaluation(score: number) {
  const criterion = { score, note_vi: 'Có dẫn chứng rõ ràng.' };
  return {
    criteria: {
      task_achievement: criterion,
      coherence: criterion,
      lexical_resource: criterion,
      grammar_accuracy: criterion,
    },
    feedback_vi: 'Hãy nêu rõ mốc thời gian.',
  };
}
async function setup(t: TestContext, task2 = second) {
  const ctx = await testApp(process.env, {
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
    PLACEMENT_PILOT_ENABLED: 'true',
    PLACEMENT_EVIDENCE_ENABLED: 'true',
    PLACEMENT_WORKER_ENABLED: 'false',
    AI_ENABLED: 'false',
    AI_EXECUTION_MODE: 'disabled',
    R2_STORAGE_MODE: 'disabled',
  });
  const f = await placementClass(ctx, true, { task1: first, task2 });
  t.after(async () => {
    try {
      await ctx.fixtures.query("UPDATE placement_attempts SET state='closed' WHERE id=$1", [
        f.attempt(),
      ]);
    } finally {
      await ctx.close();
    }
  });
  const jobs = ctx.app.get(PlacementJobsService);
  const read = async () => {
    const { session } = await ctx.app.get(FirstConversationAssessmentService).get(f.student);
    assert.ok(session);
    return session;
  };
  const consent = async (allowed = true) =>
    ctx.fixtures.query(
      `INSERT INTO ai_consents(enrollment_id,student_id,allowed,version,updated_by) VALUES($1,$2,$3,1,$2)
   ON CONFLICT(enrollment_id) DO UPDATE SET allowed=$3,version=ai_consents.version+1`,
      [f.enrollment, f.student.id, allowed],
    );
  Object.assign(ctx.config.env, {
    PLACEMENT_WORKER_ENABLED: true,
    AI_ENABLED: true,
    AI_EXECUTION_MODE: 'live',
    AI_PROVIDER: 'openai_compatible',
    AI_API_URL: 'https://writing.example.invalid/v1/chat/completions',
    AI_MODEL: 'exam-model',
    PLACEMENT_WRITING_MODEL: 'writer',
    AI_API_KEY: 'test-credential',
  });
  const run = () => jobs.runNext('grade_writing', f.attempt());
  const enable = () => Object.assign(ctx.config.env, { PLACEMENT_WRITING_LIVE: true });
  const answer = {
    task1_evaluation: evaluation(90),
    task2_evaluation: task2 === second ? evaluation(40) : null,
    corrections: [],
    overall_writing_feedback_vi: 'Dùng câu cụ thể hơn.',
  };
  return { ctx, read, consent, run, enable, answer, f };
}
test('live writing requires opt-in and consent, isolates drafts, and keeps objective scores and caps', async (t) => {
  const { run, enable, answer, consent, read, f } = await setup(t);
  const before = await read();
  const calls: string[] = [];
  answer.task1_evaluation.criteria.task_achievement = {
    score: 90,
    note_vi: 'Fully addresses the prompt. The toneは適',
  };
  answer.task1_evaluation.feedback_vi = 'The text has a clear structure.';
  const edit = {
    task_id: 'task1',
    original: 'Hello team',
    improved: 'Hello, team',
    reason_vi: 'Thêm dấu phẩy khi gọi người nhận.',
  };
  t.mock.method(
    LiveOpenAiCompatibleAdapter.prototype,
    'generateStructuredJson',
    async ({ user }: { user: string }) => {
      calls.push(user);
      return {
        parsedContent: {
          ...answer,
          corrections: [
            edit,
            edit,
            { ...edit, improved: edit.original },
            { ...edit, task_id: 'task2', original: 'their reports.', improved: 'their reports,' },
          ],
        },
        model: 'writer',
      };
    },
  );
  assert.equal(await run(), false);
  enable();
  assert.equal(await run(), false);
  assert.equal(calls.length, 0);
  await consent();
  await Promise.all([run(), run()]);
  assert.equal(calls.length, 1);
  const prompt = calls[0];
  assert.ok(prompt);
  assert.match(prompt, /planning meeting/);
  assert.doesNotMatch(
    prompt,
    /learner@example.com|correct_answer|objective_result|student_id|generation_id/,
  );
  assert.ok(!prompt.includes(f.student.id));
  const after = await read();
  assert.equal(after.ai_evaluation?.provenance, 'ai_live');
  assert.equal(after.ai_evaluation?.writing.score, 50);
  const firstTask = after.ai_evaluation?.writing.tasks?.[0];
  assert.match(firstTask?.criteria?.task_achievement.note_vi ?? '', /chưa có nhận xét/i);
  assert.equal(firstTask?.criteria?.coherence.note_vi, 'Có dẫn chứng rõ ràng.');
  assert.match(firstTask?.feedback_vi ?? '', /chưa có nhận xét/i);
  assert.deepEqual(after.ai_evaluation?.writing.corrections, [edit]);
  assert.equal(after.ai_evaluation?.writing.tasks?.[0]?.score, 65);
  assert.equal(after.ai_evaluation?.writing.tasks?.[1]?.score, 40);
  assert.deepEqual(after.ai_evaluation?.section_breakdown, before.ai_evaluation?.section_breakdown);
  assert.deepEqual(after.writing_drafts, before.writing_drafts);
  assert.equal(await run(), false);
});
test('live writing keeps the rubric but omits suggestions that change purpose, time or negation', async (t) => {
  const { run, enable, answer, consent, read } = await setup(t);
  enable();
  await consent();
  const corrections = [
    ['because I need', 'so that I need'],
    ['to Friday', 'to Monday'],
    ['please move', 'please do not move'],
    ['Hello team', 'Hello, team'],
  ].map(([original, improved]) => ({
    task_id: 'task1',
    original,
    improved,
    reason_vi: 'Sửa cách diễn đạt.',
  }));
  t.mock.method(LiveOpenAiCompatibleAdapter.prototype, 'generateStructuredJson', async () => ({
    model: 'writer',
    parsedContent: { ...answer, corrections },
  }));
  await run();
  assert.deepEqual((await read()).ai_evaluation?.writing.corrections, [corrections[3]]);
});

test('a live provider timeout is retryable without publishing a writing score', async (t) => {
  const { ctx, run, consent, enable, f, read } = await setup(t);
  enable();
  await consent();
  t.mock.method(LiveOpenAiCompatibleAdapter.prototype, 'generateStructuredJson', async () => {
    throw new AiProviderException('AI_PROVIDER_TIMEOUT', 'sensitive provider text', true);
  });
  await run();
  const result = await ctx.fixtures.query(
    "SELECT state,last_error_code FROM placement_jobs WHERE attempt_id=$1 AND kind='grade_writing'",
    [f.attempt()],
  );
  assert.deepEqual(result.rows, [{ state: 'retryable', last_error_code: 'TIMEOUT' }]);
  assert.equal((await read()).ai_evaluation?.writing.status, 'pending_ai_retry');
});
test('no obsolete live result after revocation, wrong model, invalid criteria or invented corrections', async (t) => {
  const { ctx, run, enable, answer, consent, read, f } = await setup(t, 'short private draft');
  enable();
  await consent();
  let i = 0;
  const calls: string[] = [];
  t.mock.method(
    LiveOpenAiCompatibleAdapter.prototype,
    'generateStructuredJson',
    async ({ user }: { user: string }) => {
      calls.push(user);
      i++;
      if (i === 4) await consent(false);
      return {
        model: i === 1 ? 'other' : 'writer',
        parsedContent:
          i === 2
            ? { ...answer, task1_evaluation: evaluation(120) }
            : i === 3
              ? {
                  ...answer,
                  corrections: [
                    {
                      task_id: 'task1',
                      original: 'invented quote',
                      improved: 'edited',
                      reason_vi: 'Sửa từ.',
                    },
                  ],
                }
              : answer,
      };
    },
  );
  for (let trial = 0; trial < 4; trial++) {
    await ctx.fixtures.query(
      "UPDATE placement_jobs SET run_after=now() WHERE attempt_id=$1 AND kind='grade_writing'",
      [f.attempt()],
    );
    assert.equal(await run(), true);
    assert.equal((await read()).ai_evaluation?.writing.status, 'pending_ai_retry');
    if (trial === 0) {
      const job = (
        await ctx.fixtures.query(
          "SELECT state,tries,last_error_code,EXTRACT(EPOCH FROM run_after-now()) AS remaining FROM placement_jobs WHERE attempt_id=$1 AND kind='grade_writing'",
          [f.attempt()],
        )
      ).rows[0];
      assert.equal(job?.last_error_code, 'INVALID_RESULT');
      assert.equal(job?.state, 'retryable');
      assert.ok(Number(job?.remaining) > 0 && Number(job?.remaining) <= 10);
    }
  }
  assert.equal(calls.length, 4);
  assert.ok(calls.every((input) => !input.includes('short private draft')));
});
