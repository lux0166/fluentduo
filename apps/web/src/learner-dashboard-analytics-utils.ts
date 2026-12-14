import { skillNames, type Skill } from './assessment-data';

export interface SkillMixSlice {
  skill: Skill;
  label: string;
  count: number;
  percent: number;
}

export interface SankeyFlow {
  id: string;
  sourceKind: 'assignments' | 'fsrs' | 'gaps';
  sourceLabel: string;
  targetSkill: Skill;
  targetLabel: string;
  count: number;
  percent: number;
  href: string;
}

export interface DashboardInsightCard {
  id: string;
  severity: 'highlight' | 'warning' | 'info';
  title: string;
  metric: string;
  detail: string;
  actionLabel: string;
  to: string;
}

const SKILL_ORDER: readonly Skill[] = ['listening', 'speaking', 'reading', 'writing'];

function appendEnrollment(path: string, enrollmentId: string, extra?: string): string {
  const qs = [`ho-so=${encodeURIComponent(enrollmentId)}`];
  if (extra) qs.push(extra);
  return `${path}${path.includes('?') ? '&' : '?'}${qs.join('&')}`;
}

export function buildSkillMix(
  items: ReadonlyArray<{ skill: Skill | null | undefined }>,
): SkillMixSlice[] {
  const counts = new Map<Skill, number>();
  for (const item of items) {
    if (!item.skill || !SKILL_ORDER.includes(item.skill)) continue;
    counts.set(item.skill, (counts.get(item.skill) ?? 0) + 1);
  }
  const active = SKILL_ORDER.filter((skill) => (counts.get(skill) ?? 0) > 0);
  const total = active.reduce((sum, skill) => sum + (counts.get(skill) ?? 0), 0);
  if (total === 0) return [];

  const slices = active.map((skill) => {
    const count = counts.get(skill) ?? 0;
    return {
      skill,
      label: skillNames[skill],
      count,
      percent: Math.round((count / total) * 100),
    };
  });

  const sumPct = slices.reduce((sum, row) => sum + row.percent, 0);
  if (sumPct !== 100 && slices.length > 0) {
    const last = slices[slices.length - 1];
    if (last) {
      last.percent = Math.max(1, last.percent + (100 - sumPct));
    }
  }
  return slices;
}

