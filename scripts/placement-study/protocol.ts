import { randomInt } from 'node:crypto';
import {
  buildSkillProfile,
  catalog,
  officeGoal,
  proposeNextTask,
} from '../../apps/api/src/modules/pce/domain/placement-evidence.policy';

export const version = 'workplace-transfer-v1';
export const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
export const times = ['08:30', '09:00', '10:30', '11:00', '13:30', '14:00', '15:30', '16:00'];
export const rooms = ['A', 'B', 'C', 'D'];
export const objects = ['agenda', 'budget', 'invoice', 'report'];
export const options = [days, times, rooms, objects];
// Counterbalanced parallel forms. No questions, keys or names in the participant export.
const bank = [
  [
    [
      'The Monday briefing at 09:00 has moved to Wednesday at 14:00. Meet in room C and bring the budget.',
      2,
      5,
      2,
      1,
    ],
    [
      'The Friday call at 11:00 is cancelled. Meet on Thursday at 08:30 in room B with the invoice instead.',
      3,
      0,
      1,
      2,
    ],
    ['Old: Tuesday, 10:30. New: Monday, 15:30. Room D. Bring the report.', 0, 6, 3, 3],
    ['Was Thursday at 13:30. Now Friday at 09:00. Room A. Bring the agenda.', 4, 1, 0, 0],
  ],
  [
    [
      'The Tuesday briefing at 08:30 has moved to Friday at 13:30. Meet in room D and bring the report.',
      4,
      4,
      3,
      3,
    ],
    [
      'The Monday call at 14:00 is cancelled. Meet on Wednesday at 10:30 in room A with the agenda instead.',
      2,
      2,
      0,
      0,
    ],
    ['Old: Friday, 09:00. New: Thursday, 16:00. Room B. Bring the invoice.', 3, 7, 1, 2],
    ['Was Wednesday at 15:30. Now Tuesday at 11:00. Room C. Bring the budget.', 1, 3, 2, 1],
  ],
] as const;
export type Arm = 'standard' | 'personal';
export type Slot = { arm: Arm; form: 0 | 1 };
export function allocate(): Slot[] {
  const slots: Slot[] = [];
  // Each pair has one learner per condition. After four, both start forms occur in both arms.
  for (let i = 0; i < 3; i++) {
    const first = randomInt(2);
    for (let pair = 0; pair < 2; pair++) {
      const personalFirst = randomInt(2);
      const order: Arm[] = personalFirst ? ['personal', 'standard'] : ['standard', 'personal'];
      for (const arm of order)
        slots.push({ arm, form: ((pair + first + (arm === 'personal' ? 1 : 0)) % 2) as 0 | 1 });
    }
  }
  return slots.slice(0, 10);
}
export function question(slot: Slot, index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= 8) throw Error('Invalid trial item');
  const form = index < 4 ? slot.form : slot.form === 0 ? 1 : 0;
  const task = bank[form][index % 4];
  if (!task) throw Error('Unknown question');
  return { prompt: task[0], key: task.slice(1) as number[], spoken: index % 4 >= 2 };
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
