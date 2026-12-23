import {
  withRaterFallback,
  fallbackModel,
} from '../../apps/api/src/modules/first-conversation/placement-fallback';
import { parseOpenAiSsePayload } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { prepareSubmitted } from '../../apps/api/src/modules/first-conversation/dual-writing.policy';
import {
  expectedAnswersForAiExam,
  buildFixtureAiExam,
  pickFreshThemeSeed,
} from '../../apps/api/src/modules/first-conversation/ai-assessment.policy';

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  writing,
  prepare,
  review,
  models,
  type Send,
} from '../../apps/api/src/modules/first-conversation/dual-writing.policy';

const student = '811a9de0-015d-4da4-91c4-8d489df2b27d';
const allowed = new Set([student]);
const draft =
  'Please contact test@example.invalid to check our progress. We can deliver the report on Friday. The team will review it before then. Could you please confirm the new time? ';
const raw = {
  student,
  attempt: 'caec54ca-e8cb-4244-904c-b373a9246754',
  revision: 2,
  tasks: ['task1', 'task2'].map((id) => ({
    id,
    prompt_en: 'Reply with an updated schedule.',
    min_words: 30,
    max_words: 160,
  })),
  drafts: {
    task1:
      draft +
      'Thank you for coordinating this change with the entire team before the release on Friday afternoon.',
    task2: draft.repeat(3),
  },
  reading: Array.from({ length: 12 }, (_, i) => ({
    section: i < 8 ? 'reading_single' : 'reading_double',
    answered: true,
    correct: i !== 2,
  })),
  official: 92,
};
const data = prepare(raw, allowed);
function result(base: number) {
  const criteria = {
    task_achievement: { score: base, source: 1 },
    coherence: { score: base, source: 2 },
    lexical_resource: { score: base, source: 3 },
    grammar_accuracy: { score: base, source: 4 },
  };
  return { task1: criteria, task2: criteria };
}
const reading = { prediction: 'pass', evidence_ids: ['r1', 'r3'] };
test('scope and draft changes invalidate the prior review', () => {
  assert.throws(() => prepare(raw, new Set()));
  assert.throws(() => prepare({ ...raw, tasks: [raw.tasks[0], raw.tasks[0]] }, allowed));
  assert.throws(() => prepare({ ...raw, reading: [] }, allowed));
  assert.notEqual(data.key, prepare({ ...raw, revision: 3 }, allowed).key);
  assert.notEqual(
    data.key,
    prepare({ ...raw, drafts: { ...raw.drafts, task2: 'A new draft.' } }, allowed).key,
  );
});
test('both raters get identical isolated inputs, never identity, prior scores or the other rating', async () => {
  const prompts: string[] = [];
  const send: Send = async (model, prompt) => {
    const text = prompt.user;
    assert.ok(
      !text.includes('example.invalid') && !text.includes(student) && !text.includes('official'),
    );
    if (prompt.schemaName === 'placement_rating') {
      assert.ok(!text.includes('report'));
      return { model, parsedContent: reading };
    }
    if (prompt.schemaName === 'placement_sources_v1')
      return {
        model,
        parsedContent: { task1: { task_achievement: 0 }, task2: { task_achievement: 0 } },
      };
    prompts.push(text);
    assert.ok(!text.includes('correct'));
    return { model, parsedContent: result(model === models[0] ? 80 : 70) };
  };
  const r = await review(data, send);
  assert.equal(prompts.length, 2);
  assert.equal(prompts[0], prompts[1]);
  assert.equal(r.complete, true);
  assert.equal(r.gap, 10);
  assert.equal(r.review, 'priority');
  assert.equal(r.readingAgreement, true);
  assert.ok((r.missingSources ?? 0) > 0);
  assert.ok(!JSON.stringify(r).includes('report'));
});
test('reject model aliases, mismatched citations and transport failure without averaging', async () => {
  for (const fail of ['alias', 'citation', 'network']) {
    const r = await review(data, async (model, p) => {
      if (model === models[0])
        return { model, parsedContent: p.schemaName === 'placement_rating' ? reading : result(78) };
      if (fail === 'network') throw Error('provider');
      const invalid = result(82);
      if (fail === 'citation') invalid.task1.coherence.source = 999;
      return {
        model: fail === 'alias' ? models[0] : model,
        parsedContent:
          p.schemaName === 'placement_rating' ? { ...reading, evidence_ids: ['r42'] } : invalid,
      };
    });
    assert.equal(r.complete, false);
    assert.equal(r.models[0]?.writing?.score, 78);
    assert.equal(r.models[1]?.reading, null);
    assert.equal(r.gap, null);
    assert.ok(r.requiresTeacher && !r.officialScoreChanged);
  }
});
test('unscorable drafts skip writing without suppressing reading', async () => {
  let calls = 0;
  const r = await review(
    prepare({ ...raw, drafts: { task1: '', task2: draft } }, allowed),
    async (model, p) => {
      calls++;
      assert.equal(p.schemaName, 'placement_rating');
      return { model, parsedContent: reading };
    },
  );
  assert.equal(calls, 2);
  assert.equal(r.complete, false);
  assert.equal(r.review, 'priority');
});
test('use 40/60 weighting, flag a criterion gap even when totals agree, and never confirm placement', async () => {
  const long =
    'The team will send the updated schedule by tomorrow morning for your approval. Please review our plan and confirm the deadline before Friday afternoon. If travel is difficult, we can arrange a remote session to cover the proposed changes. We would also appreciate a contact for the logistics team so that we can send the updated agenda before the next available meeting and share the attached report with them.';
  const clean = prepare({ ...raw, drafts: { task1: long, task2: long } }, allowed);
  for (const disagree of [false, true]) {
    const r = await review(clean, async (model, p) => {
      if (p.schemaName === 'placement_rating') return { model, parsedContent: reading };
      const marks = { task1: result(70).task1, task2: result(80).task2 };
      if (disagree && model === models[1]) {
        marks.task1.coherence.score = 90;
        marks.task1.lexical_resource.score = 50;
      }
      return { model, parsedContent: marks };
    });
    assert.equal(r.models[0]?.writing?.score, 76);
    assert.equal(r.gap, 0);
    assert.equal(r.missingSources, 0);
    assert.equal(r.review, disagree ? 'priority' : 'standard');
    assert.equal(r.requiresTeacher, true);
  }
});

