import assert from 'node:assert/strict';
import { test } from 'node:test';
import { testApp } from '../helpers/test-app';
import { placementClass } from '../helpers/placement-class';
import { PlacementJobsService } from '../../apps/api/src/modules/first-conversation/placement-jobs.service';
import { PlacementRatersService } from '../../apps/api/src/modules/first-conversation/placement-raters.service';
import { PlacementSimulators } from '../../apps/api/src/modules/first-conversation/placement-simulators';
import { PCE_STAGE1_TRIGGER } from '../../apps/api/src/modules/first-conversation/first-conversation.schemas';
import { PlacementQaRelay } from '../../apps/api/src/modules/first-conversation/placement-qa-relay';
import { workerEnabled } from '../../apps/api/src/modules/first-conversation/placement-queue';

for (const mode of [
  'pair',
  'revoked',
  'wrong_model',
  'offline',
  'primary_down',
  'secondary_down',
] as const) {
  test('isolated placement relay: ' + mode, async (t) => {
    const ctx = await testApp(process.env, {
      AI_ENABLED: 'false',
      AI_EXECUTION_MODE: 'disabled',
      R2_STORAGE_MODE: 'disabled',
      FIRST_CONVERSATION_ENABLED: 'true',
      FIRST_CONVERSATION_ASSESSMENT_ENABLED: 'true',
      PLACEMENT_PILOT_ENABLED: 'true',
      PLACEMENT_EVIDENCE_ENABLED: 'true',
      PLACEMENT_WORKER_ENABLED: 'false',
    });
    t.after(() => ctx.close());
    const f = await placementClass(ctx, true, {
      task1:
        'Dear colleagues, could we move the team meeting from Monday to Tuesday because of my appointment? Please confirm your availability.',
      task2:
        'I would try a board to make the work easier. We could measure the results by counting mistakes.',
    });
    const env = ctx.config.env;
    Object.assign(env, {
      NODE_ENV: 'production',
      PLACEMENT_ISOLATED_QA: true,
      APP_ORIGIN: 'https://127.0.0.1:59495',
      DATABASE_URL: 'postgresql://qa@127.0.0.1:57915/fd_placement_qa',
      PLACEMENT_STUDENT_IDS: [f.student.id],
      PLACEMENT_CHALLENGE_STUDENT_IDS: [f.student.id],
      PLACEMENT_BANK_SHA256: 'a'.repeat(64),
      BILLING_COLLECTION_ENABLED: false,
    });
    const calls: string[] = [];
    const consent = (allowed: boolean) =>
      ctx.fixtures.query(
        'INSERT INTO ai_consents(enrollment_id,student_id,allowed,version,updated_by) VALUES($1,$2,$3,1,$2) ON CONFLICT(enrollment_id) DO UPDATE SET allowed=$3, version=ai_consents.version+1',
        [f.enrollment, f.student.id, allowed],
      );
    const relay = new PlacementQaRelay(async (model, prompt) => {
      assert.ok(
        !prompt.user.includes(f.student.id) &&
          !prompt.user.includes(f.student.email) &&
          !prompt.user.includes('correct_answer'),
      );
      calls.push(prompt.schemaName);
      if (
        mode === 'offline' ||
        (mode === 'primary_down' && model.startsWith('nvidia/')) ||
        (mode === 'secondary_down' && model.startsWith('qwen/'))
      )
        throw Error('no route');
      if (mode === 'revoked') await consent(false);
      const c = { score: model.startsWith('nvidia/') ? 54 : 42, note_vi: 'Có ví dụ trong bài.' };
      const e = {
        criteria: { task_achievement: c, coherence: c, lexical_resource: c, grammar_accuracy: c },
        feedback_vi: 'Hãy làm rõ mốc thời gian.',
      };
      const parsedContent =
        prompt.schemaName === 'placement_rating'
          ? {
              skill: 'reading',
              prediction: 'insufficient',
              priority: null,
              evidence_ids: [JSON.parse(prompt.user).fields[0].id],
              next_task_id: 'verify-office-reading',
              reason_vi: 'Cần thêm bằng chứng.',
            }
          : {
              task1_evaluation: e,
              task2_evaluation: e,
              corrections: [],
              overall_writing_feedback_vi: 'Hãy nêu rõ thời gian.',
            };
      return { model: mode === 'wrong_model' ? 'other' : model, parsedContent };
    });
    const raters = new PlacementRatersService(ctx.db, ctx.config, relay);
    const worker = new PlacementJobsService(
      ctx.db,
      ctx.config,
      ctx.app.get(PlacementSimulators),
      ctx.app.get(PCE_STAGE1_TRIGGER),
      raters,
      relay,
    );
    const id = f.attempt();
    assert.equal(workerEnabled(ctx.config), false);
    assert.equal(ctx.app.get(PlacementRatersService).enabled(), false);
    assert.equal(await worker.claimJob('stage1_preview', id), null);
    assert.equal(await worker.claimJob('grade_writing'), null);
    await worker.schedule(id);
    const run = () =>
      Promise.all([worker.runNext('grade_writing', id), raters.run(id, 'before', 'reading')]);
    await run();
    assert.equal(calls.length, 0);
    await consent(true);
    env.PLACEMENT_STUDENT_IDS = [];
    await run();
    assert.equal(calls.length, 0);
    env.PLACEMENT_STUDENT_IDS = [f.student.id];
    await run();
    const score = async () =>
      (
        await ctx.db.query<{ status: string; score: number }>(
          "SELECT writing_status AS status,(ai_evaluation#>>'{writing,score}')::int AS score FROM first_conversation_assessments WHERE active_attempt_id=$1",
          [id],
        )
      ).rows[0];
    const ratings = await ctx.db.query('select * from placement_ratings where attempt_id=$1', [id]);
    if (mode === 'pair') {
      assert.equal((await score())?.score, 54);
      assert.equal(relay.comparison?.difference, 12);
      assert.equal(ratings.rowCount, 2);
      await run();
      assert.equal(calls.length, 4);
    } else if (mode === 'primary_down' || mode === 'secondary_down') {
      if (mode === 'secondary_down') assert.equal((await score())?.score, 54);
      else assert.notEqual((await score())?.status, 'scored');
      assert.equal(relay.comparison, null);
      assert.equal(ratings.rowCount, 1);
    } else {
      assert.ok(calls.length > 0);
      assert.notEqual((await score())?.status, 'scored');
      assert.equal(relay.comparison, null);
      assert.equal(ratings.rowCount, 0);
    }
  });
}
