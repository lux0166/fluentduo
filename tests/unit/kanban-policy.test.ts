import assert from 'node:assert/strict';
import test from 'node:test';
import { AppError } from '../../apps/api/src/shared/errors/app-error';
import {
  DEFAULT_IN_PROGRESS_WIP_LIMIT,
  MAX_ACTIVE_AI_CARDS,
  MAX_ACTIVE_PERSONAL_CARDS,
  MAX_SUBTASKS_PER_CARD,
  POSITION_GAP,
  allowedTargetColumns,
  assertLearnerMoveAllowed,
  buildFsrsSourceRefId,
  buildKanbanCtaPath,
  computeSparsePosition,
  matchAiCardSessionStatus,
  planAdaptationCarryover,
  resolveEffectiveColumn,
  shouldMaterializeRoadmapCards,
} from '../../apps/api/src/modules/learning/domain/kanban-policy';

test('kanban constants match specification', () => {
  assert.equal(DEFAULT_IN_PROGRESS_WIP_LIMIT, 3);
  assert.equal(MAX_ACTIVE_AI_CARDS, 4);
  assert.equal(MAX_ACTIVE_PERSONAL_CARDS, 100);
  assert.equal(MAX_SUBTASKS_PER_CARD, 20);
  assert.equal(POSITION_GAP, 1024);
});

test('shouldMaterializeRoadmapCards enforces diagnostic_required ready gate and flexible published plan', () => {
  assert.equal(
    shouldMaterializeRoadmapCards({
      onboardingPolicy: 'diagnostic_required',
      onboardingStatus: 'awaiting_diagnostic',
      hasPublishedPlan: true,
    }),
    false,
  );
  assert.equal(
    shouldMaterializeRoadmapCards({
      onboardingPolicy: 'diagnostic_required',
      onboardingStatus: 'awaiting_plan',
      hasPublishedPlan: true,
    }),
    false,
  );
  assert.equal(
    shouldMaterializeRoadmapCards({
      onboardingPolicy: 'diagnostic_required',
      onboardingStatus: 'ready',
      hasPublishedPlan: false,
    }),
    false,
  );
  assert.equal(
    shouldMaterializeRoadmapCards({
      onboardingPolicy: 'diagnostic_required',
      onboardingStatus: 'ready',
      hasPublishedPlan: true,
    }),
    true,
  );
  assert.equal(
    shouldMaterializeRoadmapCards({
      onboardingPolicy: 'flexible',
      onboardingStatus: 'not_applicable',
      hasPublishedPlan: true,
    }),
    true,
  );
  assert.equal(
    shouldMaterializeRoadmapCards({
      onboardingPolicy: 'flexible',
      onboardingStatus: 'not_applicable',
      hasPublishedPlan: false,
    }),
    false,
  );
});

