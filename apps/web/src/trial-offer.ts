import {
  recommendCoursesForPlacement,
  type PlacementCefrLevel,
  type RecommendableCourse,
} from './curriculum-recommendation';
import { dateKeyInTimezone, getUserTimezone, midnightInTimezone, VIETNAM_TIMEZONE } from './dates';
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
  verifiedFocus?: 'reading' | 'speaking';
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
  upcoming_slots_count?: number | null | undefined;
  next_slot_at?: string | null | undefined;
}

export interface RankedTeacher<T extends RankableTeacher> {
  teacher: T;
  matched: boolean;
  reason?: string;
  booked?: boolean;
}

export interface DaySlotGroup<T extends { starts_at: string }> {
  dayKey: string;
  slots: T[];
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
  const first =
    framework?.status === 'active'
      ? extractFrameworkRoadmap(framework)?.module_outlines?.find((m) => m.module_index === 1)
      : undefined;
  const focus = first?.focus_skills?.[0];
  if (
    (focus === 'reading' || focus === 'speaking') &&
    first?.topics?.some((t) =>
      [
        'read-changes',
        'recheck-reading',
        'confirm-aloud',
        'conditional-schedule',
        'recheck-speaking',
      ].includes(t),
    )
  ) {
    return { level, goal, verifiedFocus: focus };
  }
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

export function rankTeachersByFocus<T extends RankableTeacher>(
  teachers: readonly T[],
  target: TrialTrackId,
  criteria: { skill: 'reading' | 'speaking'; bookedTeacherId?: string },
): RankedTeacher<T>[] {
  const speaking = criteria.skill === 'speaking';
  const specialty = speaking
    ? /\b(speaking|conversation|pronunciation)\b|giao tiếp|kỹ năng nói/iu
    : /\breading\b|đọc hiểu/iu;
  return teachers
    .map((teacher) => {
      const available = (teacher.upcoming_slots_count ?? 0) > 0;
      const matched = available && specialty.test(teacher.specialties ?? '');
      const goal = GOAL_MATCH_KEYWORDS[target].some((keyword) =>
        (teacher.specialties ?? '').toLowerCase().includes(keyword),
      );
      return {
        teacher,
        matched,
        booked:
          !!criteria.bookedTeacherId && 'id' in teacher && teacher.id === criteria.bookedTeacherId,
        reason: !available
          ? 'Chưa có lịch trống được xác nhận.'
          : !matched
            ? 'Cần tư vấn thêm về chuyên môn.'
            : 'Có lịch trống và chuyên môn ' +
              (speaking ? 'Nói' : 'Đọc hiểu') +
              (goal ? ' phù hợp mục tiêu.' : '.'),
        rank: available ? (matched ? (goal ? 3 : 2) : 1) : 0,
      };
    })
    .sort((a, b) => b.rank - a.rank)
    .map(({ teacher, matched, reason, booked }) => ({ teacher, matched, reason, booked }));
}
export function rankTeachersForPlacement<T extends RankableTeacher>(
  teachers: readonly T[],
  placement: PlacementTarget,
  criteria?: { skill: 'reading' | 'speaking'; bookedTeacherId?: string },
): RankedTeacher<T>[] {
  criteria ??= placement.verifiedFocus ? { skill: placement.verifiedFocus } : undefined;
  if (criteria) return rankTeachersByFocus(teachers, placement.goal, criteria);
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
    const aHas =
      typeof a.teacher.upcoming_slots_count === 'number'
        ? a.teacher.upcoming_slots_count > 0
        : null;
    const bHas =
      typeof b.teacher.upcoming_slots_count === 'number'
        ? b.teacher.upcoming_slots_count > 0
        : null;
    if (aHas !== null && bHas !== null && aHas !== bHas) {
      return aHas ? -1 : 1;
    }
    if (b.score !== a.score) return b.score - a.score;
    const aNext = a.teacher.next_slot_at ? Date.parse(a.teacher.next_slot_at) : Number.NaN;
    const bNext = b.teacher.next_slot_at ? Date.parse(b.teacher.next_slot_at) : Number.NaN;
    if (Number.isFinite(aNext) && Number.isFinite(bNext) && aNext !== bNext) {
      return aNext - bNext;
    }
    return a.index - b.index;
  });

  return scored.map(({ teacher, score }) => ({
    teacher,
    matched: score > 0,
  }));
}

export function resolvePreferredTeacherId<T extends RankableTeacher & { id: string }>(
  ranked: readonly RankedTeacher<T>[],
  currentId: string,
): string {
  const booked = ranked.find((item) => item.booked);
  if (booked) return booked.teacher.id;
  if (currentId && ranked.some((entry) => entry.teacher.id === currentId)) {
    const current = ranked.find((entry) => entry.teacher.id === currentId);
    if (
      current &&
      (typeof current.teacher.upcoming_slots_count !== 'number' ||
        current.teacher.upcoming_slots_count > 0)
    ) {
      return currentId;
    }
  }
  const firstBookable = ranked.find(
    (entry) =>
      typeof entry.teacher.upcoming_slots_count === 'number' &&
      entry.teacher.upcoming_slots_count > 0,
  );
  if (firstBookable) return firstBookable.teacher.id;
  if (ranked.some((entry) => entry.reason)) return '';
  return ranked[0]?.teacher.id ?? '';
}

export function groupSlotsByDay<T extends { starts_at: string }>(
  slots: readonly T[],
  tz: string = getUserTimezone(),
  maxDays = 7,
): DaySlotGroup<T>[] {
  if (!Array.isArray(slots) || slots.length === 0) return [];
  const sorted = [...slots].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
  const groups = new Map<string, T[]>();
  for (const slot of sorted) {
    const key = dateKeyInTimezone(slot.starts_at, tz);
    const list = groups.get(key);
    if (list) {
      list.push(slot);
    } else if (groups.size < maxDays) {
      groups.set(key, [slot]);
    }
  }
  return [...groups.entries()].map(([dayKey, items]) => ({ dayKey, slots: items }));
}

export function formatCompactTrialDay(dayKey: string, tz: string = VIETNAM_TIMEZONE): string {
  try {
    const formatted = new Intl.DateTimeFormat('vi-VN', {
      weekday: 'short',
      day: '2-digit',
      month: '2-digit',
      timeZone: tz,
    }).format(new Date(midnightInTimezone(dayKey, tz)));
    return formatted.replace(/^Th(?:ứ)?\s+/i, 'T');
  } catch {
    return dayKey;
  }
}

export function formatTeacherSlotAvailability(slotCount: number): string {
  if (!Number.isFinite(slotCount) || slotCount <= 0) return 'Hết lịch';
  if (slotCount > 99) return '99+ giờ trống';
  return `${Math.trunc(slotCount)} giờ trống`;
}

export function resolveJourneyRoadmapSubtitle(
  currentModule: { moduleIndex: number; title: string } | null | undefined,
  reservedCredits: number,
): string {
  if (currentModule) {
    return `Chặng ${currentModule.moduleIndex} · ${stripModulePrefix(currentModule.title)}`;
  }
  if (reservedCredits > 0) {
    return 'Đã đặt buổi học, giáo viên sẽ xác nhận trình độ và mở bài chặng 1 sau buổi này.';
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
    kpiSubtitle: approvedCount > 0 ? `Lộ trình ${cefrBadge}` : `Đề xuất ${cefrBadge} · Chờ duyệt`,
    coachSummary: `Đầu vào sơ bộ ${framework.entry_cefr} → mục tiêu ${framework.target_cefr}. Điểm năng lực chính thức sẽ cập nhật sau buổi học thử 1–1.`,
  };
}
