export const LEARNING_REVIEW_POLICY = 'learning-review-v1';
export const ATTENTION_RESOURCE_LIMIT = 5;
export const LEARNING_ATTENTION_CODES = [
  'plan_not_published',
  'assessment_baseline_missing',
  'assessment_comparison_missing',
  'evidence_stale',
  'overdue_assignments',
  'stages_overdue',
  'reviews_due',
  'awaiting_review',
  'criteria_ready',
  'skill_score_declined',
] as const;

export interface ReviewCriterion {
  id: string;
  state: 'not_observed' | 'needs_practice' | 'with_support' | 'independent';
  achieved: boolean;
  ready_for_review: boolean;
  decision_state: 'none' | 'confirmed' | 'stale';
}
export interface ResourceCount {
  count: number;
  resource_ids: string[];
}
export interface LearningAttention extends ResourceCount {
  code: (typeof LEARNING_ATTENTION_CODES)[number];
}

export function summarizeCriteria(criteria: readonly ReviewCriterion[]) {
  return {
    total: criteria.length,
    not_observed: criteria.filter((criterion) => criterion.state === 'not_observed').length,
    needs_practice: criteria.filter((criterion) => criterion.state === 'needs_practice').length,
    with_support: criteria.filter((criterion) => criterion.state === 'with_support').length,
    independent: criteria.filter((criterion) => criterion.state === 'independent').length,
    confirmed: criteria.filter((criterion) => criterion.achieved).length,
    ready_for_review: criteria.filter((criterion) => criterion.ready_for_review).length,
    stale: criteria.filter((criterion) => criterion.decision_state === 'stale').length,
  };
}

export function learningAttention(input: {
  planPublished: boolean;
  baselineAvailable: boolean;
  comparisonAvailable: boolean;
  criteria: readonly ReviewCriterion[];
  stages: readonly { item_id: string; overdue: boolean }[];
  overdueAssignments: ResourceCount;
  dueReviews: ResourceCount;
  awaitingReview: ResourceCount;
  skills: readonly { delta: number | null }[];
}): LearningAttention[] {
  const attention: LearningAttention[] = [];
  const add = (code: LearningAttention['code'], count: number, ids: readonly string[] = []) => {
    if (count > 0)
      attention.push({ code, count, resource_ids: ids.slice(0, ATTENTION_RESOURCE_LIMIT) });
  };
  const criteriaBy = (matches: (criterion: ReviewCriterion) => boolean) =>
    input.criteria.filter(matches).map((criterion) => criterion.id);
  if (!input.planPublished) add('plan_not_published', 1);
  if (!input.baselineAvailable) add('assessment_baseline_missing', 1);
  else if (!input.comparisonAvailable) add('assessment_comparison_missing', 1);
  const stale = criteriaBy((criterion) => criterion.decision_state === 'stale');
  add('evidence_stale', stale.length, stale);
  add('overdue_assignments', input.overdueAssignments.count, input.overdueAssignments.resource_ids);
  const overdueStages = input.stages.filter((stage) => stage.overdue).map((stage) => stage.item_id);
  add('stages_overdue', overdueStages.length, overdueStages);
  add('reviews_due', input.dueReviews.count, input.dueReviews.resource_ids);
  add('awaiting_review', input.awaitingReview.count, input.awaitingReview.resource_ids);
  const ready = criteriaBy((criterion) => criterion.ready_for_review);
  add('criteria_ready', ready.length, ready);
  add(
    'skill_score_declined',
    input.baselineAvailable && input.comparisonAvailable
      ? input.skills.filter((skill) => skill.delta !== null && skill.delta < 0).length
      : 0,
  );
  return attention;
}
