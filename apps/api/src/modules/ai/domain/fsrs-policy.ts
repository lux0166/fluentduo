import { createEmptyCard, fsrs, Rating, State } from 'ts-fsrs';
import type { Card, Grade } from 'ts-fsrs';
import type { ReviewCardRating, ReviewCardStatus } from '../ai-practice.dto';

export const FSRS_STATES = ['new', 'learning', 'review', 'relearning'] as const;
export type FsrsState = (typeof FSRS_STATES)[number];

export interface FsrsCardSnapshot {
  leitner_box: number;
  repetitions: number;
  lapses: number;
  status: ReviewCardStatus;
  due_at: string | Date;
  last_reviewed_at: string | Date | null;
  fsrs_state: FsrsState;
  fsrs_stability: number;
  fsrs_difficulty: number;
  fsrs_elapsed_days: number;
  fsrs_scheduled_days: number;
  fsrs_step: number;
}

export interface FsrsIntervalPreview {
  interval_days: number;
  interval_minutes: number;
  due_at: string;
  next_state: FsrsState;
}

export type FsrsIntervalPreviews = Record<ReviewCardRating, FsrsIntervalPreview>;

export interface FsrsReviewTransition {
  previous_box: number;
  next_box: number;
  interval_days: number;
  interval_minutes: number;
  due_at: Date;
  repetitions: number;
  lapses: number;
  status: ReviewCardStatus;
  fsrs_state: FsrsState;
  fsrs_stability: number;
  fsrs_difficulty: number;
  fsrs_elapsed_days: number;
  fsrs_scheduled_days: number;
  fsrs_step: number;
  log: {
    state_before: FsrsState;
    state_after: FsrsState;
    stability_before: number;
    stability_after: number;
    difficulty_before: number;
    difficulty_after: number;
    elapsed_days: number;
    scheduled_days: number;
  };
}

const LEGACY_BOX_STABILITY_DAYS: Record<number, number> = {
  1: 1,
  2: 3,
  3: 7,
  4: 14,
  5: 30,
};

const RATING_MAP: Record<ReviewCardRating, Grade> = {
  again: Rating.Again,
  hard: Rating.Hard,
  good: Rating.Good,
  easy: Rating.Easy,
};

const ALL_RATINGS: readonly ReviewCardRating[] = ['again', 'hard', 'good', 'easy'];

const scheduler = fsrs({
  enable_fuzz: false,
  enable_short_term: true,
  request_retention: 0.9,
  maximum_interval: 365,
});

function toTsFsrsState(state: FsrsState): State {
  switch (state) {
    case 'new':
      return State.New;
    case 'learning':
      return State.Learning;
    case 'review':
      return State.Review;
    case 'relearning':
      return State.Relearning;
  }
}

function fromTsFsrsState(state: State): FsrsState {
  switch (state) {
    case State.New:
      return 'new';
    case State.Learning:
      return 'learning';
    case State.Review:
      return 'review';
    case State.Relearning:
      return 'relearning';
  }
}

function toDate(value: string | Date, fallback: Date): Date {
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value : fallback;
  }
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) ? parsed : fallback;
}

function roundMetric(value: number, decimals = 4): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Maps FSRS memory stability & state back into a 1..5 mastery tier so existing
 * clients, TeachingContext summaries, and compatibility box counts remain accurate.
 */
export function stabilityToMasteryBox(
  stabilityDays: number,
  state: FsrsState,
  status: ReviewCardStatus,
): number {
  if (status === 'mastered' || (state === 'review' && stabilityDays >= 30)) return 5;
  if (state === 'new' || state === 'relearning' || stabilityDays < 2) return 1;
  if (stabilityDays < 6) return 2;
  if (stabilityDays < 14) return 3;
  if (stabilityDays < 30) return 4;
  return 5;
}

export function reconstructFsrsCard(snapshot: FsrsCardSnapshot, now: Date): Card {
  const base = createEmptyCard(now);
  const dueDate = toDate(snapshot.due_at, now);
  const lastReview =
    snapshot.last_reviewed_at !== null ? toDate(snapshot.last_reviewed_at, now) : undefined;

  const isLegacyUnmigrated = snapshot.repetitions > 0 && snapshot.fsrs_stability === 0;
  const effectiveState: FsrsState = isLegacyUnmigrated
    ? snapshot.status === 'mastered' || snapshot.repetitions >= 2
      ? 'review'
      : 'learning'
    : snapshot.fsrs_state;
  const fallbackStability = LEGACY_BOX_STABILITY_DAYS[snapshot.leitner_box] ?? 1;
  const effectiveStability = isLegacyUnmigrated ? fallbackStability : snapshot.fsrs_stability;
  const effectiveDifficulty = isLegacyUnmigrated ? 5 : snapshot.fsrs_difficulty;
  const effectiveScheduledDays = isLegacyUnmigrated
    ? fallbackStability
    : snapshot.fsrs_scheduled_days;

  return {
    ...base,
    due: dueDate,
    stability: effectiveStability,
    difficulty: effectiveDifficulty,
    scheduled_days: effectiveScheduledDays,
    reps: snapshot.repetitions,
    lapses: snapshot.lapses,
    learning_steps: snapshot.fsrs_step,
    state: toTsFsrsState(effectiveState),
    ...(lastReview ? { last_review: lastReview } : {}),
  };
}