export function buildInsightSankey(input: {
  enrollmentId: string;
  overdueTasks: number;
  dueReviewCount: number;
  skills: ReadonlyArray<{ skill: Skill; gap: number; taskCount: number }>;
}): { totalIssues: number; flows: SankeyFlow[]; cards: DashboardInsightCard[] } {
  const rawFlows: Array<Omit<SankeyFlow, 'percent'>> = [];

  const orderedByGap = [...input.skills].sort((a, b) => b.gap - a.gap || b.taskCount - a.taskCount);
  const primarySkill: Skill = orderedByGap[0]?.skill ?? 'speaking';

  const taskSkills = input.skills.filter((row) => row.taskCount > 0);
  if (taskSkills.length > 0) {
    for (const row of taskSkills) {
      rawFlows.push({
        id: `flow-assignments-${row.skill}`,
        sourceKind: 'assignments',
        sourceLabel: 'Bài tập cần xử lý',
        targetSkill: row.skill,
        targetLabel: skillNames[row.skill],
        count: row.taskCount,
        href: appendEnrollment(
          '/student/bai-tap',
          input.enrollmentId,
          `ky-nang=${encodeURIComponent(row.skill)}`,
        ),
      });
    }
  } else if (input.overdueTasks > 0) {
    rawFlows.push({
      id: `flow-assignments-${primarySkill}`,
      sourceKind: 'assignments',
      sourceLabel: 'Bài tập cần xử lý',
      targetSkill: primarySkill,
      targetLabel: skillNames[primarySkill],
      count: input.overdueTasks,
      href: appendEnrollment('/student/bai-tap', input.enrollmentId),
    });
  }

  if (input.dueReviewCount > 0) {
    rawFlows.push({
      id: `flow-fsrs-${primarySkill}`,
      sourceKind: 'fsrs',
      sourceLabel: 'Thẻ ôn tập đến hạn',
      targetSkill: primarySkill,
      targetLabel: skillNames[primarySkill],
      count: input.dueReviewCount,
      href: appendEnrollment('/student/on-tap', input.enrollmentId, 'den-han=1'),
    });
  }

  for (const row of input.skills) {
    if (row.gap <= 0) continue;
    rawFlows.push({
      id: `flow-gap-${row.skill}`,
      sourceKind: 'gaps',
      sourceLabel: 'Khoảng cách mục tiêu',
      targetSkill: row.skill,
      targetLabel: skillNames[row.skill],
      count: Math.max(1, Math.round(row.gap)),
      href: appendEnrollment(
        '/student/tu-luyen',
        input.enrollmentId,
        `ky-nang=${encodeURIComponent(row.skill)}`,
      ),
    });
  }

  const totalWeight = rawFlows.reduce((sum, flow) => sum + flow.count, 0);
  if (totalWeight === 0) {
    return { totalIssues: 0, flows: [], cards: [] };
  }

  const flows: SankeyFlow[] = rawFlows.map((flow) => ({
    ...flow,
    percent: Math.max(1, Math.round((flow.count / totalWeight) * 100)),
  }));

  const cards: DashboardInsightCard[] = [];

  if (input.overdueTasks > 0) {
    cards.push({
      id: 'insight-overdue',
      severity: 'warning',
      title: 'Bài tập quá hạn đang kéo chậm nhịp',
      metric: `${input.overdueTasks} bài`,
      detail: 'Hoàn thành các bài quá hạn trước để giáo viên chấm và mở khóa phản hồi tiếp theo.',
      actionLabel: 'Mở Bài tập',
      to: appendEnrollment('/student/bai-tap', input.enrollmentId),
    });
  }

  if (input.dueReviewCount > 0) {
    cards.push({
      id: 'insight-fsrs',
      severity: 'info',
      title: 'Thẻ từ vựng cần ôn trong hôm nay',
      metric: `${input.dueReviewCount} thẻ`,
      detail: 'Ôn đúng nhịp giúp giữ vững từ vựng và mẫu câu cho Nói và Viết.',
      actionLabel: 'Ôn tập ngay',
      to: appendEnrollment('/student/on-tap', input.enrollmentId, 'den-han=1'),
    });
  }

  const topGap = orderedByGap.find((row) => row.gap > 0);
  if (topGap) {
    cards.push({
      id: 'insight-gap',
      severity: 'highlight',
      title: `Ưu tiên kéo kỹ năng ${skillNames[topGap.skill]}`,
      metric: `Lệch ${topGap.gap.toFixed(1)}`,
      detail: `${skillNames[topGap.skill]} đang có khoảng cách lớn nhất so với mục tiêu lộ trình.`,
      actionLabel: `Luyện ${skillNames[topGap.skill]}`,
      to: appendEnrollment(
        '/student/tu-luyen',
        input.enrollmentId,
        `ky-nang=${encodeURIComponent(topGap.skill)}`,
      ),
    });
  }

  const totalPendingTasks = input.skills.reduce((sum, row) => sum + row.taskCount, 0);
  const gapSkillCount = input.skills.filter((row) => row.gap > 0).length;
  const totalIssues =
    Math.max(input.overdueTasks, totalPendingTasks) + input.dueReviewCount + gapSkillCount;

  return {
    totalIssues: Math.max(1, totalIssues),
    flows,
    cards: cards.slice(0, 3),
  };
}

export type NotebookFilter = 'all' | 'vocabulary' | 'errors_grammar' | 'with_notes';

export const LONG_TERM_STABILITY_DAYS = 21;

export interface VocabDeckKpiSource {
  due_count?: number | undefined;
  active_count?: number | undefined;
  mastered_count?: number | undefined;
  reviewed_today_count?: number | undefined;
  learning_count?: number | undefined;
  long_term_mastered_count?: number | undefined;
}

