import { useState } from 'react';
import { IconClock } from '@tabler/icons-react';
import { request, useLoad } from './api';
import type { Output } from './api';
import { formatVnd } from './billing-types';
import { dateKeyInTimezone, VIETNAM_TIMEZONE } from './dates';
import { Field, LoadState } from './ui';

type TeachingSummary = Output<'/api/v1/teacher/teaching-summary'>;

const VALID_MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;

export function formatSummaryHours(hours: number): string {
  const rounded = Math.round(hours * 10) / 10;
  if (Number.isInteger(rounded)) return `${rounded}g`;
  return `${String(rounded).replace('.', ',')}g`;
}

export function formatVietnameseMonthLabel(monthKey: string): string {
  const match = VALID_MONTH_PATTERN.exec(monthKey);
  if (!match) return monthKey;
  return `Tháng ${match[2]}/${match[1]}`;
}

export function buildMonthlySummaryOptions(
  currentMonth: string,
  selectedMonth?: string,
  options?: { pastMonths?: number; futureMonths?: number },
): ReadonlyArray<{ value: string; label: string }> {
  const currentMatch = VALID_MONTH_PATTERN.exec(currentMonth);
  const selectedValid =
    selectedMonth && VALID_MONTH_PATTERN.test(selectedMonth) ? selectedMonth : null;
  if (!currentMatch) {
    return selectedValid
      ? [{ value: selectedValid, label: formatVietnameseMonthLabel(selectedValid) }]
      : [];
  }

  const baseIndex = Number(currentMatch[1]) * 12 + (Number(currentMatch[2]) - 1);
  const rawFuture = options?.futureMonths;
  const rawPast = options?.pastMonths;
  const futureMonths =
    typeof rawFuture === 'number' && Number.isFinite(rawFuture)
      ? Math.max(0, Math.trunc(rawFuture))
      : 3;
  const pastMonths =
    typeof rawPast === 'number' && Number.isFinite(rawPast) ? Math.max(0, Math.trunc(rawPast)) : 24;
  const keys = new Set<string>();

  for (let offset = futureMonths; offset >= -pastMonths; offset -= 1) {
    const index = baseIndex + offset;
    const year = Math.floor(index / 12);
    if (year < 1 || year > 9999) continue;
    const monthNum = (index % 12) + 1;
    keys.add(`${String(year).padStart(4, '0')}-${String(monthNum).padStart(2, '0')}`);
  }
  if (selectedValid) {
    keys.add(selectedValid);
  }

  return Array.from(keys)
    .sort((a, b) => b.localeCompare(a))
    .map((value) => ({ value, label: formatVietnameseMonthLabel(value) }));
}

export function TeacherMonthlySummary() {
  const currentMonth = dateKeyInTimezone(new Date(), VIETNAM_TIMEZONE).slice(0, 7);
  const [month, setMonth] = useState(currentMonth);
  const validMonth = VALID_MONTH_PATTERN.test(month);
  const monthOptions = buildMonthlySummaryOptions(currentMonth, month);

  const { result, reload } = useLoad(
    'teacher:teaching-summary:' + (validMonth ? month : 'invalid'),
    (signal) => {
      if (!validMonth) return Promise.resolve(null);
      return request<TeachingSummary>(
        '/teacher/teaching-summary?' + new URLSearchParams({ month }),
        { signal },
      );
    },
  );

  const summary = result.state === 'ready' ? result.data : null;

  return (
    <section
      className="panel section-gap teacher-monthly-summary"
      aria-labelledby="monthly-summary-title"
    >
      <div className="panel-heading">
        <div>
          <h2 id="monthly-summary-title">
            <IconClock size={18} aria-hidden="true" /> Tổng kết giảng dạy theo tháng
          </h2>
          <p className="muted">Giờ Việt Nam · Số liệu vận hành (không bao gồm đánh giá học viên)</p>
        </div>
        <div className="monthly-summary-month">
          <Field id="monthly-summary-month" label="Tháng (giờ Việt Nam)">
            <select
              id="monthly-summary-month"
              value={month}
              onChange={(event) => setMonth(event.target.value)}
            >
              {monthOptions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      {!validMonth ? (
        <p className="muted">Chọn tháng hợp lệ theo định dạng YYYY-MM.</p>
      ) : result.state === 'loading' ? (
        <LoadState />
      ) : result.state === 'error' ? (
        <div className="monthly-summary-error">
          <p className="muted">Chưa tải được tổng kết tháng: {result.message}</p>
          <button type="button" className="button secondary" onClick={reload}>
            Thử lại tổng kết tháng
          </button>
        </div>
      ) : (
        summary && (
          <>
            <dl className="monthly-summary-grid">
              <div className="monthly-summary-card">
                <dt>Buổi đã dạy</dt>
                <dd>{summary.completed_lessons}</dd>
              </div>
              <div className="monthly-summary-card">
                <dt>Giờ đã dạy</dt>
                <dd>{formatSummaryHours(summary.taught_hours)}</dd>
              </div>
              <div className="monthly-summary-card">
                <dt>Buổi sắp tới ({formatSummaryHours(summary.upcoming_booked_hours)})</dt>
                <dd>{summary.upcoming_scheduled_lessons}</dd>
              </div>
              <div
                className={
                  'monthly-summary-card' +
                  (summary.completed_missing_notes > 0 ? ' is-attention' : '')
                }
              >
                <dt>Thiếu tổng kết</dt>
                <dd>{summary.completed_missing_notes}</dd>
              </div>
              {summary.hourly_rate_vnd !== undefined && (
                <div className="monthly-summary-card">
                  <dt>Thù lao tạm tính</dt>
                  <dd>
                    {summary.estimated_payout_vnd !== undefined
                      ? formatVnd(summary.estimated_payout_vnd)
                      : '—'}
                  </dd>
                  <span className="monthly-summary-sub">
                    {formatVnd(summary.hourly_rate_vnd)}/giờ
                  </span>
                </div>
              )}
            </dl>
            {(summary.overdue_unconfirmed_lessons > 0 ||
              summary.no_show_lessons > 0 ||
              summary.cancelled_lessons > 0) && (
              <p className="muted monthly-summary-footnote">
                Khác trong tháng: {summary.overdue_unconfirmed_lessons} buổi chờ xác nhận kết thúc ·{' '}
                {summary.no_show_lessons} buổi vắng · {summary.cancelled_lessons} buổi đã hủy.
              </p>
            )}
          </>
        )
      )}
    </section>
  );
}
