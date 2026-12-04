import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTrialSummary,
  clearTrialDraft,
  createInitialTrialDraft,
  evaluateTrialWriting,
  isTrialTrackId,
  readTrialDraft,
  registrationGoalForTrack,
  scoreChoiceQuestions,
  TRIAL_AUDIO_PATH,
  TRIAL_STORAGE_KEY,
  TRIAL_TRACK_ORDER,
  TRIAL_TRACKS,
  writeTrialDraft,
} from '../src/trial-lesson-data';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

test('trial tracks have complete 4-skill exercises and verified audio path', () => {
  for (const trackId of TRIAL_TRACK_ORDER) {
    assert.equal(isTrialTrackId(trackId), true);
    const track = TRIAL_TRACKS[trackId];
    assert.equal(track.listening.audioPath, TRIAL_AUDIO_PATH);
    assert.equal(track.listening.questions.length, 2);
    assert.equal(track.reading.questions.length, 2);
    assert.equal(track.speaking.frame.length, 3);
    assert.equal(track.speaking.selfChecks.length, 3);
    assert.ok(registrationGoalForTrack(trackId).length > 0);
  }
  assert.equal(isTrialTrackId('unknown'), false);
});

test('scoreChoiceQuestions counts answered and correct answers accurately', () => {
  const questions = TRIAL_TRACKS.career.listening.questions;
  assert.deepEqual(scoreChoiceQuestions(questions, {}), { correct: 0, total: 2, answered: 0 });
  assert.deepEqual(scoreChoiceQuestions(questions, { purpose: 'a', time: 'a' }), {
    correct: 1,
    total: 2,
    answered: 2,
  });
  assert.deepEqual(scoreChoiceQuestions(questions, { purpose: 'a', time: 'b' }), {
    correct: 2,
    total: 2,
    answered: 2,
  });
});

test('evaluateTrialWriting checks word count, pitfalls, and target patterns', () => {
  const prompt = TRIAL_TRACKS.career.writing;

  const short = evaluateTrialWriting(prompt, 'I helped.');
  assert.equal(short.status, 'incomplete');
  assert.equal(short.wordCount, 2);

  const pitfall = evaluateTrialWriting(prompt, 'Yesterday I help the team finish the report.');
  assert.equal(pitfall.status, 'needs_revision');
  assert.ok(pitfall.suggestions.some((msg) => msg.includes('I helped')));

  const strong = evaluateTrialWriting(
    prompt,
    'Yesterday I helped the team finish the onboarding report.',
  );
  assert.equal(strong.status, 'strong');
  assert.equal(strong.suggestions.length, 0);
});

test('buildTrialSummary tailors recommendations when skills are incomplete or strong', () => {
  const track = TRIAL_TRACKS.communication;
  const weakDraft = {
    ...createInitialTrialDraft(),
    trackId: track.id,
    step: 'summary' as const,
    listeningAnswers: { reason: 'a', preparation: 'a' } as const,
    readingAnswers: { 'polite-ask': 'b', 'follow-up': 'a' } as const,
    writingText: 'Hi',
    speakingChecks: [false, false, false] as [boolean, boolean, boolean],
    speakingRecorded: false,
  };
  const weakSummary = buildTrialSummary(track, weakDraft);
  assert.equal(weakSummary.listeningScore.correct, 0);
  assert.equal(weakSummary.readingScore.correct, 0);
  assert.equal(weakSummary.writingEvaluation.status, 'incomplete');
  assert.equal(weakSummary.nextSteps.length, 4);

  const strongDraft = {
    ...createInitialTrialDraft(),
    trackId: track.id,
    step: 'summary' as const,
    listeningAnswers: { reason: 'b', preparation: 'b' } as const,
    readingAnswers: { 'polite-ask': 'a', 'follow-up': 'b' } as const,
    writingText: 'Sorry I am busy on Thursday so could we meet on Friday morning?',
    speakingChecks: [true, true, true] as [boolean, boolean, boolean],
    speakingRecorded: true,
  };
  const strongSummary = buildTrialSummary(track, strongDraft);
  assert.equal(strongSummary.listeningScore.correct, 2);
  assert.equal(strongSummary.readingScore.correct, 2);
  assert.equal(strongSummary.writingEvaluation.status, 'strong');
  assert.equal(strongSummary.speakingCheckedCount, 3);
  assert.equal(strongSummary.speakingRecorded, true);
  assert.equal(strongSummary.nextSteps.length, 1);
  assert.ok(strongSummary.nextSteps[0]?.includes('đánh giá 1-1'));
});

test('trial draft storage validates data and falls back cleanly on corruption', () => {
  const storage = createMemoryStorage();
  const initial = createInitialTrialDraft();

  assert.deepEqual(readTrialDraft(storage), initial);

  storage.setItem(TRIAL_STORAGE_KEY, '{invalid-json');
  assert.deepEqual(readTrialDraft(storage), initial);

  storage.setItem(
    TRIAL_STORAGE_KEY,
    JSON.stringify({ trackId: 'invalid-track', step: 'listening' }),
  );
  assert.deepEqual(readTrialDraft(storage), initial);

  const saved = {
    ...initial,
    trackId: 'exam' as const,
    step: 'reading' as const,
    listeningAnswers: { purpose: 'a' as const, preparation: 'b' as const, bad: 'z' },
    listeningChecked: true,
    speakingChecks: [true, false, true] as [boolean, boolean, boolean],
  };
  writeTrialDraft(saved as unknown as ReturnType<typeof createInitialTrialDraft>, storage);
  const restored = readTrialDraft(storage);
  assert.equal(restored.trackId, 'exam');
  assert.equal(restored.step, 'reading');
  assert.deepEqual(restored.listeningAnswers, { purpose: 'a', preparation: 'b' });
  assert.equal(restored.listeningChecked, true);
  assert.deepEqual(restored.speakingChecks, [true, false, true]);

  clearTrialDraft(storage);
  assert.deepEqual(readTrialDraft(storage), initial);
});