export interface ReviewDeckSummaryLike {
  due_count: number;
  mastered_count: number;
  long_term_mastered_count?: number | undefined;
  learning_count?: number | undefined;
  box_counts: {
    box_1: number;
    box_2: number;
    box_3: number;
    box_4: number;
    box_5?: number | undefined;
  };
  fsrs_counts?:
    | {
        new_count?: number | undefined;
        learning_count?: number | undefined;
        relearning_count?: number | undefined;
        review_count?: number | undefined;
      }
    | undefined;
}

export interface NotebookCardLike {
  id: string;
  source_type:
    | 'lesson_error'
    | 'lesson_takeaway'
    | 'ai_practice_error'
    | 'learner_saved'
    | 'teacher_pushed'
    | 'exam_error'
    | 'homework_error';
  skill: Skill;
  category: 'pronunciation' | 'grammar' | 'vocabulary' | 'fluency' | 'comprehension' | 'coherence';
  prompt_front: string;
  answer_back: string;
  example_sentence: string | null;
  status: 'active' | 'mastered' | 'archived';
  fsrs_stability?: number | null | undefined;
}

export interface ReviewDeckKpis {
  dueToday: number;
  reviewedToday: number;
  learningCount: number;
  longTermMasteredCount: number;
}

export function computeReviewDeckKpis(input: {
  summary?: ReviewDeckSummaryLike | null | undefined;
  vocabDeck?: VocabDeckKpiSource | null | undefined;
  cards: readonly NotebookCardLike[];
}): ReviewDeckKpis {
  const dueToday = input.summary
    ? Math.max(0, input.summary.due_count)
    : Math.max(0, input.vocabDeck?.due_count ?? 0);

  const reviewedToday =
    typeof input.vocabDeck?.reviewed_today_count === 'number' &&
    Number.isFinite(input.vocabDeck.reviewed_today_count)
      ? Math.max(0, input.vocabDeck.reviewed_today_count)
      : 0;

  let learningCount: number;
  if (
    typeof input.vocabDeck?.learning_count === 'number' &&
    Number.isFinite(input.vocabDeck.learning_count)
  ) {
    learningCount = Math.max(0, input.vocabDeck.learning_count);
  } else if (
    typeof input.summary?.learning_count === 'number' &&
    Number.isFinite(input.summary.learning_count)
  ) {
    learningCount = Math.max(0, input.summary.learning_count);
  } else if (input.summary) {
    learningCount = Math.max(
      0,
      (input.summary.fsrs_counts?.new_count ?? 0) +
        (input.summary.fsrs_counts?.learning_count ?? 0) +
        (input.summary.fsrs_counts?.relearning_count ?? input.summary.box_counts.box_1),
    );
  } else {
    learningCount = input.cards.filter(
      (card) =>
        card.status === 'active' &&
        (typeof card.fsrs_stability !== 'number' ||
          !Number.isFinite(card.fsrs_stability) ||
          card.fsrs_stability < LONG_TERM_STABILITY_DAYS),
    ).length;
  }

  let longTermMasteredCount: number;
  if (
    typeof input.vocabDeck?.long_term_mastered_count === 'number' &&
    Number.isFinite(input.vocabDeck.long_term_mastered_count)
  ) {
    longTermMasteredCount = Math.max(0, input.vocabDeck.long_term_mastered_count);
  } else if (
    typeof input.summary?.long_term_mastered_count === 'number' &&
    Number.isFinite(input.summary.long_term_mastered_count)
  ) {
    longTermMasteredCount = Math.max(0, input.summary.long_term_mastered_count);
  } else {
    longTermMasteredCount = input.cards.filter(
      (card) =>
        card.status !== 'archived' &&
        typeof card.fsrs_stability === 'number' &&
        Number.isFinite(card.fsrs_stability) &&
        card.fsrs_stability >= LONG_TERM_STABILITY_DAYS,
    ).length;
  }

  return {
    dueToday,
    reviewedToday,
    learningCount,
    longTermMasteredCount,
  };
}