test('use displayed option keys for all twelve reading rows, without disclosing the key', () => {
  const exam = buildFixtureAiExam({
    themeSeed: pickFreshThemeSeed({ goal: 'work' }, [], () => 0),
    generationId: raw.attempt,
    generatedAt: new Date().toISOString(),
  });
  const keys = expectedAnswersForAiExam(exam, student);
  const reading = exam.questions.slice(14, 26).map((q) => ({
    id: q.id,
    section: q.section,
    correct_answer: q.correct_answer,
    selected: keys[q.id],
  }));
  assert.ok(reading.some((q) => q.selected !== q.correct_answer));
  const perfect = prepareSubmitted({ ...raw, reading }, allowed);
  assert.equal(perfect.fields.filter((f) => f.correct).length, 12);
  assert.ok(!JSON.stringify(perfect.fields).includes('correct_answer'));
  assert.throws(() =>
    prepareSubmitted({ ...raw, reading: reading.map(() => reading[0]) }, allowed),
  );
  assert.throws(() => prepareSubmitted({ ...raw, reading }, new Set()));
  const partial = prepareSubmitted(
    {
      ...raw,
      reading: reading.map((q, i) =>
        i === 0
          ? { ...q, selected: null }
          : i === 1
            ? { ...q, selected: q.selected === 'a' ? 'b' : 'a' }
            : q,
      ),
    },
    allowed,
  );
  assert.equal(partial.fields.filter((f) => f.correct).length, 10);
  assert.equal(partial.fields[0]?.answered, false);
  assert.equal(partial.fields[1]?.answered, true);
});
test('limit each model citation to the sentences of its own task at generation and validation', async () => {
  let checked = 0;
  const r = await review(data, async (model, p) => {
    if (p.schemaName === 'placement_rating') return { model, parsedContent: reading };
    const schema = JSON.parse(JSON.stringify(p.jsonSchema));
    for (const t of data.tasks) {
      const source = schema.properties[t.id].properties.grammar_accuracy.properties.source;
      assert.deepEqual(source.enum, [0, ...t.sentences.map((s) => s.id)]);
    }
    checked++;
    return { model, parsedContent: result(76) };
  });
  assert.equal(checked, 2);
  assert.equal(r.complete, true);
  assert.equal(r.review, 'priority');
});

