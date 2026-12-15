import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildClozePrompt,
  buildMcqChoices,
  checkClozeAnswer,
  formatFsrsIntervalLabel,
  fsrsSourceTypeLabel,
  fsrsStateLabel,
  normalizeReviewCard,
  stripOptionPrefix,
} from '../src/learner-fsrs-utils';
import type { FsrsReviewCardLike } from '../src/learner-fsrs-utils';

function makeCard(overrides: Partial<FsrsReviewCardLike> & { id: string }): FsrsReviewCardLike {
  return {
    source_type: 'lesson_error',
    skill: 'speaking',
    category: 'grammar',
    prompt_front: 'Khắc phục lỗi: "I go yesterday"',
    answer_back: 'I went yesterday — Dùng thì quá khứ đơn cho yesterday.',
    example_sentence: 'I went to the market yesterday.',
    leitner_box: 1,
    due_at: '2026-10-24T10:00:00.000Z',
    status: 'active',
    is_due: true,
    ...overrides,
  };
}

test('stripOptionPrefix and normalizeReviewCard handle MCQ prefixes and takeaway cards cleanly', () => {
  assert.equal(
    stripOptionPrefix('B. Forty-two participants joined.'),
    'Forty-two participants joined.',
  );
  assert.equal(stripOptionPrefix('Regular answer without prefix'), 'Regular answer without prefix');

  const readingCard = makeCard({
    id: 'c-read',
    source_type: 'ai_practice_error',
    skill: 'reading',
    category: 'comprehension',
    prompt_front: 'Đọc câu 2: Từ đồng nghĩa của remote?',
    answer_back: 'B. Distant — Đoạn văn nói làm việc từ xa (distant).',
    example_sentence: 'B. Distant',
  });
  const normReading = normalizeReviewCard(readingCard);
  assert.equal(normReading.targetAnswer, 'Distant');
  assert.equal(normReading.ttsText, 'Distant');
  assert.equal(normReading.isTakeaway, false);

  const takeawayCard = makeCard({
    id: 'c-take',
    source_type: 'lesson_takeaway',
    skill: 'speaking',
    category: 'vocabulary',
    prompt_front: 'Ghi nhớ & đặt câu với cụm từ: "follow up on"',
    answer_back: 'Theo dõi tiếp công việc sau cuộc họp',
    example_sentence: 'I will follow up on the report tomorrow.',
  });
  const normTakeaway = normalizeReviewCard(takeawayCard);
  assert.equal(normTakeaway.targetAnswer, 'follow up on');
  assert.equal(normTakeaway.explanation, 'Theo dõi tiếp công việc sau cuộc họp');
  assert.equal(normTakeaway.isTakeaway, true);
});

test('buildMcqChoices requires at least 4 distinct cards and avoids duplicate distractors', () => {
  const c1 = makeCard({ id: 'c-1', example_sentence: 'I went yesterday.' });
  const c2 = makeCard({ id: 'c-2', example_sentence: 'She goes every day.' });
  const c3 = makeCard({ id: 'c-3', example_sentence: 'They have arrived.' });
  const c4 = makeCard({ id: 'c-4', example_sentence: 'He is working now.' });

  assert.equal(buildMcqChoices(c1, [c1, c2, c3]), null);

  const choices = buildMcqChoices(c1, [c1, c2, c3, c4]);
  assert.ok(choices);
  assert.equal(choices.length, 4);
  assert.equal(choices.filter((c) => c.isCorrect).length, 1);
  assert.equal(new Set(choices.map((c) => c.text)).size, 4);
});

test('buildClozePrompt masks takeaway phrase without leaking answer and checkClozeAnswer normalizes punctuation', () => {
  const takeaway = makeCard({
    id: 'c-take',
    source_type: 'lesson_takeaway',
    prompt_front: 'Ghi nhớ & đặt câu với cụm từ: "break the ice"',
    answer_back: 'Phá tan không khí ngượng ngùng ban đầu',
    example_sentence: 'A quick game helped break the ice.',
  });

  const cloze = buildClozePrompt(takeaway);
  assert.equal(cloze.prompt, 'A quick game helped ______.');
  assert.equal(cloze.answer, 'break the ice');
  assert.equal(checkClozeAnswer(' Break  the ice. ', cloze.answer), true);
  assert.equal(checkClozeAnswer('break a leg', cloze.answer), false);
});

test('formatFsrsIntervalLabel and fsrsStateLabel render concise Vietnamese FSRS labels', () => {
  assert.equal(formatFsrsIntervalLabel({ interval_days: 0, interval_minutes: 10 }), '10 phút');
  assert.equal(formatFsrsIntervalLabel({ interval_days: 0, interval_minutes: 120 }), '2 giờ');
  assert.equal(formatFsrsIntervalLabel({ interval_days: 4, interval_minutes: 5760 }), '4 ngày');
  assert.equal(formatFsrsIntervalLabel({ interval_days: 62, interval_minutes: 89280 }), '2 tháng');
  assert.equal(formatFsrsIntervalLabel(undefined, 0), 'Ôn lại');
  assert.equal(formatFsrsIntervalLabel(undefined, 3), '3 ngày');

  assert.equal(fsrsStateLabel('new'), 'Thẻ mới');
  assert.equal(fsrsStateLabel('learning'), 'Đang học');
  assert.equal(fsrsStateLabel('review'), 'Ôn tập');
  assert.equal(fsrsStateLabel('relearning'), 'Học lại');
});

test('normalizeReviewCard accepts learner_saved cards alongside system sources', () => {
  const savedCard = makeCard({
    id: 'c-saved',
    source_type: 'learner_saved',
    category: 'vocabulary',
    prompt_front: 'sustainable urbanism',
    answer_back: 'đô thị hóa bền vững',
    example_sentence: 'Cities embrace sustainable urbanism.',
  });
  const normalized = normalizeReviewCard(savedCard);
  assert.equal(normalized.promptFront, 'sustainable urbanism');
  assert.equal(normalized.targetAnswer, 'đô thị hóa bền vững');
  assert.equal(normalized.explanation, 'Cities embrace sustainable urbanism.');
  assert.equal(normalized.ttsText, 'Cities embrace sustainable urbanism.');

  assert.equal(fsrsSourceTypeLabel('exam_error'), 'Lỗi bài thi thử');
  const examCard = makeCard({
    id: 'c-exam',
    source_type: 'exam_error',
    skill: 'writing',
    category: 'grammar',
    prompt_front: 'Sửa lỗi bài thi (grammar): "Public transport reduce"',
    answer_back: 'Public transport reduces — Chủ ngữ không đếm được chia số ít.',
    example_sentence: 'Public transport reduces congestion.',
  });
  const normExam = normalizeReviewCard(examCard);
  assert.equal(normExam.targetAnswer, 'Public transport reduces congestion.');
});
