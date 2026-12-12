import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { IconAlertTriangle, IconCalendarOff, IconCopy, IconRepeat } from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import {
  loadScheduleLimits,
  localDateTimeToIsoInTimezone,
  type Availability,
} from './availability-data';
import { errorCode, errorMessage } from './copy';
import {
  DAY_MS,
  fullDay,
  getUserTimezone,
  midnight,
  shiftDay,
  timeRange,
  timezoneDisplayLabel,
  weekStart,
} from './dates';
import { Empty, Field, LoadState, Modal, Notice } from './ui';

type BatchTab = 'copy' | 'recurring' | 'block';
type BatchPreviewResponse = Output<'/api/v1/teacher-availabilities/batch/preview', 'post', 200>;
type BatchApplyResponse = Output<'/api/v1/teacher-availabilities/batch', 'post', 201>;
type BlockDayResponse = Output<'/api/v1/teacher-availabilities/block-day', 'post', 200>;

const WEEKDAY_OPTIONS = [
  { offset: 0, label: 'T2' },
  { offset: 1, label: 'T3' },
  { offset: 2, label: 'T4' },
  { offset: 3, label: 'T5' },
  { offset: 4, label: 'T6' },
  { offset: 5, label: 'T7' },
  { offset: 6, label: 'CN' },
] as const;

const WEEK_COUNTS = [2, 4, 8] as const;
const MAX_BATCH_SLOTS = 60;

