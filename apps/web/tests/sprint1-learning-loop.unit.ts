import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  buildLocalFallbackEntry,
  buildReviewCardPayloadFromDictionary,
  extractSentenceAroundWord,
  isEnglishLookupQuery,
  tokenizeClickableText,
} from '../src/lib/dictionary-api';
import {
  buildActivity14dModel,
  computeReviewDeckKpis,
  filterNotebookCards,
  formatNotebookSourceBadge,
  LONG_TERM_STABILITY_DAYS,
  sanitizeInProgressItems,
  type NotebookCardLike,
} from '../src/learner-dashboard-analytics-utils';
import { buildCommandAttentionItems } from '../src/components/shell/learner-command-utils';

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB_SRC_DIR = path.resolve(TEST_DIR, '../src');

function makeCard(overrides: Partial<NotebookCardLike> & { id: string }): NotebookCardLike {
  return {
    id: overrides.id,
    source_type: overrides.source_type ?? 'learner_saved',
    skill: overrides.skill ?? 'reading',
    category: overrides.category ?? 'vocabulary',
    prompt_front: overrides.prompt_front ?? 'resilient',
    answer_back: overrides.answer_back ?? 'kiên cường, phục hồi nhanh',
    example_sentence: overrides.example_sentence ?? null,
    status: overrides.status ?? 'active',
    fsrs_stability: overrides.fsrs_stability ?? 5,
  };
}

test('extractSentenceAroundWord returns exact sentence across multi-sentence passages and abbreviations', () => {
  const passage =
    'Dr. Tran scored 6.5 on her first try. Small teams stayed resilient despite rising costs! Did they adapt quickly?';

  const resilientIdx = passage.indexOf('resilient');
  assert.equal(
    extractSentenceAroundWord(passage, resilientIdx, 'resilient'.length),
    'Small teams stayed resilient despite rising costs!',
  );

  const scoredIdx = passage.indexOf('scored');
  assert.equal(
    extractSentenceAroundWord(passage, scoredIdx, 'scored'.length),
    'Dr. Tran scored 6.5 on her first try.',
  );

  const adaptIdx = passage.indexOf('adapt');
  assert.equal(
    extractSentenceAroundWord(passage, adaptIdx, 'adapt'.length),
    'Did they adapt quickly?',
  );

  const multiline = 'First line context.\nThe second line mentions fluctuate clearly.\nThird line.';
  const flucIdx = multiline.indexOf('fluctuate');
  assert.equal(
    extractSentenceAroundWord(multiline, flucIdx, 'fluctuate'.length),
    'The second line mentions fluctuate clearly.',
  );

  const longNoPunct = `${'word '.repeat(140)}resilient ${'tail '.repeat(60)}`.trim();
  const longIdx = longNoPunct.indexOf('resilient');
  const snippet = extractSentenceAroundWord(longNoPunct, longIdx, 'resilient'.length);
  assert.ok(snippet.length <= 500);
  assert.ok(snippet.includes('resilient'));
});

test('tokenizeClickableText selects standalone English words without slicing Vietnamese diacritic words', () => {
  const mixed = 'Giáo viên nhắc nhấn trọng âm từ resilient và cụm decision-making trong bài đọc.';
  const tokens = tokenizeClickableText(mixed);
  assert.equal(tokens.map((t) => t.value).join(''), mixed);

  const wordValues = tokens.filter((t) => t.type === 'word').map((t) => t.value);
  assert.ok(wordValues.includes('resilient'));
  assert.ok(wordValues.includes('decision-making'));
  assert.ok(!wordValues.includes('vi'));
  assert.ok(!wordValues.includes('nh'));
  assert.ok(!wordValues.includes('tr'));
  assert.ok(!wordValues.includes('ng'));
});

