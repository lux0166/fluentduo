/** The server supplies every accepted form, including equivalent dates and times. */
export interface PlacementTask {
  readonly answers: Readonly<Record<string, readonly string[]>>;
  readonly required: readonly string[];
}

export type TaskScore = {
  total: number;
  missedRequired: string[];
} & ({ correct: number; completed: boolean } | { correct: null; completed: null });

function normalizeField(value: string): string {
  return value.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

/** Use the same key for individual reading and the listener's record of a spoken message. */
export function scoreTask(
  task: PlacementTask,
  fields: Readonly<Record<string, string>>,
  technicalIssue: boolean,
): TaskScore {
  const entries = Object.entries(task.answers);
  const required = new Set(task.required);
  if (
    !required.size ||
    required.size !== task.required.length ||
    task.required.some((name) => !Object.hasOwn(task.answers, name))
  ) {
    throw new RangeError('Required fields must be distinct and present in the answer key');
  }

  let correct = 0;
  const missedRequired: string[] = [];
  for (const [name, alternatives] of entries) {
    const accepted = alternatives.map(normalizeField);
    if (!name.trim() || !accepted.length || accepted.includes('')) {
      throw new RangeError('Each task field must have a non-empty answer key');
    }
    if (technicalIssue) continue;
    const answer = Object.hasOwn(fields, name) ? fields[name] : undefined;
    // Only an explicit weekday is unambiguous on a card without a reference date.
    const normalized = answer === undefined ? '' : normalizeField(answer);
    const weekday =
      name === 'day'
        ? /^this ((?:mon|tues|wednes|thurs|fri|satur|sun)day)$/.exec(normalized)?.[1]
        : undefined;
    if (accepted.includes(normalized) || (weekday && accepted.includes(weekday))) {
      correct++;
    } else if (required.has(name)) {
      missedRequired.push(name);
    }
  }

  const total = entries.length;
  return technicalIssue
    ? { correct: null, total, missedRequired, completed: null }
    : { correct, total, missedRequired, completed: missedRequired.length === 0 };
}
