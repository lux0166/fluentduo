import { randomInt } from 'node:crypto';
import {
  buildSkillProfile,
  catalog,
  officeGoal,
  proposeNextTask,
} from '../../apps/api/src/modules/pce/domain/placement-evidence.policy';

export const version = 'workplace-transfer-v2';
export const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
export const times = ['08:30', '09:00', '10:30', '11:00', '13:30', '14:00', '15:30', '16:00'];
export const rooms = ['A', 'B', 'C', 'D'];
export const objects = ['agenda', 'budget', 'invoice', 'report'];
export const options = [days, times, rooms, objects];
// Counterbalanced parallel forms. No questions, keys or names in the participant export.
// Each row contains old day/time followed by new day/time, room and document.
// Every room is paired with two different documents across the forms.
const bank = [
  [
    [0, 1, 2, 5, 2, 1],
    [4, 3, 3, 0, 1, 2],
    [1, 2, 0, 6, 3, 3],
    [3, 4, 4, 1, 0, 0],
  ],
  [
    [1, 0, 4, 4, 3, 2],
    [0, 5, 2, 2, 0, 1],
    [4, 1, 3, 7, 1, 0],
    [2, 6, 1, 3, 2, 3],
  ],
] as const;
export type Arm = 'standard' | 'personal';
export type Slot = { arm: Arm; form: 0 | 1; variant: number };
export function allocate(): Slot[] {
  const slots: Slot[] = [];
  const variants = Array.from({ length: 10 }, (_, i) => i);
  // Each pair has one learner per condition. After four, both start forms occur in both arms.
  for (let i = 0; i < 3; i++) {
    const first = randomInt(2);
    for (let pair = 0; pair < 2; pair++) {
      const personalFirst = randomInt(2);
      const order: Arm[] = personalFirst ? ['personal', 'standard'] : ['standard', 'personal'];
      for (const arm of order) {
        if (!variants.length) return slots;
        const [variant] = variants.splice(randomInt(variants.length), 1);
        if (variant === undefined) throw Error('Missing variant');
        slots.push({
          arm,
          variant,
          form: ((pair + first + (arm === 'personal' ? 1 : 0)) % 2) as 0 | 1,
        });
      }
    }
  }
  return slots;
}
export function question(slot: Slot, index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= 8) throw Error('Invalid trial item');
  const form = index < 4 ? slot.form : slot.form === 0 ? 1 : 0;
  const task = bank[form][index % 4];
  if (!task) throw Error('Unknown question');
  const v = slot.variant;
  if (!Number.isInteger(v) || v < 0 || v >= 10) throw Error('Invalid variant');
  // Rotate labels within their own categories. Each time stays on the hour
  // or half hour. Reopening a card restores exactly the same prompt and key.
  const shiftDay = (n: number) => (n + v) % days.length;
  const shiftTime = (n: number) => (n + 2 * (v % 4)) % times.length;
  const [oldDay, oldTime, day, time, room, document] = task;
  const r = (room + Math.floor(v / 2)) % rooms.length;
  const d = (document + v) % objects.length;
  const old = days[shiftDay(oldDay)];
  const before = times[shiftTime(oldTime)];
  const current = days[shiftDay(day)];
  const after = times[shiftTime(time)];
  const place = rooms[r];
  const material = objects[d];
  const templates = [
    `The ${old} briefing at ${before} has moved to ${current} at ${after}. Meet in room ${place} and bring the ${material}.`,
    `The ${old} call at ${before} is cancelled. Meet on ${current} at ${after} in room ${place} with the ${material} instead.`,
    `Old: ${old}, ${before}. New: ${current}, ${after}. Room ${place}. Bring the ${material}.`,
    `Was ${old} at ${before}. Now ${current} at ${after}. Room ${place}. Bring the ${material}.`,
  ];
  const prompt = templates[index % 4];
  if (!prompt) throw Error('Unknown template');
  return { prompt, key: [shiftDay(day), shiftTime(time), r, d], spoken: index % 4 >= 2 };
}
export function mark(slot: Slot, index: number, answers: number[]) {
  const { key } = question(slot, index);
  if (
    answers.length !== 4 ||
    answers.some(
      (answer, i) =>
        !Number.isInteger(answer) || answer < -1 || answer >= (options[i]?.length ?? 0),
    )
  )
    throw Error('Unknown option');
  const correct = answers.map((option, i) => option === key[i]);
  return { correct, met: !!(correct[0] && correct[1]), total: correct.filter(Boolean).length };
}
type Mark = ReturnType<typeof mark>;
export async function chooseTask(marks: Mark[]) {
  if (marks.length !== 4) throw Error('Baseline required');
  const profile = buildSkillProfile(
    marks.map((m, i) => ({
      id: '00000000-0000-4000-8000-00000000000' + i,
      skill: i < 2 ? 'reading' : 'speaking',
      phase: i % 2 ? 'transfer' : 'independent',
      completed: m.met,
      correct: m.total,
      total: 4,
    })),
  );
  return (await proposeNextTask(profile, officeGoal, catalog)).task_id;
}
export function summarize(marks: Mark[]) {
  if (marks.length !== 8) throw Error('Missing transfer evidence');
  const phase = (offset: number) => {
    const current = marks.slice(offset, offset + 4);
    const sum = (arr: Mark[]) => arr.reduce((n, x) => n + x.total, 0);
    return {
      details: sum(current),
      met: current.filter((x) => x.met).length,
      reading: sum(current.slice(0, 2)),
      speaking: sum(current.slice(2)),
    };
  };
  const before = phase(0),
    after = phase(4);
  return {
    before,
    after,
    deltaDetails: after.details - before.details,
    deltaMet: after.met - before.met,
  };
}