export function computeFsrsRetrievability(snapshot: FsrsCardSnapshot, now: Date): number {
  const card = reconstructFsrsCard(snapshot, now);
  if (card.state === State.New || card.stability <= 0) {
    return 1;
  }
  const r = Number(scheduler.retrievability(card, now));
  return roundMetric(Math.min(1, Math.max(0, r)), 4);
}

function buildPreview(nextCard: Card, now: Date): FsrsIntervalPreview {
  const diffMs = Math.max(0, nextCard.due.getTime() - now.getTime());
  const intervalMinutes = Math.max(1, Math.round(diffMs / 60_000));
  const intervalDays = Math.max(0, Math.round(nextCard.scheduled_days));
  return {
    interval_days: intervalDays,
    interval_minutes: intervalMinutes,
    due_at: nextCard.due.toISOString(),
    next_state: fromTsFsrsState(nextCard.state),
  };
}

export function computeFsrsIntervalPreviews(
  snapshot: FsrsCardSnapshot,
  now: Date,
): FsrsIntervalPreviews {
  const card = reconstructFsrsCard(snapshot, now);
  const record = scheduler.repeat(card, now);
  return {
    again: buildPreview(record[Rating.Again].card, now),
    hard: buildPreview(record[Rating.Hard].card, now),
    good: buildPreview(record[Rating.Good].card, now),
    easy: buildPreview(record[Rating.Easy].card, now),
  };
}

export function computeFsrsReviewTransition(
  snapshot: FsrsCardSnapshot,
  rating: ReviewCardRating,
  now: Date,
): FsrsReviewTransition {
  const cardBefore = reconstructFsrsCard(snapshot, now);
  const stateBefore = fromTsFsrsState(cardBefore.state);
  const stabilityBefore = roundMetric(cardBefore.stability, 4);
  const difficultyBefore = roundMetric(cardBefore.difficulty, 4);
  const previousBox = Math.max(1, Math.min(5, Math.trunc(snapshot.leitner_box)));

  const grade = RATING_MAP[rating];
  const scheduled = scheduler.next(cardBefore, now, grade);
  const cardAfter = scheduled.card;
  const stateAfter = fromTsFsrsState(cardAfter.state);
  const stabilityAfter = roundMetric(cardAfter.stability, 4);
  const difficultyAfter = roundMetric(Math.min(10, Math.max(0, cardAfter.difficulty)), 4);
  const scheduledDays = Math.max(0, Math.round(cardAfter.scheduled_days));

  const lastReviewBefore = cardBefore.last_review;
  const elapsedDays = lastReviewBefore
    ? Math.max(0, Math.floor((now.getTime() - lastReviewBefore.getTime()) / 86_400_000))
    : 0;

  const isMastered =
    rating !== 'again' &&
    rating !== 'hard' &&
    stateAfter === 'review' &&
    stabilityAfter >= 30 &&
    cardAfter.reps >= 2;
  const nextStatus: ReviewCardStatus =
    rating === 'again' ? 'active' : isMastered ? 'mastered' : 'active';
  const nextBox = stabilityToMasteryBox(stabilityAfter, stateAfter, nextStatus);
  const preview = buildPreview(cardAfter, now);

  return {
    previous_box: previousBox,
    next_box: nextBox,
    interval_days: preview.interval_days,
    interval_minutes: preview.interval_minutes,
    due_at: cardAfter.due,
    repetitions: cardAfter.reps,
    lapses: cardAfter.lapses,
    status: nextStatus,
    fsrs_state: stateAfter,
    fsrs_stability: stabilityAfter,
    fsrs_difficulty: difficultyAfter,
    fsrs_elapsed_days: elapsedDays,
    fsrs_scheduled_days: scheduledDays,
    fsrs_step: Math.max(0, Math.trunc(cardAfter.learning_steps)),
    log: {
      state_before: stateBefore,
      state_after: stateAfter,
      stability_before: stabilityBefore,
      stability_after: stabilityAfter,
      difficulty_before: difficultyBefore,
      difficulty_after: difficultyAfter,
      elapsed_days: elapsedDays,
      scheduled_days: scheduledDays,
    },
  };
}

export function isValidFsrsRating(value: string): value is ReviewCardRating {
  return ALL_RATINGS.includes(value as ReviewCardRating);
}
