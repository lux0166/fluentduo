import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  buildClozeChallenge,
  evaluateRecallAnswer,
  extractSpeechText,
  normalizeRecallText,
  resolveTypedRecallTarget,
} from '../src/practice-active-recall';

test('normalizeRecallText handles punctuation, curly quotes, contractions, and Unicode safely', () => {
  assert.equal(normalizeRecallText('  Don\u2019t   give up!!  '), "don't give up");
  assert.equal(normalizeRecallText('Học   từ  vựng,   cụm từ.'), 'học từ vựng cụm từ');
});

test('extractSpeechText and resolveTypedRecallTarget avoid revealing answers on takeaways and handle Vietnamese meanings', () => {
  const takeaway = {
    prompt_front: 'curb carbon emissions',
    answer_back: 'hạn chế lượng khí thải carbon',
    example_sentence: 'curb carbon emissions',
  };
  assert.deepEqual(extractSpeechText(takeaway), { text: 'curb carbon emissions', lang: 'en-US' });
  assert.equal(resolveTypedRecallTarget(takeaway).target, 'hạn chế lượng khí thải carbon');

  const vocabNoExample = {
    prompt_front: 'carry out',
    answer_back: 'thực hiện',
    example_sentence: null,
  };
  assert.deepEqual(extractSpeechText(vocabNoExample), { text: 'carry out', lang: 'en-US' });
  assert.equal(resolveTypedRecallTarget(vocabNoExample).target, 'thực hiện');

  const fullExampleCard = {
    prompt_front: 'mitigate environmental impact',
    answer_back: 'giảm thiểu tác động môi trường',
    example_sentence: 'Cities must mitigate environmental impact rapidly.',
  };
  assert.deepEqual(extractSpeechText(fullExampleCard), {
    text: 'Cities must mitigate environmental impact rapidly.',
    lang: 'en-US',
  });
  assert.equal(
    resolveTypedRecallTarget(fullExampleCard).target,
    'Cities must mitigate environmental impact rapidly.',
  );
});

test('buildClozeChallenge masks content words and returns null when context is too short', () => {
  const challenge = buildClozeChallenge({
    prompt_front: 'carry out',
    answer_back: 'thực hiện',
    example_sentence: 'Researchers carried out a comprehensive survey last week.',
  });
  assert.ok(challenge);
  assert.ok(challenge.maskedSentence.includes('_____'));
  assert.ok(challenge.missingWords.length >= 1);
  assert.ok(challenge.hint.includes('chữ'));

  const short = buildClozeChallenge({
    prompt_front: 'go',
    answer_back: 'đi',
    example_sentence: 'go now',
  });
  assert.equal(short, null);
});

test('evaluateRecallAnswer classifies exact, close typo, miss, and empty input with Leitner rating hints', () => {
  const exact = evaluateRecallAnswer("didn't attend!", "didn't attend");
  assert.equal(exact.verdict, 'exact');
  assert.equal(exact.suggestedRating, 'easy');

  const close = evaluateRecallAnswer('comprehesive', 'comprehensive');
  assert.equal(close.verdict, 'close');
  assert.equal(close.suggestedRating, 'good');

  const miss = evaluateRecallAnswer('something completely different', 'comprehensive');
  assert.equal(miss.verdict, 'miss');
  assert.equal(miss.suggestedRating, 'again');

  const empty = evaluateRecallAnswer('   ', 'comprehensive');
  assert.equal(empty.verdict, 'miss');
  assert.equal(empty.suggestedRating, 'again');
});
