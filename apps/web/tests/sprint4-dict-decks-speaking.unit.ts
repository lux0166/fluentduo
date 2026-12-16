import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { clearSessionToken } from '../src/api';
import { PracticeSpeakingWorkspace } from '../src/practice-speaking';
import {
  buildLocalFallbackEntry,
  buildReviewCardPayloadFromDictionary,
  buildReviewCardPayloadFromSelection,
  buildVocabDeckList,
  clampFloatingPopoverPosition,
  clearDictionaryCache,
  countEnglishWords,
  filterCardsByDeckSelection,
  isSelectionTranslatable,
  lookupDictionaryBatch,
  lookupDictionaryWord,
  QUICK_CONFUSABLE_PAIRS,
  readCustomVocabDecks,
  readRecentDictionaryLookups,
  recordRecentDictionaryLookup,
  saveCustomVocabDeck,
  translateSelection,
} from '../src/lib/dictionary-api';
import {
  CEFR_SPEED_OPTIONS,
  countConversationErrors,
  extractLiveMicroCorrections,
  filterIeltsTopicsByPart,
  formatConversationDuration,
  getCefrPlaybackRate,
  IELTS_SPEAKING_TOPICS,
  isMeaningfulMicroCorrection,
  mapCefrToDifficultyBand,
  RESCUE_MESSAGE_TEXT,
  ROLEPLAY_PRESETS,
  shouldToggleSpacebarMic,
} from '../src/practice-conversation-utils';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_SRC_DIR = path.resolve(TEST_DIR, '../src');

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

test('countEnglishWords and isSelectionTranslatable require >= 4 English words and reject Vietnamese-only text', () => {
  assert.equal(countEnglishWords('Small teams stayed resilient.'), 4);
  assert.equal(countEnglishWords('I went to the park yesterday'), 6);
  assert.equal(countEnglishWords('take off quickly'), 3);
  assert.equal(countEnglishWords('Nhận xét buổi học hôm ấy rất tốt'), 0);

  assert.equal(isSelectionTranslatable('Small teams stayed resilient despite rising costs.'), true);
  assert.equal(isSelectionTranslatable('I am a student'), true);
  assert.equal(isSelectionTranslatable('stay resilient today'), false);
  assert.equal(isSelectionTranslatable('Nhận xét buổi học hôm nay rất tốt'), false);
  assert.equal(isSelectionTranslatable('Học viên cần luyện thêm phát âm âm cuối mỗi ngày.'), false);
  assert.equal(isSelectionTranslatable('word '.repeat(120)), false);
});

