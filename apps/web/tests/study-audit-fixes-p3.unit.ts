import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  buildMcqChoices,
  buildMcqDistractorPool,
  mergeReviewCardPool,
  normalizeReviewCard,
  type FsrsReviewCardLike,
} from '../src/learner-fsrs-utils';
import {
  buildLocalFallbackEntry,
  buildReviewCardPayloadFromDictionary,
  buildVocabDeckList,
  mergeCustomDeckNames,
} from '../src/lib/dictionary-api';
import { buildPhraseReviewCardPayload } from '../src/lib/phrase-studio-utils';
import * as rubricCatalog from '../src/rubric-catalog';

const webSrc = (rel: string) => readFileSync(resolve(import.meta.dirname, '../src', rel), 'utf8');

test('ISSUE-18: Video studio TTS clips and browser-only listening display honest audio labels', () => {
  const videoSrc = webSrc('video-shadowing-studio.tsx');
  assert.match(
    videoSrc,
    /Audio mẫu kèm phụ đề đồng bộ/,
    'TTS-backed clips must show honest audio label',
  );

  const listeningSrc = webSrc('practice-listening.tsx');
  assert.match(
    listeningSrc,
    /Giọng đọc trình duyệt/,
    'Browser-only listening mode must clearly label browser TTS playback',
  );
});

test('ISSUE-19: Localization removes (Fallback) & rubric jargon, localizes IELTS criteria & compound POS labels', async () => {
  const speakingSrc = webSrc('practice-speaking.tsx');
  const writingSrc = webSrc('practice-writing.tsx');

  assert.doesNotMatch(speakingSrc, /Nhập văn bản \(Fallback\)/);
  assert.match(speakingSrc, /Nhập văn bản \(khi không dùng micro\)/);
  assert.doesNotMatch(speakingSrc, /tiêu chí rubric/i);
  assert.doesNotMatch(writingSrc, /tiêu chí rubric/i);

  assert.equal(
    typeof (rubricCatalog as Record<string, unknown>).formatCriterionDisplayTitle,
    'function',
    'Expected formatCriterionDisplayTitle helper in rubric-catalog.ts',
  );
  const fmtCriterion = (
    rubricCatalog as unknown as {
      formatCriterionDisplayTitle: (code: string, fallback: string) => string;
    }
  ).formatCriterionDisplayTitle;

  assert.equal(
    fmtCriterion('fluency_coherence', 'Fluency and Coherence'),
    'Độ trôi chảy & Mạch lạc',
  );
  assert.equal(fmtCriterion('lexical_resource', 'Lexical Resource'), 'Vốn từ vựng');
  assert.equal(
    fmtCriterion('grammatical_range_accuracy', 'Grammatical Range and Accuracy'),
    'Ngữ pháp & Độ chính xác',
  );
  assert.equal(fmtCriterion('pronunciation', 'Pronunciation'), 'Phát âm');

  const dictApi = await import('../src/lib/dictionary-api');
  assert.equal(
    typeof (dictApi as Record<string, unknown>).formatDictionaryPosLabel,
    'function',
    'Expected formatDictionaryPosLabel helper in dictionary-api.ts',
  );
  const fmtPos = (dictApi as unknown as { formatDictionaryPosLabel: (pos: string) => string })
    .formatDictionaryPosLabel;

  assert.equal(fmtPos('modal verb'), 'Động từ khuyết thiếu');
  assert.equal(fmtPos('adjective, noun'), 'Tính từ, Danh từ');
  assert.equal(fmtPos('verb / noun'), 'Động từ, Danh từ');
});

