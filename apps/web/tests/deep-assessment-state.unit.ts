import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clampSubmittedElapsedSeconds,
  classifyNavigatorTile,
  computeInitialElapsedSeconds,
  computePartProgress,
  createSerializedSaveQueue,
  findFirstUnansweredQuestionId,
  isInvalidStateError,
  isVersionConflictError,
  mergeResponsesLocalWins,
  questionAnchorId,
  resolveAdjacentQuestion,
  resolveAdjacentTarget,
  type DeepGroupLike,
  type DeepQuestionLike,
} from '../src/assessment/deep-assessment-state';

const sampleGroups: DeepGroupLike[] = [
  { group_id: 'p1-01', part: 1 },
  { group_id: 'p1-02', part: 1 },
  { group_id: 'p2-01', part: 2 },
  { group_id: 'p3-g01', part: 3 },
  { group_id: 'p6-g01', part: 6 },
];

const sampleQuestions: DeepQuestionLike[] = [
  { id: 'p1-01', part: 1, group_id: 'p1-01', order_index: 1 },
  { id: 'p1-02', part: 1, group_id: 'p1-02', order_index: 2 },
  { id: 'p2-01', part: 2, group_id: 'p2-01', order_index: 3 },
  { id: 'p3-g01-q1', part: 3, group_id: 'p3-g01', order_index: 4 },
  { id: 'p3-g01-q2', part: 3, group_id: 'p3-g01', order_index: 5 },
  { id: 'p3-g01-q3', part: 3, group_id: 'p3-g01', order_index: 6 },
  { id: 'p6-g01-q1', part: 6, group_id: 'p6-g01', order_index: 7 },
  { id: 'p6-g01-q2', part: 6, group_id: 'p6-g01', order_index: 8 },
];

test('computePartProgress and findFirstUnansweredQuestionId track completion across Parts 1-7', () => {
  const answers = { 'p1-01': 'a', 'p3-g01-q1': 'b', 'p3-g01-q3': 'c' } as const;
  const progress = computePartProgress(sampleQuestions, answers);
  assert.deepEqual(progress[1], { answered: 1, total: 2 });
  assert.deepEqual(progress[2], { answered: 0, total: 1 });
  assert.deepEqual(progress[3], { answered: 2, total: 3 });
  assert.deepEqual(progress[4], { answered: 0, total: 0 });
  assert.deepEqual(progress[6], { answered: 0, total: 2 });

  assert.equal(findFirstUnansweredQuestionId(sampleQuestions, answers), 'p1-02');

  const allAnswered = Object.fromEntries(sampleQuestions.map((q) => [q.id, 'a' as const]));
  assert.equal(findFirstUnansweredQuestionId(sampleQuestions, allAnswered), null);
});

test('resolveAdjacentTarget navigates item-by-item for singletons and group-by-group for multi-question groups', () => {
  assert.equal(resolveAdjacentTarget(sampleGroups, sampleQuestions, 'p1-01', 'prev'), null);
  assert.deepEqual(resolveAdjacentTarget(sampleGroups, sampleQuestions, 'p1-01', 'next'), {
    groupId: 'p1-02',
    firstQuestionId: 'p1-02',
  });
  assert.deepEqual(resolveAdjacentTarget(sampleGroups, sampleQuestions, 'p2-01', 'next'), {
    groupId: 'p3-g01',
    firstQuestionId: 'p3-g01-q1',
  });
  assert.deepEqual(resolveAdjacentTarget(sampleGroups, sampleQuestions, 'p3-g01', 'next'), {
    groupId: 'p6-g01',
    firstQuestionId: 'p6-g01-q1',
  });
  assert.deepEqual(resolveAdjacentTarget(sampleGroups, sampleQuestions, 'p6-g01', 'prev'), {
    groupId: 'p3-g01',
    firstQuestionId: 'p3-g01-q1',
  });
  assert.equal(resolveAdjacentTarget(sampleGroups, sampleQuestions, 'p6-g01', 'next'), null);
  assert.equal(resolveAdjacentQuestion(sampleQuestions, 'p1-01', 'prev'), null);
  assert.equal(resolveAdjacentQuestion(sampleQuestions, 'p3-g01-q1', 'next')?.id, 'p3-g01-q2');
  assert.equal(resolveAdjacentQuestion(sampleQuestions, 'p3-g01-q2', 'prev')?.id, 'p3-g01-q1');
  assert.equal(resolveAdjacentQuestion(sampleQuestions, 'p3-g01-q3', 'next')?.id, 'p6-g01-q1');
  assert.equal(resolveAdjacentQuestion(sampleQuestions, 'p6-g01-q2', 'next'), null);
});

