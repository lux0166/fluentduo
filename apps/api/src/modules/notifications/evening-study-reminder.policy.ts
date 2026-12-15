export const EVENING_REMINDER_MIN_VN_HOUR = 19;

const VN_PARTS_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  hourCycle: 'h23',
});

export function getVietnamDateAndHour(now: Date): { dateKey: string; hour: number } {
  const parts = VN_PARTS_FORMATTER.formatToParts(now);
  const byType = new Map(parts.map((p) => [p.type, p.value]));
  const year = byType.get('year') ?? '1970';
  const month = byType.get('month') ?? '01';
  const day = byType.get('day') ?? '01';
  const rawHour = Number(byType.get('hour') ?? '0');
  const hour = Number.isFinite(rawHour) ? rawHour % 24 : 0;
  return {
    dateKey: `${year}-${month}-${day}`,
    hour,
  };
}

export function getVietnamDayUtcBounds(dateKey: string): {
  dayStartIso: string;
  dayEndExclusiveIso: string;
} {
  const start = new Date(`${dateKey}T00:00:00+07:00`);
  const endExclusive = new Date(start.getTime() + 86_400_000);
  return {
    dayStartIso: start.toISOString(),
    dayEndExclusiveIso: endExclusive.toISOString(),
  };
}

export type EveningStudyReminderEligibilityReason =
  | 'eligible'
  | 'before_19h_vn'
  | 'disabled'
  | 'already_sent_today'
  | 'already_studied_today'
  | 'missing_email';

export function evaluateEveningStudyReminderEligibility(input: {
  now: Date;
  eveningReminderEnabled: boolean;
  lastEveningReminderDate: string | null;
  todayActivityCount: number;
  hasEmail: boolean;
}): {
  eligible: boolean;
  reason: EveningStudyReminderEligibilityReason;
  todayDateKey: string;
  vnHour: number;
} {
  const { dateKey: todayDateKey, hour: vnHour } = getVietnamDateAndHour(input.now);
  if (vnHour < EVENING_REMINDER_MIN_VN_HOUR) {
    return { eligible: false, reason: 'before_19h_vn', todayDateKey, vnHour };
  }
  if (!input.eveningReminderEnabled) {
    return { eligible: false, reason: 'disabled', todayDateKey, vnHour };
  }
  if (!input.hasEmail) {
    return { eligible: false, reason: 'missing_email', todayDateKey, vnHour };
  }
  if (input.lastEveningReminderDate === todayDateKey) {
    return { eligible: false, reason: 'already_sent_today', todayDateKey, vnHour };
  }
  if (input.todayActivityCount > 0) {
    return { eligible: false, reason: 'already_studied_today', todayDateKey, vnHour };
  }
  return { eligible: true, reason: 'eligible', todayDateKey, vnHour };
}

export function buildEveningStudyReminderEmail(params: {
  userId: string;
  displayName: string;
  dailyStudyMinutes: number;
  todayDateKey: string;
}): {
  subject: string;
  title: string;
  body: string;
  actionUrl: string;
  dedupeKey: string;
} {
  const minutes = Math.max(15, params.dailyStudyMinutes || 30);
  const name = params.displayName.trim() || 'bạn';
  return {
    subject: `Nhắc nhẹ buổi tối: dành ${minutes} phút ôn tiếng Anh hôm nay`,
    title: `Chào ${name}, hôm nay bạn chưa học phiên nào`,
    body: `Bạn đang đặt mục tiêu ${minutes} phút mỗi ngày trên FluentDuo. Chỉ cần mở vài thẻ ôn tập hoặc luyện nói 1 đoạn ngắn ngay tối nay để giữ nhịp học đều đặn nhé.`,
    actionUrl: '/student/on-tap',
    dedupeKey: `evening_study_reminder:${params.userId}:${params.todayDateKey}`,
  };
}