export function matchesNotebookFilter(card: NotebookCardLike, filter: NotebookFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'vocabulary') {
    return (
      card.category === 'vocabulary' ||
      (card.source_type === 'lesson_takeaway' && card.category !== 'grammar')
    );
  }
  if (filter === 'errors_grammar') {
    return (
      card.category === 'grammar' ||
      card.category === 'pronunciation' ||
      card.category === 'coherence' ||
      card.category === 'fluency' ||
      card.source_type === 'lesson_error' ||
      card.source_type === 'exam_error' ||
      card.source_type === 'homework_error' ||
      card.source_type === 'ai_practice_error'
    );
  }
  return (
    Boolean(card.example_sentence?.trim()) ||
    /\n|Lưu ý:|Công thức:|Nguồn:|Cụm hay gặp:/i.test(card.answer_back)
  );
}

export function filterNotebookCards<T extends NotebookCardLike>(
  cards: readonly T[],
  filter: NotebookFilter,
): T[] {
  if (filter === 'all') return [...cards];
  return cards.filter((card) => matchesNotebookFilter(card, filter));
}

export function formatNotebookSourceBadge(
  card: Pick<NotebookCardLike, 'source_type' | 'skill' | 'answer_back'>,
): string {
  switch (card.source_type) {
    case 'lesson_error':
    case 'lesson_takeaway':
      return 'Buổi 1–1';
    case 'homework_error':
      return 'Bài tập GV';
    case 'teacher_pushed':
      return 'Giảng viên gửi';
    case 'exam_error':
      return 'Luyện đề';
    case 'ai_practice_error':
      return card.skill === 'reading' ? 'Bài đọc' : 'Tự luyện AI';
    case 'learner_saved':
      return /bài đọc/i.test(card.answer_back) ? 'Bài đọc' : 'Tự lưu';
  }
}

export type ActivityCategoryKey = 'lesson_1v1' | 'homework' | 'vocab' | 'ai_practice' | 'exam';

export interface DailyActivity14dEntry {
  date: string;
  lesson_1v1: number;
  homework: number;
  vocab: number;
  ai_practice: number;
  exam: number;
  total: number;
}

export interface InProgressStudyItem {
  kind: 'exam' | 'ai_practice';
  id: string;
  title: string;
  subtitle: string;
  href: string;
  started_at: string;
}

export interface StackedActivityDay {
  date: string;
  shortLabel: string;
  weekdayLabel: string;
  isToday: boolean;
  total: number;
  segments: Record<ActivityCategoryKey, number>;
}

export interface StackedActivity14dModel {
  days: StackedActivityDay[];
  maxTotal: number;
  grandTotal: number;
  activeDays: number;
  categoryTotals: Record<ActivityCategoryKey, number>;
}

export const ACTIVITY_14D_CATEGORIES: ReadonlyArray<{
  key: ActivityCategoryKey;
  label: string;
  colorVar: string;
}> = [
  { key: 'lesson_1v1', label: 'Buổi 1–1', colorVar: 'var(--learner-teal)' },
  { key: 'homework', label: 'Bài tập GV', colorVar: 'var(--brand-coral)' },
  { key: 'vocab', label: 'Từ vựng', colorVar: 'var(--learner-dot-gold)' },
  { key: 'ai_practice', label: 'Tự luyện AI', colorVar: 'var(--learner-skill-listening-fg)' },
  { key: 'exam', label: 'Luyện đề', colorVar: 'var(--learner-skill-writing-fg)' },
];

const WEEKDAY_VI_BY_UTC_DAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'] as const;

function parseIsoDateKey(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  return date;
}