test('classifyNavigatorTile distinguishes exam states and review correct/wrong states', () => {
  const answers = { 'p1-01': 'a', 'p1-02': 'b' } as const;
  const flagged = new Set(['p2-01']);
  const reviewMap = new Map<string, boolean>([
    ['p1-01', true],
    ['p1-02', false],
    ['p2-01', false],
  ]);

  assert.equal(
    classifyNavigatorTile('exam', 'p1-01', 'p1-01', answers, flagged, reviewMap),
    'current',
  );
  assert.equal(
    classifyNavigatorTile('exam', 'p1-02', 'p1-01', answers, flagged, reviewMap),
    'answered',
  );
  assert.equal(
    classifyNavigatorTile('exam', 'p2-01', 'p1-01', answers, flagged, reviewMap),
    'flagged',
  );
  assert.equal(
    classifyNavigatorTile('exam', 'p3-g01-q1', 'p1-01', answers, flagged, reviewMap),
    'unanswered',
  );

  assert.equal(
    classifyNavigatorTile('review', 'p1-01', 'p1-01', answers, flagged, reviewMap),
    'correct',
  );
  assert.equal(
    classifyNavigatorTile('review', 'p1-02', 'p1-01', answers, flagged, reviewMap),
    'wrong',
  );
  assert.equal(
    classifyNavigatorTile('review', 'p3-g01-q1', 'p1-01', answers, flagged, reviewMap),
    'wrong',
  );
});

test('Review Focus #3: createSerializedSaveQueue coalesces rapid edits in version lockstep and silently merges on 409 conflict', async () => {
  const calls: Array<{ version: number; responses: Record<string, string>; flagged: string[] }> =
    [];
  let releaseFirstSave!: () => void;
  const firstSaveStarted = new Promise<void>((resolve) => {
    // resolved inside save()
    void resolve;
  });
  let notifyFirstStarted!: () => void;
  const firstStarted = new Promise<void>((resolve) => {
    notifyFirstStarted = resolve;
  });
  void firstSaveStarted;

  let callIndex = 0;
  const queue = createSerializedSaveQueue({
    initialVersion: 1,
    debounceMs: 10,
    save: async (version, payload) => {
      callIndex += 1;
      calls.push({ version, responses: { ...payload.responses }, flagged: [...payload.flagged] });
      if (callIndex === 1) {
        notifyFirstStarted();
        await new Promise<void>((resolve) => {
          releaseFirstSave = resolve;
        });
      }
    },
    refetchOnConflict: async () => ({ version: 1, responses: {}, flagged: [] }),
  });

  // Trigger save #1
  queue.enqueue({ responses: { 'p1-01': 'a' }, flagged: [] });
  await firstStarted;
  assert.equal(queue.isFlushing(), true);

  // Rapid edits while save #1 is still in flight -> must coalesce into ONE follow-up save at version 2!
  queue.enqueue({ responses: { 'p1-01': 'a', 'p1-02': 'b' }, flagged: [] });
  queue.enqueue({ responses: { 'p1-01': 'a', 'p1-02': 'c', 'p2-01': 'a' }, flagged: ['p2-01'] });

  releaseFirstSave();
  await queue.flushNow();

  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.version, 1);
  assert.deepEqual(calls[0]?.responses, { 'p1-01': 'a' });
  assert.equal(calls[1]?.version, 2);
  assert.deepEqual(calls[1]?.responses, { 'p1-01': 'a', 'p1-02': 'c', 'p2-01': 'a' });
  assert.deepEqual(calls[1]?.flagged, ['p2-01']);
  assert.equal(queue.getVersion(), 3);
  assert.equal(queue.isFlushing(), false);

  // 409 VERSION_CONFLICT recovery: refetch server state, merge local edits on top, retry once!
  const conflictCalls: Array<{ version: number; responses: Record<string, string> }> = [];
  let mergedResult: Record<string, string> | null = null;
  let attempt = 0;
  const conflictQueue = createSerializedSaveQueue({
    initialVersion: 2,
    debounceMs: 5,
    save: async (version, payload) => {
      attempt += 1;
      conflictCalls.push({ version, responses: { ...payload.responses } });
      if (attempt === 1) {
        const err = Object.assign(new Error('VERSION_CONFLICT'), {
          code: 'VERSION_CONFLICT',
          status: 409,
        });
        throw err;
      }
    },
    refetchOnConflict: async () => ({
      version: 5,
      responses: { 'p1-01': 'b', 'p5-01': 'd' },
      flagged: ['p5-01'],
    }),
    onMerged: (merged) => {
      mergedResult = merged.responses;
    },
  });

  await conflictQueue.flushNow({
    responses: { 'p1-01': 'a', 'p1-02': 'c' },
    flagged: ['p1-02'],
  });

  assert.equal(conflictCalls.length, 2);
  assert.equal(conflictCalls[0]?.version, 2);
  assert.equal(conflictCalls[1]?.version, 5);
  // Local edits ('p1-01': 'a', 'p1-02': 'c') win on top of server's non-conflicting 'p5-01': 'd'
  assert.deepEqual(conflictCalls[1]?.responses, { 'p1-01': 'a', 'p1-02': 'c', 'p5-01': 'd' });
  assert.deepEqual(mergedResult, { 'p1-01': 'a', 'p1-02': 'c', 'p5-01': 'd' });
  assert.equal(conflictQueue.getVersion(), 6);

  // Flushing a clean queue without overridePayload must NOT trigger unnecessary network saves
  let cleanSaves = 0;
  const cleanQueue = createSerializedSaveQueue({
    initialVersion: 1,
    debounceMs: 10,
    save: async () => {
      cleanSaves += 1;
    },
    refetchOnConflict: async () => ({ version: 1, responses: {}, flagged: [] }),
  });
  await cleanQueue.flushNow();
  assert.equal(cleanSaves, 0);
  assert.equal(cleanQueue.getVersion(), 1);
});

