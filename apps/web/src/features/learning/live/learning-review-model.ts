import type { paths } from '@fluentduo/contracts';
import { boolean, list, number, record, string } from '@/lib/http/response';

type Skill =
  paths['/api/v1/enrollments/{id}/progress']['get']['responses'][200]['content']['application/json']['skills'][number]['skill'];
const ATTENTION_CODES = [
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
export type AttentionCode = (typeof ATTENTION_CODES)[number];
export const reviewSkillLabels: Record<Skill, string> = {
  listening: 'Nghe',
  speaking: 'Nói',
  reading: 'Đọc',
  writing: 'Viết',
};
function member<T extends string>(input: unknown, values: readonly T[]): T {
  const value = string(input);
  for (const candidate of values) if (value === candidate) return candidate;
  throw new Error('Trạng thái rà soát học tập không hợp lệ.');
}
function count(input: unknown) {
  const value = number(input);
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error('Số liệu rà soát học tập không hợp lệ.');
  return value;
}
function uuid(input: unknown) {
  const value = string(input);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value))
    throw new Error('Mã dữ liệu học tập không hợp lệ.');
  return value;
}
function instant(input: unknown) {
  const value = string(input);
  if (
    !/^\d{4}-\d{2}-\d{2}T.+(?:Z|[+-]\d{2}:\d{2})$/.test(value) ||
    !Number.isFinite(Date.parse(value))
  )
    throw new Error('Thời điểm rà soát không hợp lệ.');
  return value;
}
function measurement(input: unknown) {
  if (input === null) return null;
  const row = record(input);
  return { id: uuid(row['id']), at: instant(row['assessed_at']) };
}
function score(input: unknown) {
  if (input === null) return null;
  const value = number(input);
  if (value < 0 || value > 100) throw new Error('Điểm kỹ năng không hợp lệ.');
  return value;
}
export function parseLearningReview(input: unknown, expectedEnrollmentId: string) {
  const row = record(input);
  const enrollmentId = uuid(row['enrollment_id']);
  if (enrollmentId !== expectedEnrollmentId)
    throw new Error('Phiếu rà soát không thuộc đăng ký học đang xem.');
  if (row['policy_version'] !== 'learning-review-v1')
    throw new Error('Phiên bản phiếu rà soát chưa được hỗ trợ.');
  const rawPlan = row['plan'] === null ? null : record(row['plan']);
  const plan = rawPlan
    ? {
        id: uuid(rawPlan['id']),
        goal: string(rawPlan['goal']),
        revision: count(rawPlan['revision']),
        version: count(rawPlan['version']),
      }
    : null;
  if (plan && (plan.revision < 1 || plan.version < 1))
    throw new Error('Phiên bản lộ trình không hợp lệ.');
  const progress = record(row['progress']);
  if (uuid(progress['enrollment_id']) !== enrollmentId)
    throw new Error('Nguồn điểm không thuộc đăng ký học đang xem.');
  const rubric = string(progress['rubric_version']);
  const baseline = measurement(progress['baseline']),
    latest = measurement(progress['latest']);
  const comparable = boolean(progress['comparison_available']);
  const skills = list(progress['skills']).map((input) => {
    const value = record(input);
    const delta = value['delta'] === null ? null : number(value['delta']);
    if (delta !== null && (delta < -100 || delta > 100))
      throw new Error('Chênh lệch điểm không hợp lệ.');
    return {
      skill: member(value['skill'], ['listening', 'speaking', 'reading', 'writing'] as const),
      baseline: score(value['baseline']),
      latest: score(value['latest']),
      delta,
    };
  });
  if (skills.length !== 4 || new Set(skills.map((s) => s.skill)).size !== 4)
    throw new Error('Thiếu dữ liệu bốn kỹ năng.');
  const criteria = record(row['criteria_summary']);
  const criteriaSummary = {
    total: count(criteria['total']),
    notObserved: count(criteria['not_observed']),
    needsPractice: count(criteria['needs_practice']),
    withSupport: count(criteria['with_support']),
    independent: count(criteria['independent']),
    confirmed: count(criteria['confirmed']),
    ready: count(criteria['ready_for_review']),
    stale: count(criteria['stale']),
  };
  const workload = record(row['workload']);
  const attention = list(row['attention']).map((input) => {
    const value = record(input),
      resourceIds = list(value['resource_ids']).map(uuid),
      total = count(value['count']);
    if (total === 0 || resourceIds.length > 5 || resourceIds.length > total)
      throw new Error('Nguồn việc cần theo dõi không hợp lệ.');
    return { code: member(value['code'], ATTENTION_CODES), count: total, resourceIds };
  });
  if (new Set(attention.map((a) => a.code)).size !== attention.length)
    throw new Error('Việc cần theo dõi bị lặp.');
  return {
    enrollmentId,
    asOf: instant(row['as_of']),
    plan,
    criteria: criteriaSummary,
    workload: {
      overdue: count(workload['overdue_assignments']),
      awaitingReview: count(workload['awaiting_review']),
      reviewsDue: count(workload['due_reviews']),
    },
    attention,
    rubric,
    baseline,
    latest,
    comparable,
    declinedSkills: comparable
      ? skills.filter(
          (s) => s.baseline !== null && s.latest !== null && s.delta !== null && s.delta < 0,
        )
      : [],
  };
}
export type LearningReview = ReturnType<typeof parseLearningReview>;
export const reviewDateTime = (value: string) =>
  new Intl.DateTimeFormat('vi-VN', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Ho_Chi_Minh',
  }).format(new Date(value));
