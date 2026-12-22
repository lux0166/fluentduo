import { analyseStudy } from '../../scripts/placement-study/analysis';
import { version } from '../../scripts/placement-study/protocol';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allocate,
  days,
  times,
  rooms,
  objects,
  question,
  mark,
  chooseTask,
  summarize,
} from '../../scripts/placement-study/protocol';
import {
  tasksFor,
  evaluate,
} from '../../apps/api/src/modules/first-conversation/placement-verification.tasks';
import { compareNext } from '../../apps/api/src/modules/first-conversation/writing-comparison';
import type { AppConfig } from '../../apps/api/src/shared/config/app-config';

test('blocked allocation stays balanced and parallel forms change all answers', () => {
  for (let trial = 0; trial < 20; trial++) {
    const slots = allocate();
    assert.equal(slots.length, 10);
    for (const n of [4, 6, 8, 10]) {
      const current = slots.slice(0, n);
      assert.equal(current.filter((s) => s.arm === 'personal').length, n / 2);
      assert.equal(current.filter((s) => s.form === 0).length, n / 2);
    }
    for (const slot of slots) {
      for (let i = 0; i < 4; i++) {
        const pre = question(slot, i),
          post = question(slot, i + 4);
        assert.notEqual(pre.prompt, post.prompt);
        assert.equal(pre.spoken, i >= 2);
        assert.equal(mark(slot, i, pre.key).total, 4);
        assert.equal(mark(slot, i + 4, pre.key).total, 0);
      }
    }
  }
});
test('room no longer determines the document and all 40 speaking prompts differ', () => {
  const prompts = new Set<string>();
  const slots = allocate();
  for (const slot of slots) {
    const roomDocuments = new Map<number, Set<number>>();
    for (let i = 0; i < 8; i++) {
      const item = question(slot, i);
      const [day, time, room, document] = item.key;
      assert.ok(
        day !== undefined && time !== undefined && room !== undefined && document !== undefined,
      );
      assert.ok(item.prompt.includes(days[day] + (i % 4 === 2 ? ', ' : ' at ') + times[time]));
      assert.ok(item.prompt.toLowerCase().includes('room ' + rooms[room]?.toLowerCase()));
      assert.ok(item.prompt.includes('the ' + objects[document]));
      assert.deepEqual(item, question(slot, i));
      const documents = roomDocuments.get(room) ?? new Set<number>();
      documents.add(document);
      roomDocuments.set(room, documents);
      if (item.spoken) prompts.add(item.prompt);
    }
    assert.equal(roomDocuments.size, 4);
    for (const docs of roomDocuments.values()) assert.equal(docs.size, 2);
  }
  assert.equal(prompts.size, 40);
});

