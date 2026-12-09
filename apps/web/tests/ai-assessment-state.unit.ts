import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  combineWritingDraftsForCompat,
  countAiEnglishWords,
  countCompletedWritingTasks,
  describeAiWritingReadiness,
  extractClozeBlankNumber,
  formatAiExamShortCode,
  getAiExamParts,
  getReviewSectionFilterLabel,
  initWritingDrafts,
  mergeWritingDraftsLocalWins,
  resolvePartForQuestionSection,
  resolvePassagesForQuestion,
  splitClozePassageBody,
} from '../src/assessment/ai-assessment-state';

test('countAiEnglishWords counts English words accurately and ignores empty/numeric noise', () => {
  assert.equal(countAiEnglishWords(''), 0);
  assert.equal(countAiEnglishWords('   12345 !!! --- '), 0);
  assert.equal(countAiEnglishWords('I have a clear plan for Friday.'), 7);
  assert.equal(
    countAiEnglishWords('Our team completed the review, and we will share the summary tomorrow.'),
    12,
  );
});

test('formatAiExamShortCode produces uppercase 8-char code without hyphens', () => {
  assert.equal(formatAiExamShortCode('ab12cd34-5678-49ab-cdef-0123456789ab'), 'AB12CD34');
});

test('describeAiWritingReadiness classifies empty, too_short, minimum_met, and target_met', () => {
  assert.equal(describeAiWritingReadiness(0, 30), 'empty');
  assert.equal(describeAiWritingReadiness(9, 30), 'too_short');
  assert.equal(describeAiWritingReadiness(10, 30), 'minimum_met');
  assert.equal(describeAiWritingReadiness(29, 30), 'minimum_met');
  assert.equal(describeAiWritingReadiness(30, 30), 'target_met');
  assert.equal(describeAiWritingReadiness(85, 30), 'target_met');
  // v2 per-task minimum threshold (15 words)
  assert.equal(describeAiWritingReadiness(14, 50, 15), 'too_short');
  assert.equal(describeAiWritingReadiness(15, 50, 15), 'minimum_met');
  assert.equal(describeAiWritingReadiness(50, 50, 15), 'target_met');
});

test('getAiExamParts and resolvePartForQuestionSection map 5-Part v2 and 4-Part v1 accurately', () => {
  const v2Parts = getAiExamParts('ai-placement-v2');
  assert.equal(v2Parts.length, 5);
  assert.deepEqual(
    v2Parts.map((p) => p.partLabel),
    ['Part 1', 'Part 2', 'Part 3', 'Part 4', 'Part 5'],
  );
  assert.equal(resolvePartForQuestionSection('ai-placement-v2', 'grammar_vocab').id, 'part1');
  assert.equal(resolvePartForQuestionSection('ai-placement-v2', 'cloze').id, 'part2');
  assert.equal(resolvePartForQuestionSection('ai-placement-v2', 'reading_single').id, 'part3');
  assert.equal(resolvePartForQuestionSection('ai-placement-v2', 'reading_double').id, 'part4');
  assert.equal(resolvePartForQuestionSection('ai-placement-v2', 'pragmatics').id, 'part4');

  const v1Parts = getAiExamParts('ai-placement-v1');
  assert.equal(v1Parts.length, 4);
  assert.equal(resolvePartForQuestionSection('ai-placement-v1', 'reading').id, 'reading');
  assert.equal(resolvePartForQuestionSection('ai-placement-v1', 'pragmatics').id, 'pragmatics');

  assert.equal(getReviewSectionFilterLabel('ai-placement-v2', 'cloze'), 'Part 2: Điền đoạn');
  assert.equal(getReviewSectionFilterLabel('ai-placement-v2', 'reading_double'), 'Part 4: Đọc kép');
  assert.equal(getReviewSectionFilterLabel('ai-placement-v2', 'pragmatics'), 'Part 4: Giao tiếp');
  assert.equal(getReviewSectionFilterLabel('ai-placement-v1', 'reading'), 'Part 2: Đọc hiểu');
  assert.equal(getReviewSectionFilterLabel('ai-placement-v1', 'pragmatics'), 'Part 3: Giao tiếp');
});

