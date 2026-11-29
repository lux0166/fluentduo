import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildFirstConversationProposal,
  getConversationGuidance,
} from '../../apps/api/src/modules/first-conversation/first-conversation.policy';
import { firstConversationInput } from '../../apps/api/src/modules/first-conversation/first-conversation.schemas';

test('clear notes suggest a scenario and ambiguous or negated notes stay open', () => {
  const note = 'Mình muốn trình bày kết quả một dự án trong cuộc họp.';
  const guidance = getConversationGuidance('work', note);
  assert.equal(guidance.suggested, 'work_presentation');
  assert.equal(guidance.scenarios.length, 5);
  assert.equal(
    getConversationGuidance('work', 'Mình muốn phỏng vấn và viết email.').suggested,
    null,
  );
  assert.equal(getConversationGuidance('work', 'Mình không cần phỏng vấn.').suggested, null);
  assert.equal(getConversationGuidance('travel', note).suggested, null);
});

test('the deadline and barrier change the activities rather than only the summary', () => {
  const capacity = { mode: 'known', days: 2, minutes: 5 } as const;
  const proposal = buildFirstConversationProposal('work', capacity, 'work_presentation', {
    deadline: 'week',
    barrier: 'finding_words',
  });
  assert.match(proposal.activities[0]?.instruction ?? '', /ba từ/);
  assert.match(proposal.activities[1]?.title ?? '', /sắp gặp/);
  assert.match(proposal.reason, /sắp cần/);
});

test('the first activity and explanation distinguish two scenarios within the same goal', () => {
  const capacity = { mode: 'known', days: 2, minutes: 5 } as const;
  const interview = buildFirstConversationProposal('work', capacity, 'work_interview');
  const presentation = buildFirstConversationProposal('work', capacity, 'work_presentation');
  assert.match(interview.activities[0]?.title ?? '', /phỏng vấn/i);
  assert.match(presentation.activities[0]?.title ?? '', /thuyết trình/i);
  assert.notEqual(interview.reason, presentation.reason);
  assert.equal(presentation.activities.length, 2);
  assert.equal(
    buildFirstConversationProposal('work', { mode: 'known', days: 2, minutes: 0 }, 'work_interview')
      .activities[0]?.minutes,
    null,
  );
});

test('the seven-day proposal is specific to the goal and respects the reported capacity', () => {
  const proposal = buildFirstConversationProposal('work', {
    mode: 'known',
    days: 2,
    minutes: 5,
  });
  assert.equal(proposal.goal, 'work');
  assert.equal(proposal.kind, 'scheduled');
  assert.equal(proposal.activities.length, 2);
  const first = proposal.activities[0];
  assert.ok(first);
  assert.match(first.title, /công việc/i);
  assert.equal(
    proposal.activities.reduce((total, item) => total + (item.minutes ?? 0), 0),
    10,
  );
  const spacious = buildFirstConversationProposal('travel', {
    mode: 'known',
    days: 7,
    minutes: 30,
  });
  assert.equal(spacious.activities.length, 3);
  assert.ok(spacious.activities.every((item) => item.minutes === 10));
});

test('an unclear goal or unavailable time gives one optional activity without a schedule', () => {
  for (const proposal of [
    buildFirstConversationProposal('explore', { mode: 'known', days: 5, minutes: 20 }),
    buildFirstConversationProposal('study', { mode: 'unknown' }),
    buildFirstConversationProposal('study', { mode: 'known', days: 0, minutes: 20 }),
    buildFirstConversationProposal('study', { mode: 'known', days: 3, minutes: 0 }),
  ]) {
    assert.equal(proposal.kind, 'optional');
    assert.equal(proposal.activities.length, 1);
    assert.equal(proposal.activities[0]?.minutes, null);
  }
});

test('a partial capacity can be saved for later but cannot advance the interview', () => {
  const answer = { step: 'time', capacity: { mode: 'known', days: 3, minutes: null } };
  assert.equal(
    firstConversationInput.safeParse({ action: 'defer', version: 1, draft: answer }).success,
    true,
  );
  assert.equal(
    firstConversationInput.safeParse({ action: 'answer', version: 1, answer }).success,
    false,
  );
  assert.equal(
    firstConversationInput.safeParse({
      action: 'answer',
      version: 1,
      answer: { step: 'time', capacity: { mode: 'known', days: 8, minutes: 10 } },
    }).success,
    false,
  );
  assert.equal(
    firstConversationInput.safeParse({ action: 'confirm', version: 1, user_id: 'other' }).success,
    false,
  );
});
