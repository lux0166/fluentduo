export const REVIEW_POLICY_VERSION = 'review-v1';
export const REVIEW_INTERVAL_DAYS = [1, 3, 7, 14] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
export function nextReview(
  now: Date,
  previousStage: number,
  hasPreviousAttempt: boolean,
  correct: boolean,
  previousDue?: Date,
) {
  // Free practice before the due time must not push the scheduled review away.
  if (correct && hasPreviousAttempt && previousDue && previousDue.getTime() > now.getTime())
    return { stage: previousStage, next_due_at: new Date(previousDue) };
  const stage =
    correct && hasPreviousAttempt
      ? Math.min(previousStage + 1, REVIEW_INTERVAL_DAYS.length - 1)
      : 0;
  const days = REVIEW_INTERVAL_DAYS[stage];
  if (days === undefined) throw new Error('Invalid review stage');
  return { stage, next_due_at: new Date(now.getTime() + days * DAY_MS) };
}
export interface DuePracticeItem {
  item_id: string;
  title: string;
  estimated_minutes: number;
  next_due_at: Date | string;
}
export interface GoalAssignment {
  assignment_id: string;
  title: string;
  estimated_minutes: number;
  due_at: Date | string;
}
export function selectToday(
  items: readonly DuePracticeItem[],
  budgetMinutes: number,
  assignments: readonly GoalAssignment[] = [],
) {
  let used = 0;
  const selected: (DuePracticeItem & { reason_code: 'review_due' })[] = [];
  const ordered = [...items].sort(
    (a, b) =>
      new Date(a.next_due_at).getTime() - new Date(b.next_due_at).getTime() ||
      a.item_id.localeCompare(b.item_id),
  );
  for (const item of ordered)
    if (used + item.estimated_minutes <= budgetMinutes) {
      selected.push({ ...item, reason_code: 'review_due' });
      used += item.estimated_minutes;
    }
  const selectedAssignments: (GoalAssignment & { reason_code: 'assigned_goal_task' })[] = [];
  const orderedAssignments = [...assignments].sort(
    (a, b) =>
      new Date(a.due_at).getTime() - new Date(b.due_at).getTime() ||
      a.assignment_id.localeCompare(b.assignment_id),
  );
  for (const assignment of orderedAssignments)
    if (used + assignment.estimated_minutes <= budgetMinutes) {
      selectedAssignments.push({ ...assignment, reason_code: 'assigned_goal_task' });
      used += assignment.estimated_minutes;
    }
  const candidateCount = items.length + assignments.length;
  const selectedCount = selected.length + selectedAssignments.length;
  return {
    items: selected,
    assignments: selectedAssignments,
    budget_minutes: budgetMinutes,
    used_minutes: used,
    deferred_count: candidateCount - selectedCount,
    reason_code:
      candidateCount === 0
        ? ('no_due_items' as const)
        : selectedCount === 0
          ? ('budget_too_small' as const)
          : null,
  };
}