test('isEnglishLookupQuery validates English lookup terms and rejects Vietnamese/long queries', () => {
  assert.equal(isEnglishLookupQuery('resilient'), true);
  assert.equal(isEnglishLookupQuery('take off'), true);
  assert.equal(isEnglishLookupQuery('look forward to'), true);
  assert.equal(isEnglishLookupQuery("don't"), true);
  assert.equal(isEnglishLookupQuery('decision-making'), true);

  assert.equal(isEnglishLookupQuery(''), false);
  assert.equal(isEnglishLookupQuery('a'), false);
  assert.equal(isEnglishLookupQuery('Giáo trình'), false);
  assert.equal(isEnglishLookupQuery('Ôn tập'), false);
  assert.equal(isEnglishLookupQuery('this is way too many words for lookup'), false);
});

test('buildLocalFallbackEntry and buildReviewCardPayloadFromDictionary preserve exact context sentence', () => {
  const known = buildLocalFallbackEntry('Resilient');
  assert.equal(known.normalized, 'resilient');
  assert.ok(known.ipa.length > 0);
  assert.ok(known.collocations.length > 0);
  assert.ok(Boolean(known.vietnamese_pitfall));

  const payload = buildReviewCardPayloadFromDictionary({
    enrollmentId: '11111111-1111-1111-1111-111111111111',
    entry: known,
    exampleSentence: 'Small teams stayed resilient despite rising costs.',
    skill: 'reading',
    sourceLabel: 'Bài đọc',
  });
  assert.equal(payload.category, 'vocabulary');
  assert.equal(payload.skill, 'reading');
  assert.equal(payload.example_sentence, 'Small teams stayed resilient despite rising costs.');
  assert.ok(payload.prompt_front.includes('Resilient'));
  assert.ok(payload.answer_back.includes(known.primary_meaning_vi));

  const unknown = buildLocalFallbackEntry('quasarflux');
  assert.equal(unknown.source, 'fallback');
  assert.equal(unknown.normalized, 'quasarflux');
  assert.ok(unknown.primary_meaning_vi.includes('quasarflux'));
});

test('buildActivity14dModel builds exactly 14 sequential days with 5 real categories and zero fake numbers', () => {
  const emptyModel = buildActivity14dModel({ entries: [], asOfDate: '2026-12-14' });
  assert.equal(emptyModel.days.length, 14);
  assert.equal(emptyModel.days[0]?.date, '2026-12-01');
  assert.equal(emptyModel.days[13]?.date, '2026-12-14');
  assert.equal(emptyModel.days[13]?.isToday, true);
  assert.equal(emptyModel.days[12]?.isToday, false);
  assert.equal(emptyModel.grandTotal, 0);
  assert.equal(emptyModel.activeDays, 0);
  assert.equal(emptyModel.maxTotal, 1);

  const activeModel = buildActivity14dModel({
    asOfDate: '2026-12-14',
    entries: [
      {
        date: '2026-12-10',
        lesson_1v1: 1,
        homework: 2,
        vocab: 5,
        ai_practice: 0,
        exam: 1,
        total: 9,
      },
      {
        date: '2026-12-14',
        lesson_1v1: 0,
        homework: 0,
        vocab: 3,
        ai_practice: 2,
        exam: 0,
        total: 5,
      },
      {
        // Outside 14-day window: must not inflate totals
        date: '2026-11-01',
        lesson_1v1: 4,
        homework: 4,
        vocab: 4,
        ai_practice: 4,
        exam: 4,
        total: 20,
      },
    ],
  });

  assert.equal(activeModel.days.length, 14);
  assert.equal(activeModel.grandTotal, 14);
  assert.equal(activeModel.activeDays, 2);
  assert.equal(activeModel.maxTotal, 9);
  assert.deepEqual(activeModel.categoryTotals, {
    lesson_1v1: 1,
    homework: 2,
    vocab: 8,
    ai_practice: 2,
    exam: 1,
  });
  const dec10 = activeModel.days.find((d) => d.date === '2026-12-10');
  assert.equal(dec10?.total, 9);
  assert.equal(dec10?.shortLabel, '10/12');
});

