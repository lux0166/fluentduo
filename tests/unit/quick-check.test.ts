import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import {
  applyQuickEvidence,
  correctAnswersFor,
  pickRandomQuickCheckBlueprint,
  presentQuickCheckListening,
  quickCheckForms,
  scoreQuickListening,
  validateQuickSpeaking,
} from '../../apps/api/src/modules/first-conversation/assessment.policy';
import {
  assessmentInput,
  quickCheckBlueprintIds,
  type QuickCheckBlueprint,
} from '../../apps/api/src/modules/first-conversation/assessment.schemas';
import { buildFirstConversationProposal } from '../../apps/api/src/modules/first-conversation/first-conversation.policy';

test('the server answer key scores groups independently and requires all four answers on submit', () => {
  assert.deepEqual(
    scoreQuickListening({ purpose: 'a', category: 'b', time: 'a', preparation: 'b' }),
    { gist: 2, details: 1 },
  );
  assert.equal(
    assessmentInput.safeParse({ action: 'submit_listening', version: 1, answers: { purpose: 'a' } })
      .success,
    false,
  );
  assert.equal(
    assessmentInput.safeParse({ action: 'save_listening', version: 1, answers: { purpose: 'a' } })
      .success,
    true,
  );
});

test('a speaking judgment needs a real excerpt and the stored result contains only rubric signals', () => {
  const criteria = {
    task: { status: 'observed', quote: 'we moved the meeting' },
    organization: { status: 'needs_practice', quote: 'we moved the meeting' },
    intelligibility: { status: 'insufficient', quote: '' },
  };
  assert.deepEqual(
    validateQuickSpeaking({ transcript: 'Yesterday we moved the meeting.', criteria }),
    {
      task: 'observed',
      organization: 'needs_practice',
      intelligibility: 'insufficient',
    },
  );
  assert.throws(() => validateQuickSpeaking({ transcript: 'An unrelated phrase.', criteria }), {
    code: 'AI_INVALID_OUTPUT',
  });
  const unknown = { status: 'insufficient', quote: '' };
  assert.equal(
    validateQuickSpeaking({
      transcript: '',
      criteria: { task: unknown, organization: unknown, intelligibility: unknown },
    }),
    null,
  );
});

test('different evidence changes the instructions without changing the goal or time budget', () => {
  const base = buildFirstConversationProposal(
    'work',
    { mode: 'known', days: 2, minutes: 5 },
    'work_presentation',
  );
  const speaking = {
    source: 'ai',
    rubric_version: 'quick-speaking-v1',
    criteria: { task: 'observed', organization: 'needs_practice', intelligibility: 'observed' },
  } as const;
  const listeningPlan = applyQuickEvidence(base, 11, {
    revision: 1,
    listening: { gist: 2, details: 1 },
    speaking: null,
  });
  const speakingPlan = applyQuickEvidence(base, 11, {
    revision: 2,
    listening: { gist: 2, details: 2 },
    speaking,
  });
  const fixture = applyQuickEvidence(base, 11, {
    revision: 1,
    listening: { gist: 2, details: 2 },
    speaking: { ...speaking, source: 'fixture' },
  });
  assert.equal(listeningPlan.basis?.mode, 'listening');
  assert.equal(speakingPlan.basis?.mode, 'listening_speaking');
  assert.match(listeningPlan.activities[0]?.instruction ?? '', /ghi giờ/);
  assert.match(speakingPlan.activities[0]?.instruction ?? '', /ý chính → ví dụ → kết luận/);
  assert.equal(fixture.basis?.mode, 'listening');
  assert.deepEqual(fixture.activities, base.activities);
  assert.deepEqual(
    speakingPlan.activities.map((item) => item.minutes),
    [5, 5],
  );
});

test('assessment blueprint pool has 6 distinct audio forms, non-repeating cycle, and per-student option permutation', () => {
  const audioPaths = new Set<string>();
  const prompts = new Set<string>();
  for (const id of quickCheckBlueprintIds) {
    const form = quickCheckForms[id];
    audioPaths.add(form.listening.audio_path);
    prompts.add(form.speakingPrompt);
    const wavPath = resolve(
      process.cwd(),
      'apps/web/public',
      form.listening.audio_path.replace(/^\//, ''),
    );
    assert.equal(existsSync(wavPath), true, `Missing audio asset ${wavPath}`);
    assert.ok(statSync(wavPath).size > 100_000, `Audio asset too small: ${wavPath}`);
  }
  assert.equal(audioPaths.size, 6);
  assert.equal(prompts.size, 6);

  // 6 consecutive users receive 6 distinct blueprints before any repeat occurs.
  const usage = new Map<QuickCheckBlueprint, number>();
  const cycle: QuickCheckBlueprint[] = [];
  for (let i = 0; i < 6; i++) {
    const chosen = pickRandomQuickCheckBlueprint(usage, (n) => (i * 5) % n);
    cycle.push(chosen);
    usage.set(chosen, (usage.get(chosen) ?? 0) + 1);
  }
  assert.equal(new Set(cycle).size, 6);

  // Option shuffling is deterministic per student and scores cleanly against displayed keys.
  for (const blueprint of quickCheckBlueprintIds) {
    const studentA = '00000000-0000-4000-8000-000000000001';
    const studentB = '00000000-0000-4000-8000-000000000002';
    const viewA1 = presentQuickCheckListening(blueprint, studentA);
    const viewA2 = presentQuickCheckListening(blueprint, studentA);
    const viewB = presentQuickCheckListening(blueprint, studentB);
    assert.deepEqual(viewA1, viewA2);
    assert.notDeepEqual(viewA1.questions, viewB.questions);

    const expectedA = correctAnswersFor(blueprint, studentA);
    assert.deepEqual(scoreQuickListening(expectedA, blueprint, studentA), { gist: 2, details: 2 });
  }
});
