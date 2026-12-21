// Private QA experiment. A component is always checked by a teacher before placement.
export const dimensions = ['vocabulary', 'grammar', 'conditions', 'updates'] as const;
type Key = (typeof dimensions)[number];
type Choice = 'first' | 'second';
type Outcome = 'pass' | 'fail' | 'insufficient';
type Slot = 'A' | 'B';
type Baseline = Record<Key, readonly [boolean, boolean]>;
type Flags = readonly (boolean | null)[];
type Input = {
  phase: 'choose' | 'forecast';
  targets: readonly Key[];
  observations: Record<Key, Flags>;
};
function byKey<T>(fn: (key: Key) => T): Record<Key, T> {
  return {
    vocabulary: fn('vocabulary'),
    grammar: fn('grammar'),
    conditions: fn('conditions'),
    updates: fn('updates'),
  };
}
export const concepts = {
  vocabulary: ['workplace deadline words', 'handover and responsibility'],
  grammar: ['tense and aspect', 'modal obligation and permission'],
  conditions: ['inclusive or strict cutoffs', 'exceptions to group rules'],
  updates: ['order of revisions', 'tracking an unchanged detail'],
} as const;
export function componentPrompt(input: Input) {
  const choose = input.phase === 'choose';
  const allowed = choose ? ['first', 'second'] : ['pass', 'fail', 'insufficient'];
  const descriptions = byKey((key) => ({ focus: concepts[key], results: input.observations[key] }));
  return {
    schemaName: 'placement_qa_adaptive',
    system:
      'Each skill has two different unaided office English items in focus order. True means correct, false incorrect, null unobserved. Do not infer cheating or certify proficiency. Return one JSON decision per requested skill only. ' +
      (choose
        ? 'Select the most informative extra item for each split skill. first retests focus 1 with a new example, second retests focus 2. Prefer resolving uncertainty about the observed error.'
        : 'Predict success on a fresh item from each skill. A third result, when present, is another observation of that skill. Use evidence from that skill independently. Return pass when success is more likely, fail when failure is more likely, insufficient if the evidence does not support either.'),
    user: JSON.stringify({ phase: input.phase, targets: input.targets, skills: descriptions }),
    jsonSchema: {
      type: 'object',
      additionalProperties: false,
      required: [...input.targets],
      properties: Object.fromEntries(
        input.targets.map((k) => [k, { type: 'string', enum: allowed }]),
      ),
    },
    temperature: 0,
    maxTokens: 250,
  };
}
function parse<T extends string>(value: unknown, keys: readonly Key[], allowed: readonly T[]) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length
  )
    return null;
  const row = value as Record<string, unknown>;
  if (!keys.every((k) => Object.hasOwn(row, k) && allowed.some((x) => row[k] === x))) return null;
  return row as Partial<Record<Key, T>>;
}
export async function componentRound(
  initial: Baseline,
  observe: (key: Key, choice: Choice) => Promise<boolean | null>,
  ask: (slot: Slot, input: Readonly<Input>) => Promise<unknown>,
) {
  const start = byKey((k) => {
    const [a, b] = initial[k];
    if (typeof a !== 'boolean' || typeof b !== 'boolean') throw Error('Missing baseline');
    return Object.freeze([a, b]);
  });
  const mixed = dimensions.filter((k) => start[k][0] !== start[k][1]);
  async function votes<T extends Choice | Outcome>(input: Input, allowed: readonly T[]) {
    const locked = Object.freeze({
      ...input,
      targets: Object.freeze([...input.targets]),
      observations: Object.freeze(input.observations),
    });
    const read = async (slot: Slot) => parse(await ask(slot, locked), locked.targets, allowed);
    return Promise.all([read('A'), read('B')] as const);
  }
  const pick = mixed.length
    ? await votes({ phase: 'choose', targets: mixed, observations: start }, [
        'first',
        'second',
      ] as const)
    : null;
  const selected = byKey((k) => {
    const a = pick?.[0]?.[k] ?? null,
      b = pick?.[1]?.[k] ?? null;
    const fallback = mixed.includes(k) && (!a || a !== b);
    const choice: Choice | null = fallback ? (start[k][0] ? 'second' : 'first') : a;
    return { votes: [a, b], choice, fallback };
  });
  const observed: Record<Key, Flags> = byKey((k) => start[k]);
  for (const k of mixed) {
    const choice = selected[k].choice;
    if (!choice) throw Error('Missing choice');
    observed[k] = Object.freeze([...start[k], await observe(k, choice)]);
  }
  const predictions = await votes(
    { phase: 'forecast', targets: dimensions, observations: observed },
    ['pass', 'fail', 'insufficient'] as const,
  );
  return byKey((k) => {
    const evidence = observed[k],
      missing = evidence.includes(null);
    const a = missing ? null : (predictions[0]?.[k] ?? null),
      b = missing ? null : (predictions[1]?.[k] ?? null);
    const joint = a === b && a !== 'insufficient' ? a : null;
    const correct = evidence.filter(Boolean).length;
    const rule = missing ? null : correct >= 2 ? 'pass' : 'fail';
    return {
      ...selected[k],
      evidence,
      correct,
      rule,
      a,
      b,
      joint,
      review: !joint || joint !== rule || mixed.includes(k),
      requiresTeacher: true,
    };
  });
}
type Pair = readonly [number | null, number | null];
// Callers compare only matching request fingerprints for the same model pair.
export function writingReview(scores: Pair, missing: number | null, previous: Pair | null) {
  const [a, b] = scores;
  if (a === null || b === null || missing === null) return ['incomplete'];
  const reasons: string[] = [];
  if (missing > 0) reasons.push('evidence');
  if (Math.abs(a - b) >= 10) reasons.push('gap');
  if (previous && previous.some((s, i) => s !== null && Math.abs(s - (i ? b : a)) >= 10))
    reasons.push('drift');
  return reasons;
}
