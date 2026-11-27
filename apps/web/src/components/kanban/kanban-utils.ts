import { dateKey, shiftDay } from '../../dates';

export type KanbanOrigin = 'roadmap' | 'teacher' | 'ai' | 'personal';
export type KanbanColumnStatus = 'todo' | 'in_progress' | 'in_review' | 'done';
export type KanbanSkill = 'listening' | 'speaking' | 'reading' | 'writing';
export type KanbanPriority = 'low' | 'normal' | 'high';
export type KanbanViewMode = 'columns' | 'swimlanes';
export type KanbanSortMode = 'position' | 'due_date' | 'priority';

export interface KanbanPrefs {
  view: KanbanViewMode;
  hiddenOrigins: KanbanOrigin[];
}

export interface KanbanFilterCard {
  id: string;
  origin: KanbanOrigin;
  column_status: KanbanColumnStatus;
  position: number;
  title: string;
  notes: string;
  skill: KanbanSkill | null;
  priority: KanbanPriority;
  due_date: string | null;
  archived_at: string | null;
  created_at: string;
}

export interface KanbanFilterOptions {
  query?: string | undefined;
  hiddenOrigins?: readonly KanbanOrigin[] | undefined;
  skill?: KanbanSkill | 'all' | undefined;
  includeArchived?: boolean | undefined;
  archivedOnly?: boolean | undefined;
  sort?: KanbanSortMode | undefined;
}

export const KANBAN_ORIGINS: readonly KanbanOrigin[] = ['roadmap', 'teacher', 'ai', 'personal'];

export const KANBAN_COLUMNS: readonly KanbanColumnStatus[] = [
  'todo',
  'in_progress',
  'in_review',
  'done',
];

export const ORIGIN_META: Record<
  KanbanOrigin,
  {
    label: string;
    shortLabel: string;
    badgeClassName: string;
    description: string;
  }
> = {
  roadmap: {
    label: 'Lộ trình',
    shortLabel: 'Lộ trình',
    badgeClassName: 'border-transparent bg-learner-coral-soft text-learner-coral',
    description: 'Mục tiêu từ lộ trình đã công bố',
  },
  teacher: {
    label: 'Giáo viên',
    shortLabel: 'Giáo viên',
    badgeClassName: 'border-transparent bg-status-warning-bg text-status-warning-fg',
    description: 'Bài tập giáo viên giao',
  },
  ai: {
    label: 'Gợi ý AI',
    shortLabel: 'AI',
    badgeClassName: 'border-transparent bg-learner-teal-soft text-learner-teal',
    description: 'Đề xuất tự luyện và ôn tập FSRS',
  },
  personal: {
    label: 'Tự thêm',
    shortLabel: 'Cá nhân',
    badgeClassName: 'border-transparent bg-secondary text-secondary-foreground',
    description: 'Thẻ học tập do bạn tự tạo',
  },
};

export const COLUMN_META: Record<
  KanbanColumnStatus,
  {
    label: string;
    emptyCopy: string;
  }
> = {
  todo: {
    label: 'Cần làm',
    emptyCopy: 'Chưa có thẻ cần làm.',
  },
  in_progress: {
    label: 'Đang học',
    emptyCopy: 'Kéo hoặc chuyển thẻ vào đây để bắt đầu.',
  },
  in_review: {
    label: 'Chờ duyệt',
    emptyCopy: 'Chưa có thẻ chờ xác nhận.',
  },
  done: {
    label: 'Hoàn thành',
    emptyCopy: 'Chưa có thẻ hoàn thành.',
  },
};

const PRIORITY_RANK: Record<KanbanPriority, number> = {
  high: 0,
  normal: 1,
  low: 2,
};

export const KANBAN_PREFS_STORAGE_KEY_PREFIX = 'fluentduo:kanban-prefs:';

export function toggleOriginVisibility(
  hiddenOrigins: readonly KanbanOrigin[],
  origin: KanbanOrigin,
): KanbanOrigin[] {
  const current = new Set(hiddenOrigins);
  if (current.has(origin)) {
    current.delete(origin);
  } else {
    current.add(origin);
  }
  return KANBAN_ORIGINS.filter((item) => current.has(item));
}

export function soloOriginVisibility(origin: KanbanOrigin): KanbanOrigin[] {
  return KANBAN_ORIGINS.filter((item) => item !== origin);
}

