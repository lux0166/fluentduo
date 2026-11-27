import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeFsrsIntervalPreviews,
  computeFsrsRetrievability,
  computeFsrsReviewTransition,
  stabilityToMasteryBox,
} from '../../apps/api/src/modules/ai/domain/fsrs-policy';
import type { FsrsCardSnapshot } from '../../apps/api/src/modules/ai/domain/fsrs-policy';

function makeSnapshot(overrides: Partial<FsrsCardSnapshot> = {}): FsrsCardSnapshot {
  return {
    leitner_box: 1,
    repetitions: 0,
    lapses: 0,
    status: 'active',
    due_at: '2026-10-24T10:00:00.000Z',
    last_reviewed_at: null,
    fsrs_state: 'new',
    fsrs_stability: 0,
    fsrs_difficulty: 0,
    fsrs_elapsed_days: 0,
    fsrs_scheduled_days: 0,
    fsrs_step: 0,
    ...overrides,
  };
}

test('FSRS new card produces distinct previews across all 4 ratings and deterministic scheduling', () => {
  const now = new Date('2026-10-24T10:00:00.000Z');
  const card = makeSnapshot();

  assert.equal(computeFsrsRetrievability(card, now), 1);

  const previews = computeFsrsIntervalPreviews(card, now);
  assert.ok(previews.again.interval_minutes >= 1);
  assert.ok(previews.hard.interval_minutes > previews.again.interval_minutes);
  assert.ok(previews.good.interval_minutes >= previews.hard.interval_minutes);
  assert.ok(previews.easy.interval_days >= 1);
  assert.equal(previews.easy.next_state, 'review');

  const goodTransition = computeFsrsReviewTransition(card, 'good', now);
  assert.equal(goodTransition.previous_box, 1);
  assert.equal(goodTransition.next_box, 2);
  assert.equal(goodTransition.fsrs_state, 'learning');
  assert.ok(goodTransition.fsrs_stability >= 2);
  assert.equal(goodTransition.repetitions, 1);
  assert.equal(goodTransition.lapses, 0);
  assert.equal(goodTransition.log.state_before, 'new');
  assert.equal(goodTransition.log.state_after, 'learning');
});

test('FSRS soft-handles lapses from review without wiping stability to zero', () => {
  const t0 = new Date('2026-10-24T10:00:00.000Z');
  let snap = makeSnapshot();

  // Graduate card: new -> good -> learning -> good -> review -> good -> high stability
  for (let i = 0; i < 3; i += 1) {
    const reviewAt = i === 0 ? t0 : new Date(snap.due_at);
    const t = computeFsrsReviewTransition(snap, 'good', reviewAt);
    snap = {
      ...snap,
      leitner_box: t.next_box,
      repetitions: t.repetitions,
      lapses: t.lapses,
      status: t.status,
      due_at: t.due_at.toISOString(),
      last_reviewed_at: reviewAt.toISOString(),
      fsrs_state: t.fsrs_state,
      fsrs_stability: t.fsrs_stability,
      fsrs_difficulty: t.fsrs_difficulty,
      fsrs_elapsed_days: t.fsrs_elapsed_days,
      fsrs_scheduled_days: t.fsrs_scheduled_days,
      fsrs_step: t.fsrs_step,
    };
  }

  assert.equal(snap.fsrs_state, 'review');
  const stabilityBeforeLapse = snap.fsrs_stability;
  assert.ok(stabilityBeforeLapse >= 8);

  const dueDate = new Date(snap.due_at);
  const rAtDue = computeFsrsRetrievability(snap, dueDate);
  assert.ok(rAtDue > 0.8 && rAtDue < 0.95);

  const lapsed = computeFsrsReviewTransition(snap, 'again', dueDate);
  assert.equal(lapsed.fsrs_state, 'relearning');
  assert.equal(lapsed.next_box, 1);
  assert.equal(lapsed.lapses, 1);
  assert.equal(lapsed.status, 'active');
  assert.ok(lapsed.fsrs_stability > 0 && lapsed.fsrs_stability < stabilityBeforeLapse);
});

test('stabilityToMasteryBox maps FSRS stability and mastered status into 1..5 tiers', () => {
  assert.equal(stabilityToMasteryBox(0, 'new', 'active'), 1);
  assert.equal(stabilityToMasteryBox(1.4, 'learning', 'active'), 1);
  assert.equal(stabilityToMasteryBox(2.3, 'learning', 'active'), 2);
  assert.equal(stabilityToMasteryBox(8.5, 'review', 'active'), 3);
  assert.equal(stabilityToMasteryBox(18.0, 'review', 'active'), 4);
  assert.equal(stabilityToMasteryBox(35.0, 'review', 'active'), 5);
  assert.equal(stabilityToMasteryBox(5.0, 'relearning', 'active'), 1);
  assert.equal(stabilityToMasteryBox(12.0, 'review', 'mastered'), 5);
});
