import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildReviewCardPayloadFromGuide,
  COMMON_ERROR_TAGS,
  findGrammarGuideForTag,
  getGrammarGuideById,
  GRAMMAR_GUIDES,
  normalizeGrammarTag,
} from '../src/lib/grammar-guide-catalog';
import {
  alignBilingualParagraphs,
  extractKeyVocabulary,
  findParagraphIndexForSnippet,
  mapHighlightKeywordsByParagraph,
  pickVoiceForAccent,
  splitEnglishSentences,
  splitIntoParagraphStrings,
} from '../src/lib/bilingual-reading-utils';
import {
  countDoneInTopic,
  getTopicTotalCount,
  markSentenceTopicDone,
  SENTENCE_DRILL_TOPICS,
  SENTENCE_TOPIC_LEVELS,
  toTopicDrillItems,
} from '../src/lib/sentence-drill-topics';
import {
  buildShuffledOrderChips,
  evaluateDictation,
  evaluateTranslation,
  evaluateWordOrder,
  normalizeEnglishForComparison,
} from '../src/lib/sentence-drill-utils';

test('findGrammarGuideForTag matches every COMMON_ERROR_TAGS item and multilingual aliases', () => {
  for (const tag of COMMON_ERROR_TAGS) {
    const guide = findGrammarGuideForTag(tag);
    assert.ok(guide, `Expected grammar guide for common error tag "${tag}"`);
    assert.ok(guide.formula.length >= 1);
    assert.ok(guide.usagePoints.length >= 2);
    assert.ok(guide.vietnamesePitfalls.length >= 2);
    assert.ok(guide.examples.length >= 2);
  }

  assert.equal(findGrammarGuideForTag('thi dong tu')?.id, 'verb-tenses');
  assert.equal(findGrammarGuideForTag('Present Perfect vs Past Simple')?.id, 'verb-tenses');
  assert.equal(findGrammarGuideForTag('Lỗi mạo từ a/an/the trong mở bài')?.id, 'articles');
  assert.equal(findGrammarGuideForTag('prepositions in/on/at')?.id, 'prepositions');
  assert.equal(findGrammarGuideForTag('Subject-Verb Agreement')?.id, 'subject-verb-agreement');
  assert.equal(findGrammarGuideForTag('Sentence structure & word order')?.id, 'sentence-structure');
  assert.equal(findGrammarGuideForTag('Verb patterns (V-ing / to V)')?.id, 'verb-patterns');
  assert.equal(findGrammarGuideForTag('Câu bị động / passive voice')?.id, 'conditionals-passive');
  assert.equal(findGrammarGuideForTag('Word choice & collocations')?.id, 'vocabulary-collocations');
  assert.equal(
    findGrammarGuideForTag('Linking words (Although / Because)')?.id,
    'coherence-linking',
  );
  assert.equal(findGrammarGuideForTag('Hay quên âm cuối -ed')?.id, 'pronunciation-endings');

  for (const backendTag of [
    'article',
    'preposition',
    'tense',
    'passive',
    'conditional',
    'subject_verb',
    'vocabulary',
    'grammar',
    'pronunciation',
    'fluency',
    'coherence',
  ]) {
    assert.ok(
      findGrammarGuideForTag(backendTag),
      `Expected grammar guide for backend sentence-drill tag "${backendTag}"`,
    );
  }

  assert.equal(findGrammarGuideForTag(''), null);
  assert.equal(findGrammarGuideForTag('   '), null);
  assert.equal(findGrammarGuideForTag('xyz-unknown-tag-123'), null);
  assert.equal(normalizeGrammarTag('Mạo từ (a/an/the)'), 'mao tu a/an/the');
  assert.equal(getGrammarGuideById('articles')?.id, 'articles');
  assert.equal(getGrammarGuideById('non-existent'), null);
});

test('buildReviewCardPayloadFromGuide generates valid grammar review card payload within limits', () => {
  for (const guide of GRAMMAR_GUIDES) {
    const payload = buildReviewCardPayloadFromGuide(
      guide,
      '11111111-1111-4111-8111-111111111111',
      guide.primaryTag,
    );
    assert.equal(payload.enrollment_id, '11111111-1111-4111-8111-111111111111');
    assert.equal(payload.category, 'grammar');
    assert.ok(payload.prompt_front.length >= 1 && payload.prompt_front.length <= 500);
    assert.ok(payload.answer_back.length >= 1 && payload.answer_back.length <= 1000);
    assert.ok(
      payload.example_sentence &&
        payload.example_sentence.length >= 1 &&
        payload.example_sentence.length <= 500,
    );
  }
});

