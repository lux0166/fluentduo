import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test, type TestContext } from 'node:test';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import { R2StorageService } from '../../apps/api/src/shared/storage/r2-storage.service';
import { AiPlacementGeneratorService } from '../../apps/api/src/modules/first-conversation/ai-assessment.generator';
import { expectedAnswersForAiExam } from '../../apps/api/src/modules/first-conversation/ai-assessment.policy';
import type { AiExamSnapshotV2 } from '../../apps/api/src/modules/first-conversation/ai-assessment.types';
import { assessmentOutput } from '../../apps/api/src/modules/first-conversation/assessment.schemas';
import { FirstConversationService } from '../../apps/api/src/modules/first-conversation/first-conversation.service';
import { workplacePilotForm } from '../../apps/api/src/modules/first-conversation/bank/approved-placement-v2';
import {
  readBank,
  resolveExam,
} from '../../apps/api/src/modules/first-conversation/placement-start.policy';
import { testApp } from '../helpers/test-app';
import { placementClass } from '../helpers/placement-class';

const route = '/api/v1/student/first-conversation/assessment';
const start = { action: 'start', mode: 'ai_unique' };
async function setup(t: TestContext, env: NodeJS.ProcessEnv = {}) {
  const ctx = await testApp(process.env, {
    AI_ENABLED: 'false',
    R2_STORAGE_MODE: 'disabled',
    PLACEMENT_PILOT_ENABLED: 'true',
    FIRST_CONVERSATION_ENABLED: 'true',
    FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
    ...env,
  });
  t.after(() => ctx.close());
  const student = await ctx.actor('student');
  ctx.config.env.PLACEMENT_STUDENT_IDS.push(student.id);
  await ctx.fixtures.query(
    "INSERT INTO first_conversation_sessions(student_id,step,assessment_mode) VALUES($1,'portrait','ai_unique')",
    [student.id],
  );
  const { request } = await ctx.client(student);
  const patch = async (body: unknown, key = randomUUID()) =>
    (await request('PATCH', route, body, { 'Idempotency-Key': key })).status;
  const read = async () => {
    const result = await request('GET', route);
    assert.equal(result.status, 200);
    assert.doesNotMatch(
      JSON.stringify(result.body),
      /"(correct_answer|explanation_vi|translation_vi|review|snapshot_hash|object_key)"/,
    );
    return assessmentOutput.parse(result.body);
  };
  return { ctx, student, patch, read, generator: ctx.app.get(AiPlacementGeneratorService) };
}

test('enrolled pilot can open onboarding once without replacing a direct verification', async (t) => {
  const { ctx } = await setup(t);
  const onboarding = ctx.app.get(FirstConversationService);
  const f = await placementClass(ctx, false);
  assert.equal((await onboarding.get(f.student)).available, false);
  ctx.config.env.PLACEMENT_STUDENT_IDS.push(f.student.id);
  ctx.config.env.PLACEMENT_PILOT_ENABLED = false;
  assert.equal((await onboarding.get(f.student)).available, false);
  ctx.config.env.PLACEMENT_PILOT_ENABLED = true;
  const [one, two] = await Promise.all([onboarding.get(f.student), onboarding.get(f.student)]);
  assert.ok(one.available);
  assert.equal(one.assessment_mode, 'ai_unique');
  assert.deepEqual(one, two);
  const direct = await placementClass(ctx, false);
  ctx.config.env.PLACEMENT_STUDENT_IDS.push(direct.student.id);
  await ctx.fixtures.query(
    "INSERT INTO placement_attempts(student_id,source) VALUES($1,'direct')",
    [direct.student.id],
  );
  assert.equal((await onboarding.get(direct.student)).available, false);
});

test('a Vietnamese writing prompt with a glued foreign fragment uses the approved pilot bank', async (t) => {
  const { ctx, patch, read, generator } = await setup(t);
  const bank = await readBank(ctx.config.env);
  assert.ok(bank);
  const exam = structuredClone(bank.snapshot);
  exam.provenance = 'ai_live';
  const writing = exam.writing_tasks[0];
  assert.ok(writing);
  writing.scenario_context_vi = 'Bạn cần giải thích về chi phí bảo trì hồ bơiriendly môi trường.';
  t.mock.method(generator, 'generateUniqueExam', async () => exam);
  assert.equal(await patch(start), 204);
  const saved = await read();
  assert.equal(saved.exam_source, 'bank');
  assert.doesNotMatch(JSON.stringify(saved.ai_exam), /bơiriendly/);
  writing.scenario_context_vi = 'Bạn sẽ xác nhận lịch trình và địa điểm đã thay đổi.';
  writing.instruction_vi = 'Viết tin thobaọ ngắn, rõ ràng, lịch sự.';
  const choose = () => resolveExam({ generate: async () => exam, bank: async () => bank });
  assert.equal((await choose()).source, 'bank');
  writing.instruction_vi = 'Viết tin nhắn ngắn, rõ ràng, lịch sự. Hãy xác nhận thay đổi lịch họp.';
  assert.equal((await choose()).source, 'ai');
});