test('sanitizeInProgressItems enforces safe student routes, dedupes, sorts newest first, and caps at 4', () => {
  assert.deepEqual(sanitizeInProgressItems(null), []);
  assert.deepEqual(sanitizeInProgressItems([]), []);

  const cleaned = sanitizeInProgressItems([
    {
      kind: 'exam',
      id: 'ex-1',
      title: 'IELTS Reading Test 1',
      subtitle: 'Đang làm câu 12/40',
      href: '/student/de-thi/lam-bai/ex-1',
      started_at: '2026-12-14T08:00:00Z',
    },
    {
      kind: 'exam',
      id: 'ex-1',
      title: 'Duplicate exam',
      subtitle: 'dup',
      href: '/student/de-thi/lam-bai/ex-1',
      started_at: '2026-12-14T09:00:00Z',
    },
    {
      kind: 'ai_practice',
      id: 'ai-2',
      title: 'Phiên nói Part 2',
      subtitle: 'Đang dở 2/4 lượt',
      href: '/student/tu-luyen?phien=ai-2',
      started_at: '2026-12-14T10:30:00Z',
    },
    {
      kind: 'exam',
      id: 'evil',
      title: 'Bad link',
      subtitle: '',
      href: 'https://evil.example/phish',
      started_at: '2026-12-14T12:00:00Z',
    },
  ]);

  assert.equal(cleaned.length, 2);
  assert.equal(cleaned[0]?.id, 'ai-2');
  assert.equal(cleaned[1]?.id, 'ex-1');
});

test('computeReviewDeckKpis prefers backend vocab_deck counts and falls back to fsrs_stability >= 21', () => {
  assert.equal(LONG_TERM_STABILITY_DAYS, 21);

  const cards: NotebookCardLike[] = [
    makeCard({ id: 'c1', status: 'active', fsrs_stability: 21 }),
    makeCard({ id: 'c2', status: 'mastered', fsrs_stability: 45.5 }),
    makeCard({ id: 'c3', status: 'active', fsrs_stability: 20.9 }),
    makeCard({ id: 'c4', status: 'archived', fsrs_stability: 60 }),
  ];

  const fallback = computeReviewDeckKpis({
    summary: {
      due_count: 3,
      mastered_count: 1,
      box_counts: { box_1: 1, box_2: 1, box_3: 1, box_4: 0 },
      fsrs_counts: { new_count: 1, learning_count: 1, relearning_count: 0, review_count: 2 },
    },
    vocabDeck: null,
    cards,
  });
  assert.equal(fallback.dueToday, 3);
  assert.equal(fallback.reviewedToday, 0);
  assert.equal(fallback.learningCount, 2);
  assert.equal(fallback.longTermMasteredCount, 2);

  const fromDeckSummary = computeReviewDeckKpis({
    summary: {
      due_count: 5,
      mastered_count: 4,
      long_term_mastered_count: 8,
      learning_count: 11,
      box_counts: { box_1: 2, box_2: 1, box_3: 1, box_4: 0 },
    },
    vocabDeck: null,
    cards,
  });
  assert.equal(fromDeckSummary.dueToday, 5);
  assert.equal(fromDeckSummary.learningCount, 11);
  assert.equal(fromDeckSummary.longTermMasteredCount, 8);

  const fromApi = computeReviewDeckKpis({
    summary: {
      due_count: 4,
      mastered_count: 7,
      box_counts: { box_1: 2, box_2: 1, box_3: 1, box_4: 0 },
    },
    vocabDeck: {
      due_count: 4,
      reviewed_today_count: 6,
      learning_count: 9,
      long_term_mastered_count: 12,
    },
    cards,
  });
  assert.equal(fromApi.dueToday, 4);
  assert.equal(fromApi.reviewedToday, 6);
  assert.equal(fromApi.learningCount, 9);
  assert.equal(fromApi.longTermMasteredCount, 12);
});

