import type { Output } from './api';
export type StageReport = Output<'/api/v1/learning-plans/{id}/stage-progress'>;
export type StageItem = StageReport['items'][number];
export const stageNames = {
  not_started: 'Chưa bắt đầu',
  in_progress: 'Đang học',
  completed: 'Đã hoàn thành',
};
const calendarFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'UTC',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});
export function stageDate(value: string) {
  return calendarFormat.format(new Date(value + 'T00:00:00Z'));
}
export function parseShiftDays(value: string) {
  const text = value.trim(),
    days = Number(text);
  return /^\d+$/.test(text) && Number.isInteger(days) && days >= 1 && days <= 365 ? days : null;
}
export function validateAdaptation(daysText: string, reason: string) {
  const days = parseShiftDays(daysText),
    errors: Record<string, string> = {};
  if (days === null) errors.shift_days = 'Nhập số ngày nguyên từ 1 đến 365.';
  if (!reason.trim() || reason.trim().length > 2000)
    errors.reason = 'Nhập lý do gia hạn từ 1 đến 2.000 ký tự.';
  return {
    errors,
    data:
      days !== null && !Object.keys(errors).length
        ? { shift_days: days, reason: reason.trim() }
        : undefined,
  };
}
export function adaptationPreview(report: StageReport, days: number) {
  return report.items
    .filter((item) => item.status !== 'completed')
    .map((item) => {
      let nextDate: string | null = null;
      if (item.target_date) {
        const date = new Date(item.target_date + 'T00:00:00Z');
        date.setUTCDate(date.getUTCDate() + days);
        if (!Number.isFinite(date.getTime()) || date.getUTCFullYear() > 9999)
          throw new RangeError('TARGET_DATE_OUT_OF_RANGE');
        nextDate = date.toISOString().slice(0, 10);
      }
      return { ...item, next_date: nextDate };
    });
}
export function stageSnapshot(report: StageReport) {
  return JSON.stringify(
    report.items.map((item) => [item.item_id, item.status, item.version, item.target_date]),
  );
}