test('resolveEffectiveColumn, allowedTargetColumns, and assertLearnerMoveAllowed enforce authority and enrollment status', () => {
  assert.deepEqual(
    allowedTargetColumns({
      enrollmentStatus: 'closed',
      origin: 'personal',
    }),
    [],
  );
  assert.throws(
    () =>
      assertLearnerMoveAllowed({
        enrollmentStatus: 'closed',
        origin: 'personal',
        targetColumn: 'in_progress',
      }),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'ENROLLMENT_CLOSED',
  );

  // Paused enrollment: personal movable, others restricted
  assert.deepEqual(
    allowedTargetColumns({
      enrollmentStatus: 'paused',
      origin: 'personal',
    }),
    ['todo', 'in_progress', 'in_review', 'done'],
  );
  assert.doesNotThrow(() =>
    assertLearnerMoveAllowed({
      enrollmentStatus: 'paused',
      origin: 'personal',
      targetColumn: 'done',
    }),
  );
  assert.deepEqual(
    allowedTargetColumns({
      enrollmentStatus: 'paused',
      origin: 'roadmap',
      stageStatus: 'not_started',
    }),
    [],
  );

  // Roadmap authority locks
  assert.equal(
    resolveEffectiveColumn({
      origin: 'roadmap',
      storedColumn: 'todo',
      stageStatus: 'completed',
    }),
    'done',
  );
  assert.equal(
    resolveEffectiveColumn({
      origin: 'roadmap',
      storedColumn: 'done',
      stageStatus: 'in_progress',
    }),
    'in_review',
  );
  assert.deepEqual(
    allowedTargetColumns({
      enrollmentStatus: 'active',
      origin: 'roadmap',
      stageStatus: 'completed',
    }),
    ['done'],
  );
  assert.deepEqual(
    allowedTargetColumns({
      enrollmentStatus: 'active',
      origin: 'roadmap',
      stageStatus: 'not_started',
    }),
    ['todo', 'in_progress', 'in_review'],
  );
  assert.throws(
    () =>
      assertLearnerMoveAllowed({
        enrollmentStatus: 'active',
        origin: 'roadmap',
        targetColumn: 'done',
        stageStatus: 'in_progress',
      }),
    (err: unknown) =>
      err instanceof AppError && err.status === 409 && err.code === 'KANBAN_MOVE_RESTRICTED',
  );

  // Teacher assignment authority locks
  assert.deepEqual(
    allowedTargetColumns({
      enrollmentStatus: 'active',
      origin: 'teacher',
      submissionState: 'not_submitted',
    }),
    ['todo', 'in_progress'],
  );
  assert.deepEqual(
    allowedTargetColumns({
      enrollmentStatus: 'active',
      origin: 'teacher',
      submissionState: 'revision_requested',
    }),
    ['in_progress'],
  );
  assert.deepEqual(
    allowedTargetColumns({
      enrollmentStatus: 'active',
      origin: 'teacher',
      submissionState: 'revision_expired',
    }),
    ['in_progress'],
  );
  assert.deepEqual(
    allowedTargetColumns({
      enrollmentStatus: 'active',
      origin: 'teacher',
      submissionState: 'submitted',
    }),
    ['in_review'],
  );
  assert.deepEqual(
    allowedTargetColumns({
      enrollmentStatus: 'active',
      origin: 'teacher',
      submissionState: 'reviewed',
    }),
    ['done'],
  );
  assert.equal(
    resolveEffectiveColumn({
      origin: 'teacher',
      storedColumn: 'todo',
      submissionState: 'submitted',
    }),
    'in_review',
  );
  assert.equal(
    resolveEffectiveColumn({
      origin: 'teacher',
      storedColumn: 'in_review',
      submissionState: 'revision_requested',
    }),
    'in_progress',
  );
  assert.equal(
    resolveEffectiveColumn({
      origin: 'teacher',
      storedColumn: 'in_progress',
      submissionState: 'reviewed',
    }),
    'done',
  );

  // AI & personal full freedom when active
  assert.deepEqual(allowedTargetColumns({ enrollmentStatus: 'active', origin: 'ai' }), [
    'todo',
    'in_progress',
    'in_review',
    'done',
  ]);
  assert.equal(
    resolveEffectiveColumn({
      origin: 'ai',
      storedColumn: 'todo',
      aiSessionStatus: 'completed',
    }),
    'done',
  );
});

test('planAdaptationCarryover preserves completed roadmap cards, carries 1:1 lineage, and splits 1:N subtasks only to smallest sequence_no', () => {
  const result = planAdaptationCarryover(
    [
      {
        id: 'card-completed',
        source_ref_id: 'item-1',
        column_status: 'done',
        notes: 'Finished early',
        archived_at: null,
        stage_status: 'completed',
      },
      {
        id: 'card-split',
        source_ref_id: 'item-2',
        column_status: 'in_progress',
        notes: 'Keep practicing pronunciation',
        archived_at: null,
        stage_status: 'in_progress',
      },
      {
        id: 'card-1to1',
        source_ref_id: 'item-3',
        column_status: 'in_review',
        notes: 'Review grammar notes',
        archived_at: null,
        stage_status: 'not_started',
      },
      {
        id: 'card-dropped',
        source_ref_id: 'item-4',
        column_status: 'todo',
        notes: 'Dropped',
        archived_at: null,
        stage_status: 'not_started',
      },
    ],
    [
      { id: 'new-2a', sequence_no: 2, source_item_id: 'item-2' },
      { id: 'new-2b', sequence_no: 1, source_item_id: 'item-2' },
      { id: 'new-3', sequence_no: 3, source_item_id: 'item-3' },
      { id: 'new-brand', sequence_no: 4, source_item_id: null },
    ],
  );

  assert.deepEqual(result.keepCompletedOldCardIds, ['card-completed']);
  assert.deepEqual(result.archiveOldCardIds.sort(), ['card-1to1', 'card-dropped', 'card-split']);

  const byItem = new Map(result.newCardSpecs.map((s) => [s.newItemId, s]));
  assert.deepEqual(byItem.get('new-2b'), {
    newItemId: 'new-2b',
    sourceOldCardId: 'card-split',
    columnStatus: 'in_progress',
    notes: 'Keep practicing pronunciation',
    moveSubtasks: true,
  });
  assert.deepEqual(byItem.get('new-2a'), {
    newItemId: 'new-2a',
    sourceOldCardId: 'card-split',
    columnStatus: 'in_progress',
    notes: 'Keep practicing pronunciation',
    moveSubtasks: false,
  });
  assert.deepEqual(byItem.get('new-3'), {
    newItemId: 'new-3',
    sourceOldCardId: 'card-1to1',
    columnStatus: 'in_review',
    notes: 'Review grammar notes',
    moveSubtasks: true,
  });
  assert.deepEqual(byItem.get('new-brand'), {
    newItemId: 'new-brand',
    sourceOldCardId: null,
    columnStatus: 'todo',
    notes: '',
    moveSubtasks: false,
  });
});

