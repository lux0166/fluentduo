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
  'invalid_shape',
  'bad_quote',
  'criterion_gap',
  'recovery',
  'changed_consent',
  'delayed',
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
    let release!: () => void;
    const delayed = new Promise<void>((resolve) => {
      release = resolve;
    });
    let secondaryCalls = 0;
    const relay = new PlacementQaRelay(async (model, prompt) => {
      assert.ok(
        !prompt.user.includes(f.student.id) &&
          !prompt.user.includes(f.student.email) &&
          !prompt.user.includes('correct_answer'),
      );
      if (prompt.schemaName === 'placement_rating') {
        const evidence = JSON.parse(prompt.user);
        if (evidence.phase === 'after') {
          assert(!prompt.user.includes('sentinel') && !prompt.user.includes('Tuesday'));
          assert.equal(evidence.fields.length, 16);
          assert.deepEqual(
            evidence.fields.slice(-2).map((t: { correct: boolean }) => t.correct),
            [true, false],
          );
        } else {
          assert.equal(evidence.fields.length, 12);
          const contract = JSON.parse(JSON.stringify(prompt.jsonSchema));
          assert.deepEqual(
            contract.properties.evidence_ids.items.enum,
            evidence.fields.map((item: { id: string }) => item.id),
          );
          assert.equal(contract.properties.evidence_ids.uniqueItems, undefined);
          assert.equal(contract.properties.skill.const, 'reading');
          assert.equal(contract.properties.next_task_id.const, 'verify-office-reading');
        }
      }
      calls.push(prompt.schemaName);
      if (prompt.schemaName === 'placement_writing_v1' && model.startsWith('qwen/')) {
        secondaryCalls++;
        if (mode === 'delayed') await delayed;
        if ((mode === 'recovery' || mode === 'changed_consent') && secondaryCalls === 1)
          throw Error('deadline');
      }
      if (
        mode === 'offline' ||
        (mode === 'primary_down' && model.startsWith('nvidia/')) ||
        (mode === 'secondary_down' && model.startsWith('qwen/'))
      )
        throw Error('no route');
      if (mode === 'revoked') await consent(false);
      if (mode === 'pair' && prompt.schemaName === 'placement_writing_v1')
        assert.match(prompt.system, /office-writing-qa-v4/);
      const c = {
        score: model.startsWith('nvidia/') ? 54 : mode === 'criterion_gap' ? 54 : 42,
        source: 1,
      };
      const e = {
        criteria: {
          task_achievement: c,
          coherence: c,
          lexical_resource:
            mode === 'criterion_gap' && model.startsWith('qwen/') ? { ...c, score: 30 } : c,
          grammar_accuracy: c,
        },
      };
      const parsedContent =
        prompt.schemaName === 'placement_rating'
          ? {
              skill: 'reading',
              prediction: 'insufficient',
              priority: null,
              evidence_ids:
                JSON.parse(prompt.user).phase === 'after'
                  ? ['reading-day', 'reading-time', 'revision-day', 'revision-time']
                  : [JSON.parse(prompt.user).fields[0].id],
              next_task_id: 'verify-office-reading',
              reason_vi: 'Cần thêm bằng chứng.',
            }
          : {
              task1_evaluation: e,
              task2_evaluation: e,
            };
      if (prompt.schemaName === 'placement_writing_v1' && model.startsWith('qwen/')) {
        if (mode === 'invalid_shape') return { model, parsedContent: { unsafe: 'private' } };
        if (mode === 'bad_quote')
          return {
            model,
            parsedContent: {
              ...parsedContent,
              task1_evaluation: {
                criteria: { ...e.criteria, task_achievement: { score: 42, source: 999 } },
              },
            },
          };
      }
      return { model: mode === 'wrong_model' ? 'other' : model, parsedContent };
    });
    await ctx.fixtures.query(PlacementQaRelay.bootstrap);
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
      Promise.all([
        worker.runNext('grade_writing', id),
        worker.runNext('qa_compare_writing', id),
        raters.run(id, 'before', 'reading'),
      ]);
    await run();
    assert.equal(calls.length, 0);
    await consent(true);
    env.PLACEMENT_STUDENT_IDS = [];
    await run();
    assert.equal(calls.length, 0);
    env.PLACEMENT_STUDENT_IDS = [f.student.id];
    const score = async () =>
      (
        await ctx.db.query<{ status: string; score: number }>(
          "SELECT writing_status AS status,(ai_evaluation#>>'{writing,score}')::int AS score FROM first_conversation_assessments WHERE active_attempt_id=$1",
          [id],
        )
      ).rows[0];
    if (mode === 'delayed') {
      const secondary = worker.runNext('qa_compare_writing', id);
      try {
        await worker.runNext('grade_writing', id);
        assert.equal((await score())?.score, 54);
        assert.equal(await worker.qaComparison(id), null);
      } finally {
        release();
        await secondary;
      }
      assert.equal((await worker.qaComparison(id))?.difference, 12);
      return;
    }
    await run();
    if (mode === 'recovery' || mode === 'changed_consent') {
      assert.equal((await score())?.score, 54);
      assert.equal(await worker.qaComparison(id), null);
      await run();
      assert.equal(secondaryCalls, 1);
      if (mode === 'changed_consent') {
        await consent(false);
        await consent(true);
      }
      await ctx.fixtures.query(
        "update placement_jobs set run_after=now() where attempt_id=$1 and kind='qa_compare_writing'",
        [id],
      );
      await Promise.all([run(), run()]);
      assert.equal(secondaryCalls, mode === 'recovery' ? 2 : 1);
      assert.equal(
        (await worker.qaComparison(id))?.difference ?? null,
        mode === 'recovery' ? 12 : null,
      );
      assert.equal(calls.filter((x) => x === 'placement_writing_v1').length, secondaryCalls + 1);
      assert.equal((await score())?.score, 54);
      return;
    }
    const ratings = await ctx.db.query('select * from placement_ratings where attempt_id=$1', [id]);
    if (mode === 'bad_quote' || mode === 'invalid_shape') {
      const row = (
        await ctx.db.query<{ last_error_code: string }>(
          "select last_error_code from placement_jobs where attempt_id=$1 and kind='qa_compare_writing'",
          [id],
        )
      ).rows[0];
      assert.equal(
        row?.last_error_code,
        mode === 'bad_quote' ? 'QA_QUOTE_MISMATCH' : 'QA_OUTPUT_SCHEMA',
      );
      assert.equal((await score())?.score, 54);
      assert.equal(await worker.qaComparison(id), null);
      return;
    }
    if (mode === 'criterion_gap') {
      const pair = await worker.qaComparison(id);
      assert.equal(pair?.maxCriterionGap, 24);
      assert.equal(pair?.review, 'priority');
      assert.equal(pair?.requiresTeacher, true);
      return;
    }
    if (mode === 'pair') {
      assert.equal((await score())?.score, 54);
      assert.equal((await worker.qaComparison(id))?.difference, 12);
      const saved = await ctx.db.query(
        "select ai_evaluation->'writing' as writing from first_conversation_assessments where active_attempt_id=$1",
        [id],
      );
      const text = JSON.stringify(saved.rows[0]?.writing);
      assert.doesNotMatch(text, /Có ví dụ trong bài|Hãy làm rõ mốc|Hãy nêu rõ thời gian/);
      assert.match(text, /Chưa xác minh/);
      assert.equal((await worker.qaComparison(id))?.missingExcerpts, 16);
      assert.match(text, /trùng/);
      assert.equal(ratings.rowCount, 2);
      await run();
      assert.equal(calls.length, 4);
      assert.equal((await worker.qaComparison(id))?.review, 'priority');
      await f.observe('reading', false);
      await raters.run(id, 'after', 'reading');
      assert.equal(calls.length, 4);
      await f.observe('speaking', true);
      const probe = relay.recordRevisionTask(id, { day: 'Tuesday', time: 'sentinel' });
      assert.deepEqual(probe, { day: true, time: false });
      assert.throws(() => relay.recordRevisionTask(id, { day: 'Tuesday', time: '15:30' }));
      await raters.run(id, 'after', 'reading');
      assert.equal(calls.length, 6);
      await raters.run(id, 'after', 'reading');
      assert.equal(calls.length, 6);
      const verified = await ctx.db.query(
        "select 1 from placement_ratings where attempt_id=$1 and phase='after' and prompt_version='qa-office-revision-v1'",
        [id],
      );
      assert.equal(verified.rowCount, 2);
    } else if (mode === 'primary_down' || mode === 'secondary_down') {
      if (mode === 'secondary_down') assert.equal((await score())?.score, 54);
      else assert.notEqual((await score())?.status, 'scored');
      assert.equal(await worker.qaComparison(id), null);
      assert.equal(ratings.rowCount, 1);
    } else {
      assert.ok(calls.length > 0);
      assert.notEqual((await score())?.status, 'scored');
      assert.equal(await worker.qaComparison(id), null);
      assert.equal(ratings.rowCount, 0);
    }
  });
}