test('providerUnavailable, resumeSameForm, keysStayPrivate and submissionSurvivesOutage over HTTP', async (t) => {
  const { ctx, student, patch, read, generator } = await setup(t);
  const onboarding = await ctx.app.get(FirstConversationService).get(student);
  assert.ok(onboarding.available);
  assert.equal(onboarding.ai_assessment_available, true);
  assert.equal((await read()).ai_assessment_available, true);
  const grade = t.mock.method(generator, 'gradeSubmission', async () => {
    throw new Error('no inline grading');
  });
  assert.deepEqual(await Promise.all([patch(start), patch(start)]), [204, 204]);
  const initial = await read();
  assert.equal(initial.exam_source, 'bank');
  assert.ok(initial.attempt_id && initial.form_version);
  assert.equal(initial.ai_exam?.questions.length, 30);
  assert.equal(initial.ai_exam?.writing_tasks.length, 2);
  assert.equal(initial.ai_exam?.provenance, 'bank');
  assert.equal(await patch({ action: 'start', mode: 'deep' }), 409);
  assert.equal(await patch(start), 204);
  assert.deepEqual(await read(), initial);
  const snapshot = (
    await ctx.fixtures.query<{ ai_exam_snapshot: AiExamSnapshotV2 }>(
      'SELECT ai_exam_snapshot FROM first_conversation_assessments WHERE student_id=$1',
      [student.id],
    )
  ).rows[0]?.ai_exam_snapshot;
  assert.ok(snapshot);
  const responses = expectedAnswersForAiExam(snapshot, student.id);
  const writing_drafts = {
    task1:
      'Dear Sam, please confirm whether the new meeting room is available for our design review on Friday morning.',
    task2:
      'Our team would benefit from sharing a short summary after each meeting so colleagues in other offices can follow our work.',
  };
  const key = randomUUID();
  const body = {
    action: 'submit_ai_assessment',
    version: initial.session?.version,
    responses,
    writing_drafts,
  };
  assert.equal(await patch({ ...body, version: 99 }), 409);
  assert.equal(await patch({ ...body, responses: { q31: 'a' } }), 422);
  ctx.config.env.PLACEMENT_PILOT_ENABLED = false;
  assert.equal(await patch(body, key), 204);
  assert.equal(await patch(body, key), 204);
  assert.equal(grade.mock.callCount(), 0);
  const saved = await read();
  assert.equal(saved.attempt_id, initial.attempt_id);
  assert.equal(saved.session?.ai_evaluation?.total_correct, 30);
  assert.equal(saved.session?.ai_evaluation?.provenance, 'objective_only_fallback');
  assert.equal(saved.writing_state, 'pending_ai_retry');
  assert.equal(await patch({ action: 'retry_ai_grading', version: saved.session?.version }), 409);
  const rows = await ctx.fixtures.query(
    'SELECT p.id,p.state,s.form_snapshot,s.responses,s.writing_drafts,j.kind FROM placement_attempts p LEFT JOIN placement_submissions s ON p.id=s.attempt_id LEFT JOIN placement_jobs j ON p.id=j.attempt_id WHERE p.student_id=$1',
    [student.id],
  );
  assert.deepEqual(rows.rows, [
    {
      id: initial.attempt_id,
      state: 'submitted',
      form_snapshot: snapshot,
      responses,
      writing_drafts,
      kind: 'grade_writing',
    },
  ]);
});

for (const failure of [
  new AppError(503, 'AI_ASSESSMENT_UNAVAILABLE'),
  new AppError(504, 'AI_TIMEOUT'),
  'invalid',
  new AppError(403, 'FORBIDDEN'),
  new AppError(409, 'VERSION_CONFLICT'),
  new AppError(422, 'VALIDATION_FAILED'),
]) {
  test(
    'providerUnavailable handles only generation failures: ' +
      (typeof failure === 'string' ? failure : failure.code),
    async (t) => {
      const { generator, read, patch } = await setup(t);
      t.mock.method(generator, 'generateUniqueExam', async () => {
        if (typeof failure === 'string') return { questions: [] };
        throw failure;
      });
      if (typeof failure !== 'string' && failure.status < 500) {
        assert.equal(await patch(start), failure.status);
        assert.equal((await read()).session, null);
      } else {
        assert.equal(await patch(start), 204);
        const result = await read();
        assert.equal(result.exam_source, 'bank');
        assert.equal(result.ai_exam?.questions.length, 30);
        assert.equal(result.ai_exam?.writing_tasks.length, 2);
      }
    },
  );
}