test('extractClozeBlankNumber and splitClozePassageBody parse [1]-[3] markers safely', () => {
  assert.equal(extractClozeBlankNumber('Select the best word for blank [2] in Memo.'), 2);
  assert.equal(extractClozeBlankNumber('Complete the missing connector.', 2), 3);
  assert.equal(extractClozeBlankNumber('No marker here.'), null);

  const segments = splitClozePassageBody('Send it [1] noon, [2] wait until [3].');
  assert.deepEqual(segments, [
    { type: 'text', text: 'Send it ' },
    { type: 'blank', number: 1, raw: '[1]' },
    { type: 'text', text: ' noon, ' },
    { type: 'blank', number: 2, raw: '[2]' },
    { type: 'text', text: ' wait until ' },
    { type: 'blank', number: 3, raw: '[3]' },
    { type: 'text', text: '.' },
  ]);
});

test('dual writing draft helpers initialize, merge local-wins, combine compat text, and count completed tasks', () => {
  assert.deepEqual(initWritingDrafts({ writing_draft: 'Legacy v1 draft' }), {
    task1: 'Legacy v1 draft',
    task2: '',
  });
  assert.deepEqual(
    initWritingDrafts({
      writing_draft: 'Legacy fallback',
      writing_drafts: { task1: 'Task 1 email text', task2: 'Task 2 essay text' },
    }),
    { task1: 'Task 1 email text', task2: 'Task 2 essay text' },
  );
  assert.deepEqual(
    initWritingDrafts({
      writing_draft: 'Legacy v1 row draft',
      writing_drafts: { task1: '', task2: '' },
    }),
    { task1: 'Legacy v1 row draft', task2: '' },
  );

  assert.deepEqual(
    mergeWritingDraftsLocalWins(
      { task1: 'Server T1', task2: 'Server T2' },
      { task1: 'Local T1 edited', task2: '' },
    ),
    { task1: 'Local T1 edited', task2: 'Server T2' },
  );

  assert.equal(
    combineWritingDraftsForCompat({ task1: 'First reply.', task2: 'Second opinion.' }, true),
    '[Task 1]\nFirst reply.\n\n[Task 2]\nSecond opinion.',
  );
  assert.equal(
    combineWritingDraftsForCompat({ task1: 'Only first reply.', task2: '' }, true),
    'Only first reply.',
  );
  assert.equal(
    combineWritingDraftsForCompat({ task1: 'V1 essay.', task2: 'Ignored.' }, false),
    'V1 essay.',
  );

  const fifteenWords =
    'Our engineering team finished the verification checklist and will confirm final rollout timing before Friday.';
  assert.equal(countCompletedWritingTasks({ task1: '', task2: '' }, 15), 0);
  assert.equal(countCompletedWritingTasks({ task1: fifteenWords, task2: 'Too short' }, 15), 1);
  assert.equal(countCompletedWritingTasks({ task1: fifteenWords, task2: fifteenWords }, 15), 2);
});

test('resolvePassagesForQuestion returns matching single, cloze, double pair, and v1 fallback passages', () => {
  const exam = {
    passages: [
      {
        id: 'p_cloze_1',
        kind: 'cloze' as const,
        label: 'Memo',
        heading: 'Cloze 1',
        body: '[1] [2] [3]',
      },
      {
        id: 'p_single_1',
        kind: 'single' as const,
        label: 'Brief',
        heading: 'Single 1',
        body: 'Body 1',
      },
      {
        id: 'p_double_a',
        kind: 'double_a' as const,
        group_key: 'double_1',
        label: 'Doc 1',
        heading: 'Schedule',
        body: 'Original schedule',
      },
      {
        id: 'p_double_b',
        kind: 'double_b' as const,
        group_key: 'double_1',
        label: 'Doc 2',
        heading: 'Update Email',
        body: 'Updated room',
      },
    ],
    reading_passage: { label: 'Fallback', heading: 'Fallback Heading', body: 'Fallback Body' },
  };

  assert.deepEqual(
    resolvePassagesForQuestion(exam, { section: 'cloze', passage_id: 'p_cloze_1' }).map(
      (p) => p.id,
    ),
    ['p_cloze_1'],
  );
  assert.deepEqual(
    resolvePassagesForQuestion(exam, { section: 'reading_single', passage_id: 'p_single_1' }).map(
      (p) => p.id,
    ),
    ['p_single_1'],
  );
  assert.deepEqual(
    resolvePassagesForQuestion(exam, { section: 'reading_double', passage_id: 'p_double_a' }).map(
      (p) => p.id,
    ),
    ['p_double_a', 'p_double_b'],
  );
  assert.deepEqual(
    resolvePassagesForQuestion(
      { passages: [], reading_passage: exam.reading_passage },
      { section: 'reading' },
    ).map((p) => p.heading),
    ['Fallback Heading'],
  );
});
