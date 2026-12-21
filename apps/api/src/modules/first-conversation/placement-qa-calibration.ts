// For isolated placement QA only. Synthetic facility is not a calibrated CEFR level.
import { concepts, dimensions } from './placement-qa-components';
type Item = { correct: number; total: number; facility: number };
type Row = { id: string; correct: readonly boolean[] };
export function fitItems(rows: readonly Row[], evaluationIds: readonly string[]): Item[] {
  const n = rows[0]?.correct.length;
  const seen = new Set(evaluationIds);
  if (!n || seen.size !== evaluationIds.length) throw Error('Invalid calibration split');
  const counts = Array<number>(n).fill(0);
  for (const { id, correct } of rows) {
    if (!id || seen.has(id) || correct.length !== n)
      throw Error('Duplicate profile or invalid item count');
    seen.add(id);
    for (let j = 0; j < n; j++) {
      if (typeof correct[j] !== 'boolean') throw Error('Missing response');
      counts[j] = (counts[j] ?? 0) + Number(correct[j]);
    }
  }
  return counts.map((correct) => ({
    correct,
    total: rows.length,
    facility: (correct + 1) / (rows.length + 2),
  }));
}
type Policy = 'balanced' | 'first' | 'second' | 'missed';
type Focus = 0 | 1;
export function observeSkill(
  results: readonly boolean[],
  items: readonly Item[],
  policy: Policy = 'balanced',
) {
  if (results.length !== 4 || items.length !== 4)
    throw Error('Need two initial items and two candidate probes');
  function facility(i: number) {
    const item = items[i];
    if (!item) throw Error('Missing item');
    return item.facility;
  }
  for (let i = 0; i < 4; i++)
    if (typeof results[i] !== 'boolean' || !(facility(i) > 0 && facility(i) < 1))
      throw Error('Invalid observation');
  const missed = results[0] ? 1 : 0;
  const distance = (i: number) => Math.abs(facility(i) - 0.5);
  const preferred: Focus =
    Math.abs(distance(2) - distance(3)) < 1e-10 ? missed : distance(2) < distance(3) ? 0 : 1;
  const picks = { balanced: preferred, first: 0, second: 1, missed } as const;
  const probe = results[0] === results[1] ? null : picks[policy];
  const signal = (focus: Focus, i: number) => ({
    focus,
    success: results[i] === true,
    facility: facility(i),
  });
  const signals = [signal(0, 0), signal(1, 1)];
  if (probe !== null) signals.push(signal(probe, probe + 2));
  const majority = signals.filter((x) => x.success).length >= 2;
  // If a retest contradicts the first observation, break that tie by the skill majority.
  const focusRule = ([0, 1] as const).map((f) => (probe === f ? majority : results[f] === true));
  return { signals, probe, majority, focusRule };
}
type Observations = Record<(typeof dimensions)[number], ReturnType<typeof observeSkill>>;
export function readingRequest(observations: Observations) {
  const skills = dimensions.map((skill) => ({
    skill,
    focus: concepts[skill],
    observed: observations[skill].signals.map(({ focus, success, facility }) => ({
      focus,
      success,
      facility,
    })),
  }));
  const names = dimensions.flatMap((k) => [k + '0', k + '1']);
  return {
    schemaName: 'placement_qa_adaptive',
    system:
      'Predict success on one new unaided workplace reading item for EACH focus separately. The key ends with its focus index 0 or 1. success is the observed outcome. facility is a smoothed fraction correct among six synthetic profiles, higher means easier. Give priority to evidence for that focus, especially retests. Do not infer misconduct or certify proficiency. Return pass for likely success, fail for likely failure, insufficient if undecidable.',
    user: JSON.stringify({ skills }),
    jsonSchema: {
      type: 'object',
      additionalProperties: false,
      required: names,
      properties: Object.fromEntries(
        names.map((n) => [n, { type: 'string', enum: ['pass', 'fail', 'insufficient'] }]),
      ),
    },
    temperature: 0,
    maxTokens: 320,
  };
}
type Decision = boolean | null;
export function repeatDecision(a: readonly Decision[], b: readonly Decision[]) {
  if (a.length !== 3 || b.length !== 3) throw Error('Expected three rounds');
  const stable = a.every((v, i) => typeof v === 'boolean' && v === a[0] && v === b[i])
    ? (a[0] ?? null)
    : null;
  return { stable, requiresTeacher: true };
}
export function writingStability(
  a: readonly (number | null)[],
  b: readonly (number | null)[],
  missing: number,
) {
  const scores = [...a, ...b];
  if (
    a.length !== 3 ||
    b.length !== 3 ||
    scores.some((v) => v === null || !Number.isInteger(v) || v < 0 || v > 100) ||
    !Number.isInteger(missing) ||
    missing < 0
  )
    return { flags: ['incomplete'], requiresTeacher: true };
  const range = (v: readonly (number | null)[]) =>
    Math.max(...v.map(Number)) - Math.min(...v.map(Number));
  const ranges = [range(a), range(b)];
  const gaps = a.map((v, i) => Math.abs(Number(v) - Number(b[i])));
  const flags: string[] = [];
  if (Math.max(...ranges) >= 10) flags.push('drift');
  if (Math.max(...gaps) >= 10) flags.push('gap');
  if (missing > 0) flags.push('evidence');
  return { ranges, gaps, flags, requiresTeacher: true };
}
