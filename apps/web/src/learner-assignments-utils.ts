import type { Assignment } from './api';
import type { Skill } from './assessment-data';
import { dateKey, shiftDay, timeLabel } from './dates';

export type AssignmentStatusFilter = 'all' | 'todo' | 'revision' | 'submitted' | 'reviewed';
export type AssignmentBucket = 'overdue' | 'revision' | 'todo' | 'submitted' | 'reviewed';

export interface AssignmentSummary {
  total: number;
  pending: number;
  overdue: number;
  revision: number;
  submitted: number;
  reviewed: number;
}

const BUCKET_PRIORITY: Record<AssignmentBucket, number> = {
  overdue: 0,
  revision: 1,
  todo: 2,
  submitted: 3,
  reviewed: 4,
};

export function classifyAssignmentBucket(
  assignment: Pick<Assignment, 'submission_state' | 'action_due_at'>,
  nowMs = Date.now(),
): AssignmentBucket {
  const state = assignment.submission_state;
  if (state === 'reviewed') return 'reviewed';
  if (state === 'submitted') return 'submitted';
  if (state === 'revision_expired') return 'overdue';

  const dueMs = Date.parse(assignment.action_due_at);
  if (Number.isFinite(dueMs) && dueMs <= nowMs) {
    return 'overdue';
  }
  if (state === 'revision_requested') return 'revision';
  return 'todo';
}

export function summarizeAssignments(
  assignments: readonly Assignment[],
  nowMs = Date.now(),
): AssignmentSummary {
  let overdue = 0;
  let revision = 0;
  let todo = 0;
  let submitted = 0;
  let reviewed = 0;

  for (const item of assignments) {
    const bucket = classifyAssignmentBucket(item, nowMs);
    if (bucket === 'overdue') overdue += 1;
    else if (bucket === 'revision') revision += 1;
    else if (bucket === 'todo') todo += 1;
    else if (bucket === 'submitted') submitted += 1;
    else reviewed += 1;
  }

  return {
    total: assignments.length,
    pending: overdue + revision + todo,
    overdue,
    revision,
    submitted,
    reviewed,
  };
}

export function filterAndSortAssignments(
  assignments: readonly Assignment[],
  statusFilter: AssignmentStatusFilter,
  skillFilter: Skill | '' = '',
  nowMs = Date.now(),
): Assignment[] {
  const filtered = assignments.filter((item) => {
    if (skillFilter && item.focus_skill !== skillFilter) {
      return false;
    }
    if (statusFilter === 'all') return true;
    const bucket = classifyAssignmentBucket(item, nowMs);
    if (statusFilter === 'todo') {
      return bucket === 'todo' || bucket === 'overdue' || bucket === 'revision';
    }
    if (statusFilter === 'revision') {
      return bucket === 'revision' || item.submission_state === 'revision_expired';
    }
    if (statusFilter === 'submitted') {
      return bucket === 'submitted';
    }
    return bucket === 'reviewed';
  });

  return [...filtered].sort((a, b) => {
    const bucketA = classifyAssignmentBucket(a, nowMs);
    const bucketB = classifyAssignmentBucket(b, nowMs);
    const priorityDelta = BUCKET_PRIORITY[bucketA] - BUCKET_PRIORITY[bucketB];
    if (priorityDelta !== 0) return priorityDelta;

    const dueA = Date.parse(a.action_due_at);
    const dueB = Date.parse(b.action_due_at);
    const safeA = Number.isFinite(dueA) ? dueA : 0;
    const safeB = Number.isFinite(dueB) ? dueB : 0;

    if (bucketA === 'submitted' || bucketA === 'reviewed') {
      if (safeB !== safeA) return safeB - safeA;
    } else if (safeA !== safeB) {
      return safeA - safeB;
    }
    return a.id.localeCompare(b.id);
  });
}

export function formatAssignmentDueCue(
  assignment: Pick<Assignment, 'submission_state' | 'action_due_at'>,
  nowMs = Date.now(),
): { text: string; tone: 'danger' | 'warning' | 'neutral' | 'success' } {
  const bucket = classifyAssignmentBucket(assignment, nowMs);
  if (bucket === 'reviewed') {
    return { text: 'Đã có điểm', tone: 'success' };
  }
  if (bucket === 'submitted') {
    return { text: 'Đang chờ chấm', tone: 'neutral' };
  }

  const todayKey = dateKey(new Date(nowMs));
  const dueKey = dateKey(assignment.action_due_at);
  const dueDayMs = Date.parse(`${dueKey}T00:00:00Z`);
  const todayDayMs = Date.parse(`${todayKey}T00:00:00Z`);
  const dayDiff = Math.round((dueDayMs - todayDayMs) / 86_400_000);

  if (bucket === 'overdue') {
    const overdueDays = Math.max(1, -dayDiff);
    return {
      text: dayDiff < 0 ? `Quá hạn ${overdueDays} ngày` : 'Đã quá hạn',
      tone: 'danger',
    };
  }
  if (dueKey === todayKey) {
    return { text: `Hôm nay · ${timeLabel(assignment.action_due_at)}`, tone: 'warning' };
  }
  if (dueKey === shiftDay(todayKey, 1)) {
    return { text: `Ngày mai · ${timeLabel(assignment.action_due_at)}`, tone: 'warning' };
  }
  if (dayDiff > 1 && dayDiff <= 3) {
    return { text: `Còn ${dayDiff} ngày`, tone: 'warning' };
  }
  return { text: `Còn ${dayDiff} ngày`, tone: 'neutral' };
}
