import type { TrialTrackId } from './trial-lesson-data';

export type PlacementCefrLevel = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export interface SyllabusModuleInput {
  title: string;
  description?: string | null | undefined;
  lessons_count?: number | null | undefined;
}

export interface RecommendableCourse {
  id: string;
  code: string;
  title: string;
  description?: string | null | undefined;
  cefr_from?: string | null | undefined;
  cefr_to?: string | null | undefined;
  package_units: number;
  lesson_duration_minutes?: number | undefined;
  price_vnd: number;
  is_trial_eligible: boolean;
  syllabus_json?: readonly SyllabusModuleInput[] | undefined;
}

export interface CurriculumRecommendation {
  courseId: string;
  level: PlacementCefrLevel;
  matchReason: string;
  startingModuleIndex: number;
  startingModuleTitle: string;
  startingLessonNumber: number;
  totalSyllabusLessons: number;
  score: number;
}

const CEFR_ORDER: Readonly<Record<string, number>> = {
  'Pre-A1': 0,
  A1: 1,
  A2: 2,
  B1: 3,
  B2: 4,
  C1: 5,
  C2: 6,
};

const TRACK_KEYWORDS: Readonly<Record<TrialTrackId, RegExp>> = {
  career: /công việc|phỏng vấn|doanh nghiệp|business|career|work|office|presentation/i,
  communication: /giao tiếp|hằng ngày|phát âm|speaking|communication|conversation|daily/i,
  exam: /ielts|toeic|luyện thi|học thuật|chứng chỉ|exam|academic/i,
};

export function isPlacementCefrLevel(value: unknown): value is PlacementCefrLevel {
  return (
    value === 'A1' ||
    value === 'A2' ||
    value === 'B1' ||
    value === 'B2' ||
    value === 'C1' ||
    value === 'C2'
  );
}

export function computeStartingLesson(
  syllabus: readonly SyllabusModuleInput[] | undefined,
  cefrFrom: string | null | undefined,
  learnerLevel: PlacementCefrLevel,
): {
  startingModuleIndex: number;
  startingModuleTitle: string;
  startingLessonNumber: number;
  totalSyllabusLessons: number;
} {
  if (!syllabus || syllabus.length === 0) {
    return {
      startingModuleIndex: 0,
      startingModuleTitle: 'Chặng 1 · Làm quen lộ trình',
      startingLessonNumber: 1,
      totalSyllabusLessons: 0,
    };
  }

  let totalSyllabusLessons = 0;
  const moduleStarts: number[] = [];
  for (const mod of syllabus) {
    moduleStarts.push(totalSyllabusLessons + 1);
    const count =
      typeof mod.lessons_count === 'number' && mod.lessons_count > 0 ? mod.lessons_count : 4;
    totalSyllabusLessons += count;
  }

  const courseStartRank = cefrFrom && cefrFrom in CEFR_ORDER ? (CEFR_ORDER[cefrFrom] ?? 1) : 1;
  const learnerRank = CEFR_ORDER[learnerLevel] ?? 1;
  const levelDelta = Math.max(0, learnerRank - courseStartRank);
  const startingModuleIndex = syllabus.length > 1 ? Math.min(levelDelta, syllabus.length - 1) : 0;
  const selectedModule = syllabus[startingModuleIndex];

  return {
    startingModuleIndex,
    startingModuleTitle: selectedModule?.title ?? 'Chặng 1 · Làm quen lộ trình',
    startingLessonNumber: moduleStarts[startingModuleIndex] ?? 1,
    totalSyllabusLessons,
  };
}

export function matchesTrialTrack(
  course: Pick<RecommendableCourse, 'title' | 'description' | 'code'>,
  trackId: TrialTrackId,
): boolean {
  const text = `${course.title} ${course.description ?? ''} ${course.code}`;
  return TRACK_KEYWORDS[trackId].test(text);
}