test('verified streaming rejects aliases, provider errors, malformed chunks and unfinished responses', () => {
  const frame = (name: string, reason: string | null = null) =>
    'data: ' +
    JSON.stringify({
      model: name,
      choices: [{ index: 0, delta: { content: reason ? '' : '{}' }, finish_reason: reason }],
    }) +
    '\n\n';
  const id = models[1],
    text = frame(id),
    stop = frame(id, 'stop'),
    done = 'data: [DONE]\n\n';
  assert.equal(parseOpenAiSsePayload(text + stop + done, id).content, '{}');
  for (const s of [
    frame('alias') + stop + done,
    text + frame('alias', 'stop') + done,
    text + stop,
    text + done,
    text + frame(id, 'length') + done,
    'data: {bad}\n' + text + stop + done,
    text + 'data: {"error":{}}\n' + stop + done,
    text + stop + done + text,
  ]) {
    assert.throws(() => parseOpenAiSsePayload(s, id), { code: 'AI_INVALID_OUTPUT' });
  }
  assert.equal(parseOpenAiSsePayload('data: invalid\n' + text).content, '{}');
});
test('a slow writing response does not block the second reading request, at most two calls in flight', async () => {
  let concurrent = 0,
    peak = 0,
    startedBeforeCompletion = false,
    finished = false;
  let release = () => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const r = await review(data, async (model, p) => {
    concurrent++;
    peak = Math.max(peak, concurrent);
    if (model === models[1] && p.schemaName === 'placement_writing_v1') {
      const timer = setTimeout(release, 100);
      await wait;
      clearTimeout(timer);
      finished = true;
    }
    if (model === models[1] && p.schemaName === 'placement_rating') {
      startedBeforeCompletion = !finished;
      release();
    }
    concurrent--;
    return { model, parsedContent: p.schemaName === 'placement_rating' ? reading : result(82) };
  });
  assert.equal(r.complete, true);
  assert.equal(peak, 2);
  assert.ok(startedBeforeCompletion);
});

test('recover only ungrounded criteria with the same rater, without changing scores or inventing evidence', async () => {
  const sentence =
    'Send a signed copy by Friday. Otherwise we may miss the flight. Please check the proposed deadline. The revised contract is ready. Our team will wait until tomorrow. Thank you for sending the purchase order to the main office in time for our monthly review with the finance department. If you need any further information please contact our office before the end of the week.';
  const clean = prepare({ ...raw, drafts: { task1: sentence, task2: sentence } }, allowed);
  const ambiguous = { task1: result(70).task1, task2: result(80).task2 };
  ambiguous.task1.coherence.source = 3;
  for (const mode of ['success', 'reuse', 'wrong-model', 'offline', 'zero', 'bad-id']) {
    let calls = 0;
    const scored = await writing(clean, models[1], async (model, p) => {
      calls++;
      if (calls === 1) return { model, parsedContent: ambiguous };
      assert.equal(model, models[1]);
      assert.equal(p.schemaName, 'placement_sources_v1');
      assert.doesNotMatch(p.user, /score|task2|example.invalid/);
      if (mode === 'offline') throw Error('timeout');
      return {
        model: mode === 'wrong-model' ? models[0] : model,
        parsedContent: {
          task1: {
            coherence: mode === 'reuse' ? 1 : mode === 'zero' ? 0 : mode === 'bad-id' ? 99 : 2,
            lexical_resource: 3,
          },
        },
      };
    });
    assert.equal(calls, 2);
    assert.deepEqual(
      scored.tasks[0]?.points.map((x) => x.source),
      [
        1,
        mode === 'success' ? 2 : null,
        mode === 'reuse' || mode === 'zero' || mode === 'success' ? 3 : null,
        4,
      ],
    );
    assert.equal(scored.score, 76);
  }
});

import { AiProviderException } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import * as comparison from '../../apps/api/src/modules/first-conversation/writing-comparison';

