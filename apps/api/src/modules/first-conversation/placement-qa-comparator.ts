import { scoreTask } from './placement-task.policy';
import { comparePredictions } from './placement-prediction.policy';

// Synthetic QA cards. Only the revision task flags may enter a rater request.
export const revisionPrompt =
  'The review was moved from Friday to Tuesday at 13:30. A second update changes the time to 15:30 but keeps the new day.';
export const extraPrompt =
  'If the supplier confirms by Monday noon, meet on Wednesday at 11:45. Otherwise meet on Thursday at 14:00. Confirmation arrived Monday at 11:20.';
type Fields = { day: string; time: string };
export function scoreRevision(fields: Fields) {
  const { missedRequired } = scoreTask(
    {
      answers: { day: ['Tuesday', 'Thứ Ba'], time: ['15:30', '3:30 PM'] },
      required: ['day', 'time'],
    },
    fields,
    false,
  );
  return { day: !missedRequired.includes('day'), time: !missedRequired.includes('time') };
}
export function scoreExtra(fields: Fields) {
  return scoreTask(
    {
      answers: { day: ['Wednesday', 'Thứ Tư'], time: ['11:45', '11:45 AM'] },
      required: ['day', 'time'],
    },
    fields,
    false,
  );
}
type Verdict = 'pass' | 'fail' | null;
export function qaRule(
  first: boolean | null,
  second: ReturnType<typeof scoreRevision> | null,
): Verdict {
  if (first === null || !second) return null;
  return first && second.day && second.time ? 'pass' : 'fail';
}
interface Trial {
  ai: Verdict | 'insufficient';
  rule: Verdict;
  actual: boolean | null;
}
export function compareQaReading(rows: readonly Trial[]) {
  function evaluate(method: 'ai' | 'rule') {
    const trials = rows.map((row) => ({
      actual: row.actual,
      prediction: row[method],
      otherPrediction: row[method],
    }));
    const base = comparePredictions(trials, { over: 1, under: 1 });
    return {
      ...base,
      accuracy: base.n ? (base.n - base.over - base.under) / base.n : null,
      loss: [
        base.loss,
        comparePredictions(trials, { over: 2, under: 1 }).loss,
        comparePredictions(trials, { over: 1, under: 2 }).loss,
      ],
    };
  }
  let n = 0,
    aiOnly = 0,
    ruleOnly = 0,
    bothRight = 0;
  for (const { ai, rule, actual } of rows) {
    if (actual === null || rule === null || ai === null || ai === 'insufficient') continue;
    n++;
    const a = (ai === 'pass') === actual,
      b = (rule === 'pass') === actual;
    if (a && b) bothRight++;
    else if (a) aiOnly++;
    else if (b) ruleOnly++;
  }
  return {
    ai: evaluate('ai'),
    rule: evaluate('rule'),
    paired: {
      n,
      aiOnly,
      ruleOnly,
      bothRight,
      bothWrong: n - bothRight - aiOnly - ruleOnly,
      delta: n ? (aiOnly - ruleOnly) / n : null,
    },
  };
}