export function isCourseCompatibleWithCefr(
  course: Pick<RecommendableCourse, 'cefr_from' | 'cefr_to'>,
  level: PlacementCefrLevel,
): boolean {
  if (!course.cefr_from && !course.cefr_to) return true;
  const learnerRank = CEFR_ORDER[level] ?? 1;
  const fromRank = course.cefr_from ? (CEFR_ORDER[course.cefr_from] ?? 1) : 1;
  const toRank = course.cefr_to ? (CEFR_ORDER[course.cefr_to] ?? 5) : 5;
  return learnerRank >= fromRank - 1 && learnerRank <= toRank + 1;
}

export function filterAndRankTrialCourses<T extends RecommendableCourse>(
  courses: readonly T[],
  filters: {
    goalFilter: '' | TrialTrackId;
    cefrFilter: '' | PlacementCefrLevel;
  },
): Array<{ course: T; matchReason: string | null }> {
  const goalFiltered = filters.goalFilter
    ? courses.filter((course) => matchesTrialTrack(course, filters.goalFilter as TrialTrackId))
    : [...courses];

  if (!filters.cefrFilter) {
    return goalFiltered.map((course) => ({
      course,
      matchReason: filters.goalFilter ? 'Đúng mục tiêu đã chọn' : null,
    }));
  }

  const cefrFiltered = goalFiltered.filter((course) =>
    isCourseCompatibleWithCefr(course, filters.cefrFilter as PlacementCefrLevel),
  );
  const recommendations = recommendCoursesForPlacement(
    cefrFiltered,
    filters.cefrFilter,
    filters.goalFilter || null,
  );
  const byId = new Map(cefrFiltered.map((course) => [course.id, course]));
  return recommendations
    .map((rec) => {
      const course = byId.get(rec.courseId);
      return course ? { course, matchReason: rec.matchReason } : null;
    })
    .filter((entry): entry is { course: T; matchReason: string } => entry !== null);
}

export function recommendCoursesForPlacement(
  courses: readonly RecommendableCourse[],
  level: PlacementCefrLevel,
  trackId?: TrialTrackId | null,
  options?: { includeTrialBonus?: boolean },
): CurriculumRecommendation[] {
  const learnerRank = CEFR_ORDER[level] ?? 1;
  const includeTrialBonus = options?.includeTrialBonus ?? true;

  return courses
    .map((course) => {
      const fromRank = course.cefr_from ? (CEFR_ORDER[course.cefr_from] ?? 1) : 1;
      const toRank = course.cefr_to ? (CEFR_ORDER[course.cefr_to] ?? 5) : 5;
      const inRange = learnerRank >= fromRank && learnerRank <= toRank;
      const nearRange = learnerRank >= fromRank - 1 && learnerRank <= toRank + 1;
      const matchesGoal = Boolean(trackId && matchesTrialTrack(course, trackId));

      let score = 0;
      const reasons: string[] = [];

      if (inRange) {
        score += 60;
        reasons.push(
          course.cefr_from || course.cefr_to
            ? `Khớp trình độ ${level} (${course.cefr_from ?? 'Pre-A1'}–${course.cefr_to ?? 'C2'})`
            : `Phù hợp trình độ ${level}`,
        );
      } else if (nearRange) {
        score += 20;
        reasons.push(`Gần với trình độ ${level}`);
      } else {
        reasons.push('Khóa nền tảng / mở rộng');
      }

      if (matchesGoal) {
        score += 35;
        reasons.push('đúng mục tiêu đã chọn');
      }

      if (includeTrialBonus && course.is_trial_eligible) {
        score += 15;
        reasons.push('có 1 buổi học thử 1-1 miễn phí');
      }

      const start = computeStartingLesson(course.syllabus_json, course.cefr_from, level);

      return {
        courseId: course.id,
        level,
        matchReason: reasons.join(' · '),
        startingModuleIndex: start.startingModuleIndex,
        startingModuleTitle: start.startingModuleTitle,
        startingLessonNumber: start.startingLessonNumber,
        totalSyllabusLessons: start.totalSyllabusLessons,
        score,
      };
    })
    .sort((a, b) => b.score - a.score);
}
