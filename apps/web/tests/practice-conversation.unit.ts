import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CONVERSATION_SCENARIO_ITEMS,
  formatTurnProgressLabel,
  parsePracticeDeepLinks,
} from '../src/practice-conversation-utils';

test('CONVERSATION_SCENARIO_ITEMS starts with weakness_focus default scenario', () => {
  assert.equal(CONVERSATION_SCENARIO_ITEMS.length, 5);
  assert.equal(CONVERSATION_SCENARIO_ITEMS[0]?.kind, 'weakness_focus');
});

test('parsePracticeDeepLinks routes ?che-do=tro-chuyen, ?on-the=1&ky-nang=, and ?chu-de= safely', () => {
  const convParams = new URLSearchParams('ho-so=123&che-do=tro-chuyen&chu-de=Word%20stress');
  const convLinks = parsePracticeDeepLinks(convParams);
  assert.equal(convLinks.activeTab, 'conversation');
  assert.equal(convLinks.topicHint, 'Word stress');
  assert.equal(convLinks.focusReviewDeck, false);

  const fsrsParams = new URLSearchParams('ho-so=123&ky-nang=writing&on-the=1');
  const fsrsLinks = parsePracticeDeepLinks(fsrsParams);
  assert.equal(fsrsLinks.activeTab, 'practice');
  assert.equal(fsrsLinks.focusReviewDeck, true);
  assert.equal(fsrsLinks.reviewSkill, 'writing');

  const invalidSkill = new URLSearchParams('ky-nang=unknown');
  assert.equal(parsePracticeDeepLinks(invalidSkill).reviewSkill, '');
});

test('formatTurnProgressLabel formats bounded integer progress cleanly', () => {
  assert.equal(formatTurnProgressLabel(3, 12), '3/12 lượt');
  assert.equal(formatTurnProgressLabel(-1, 12), '0/12 lượt');
});