test('study scores blind information transfer separately from detail counts', async () => {
  const [slot] = allocate();
  assert.ok(slot);
  const fail = mark(slot, 0, [-1, -1, ...question(slot, 0).key.slice(2)]);
  assert.equal(fail.met, false);
  assert.equal(fail.total, 2);
  const pass = mark(slot, 0, [...question(slot, 0).key.slice(0, 2), -1, -1]);
  assert.equal(pass.met, true);
  assert.equal(pass.total, 2);
  assert.equal(await chooseTask([pass, pass, fail, fail]), 'confirm-aloud');
  assert.equal(await chooseTask([fail, fail, pass, pass]), 'read-changes');
  const summary = summarize([fail, fail, fail, fail, pass, pass, pass, pass]);
  assert.equal(summary.deltaDetails, 0);
  assert.equal(summary.deltaMet, 4);
  assert.throws(() => summarize([pass]));
  assert.throws(() => mark(slot, 0, [2, 7, 4, 3]));
  assert.throws(() => question(slot, 8));
});
test('listening is opt-in, separately scored and technical errors never count as failure', () => {
  assert.ok(!tasksFor({}).some((t) => t.skill === 'listening'));
  assert.ok(tasksFor({}, false, true).some((t) => t.skill === 'listening'));
  const task = {
    attempt_id: null,
    expected_revision: 0,
    phase: 'independent' as const,
    skill: 'listening' as const,
    task_version: 'listening-v1' as const,
    fields: { day: 'Wednesday', time: '11 AM', room: 'B', preparation: 'invoice' },
    support: [],
  };
  assert.equal(evaluate(task).correct, 4);
  assert.equal(evaluate({ ...task, technical_issue: true, fields: {} }).completed, null);
  assert.throws(() => evaluate({ ...task, task_version: 'reading-v1' }));
});
test('production and disabled pilots cannot even claim a writing comparison', async () => {
  for (const flags of [
    { NODE_ENV: 'production' },
    { PLACEMENT_DUAL_WRITING_ENABLED: false },
    { PLACEMENT_STUDENT_IDS: [] },
  ]) {
    const env = {
      NODE_ENV: 'development',
      PLACEMENT_DUAL_WRITING_ENABLED: true,
      PLACEMENT_STUDENT_IDS: ['test'],
      PLACEMENT_PILOT_ENABLED: true,
      PLACEMENT_RATERS_LIVE: true,
      PLACEMENT_WRITING_LIVE: true,
      AI_ENABLED: true,
      AI_EXECUTION_MODE: 'live',
      PLACEMENT_RATER_A_KEY: 'test',
      PLACEMENT_RATER_B_KEY: 'test',
      PLACEMENT_RATER_A_MODEL: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      PLACEMENT_RATER_B_MODEL: 'qwen/qwen4-35b-a3b',
      PLACEMENT_RATER_A_URL: 'https://integrate.api.nvidia.com/v1/chat/completions',
      PLACEMENT_RATER_B_URL: 'https://integrate.api.nvidia.com/v1/chat/completions',
      ...flags,
    };
    await compareNext(
      {
        query() {
          throw Error('No DB access allowed');
        },
      },
      env as AppConfig['env'],
    );
  }
});

test('study analysis computes paired gains, checks the assigned arm, and never pools rehearsal with participants', () => {
  const slots = allocate();
  // Deterministic in-memory arithmetic fixture. No interaction with collected data.
  const rows = slots.slice(0, 6).map((slot, i) => ({
    code: i.toString().padStart(8, '0'),
    slot,
    seconds: 480,
    target: 'read-changes',
    lesson: slot.arm === 'personal' ? 'read-changes' : 'standard',
    marks: Array.from({ length: 8 }, (_, j) => ({
      correct: [true, j >= 4 && (slot.arm === 'personal' || j === 4), true, false],
    })),
  }));
  const input = { version, mode: 'participants', slots, rows, withdrawals: 0 };
  const actual = analyseStudy(input, 'participants');
  assert.equal(actual.summary.differenceInMeanChangeOf16, 3);
  assert.equal(actual.summary.differenceInTasksMetOf4, 3);
  assert.equal(actual.summary.readingDifferenceOf8, 1);
  assert.equal(actual.summary.speakingDifferenceOf8, 2);
  assert.equal(actual.summary.personal.n, 3);
  assert.equal(actual.summary.standard.n, 3);
  assert.equal(
    analyseStudy({ ...input, rows: rows.slice(0, 5) }, 'participants').summary
      .differenceInMeanChangeOf16,
    null,
  );
  const mock = { ...input, mode: 'rehearsal' };
  assert.equal(analyseStudy(mock, 'rehearsal').summary.differenceInMeanChangeOf16, null);
  assert.throws(() => analyseStudy(mock, 'participants'));
  assert.throws(() => analyseStudy({ ...input, slots: slots.slice(1) }, 'participants'));
  assert.throws(() => analyseStudy({ ...input, version: 'workplace-transfer-v1' }, 'participants'));
  assert.throws(() =>
    analyseStudy({ ...input, slots: slots.map((s) => ({ ...s, variant: 0 })) }, 'participants'),
  );
  assert.throws(() =>
    analyseStudy(
      {
        ...input,
        rows: rows.map((r) => ({ ...r, slot: { ...r.slot, variant: (r.slot.variant + 1) % 10 } })),
      },
      'participants',
    ),
  );
  assert.throws(() =>
    analyseStudy({ ...input, rows: rows.map((x) => ({ ...x, seconds: 479 })) }, 'participants'),
  );
  assert.throws(() =>
    analyseStudy({ ...input, rows: rows.map((x) => ({ ...x, code: '00000001' })) }, 'participants'),
  );
});
