import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  buildSkillProfile,
  proposeNextTask,
  officeGoal,
  catalog,
  type ClassroomEvidence,
} from '../../apps/api/src/modules/pce/domain/placement-evidence.policy';
import { scoreTask } from '../../apps/api/src/modules/first-conversation/placement-task.policy';

test('a named weekday with this preserves the fact, but relative or ambiguous days remain incorrect', () => {
  const task = { answers: { day: ['Thursday'] }, required: ['day'] };
  for (const day of ['this Thursday', ' THIS  Thursday '])
    assert.equal(scoreTask(task, { day }, false).completed, true);
  for (const day of ['today', 'this Friday', 'next Thursday', 'this Thursday or Friday', 'Thu'])
    assert.equal(scoreTask(task, { day }, false).completed, false);
  assert.equal(
    scoreTask(
      { answers: { room: ['Thursday'] }, required: ['room'] },
      { room: 'this Thursday' },
      false,
    ).completed,
    false,
  );
});

test('mastery, mixed transfer and repeated misses select distinct materials and teacher guidance', async () => {
  const observation = (
    skill: ClassroomEvidence['skill'],
    phase: ClassroomEvidence['phase'],
    completed: boolean,
  ): ClassroomEvidence => ({
    id: randomUUID(),
    skill,
    phase,
    completed,
    correct: completed ? 4 : 3,
    total: 4,
  });
  async function choose(r: boolean, rt: boolean, s: boolean, st: boolean) {
    const profile = buildSkillProfile([
      observation('reading', 'independent', r),
      observation('reading', 'transfer', rt),
      observation('speaking', 'independent', s),
      observation('speaking', 'transfer', st),
    ]);
    return proposeNextTask(profile, officeGoal, catalog);
  }
  const advanced = await choose(true, true, true, true);
  assert.equal(advanced.task_id, 'conditional-schedule');
  assert.match(advanced.material ?? '', /nếu/i);
  assert.match(advanced.teacher_reason, /thương lượng/i);
  assert.match(advanced.success_criterion, /điều kiện/i);
  const recovered = await choose(false, true, true, true);
  assert.equal(recovered.task_id, 'recheck-reading');
  assert.equal((await choose(true, false, true, true)).task_id, 'recheck-reading');
  const reading = await choose(false, false, true, true);
  const speaking = await choose(true, true, false, false);
  assert.equal(reading.task_id, 'read-changes');
  assert.equal(speaking.task_id, 'confirm-aloud');
  assert.notEqual(reading.material, speaking.material);
  assert.notEqual(reading.teacher_reason, speaking.teacher_reason);
  assert.equal((await choose(true, true, true, false)).task_id, 'recheck-speaking');
});