test('filterNotebookCards and formatNotebookSourceBadge classify Unified Notebook entries cleanly', () => {
  const vocabCard = makeCard({
    id: 'v1',
    source_type: 'learner_saved',
    category: 'vocabulary',
    example_sentence: 'She is remarkably resilient.',
    answer_back: '(adj) kiên cường\nNguồn: Bài đọc',
  });
  const grammarCard = makeCard({
    id: 'g1',
    source_type: 'lesson_error',
    category: 'grammar',
    example_sentence: 'I graduated in 2022.',
    answer_back: 'Dùng quá khứ đơn khi có mốc thời gian.',
  });
  const savedGrammarCard = makeCard({
    id: 'g2',
    source_type: 'learner_saved',
    category: 'grammar',
    example_sentence: null,
    answer_back: 'Công thức: S + have/has + V3',
  });
  const hwCard = makeCard({
    id: 'h1',
    source_type: 'homework_error',
    category: 'pronunciation',
    example_sentence: null,
    answer_back: 'Chú ý âm cuối /s/.',
  });
  const teacherCard = makeCard({
    id: 't1',
    source_type: 'teacher_pushed',
    category: 'vocabulary',
    example_sentence: null,
    answer_back: 'nghĩa ngắn gọn',
  });

  const pool = [vocabCard, grammarCard, savedGrammarCard, hwCard, teacherCard];

  assert.equal(filterNotebookCards(pool, 'all').length, 5);
  assert.deepEqual(
    filterNotebookCards(pool, 'vocabulary').map((c) => c.id),
    ['v1', 't1'],
  );
  assert.deepEqual(
    filterNotebookCards(pool, 'errors_grammar').map((c) => c.id),
    ['g1', 'g2', 'h1'],
  );
  assert.deepEqual(
    filterNotebookCards(pool, 'with_notes').map((c) => c.id),
    ['v1', 'g1', 'g2'],
  );

  assert.equal(formatNotebookSourceBadge(vocabCard), 'Bài đọc');
  assert.equal(formatNotebookSourceBadge(grammarCard), 'Buổi 1–1');
  assert.equal(formatNotebookSourceBadge(savedGrammarCard), 'Tự lưu');
  assert.equal(formatNotebookSourceBadge(hwCard), 'Bài tập GV');
  assert.equal(formatNotebookSourceBadge(teacherCard), 'Giảng viên gửi');
});

test('Sprint 1 visible Vietnamese copy contains zero raw FSRS jargon and updates Ctrl+K placeholder', () => {
  const filesWithoutRawFsrs = [
    'learner-review.tsx',
    'practice-review-deck.tsx',
    'learner-dashboard.tsx',
    'learner-dashboard-analytics.tsx',
    'learner-dashboard-analytics-utils.ts',
    'components/shell/learner-command-palette.tsx',
    'components/shell/learner-command-utils.ts',
  ];

  for (const rel of filesWithoutRawFsrs) {
    const src = readFileSync(path.join(WEB_SRC_DIR, rel), 'utf8');
    assert.doesNotMatch(src, /\bFSRS\b/, `${rel} must not contain raw uppercase FSRS copy`);
  }

  const shellSrc = readFileSync(
    path.join(WEB_SRC_DIR, 'components/shell/learner-shell.tsx'),
    'utf8',
  );
  assert.doesNotMatch(shellSrc, /Ôn tập từ vựng \(FSRS\)/);
  assert.ok(shellSrc.includes("label: 'Ôn tập & Sổ tay'"));

  const paletteSrc = readFileSync(
    path.join(WEB_SRC_DIR, 'components/shell/learner-command-palette.tsx'),
    'utf8',
  );
  assert.ok(paletteSrc.includes('Tìm tính năng hoặc tra từ tiếng Anh…'));

  const attention = buildCommandAttentionItems({
    enrollmentId: 'enr-1',
    overdueTasks: 0,
    pendingTasks: 0,
    dueReviewCount: 5,
    nextLessonAt: null,
    nextLessonId: null,
  });
  assert.equal(attention[0]?.kind, 'due_fsrs');
  assert.doesNotMatch(attention[0]?.title ?? '', /\bFSRS\b/i);
  assert.doesNotMatch(attention[0]?.badge ?? '', /\bFSRS\b/i);
});
