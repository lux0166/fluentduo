// Isolated experiment. Blinded task evidence is never a teacher's sign-off.
import { repeatDecision, writingStability } from './placement-qa-calibration';

type Decision = boolean | null;
type Pair = readonly [boolean, boolean];
type Focus = 0 | 1;
export function selectProbe(initial: Pair, training: readonly Pair[]) {
  if (
    training.length === 0 ||
    ![initial, ...training].every(
      (row) => row.length === 2 && typeof row[0] === 'boolean' && typeof row[1] === 'boolean',
    )
  )
    throw Error('Expected complete pairs');
  if (initial[0] === initial[1]) return { probe: null, fragile: false };
  const missed: Focus = initial[0] ? 1 : 0;
  const hits = (focus: Focus) => training.filter((p) => p[focus]).length;
  const totals = [hits(0), hits(1)] as const;
  // Distances in count units avoid rounding a symmetric pair into a preference.
  function candidate(omit?: Pair): Focus {
    const n = training.length - Number(omit !== undefined);
    const distance = (i: Focus) => Math.abs(2 * (totals[i] - Number(omit?.[i] ?? false)) - n);
    const delta = distance(0) - distance(1);
    return delta === 0 ? missed : delta < 0 ? 0 : 1;
  }
  const full = candidate();
  const fragile = training.some((row) => candidate(row) !== full);
  return { probe: fragile ? missed : full, fragile };
}
export function blindCheck(answer: number | null, key: number): Decision {
  if ((key !== 0 && key !== 1) || (answer !== null && answer !== 0 && answer !== 1))
    throw Error('Expected binary options');
  return answer === null ? null : answer === key;
}
interface Evidence {
  initial: boolean;
  retest: Decision;
  fragile: boolean;
  critical: boolean;
  a: readonly Decision[];
  b: readonly Decision[];
}
export function triage({ initial, retest, fragile, critical, a, b }: Evidence) {
  if (typeof initial !== 'boolean' || (retest !== null && typeof retest !== 'boolean'))
    throw Error('Missing observation');
  const { stable: joint } = repeatDecision(a, b);
  const reasons: string[] = [];
  if (retest !== null && initial !== retest) reasons.push('retest');
  if (fragile) reasons.push('calibration');
  if (critical) reasons.push('conditions');
  const priorityWithoutAI = reasons.length > 0;
  if (joint === null) reasons.push('noConsensus');
  else if (joint !== initial) reasons.push('disagreesWithRule');
  return {
    initial,
    joint,
    provisional: joint ?? initial,
    priorityWithoutAI,
    priority: reasons.length > 0,
    reasons,
  };
}
export function applyReview(t: ReturnType<typeof triage>, check: Decision) {
  if (check !== null && typeof check !== 'boolean') throw Error('Invalid review');
  const choose = (priority: boolean) => (check === null ? null : priority ? check : t.initial);
  return {
    combined: choose(t.priority),
    noAI: choose(t.priorityWithoutAI),
    conflict: check !== null && (check !== t.initial || check !== t.provisional),
    requiresTeacher: true,
    publishable: false,
  } as const;
}
export function reviewWriting(
  a: readonly (number | null)[],
  b: readonly (number | null)[],
  missing: number,
) {
  const review = writingStability(a, b, missing);
  const median = (s: readonly (number | null)[]) =>
    Number([...s].sort((x, y) => Number(x) - Number(y))[1]);
  return {
    ...review,
    suggestion: review.flags.length ? null : (median(a) + median(b)) / 2,
    publishable: false,
  } as const;
}
