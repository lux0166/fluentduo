import {
  recommendCoursesForPlacement,
  type PlacementCefrLevel,
  type RecommendableCourse,
} from './curriculum-recommendation';
import {
  extractFrameworkProfile,
  extractFrameworkRoadmap,
  mapCefrToPlacementLevel,
  mapGoalToTrialTrack,
  stripModulePrefix,
  type PceRoadmapResponse,
} from './pce/pce-data';
import type { TrialTrackId } from './trial-lesson-data';

export interface PlacementTarget {
  level: PlacementCefrLevel;
  goal: TrialTrackId;
}

export interface TrialOfferCourse extends RecommendableCourse {
  already_enrolled: boolean;
  active_enrollment_id?: string | null | undefined;
}

export interface TrialOfferResult<T extends TrialOfferCourse> {
  course: T;
  units: number;
}

export interface CreditTotalsSnapshot {
  available: number;
  reserved: number;
  consumed: number;
}

export type TrialJourneyStepId = 'placement' | 'claim' | 'book' | 'learn' | 'continue';

export interface TrialJourneyState {
  current: TrialJourneyStepId;
  consumed: number;
  units: number;
}

export interface RankableTeacher {
  bio?: string | null | undefined;
  headline?: string | null | undefined;
  specialties?: string | null | undefined;
}

export interface RankedTeacher<T extends RankableTeacher> {
  teacher: T;
  matched: boolean;
}

export const GOAL_MATCH_KEYWORDS: Readonly<Record<TrialTrackId, readonly string[]>> = {
  career: ['business', 'công việc', 'phỏng vấn', 'interview', 'office'],
  communication: ['giao tiếp', 'communication', 'conversation', 'hằng ngày', 'speaking'],
  exam: ['ielts', 'toeic', 'luyện thi', 'exam', 'học thuật', 'academic'],
};

/**
 * Matches backend `complimentaryTrialUnitsForCourse`:
 * Every student gets strictly 1 complimentary 1-on-1 free trial session (0 VND).
 */
export function complimentaryTrialUnits(course?: {
  price_vnd: number;
  package_units: number;
}): number {
  const configured = course && Number.isFinite(course.package_units) ? course.package_units : 1;
  return Math.max(1, Math.min(1, Math.trunc(configured)));
}

export function placementFromRoadmap(
  roadmap: PceRoadmapResponse | null | undefined,
): PlacementTarget {
  const framework = roadmap?.framework ?? null;
  const level = mapCefrToPlacementLevel(framework?.entry_cefr) ?? 'A2';
  const goal =
    mapGoalToTrialTrack(extractFrameworkProfile(framework)?.goal_synthesis?.primary_goal) ??
    'career';
  return { level, goal };
}

export function resolveTrialOffer<T extends TrialOfferCourse>(
  catalog: { items: readonly T[]; trial_used: boolean },
  level: PlacementCefrLevel,
  goal: TrialTrackId,
): TrialOfferResult<T> | null {
  if (catalog.trial_used) return null;

  const indexedCandidates = catalog.items
    .map((course, index) => ({ course, index }))
    .filter(({ course }) => course.is_trial_eligible && !course.already_enrolled);

  if (indexedCandidates.length === 0) return null;

  const recommendations = recommendCoursesForPlacement(catalog.items, level, goal);
  const scoreMap = new Map(recommendations.map((rec) => [rec.courseId, rec.score]));

  indexedCandidates.sort((a, b) => {
    const aFree = a.course.price_vnd === 0 ? 1 : 0;
    const bFree = b.course.price_vnd === 0 ? 1 : 0;
    if (bFree !== aFree) return bFree - aFree;

    const scoreA = scoreMap.get(a.course.id) ?? 0;
    const scoreB = scoreMap.get(b.course.id) ?? 0;
    if (scoreB !== scoreA) return scoreB - scoreA;

    return a.index - b.index;
  });

  const best = indexedCandidates[0]?.course;
  if (!best) return null;
  return {
    course: best,
    units: complimentaryTrialUnits(best),
  };
}

export function resolveTrialExhausted(params: {
  isTrialEnrollment: boolean;
  totals?: CreditTotalsSnapshot | null | undefined;
}): boolean {
  if (!params.isTrialEnrollment || !params.totals) return false;
  return (
    params.totals.available === 0 && params.totals.reserved === 0 && params.totals.consumed > 0
  );
}

export function resolveTrialJourney(
  totals: CreditTotalsSnapshot,
  units: number,
): TrialJourneyState {
  const u = Math.max(1, Math.floor(units) || 1);
  const consumed = Math.min(Math.max(0, totals.consumed), u);
  const current: TrialJourneyStepId =
    totals.consumed >= u || (totals.available === 0 && totals.reserved === 0 && consumed > 0)
      ? 'continue'
      : totals.consumed > 0 || totals.reserved > 0
        ? 'learn'
        : 'book';
  return { current, consumed, units: u };
}

