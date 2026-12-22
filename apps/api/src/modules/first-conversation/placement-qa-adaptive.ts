import { scoreTask } from './placement-task.policy';
import { resolveMixed } from './placement-qa-evidence';

// Synthetic QA only. No quiz, profile, draft, answer key or held-out results enter these inputs.
export const challenges = {
  deadline:
    'If payment arrives before noon, collect Wednesday at 10:40. Otherwise collect Friday at 12:15. Payment arrived at noon.',
  exception:
    'Everyone meets Monday at 14:20 except trainees, who meet Tuesday at 09:10. You are a trainee.',
} as const;
type Probe = keyof typeof challenges;
export function gradeChallenge(k: Probe, fields: { day: string; time: string }) {
  const answers =
    k === 'deadline'
      ? { day: ['Friday'], time: ['12:15', '12:15 PM'] }
      : { day: ['Tuesday'], time: ['09:10', '9:10 AM'] };
  return scoreTask({ answers, required: ['day', 'time'] }, fields, false).completed;
}
type Common = { first: boolean; second: boolean };
type Input = Common &
  ({ phase: 'choose' } | { phase: 'forecast'; probe: Probe | null; completed: boolean | null });
type Slot = 'A' | 'B';
export async function adaptiveRound(
  flags: readonly [boolean, boolean],
  observe: (key: Probe) => Promise<boolean | null>,
  ask: (slot: Slot, input: Readonly<Input>) => Promise<unknown>,
) {
  const [first, second] = flags;
  async function pair<T extends string>(input: Input, allowed: readonly T[]) {
    const locked = Object.freeze(input);
    const vote = async (slot: Slot) => {
      const answer = await ask(slot, locked);
      return allowed.find((option) => option === answer) ?? null;
    };
    return Promise.all([vote('A'), vote('B')] as const);
  }
  const choices =
    first === second
      ? null
      : await pair({ phase: 'choose', first, second }, ['deadline', 'exception'] as const);
  const agreed = choices && choices[0] === choices[1] ? choices[0] : null;
  const probe = choices ? (agreed ?? 'deadline') : null;
  const completed = probe ? await observe(probe) : null;
  const rule = resolveMixed(first, second, completed);
  const [a, b] =
    rule === null
      ? [null, null]
      : await pair({ phase: 'forecast', first, second, probe, completed }, [
          'pass',
          'fail',
          'insufficient',
        ] as const);
  const joint = a === b && a !== 'insufficient' ? a : null;
  return {
    choices,
    probe,
    fallback: !!choices && !agreed,
    completed,
    rule,
    a,
    b,
    joint,
    requiresTeacher: true,
  };
}
export function numberedDraft(text: string) {
  return text
    .split(/(?<=[.!?])\s+/u)
    .map((s) => s.trim())
    .filter(Boolean);
}
// A shared sentence may be relevant, but needs a reviewer to support different criteria.
export function safeSource(lines: readonly string[], ids: readonly number[], index: number) {
  const id = ids[index];
  if (id === 0) return null;
  const line = id && lines[id - 1];
  if (!line) throw Error('Unknown source');
  if (ids.some((other, i) => i !== index && lines[other - 1] === line)) return null;
  return line;
}
