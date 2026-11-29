import assert from 'node:assert/strict';
import { test } from 'node:test';
import { firstConversationInput } from '../../apps/api/src/modules/first-conversation/first-conversation.schemas';

test('IELTS accepts an optional half-band target and rejects it for other goals', () => {
  const answer = (goal: string, target_band?: number) =>
    firstConversationInput.safeParse({
      action: 'answer',
      version: 1,
      answer: { step: 'goal', goal, ...(target_band !== undefined && { target_band }) },
    }).success;
  assert.equal(answer('ielts', 6.5), true);
  assert.equal(answer('ielts'), true);
  assert.equal(answer('ielts', 6.7), false);
  assert.equal(answer('work', 6.5), false);
});
