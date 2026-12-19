import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname, basename } from 'node:path';
import {
  allocate,
  summarizePilot,
  renderReport,
  type PilotRow,
} from '../../scripts/placement-pilot-report';
import { rehearse, prepare, advance, notice } from '../../scripts/placement-pilot-kit';

function sandbox(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'fluentduo-pilot-'));
  t.after(() => {
    assert.equal(dirname(resolve(dir)), resolve(tmpdir()));
    assert.ok(basename(dir).startsWith('fluentduo-pilot-'));
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

test('balancedOrder: all four sequences and private direction-specific messages for 6 to 10 learners', () => {
  for (const n of [6, 7, 8, 9, 10]) {
    const ids = Array.from({ length: n }, (_, i) => i.toString(16).padStart(8, '0'));
    const plan = allocate(ids);
    const counts = [0, 1, 2, 3].map((index) => plan.filter((x) => x.order === index).length);
    assert.ok(Math.max(...counts) - Math.min(...counts) <= 1);
    assert.equal(new Set(plan.map((x) => x.listener)).size, n);
    assert.equal(new Set(plan.map((x) => x.group)).size, Math.floor(n / 2));
    assert.ok(
      plan.every(
        (x) => x.id !== x.listener && plan.some((y) => y.id === x.listener && x.group === y.group),
      ),
    );
    const tasks = ['A', 'B', ...plan.flatMap((x) => [x.verify, x.reference, x.transfer])];
    const cards = tasks.map(notice);
    assert.equal(new Set(cards.map((x) => x.day + x.time)).size, tasks.length);
    assert.ok(
      Math.max(...cards.map((x) => x.text.length)) - Math.min(...cards.map((x) => x.text.length)) <
        28,
    );
  }
});
test('agreementIsNotAccuracy: six pairs of verdicts, four agree including one shared error, four of eight covered', async (t) => {
  const dir = sandbox(t);
  const rows = await rehearse(dir, 8);
  const summary = summarizePilot(rows);
  const group = summary.reading.C0.before;
  assert.deepEqual(group.agreement, { n: 4, total: 6, rate: 4 / 6 });
  assert.deepEqual(group.bothWrong, { n: 1, total: 6, rate: 1 / 6 });
  assert.equal(group.methods.joint.coverage.rate, 0.5);
  assert.equal(group.methods.joint.accuracy.rate, 0.75);
  assert.equal(group.review.rate, 0.5);
  assert.equal(group.aRightOnly + group.bRightOnly, 2);
  assert.equal(group.common.n, 4);
  assert.equal(group.methods.rule.accuracy.total, 8);
  assert.equal(group.methods.A.errors, 1);
  assert.equal(group.methods.B.insufficient, 1);
  const replay = JSON.parse(readFileSync(join(dir, 'rows.json'), 'utf8')) as PilotRow[];
  assert.equal(renderReport(summarizePilot(replay)), readFileSync(join(dir, 'report.md'), 'utf8'));
  assert.match(renderReport(summary), /MÔ PHỎNG/);
  assert.doesNotMatch(renderReport(summary), new RegExp(rows[0]?.person.id ?? 'absent'));
});
test('noLeakage: reject duplicated tasks, wrong condition, tampered freezes and unapproved fields', async (t) => {
  const rows = await rehearse(sandbox(t), 8);
  const reject = (mutate: (r: PilotRow) => void) => {
    const copy = structuredClone(rows);
    const first = copy[0];
    assert.ok(first);
    mutate(first);
    assert.throws(() => summarizePilot(copy));
  };
  reject((r) => {
    r.person.reference = r.person.verify;
  });
  reject((r) => {
    r.C0.usedAI = true;
  });
  reject((r) => {
    r.C1.form = r.C0.form;
  });
  reject((r) => {
    r.C0.before = r.C1.before;
  });
  reject((r) => {
    r.C0.after = r.C0.before;
  });
  reject((r) => {
    r.C0.before.A.prediction = 'insufficient';
  });
  reject((r) => {
    r.person.listener = r.person.id;
  });
  reject((r) => {
    Object.assign(r.C1.before, { reference: '1111' });
  });
  reject((r) => {
    Object.assign(r, { email: 'test@example.invalid' });
  });
  reject((r) => {
    r.protocol.modelB = r.protocol.modelA;
  });
  reject((r) => {
    r.protocol.mode = 'study';
  });
  assert.throws(() => summarizePilot([...rows, ...rows]));
});
test('coverageAndWeights: missing predictions, zero denominators and reversal on identical comparisons', async (t) => {
  const empty = summarizePilot([]).reading.C1.after;
  assert.equal(empty.methods.A.accuracy.rate, null);
  assert.equal(empty.common.loss.A[0], null);
  const s = summarizePilot(await rehearse(sandbox(t), 8));
  const p = s.reading.C1.before.pairs['A/B'];
  assert.equal(p.n, 8);
  assert.deepEqual(p.loss.A, [3 / 8, 5 / 8, 4 / 8]);
  assert.deepEqual(p.loss.B, [3 / 8, 4 / 8, 5 / 8]);
  assert.equal(p.reversal, true);
  assert.ok(s.changes.C1.A.worse > 0);
  assert.ok(s.reading.C1.after.methods.A.notRun > 0);
  assert.equal(
    s.changes.C1.A.better + s.changes.C1.A.worse + s.changes.C1.A.same + s.changes.C1.A.excluded,
    8,
  );
});
test('pairNotIndependent: repeated observations are not people, technical failures are not zero scores', async (t) => {
  const s = summarizePilot(await rehearse(sandbox(t), 9));
  assert.equal(s.people, 9);
  assert.equal(s.groups, 4);
  assert.equal(s.pairs, 3);
  assert.equal(s.triads, 1);
  assert.equal(s.speaking.length, 9);
  assert.equal(s.outcomes.referenceSpeaking.technical, 1);
  assert.equal(s.outcomes.referenceSpeaking.completion.total, 7);
  assert.equal(s.outcomes.referenceSpeaking.details.total, 28);
  assert.equal(s.outcomes.referenceSpeaking.missing, 1);
  assert.equal(s.outcomes.referenceReading.completion.total, 9);
  assert.equal(s.personalization.lesson.total, 7);
});
test('workflow blocks opening the independent reference before sealing and detects a changed record', async (t) => {
  const dir = sandbox(t);
  prepare(dir, 6);
  assert.ok(!existsSync(join(dir, 'reference')));
  await assert.rejects(advance(dir, 'seal-after'));
  assert.ok(!existsSync(join(dir, 'reference')));
  assert.throws(() => prepare(dir, 6));
  const demo = sandbox(t);
  await rehearse(demo, 6);
  const path = join(demo, 'sealed-before.json');
  writeFileSync(path, '{}');
  await assert.rejects(advance(demo, 'report'));
});

test('parallel tasks change day and time for a given learner', () => {
  for (let i = 0; i < 10; i++) {
    const series = ['V', 'R', 'T'].map((p) => notice(p + i));
    for (const field of ['day', 'time'] as const)
      assert.equal(new Set(series.map((x) => x[field])).size, 3);
  }
});
test('offline session produces no AI verdicts and no invented costs, including when replayed', async (t) => {
  const dir = sandbox(t);
  prepare(dir, 7);
  for (const step of [
    'blind-before',
    'seal-before',
    'blind-after',
    'seal-after',
    'transfer',
    'finish',
  ] as const)
    await advance(dir, step);
  const rows = await advance(dir, 'report');
  assert.ok(rows);
  const s = summarizePilot(rows);
  assert.equal(s.reading.C1.before.methods.A.accuracy.rate, null);
  assert.equal(s.reading.C0.after.methods.B.notRun, 7);
  assert.equal(s.reading.C0.after.methods.B.costMicros, null);
  assert.equal(s.reading.C0.after.methods.B.meanMs, null);
  assert.equal(s.personalization.teacher.total, 0);
});
test('no prediction from entirely missing evidence and no disclosure in the individual prompt', async (t) => {
  const dir = sandbox(t);
  prepare(dir, 6, 'model-1', 'model-2');
  await advance(dir, 'blind-before');
  const path = join(dir, 'votes-before.json');
  const votes = JSON.parse(readFileSync(path, 'utf8'));
  const payload = JSON.parse(
    readFileSync(join(dir, 'blind-before', votes[0].key + '.json'), 'utf8'),
  );
  assert.deepEqual(Object.keys(payload).sort(), ['online', 'prompt', 'supervised']);
  Object.assign(votes[0].A, { status: 'ok', prediction: 'pass' });
  writeFileSync(path, JSON.stringify(votes));
  await assert.rejects(advance(dir, 'seal-before'));
  assert.ok(!existsSync(join(dir, 'verify')));
});

test('partners never see the same answer for either required field when changing roles', () => {
  for (let n = 6; n <= 10; n++) {
    const plan = allocate(Array.from({ length: n }, (_, i) => i.toString().padStart(8, '0')));
    for (const person of plan) {
      const listener = plan.find((other) => other.id === person.listener);
      assert.ok(listener);
      for (const phase of ['verify', 'reference', 'transfer'] as const) {
        const a = notice(person[phase]),
          b = notice(listener[phase]);
        assert.notEqual(a.day, b.day);
        assert.notEqual(a.time, b.time);
      }
    }
  }
});

test('only paired verified evidence can support a change even when AI supplied both verdicts', async (t) => {
  const dir = sandbox(t);
  prepare(dir, 6, 'A-1', 'B-2');
  function editRows(file: string, fn: (r: Record<string, unknown>, i: number) => void) {
    const path = join(dir, file + '.json');
    const data = JSON.parse(readFileSync(path, 'utf8'));
    data.forEach(fn);
    writeFileSync(path, JSON.stringify(data));
  }
  editRows('online', (r) => Object.assign(r.C0 as object, { score: '1101' }));
  for (const phase of ['before', 'after'] as const) {
    await advance(dir, phase === 'before' ? 'blind-before' : 'blind-after');
    editRows('votes-' + phase, (r, i) => {
      if (i % 2 === 0)
        Object.assign(r.A as object, {
          status: 'ok',
          prediction: phase === 'before' ? 'fail' : 'pass',
        });
    });
    await advance(dir, phase === 'before' ? 'seal-before' : 'seal-after');
    if (phase === 'before')
      editRows('verify', (r, i) => {
        r.reading = i === 0 ? 'tech' : i === 1 ? 'missing' : '1111';
      });
  }
  editRows('reference', (r) => {
    r.reading = '1111';
  });
  await advance(dir, 'transfer');
  writeFileSync(join(dir, 'audit.json'), JSON.stringify({ withdrawals: 1, deviations: 2 }));
  await advance(dir, 'finish');
  const rows = await advance(dir, 'report');
  assert.ok(rows);
  const s = summarizePilot(rows);
  assert.equal(s.changes.C0.A.better, 4);
  assert.equal(s.changes.C0.A.excluded, 2);
  assert.equal(s.changes.C0.A.unverified, 2);
  assert.deepEqual(s.audit, { withdrawals: 1, deviations: 2 });
  assert.match(renderReport(s), /Bỏ cuộc 1/);
});
test('tampering with seal time is rejected and unavailable sample teachers stay unmatched', async (t) => {
  const rows = await rehearse(sandbox(t), 8);
  const s = summarizePilot(rows);
  assert.ok(s.personalization.unmatched > 0);
  assert.ok(s.personalization.teacher.n < s.personalization.teacher.total);
  const r = rows[0];
  assert.ok(r);
  assert.ok(Date.parse(r.C0.before.sealedAt) <= Date.parse(r.C0.after.sealedAt));
  r.C0.before.sealedAt = '2000-01-01T00:00:00.000Z';
  assert.throws(() => summarizePilot(rows));
});
test('reject a speaking recommendation from a reading-only rater', async (t) => {
  const dir = sandbox(t);
  prepare(dir, 6, 'model-A', 'model-B');
  await advance(dir, 'blind-before');
  const file = join(dir, 'votes-before.json');
  const data = JSON.parse(readFileSync(file, 'utf8'));
  Object.assign(data[0].A, { status: 'ok', prediction: 'insufficient', priority: 'speaking' });
  writeFileSync(file, JSON.stringify(data));
  await assert.rejects(advance(dir, 'seal-before'));
});
