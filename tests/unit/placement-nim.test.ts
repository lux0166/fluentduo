import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { AiProviderRegistry } from '../../apps/api/src/modules/ai/infrastructure/ai-provider';
import { AiPlacementGeneratorService } from '../../apps/api/src/modules/first-conversation/ai-assessment.generator';
import {
  buildFixtureAiExam,
  extractSnapshotStems,
  pickFreshThemeSeed,
  presentAiExamForLearner,
} from '../../apps/api/src/modules/first-conversation/ai-assessment.policy';
import type { AppConfig } from '../../apps/api/src/shared/config/app-config';

test('FD-01: NIM streams five bounded sections and retries only the rejected section', async () => {
  const studentId = randomUUID();
  const cfg = {
    env: {
      NODE_ENV: 'production',
      AI_ENABLED: true,
      AI_EXECUTION_MODE: 'live',
      AI_PROVIDER: 'openai_compatible',
      AI_API_URL: 'https://integrate.api.nvidia.com/v1/chat/completions',
      AI_API_KEY: 'test-only',
      AI_MODEL: 'unit-model',
      AI_TIMEOUT_MS: 60000,
      AI_PLACEMENT_NIM_MODEL: 'nvidia/placement-only',
    },
  } as unknown as AppConfig;
  const otherRequests: string[] = [];
  const defaultProvider = new AiProviderRegistry(cfg, async (_url, init) => {
    const b = JSON.parse(String(init?.body));
    otherRequests.push(b.model);
    assert.ok(!b.stream);
    return Response.json({
      choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
    });
  });
  const other = await defaultProvider.generateStructuredJson({
    system: 'sys',
    user: 'usr',
    schemaName: 'other_exam',
    routingHint: 'exam_generation',
    jsonSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
    fixtureOutput: () => ({ ok: false }),
    validate: (raw) => ({ ok: true, data: raw as { ok: boolean } }),
  });
  assert.equal(other.data.ok, true);
  assert.deepEqual(otherRequests, ['unit-model']);
  const f = buildFixtureAiExam({
    themeSeed: pickFreshThemeSeed({ goal: 'work' }, [], () => 0),
    generationId: randomUUID(),
    generatedAt: new Date().toISOString(),
  });
  const parts: Record<string, unknown> = {
    grammar: { theme_label: f.theme_label, grammar_questions: f.questions.slice(0, 8) },
    cloze: {
      cloze_passages: f.passages.filter((p) => p.kind === 'cloze'),
      cloze_questions: f.questions.slice(8, 14).map((q, i) => ({
        ...q,
        sentence:
          'The specific term ' +
          (i % 3 === 0 ? '______' : q.options[q.correct_answer]) +
          ' belongs here in the report.',
      })),
    },
    single: {
      single_passages: f.passages.filter((p) => p.kind === 'single'),
      reading_single_questions: f.questions.slice(14, 22),
    },
    double: {
      double_passages: f.passages.filter((p) => p.kind.startsWith('double')),
      reading_double_questions: f.questions.slice(22, 26),
    },
    pragmatics_writing: {
      pragmatics_questions: f.questions.slice(26),
      writing_tasks: f.writing_tasks,
      speaking_prompt: f.speaking_prompt,
    },
  };
  const calls: string[] = [];
  let releaseCloze!: () => void;
  const grammarStarted = new Promise<void>((resolve) => {
    releaseCloze = resolve;
  });
  let startedWhileWaiting = false;
  const providers = new AiProviderRegistry(cfg, async (_url, init) => {
    const body = JSON.parse(String(init?.body));
    const name = body.response_format.json_schema.name.replace('ai_placement_v2_chunk_', '');
    calls.push(name);
    if (name === 'grammar') releaseCloze();
    if (name === 'cloze' && calls.length === 1) {
      await Promise.race([
        grammarStarted,
        new Promise<void>((resolve) => setTimeout(resolve, 300)),
      ]);
      startedWhileWaiting = calls.includes('grammar');
    }
    assert.equal(body.stream, true);
    assert.doesNotMatch(JSON.stringify(body.messages), /previous learner item/);
    assert.equal(body.model, 'nvidia/placement-only');
    const data = structuredClone(parts[name]);
    if (!data) throw Error('Unexpected section ' + name);
    const first = calls.filter((x) => x === name).length === 1;
    if (first && name === 'double')
      throw Object.assign(Error('slow response'), { name: 'TimeoutError' });
    if (first && name === 'single')
      throw Object.assign(Error('socket timed out'), { code: 'ETIMEDOUT' });
    if (first && name === 'cloze') {
      const [a, b] = (data as { cloze_questions: typeof f.questions }).cloze_questions;
      assert.ok(a && b);
      Object.assign(a, { sentence: 'Vietnamese: ' + a.options[a.correct_answer] + ' Bản dịch.' });
      Object.assign(b, { sentence: 'This sentence does not contain the keyed expression.' });
    }
    if (name === 'grammar' && calls.filter((x) => x === name).length <= 2) {
      const [question] = (data as { grammar_questions: typeof f.questions }).grammar_questions;
      assert.ok(question);
      question.options.a = question.options.b;
    }
    const event = JSON.stringify({
      choices: [{ delta: { content: JSON.stringify(data) }, finish_reason: 'stop' }],
    });
    return new Response('data: ' + event + '\n\ndata: [DONE]\n\n', {
      headers: { 'content-type': 'text/event-stream' },
    });
  });
  const result = await new AiPlacementGeneratorService(providers, cfg).generateUniqueExam({
    studentId,
    recentStems: ['previous learner item retained only for server-side checks'],
    recentThemeKeys: [],
    answers: { goal: 'work' },
  });
  assert.equal(startedWhileWaiting, true);
  assert.deepEqual(calls.sort(), [
    'cloze',
    'cloze',
    'double',
    'double',
    'grammar',
    'grammar',
    'grammar',
    'pragmatics_writing',
    'single',
    'single',
  ]);
  assert.equal(result.provenance, 'ai_live');
  assert.equal(result.model, 'nvidia/placement-only');
  assert.equal(result.questions.length, 30);
  assert.equal(result.writing_tasks.length, 2);
  assert.equal(result.passages.length, 6);
  for (const passage of result.passages.filter((p) => p.kind === 'cloze')) {
    assert.equal(
      passage.body,
      [1, 2, 3].map((i) => 'The specific term [' + i + '] belongs here in the report.').join(' '),
    );
  }
  for (const q of presentAiExamForLearner(result, studentId, false, {}).questions) {
    assert.equal(q.review, undefined);
    assert.equal('correct_answer' in q, false);
  }

  // Omitting old text from the prompt must not allow a repeated exam through.
  const repeat = new AiPlacementGeneratorService(providers, cfg);
  await assert.rejects(
    repeat.generateUniqueExam({
      studentId,
      recentThemeKeys: [],
      recentStems: extractSnapshotStems(result),
      answers: { goal: 'work' },
    }),
    { code: 'AI_ASSESSMENT_UNAVAILABLE' },
  );
});