function twoDigit(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function formatUtcDateKey(date: Date): string {
  const year = date.getUTCFullYear();
  const month = twoDigit(date.getUTCMonth() + 1);
  const day = twoDigit(date.getUTCDate());
  return `${year}-${month}-${day}`;
}

function nonNegInt(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.floor(value);
}

export function buildActivity14dModel(input: {
  entries?: readonly DailyActivity14dEntry[] | null | undefined;
  asOfDate?: string | null | undefined;
}): StackedActivity14dModel {
  const byDate = new Map<string, DailyActivity14dEntry>();
  let latestEntryDate: Date | null = null;
  for (const row of input.entries ?? []) {
    const parsed = parseIsoDateKey(row.date);
    if (!parsed) continue;
    const key = formatUtcDateKey(parsed);
    byDate.set(key, row);
    if (!latestEntryDate || parsed.getTime() > latestEntryDate.getTime()) {
      latestEntryDate = parsed;
    }
  }

  const fallbackToday = new Date();
  const anchorDate =
    parseIsoDateKey(input.asOfDate) ??
    latestEntryDate ??
    new Date(
      Date.UTC(
        fallbackToday.getUTCFullYear(),
        fallbackToday.getUTCMonth(),
        fallbackToday.getUTCDate(),
      ),
    );
  const anchorKey = formatUtcDateKey(anchorDate);

  const categoryTotals: Record<ActivityCategoryKey, number> = {
    lesson_1v1: 0,
    homework: 0,
    vocab: 0,
    ai_practice: 0,
    exam: 0,
  };

  const days: StackedActivityDay[] = [];
  let maxTotal = 0;
  let grandTotal = 0;
  let activeDays = 0;

  for (let offset = 13; offset >= 0; offset -= 1) {
    const cursor = new Date(anchorDate.getTime() - offset * 24 * 60 * 60 * 1000);
    const key = formatUtcDateKey(cursor);
    const source = byDate.get(key);
    const segments: Record<ActivityCategoryKey, number> = {
      lesson_1v1: nonNegInt(source?.lesson_1v1),
      homework: nonNegInt(source?.homework),
      vocab: nonNegInt(source?.vocab),
      ai_practice: nonNegInt(source?.ai_practice),
      exam: nonNegInt(source?.exam),
    };
    const total =
      segments.lesson_1v1 +
      segments.homework +
      segments.vocab +
      segments.ai_practice +
      segments.exam;

    categoryTotals.lesson_1v1 += segments.lesson_1v1;
    categoryTotals.homework += segments.homework;
    categoryTotals.vocab += segments.vocab;
    categoryTotals.ai_practice += segments.ai_practice;
    categoryTotals.exam += segments.exam;

    if (total > 0) activeDays += 1;
    if (total > maxTotal) maxTotal = total;
    grandTotal += total;

    const shortLabel = `${cursor.getUTCDate()}/${cursor.getUTCMonth() + 1}`;
    const weekdayLabel = WEEKDAY_VI_BY_UTC_DAY[cursor.getUTCDay()] ?? '';
    days.push({
      date: key,
      shortLabel,
      weekdayLabel,
      isToday: key === anchorKey,
      total,
      segments,
    });
  }

  return {
    days,
    maxTotal: Math.max(1, maxTotal),
    grandTotal,
    activeDays,
    categoryTotals,
  };
}

export function sanitizeInProgressItems(
  items?: readonly InProgressStudyItem[] | null | undefined,
): InProgressStudyItem[] {
  if (!items || items.length === 0) return [];
  const seen = new Set<string>();
  const cleaned: InProgressStudyItem[] = [];
  for (const item of items) {
    if (!item || (item.kind !== 'exam' && item.kind !== 'ai_practice')) continue;
    const id = item.id?.trim();
    const title = item.title?.trim();
    const href = item.href?.trim();
    if (!id || !title || !href || !href.startsWith('/student/')) continue;
    const dedupeKey = `${item.kind}:${id}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    cleaned.push({
      kind: item.kind,
      id,
      title,
      subtitle: item.subtitle?.trim() || '',
      href,
      started_at: item.started_at || '',
    });
  }
  return cleaned
    .sort((a, b) => (Date.parse(b.started_at) || 0) - (Date.parse(a.started_at) || 0))
    .slice(0, 4);
}
