import { AppError } from '../../../shared/errors/app-error';
import type { OnboardingPolicy, OnboardingStatus } from '../../academics/onboarding.policy';
import type { PracticeMode, PracticeSessionStatus } from '../../ai/ai-practice.dto';
import { vietnamDate } from './adaptive-plan-policy';
import type { Skill } from './learning-policy';
import type { StageProgress } from './stage-model';

export type StageStatus = StageProgress['status'];

export const DEFAULT_IN_PROGRESS_WIP_LIMIT = 3;
export const MAX_ACTIVE_AI_CARDS = 4;
export const MAX_ACTIVE_PERSONAL_CARDS = 100;
export const MAX_SUBTASKS_PER_CARD = 20;
export const POSITION_GAP = 1024;

export const KANBAN_ORIGINS = ['roadmap', 'teacher', 'ai', 'personal'] as const;
export type KanbanOrigin = (typeof KANBAN_ORIGINS)[number];

export const KANBAN_SOURCE_REF_TYPES = [
  'plan_item',
  'assignment',
  'ai_recommendation',
  'fsrs_due',
] as const;
export type KanbanSourceRefType = (typeof KANBAN_SOURCE_REF_TYPES)[number];

export const KANBAN_COLUMNS = ['todo', 'in_progress', 'in_review', 'done'] as const;
export type KanbanColumnStatus = (typeof KANBAN_COLUMNS)[number];

export const KANBAN_PRIORITIES = ['low', 'normal', 'high'] as const;
export type KanbanPriority = (typeof KANBAN_PRIORITIES)[number];

export type EnrollmentStatus = 'active' | 'paused' | 'closed';

export type AssignmentSubmissionState =
  'not_submitted' | 'submitted' | 'reviewed' | 'revision_requested' | 'revision_expired';

export type AiBlockReason =
  'ai_disabled' | 'consent_required' | 'enrollment_paused' | 'enrollment_closed';

/**
 * Determines whether roadmap items from a published plan should materialize as Kanban cards.
 */
export function shouldMaterializeRoadmapCards(input: {
  onboardingPolicy: OnboardingPolicy;
  onboardingStatus: OnboardingStatus;
  hasPublishedPlan: boolean;
}): boolean {
  if (!input.hasPublishedPlan) return false;
  if (input.onboardingPolicy === 'flexible') return true;
  return input.onboardingPolicy === 'diagnostic_required' && input.onboardingStatus === 'ready';
}

/**
 * Resolves the authoritative column displayed for a card based on its origin and upstream state.
 */
export function resolveEffectiveColumn(input: {
  origin: KanbanOrigin;
  storedColumn: KanbanColumnStatus;
  stageStatus?: StageStatus | null | undefined;
  submissionState?: AssignmentSubmissionState | null | undefined;
  aiSessionStatus?: PracticeSessionStatus | null | undefined;
}): KanbanColumnStatus {
  if (input.origin === 'roadmap') {
    if (input.stageStatus === 'completed') return 'done';
    return input.storedColumn === 'done' ? 'in_review' : input.storedColumn;
  }

  if (input.origin === 'teacher') {
    switch (input.submissionState) {
      case 'reviewed':
        return 'done';
      case 'submitted':
        return 'in_review';
      case 'revision_requested':
      case 'revision_expired':
        return 'in_progress';
      default:
        return input.storedColumn === 'in_progress' ? 'in_progress' : 'todo';
    }
  }

  if (input.origin === 'ai') {
    if (input.aiSessionStatus === 'completed') return 'done';
    if (input.aiSessionStatus === 'in_progress' && input.storedColumn === 'todo') {
      return 'in_progress';
    }
    return input.storedColumn;
  }

  return input.storedColumn;
}

/**
 * Lists the target columns a learner is permitted to move a card into.
 */
export function allowedTargetColumns(input: {
  enrollmentStatus: EnrollmentStatus;
  origin: KanbanOrigin;
  stageStatus?: StageStatus | null | undefined;
  submissionState?: AssignmentSubmissionState | null | undefined;
}): KanbanColumnStatus[] {
  if (input.enrollmentStatus === 'closed') return [];
  if (input.enrollmentStatus === 'paused') {
    return input.origin === 'personal' ? [...KANBAN_COLUMNS] : [];
  }

  if (input.origin === 'roadmap') {
    return input.stageStatus === 'completed' ? ['done'] : ['todo', 'in_progress', 'in_review'];
  }

  if (input.origin === 'teacher') {
    switch (input.submissionState) {
      case 'reviewed':
        return ['done'];
      case 'submitted':
        return ['in_review'];
      case 'revision_requested':
      case 'revision_expired':
        return ['in_progress'];
      default:
        return ['todo', 'in_progress'];
    }
  }

  return [...KANBAN_COLUMNS];
}

