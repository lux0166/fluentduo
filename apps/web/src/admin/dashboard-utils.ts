import { hasAdminPermission, type PermissionAwareUser } from './admin-permissions';

export type DashboardPeriodMoneySummary = {
  amount_vnd: number;
  count: number;
};

export type DashboardLessonItem = {
  id: string;
  enrollment_id: string;
  student_name: string;
  teacher_name: string;
  starts_at: string;
  ends_at: string;
  status: 'scheduled' | 'completed' | 'no_show' | 'teacher_no_show';
};

export type DashboardSeriesPoint = {
  date: string;
  receipts_vnd: number;
  refunds_vnd: number;
  lessons_completed: number;
  lessons_scheduled: number;
  lessons_no_show: number;
};

export type DashboardData = {
  as_of: string;
  today: string;
  from: string;
  to: string;
  from_instant: string;
  to_exclusive: string;
  counts: {
    active_students: number;
    active_teachers: number;
    active_enrollments: number;
    active_courses: number;
  };
  receipts: DashboardPeriodMoneySummary;
  refunds: DashboardPeriodMoneySummary;
  previous_period?: {
    from: string;
    to: string;
    receipts: DashboardPeriodMoneySummary;
    refunds: DashboardPeriodMoneySummary;
  };
  lessons_summary?: {
    completed: number;
    scheduled: number;
    no_show: number;
    cancelled: number;
  };
  series?: DashboardSeriesPoint[];
  bank_exceptions: number;
  pending_refunds: {
    count: number;
    items: Array<{
      id: string;
      enrollment_id: string;
      student_name: string;
      amount_vnd: number;
      status: 'pending' | 'approved' | 'reconciliation_required';
      created_at: string;
    }>;
  };
  lessons_today: {
    count: number;
    items: DashboardLessonItem[];
  };
  pending_payments: {
    count: number;
    items: Array<{
      id: string;
      enrollment_id: string;
      student_name: string;
      amount_vnd: number;
      created_at: string;
    }>;
  };
  admissions: {
    pending: number;
    needs_information: number;
  };
  overdue_lessons: {
    count: number;
    items: DashboardLessonItem[];
  };
  low_credits: {
    count: number;
    items: Array<{
      enrollment_id: string;
      student_name: string;
      course_title: string;
      available: number;
      reserved: number;
    }>;
  };
  visible_sections?: {
    billing: boolean;
    scheduling: boolean;
    admissions: boolean;
  };
};

export type DashboardVisibility = {
  billing: boolean;
  scheduling: boolean;
  admissions: boolean;
};

/** Resolves which dashboard domains the current admin is authorized to see. */
export function resolveDashboardVisibility(
  data: Pick<DashboardData, 'visible_sections'>,
  user?: PermissionAwareUser | null,
): DashboardVisibility {
  return {
    billing:
      (data.visible_sections?.billing ?? true) &&
      (user ? hasAdminPermission(user, 'billing.view') : true),
    scheduling:
      (data.visible_sections?.scheduling ?? true) &&
      (user ? hasAdminPermission(user, 'scheduling.view') : true),
    admissions:
      (data.visible_sections?.admissions ?? true) &&
      (user ? hasAdminPermission(user, 'admissions.view') : true),
  };
}

/** Deduplicates lessons that are both overdue and scheduled today when totalling queue counts. */
export function countUniqueQueueLessons(
  data: Pick<DashboardData, 'overdue_lessons' | 'lessons_today'>,
): number {
  const overdueIds = new Set(data.overdue_lessons.items.map((lesson) => lesson.id));
  const overlap = data.lessons_today.items.filter((lesson) => overdueIds.has(lesson.id)).length;
  return Math.max(0, data.overdue_lessons.count + data.lessons_today.count - overlap);
}

const DAY_MS = 86_400_000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const vndFormatter = new Intl.NumberFormat('vi-VN');

/** Format an integer VND amount for crisp tabular display. */
export function formatVnd(amount: number): string {
  return `${vndFormatter.format(amount)} đ`;
}

