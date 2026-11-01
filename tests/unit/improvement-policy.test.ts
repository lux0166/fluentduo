import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  hasImproved,
  normalizedPrompt,
} from '../../apps/api/src/modules/learning/improvement/improvement.policy';

test('unseen-task identity ignores presentation, compatibility characters and option changes', () => {
  assert.equal(normalizedPrompt('  Ｃｈｏｏｓｅ\nTHE\t past tense.  '), 'choose the past tense.');
  assert.equal(
    normalizedPrompt('Choose the past tense.'),
    normalizedPrompt('choose   THE past tense.'),
  );
  assert.notEqual(
    normalizedPrompt('Describe your first project.'),
    normalizedPrompt('Describe your next project.'),
  );
});

test('improvement requires a higher observed support outcome, without treating maintenance or decline as improvement', () => {
  assert.equal(hasImproved('needs_practice', 'with_support'), true);
  assert.equal(hasImproved('needs_practice', 'independent'), true);
  assert.equal(hasImproved('with_support', 'independent'), true);
  assert.equal(hasImproved('with_support', 'with_support'), false);
  assert.equal(hasImproved('with_support', 'needs_practice'), false);
  assert.equal(hasImproved('independent', 'independent'), false);
});