function parseTimeMinutes(hhmm: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function buildRecurringAvailabilitySlots(params: {
  selectedDays: readonly number[];
  startTime: string;
  endTime: string;
  weeks: number;
  recurringBaseWeek: string;
  timezone?: string | undefined;
  minDurationMinutes?: number | undefined;
}): {
  slots?: Input<'/api/v1/teacher-availabilities/batch'>['slots'];
  error?: string;
} {
  const { selectedDays, startTime, endTime, weeks, recurringBaseWeek } = params;
  const minDurationMinutes =
    typeof params.minDurationMinutes === 'number' &&
    Number.isFinite(params.minDurationMinutes) &&
    params.minDurationMinutes > 0
      ? Math.round(params.minDurationMinutes)
      : 25;
  const tz = params.timezone ?? getUserTimezone();
  if (selectedDays.length === 0) {
    return { error: 'Chọn ít nhất một thứ trong tuần.' };
  }
  const startMin = parseTimeMinutes(startTime);
  const endMin = parseTimeMinutes(endTime);
  if (startMin === null || endMin === null) {
    return { error: 'Nhập giờ bắt đầu và kết thúc hợp lệ (HH:MM).' };
  }
  if (endMin - startMin < minDurationMinutes) {
    return { error: `Mỗi khung giờ rảnh phải dài ít nhất ${minDurationMinutes} phút.` };
  }
  const sortedOffsets = [...selectedDays].sort((a, b) => a - b);
  const total = sortedOffsets.length * weeks;
  if (total > MAX_BATCH_SLOTS) {
    return {
      error: `Số khung giờ dự kiến (${total}) vượt quá giới hạn tối đa ${MAX_BATCH_SLOTS} khung mỗi lần.`,
    };
  }
  const slots: Array<{ starts_at: string; ends_at: string }> = [];
  for (let w = 0; w < weeks; w += 1) {
    for (const offset of sortedOffsets) {
      const day = shiftDay(recurringBaseWeek, w * 7 + offset);
      const startsAt = localDateTimeToIsoInTimezone(`${day}T${startTime}`, tz);
      const endsAt = localDateTimeToIsoInTimezone(`${day}T${endTime}`, tz);
      if (!startsAt || !endsAt) {
        return { error: 'Nhập giờ bắt đầu và kết thúc hợp lệ (HH:MM).' };
      }
      slots.push({ starts_at: startsAt, ends_at: endsAt });
    }
  }
  return { slots };
}

export function AvailabilityBatchModal({
  teacherId,
  focusDay,
  weekStartKey,
  currentWeekAvailabilities,
  lessonDetailBase = '/teacher/buoi-hoc',
  close,
  onCompleted,
}: {
  teacherId: string;
  focusDay: string;
  weekStartKey: string;
  currentWeekAvailabilities?: readonly Availability[] | undefined;
  lessonDetailBase?: string | undefined;
  close: () => void;
  onCompleted: (message: string) => void;
}) {
  const [tab, setTab] = useState<BatchTab>('copy');
  const [shiftDays, setShiftDays] = useState<7 | 14>(7);

  const initialWeekdayOffset = useMemo(() => {
    const parsed = Date.parse(focusDay + 'T00:00:00Z');
    return Number.isFinite(parsed) ? (new Date(parsed).getUTCDay() + 6) % 7 : 0;
  }, [focusDay]);

  const [selectedDays, setSelectedDays] = useState<number[]>([initialWeekdayOffset]);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('11:00');
  const [weeks, setWeeks] = useState<2 | 4 | 8>(2);
  const [blockDate, setBlockDate] = useState(focusDay);

  const [preview, setPreview] = useState<BatchPreviewResponse | null>(null);
  const [blockResult, setBlockResult] = useState<BlockDayResponse | null>(null);
  const [validationError, setValidationError] = useState('');
  const [didBlockMutate, setDidBlockMutate] = useState(false);
  const [lastBlockSummary, setLastBlockSummary] = useState('');

  const action = useAction();

  const weekLoad = useLoad(
    currentWeekAvailabilities
      ? 'batch-modal:provided'
      : 'batch-modal:week:' + teacherId + ':' + weekStartKey,
    (signal) => {
      if (currentWeekAvailabilities) return Promise.resolve(currentWeekAvailabilities);
      return collectPages<Availability>(
        '/teacher-availabilities',
        {
          teacher_id: teacherId,
          from: midnight(weekStartKey),
          to: midnight(shiftDay(weekStartKey, 7)),
        },
        signal,
      );
    },
  );

  const sourceWeekSlots = useMemo(
    () =>
      currentWeekAvailabilities ?? (weekLoad.result.state === 'ready' ? weekLoad.result.data : []),
    [currentWeekAvailabilities, weekLoad.result],
  );

  const copySlots = useMemo(
    () =>
      sourceWeekSlots.slice(0, MAX_BATCH_SLOTS).map((row) => ({
        starts_at: new Date(Date.parse(row.starts_at) + shiftDays * DAY_MS).toISOString(),
        ends_at: new Date(Date.parse(row.ends_at) + shiftDays * DAY_MS).toISOString(),
      })),
    [sourceWeekSlots, shiftDays],
  );

  const recurringBaseWeek = useMemo(() => weekStart(focusDay), [focusDay]);
  const viewerTimezone = getUserTimezone();
  const timezoneLabel = timezoneDisplayLabel(viewerTimezone);
  const limitsLoad = useLoad('availability-batch:limits', (signal) =>
    loadScheduleLimits(signal).catch(() => null),
  );
  const minDurationMinutes =
    limitsLoad.result.state === 'ready' &&
    limitsLoad.result.data &&
    typeof limitsLoad.result.data.min_availability_ms === 'number' &&
    limitsLoad.result.data.min_availability_ms > 0
      ? Math.round(limitsLoad.result.data.min_availability_ms / 60_000)
      : undefined;

  function buildRecurringSlots(): {
    slots?: Input<'/api/v1/teacher-availabilities/batch'>['slots'];
    error?: string;
  } {
    return buildRecurringAvailabilitySlots({
      selectedDays,
      startTime,
      endTime,
      weeks,
      recurringBaseWeek,
      timezone: viewerTimezone,
      minDurationMinutes,
    });
  }

  function handleTabChange(nextTab: BatchTab) {
    setTab(nextTab);
    setPreview(null);
    setValidationError('');
    action.clearError();
  }

  function handleClose() {
    if (didBlockMutate) {
      onCompleted(lastBlockSummary || 'Đã cập nhật giờ rảnh.');
      return;
    }
    close();
  }

  async function runPreview(slots: Input<'/api/v1/teacher-availabilities/batch/preview'>['slots']) {
    setValidationError('');
    await action.run(
      async () => {
        const res = await request<BatchPreviewResponse>('/teacher-availabilities/batch/preview', {
          method: 'POST',
          body: { teacher_id: teacherId, slots },
        });
        setPreview(res);
      },
      (error) => errorMessage(error),
    );
  }

  async function runApply(
    slots: Input<'/api/v1/teacher-availabilities/batch'>['slots'],
    verb: string,
  ) {
    setValidationError('');
    await action.run(
      async () => {
        const res = await action.send<BatchApplyResponse>(
          '/teacher-availabilities/batch',
          { method: 'POST', body: { teacher_id: teacherId, slots } },
          true,
        );
        const skipped = res.skipped_overlap_count + res.skipped_past_count;
        const msg =
          skipped > 0
            ? `Đã ${verb} ${res.created_count} khung giờ rảnh (bỏ qua ${skipped} khung trùng hoặc quá khứ).`
            : `Đã ${verb} ${res.created_count} khung giờ rảnh.`;
        onCompleted(msg);
      },
      (error) => {
        const code = errorCode(error);
        if (code === 'BATCH_LIMIT_EXCEEDED' || code === 'INVALID_TIME_RANGE') {
          return errorMessage(error);
        }
        return errorMessage(error);
      },
    );
  }

  const renderPreviewSummary = (data: BatchPreviewResponse) => (
    <div className="batch-preview-summary" role="status" aria-live="polite">
      <div className="batch-preview-pills">
        <span className="pill positive">{data.created_count} khung sẽ tạo</span>
        <span className="pill">{data.skipped_overlap_count} bỏ qua do trùng</span>
        <span className="pill">{data.skipped_past_count} bỏ qua quá khứ</span>
      </div>
      {data.created_count === 0 && (
        <p className="muted">Không có khung giờ mới nào hợp lệ để tạo.</p>
      )}
    </div>
  );

  return (
    <Modal
      title="Mở lịch rảnh hàng loạt"
      close={handleClose}
      busy={action.busy}
      initialFocusId="batch-tab-copy"
    >
      <div
        className="teacher-tab-strip batch-modal-tabs"
        role="tablist"
        aria-label="Chế độ mở lịch hàng loạt"
      >
        <button
          id="batch-tab-copy"
          type="button"
          role="tab"
          aria-selected={tab === 'copy'}
          className={'teacher-tab-btn' + (tab === 'copy' ? ' is-active' : '')}
          disabled={action.busy}
          onClick={() => handleTabChange('copy')}
        >
          <IconCopy size={15} aria-hidden="true" /> Sao chép tuần sau
        </button>
        <button
          id="batch-tab-recurring"
          type="button"
          role="tab"
          aria-selected={tab === 'recurring'}
          className={'teacher-tab-btn' + (tab === 'recurring' ? ' is-active' : '')}
          disabled={action.busy}
          onClick={() => handleTabChange('recurring')}
        >
          <IconRepeat size={15} aria-hidden="true" /> Lặp lại theo tuần
        </button>
        <button
          id="batch-tab-block"
          type="button"
          role="tab"
          aria-selected={tab === 'block'}
          className={'teacher-tab-btn' + (tab === 'block' ? ' is-active' : '')}
          disabled={action.busy}
          onClick={() => handleTabChange('block')}
        >
          <IconCalendarOff size={15} aria-hidden="true" /> Chặn ngày nghỉ
        </button>
      </div>

      {tab === 'copy' && (
        <div role="tabpanel" aria-labelledby="batch-tab-copy" className="batch-tab-panel">
          {!currentWeekAvailabilities && weekLoad.result.state !== 'ready' ? (
            <LoadState
              {...(weekLoad.result.state === 'error' && {
                message: weekLoad.result.message,
                retry: weekLoad.reload,
              })}
            />
          ) : sourceWeekSlots.length === 0 ? (
            <Empty>Tuần hiện tại chưa có khung giờ rảnh nào để sao chép.</Empty>
          ) : (
            <>
              <p className="muted">
                Sao chép {Math.min(sourceWeekSlots.length, MAX_BATCH_SLOTS)} khung giờ rảnh từ tuần{' '}
                {weekStartKey} sang tuần tiếp theo ({timezoneLabel}).
              </p>
              <Field id="batch-copy-shift" label="Sao chép sang">
                <select
                  id="batch-copy-shift"
                  value={String(shiftDays)}
                  disabled={action.busy}
                  onChange={(event) => {
                    setShiftDays(Number(event.target.value) === 14 ? 14 : 7);
                    setPreview(null);
                  }}
                >
                  <option value="7">1 tuần sau (+7 ngày)</option>
                  <option value="14">2 tuần sau (+14 ngày)</option>
                </select>
              </Field>
              {sourceWeekSlots.length > MAX_BATCH_SLOTS && (
                <Notice error>
                  Tuần này có {sourceWeekSlots.length} khung, hệ thống chỉ xử lý tối đa{' '}
                  {MAX_BATCH_SLOTS} khung đầu tiên mỗi lần.
                </Notice>
              )}
              {preview && renderPreviewSummary(preview)}
              {validationError && <Notice error>{validationError}</Notice>}
              {action.error && <Notice error>{action.error}</Notice>}
              <div className="form-actions">
                <button
                  type="button"
                  className="button secondary"
                  disabled={action.busy}
                  onClick={handleClose}
                >
                  Đóng
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={action.busy}
                  onClick={() => void runPreview(copySlots)}
                >
                  {action.busy && !preview ? 'Đang xem trước…' : 'Xem trước sao chép'}
                </button>
                {preview && preview.created_count > 0 && (
                  <button
                    type="button"
                    className="button primary"
                    disabled={action.busy}
                    onClick={() => void runApply(copySlots, 'sao chép')}
                  >
                    {action.busy ? 'Đang áp dụng…' : 'Áp dụng sao chép'}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'recurring' && (
        <div role="tabpanel" aria-labelledby="batch-tab-recurring" className="batch-tab-panel">
          <p className="muted">
            Tạo khung giờ rảnh lặp lại theo múi giờ {timezoneLabel} từ tuần {recurringBaseWeek} (tối
            đa {MAX_BATCH_SLOTS} khung).
          </p>
          <fieldset className="batch-weekdays-fieldset">
            <legend>Các ngày trong tuần</legend>
            <div className="batch-weekday-grid">
              {WEEKDAY_OPTIONS.map((opt) => {
                const active = selectedDays.includes(opt.offset);
                return (
                  <button
                    key={opt.offset}
                    type="button"
                    aria-pressed={active}
                    className={'batch-weekday-btn' + (active ? ' is-selected' : '')}
                    disabled={action.busy}
                    onClick={() => {
                      setPreview(null);
                      setValidationError('');
                      setSelectedDays((prev) =>
                        prev.includes(opt.offset)
                          ? prev.filter((d) => d !== opt.offset)
                          : [...prev, opt.offset],
                      );
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="batch-time-grid">
            <Field id="batch-recurring-start" label={`Bắt đầu (${timezoneLabel})`}>
              <input
                id="batch-recurring-start"
                type="time"
                value={startTime}
                disabled={action.busy}
                onChange={(event) => {
                  setStartTime(event.target.value);
                  setPreview(null);
                  setValidationError('');
                }}
              />
            </Field>
            <Field id="batch-recurring-end" label={`Kết thúc (${timezoneLabel})`}>
              <input
                id="batch-recurring-end"
                type="time"
                value={endTime}
                disabled={action.busy}
                onChange={(event) => {
                  setEndTime(event.target.value);
                  setPreview(null);
                  setValidationError('');
                }}
              />
            </Field>
            <Field id="batch-recurring-weeks" label="Số tuần lặp">
              <select
                id="batch-recurring-weeks"
                value={String(weeks)}
                disabled={action.busy}
                onChange={(event) => {
                  const val = Number(event.target.value);
                  setWeeks(val === 8 ? 8 : val === 4 ? 4 : 2);
                  setPreview(null);
                  setValidationError('');
                }}
              >
                {WEEK_COUNTS.map((count) => (
                  <option key={count} value={String(count)}>
                    {count} tuần
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {preview && renderPreviewSummary(preview)}
          {validationError && <Notice error>{validationError}</Notice>}
          {action.error && <Notice error>{action.error}</Notice>}

          <div className="form-actions">
            <button
              type="button"
              className="button secondary"
              disabled={action.busy}
              onClick={handleClose}
            >
              Đóng
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={action.busy}
              onClick={() => {
                const built = buildRecurringSlots();
                if (built.error || !built.slots) {
                  setValidationError(built.error ?? 'Dữ liệu không hợp lệ.');
                  return;
                }
                void runPreview(built.slots);
              }}
            >
              {action.busy && !preview ? 'Đang xem trước…' : 'Xem trước lịch lặp'}
            </button>
            {preview && preview.created_count > 0 && (
              <button
                type="button"
                className="button primary"
                disabled={action.busy}
                onClick={() => {
                  const built = buildRecurringSlots();
                  if (built.error || !built.slots) {
                    setValidationError(built.error ?? 'Dữ liệu không hợp lệ.');
                    return;
                  }
                  void runApply(built.slots, 'tạo');
                }}
              >
                {action.busy ? 'Đang áp dụng…' : 'Áp dụng lịch lặp'}
              </button>
            )}
          </div>
        </div>
      )}

      {tab === 'block' && (
        <div role="tabpanel" aria-labelledby="batch-tab-block" className="batch-tab-panel">
          <p className="muted">
            Xóa toàn bộ khung giờ rảnh còn trống trong một ngày ({timezoneLabel}). Các khung đã có
            buổi học hoặc kéo dài qua nửa đêm sẽ được giữ nguyên và liệt kê bên dưới.
          </p>
          <Field id="block-day-date" label={`Ngày nghỉ (${timezoneLabel})`}>
            <input
              id="block-day-date"
              type="date"
              value={blockDate}
              disabled={action.busy}
              onChange={(event) => {
                setBlockDate(event.target.value);
                setBlockResult(null);
                setValidationError('');
              }}
            />
          </Field>

          {validationError && <Notice error>{validationError}</Notice>}
          {action.error && <Notice error>{action.error}</Notice>}

          {blockResult && (
            <div className="batch-block-result" role="status" aria-live="polite">
              <div className="batch-preview-pills">
                <span className="pill positive">
                  Đã xóa {blockResult.deleted_ids.length} khung trống
                </span>
                <span className="pill">
                  Giữ {blockResult.skipped_with_lessons.length} khung có buổi học
                </span>
                {blockResult.skipped_spanning_midnight.length > 0 && (
                  <span className="pill">
                    Giữ {blockResult.skipped_spanning_midnight.length} khung qua nửa đêm
                  </span>
                )}
              </div>

              {blockResult.booked_lessons.length > 0 && (
                <div className="batch-booked-warning">
                  <p className="batch-warning-title">
                    <IconAlertTriangle size={16} aria-hidden="true" /> Có{' '}
                    {blockResult.booked_lessons.length} buổi học đã đặt trong ngày này — hệ thống
                    không tự động hủy buổi học. Hãy mở từng buổi để xử lý nếu cần:
                  </p>
                  <ul className="batch-booked-list">
                    {blockResult.booked_lessons.map((item) => (
                      <li key={item.id}>
                        <span>
                          <strong>{item.student_name}</strong> · {fullDay(item.starts_at)} ·{' '}
                          {timeRange(item.starts_at, item.ends_at)}
                        </span>
                        <Link
                          className="text-link"
                          to={`${lessonDetailBase}/${item.id}`}
                          onClick={() => {
                            if (didBlockMutate) {
                              onCompleted(lastBlockSummary || 'Đã cập nhật giờ rảnh.');
                            } else {
                              close();
                            }
                          }}
                        >
                          Xem buổi học
                        </Link>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="form-actions">
            {blockResult ? (
              <button type="button" className="button primary" onClick={handleClose}>
                Hoàn tất
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="button secondary"
                  disabled={action.busy}
                  onClick={handleClose}
                >
                  Đóng
                </button>
                <button
                  type="button"
                  className="button destructive"
                  disabled={action.busy}
                  onClick={() => {
                    if (!/^\d{4}-\d{2}-\d{2}$/.test(blockDate)) {
                      setValidationError('Chọn ngày nghỉ hợp lệ.');
                      return;
                    }
                    setValidationError('');
                    void action.run(async () => {
                      const res = await action.send<BlockDayResponse>(
                        '/teacher-availabilities/block-day',
                        {
                          method: 'POST',
                          body: { teacher_id: teacherId, date: blockDate },
                        },
                        true,
                      );
                      setBlockResult(res);
                      if (res.deleted_ids.length > 0) {
                        setDidBlockMutate(true);
                        setLastBlockSummary(
                          `Đã chặn ngày nghỉ ${res.date} (xóa ${res.deleted_ids.length} khung trống).`,
                        );
                      }
                    });
                  }}
                >
                  {action.busy ? 'Đang xử lý…' : 'Chặn ngày nghỉ'}
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