test('ISSUE-20: All 6 UI polish fixes (no stray paren space, sticky popover CTA, short phrase deck name, empty deck CTA, sticky left panel, clickable radio)', () => {
  // 20.1 Stray space inside "( Ngữ pháp)"
  const convSrc = webSrc('practice-conversation.tsx');
  assert.doesNotMatch(convSrc, /Sửa tự nhiên hơn \(\{' '\}/);

  // 20.2 + NEW-03 Pinned bottom footer outside scroll container in WordLookupCard / WordLookupPopover
  const popoverSrc = webSrc('components/word-lookup-popover.tsx');
  assert.match(popoverSrc, /data-testid="word-lookup-footer"/);
  assert.match(popoverSrc, /scrollBody && 'min-h-0 flex-1 overflow-y-auto/);
  assert.doesNotMatch(
    popoverSrc,
    /sticky\s+bottom-0[^"]*-mb-4/,
    'WordLookupCard footer must not sit inside scrolled padded container via sticky bottom-0 -mb-4',
  );

  // 20.3 Short auto-deck name for Phrase Studio
  const phraseCard = buildPhraseReviewCardPayload({
    enrollmentId: 'enr-1',
    phrase: 'make a decision',
    meaningVi: 'đưa ra quyết định',
    exampleEn: 'We need to make a decision soon.',
    exampleVi: 'Chúng ta cần sớm đưa ra quyết định.',
    moduleTitle: 'Phân biệt Make & Do trong giao tiếp hằng ngày',
    category: 'collocations',
  });
  assert.ok(
    phraseCard.deck_name.length <= 34,
    `Expected concise deck_name <= 34 chars, got "${phraseCard.deck_name}" (${phraseCard.deck_name.length})`,
  );

  // 20.4 Empty custom deck quick CTA back to Tất cả bộ thẻ
  const deckSrc = webSrc('practice-review-deck.tsx');
  assert.match(deckSrc, /empty-deck-back-all-btn/);

  // 20.5 Sticky left column on Listening & Speaking
  const listeningSrc = webSrc('practice-listening.tsx');
  const speakingSrc = webSrc('practice-speaking.tsx');
  assert.match(listeningSrc, /learner-canvas-span-5[^"]*lg:sticky/);
  assert.match(speakingSrc, /learner-canvas-span-5[^"]*lg:sticky/);

  // 20.6 Radio input in Reading MCQ is visible and not clipped to 1px x 1px
  const practiceCss = webSrc('ai-practice.css');
  assert.doesNotMatch(
    practiceCss,
    /\.practice-option-label\s+input\[type='radio'\]\s*\{[^}]*clip:\s*rect\(0,\s*0,\s*0,\s*0\)/,
    'Reading MCQ radio input must not be clipped to 1px x 1px behind option label',
  );
});

test('POST-FIX-21: live AI conversation and dictionary calls pass AI_REQUEST_TIMEOUT_MS instead of 10s default', () => {
  const convSrc = webSrc('practice-conversation.tsx');
  const dictSrc = webSrc('lib/dictionary-api.ts');
  assert.ok(
    (convSrc.match(/timeoutMs:\s*AI_REQUEST_TIMEOUT_MS/g) ?? []).length >= 4,
    'Expected start, turn, finish, and turn audio calls in practice-conversation.tsx to pass AI_REQUEST_TIMEOUT_MS',
  );
  assert.ok(
    (dictSrc.match(/timeoutMs:\s*AI_REQUEST_TIMEOUT_MS/g) ?? []).length >= 2,
    'Expected single-word AI lookup and selection translation in dictionary-api.ts to pass AI_REQUEST_TIMEOUT_MS',
  );
});

test('NEW-02: Speaking left summary progress bars localize all IELTS and General Comm criteria consistently', () => {
  const speakingSrc = webSrc('practice-speaking.tsx');
  assert.doesNotMatch(
    speakingSrc,
    /<span className="text-muted-foreground">\{criterion\.title\}<\/span>/,
    'Left summary progress bar must not render raw criterion.title',
  );
  assert.doesNotMatch(
    speakingSrc,
    /<span className="text-muted-foreground">\s*\{omittedCriterionLabel\(omittedCode\)\}\s*<\/span>/,
    'Left summary omitted criterion must pass through formatCriterionDisplayTitle',
  );
  assert.ok(
    (speakingSrc.match(/formatCriterionDisplayTitle\(/g) ?? []).length >= 4,
    'Expected both left summary column and right detail cards to call formatCriterionDisplayTitle',
  );

  assert.equal(
    rubricCatalog.formatCriterionDisplayTitle('fluency_and_coherence', 'Fluency and Coherence'),
    'Độ trôi chảy & Mạch lạc',
  );
  assert.equal(
    rubricCatalog.formatCriterionDisplayTitle('lexical_resource', 'Lexical Resource'),
    'Vốn từ vựng',
  );
  assert.equal(
    rubricCatalog.formatCriterionDisplayTitle(
      'grammatical_range_and_accuracy',
      'Grammatical Range and Accuracy',
    ),
    'Ngữ pháp & Độ chính xác',
  );
  assert.equal(
    rubricCatalog.formatCriterionDisplayTitle('pronunciation', 'Phát âm (Pronunciation)'),
    'Phát âm',
  );
  assert.equal(
    rubricCatalog.formatCriterionDisplayTitle(
      'communicative_fluency',
      'Communicative Fluency & Coherence',
    ),
    'Độ trôi chảy & Mạch lạc',
  );
  assert.equal(
    rubricCatalog.formatCriterionDisplayTitle(
      'pronunciation_intelligibility',
      'Pronunciation & Intelligibility',
    ),
    'Phát âm & Độ rõ tiếng',
  );
  assert.equal(
    rubricCatalog.formatCriterionDisplayTitle(
      'factual_information_locating',
      'Factual Information & Detail Locating',
    ),
    'Định vị thông tin & Dẫn chứng',
  );
  assert.equal(
    rubricCatalog.formatCriterionDisplayTitle(
      'main_idea_comprehension',
      'Main Idea & Context Comprehension',
    ),
    'Nắm ý chính & Ngữ cảnh',
  );
  assert.doesNotMatch(
    speakingSrc,
    /Phát âm \(Pronunciation\)/,
    'Omitted criterion fallback must be pure Vietnamese without English parenthetical',
  );
});

test('NEW-03: WordLookupPopover and SelectionTranslateWrapper split scrollable content from fixed footer so scrolled text cannot peek below Save CTA', () => {
  const popoverSrc = webSrc('components/word-lookup-popover.tsx');
  assert.match(
    popoverSrc,
    /PopoverContent[\s\S]*flex\s+max-h-\[min\(78dvh,var\(--radix-popover-content-available-height,78dvh\)\)\][^"]*flex-col\s+overflow-hidden[^"]*p-0/,
    'PopoverContent must be an overflow-hidden flex column with p-0',
  );
  assert.match(
    popoverSrc,
    /data-testid=\{scrollBody \? 'word-lookup-scroll-body' : undefined\}/,
    'WordLookupCard must isolate scrollable content inside word-lookup-scroll-body',
  );
  assert.match(
    popoverSrc,
    /scrollBody \? 'shrink-0 bg-popover px-4 py-3' : 'pt-3'/,
    'WordLookupCard footer must be shrink-0 outside the scroll container when scrollBody is active',
  );
  assert.match(popoverSrc, /data-testid="selection-translate-scroll-body"/);
  assert.match(popoverSrc, /data-testid="selection-translate-footer"/);
});

test('NEW-04: Review deck keeps allDeckItems pool for 1-card MCQ distractors and stable custom deck bar', () => {
  const mkCard = (
    id: string,
    promptFront: string,
    answerBack: string,
    deckName: string | null,
    sourceType: FsrsReviewCardLike['source_type'] = 'learner_saved',
  ): FsrsReviewCardLike & { deck_name: string | null } => ({
    id,
    source_type: sourceType,
    skill: 'reading',
    category: 'vocabulary',
    prompt_front: promptFront,
    answer_back: answerBack,
    example_sentence: null,
    deck_name: deckName,
    leitner_box: 1,
    due_at: '2026-12-15T00:00:00.000Z',
    status: 'active',
    is_due: true,
  });

  const c1 = mkCard('c1', 'sustainable', 'bền vững, duy trì lâu dài', 'IELTS Reading');
  const c2 = mkCard('c2', 'fluctuate', 'dao động, biến động', null, 'lesson_takeaway');
  const c3 = mkCard('c3', 'resilient', 'kiên cường, phục hồi nhanh', null, 'ai_practice_error');
  const c4 = mkCard('c4', 'commuter', 'người đi làm hằng ngày', 'Lỗi nói AI');
  const allDeckItems = [c1, c2, c3, c4];

  // Filtered 1-card deck alone cannot produce 4 MCQ options
  assert.equal(buildMcqChoices(c1, [c1]), null);

  // Combining filtered 1-card deck with cached allDeckItems produces 4 valid distinct MCQ choices
  const mcqPool = buildMcqDistractorPool([c1], allDeckItems);
  const choices = buildMcqChoices(c1, mcqPool);
  assert.ok(choices && choices.length === 4, 'Expected 4 MCQ choices for 1-card custom deck');
  assert.equal(choices.filter((choice) => choice.isCorrect).length, 1);
  assert.equal(choices.find((choice) => choice.isCorrect)?.text, 'bền vững, duy trì lâu dài');

  // Creating an empty custom deck must NOT drop existing custom decks or counts
  const mergedCustom = mergeCustomDeckNames(
    ['IELTS Reading', 'Lỗi nói AI'],
    ['Từ vựng Giao tiếp', 'ielts reading'],
  );
  assert.deepEqual(mergedCustom, ['IELTS Reading', 'Lỗi nói AI', 'Từ vựng Giao tiếp']);

  const deckList = buildVocabDeckList(allDeckItems, mergedCustom);
  const customNames = deckList
    .filter((d) => d.kind === 'custom')
    .map((d) => `${d.name}:${d.count}`);
  assert.deepEqual(customNames, ['IELTS Reading:1', 'Lỗi nói AI:1', 'Từ vựng Giao tiếp:0']);

  // Merging an updated card replaces the stale entry by id without duplicating
  const movedC1 = { ...c1, deck_name: 'Từ vựng Giao tiếp' };
  const updatedPool = mergeReviewCardPool(allDeckItems, [movedC1]);
  assert.equal(updatedPool.length, 4);
  assert.equal(updatedPool.find((c) => c.id === 'c1')?.deck_name, 'Từ vựng Giao tiếp');

  // Verify PracticeReviewDeck wires allDeckItems, buildMcqDistractorPool, mergeCustomDeckNames, and multi-page catalog prefetch
  const deckSrc = webSrc('practice-review-deck.tsx');
  assert.match(deckSrc, /const \[allDeckItems, setAllDeckItems\]/);
  assert.match(deckSrc, /buildMcqDistractorPool\(items, allDeckItems\)/);
  assert.match(deckSrc, /buildVocabDeckList\(deckCatalogItems, customDecks\)/);
  assert.match(deckSrc, /mergeCustomDeckNames\(/);
  assert.match(deckSrc, /collectPages<ReviewCard>/);
  assert.doesNotMatch(
    deckSrc,
    /if\s*\(deckSelection\.kind\s*===\s*'all'\)\s*return;/,
    'Catalog prefetch must not skip non-deck filtered deep-links like ?den-han=1 or ?ky-nang=...',
  );

  // Archived cards must not leak as MCQ distractors for active cards
  const archivedCard: FsrsReviewCardLike & { deck_name: string | null } = {
    ...mkCard('c-arch', 'obsolete', 'lỗi thời, đã lưu trữ', 'Old Deck'),
    status: 'archived',
  };
  const poolExcludingArchived = buildMcqDistractorPool([c1], [...allDeckItems, archivedCard]);
  assert.equal(
    poolExcludingArchived.some((c) => c.id === 'c-arch'),
    false,
    'Active study MCQ pool must exclude archived cards from distractors',
  );

  // Multi-line dictionary review cards must produce concise single-line MCQ choices + localized POS
  const dictPayload = buildReviewCardPayloadFromDictionary({
    enrollmentId: 'enr-1',
    entry: {
      ...buildLocalFallbackEntry('could'),
      pos: 'modal verb',
      primary_meaning_vi: 'có thể (lịch sự, khả năng trong quá khứ)',
      collocations: [{ phrase: 'could you please', meaning_vi: 'bạn vui lòng ... được không' }],
      vietnamese_pitfall: 'Sau "could" luôn dùng động từ nguyên mẫu không "to".',
    },
    sourceLabel: 'Ordering Coffee Like a Local',
  });
  assert.match(dictPayload.answer_back, /^\(Động từ khuyết thiếu\) có thể/);
  assert.doesNotMatch(dictPayload.answer_back, /\(modal verb\)/);
  const normDict = normalizeReviewCard({
    ...c1,
    id: 'c-dict',
    prompt_front: dictPayload.prompt_front,
    answer_back: dictPayload.answer_back,
  });
  assert.equal(
    normDict.targetAnswer,
    '(Động từ khuyết thiếu) có thể (lịch sự, khả năng trong quá khứ)',
  );
  assert.ok(normDict.explanation.includes('Cụm hay gặp: could you please'));
  assert.ok(!normDict.targetAnswer.includes('Nguồn:'));

  // Server deck casing upgrades lowercase localStorage names cleanly
  assert.deepEqual(
    mergeCustomDeckNames(['ielts reading', 'Từ vựng Giao tiếp'], ['IELTS Reading'], true),
    ['IELTS Reading', 'Từ vựng Giao tiếp'],
  );

  // NEW-05 defensive UI guard on PracticeWritingWorkspace for historical DB pronunciation errors
  const writingSrc = webSrc('practice-writing.tsx');
  assert.match(
    writingSrc,
    /err\.category === 'pronunciation'\s*\?\s*'coherence'\s*:\s*err\.category/,
  );
});
