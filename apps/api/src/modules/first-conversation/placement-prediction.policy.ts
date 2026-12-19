type Skill = 'reading' | 'speaking';
type Verdict = 'pass' | 'fail';
type Prediction = Verdict | 'insufficient';

export interface PlacementRating {
  slot: 'A' | 'B';
  /** Canonical model identity, not the provider's display alias. */
  model: string;
  skill: Skill;
  evidenceKind: 'reading_task' | 'spoken_transfer' | 'objective_quiz';
  /** Server-generated identity of the same attempt, condition, phase, rubric and evidence. */
  evidenceHash: string;
  revision: number;
  prediction: Prediction;
  priority: Skill | null;
}

export type CrossCheck = { priorityMismatch: boolean } & (
  | { status: 'agreement'; prediction: Verdict }
  | { status: 'unavailable' | 'insufficient' | 'disagreement'; prediction: null }
);

function isVerdict(value: Prediction | null): value is Verdict {
  return value === 'pass' || value === 'fail';
}

/** An agreement remains provisional until a teacher verifies the learner's performance. */
export function combineRatings(a: PlacementRating | null, b: PlacementRating | null): CrossCheck {
  if (!a || !b) {
    return { status: 'unavailable', prediction: null, priorityMismatch: false };
  }

  if (
    a.slot === b.slot ||
    !a.model.trim() ||
    !b.model.trim() ||
    a.model.trim() === b.model.trim() ||
    !a.evidenceHash.trim() ||
    a.evidenceHash !== b.evidenceHash ||
    a.revision !== b.revision ||
    a.skill !== b.skill ||
    a.evidenceKind !== b.evidenceKind ||
    (a.skill === 'speaking') !== (a.evidenceKind === 'spoken_transfer')
  ) {
    return { status: 'insufficient', prediction: null, priorityMismatch: false };
  }

  const priorityMismatch = a.priority !== b.priority;
  if (!isVerdict(a.prediction) || !isVerdict(b.prediction)) {
    return { status: 'insufficient', prediction: null, priorityMismatch };
  }
  return a.prediction === b.prediction
    ? { status: 'agreement', prediction: a.prediction, priorityMismatch }
    : { status: 'disagreement', prediction: null, priorityMismatch };
}

export interface PredictionRow {
  /** Completion on the independent task. Null denotes an invalid trial. */
  actual: boolean | null;
  prediction: Prediction | null;
  otherPrediction: Prediction | null;
}

export interface LossSummary {
  n: number;
  over: number;
  under: number;
  abstained: number;
  loss: number | null;
}

/** Evaluate the first method, counting its abstentions before filtering for paired verdicts. */
export function comparePredictions(
  rows: readonly PredictionRow[],
  weights: { over: number; under: number },
): LossSummary {
  if (![weights.over, weights.under].every((cost) => Number.isFinite(cost) && cost >= 0)) {
    throw new RangeError('Loss weights must be finite and non-negative');
  }

  let n = 0;
  let over = 0;
  let under = 0;
  let abstained = 0;
  for (const { actual, prediction, otherPrediction } of rows) {
    if (actual === null) continue;
    if (!isVerdict(prediction)) {
      abstained++;
      continue;
    }
    if (!isVerdict(otherPrediction)) continue;
    n++;
    if (prediction === 'pass' && !actual) over++;
    if (prediction === 'fail' && actual) under++;
  }

  const loss = n === 0 ? null : (weights.over * over + weights.under * under) / n;
  return { n, over, under, abstained, loss };
}