test('matchAiCardSessionStatus matches goal_rehearsal, error_drill, and timestamp-bounded diagnostic_warmup/skill_practice', () => {
  const cardCreated = new Date('2026-11-20T08:00:00Z');
  const sessions = [
    {
      skill: 'reading' as const,
      mode: 'skill_practice' as const,
      status: 'completed' as const,
      focus_goal_id: null,
      source_lesson_error_id: null,
      created_at: new Date('2026-11-19T08:00:00Z'), // older than card!
    },
    {
      skill: 'writing' as const,
      mode: 'diagnostic_warmup' as const,
      status: 'in_progress' as const,
      focus_goal_id: null,
      source_lesson_error_id: null,
      created_at: new Date('2026-11-20T08:00:00Z'), // equal to card.created_at
    },
    {
      skill: 'listening' as const,
      mode: 'goal_rehearsal' as const,
      status: 'completed' as const,
      focus_goal_id: 'goal-1',
      source_lesson_error_id: null,
      created_at: new Date('2026-11-20T09:00:00Z'),
    },
    {
      skill: 'writing' as const,
      mode: 'error_drill' as const,
      status: 'ready' as const,
      focus_goal_id: null,
      source_lesson_error_id: 'err-1',
      created_at: new Date('2026-11-20T09:00:00Z'),
    },
  ];

  // Older skill_practice does not match
  assert.equal(
    matchAiCardSessionStatus(
      {
        sourceRefType: 'ai_recommendation',
        sourceRefId: 'skill-practice-reading',
        skill: 'reading',
        createdAt: cardCreated,
      },
      sessions,
    ),
    null,
  );
  // Warmup at >= card.created_at matches
  assert.equal(
    matchAiCardSessionStatus(
      {
        sourceRefType: 'ai_recommendation',
        sourceRefId: 'warmup-writing',
        skill: 'writing',
        createdAt: cardCreated,
      },
      sessions,
    ),
    'in_progress',
  );
  // Goal rehearsal matches (focus_goal_id, skill)
  assert.equal(
    matchAiCardSessionStatus(
      {
        sourceRefType: 'ai_recommendation',
        sourceRefId: 'goal-listening-goal-1',
        skill: 'listening',
        createdAt: cardCreated,
      },
      sessions,
    ),
    'completed',
  );
  // Error drill matches source_lesson_error_id
  assert.equal(
    matchAiCardSessionStatus(
      {
        sourceRefType: 'ai_recommendation',
        sourceRefId: 'error-drill-err-1',
        skill: 'writing',
        createdAt: cardCreated,
      },
      sessions,
    ),
    'ready',
  );
  // FSRS due returns null
  assert.equal(
    matchAiCardSessionStatus(
      {
        sourceRefType: 'fsrs_due',
        sourceRefId: 'fsrs-due:2026-11-20',
        skill: null,
        createdAt: cardCreated,
      },
      sessions,
    ),
    null,
  );
});

test('buildFsrsSourceRefId uses Asia/Ho_Chi_Minh calendar date', () => {
  // 2026-11-20T18:00:00Z is already 2026-11-21T01:00:00+07:00 in Vietnam
  assert.equal(buildFsrsSourceRefId(new Date('2026-11-20T18:00:00Z')), 'fsrs-due:2026-11-21');
  assert.equal(buildFsrsSourceRefId(new Date('2026-11-20T16:59:59Z')), 'fsrs-due:2026-11-20');
});