export function normalizeVietnameseSearch(value: string): string {
  return value
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesKanbanSearch(
  card: Pick<KanbanFilterCard, 'title' | 'notes'>,
  query: string,
): boolean {
  const normalizedQuery = normalizeVietnameseSearch(query);
  if (!normalizedQuery) return true;
  const titleMatch = normalizeVietnameseSearch(card.title).includes(normalizedQuery);
  if (titleMatch) return true;
  return normalizeVietnameseSearch(card.notes).includes(normalizedQuery);
}

export function filterAndSortKanbanCards<T extends KanbanFilterCard>(
  cards: readonly T[],
  options: KanbanFilterOptions = {},
): T[] {
  const {
    query = '',
    hiddenOrigins = [],
    skill = 'all',
    includeArchived = false,
    archivedOnly = false,
    sort = 'position',
  } = options;
  const hiddenSet = new Set(hiddenOrigins);

  const filtered = cards.filter((card) => {
    const isArchived = Boolean(card.archived_at);
    if (archivedOnly) {
      if (!isArchived) return false;
    } else if (!includeArchived && isArchived) {
      return false;
    }
    if (hiddenSet.has(card.origin)) return false;
    if (skill !== 'all' && card.skill !== skill) return false;
    return matchesKanbanSearch(card, query);
  });

  return [...filtered].sort((a, b) => {
    if (sort === 'due_date') {
      if (a.due_date && b.due_date) {
        const cmp = a.due_date.localeCompare(b.due_date);
        if (cmp !== 0) return cmp;
      } else if (a.due_date) {
        return -1;
      } else if (b.due_date) {
        return 1;
      }
    } else if (sort === 'priority') {
      const rankDiff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      if (rankDiff !== 0) return rankDiff;
    }
    const posDiff = a.position - b.position;
    if (posDiff !== 0) return posDiff;
    return a.id.localeCompare(b.id);
  });
}

export function groupCardsByColumn<T extends Pick<KanbanFilterCard, 'column_status'>>(
  cards: readonly T[],
): Record<KanbanColumnStatus, T[]> {
  const grouped: Record<KanbanColumnStatus, T[]> = {
    todo: [],
    in_progress: [],
    in_review: [],
    done: [],
  };
  for (const card of cards) {
    grouped[card.column_status].push(card);
  }
  return grouped;
}

export function groupCardsByOrigin<T extends Pick<KanbanFilterCard, 'origin'>>(
  cards: readonly T[],
): Record<KanbanOrigin, T[]> {
  const grouped: Record<KanbanOrigin, T[]> = {
    roadmap: [],
    teacher: [],
    ai: [],
    personal: [],
  };
  for (const card of cards) {
    grouped[card.origin].push(card);
  }
  return grouped;
}

export function computeWipStatus(
  inProgressCount: number,
  wipLimit = 3,
): { count: number; limit: number; overloaded: boolean; label: string } {
  const overloaded = inProgressCount > wipLimit;
  return {
    count: inProgressCount,
    limit: wipLimit,
    overloaded,
    label: overloaded
      ? `${inProgressCount}/${wipLimit} · Quá tải`
      : `${inProgressCount}/${wipLimit}`,
  };
}

export function formatCardDueChip(
  dueDate: string | null | undefined,
  todayKey = dateKey(),
): { label: string; tone: 'overdue' | 'soon' | 'normal' } | null {
  if (!dueDate) return null;
  const day = dueDate.slice(0, 10);
  if (day.length !== 10) return null;
  const ddmm = `${day.slice(8, 10)}/${day.slice(5, 7)}`;
  if (day < todayKey) {
    return { label: `Quá hạn · ${ddmm}`, tone: 'overdue' };
  }
  if (day === todayKey) {
    return { label: `Hôm nay · ${ddmm}`, tone: 'soon' };
  }
  const soonCutoff = shiftDay(todayKey, 2);
  if (day <= soonCutoff) {
    return { label: `Sắp hạn · ${ddmm}`, tone: 'soon' };
  }
  return { label: `Hạn ${ddmm}`, tone: 'normal' };
}

function isKanbanOrigin(value: unknown): value is KanbanOrigin {
  return typeof value === 'string' && (KANBAN_ORIGINS as readonly string[]).includes(value);
}

export function parseKanbanPrefs(raw: string | null | undefined): KanbanPrefs {
  const fallback: KanbanPrefs = { view: 'columns', hiddenOrigins: [] };
  if (!raw) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return fallback;
    const record = parsed as Record<string, unknown>;
    const view: KanbanViewMode = record.view === 'swimlanes' ? 'swimlanes' : 'columns';
    const hiddenRaw = Array.isArray(record.hiddenOrigins) ? record.hiddenOrigins : [];
    const seen = new Set<KanbanOrigin>();
    const hiddenOrigins: KanbanOrigin[] = [];
    for (const item of hiddenRaw) {
      if (isKanbanOrigin(item) && !seen.has(item)) {
        seen.add(item);
        hiddenOrigins.push(item);
      }
    }
    return { view, hiddenOrigins };
  } catch {
    return fallback;
  }
}

export function serializeKanbanPrefsToStorage(prefs: KanbanPrefs): string {
  const seen = new Set<KanbanOrigin>();
  const hiddenOrigins: KanbanOrigin[] = [];
  for (const item of prefs.hiddenOrigins) {
    if (isKanbanOrigin(item) && !seen.has(item)) {
      seen.add(item);
      hiddenOrigins.push(item);
    }
  }
  return JSON.stringify({
    view: prefs.view === 'swimlanes' ? 'swimlanes' : 'columns',
    hiddenOrigins,
  });
}

export function readKanbanPrefs(enrollmentId: string): KanbanPrefs {
  if (typeof localStorage === 'undefined') return { view: 'columns', hiddenOrigins: [] };
  try {
    return parseKanbanPrefs(localStorage.getItem(KANBAN_PREFS_STORAGE_KEY_PREFIX + enrollmentId));
  } catch {
    return { view: 'columns', hiddenOrigins: [] };
  }
}

export function writeKanbanPrefs(enrollmentId: string, prefs: KanbanPrefs): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(
      KANBAN_PREFS_STORAGE_KEY_PREFIX + enrollmentId,
      serializeKanbanPrefsToStorage(prefs),
    );
  } catch {
    // Ignore storage quota / privacy mode failures.
  }
}