/** Validate an inclusive Vietnam date period up to 90 days. */
export function validateDashboardPeriod(from: string, to: string): string | null {
  if (!ISO_DATE_RE.test(from) || !ISO_DATE_RE.test(to)) {
    return 'Hãy nhập ngày hợp lệ theo định dạng YYYY-MM-DD.';
  }
  const fromMs = Date.parse(`${from}T00:00:00Z`);
  const toMs = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) {
    return 'Khoảng ngày không hợp lệ.';
  }
  const fromCheck = new Date(fromMs).toISOString().slice(0, 10);
  const toCheck = new Date(toMs).toISOString().slice(0, 10);
  if (fromCheck !== from || toCheck !== to) {
    return 'Ngày lịch không tồn tại.';
  }
  const days = Math.round((toMs - fromMs) / DAY_MS) + 1;
  if (days < 1) {
    return 'Ngày bắt đầu không được sau ngày kết thúc.';
  }
  if (days > 90) {
    return 'Chọn khoảng không quá 90 ngày, tính cả ngày bắt đầu và kết thúc.';
  }
  return null;
}

export type DeltaInfo = {
  direction: 'up' | 'down' | 'flat';
  percent: number | null;
  label: string;
};

/** Compute period-over-period delta for KPI subtitles. */
export function computeDeltaPercent(current: number, previous: number): DeltaInfo | null {
  if (previous === 0 && current === 0) {
    return { direction: 'flat', percent: 0, label: '0% so với kỳ trước' };
  }
  if (previous === 0) {
    return { direction: 'up', percent: null, label: 'Mới phát sinh so với kỳ trước' };
  }
  const raw = ((current - previous) / previous) * 100;
  const rounded = Math.round(raw * 10) / 10;
  if (rounded === 0) {
    return { direction: 'flat', percent: 0, label: 'Không đổi so với kỳ trước' };
  }
  const sign = rounded > 0 ? '+' : '';
  return {
    direction: rounded > 0 ? 'up' : 'down',
    percent: rounded,
    label: `${sign}${rounded}% so với kỳ trước`,
  };
}

export type SeriesGranularity = 'day' | 'week' | 'month';

export type AggregatedSeriesBucket = {
  key: string;
  label: string;
  receipts_vnd: number;
  refunds_vnd: number;
  lessons_total: number;
  lessons_completed: number;
};

function shortDayLabel(isoDate: string): string {
  const [, month, day] = isoDate.split('-');
  return `${day}/${month}`;
}

function weekBucketKey(isoDate: string): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  const dayOfWeek = date.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(date.getTime() + offsetToMonday * DAY_MS);
  return monday.toISOString().slice(0, 10);
}

/** Aggregate daily series into day, week, or month buckets. */
export function aggregateDashboardSeries(
  series: DashboardSeriesPoint[],
  granularity: SeriesGranularity,
): AggregatedSeriesBucket[] {
  if (series.length === 0) return [];
  const sorted = [...series].sort((a, b) => a.date.localeCompare(b.date));

  if (granularity === 'day') {
    return sorted.map((point) => ({
      key: point.date,
      label: shortDayLabel(point.date),
      receipts_vnd: point.receipts_vnd,
      refunds_vnd: point.refunds_vnd,
      lessons_total: point.lessons_completed + point.lessons_scheduled + point.lessons_no_show,
      lessons_completed: point.lessons_completed,
    }));
  }

  const buckets = new Map<string, AggregatedSeriesBucket>();
  for (const point of sorted) {
    const key = granularity === 'week' ? weekBucketKey(point.date) : point.date.slice(0, 7);
    const label =
      granularity === 'week'
        ? `Tuần ${shortDayLabel(key)}`
        : `${point.date.slice(5, 7)}/${point.date.slice(0, 4)}`;

    const existing = buckets.get(key);
    const totalLessons = point.lessons_completed + point.lessons_scheduled + point.lessons_no_show;
    if (existing) {
      existing.receipts_vnd += point.receipts_vnd;
      existing.refunds_vnd += point.refunds_vnd;
      existing.lessons_total += totalLessons;
      existing.lessons_completed += point.lessons_completed;
    } else {
      buckets.set(key, {
        key,
        label,
        receipts_vnd: point.receipts_vnd,
        refunds_vnd: point.refunds_vnd,
        lessons_total: totalLessons,
        lessons_completed: point.lessons_completed,
      });
    }
  }

  return Array.from(buckets.values());
}