test('bilingual reading splitter keeps abbreviations intact and numbers paragraphs [1]..[n]', () => {
  const singleBlockPassage =
    'Many office workers check messages every few minutes, which breaks their concentration. ' +
    'A practical study at a regional training center followed 60 employees over four weeks. ' +
    'During the first two weeks, participants worked as usual and needed 50 minutes for a weekly report. ' +
    'In the last two weeks, they checked emails only at midday and 4 p.m. to protect focus. ' +
    'As a result, average report time dropped to 35 minutes and stress declined. ' +
    'Team leaders noted that urgent calls were still answered immediately.';

  const sentences = splitEnglishSentences(singleBlockPassage);
  assert.equal(sentences.length, 6);
  assert.match(sentences[3] ?? '', /4 p\.m\. to protect focus\.$/);

  const grouped = splitIntoParagraphStrings(singleBlockPassage);
  assert.equal(grouped.length, 3);

  const explicitMulti = 'First paragraph here.\n\nSecond paragraph here.\n\nThird paragraph here.';
  const aligned = alignBilingualParagraphs(explicitMulti, ['Đoạn một ở đây.', 'Đoạn hai ở đây.']);
  assert.equal(aligned.length, 3);
  assert.deepEqual(
    aligned.map((p) => p.index),
    [1, 2, 3],
  );
  assert.equal(aligned[0]?.vietnamese, 'Đoạn một ở đây.');
  assert.equal(aligned[1]?.vietnamese, 'Đoạn hai ở đây.');
  assert.equal(aligned[2]?.vietnamese, null);
});

test('extractKeyVocabulary, highlight mapping, evidence lookup, and accent voice picker work accurately', () => {
  const paragraphs = alignBilingualParagraphs(
    'Battery-electric fleets reduce particulate emissions along commuter corridors.\n\n' +
      'Engineers installed fast-charging stations to maintain reliable schedules.',
  );
  const vocab = extractKeyVocabulary(paragraphs, 6);
  assert.ok(vocab.length >= 4 && vocab.length <= 6);
  assert.ok(vocab.every((item) => item.paragraphIndex === 1 || item.paragraphIndex === 2));
  assert.ok(vocab.every((item) => item.contextSentence.includes(item.word)));

  const byPara = mapHighlightKeywordsByParagraph(vocab);
  assert.ok((byPara[1]?.length ?? 0) >= 1);
  assert.ok((byPara[2]?.length ?? 0) >= 1);

  assert.equal(findParagraphIndexForSnippet(paragraphs, 'installed fast-charging stations'), 2);
  assert.equal(findParagraphIndexForSnippet(paragraphs, 'emissions along commuter corridors'), 1);
  assert.equal(findParagraphIndexForSnippet(paragraphs, ''), null);

  const fakeVoices = [
    { lang: 'vi-VN', name: 'Vietnamese' },
    { lang: 'en-US', name: 'Google US English' },
    { lang: 'en-GB', name: 'Google UK English Female' },
  ] as unknown as SpeechSynthesisVoice[];

  assert.equal(pickVoiceForAccent(fakeVoices, 'en-GB')?.lang, 'en-GB');
  assert.equal(pickVoiceForAccent(fakeVoices, 'en-US')?.lang, 'en-US');
  assert.equal(pickVoiceForAccent([], 'en-US'), null);
});

test('evaluateDictation computes LCS alignment for exact, missing, substituted, and extra words', () => {
  const exact = evaluateDictation(
    'We revised the proposal yesterday.',
    'we revised the proposal yesterday',
  );
  assert.equal(exact.isExact, true);
  assert.equal(exact.accuracyPercent, 100);
  assert.equal(exact.missingWords.length, 0);
  assert.equal(exact.extraWords.length, 0);

  // Missing first word should still align the remaining 4 words cleanly via LCS.
  const missingLead = evaluateDictation(
    'We revised the proposal yesterday.',
    'revised the proposal yesterday',
  );
  assert.equal(missingLead.isExact, false);
  assert.equal(missingLead.matchedCount, 4);
  assert.equal(missingLead.accuracyPercent, 80);
  assert.deepEqual(missingLead.missingWords, ['We']);
  assert.equal(missingLead.tokens[0]?.status, 'missing');

  // Substituted word pairs missing + extra into a single substituted diff entry.
  const substituted = evaluateDictation(
    'She has worked here since May.',
    'She has worked here from May.',
  );
  assert.equal(substituted.isExact, false);
  assert.equal(substituted.matchedCount, 5);
  assert.ok(
    substituted.tokens.some(
      (tok) => tok.status === 'substituted' && tok.expected === 'since' && tok.actual === 'from',
    ),
  );

  // Empty answer scores 0%.
  const empty = evaluateDictation('Practice daily.', '   ');
  assert.equal(empty.isExact, false);
  assert.equal(empty.accuracyPercent, 0);
  assert.equal(empty.missingWords.length, 2);
});

