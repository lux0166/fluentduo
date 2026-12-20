import {
  combineRatings,
  comparePredictions,
  type PlacementRating,
  type PredictionRow,
} from '../apps/api/src/modules/first-conversation/placement-prediction.policy';

type Observation = { completed: boolean | null };
export interface QaReadingCase {
  pair: string;
  assisted: boolean;
  ratings: PlacementRating[];
  independent: Observation;
  transfer: Observation;
  score: number | null;
  comparison: { primary: { score: number }; secondary: { score: number } } | null;
}

function describe(row: QaReadingCase) {
  const get = (slot: 'A' | 'B') => row.ratings.find((r) => r.slot === slot) ?? null;
  const a = get('A'),
    b = get('B');
  if (
    !row.pair.trim() ||
    row.ratings.length !== Number(!!a) + Number(!!b) ||
    row.ratings.some((x) => x.skill !== 'reading' || x.evidenceKind !== 'objective_quiz')
  )
    throw Error('Invalid QA reading evidence');
  const check = combineRatings(a, b);
  const c = row.comparison;
  if (
    c &&
    (row.score !== c.primary.score ||
      [c.primary.score, c.secondary.score].some((v) => !Number.isFinite(v) || v < 0 || v > 100))
  )
    throw Error('Invalid QA writing comparison');
  return {
    pair: row.pair,
    assisted: row.assisted,
    A: a?.prediction ?? null,
    B: b?.prediction ?? null,
    cross: check.prediction,
    status: check.status,
    action: check.status === 'agreement' ? 'confirm_in_lesson' : 'verify_day_and_time',
    independent: row.independent.completed,
    transfer: row.transfer.completed,
    gap: c ? Math.abs(c.primary.score - c.secondary.score) : null,
  };
}
type Row = ReturnType<typeof describe>;
function summarize(rows: Row[]) {
  function method(key: 'A' | 'B' | 'cross' | 'independent') {
    // Each method is evaluated on its own coverage. Never compare accuracy across different denominators.
    const trials: PredictionRow[] = rows.map((r) => {
      const prediction =
        key === 'independent'
          ? r.independent === null
            ? null
            : r.independent
              ? 'pass'
              : 'fail'
          : r[key];
      return { prediction, otherPrediction: prediction, actual: r.transfer };
    });
    const loss = [
      { over: 1, under: 1 },
      { over: 2, under: 1 },
      { over: 1, under: 2 },
    ].map((w) => comparePredictions(trials, w));
    const baseline = loss[0];
    if (!baseline) throw Error('Missing loss scenario');
    const { n, over, under, abstained } = baseline;
    return {
      n,
      over,
      under,
      abstained,
      invalid: rows.length - n - abstained,
      accuracy: n ? (n - over - under) / n : null,
      loss: loss.map((l) => l.loss),
    };
  }
  return {
    A: method('A'),
    B: method('B'),
    cross: method('cross'),
    independent: method('independent'),
  };
}

/** Synthetic pairs only. Assistance labels belong to the experimental design, never to a model prompt. */
export function summarizeQaPairs(input: readonly QaReadingCase[]) {
  const cases = input.map(describe);
  const unaided = cases.filter((r) => !r.assisted),
    assisted = cases.filter((r) => r.assisted);
  if (
    !cases.length ||
    unaided.length !== assisted.length ||
    new Set(unaided.map((r) => r.pair)).size !== unaided.length
  )
    throw Error('Unpaired QA data');
  for (const x of unaided) {
    const y = assisted.find((r) => r.pair === x.pair);
    if (!y || x.independent !== y.independent || x.transfer !== y.transfer)
      throw Error('Mismatched verification tasks');
  }
  const gaps = cases.flatMap((r) => (r.gap === null ? [] : [r.gap]));
  return {
    cases,
    groups: { unaided: summarize(unaided), assisted: summarize(assisted) },
    writing: {
      available: gaps.length,
      missing: cases.length - gaps.length,
      meanGap: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : null,
      maxGap: gaps.length ? Math.max(...gaps) : null,
    },
  };
}