export function resolveTrialJourneyForEnrollment(
  trialUnits: number,
  totals: CreditTotalsSnapshot | null | undefined,
): TrialJourneyState | null {
  if (!Number.isFinite(trialUnits) || trialUnits < 1 || !totals) return null;
  const totalCredits = totals.available + totals.reserved + totals.consumed;
  if (totalCredits <= 0 || totalCredits > trialUnits) return null;
  return resolveTrialJourney(totals, trialUnits);
}

export function resolveNextPaidCourse<T extends TrialOfferCourse>(
  items: readonly T[],
  level: PlacementCefrLevel,
  goal: TrialTrackId,
): T | null {
  const indexedCandidates = items
    .map((course, index) => ({ course, index }))
    .filter(({ course }) => course.price_vnd > 0 && !course.already_enrolled);

  if (indexedCandidates.length === 0) return null;

  const recommendations = recommendCoursesForPlacement(items, level, goal);
  const scoreMap = new Map(recommendations.map((rec) => [rec.courseId, rec.score]));

  indexedCandidates.sort((a, b) => {
    const scoreA = scoreMap.get(a.course.id) ?? 0;
    const scoreB = scoreMap.get(b.course.id) ?? 0;
    if (scoreB !== scoreA) return scoreB - scoreA;
    return a.index - b.index;
  });

  return indexedCandidates[0]?.course ?? null;
}

export function rankTeachersForPlacement<T extends RankableTeacher>(
  teachers: readonly T[],
  placement: PlacementTarget,
): RankedTeacher<T>[] {
  const cefrPattern = new RegExp(`\\b${placement.level.toLowerCase()}\\b`, 'i');
  const keywords = GOAL_MATCH_KEYWORDS[placement.goal];

  const scored = teachers.map((teacher, index) => {
    const combined = `${teacher.headline ?? ''} ${teacher.specialties ?? ''} ${teacher.bio ?? ''}`;
    const lower = combined.toLowerCase();
    let score = 0;
    if (cefrPattern.test(combined)) {
      score += 2;
    }
    for (const kw of keywords) {
      if (lower.includes(kw)) {
        score += 1;
      }
    }
    return { teacher, score, index };
  });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.index - b.index;
  });

  return scored.map(({ teacher, score }) => ({
    teacher,
    matched: score > 0,
  }));
}

export function resolveJourneyRoadmapSubtitle(
  currentModule: { moduleIndex: number; title: string } | null | undefined,
  reservedCredits: number,
): string {
  if (currentModule) {
    return `Chặng ${currentModule.moduleIndex} · ${stripModulePrefix(currentModule.title)}`;
  }
  if (reservedCredits > 0) {
    return 'Đã đặt buổi học — giáo viên sẽ xác nhận trình độ và mở bài chặng 1 sau buổi này.';
  }
  return 'Giáo viên đang chuẩn bị bài chặng 1. Bạn vẫn đặt lịch được.';
}

export interface PceDashboardFallback {
  outlineCount: number;
  entryCefr: string;
  targetCefr: string;
  cefrBadge: string;
  kpiSubtitle: string;
  coachSummary: string;
}

export function resolvePceDashboardFallback(
  roadmap: PceRoadmapResponse | null | undefined,
): PceDashboardFallback | null {
  const framework =
    roadmap && typeof roadmap.framework === 'object' && roadmap.framework !== null
      ? roadmap.framework
      : null;
  if (!framework) return null;
  const plan = extractFrameworkRoadmap(framework);
  const approvedCount = Array.isArray(roadmap?.modules)
    ? roadmap.modules.filter((m) => m.status === 'approved' || m.status === 'completed').length
    : 0;
  const outlineCount = approvedCount > 0 ? approvedCount : (plan?.module_outlines?.length ?? 0);
  const cefrBadge = `${framework.entry_cefr} → ${framework.target_cefr}`;
  return {
    outlineCount,
    entryCefr: framework.entry_cefr,
    targetCefr: framework.target_cefr,
    cefrBadge,
    kpiSubtitle:
      approvedCount > 0 ? `Lộ trình ${cefrBadge}` : `Đề xuất ${cefrBadge} · Chờ GV duyệt`,
    coachSummary: `Đầu vào sơ bộ ${framework.entry_cefr} → mục tiêu ${framework.target_cefr}. Điểm năng lực chính thức sẽ cập nhật sau buổi học thử 1–1.`,
  };
}