test('buildShuffledOrderChips and evaluateWordOrder handle duplicates, determinism, and scoring', () => {
  const sentence = 'The teacher checked the report yesterday';
  const chipsA = buildShuffledOrderChips(sentence, undefined, 'seed-1');
  const chipsB = buildShuffledOrderChips(sentence, undefined, 'seed-1');
  assert.deepEqual(chipsA, chipsB);
  assert.equal(chipsA.length, 6);
  // Unique chip IDs even when "the" repeats twice.
  assert.equal(new Set(chipsA.map((c) => c.id)).size, 6);
  // Never stays in original order when >= 2 distinct tokens exist.
  const originalLower = sentence.split(' ').map((w) => normalizeEnglishForComparison(w));
  const shuffledLower = chipsA.map((c) => normalizeEnglishForComparison(c.text));
  assert.notDeepEqual(shuffledLower, originalLower);

  const expected = sentence.split(' ');
  const perfect = evaluateWordOrder(expected, [
    'the',
    'teacher',
    'checked',
    'the',
    'report',
    'yesterday.',
  ]);
  assert.equal(perfect.isComplete, true);
  assert.equal(perfect.isCorrect, true);
  assert.equal(perfect.accuracyPercent, 100);

  const partial = evaluateWordOrder(expected, [
    'The',
    'teacher',
    'report',
    'the',
    'checked',
    'yesterday',
  ]);
  assert.equal(partial.isComplete, true);
  assert.equal(partial.isCorrect, false);
  assert.equal(partial.accuracyPercent, 67);
  assert.equal(partial.slotResults[2]?.isCorrect, false);
});

test('evaluateTranslation normalizes contractions and distinguishes exact, close, and retry answers', () => {
  const contractionExact = evaluateTranslation(
    "I don't have enough time for the report.",
    'I do not have enough time for the report',
  );
  assert.equal(contractionExact.status, 'exact');
  assert.equal(contractionExact.accuracyPercent, 100);

  const close = evaluateTranslation(
    'Although the schedule is tight, I review cards daily.',
    'Although schedule is tight, I review cards daily',
  );
  assert.equal(close.status, 'close');
  assert.ok(close.accuracyPercent >= 75);

  const retry = evaluateTranslation(
    'We should focus on clear ending sounds during speaking.',
    'We speak fast.',
  );
  assert.equal(retry.status, 'retry');
  assert.ok(retry.accuracyPercent < 75);
  assert.ok(retry.missingKeywords.includes('ending'));

  const blank = evaluateTranslation('Good morning.', '');
  assert.equal(blank.status, 'retry');
  assert.equal(blank.accuracyPercent, 0);
});

test('SENTENCE_DRILL_TOPICS defines 8 numbered topics x 3 levels with 240 unique sentences and valid grammar tags', () => {
  assert.equal(SENTENCE_DRILL_TOPICS.length, 8);
  assert.deepEqual(
    SENTENCE_TOPIC_LEVELS.map((l) => l.id),
    ['beginner', 'intermediate', 'advanced'],
  );

  const seenIds = new Set<string>();
  let totalSentences = 0;

  for (let i = 0; i < SENTENCE_DRILL_TOPICS.length; i += 1) {
    const topic = SENTENCE_DRILL_TOPICS[i];
    assert.ok(topic);
    assert.equal(topic.number, String(i + 1).padStart(2, '0'));
    assert.ok(topic.titleEn.length > 0 && topic.titleVi.length > 0);
    assert.equal(getTopicTotalCount(topic), 30);

    for (const lvl of SENTENCE_TOPIC_LEVELS) {
      const items = toTopicDrillItems(topic, lvl.id);
      assert.equal(items.length, 10, `Expected 10 sentences for ${topic.id}:${lvl.id}`);
      for (const item of items) {
        assert.equal(seenIds.has(item.id), false, `Duplicate id ${item.id}`);
        seenIds.add(item.id);
        assert.ok(item.english.length >= 12);
        assert.ok(item.vietnamese.length >= 8);
        assert.ok(item.tokens.length >= 4);
        assert.ok(
          findGrammarGuideForTag(item.focus_tag),
          `Expected grammar guide for focus_tag "${item.focus_tag}" on ${item.id}`,
        );
        totalSentences += 1;
      }
    }
  }

  assert.equal(totalSentences, 240);

  const firstTopic = SENTENCE_DRILL_TOPICS[0];
  assert.ok(firstTopic);
  const firstSentence = firstTopic.levels.beginner[0];
  assert.ok(firstSentence);
  let store = { dictation: {}, order: {}, translate: {} };
  assert.deepEqual(countDoneInTopic(firstTopic, store, 'dictation'), { done: 0, total: 30 });
  assert.deepEqual(countDoneInTopic(firstTopic, store, 'dictation', 'beginner'), {
    done: 0,
    total: 10,
  });
  store = markSentenceTopicDone(store, 'dictation', firstSentence.id);
  assert.deepEqual(countDoneInTopic(firstTopic, store, 'dictation'), { done: 1, total: 30 });
  assert.deepEqual(countDoneInTopic(firstTopic, store, 'dictation', 'beginner'), {
    done: 1,
    total: 10,
  });
  assert.deepEqual(countDoneInTopic(firstTopic, store, 'translate', 'beginner'), {
    done: 0,
    total: 10,
  });
});