for (const task1 of ['', 'Need more time.']) {
  test(
    'no grading job for ' + (task1 ? 'insufficient' : 'empty') + ' writing, AI form retained',
    async (t) => {
      const { ctx, read, patch } = await setup(t, {
        AI_ENABLED: 'true',
        AI_EXECUTION_MODE: 'fixture',
        AI_PROVIDER: 'deterministic_fixture',
      });
      assert.equal(await patch(start), 204);
      const result = await read();
      assert.equal(result.exam_source, 'ai');
      assert.equal(
        await patch({
          action: 'submit_ai_assessment',
          version: result.session?.version,
          responses: {},
          writing_drafts: { task1 },
        }),
        204,
      );
      const saved = await read();
      assert.equal(saved.writing_state, task1 ? 'insufficient' : 'not_attempted');
      assert.equal(saved.session?.ai_evaluation?.writing.score, null);
      assert.equal(
        (
          await ctx.fixtures.query('SELECT 1 FROM placement_jobs WHERE attempt_id=$1', [
            result.attempt_id,
          ])
        ).rowCount,
        0,
      );
    },
  );
}
test('empty, unapproved or malformed private bank cannot create an attempt', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'fd-bank-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const invalid = '{"questions":[]}';
  const pin = createHash('sha256').update(invalid).digest('hex');
  const { ctx, student, read, patch } = await setup(t, {
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: dir,
    PLACEMENT_BANK_SHA256: pin,
  });
  const storage = ctx.app.get(R2StorageService);
  for (const text of [null, '{}', invalid]) {
    if (text) await storage.putText('placement/approved/v2/' + pin + '.json', text);
    assert.equal((await read()).ai_assessment_available, false);
    assert.equal(await patch(start), 503);
    assert.equal((await read()).session, null);
  }
  assert.equal(
    (await ctx.fixtures.query('SELECT 1 FROM placement_attempts WHERE student_id=$1', [student.id]))
      .rowCount,
    0,
  );
});
test('pilot off keeps legacy unavailability', async (t) => {
  const { patch, read } = await setup(t, { PLACEMENT_PILOT_ENABLED: 'false' });
  assert.equal(await patch(start), 503);
  assert.equal((await read()).session, null);
});

test('production cannot use the bundled development form', async () => {
  assert.equal(
    await readBank({
      NODE_ENV: 'production',
      PLACEMENT_PILOT_ENABLED: true,
      PLACEMENT_BANK_SHA256: undefined,
    }),
    null,
  );
});
test('private bank uses the pinned object once at start and resumes after storage disappears', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'fd-approved-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const text = JSON.stringify({ ...workplacePilotForm, theme_label: 'Private office form' });
  const pin = createHash('sha256').update(text).digest('hex');
  const { ctx, read, patch } = await setup(t, {
    R2_STORAGE_MODE: 'local',
    R2_LOCAL_DIR: dir,
    R2_KEY_PREFIX: 'development',
    PLACEMENT_BANK_SHA256: pin,
  });
  const storage = ctx.app.get(R2StorageService);
  const relativePath = 'placement/approved/v2/' + pin + '.json';
  await storage.putText(relativePath, text);
  assert.equal(await patch(start), 204);
  await storage.deleteObject(storage.buildKey(relativePath));
  assert.equal(await patch(start), 204);
  const first = await read();
  assert.equal(first.ai_exam?.theme_label, 'Private office form');
  assert.equal(first.exam_source, 'bank');
  assert.equal(first.form_version, 'v2-' + pin);
  assert.equal(
    await patch({
      action: 'submit_ai_assessment',
      version: first.session?.version,
      responses: { q1: 'a' },
    }),
    204,
  );
  assert.equal((await read()).attempt_id, first.attempt_id);
});
test('a changed snapshot cannot commit a submission, grading job or partial result', async (t) => {
  const { ctx, student, read, patch } = await setup(t);
  assert.equal(await patch(start), 204);
  const first = await read();
  await ctx.fixtures.query(
    "UPDATE first_conversation_assessments SET ai_exam_snapshot=jsonb_set(ai_exam_snapshot,'{theme_label}',to_jsonb('changed'::text)) WHERE student_id=$1",
    [student.id],
  );
  assert.equal(
    await patch({ action: 'submit_ai_assessment', version: first.session?.version, responses: {} }),
    409,
  );
  assert.equal((await read()).session?.submitted_at, null);
  assert.equal(
    (
      await ctx.fixtures.query('SELECT 1 FROM placement_submissions WHERE attempt_id=$1', [
        first.attempt_id,
      ])
    ).rowCount,
    0,
  );
});

test('private bank material stays out of subsequent AI prompts even after rollout stops', async (t) => {
  const owner = await setup(t);
  assert.equal(await owner.patch(start), 204);
  const issued = await owner.read();
  assert.equal(issued.exam_source, 'bank');
  const next = await setup(t, { PLACEMENT_PILOT_ENABLED: 'false' });
  const generation = t.mock.method(next.generator, 'generateUniqueExam', async () => {
    throw new AppError(503, 'AI_ASSESSMENT_UNAVAILABLE');
  });
  assert.equal(await next.patch(start), 503);
  const input = generation.mock.calls[0]?.arguments[0];
  assert.ok(input && issued.form_version);
  assert.equal(input.recentThemeKeys.includes(issued.form_version), false);
  assert.equal(
    input.recentStems.some((stem) => stem.includes('Visitor badges')),
    false,
  );
});
