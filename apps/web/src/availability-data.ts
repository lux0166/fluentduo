import type { Output } from './api';
import { fullDay, timeLabel } from './dates';
export type Availability = Output<'/api/v1/teacher-availabilities/{id}'>;
export const availabilityFields = {
  starts_at: 'Chọn ngày và giờ bắt đầu hợp lệ.',
  ends_at: 'Chọn ngày và giờ kết thúc hợp lệ.',
};
export function localAvailabilityTime(value: string) {
  const local = new Date(Date.parse(value) + 7 * 60 * 60 * 1000).toISOString().slice(0, 23);
  return local.endsWith(':00.000')
    ? local.slice(0, 16)
    : local.endsWith('.000')
      ? local.slice(0, 19)
      : local;
}
export function availabilityTimeLabel(value: string) {
  return fullDay(value) + ' · ' + timeLabel(value);
}
export function availabilityInput(
  values: { starts_at: string; ends_at: string },
  initial?: Availability | undefined,
) {
  const errors: Record<string, string> = {};
  const start = Date.parse(values.starts_at + '+07:00'),
    end = Date.parse(values.ends_at + '+07:00');
  if (!Number.isFinite(start)) errors.starts_at = availabilityFields.starts_at;
  if (!Number.isFinite(end)) errors.ends_at = availabilityFields.ends_at;
  else if (Number.isFinite(start) && end <= start)
    errors.ends_at = 'Giờ kết thúc phải sau giờ bắt đầu.';
  else if (end - start > 30 * 86_400_000)
    errors.ends_at = 'Khoảng giờ rảnh không được dài quá 30 ngày.';
  const body = Object.keys(errors).length
    ? undefined
    : {
        starts_at:
          initial && values.starts_at === localAvailabilityTime(initial.starts_at)
            ? initial.starts_at
            : new Date(start).toISOString(),
        ends_at:
          initial && values.ends_at === localAvailabilityTime(initial.ends_at)
            ? initial.ends_at
            : new Date(end).toISOString(),
      };
  return { errors, body };
}