/**
 * Validates whether a learner move to `targetColumn` is permitted, throwing AppError otherwise.
 */
export function assertLearnerMoveAllowed(input: {
  enrollmentStatus: EnrollmentStatus;
  origin: KanbanOrigin;
  targetColumn: KanbanColumnStatus;
  stageStatus?: StageStatus | null | undefined;
  submissionState?: AssignmentSubmissionState | null | undefined;
}): void {
  if (input.enrollmentStatus === 'closed') {
    throw new AppError(409, 'ENROLLMENT_CLOSED');
  }
  const allowed = allowedTargetColumns(input);
  if (!allowed.includes(input.targetColumn)) {
    throw new AppError(409, 'KANBAN_MOVE_RESTRICTED');
  }
}

export interface OldRoadmapCardSnapshot {
  id: string;
  source_ref_id: string;
  column_status: KanbanColumnStatus;
  notes: string;
  archived_at: Date | string | null;
  stage_status: StageStatus;
}

export interface NewPlanItemSnapshot {
  id: string;
  sequence_no: number;
  source_item_id: string | null;
}

export interface CarriedNewCardSpec {
  newItemId: string;
  sourceOldCardId: string | null;
  columnStatus: KanbanColumnStatus;
  notes: string;
  moveSubtasks: boolean;
}

export interface PlanAdaptationCarryoverResult {
  keepCompletedOldCardIds: string[];
  archiveOldCardIds: string[];
  newCardSpecs: CarriedNewCardSpec[];
}

/**
 * Computes card carryover across plan adaptation (1:1 lineage and 1:N skill_gap splits).
 */
export function planAdaptationCarryover(
  oldCards: readonly OldRoadmapCardSnapshot[],
  newItems: readonly NewPlanItemSnapshot[],
): PlanAdaptationCarryoverResult {
  const keepCompletedOldCardIds: string[] = [];
  const archiveOldCardIds: string[] = [];
  const oldBySourceItemId = new Map<string, OldRoadmapCardSnapshot>();

  for (const card of oldCards) {
    oldBySourceItemId.set(card.source_ref_id, card);
    if (card.stage_status === 'completed') {
      keepCompletedOldCardIds.push(card.id);
    } else if (card.archived_at === null) {
      archiveOldCardIds.push(card.id);
    }
  }

  const childrenByParentItem = new Map<string, NewPlanItemSnapshot[]>();
  for (const item of newItems) {
    if (!item.source_item_id) continue;
    const list = childrenByParentItem.get(item.source_item_id) ?? [];
    list.push(item);
    childrenByParentItem.set(item.source_item_id, list);
  }
  for (const list of childrenByParentItem.values()) {
    list.sort((a, b) => a.sequence_no - b.sequence_no);
  }

  const newCardSpecs: CarriedNewCardSpec[] = newItems.map((item) => {
    const parentCard = item.source_item_id ? oldBySourceItemId.get(item.source_item_id) : undefined;
    if (!parentCard || parentCard.stage_status === 'completed') {
      return {
        newItemId: item.id,
        sourceOldCardId: null,
        columnStatus: 'todo',
        notes: '',
        moveSubtasks: false,
      };
    }

    const siblings = item.source_item_id
      ? (childrenByParentItem.get(item.source_item_id) ?? [])
      : [];
    const isPrimaryChild = siblings[0]?.id === item.id;

    return {
      newItemId: item.id,
      sourceOldCardId: parentCard.id,
      columnStatus: parentCard.column_status === 'done' ? 'in_review' : parentCard.column_status,
      notes: parentCard.notes,
      moveSubtasks: isPrimaryChild,
    };
  });

  return {
    keepCompletedOldCardIds,
    archiveOldCardIds,
    newCardSpecs,
  };
}

export interface ParsedAiRefMetadata {
  mode: PracticeMode | null;
  skill: Skill | null;
  focusGoalId: string | null;
  sourceLessonErrorId: string | null;
}

