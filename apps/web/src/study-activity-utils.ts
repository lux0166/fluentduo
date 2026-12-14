import { ApiError, request } from './api';
import type { Output } from './api';

export type StudyActivitiesResponse = Output<'/api/v1/ai-practice/study-activities'>;
export type StudyActivityItem = StudyActivitiesResponse['items'][number];
export type StudyActivityKind = StudyActivityItem['kind'];
export type StudyActivityCountsByKind = StudyActivitiesResponse['counts_by_kind'];

export const STUDY_ACTIVITY_KIND_ORDER: readonly StudyActivityKind[] = [
  'lesson',
  'assignment',
  'ai_practice',
  'ai_conversation',
  'review_log',
  'exam',
  'pce_evaluation',
  'assessment',
  'learning_plan',
  'goal_evidence',
] as const;

export const STUDY_ACTIVITY_KIND_LABELS: Readonly<Record<StudyActivityKind, string>> = {
  lesson: 'Buổi học 1–1',
  assignment: 'Bài tập',
  ai_practice: 'Tự luyện AI',
  ai_conversation: 'Hội thoại AI',
  review_log: 'Ôn thẻ từ',
  exam: 'Bài kiểm tra',
  pce_evaluation: 'Đánh giá chặng',
  assessment: 'Đánh giá năng lực',
  learning_plan: 'Lộ trình học',
  goal_evidence: 'Minh chứng mục tiêu',
};

export const STUDY_ACTIVITY_BADGE_VARIANTS: Readonly<
  Record<StudyActivityKind, 'info' | 'success' | 'warning' | 'secondary' | 'outline'>
> = {
  lesson: 'success',
  assignment: 'info',
  ai_practice: 'info',
  ai_conversation: 'info',
  review_log: 'secondary',
  exam: 'warning',
  pce_evaluation: 'success',
  assessment: 'success',
  learning_plan: 'outline',
  goal_evidence: 'success',
};

export function createEmptyActivityCounts(): StudyActivityCountsByKind {
  return {
    lesson: 0,
    assignment: 0,
    ai_practice: 0,
    review_log: 0,
    exam: 0,
    ai_conversation: 0,
    pce_evaluation: 0,
    assessment: 0,
    learning_plan: 0,
    goal_evidence: 0,
  };
}

export function isValidStudyActivitiesResponse(raw: unknown): raw is StudyActivitiesResponse {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const candidate = raw as Partial<StudyActivitiesResponse>;
  return (
    typeof candidate.enrollment_id === 'string' &&
    typeof candidate.total_count === 'number' &&
    candidate.counts_by_kind !== null &&
    typeof candidate.counts_by_kind === 'object' &&
    Array.isArray(candidate.items)
  );
}

export async function loadStudyActivities(
  params: {
    enrollmentId: string;
    date?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
    kind?: StudyActivityKind | undefined;
    includeMilestones?: boolean | undefined;
    limit?: number | undefined;
  },
  signal?: AbortSignal,
): Promise<StudyActivitiesResponse | null> {
  const query = new URLSearchParams({ enrollment_id: params.enrollmentId });
  if (params.date) query.set('date', params.date);
  if (params.from) query.set('from', params.from);
  if (params.to) query.set('to', params.to);
  if (params.kind) query.set('kind', params.kind);
  if (params.includeMilestones) query.set('include_milestones', 'true');
  if (params.limit !== undefined) {
    query.set('limit', String(Math.max(1, Math.min(100, Math.trunc(params.limit)))));
  }
  try {
    const raw = await request<unknown>(`/ai-practice/study-activities?${query.toString()}`, {
      ...(signal && { signal }),
    });
    if (!isValidStudyActivitiesResponse(raw)) return null;
    return raw;
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof ApiError && (error.status === 404 || error.status === 403)) {
      return null;
    }
    throw error;
  }
}

export function resolveStudyActivityHref(
  item: Pick<StudyActivityItem, 'kind' | 'entity_id'>,
  enrollmentId: string,
  role: 'student' | 'teacher',
): string | null {
  const encodedEnrollment = encodeURIComponent(enrollmentId);
  const encodedEntity = encodeURIComponent(item.entity_id);
  if (role === 'student') {
    switch (item.kind) {
      case 'lesson':
        return `/student/lich-hoc/${encodedEntity}?ho-so=${encodedEnrollment}`;
      case 'assignment':
        return `/student/bai-tap/${encodedEntity}?ho-so=${encodedEnrollment}`;
      case 'ai_practice':
        return `/student/tu-luyen?ho-so=${encodedEnrollment}&phien=${encodedEntity}`;
      case 'review_log':
        return `/student/on-tap?ho-so=${encodedEnrollment}`;
      case 'exam':
        return `/student/de-thi/lam-bai/${encodedEntity}`;
      case 'ai_conversation':
        return `/student/tu-luyen?ho-so=${encodedEnrollment}&che-do=tro-chuyen`;
      case 'pce_evaluation':
        return `/student/lo-trinh?ho-so=${encodedEnrollment}`;
      case 'assessment':
        return `/student/nang-luc?ho-so=${encodedEnrollment}&danh-gia=${encodedEntity}`;
      case 'learning_plan':
        return `/student/lo-trinh?ho-so=${encodedEnrollment}&lo-trinh=${encodedEntity}`;
      case 'goal_evidence':
        return `/student/lo-trinh?ho-so=${encodedEnrollment}`;
    }
  }
  switch (item.kind) {
    case 'lesson':
      return `/teacher/buoi-hoc/${encodedEntity}`;
    case 'assignment':
      return `/teacher/hoc-vien/bai-tap/${encodedEntity}?ho-so=${encodedEnrollment}`;
    case 'exam':
      return '/teacher/de-thi';
    case 'assessment':
      return `/teacher/danh-gia?ho-so=${encodedEnrollment}&danh-gia=${encodedEntity}`;
    case 'learning_plan':
    case 'goal_evidence':
    case 'pce_evaluation':
      return `/teacher/hoc-vien?ho-so=${encodedEnrollment}`;
    case 'ai_practice':
    case 'ai_conversation':
    case 'review_log':
      return null;
  }
}

export function filterStudyActivitiesByKind(
  items: readonly StudyActivityItem[],
  kind: StudyActivityKind | 'all',
): StudyActivityItem[] {
  if (kind === 'all') return [...items];
  return items.filter((item) => item.kind === kind);
}