test('elapsed timer resets on >2h next-day resume, always clamps submit payload to [0..7200], and questionAnchorId matches DOM id', () => {
  const now = Date.parse('2026-12-04T12:00:00.000Z');
  assert.equal(computeInitialElapsedSeconds(null, now), 0);
  assert.equal(computeInitialElapsedSeconds('not-a-date', now), 0);
  assert.equal(computeInitialElapsedSeconds('2026-12-04T12:05:00.000Z', now), 0);
  assert.equal(computeInitialElapsedSeconds('2026-12-04T11:54:15.000Z', now), 345);
  assert.equal(computeInitialElapsedSeconds('2026-12-04T10:00:00.000Z', now), 7200);
  // Resuming >2h later (next day) must reset to 0 instead of 86400 (which would display 1440:00 and trigger 422 on submit)
  assert.equal(computeInitialElapsedSeconds('2026-12-03T12:00:00.000Z', now), 0);

  assert.equal(clampSubmittedElapsedSeconds(-10), 0);
  assert.equal(clampSubmittedElapsedSeconds(Number.NaN), 0);
  assert.equal(clampSubmittedElapsedSeconds(125.6), 126);
  assert.equal(clampSubmittedElapsedSeconds(86400), 7200);

  assert.equal(questionAnchorId('p3-g01-q2'), 'deep-q-p3-g01-q2');

  // 409 INVALID_STATE (e.g. already submitted in another tab) must NOT be misclassified as VERSION_CONFLICT
  assert.equal(isVersionConflictError({ code: 'VERSION_CONFLICT', status: 409 }), true);
  assert.equal(isVersionConflictError({ status: 409 }), true);
  assert.equal(isVersionConflictError({ code: 'INVALID_STATE', status: 409 }), false);
  assert.equal(isInvalidStateError({ code: 'INVALID_STATE', status: 409 }), true);
  assert.equal(isInvalidStateError({ code: 'VERSION_CONFLICT', status: 409 }), false);

  // Local-wins merge preserves non-conflicting server answers from another tab
  assert.deepEqual(
    mergeResponsesLocalWins({ 'p1-01': 'b', 'p5-01': 'd' }, { 'p1-01': 'a', 'p1-02': 'c' }),
    { 'p1-01': 'a', 'p1-02': 'c', 'p5-01': 'd' },
  );
});

test('createSerializedSaveQueue reports hasPending and transitions to saving immediately on enqueue', async () => {
  const states: string[] = [];
  const queue = createSerializedSaveQueue({
    initialVersion: 1,
    debounceMs: 500,
    save: async () => undefined,
    refetchOnConflict: async () => ({ version: 1, responses: {}, flagged: [] }),
    onStateChange: (state) => {
      states.push(state);
    },
  });

  assert.equal(queue.hasPending(), false);
  queue.enqueue({ responses: { 'p1-01': 'b' }, flagged: [] });
  assert.equal(queue.hasPending(), true);
  assert.equal(states[0], 'saving');

  await queue.flushNow();
  assert.equal(queue.hasPending(), false);
  assert.equal(states[states.length - 1], 'saved');
});