/**
 * Extracts practice recommendation metadata encoded in an AI card's source_ref_id.
 */
export function parseAiRecommendationRef(
  sourceRefType: KanbanSourceRefType | null,
  sourceRefId: string | null,
  cardSkill: Skill | null,
): ParsedAiRefMetadata {
  if (sourceRefType !== 'ai_recommendation' || !sourceRefId) {
    return { mode: null, skill: cardSkill, focusGoalId: null, sourceLessonErrorId: null };
  }
  if (sourceRefId.startsWith('warmup-')) {
    return {
      mode: 'diagnostic_warmup',
      skill: cardSkill,
      focusGoalId: null,
      sourceLessonErrorId: null,
    };
  }
  if (sourceRefId.startsWith('error-drill-')) {
    return {
      mode: 'error_drill',
      skill: cardSkill,
      focusGoalId: null,
      sourceLessonErrorId: sourceRefId.slice('error-drill-'.length),
    };
  }
  const goalMatch = /^goal-(listening|speaking|reading|writing)-(.+)$/.exec(sourceRefId);
  if (goalMatch) {
    const matchedSkill = goalMatch[1] as Skill;
    return {
      mode: 'goal_rehearsal',
      skill: cardSkill ?? matchedSkill,
      focusGoalId: goalMatch[2] ?? null,
      sourceLessonErrorId: null,
    };
  }
  if (sourceRefId.startsWith('skill-practice-')) {
    return {
      mode: 'skill_practice',
      skill: cardSkill,
      focusGoalId: null,
      sourceLessonErrorId: null,
    };
  }
  return { mode: null, skill: cardSkill, focusGoalId: null, sourceLessonErrorId: null };
}

export interface AiCardSessionCandidate {
  skill: Skill;
  mode: PracticeMode;
  status: PracticeSessionStatus;
  focus_goal_id: string | null;
  source_lesson_error_id: string | null;
  created_at: Date | string;
}

const SESSION_STATUS_PRIORITY: Record<PracticeSessionStatus, number> = {
  completed: 5,
  in_progress: 4,
  ready: 3,
  queued: 2,
  failed: 1,
  expired: 0,
};

/**
 * Matches an AI Kanban card against practice sessions to derive live session progress status.
 */
export function matchAiCardSessionStatus(
  card: {
    sourceRefType: KanbanSourceRefType | null;
    sourceRefId: string | null;
    skill: Skill | null;
    createdAt: Date | string;
    mode?: PracticeMode | null | undefined;
    focusGoalId?: string | null | undefined;
    sourceLessonErrorId?: string | null | undefined;
  },
  sessions: readonly AiCardSessionCandidate[],
): PracticeSessionStatus | null {
  if (card.sourceRefType !== 'ai_recommendation') return null;

  const parsed = parseAiRecommendationRef(card.sourceRefType, card.sourceRefId, card.skill);
  const mode = card.mode ?? parsed.mode;
  const skill = card.skill ?? parsed.skill;
  const focusGoalId = card.focusGoalId ?? parsed.focusGoalId;
  const sourceLessonErrorId = card.sourceLessonErrorId ?? parsed.sourceLessonErrorId;
  if (!mode) return null;

  const cardTime = new Date(card.createdAt).getTime();

  const matched = sessions.filter((session) => {
    if (session.mode !== mode) return false;
    if (mode === 'goal_rehearsal') {
      return Boolean(
        focusGoalId && skill && session.focus_goal_id === focusGoalId && session.skill === skill,
      );
    }
    if (mode === 'error_drill') {
      return Boolean(sourceLessonErrorId && session.source_lesson_error_id === sourceLessonErrorId);
    }
    const sessionTime = new Date(session.created_at).getTime();
    return Boolean(skill && session.skill === skill && sessionTime >= cardTime);
  });

  if (matched.length === 0) return null;

  matched.sort((a, b) => {
    const rankDiff = SESSION_STATUS_PRIORITY[b.status] - SESSION_STATUS_PRIORITY[a.status];
    if (rankDiff !== 0) return rankDiff;
    return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
  });

  return matched[0]?.status ?? null;
}

/**
 * Builds the deterministic FSRS daily source_ref_id in Asia/Ho_Chi_Minh timezone.
 */
export function buildFsrsSourceRefId(now: Date): string {
  return `fsrs-due:${vietnamDate(now)}`;
}