test('an unavailable Qwen yields one independent review with the real fallback identity', async () => {
  const seen: string[] = [];
  const input: string[] = [];
  const candidate = await comparison.reviewWriting(
    data,
    models[1],
    true,
    async (model, prompt) => {
      seen.push(model);
      input.push(prompt.user);
      if (model === models[1])
        throw new AiProviderException('AI_PROVIDER_TIMEOUT', 'timeout', true);
      return { model, parsedContent: result(70) };
    },
    async () => true,
  );
  assert.equal(candidate.model, 'poolside/laguna-xs-2.1');
  assert.equal(candidate.writing?.score, 70);
  assert.deepEqual(seen.slice(0, 2), [models[1], 'poolside/laguna-xs-2.1']);
  assert.equal(input[0], input[1]);
  assert.ok(!input[1]?.includes('example.invalid'));
  assert.ok(!seen.includes(models[0]));
});
test('no alternate rater after withdrawal, opt-out, primary failure, or a mismatched identity', async () => {
  for (const mode of ['withdrawn', 'disabled', 'primary', 'mismatch', 'both-down', 'healthy']) {
    const seen: string[] = [];
    const first = mode === 'primary' ? models[0] : models[1];
    const answer = await comparison.reviewWriting(
      data,
      first,
      mode !== 'disabled',
      async (model, prompt) => {
        if (prompt.schemaName === 'placement_sources_v1') throw Error('no repair');
        seen.push(model);
        if (mode === 'healthy') return { model, parsedContent: result(80) };
        if (mode === 'mismatch') return { model: models[0], parsedContent: result(80) };
        throw new AiProviderException('AI_PROVIDER_TIMEOUT', 'timeout', true);
      },
      async () => mode !== 'withdrawn',
    );
    assert.deepEqual(seen, mode === 'both-down' ? [first, 'poolside/laguna-xs-2.1'] : [first]);
    assert.equal(answer.writing?.score ?? null, mode === 'healthy' ? 80 : null);
  }
});

test('a timeout cools only this secondary, rechecks eligibility, and admits one recovery probe', async () => {
  const scope = {};
  const calls: string[] = [];
  let now = 0;
  const run = (allowed = true, key = scope) =>
    withRaterFallback(
      models[1],
      true,
      async (name) => {
        calls.push(name);
        if (name === models[1] && !now)
          throw new AiProviderException('AI_PROVIDER_TIMEOUT', 'timeout', true);
        return 1;
      },
      async () => allowed,
      key,
      () => now,
    );
  assert.equal((await run()).model, fallbackModel);
  await assert.rejects(run(false));
  assert.equal((await run()).model, fallbackModel);
  assert.deepEqual(calls, [models[1], fallbackModel, fallbackModel]);
  now = 1;
  assert.equal((await run(true, {})).model, models[1]);
  now = 301000;
  const pair = await Promise.all([run(), run()]);
  assert.deepEqual(
    pair.map((x) => x.model),
    [models[1], fallbackModel],
  );
  assert.equal((await run()).model, models[1]);
});

test('an unsupported all-zero task is checked once in isolation, without seeing the other grade', async () => {
  const input = prepare(
    {
      ...raw,
      drafts: {
        task1: raw.drafts.task1.replace('test@example.invalid', 'the office'),
        task2:
          'Our product team reviews each order thoroughly. We use a checklist to find missing information. It helps everyone work more efficiently. As a result we can dispatch orders before the deadline. '.repeat(
            3,
          ),
      },
    },
    allowed,
  );
  const empty = result(0).task2;
  for (const point of Object.values(empty)) point.source = 0;
  for (const mode of ['invalid', 'zero', 'valid', 'wrong-model']) {
    let count = 0;
    const rated = writing(input, models[0], async (model, prompt) => {
      count++;
      if (count === 1) return { model, parsedContent: { task1: result(65).task1, task2: empty } };
      assert.equal(prompt.schemaName, 'placement_single_writing_v1');
      assert.doesNotMatch(prompt.user, /task1|Friday|score|example.invalid/);
      assert.match(prompt.user, /product team/);
      return {
        model: mode === 'wrong-model' ? models[1] : model,
        parsedContent: mode === 'invalid' ? empty : result(mode === 'zero' ? 0 : 80).task2,
      };
    });
    if (mode === 'invalid' || mode === 'wrong-model') await assert.rejects(rated);
    else {
      const report = await rated;
      assert.equal(report.tasks[0]?.score, 65);
      assert.equal(report.tasks[1]?.score, mode === 'zero' ? 0 : 80);
    }
    assert.equal(count, 2);
  }
});
