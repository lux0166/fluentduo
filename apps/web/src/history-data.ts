import { dateKey, midnight, shiftDay } from './dates';
import type { Output } from './api';
export type HistoryPage = Output<'/api/v1/enrollments/{id}/learning-history'>;
export type HistoryEvent = HistoryPage['items'][number];
export const historyTypes = {
  learning_plan: 'Lộ trình',
  assessment: 'Đánh giá năng lực',
  lesson: 'Buổi học',
  assignment: 'Bài tập',
  submission: 'Bài nộp',
  ai_practice: 'Tự luyện AI',
  ai_conversation: 'Hội thoại AI',
  review_log: 'Ôn thẻ từ',
  exam: 'Bài kiểm tra',
  pce_evaluation: 'Đánh giá cuối chặng',
} as const;
export const HISTORY_MODAL_TYPES: ReadonlySet<string> = new Set([
  'learning_plan',
  'assessment',
  'lesson',
  'assignment',
  'submission',
]);
export const historyReviewRatingLabels: Readonly<Record<string, string>> = {
  again: 'Cần ôn lại',
  hard: 'Hơi khó',
  good: 'Nhớ tốt',
  easy: 'Rất chắc',
};
export const historyMasteryDecisionLabels: Readonly<Record<string, string>> = {
  advance: 'Đạt yêu cầu chặng',
  reinforce: 'Cần củng cố thêm',
  accelerate: 'Vượt mục tiêu chặng',
};
export const historyActions: Record<HistoryEvent['action'], string> = {
  'learning_goal.links_updated': 'Cập nhật mục tiêu học tập',
  'learning_goal.evidence_recorded': 'Ghi bằng chứng học tập',
  'learning_plan.created': 'Tạo lộ trình nháp',
  'learning_plan.updated': 'Sửa lộ trình nháp',
  'learning_plan.published': 'Công bố lộ trình',
  'learning_plan.retired': 'Thay thế lộ trình',
  'learning_plan.stage_progress_updated': 'Cập nhật trạng thái mục tiêu',
  'learning_plan.adapted': 'Tạo bản nháp gia hạn',
  'assessment.created': 'Tạo đánh giá nháp',
  'assessment.updated': 'Sửa đánh giá nháp',
  'assessment.published': 'Công bố đánh giá',
  'assessment.correction_created': 'Tạo bản điều chỉnh đánh giá',
  'assignment.created': 'Giao bài tập',
  'submission.updated': 'Cập nhật bài nộp',
  'submission.revision_requested': 'Yêu cầu sửa bài',
  'submission.revision_cancelled': 'Rút yêu cầu sửa bài',
  'reassessment.created': 'Đặt mốc tái đánh giá',
  'reassessment.completed': 'Hoàn thành tái đánh giá',
  'reassessment.cancelled': 'Hủy mốc tái đánh giá',
  'submission.reviewed': 'Chấm bài nộp',
  'lesson.booked': 'Đặt buổi học',
  'lesson.cancelled': 'Hủy buổi học',
  'lesson.rescheduled': 'Đổi lịch buổi học',
  'lesson.completed': 'Ghi nhận kết quả buổi học',
  'lesson.meeting_updated': 'Cập nhật liên kết học',
  'lesson_agenda.updated': 'Cập nhật chuẩn bị trước buổi học',
  'lesson_note.updated': 'Lưu nhận xét buổi học',
  'lesson_note.completed': 'Lưu tổng kết buổi học',
  'ai_practice.attempt_completed': 'Hoàn thành bài tự luyện AI',
  'ai_conversation.completed': 'Hoàn thành hội thoại AI',
  'ai_conversation.practiced': 'Luyện hội thoại AI',
  'review_card.reviewed': 'Ôn thẻ ghi nhớ',
  'exam_attempt.submitted': 'Nộp bài kiểm tra',
  'pce_evaluation.recorded': 'Ghi nhận đánh giá cuối chặng',
};
export function defaultHistoryRange() {
  const to = dateKey();
  return { from: shiftDay(to, -29), to };
}
export function historyRange(from: string, to: string, maxDays: number) {
  const valid = (day: string) =>
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    !day.startsWith('0000') &&
    Number.isFinite(Date.parse(day + 'T00:00:00Z')) &&
    new Date(day + 'T00:00:00Z').toISOString().slice(0, 10) === day;
  if (!valid(from) || !valid(to)) return { error: 'Chọn đủ ngày bắt đầu và ngày kết thúc hợp lệ.' };
  const days = (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000 + 1;
  if (days < 1) return { error: 'Ngày kết thúc phải cùng hoặc sau ngày bắt đầu.' };
  if (days > maxDays)
    return {
      error: 'Chọn khoảng không quá ' + maxDays + ' ngày, tính cả ngày bắt đầu và kết thúc.',
    };
  if (to === '9999-12-31') return { error: 'Chọn ngày kết thúc trước 31/12/9999.' };
  return { from: midnight(from), to: midnight(shiftDay(to, 1)), error: '' };
}
export function defaultQualityMonth(now = new Date()) {
  let year = now.getUTCFullYear();
  let month = now.getUTCMonth() - 1;
  if (month < 0) {
    month += 12;
    year--;
  }
  while (now.getTime() - Date.UTC(year, month + 1, 1) <= 30 * 86_400_000) {
    month--;
    if (month < 0) {
      month += 12;
      year--;
    }
  }
  return `${String(year).padStart(4, '0')}-${String(month + 1).padStart(2, '0')}`;
}
export function qualityMonthRange(month: string) {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month.trim());
  if (!match) return { error: 'Chọn tháng hợp lệ theo định dạng YYYY-MM.' };
  const year = Number(match[1]);
  if (year < 1 || year > 9998) return { error: 'Chọn tháng trong khoảng từ năm 0001 đến 9998.' };
  // Numeric Date.UTC years below 100 are interpreted as 1900–1999.
  const start = new Date(month.trim() + '-01T00:00:00.000Z');
  const end = new Date(start);
  end.setUTCMonth(end.getUTCMonth() + 1);
  return {
    from: start.toISOString(),
    to: end.toISOString(),
    error: '',
  };
}

const QUALITY_MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function buildQualityMonthOptions(
  latestClosedMonth: string,
  selectedMonth?: string,
  pastMonths = 24,
): ReadonlyArray<{ value: string; label: string }> {
  const parseValid = (
    value: string | undefined,
  ): { year: number; month: number; key: string } | null => {
    if (!value) return null;
    const trimmed = value.trim();
    const match = QUALITY_MONTH_PATTERN.exec(trimmed);
    if (!match) return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    if (year < 1 || year > 9998) return null;
    return { year, month, key: trimmed };
  };

  const keys = new Set<string>();
  const base = parseValid(latestClosedMonth);
  const safePast = Number.isFinite(pastMonths) ? Math.max(0, Math.trunc(pastMonths)) : 24;
  if (base) {
    const baseIndex = base.year * 12 + (base.month - 1);
    for (let offset = 0; offset <= safePast; offset += 1) {
      const index = baseIndex - offset;
      const year = Math.floor(index / 12);
      if (year < 1 || year > 9998) continue;
      const monthNum = (index % 12) + 1;
      keys.add(`${String(year).padStart(4, '0')}-${String(monthNum).padStart(2, '0')}`);
    }
  }
  const selected = parseValid(selectedMonth);
  if (selected) {
    keys.add(selected.key);
  }
  return Array.from(keys)
    .sort((a, b) => b.localeCompare(a))
    .map((value) => ({
      value,
      label: `Tháng ${value.slice(5, 7)}/${value.slice(0, 4)}`,
    }));
}