/**
 * Builds the deep-link CTA route for a Kanban card based on its origin and metadata.
 */
export function buildKanbanCtaPath(input: {
  enrollmentId: string;
  origin: KanbanOrigin;
  sourceRefType: KanbanSourceRefType | null;
  sourceRefId: string | null;
  skill: Skill | null;
  title: string;
  linkedPlanItemId?: string | null | undefined;
  mode?: PracticeMode | null | undefined;
  focusGoalId?: string | null | undefined;
  sourceLessonErrorId?: string | null | undefined;
}): string | null {
  const encodedEnrollment = encodeURIComponent(input.enrollmentId);

  if (input.origin === 'roadmap') {
    const itemId = input.sourceRefId ?? input.linkedPlanItemId;
    if (!itemId) return `/student/tu-luyen?ho-so=${encodedEnrollment}`;
    const skillPart = input.skill ? `&ky-nang=${encodeURIComponent(input.skill)}` : '';
    return `/student/tu-luyen?ho-so=${encodedEnrollment}&muc-tieu=${encodeURIComponent(itemId)}${skillPart}`;
  }

  if (input.origin === 'teacher') {
    if (!input.sourceRefId) return null;
    return `/student/bai-tap/${encodeURIComponent(input.sourceRefId)}?ho-so=${encodedEnrollment}`;
  }

  if (input.origin === 'ai') {
    if (input.sourceRefType === 'fsrs_due') {
      return `/student/tu-luyen?ho-so=${encodedEnrollment}&on-the=1`;
    }
    const parsed = parseAiRecommendationRef(input.sourceRefType, input.sourceRefId, input.skill);
    const mode = input.mode ?? parsed.mode;
    const skill = input.skill ?? parsed.skill;
    const focusGoalId = input.focusGoalId ?? parsed.focusGoalId;
    const sourceLessonErrorId = input.sourceLessonErrorId ?? parsed.sourceLessonErrorId;

    if (mode === 'error_drill' && sourceLessonErrorId) {
      const skillPart = skill ? `&ky-nang=${encodeURIComponent(skill)}` : '';
      return `/student/tu-luyen?ho-so=${encodedEnrollment}&loi=${encodeURIComponent(sourceLessonErrorId)}${skillPart}`;
    }
    if (mode === 'goal_rehearsal' && focusGoalId) {
      const skillPart = skill ? `&ky-nang=${encodeURIComponent(skill)}` : '';
      return `/student/tu-luyen?ho-so=${encodedEnrollment}&muc-tieu=${encodeURIComponent(focusGoalId)}${skillPart}`;
    }
    if (skill === 'speaking') {
      return `/student/tu-luyen?ho-so=${encodedEnrollment}&che-do=tro-chuyen&chu-de=${encodeURIComponent(input.title)}`;
    }
    const skillPart = skill ? `&ky-nang=${encodeURIComponent(skill)}` : '';
    return `/student/tu-luyen?ho-so=${encodedEnrollment}${skillPart}`;
  }

  if (input.linkedPlanItemId) {
    const skillPart = input.skill ? `&ky-nang=${encodeURIComponent(input.skill)}` : '';
    return `/student/tu-luyen?ho-so=${encodedEnrollment}&muc-tieu=${encodeURIComponent(input.linkedPlanItemId)}${skillPart}`;
  }
  if (input.skill) {
    return `/student/tu-luyen?ho-so=${encodedEnrollment}&ky-nang=${encodeURIComponent(input.skill)}`;
  }
  return null;
}

/**
 * Computes a sparse integer position between two neighbors, flagging when rebalancing is needed.
 */
export function computeSparsePosition(
  prevPos: number | null,
  nextPos: number | null,
): { position: number; needsRebalance: boolean } {
  if (prevPos === null && nextPos === null) {
    return { position: POSITION_GAP, needsRebalance: false };
  }
  if (prevPos === null && nextPos !== null) {
    if (nextPos < 2) {
      return { position: 0, needsRebalance: true };
    }
    return { position: Math.floor(nextPos / 2), needsRebalance: false };
  }
  if (prevPos !== null && nextPos === null) {
    return { position: prevPos + POSITION_GAP, needsRebalance: false };
  }
  const left = prevPos ?? 0;
  const right = nextPos ?? left;
  const gap = right - left;
  return {
    position: Math.max(0, Math.floor((left + right) / 2)),
    needsRebalance: gap < 2,
  };
}
