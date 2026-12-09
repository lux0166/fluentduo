import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  countAiEnglishWords,
  describeAiWritingReadiness,
  formatAiExamShortCode,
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
});