test('buildKanbanCtaPath generates exact deep links per origin and AI source type', () => {
  const enrollmentId = 'enr-1';
  assert.equal(
    buildKanbanCtaPath({
      enrollmentId,
      origin: 'roadmap',
      sourceRefType: 'plan_item',
      sourceRefId: 'item-9',
      skill: 'reading',
      title: 'Read reports',
    }),
    '/student/tu-luyen?ho-so=enr-1&muc-tieu=item-9&ky-nang=reading',
  );
  assert.equal(
    buildKanbanCtaPath({
      enrollmentId,
      origin: 'teacher',
      sourceRefType: 'assignment',
      sourceRefId: 'asg-5',
      skill: 'writing',
      title: 'Essay 1',
    }),
    '/student/bai-tap/asg-5?ho-so=enr-1',
  );
  assert.equal(
    buildKanbanCtaPath({
      enrollmentId,
      origin: 'ai',
      sourceRefType: 'fsrs_due',
      sourceRefId: 'fsrs-due:2026-11-20',
      skill: null,
      title: 'Ôn FSRS',
    }),
    '/student/tu-luyen?ho-so=enr-1&on-the=1',
  );
  assert.equal(
    buildKanbanCtaPath({
      enrollmentId,
      origin: 'ai',
      sourceRefType: 'ai_recommendation',
      sourceRefId: 'skill-practice-speaking',
      skill: 'speaking',
      title: 'Họp dự án',
    }),
    '/student/tu-luyen?ho-so=enr-1&che-do=tro-chuyen&chu-de=H%E1%BB%8Dp%20d%E1%BB%B1%20%C3%A1n',
  );
  assert.equal(
    buildKanbanCtaPath({
      enrollmentId,
      origin: 'ai',
      sourceRefType: 'ai_recommendation',
      sourceRefId: 'error-drill-err-42',
      skill: 'writing',
      title: 'Sửa lỗi ngữ pháp',
    }),
    '/student/tu-luyen?ho-so=enr-1&loi=err-42&ky-nang=writing',
  );
  assert.equal(
    buildKanbanCtaPath({
      enrollmentId,
      origin: 'ai',
      sourceRefType: 'ai_recommendation',
      sourceRefId: 'goal-reading-goal-7',
      skill: 'reading',
      title: 'Luyện đọc',
    }),
    '/student/tu-luyen?ho-so=enr-1&muc-tieu=goal-7&ky-nang=reading',
  );
  assert.equal(
    buildKanbanCtaPath({
      enrollmentId,
      origin: 'ai',
      sourceRefType: 'ai_recommendation',
      sourceRefId: 'warmup-listening',
      skill: 'listening',
      title: 'Khởi động nghe',
    }),
    '/student/tu-luyen?ho-so=enr-1&ky-nang=listening',
  );
});

test('computeSparsePosition computes midpoint, POSITION_GAP increments, and signals rebalance when gap < 2', () => {
  assert.deepEqual(computeSparsePosition(null, null), {
    position: 1024,
    needsRebalance: false,
  });
  assert.deepEqual(computeSparsePosition(1024, null), {
    position: 2048,
    needsRebalance: false,
  });
  assert.deepEqual(computeSparsePosition(null, 1024), {
    position: 512,
    needsRebalance: false,
  });
  assert.deepEqual(computeSparsePosition(1024, 2048), {
    position: 1536,
    needsRebalance: false,
  });
  assert.deepEqual(computeSparsePosition(100, 101), {
    position: 100,
    needsRebalance: true,
  });
  assert.deepEqual(computeSparsePosition(null, 1), {
    position: 0,
    needsRebalance: true,
  });
});

test('matchAiCardSessionStatus auto-completes speaking Kanban card from completed conversation candidate', () => {
  const cardCreatedAt = '2026-11-26T08:00:00.000Z';
  const card = {
    sourceRefType: 'ai_recommendation' as const,
    sourceRefId: 'skill-practice-speaking',
    skill: 'speaking' as const,
    createdAt: cardCreatedAt,
  };

  assert.equal(
    matchAiCardSessionStatus(card, [
      {
        skill: 'speaking',
        mode: 'skill_practice',
        status: 'completed',
        focus_goal_id: null,
        source_lesson_error_id: null,
        created_at: '2026-11-26T09:00:00.000Z',
      },
    ]),
    'completed',
  );
  assert.equal(
    resolveEffectiveColumn({
      origin: 'ai',
      storedColumn: 'in_progress',
      aiSessionStatus: 'completed',
    }),
    'done',
  );
});