test('lookupDictionaryBatch fetches once, caches all words, deduplicates, and falls back gracefully', async (t) => {
  clearSessionToken();
  clearDictionaryCache();
  let batchCalls = 0;
  let singleCalls = 0;

  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input === '/api/v1/auth/csrf') {
      return new Response(JSON.stringify({ csrf_token: 'test-csrf' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (input === '/api/v1/ai-practice/dictionary/batch' && init?.method === 'POST') {
      batchCalls += 1;
      const body = JSON.parse(String(init.body ?? '{}')) as { words: string[] };
      const items: Record<string, ReturnType<typeof buildLocalFallbackEntry>> = {};
      for (const word of body.words) {
        const key = word.toLowerCase();
        items[key] = {
          ...buildLocalFallbackEntry(word),
          source: 'lexicon',
          primary_meaning_vi: `Nghĩa API của ${key}`,
        };
      }
      return new Response(JSON.stringify({ items }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (input.startsWith('/api/v1/ai-practice/dictionary?word=')) {
      singleCalls += 1;
      return new Response(JSON.stringify(buildLocalFallbackEntry('other')), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
  });

  try {
    const first = await lookupDictionaryBatch(['Resilient', 'resilient', 'Fluctuate', 'affect']);
    assert.equal(batchCalls, 1);
    assert.equal(singleCalls, 0);
    assert.equal(first.resilient?.primary_meaning_vi, 'Nghĩa API của resilient');
    assert.equal(first.fluctuate?.primary_meaning_vi, 'Nghĩa API của fluctuate');
    assert.equal(first.affect?.primary_meaning_vi, 'Nghĩa API của affect');

    // Subsequent single or batch lookup hits in-memory cache with 0 extra API calls
    const cachedSingle = await lookupDictionaryWord('resilient');
    assert.equal(singleCalls, 0);
    assert.equal(cachedSingle.primary_meaning_vi, 'Nghĩa API của resilient');

    const cachedBatch = await lookupDictionaryBatch(['fluctuate', 'affect']);
    assert.equal(batchCalls, 1);
    assert.equal(cachedBatch.fluctuate?.primary_meaning_vi, 'Nghĩa API của fluctuate');
  } finally {
    clearDictionaryCache();
    clearSessionToken();
  }
});

test('translateSelection calls backend endpoint, caches response, and builds save payload with deck_name', async (t) => {
  clearSessionToken();
  clearDictionaryCache();
  let calls = 0;

  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    if (input === '/api/v1/auth/csrf') {
      return new Response(JSON.stringify({ csrf_token: 'test-csrf' }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    if (input === '/api/v1/ai-practice/dictionary/translate-selection' && init?.method === 'POST') {
      calls += 1;
      const body = JSON.parse(String(init.body ?? '{}')) as {
        text: string;
        context_sentence?: string;
      };
      return new Response(
        JSON.stringify({
          source_text: body.text,
          translated_vi: 'Các nhóm nhỏ vẫn giữ vững tinh thần dù chi phí tăng.',
          key_phrases: [{ phrase: 'stayed resilient', meaning_vi: 'vẫn vững vàng' }],
          grammar_note_vi: 'Cấu trúc despite + cụm danh từ (rising costs).',
          source: 'ai_live',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }
    return new Response(JSON.stringify({ code: 'NOT_FOUND' }), { status: 404 });
  });

  try {
    const res1 = await translateSelection(
      'Small teams stayed resilient despite rising costs.',
      'Small teams stayed resilient despite rising costs.',
    );
    assert.equal(calls, 1);
    assert.equal(res1.translated_vi, 'Các nhóm nhỏ vẫn giữ vững tinh thần dù chi phí tăng.');
    assert.equal(res1.key_phrases.length, 1);
    assert.equal(res1.grammar_note_vi, 'Cấu trúc despite + cụm danh từ (rising costs).');

    const res2 = await translateSelection(
      'Small teams stayed resilient despite rising costs.',
      'Small teams stayed resilient despite rising costs.',
    );
    assert.equal(calls, 1);
    assert.equal(res2.translated_vi, res1.translated_vi);

    const cardPayload = buildReviewCardPayloadFromSelection({
      enrollmentId: '11111111-1111-4111-8111-111111111111',
      translation: res1,
      contextSentence: 'Small teams stayed resilient despite rising costs.',
      deckName: 'Bài đọc IELTS',
      sourceLabel: 'Bài đọc',
    });
    assert.equal(cardPayload.deck_name, 'Bài đọc IELTS');
    assert.equal(cardPayload.prompt_front, 'Small teams stayed resilient despite rising costs.');
    assert.ok(cardPayload.answer_back.includes(res1.translated_vi));
    assert.ok(cardPayload.answer_back.includes('stayed resilient'));
  } finally {
    clearDictionaryCache();
    clearSessionToken();
  }
});

test('recent dictionary lookups, quick confusable pairs, and deck_name dictionary card payload work cleanly', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(readRecentDictionaryLookups(storage), []);

  recordRecentDictionaryLookup('resilient', storage);
  recordRecentDictionaryLookup('affect', storage);
  recordRecentDictionaryLookup('Resilient', storage);
  assert.deepEqual(readRecentDictionaryLookups(storage), ['Resilient', 'affect']);

  for (const word of [
    'alpha',
    'bravo',
    'charlie',
    'delta',
    'echo',
    'foxtrot',
    'golf',
    'hotel',
    'india',
    'juliet',
  ]) {
    recordRecentDictionaryLookup(word, storage);
  }
  assert.equal(readRecentDictionaryLookups(storage).length, 8);

  assert.equal(QUICK_CONFUSABLE_PAIRS.length, 4);
  for (const pair of QUICK_CONFUSABLE_PAIRS) {
    const primaryEntry = buildLocalFallbackEntry(pair.primary);
    const otherEntry = buildLocalFallbackEntry(pair.other);
    assert.equal(primaryEntry.confusable_pair?.other_word.toLowerCase(), pair.other.toLowerCase());
    assert.ok((primaryEntry.confusable_pair?.distinction_vi.length ?? 0) > 10);
    assert.equal(otherEntry.confusable_pair?.other_word.toLowerCase(), pair.primary.toLowerCase());
  }

  const dictCardPayload = buildReviewCardPayloadFromDictionary({
    enrollmentId: '11111111-1111-4111-8111-111111111111',
    entry: buildLocalFallbackEntry('affect'),
    deckName: '  Cặp từ dễ nhầm  ',
  });
  assert.equal(dictCardPayload.deck_name, 'Cặp từ dễ nhầm');
});

test('clampFloatingPopoverPosition stays inside viewport bounds on desktop and mobile', () => {
  const topLeft = clampFloatingPopoverPosition(
    { top: 10, bottom: 28, left: 4, right: 60 },
    390,
    844,
    340,
    240,
  );
  assert.ok(topLeft.left >= 12);
  assert.ok(topLeft.left + 340 <= 390 - 12);
  assert.ok(topLeft.top >= 12);

  const bottomRight = clampFloatingPopoverPosition(
    { top: 760, bottom: 790, left: 1300, right: 1420 },
    1440,
    900,
    340,
    260,
  );
  assert.ok(bottomRight.left + 340 <= 1440 - 12);
  assert.ok(bottomRight.top < 760);
  assert.ok(bottomRight.top >= 12);
});

test('custom vocab decks persist per enrollment, merge DB decks, and filter cards without breaking unified queue', () => {
  const storage = createMemoryStorage();
  const enr = 'enr-1';
  assert.deepEqual(readCustomVocabDecks(enr, storage), []);

  saveCustomVocabDeck(enr, 'IELTS Speaking', storage);
  saveCustomVocabDeck(enr, 'ielts speaking', storage); // case-insensitive dedupe
  saveCustomVocabDeck(enr, 'Giao tiếp công sở', storage);
  assert.deepEqual(readCustomVocabDecks(enr, storage), ['Giao tiếp công sở', 'IELTS Speaking']);

  const cards = [
    { id: 'c1', source_type: 'lesson_error', deck_name: null },
    { id: 'c2', source_type: 'ai_practice_error', deck_name: null },
    { id: 'c2b', source_type: 'ai_practice_error', deck_name: 'Lỗi nói AI' },
    { id: 'c3', source_type: 'learner_saved', deck_name: 'IELTS Speaking' },
    { id: 'c4', source_type: 'learner_saved', deck_name: null },
  ];

  const deckList = buildVocabDeckList(cards, readCustomVocabDecks(enr, storage));
  assert.ok(deckList.some((d) => d.kind === 'custom' && d.name === 'Lỗi nói AI'));
  assert.ok(deckList.some((d) => d.kind === 'custom' && d.name === 'IELTS Speaking'));
  assert.ok(deckList.some((d) => d.kind === 'custom' && d.name === 'Giao tiếp công sở'));

  assert.equal(filterCardsByDeckSelection(cards, { kind: 'all' }).length, 5);
  assert.deepEqual(
    filterCardsByDeckSelection(cards, { kind: 'auto', key: 'lesson_1v1' }).map((c) => c.id),
    ['c1'],
  );
  assert.deepEqual(
    filterCardsByDeckSelection(cards, { kind: 'auto', key: 'ai_errors' }).map((c) => c.id),
    ['c2'],
  );
  assert.deepEqual(
    filterCardsByDeckSelection(cards, { kind: 'custom', name: 'Lỗi nói AI' }).map((c) => c.id),
    ['c2b'],
  );
  assert.deepEqual(
    filterCardsByDeckSelection(cards, { kind: 'custom', name: 'IELTS Speaking' }).map((c) => c.id),
    ['c3'],
  );
});

test('AI Speaking utils cover 3-mode presets, CEFR speeds, spacebar PTT guard, duration & error metrics', () => {
  assert.ok(ROLEPLAY_PRESETS.length >= 4);
  const roleIds = ROLEPLAY_PRESETS.map((r) => r.id);
  assert.ok(roleIds.includes('cafe'));
  assert.ok(roleIds.includes('airport'));
  assert.ok(roleIds.includes('client_meeting'));
  assert.ok(roleIds.includes('restaurant_issue'));

  assert.equal(filterIeltsTopicsByPart('all').length, IELTS_SPEAKING_TOPICS.length);
  assert.ok(filterIeltsTopicsByPart('part1').every((t) => t.part === 'part1'));
  assert.ok(filterIeltsTopicsByPart('part2').every((t) => t.part === 'part2'));
  assert.ok(filterIeltsTopicsByPart('part3').every((t) => t.part === 'part3'));
  assert.ok(filterIeltsTopicsByPart('part1').length >= 2);
  assert.ok(filterIeltsTopicsByPart('part2').length >= 2);
  assert.ok(filterIeltsTopicsByPart('part3').length >= 2);

  assert.equal(CEFR_SPEED_OPTIONS.length, 4);
  assert.equal(getCefrPlaybackRate('A2'), 0.82);
  assert.equal(getCefrPlaybackRate('B1'), 0.95);
  assert.equal(getCefrPlaybackRate('B2'), 1.05);
  assert.equal(getCefrPlaybackRate('C1'), 1.15);
  assert.equal(mapCefrToDifficultyBand('A2'), 'foundation');
  assert.equal(mapCefrToDifficultyBand('B1'), 'core');
  assert.equal(mapCefrToDifficultyBand('B2'), 'core');
  assert.equal(mapCefrToDifficultyBand('C1'), 'stretch');

  assert.equal(RESCUE_MESSAGE_TEXT, 'dịch giúp');

  assert.equal(
    shouldToggleSpacebarMic(
      { code: 'Space', repeat: false, ctrlKey: false, metaKey: false, altKey: false },
      {
        active: true,
        busy: false,
        targetTagName: 'DIV',
        isContentEditable: false,
        insideInteractive: false,
      },
    ),
    true,
  );
  assert.equal(
    shouldToggleSpacebarMic(
      { code: 'Space', repeat: false, ctrlKey: false, metaKey: false, altKey: false },
      {
        active: true,
        busy: false,
        targetTagName: 'INPUT',
        isContentEditable: false,
        insideInteractive: false,
      },
    ),
    false,
  );
  assert.equal(
    shouldToggleSpacebarMic(
      { code: 'Space', repeat: false, ctrlKey: false, metaKey: false, altKey: false },
      {
        active: true,
        busy: false,
        targetTagName: 'TEXTAREA',
        isContentEditable: false,
        insideInteractive: false,
      },
    ),
    false,
  );
  assert.equal(
    shouldToggleSpacebarMic(
      { code: 'Space', repeat: false, ctrlKey: false, metaKey: false, altKey: false },
      {
        active: true,
        busy: false,
        targetTagName: 'BUTTON',
        isContentEditable: false,
        insideInteractive: true,
      },
    ),
    false,
  );
  assert.equal(
    shouldToggleSpacebarMic(
      { code: 'Space', repeat: true, ctrlKey: false, metaKey: false, altKey: false },
      {
        active: true,
        busy: false,
        targetTagName: 'BODY',
        isContentEditable: false,
        insideInteractive: false,
      },
    ),
    false,
  );

  assert.equal(formatConversationDuration(135, null, null), '2 phút 15 giây');
  assert.equal(formatConversationDuration(45, null, null), '45 giây');
  assert.equal(
    formatConversationDuration(null, '2026-12-15T10:00:00Z', '2026-12-15T10:03:00Z'),
    '3 phút',
  );

  const turns = [
    {
      id: 't1',
      speaker: 'assistant' as const,
      content_text: 'Hello!',
      micro_correction: null,
    },
    {
      id: 't2',
      speaker: 'student' as const,
      content_text: 'I am agree with you.',
      micro_correction: {
        has_error: true,
        category: 'grammar',
        natural_version: 'I agree with you.',
        short_tip_vi: 'Không dùng "am" trước động từ "agree".',
      },
    },
  ];
  assert.equal(extractLiveMicroCorrections(turns).length, 1);
  assert.equal(countConversationErrors({ error_count: 2, turns }), 2);
  assert.equal(countConversationErrors({ turns }), 1);
});

test('Sprint 4 UI files contain zero raw FSRS jargon and wire batch preload + SelectionTranslateWrapper', () => {
  const sprint4Files = [
    'components/word-lookup-popover.tsx',
    'components/shell/learner-command-palette.tsx',
    'practice-reading.tsx',
    'lesson-notes.tsx',
    'learning-journal.tsx',
    'practice-review-deck.tsx',
    'learner-review.tsx',
    'practice-conversation.tsx',
    'practice-conversation-utils.ts',
  ];

  for (const rel of sprint4Files) {
    const src = readFileSync(path.join(WEB_SRC_DIR, rel), 'utf8');
    assert.doesNotMatch(src, /\bFSRS\b/, `${rel} must not contain raw FSRS jargon`);
  }

  const readingSrc = readFileSync(path.join(WEB_SRC_DIR, 'practice-reading.tsx'), 'utf8');
  assert.ok(readingSrc.includes('lookupDictionaryBatch'));
  assert.ok(!readingSrc.includes('lookupDictionaryWord('));
  assert.ok(readingSrc.includes('SelectionTranslateWrapper'));

  const notesSrc = readFileSync(path.join(WEB_SRC_DIR, 'lesson-notes.tsx'), 'utf8');
  assert.ok(notesSrc.includes('SelectionTranslateWrapper'));

  const journalSrc = readFileSync(path.join(WEB_SRC_DIR, 'learning-journal.tsx'), 'utf8');
  assert.ok(journalSrc.includes('SelectionTranslateWrapper'));
});

test('PracticeSpeakingWorkspace hides native file input with sr-only while keeping styled label, testid, and accessibility hooks', () => {
  const speakingSession = {
    id: '2cd838d4-775d-4491-83b2-2af8648cf2ec',
    enrollment_id: 'fac316fb-bdea-4d39-aaef-fa07e342a092',
    student_id: '11111111-1111-4111-8111-111111111111',
    skill: 'speaking',
    status: 'ready',
    difficulty_band: 'core',
    topic_title: 'Teamwork',
    rubric_version: 'ielts_speaking_v1',
    focus_goal_id: null,
    prompt_payload: {
      skill: 'speaking',
      topic_title: 'Teamwork',
      difficulty_band: 'core',
      part_kind: 'part2_cue_card',
      prompt_title: 'IELTS Speaking Part 2 - Cue Card',
      prompt_text: 'Describe a time when you worked in a team.',
      cue_points: ['What the project was'],
      follow_up_questions: ['Do you prefer teamwork?'],
      prep_seconds: 60,
      speaking_seconds: 120,
      model_outline: ['Introduction'],
    },
    attempts: [],
    created_at: '2026-12-16T00:00:00.000Z',
    updated_at: '2026-12-16T00:00:00.000Z',
    completed_at: null,
    expires_at: null,
  } as unknown as Parameters<typeof PracticeSpeakingWorkspace>[0]['session'];

  const providerHtml = renderToStaticMarkup(
    createElement(PracticeSpeakingWorkspace, {
      session: speakingSession,
      audioMode: 'provider_audio',
      supportedAudioMimes: ['audio/wav', 'audio/mpeg'],
      onSessionUpdated: () => undefined,
    }),
  );

  const inputTagMatch = providerHtml.match(
    /<input[^>]*data-testid="speaking-audio-file-input"[^>]*>/,
  );
  assert.ok(inputTagMatch, 'Expected speaking-audio-file-input to render in provider_audio mode');
  const inputTag = inputTagMatch[0];
  assert.match(inputTag, /type="file"/);
  assert.match(inputTag, /class="[^"]*\bsr-only\b[^"]*"/);
  assert.match(inputTag, /class="[^"]*\bpeer\b[^"]*"/);
  assert.match(inputTag, /class="[^"]*\bmin-h-0\b[^"]*"/);
  assert.match(inputTag, /id="speaking-audio-file-2cd838d4-775d-4491-83b2-2af8648cf2ec"/);
  assert.doesNotMatch(inputTag, /max-width:\s*100%/i);

  const labelTagMatch = providerHtml.match(
    /<label[^>]*for="speaking-audio-file-2cd838d4-775d-4491-83b2-2af8648cf2ec"[^>]*>/,
  );
  assert.ok(labelTagMatch, 'Expected styled label linked via htmlFor to hidden file input');
  assert.match(labelTagMatch[0], /fleet-pill-btn/);
  assert.match(labelTagMatch[0], /peer-focus-visible:/);
  assert.ok(providerHtml.includes('Chọn tệp thu âm (WAV, MP3)'));

  const browserOnlyHtml = renderToStaticMarkup(
    createElement(PracticeSpeakingWorkspace, {
      session: speakingSession,
      audioMode: 'browser_only',
      onSessionUpdated: () => undefined,
    }),
  );
  assert.equal(browserOnlyHtml.includes('speaking-audio-file-input'), false);

  // Client-side micro-correction dedup suppresses identical or dangling cut-off cards
  assert.equal(isMeaningfulMicroCorrection('I am agree.', 'I agree.'), true);
  assert.equal(isMeaningfulMicroCorrection('I like coffee', 'I like coffee.'), false);
  assert.equal(
    isMeaningfulMicroCorrection(
      'I usually prepare for stand-up. I usually-',
      'I usually prepare for my stand-up. I usually-',
    ),
    false,
  );
  assert.equal(
    extractLiveMicroCorrections([
      {
        id: 'dup-1',
        speaker: 'student',
        content_text: 'I usually prepare for stand-up. I usually-',
        micro_correction: {
          has_error: true,
          category: 'grammar',
          natural_version: 'I usually prepare for stand-up. I usually-',
          short_tip_vi: 'Lặp từ.',
        },
      },
      {
        id: 'real-1',
        speaker: 'student',
        content_text: 'I am agree with that.',
        micro_correction: {
          has_error: true,
          category: 'grammar',
          natural_version: 'I agree with that.',
          short_tip_vi: 'Bỏ "am" trước động từ "agree".',
        },
      },
    ]).length,
    1,
  );
});
