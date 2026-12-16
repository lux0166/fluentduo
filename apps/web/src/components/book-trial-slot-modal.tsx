import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBrightnessUp,
  IconMoon,
  IconSun,
  IconSunset2,
  IconX,
} from '@tabler/icons-react';
import { ApiError, request, useAction, useLoad } from '../api';
import type { Output, Slot } from '../api';
import { loadScheduleLimits, resolveSlotQueryRangeMs } from '../availability-data';
import {
  dateKeyInTimezone,
  fullDayInTimezone,
  getUserTimezone,
  midnightInTimezone,
  shiftDay,
  timeLabelInTimezone,
  timeRangeInTimezone,
  timezoneDisplayLabel,
  VIETNAM_TIMEZONE,
} from '../dates';
import { invalidateFirstConversationCache } from '../first-conversation-data';
import { cn } from '../lib/utils';
import { isMotionReduced, subscribeMotion } from '../motion';
import { invalidateStudentPceRoadmapCache } from '../pce/pce-data';
import { markStudentEnrolled } from '../student-enrollment-gate';
import { formatCompactTrialDay, groupSlotsByDay } from '../trial-offer';
import { LoadState, Notice } from '../ui';
import { TeacherAvatar } from './teacher-avatar';

type EnrollmentRequest = Output<'/api/v1/student/enrollment-request', 'post', 201>;

export type TimeOfDayPeriod = 'morning' | 'afternoon' | 'evening' | 'late_night';

export interface TimeOfDaySlotBucket<T extends { starts_at: string }> {
  period: TimeOfDayPeriod;
  label: string;
  slots: T[];
}

const TIME_OF_DAY_META: ReadonlyArray<{
  period: TimeOfDayPeriod;
  label: string;
}> = [
  { period: 'morning', label: 'Sáng' },
  { period: 'afternoon', label: 'Chiều' },
  { period: 'evening', label: 'Tối' },
  { period: 'late_night', label: 'Đêm muộn' },
];

function hourInTimezone(iso: string, tz: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: tz,
      hour: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(iso));
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    return h === 24 ? 0 : h;
  } catch {
    return new Date(iso).getUTCHours();
  }
}

export function classifySlotTimeOfDay(iso: string, tz: string): TimeOfDayPeriod {
  const hour = hourInTimezone(iso, tz);
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 18) return 'afternoon';
  if (hour >= 18) return 'evening';
  return 'late_night';
}

export function groupSlotsByTimeOfDay<T extends { starts_at: string }>(
  slots: readonly T[],
  tz: string,
): TimeOfDaySlotBucket<T>[] {
  const buckets: Record<TimeOfDayPeriod, T[]> = {
    morning: [],
    afternoon: [],
    evening: [],
    late_night: [],
  };
  for (const slot of slots) {
    buckets[classifySlotTimeOfDay(slot.starts_at, tz)].push(slot);
  }
  return TIME_OF_DAY_META.filter(({ period }) => buckets[period].length > 0).map(
    ({ period, label }) => ({
      period,
      label,
      slots: buckets[period],
    }),
  );
}

export function pickPreferredSlotForDay<T extends { starts_at: string }>(
  slots: readonly T[],
  tz: string,
): T | null {
  if (!slots.length) return null;
  const daytime = slots.find((slot) => classifySlotTimeOfDay(slot.starts_at, tz) !== 'late_night');
  return daytime ?? slots[0] ?? null;
}

export function buildTrialWeekRangeLabel(startDayKey: string, endDayKey: string): string {
  const startDay = startDayKey.slice(8, 10);
  const startMonth = startDayKey.slice(5, 7);
  const endDay = endDayKey.slice(8, 10);
  const endMonth = endDayKey.slice(5, 7);
  const endYear = endDayKey.slice(0, 4);
  if (startMonth === endMonth) {
    return `${startDay} – ${endDay}/${endMonth}, ${endYear}`;
  }
  return `${startDay}/${startMonth} – ${endDay}/${endMonth}, ${endYear}`;
}

function shortWeekdayLabel(dayKey: string, tz: string): string {
  try {
    const raw = new Intl.DateTimeFormat('vi-VN', {
      timeZone: tz,
      weekday: 'short',
    }).format(new Date(midnightInTimezone(dayKey, tz)));
    return raw.replace(/^Th\s+/i, 'T');
  } catch {
    return '';
  }
}

function PeriodIcon({ period }: { period: TimeOfDayPeriod }) {
  if (period === 'morning') {
    return <IconSun size={16} className="text-primary" aria-hidden="true" />;
  }
  if (period === 'afternoon') {
    return <IconBrightnessUp size={16} className="text-primary" aria-hidden="true" />;
  }
  if (period === 'evening') {
    return <IconSunset2 size={16} className="text-primary" aria-hidden="true" />;
  }
  return <IconMoon size={16} className="text-muted-foreground" aria-hidden="true" />;
}

export function TrialWeekSlotPicker({
  slots,
  viewerTimezone,
  selectedDay,
  selectedSlotKey,
  busy = false,
  onSelectDay,
  onSelectSlot,
}: {
  slots: readonly Slot[];
  viewerTimezone: string;
  selectedDay: string;
  selectedSlotKey: string;
  busy?: boolean;
  onSelectDay: (dayKey: string, defaultSlot: Slot | null) => void;
  onSelectSlot: (dayKey: string, slot: Slot) => void;
}) {
  const groupedDays = useMemo(
    () => groupSlotsByDay(slots, viewerTimezone, 31),
    [slots, viewerTimezone],
  );
  const slotsByDay = useMemo(
    () => new Map(groupedDays.map((group) => [group.dayKey, group.slots])),
    [groupedDays],
  );

  const anchorDayKey = useMemo(() => {
    const first = groupedDays[0]?.dayKey;
    return first && /^\d{4}-\d{2}-\d{2}$/.test(first)
      ? first
      : dateKeyInTimezone(new Date(), viewerTimezone);
  }, [groupedDays, viewerTimezone]);

  const maxWeekOffset = useMemo(() => {
    const last = groupedDays[groupedDays.length - 1]?.dayKey;
    if (!last || !/^\d{4}-\d{2}-\d{2}$/.test(last)) return 0;
    const diffDays = Math.max(
      0,
      Math.floor(
        (Date.parse(`${last}T00:00:00Z`) - Date.parse(`${anchorDayKey}T00:00:00Z`)) / 86_400_000,
      ),
    );
    return Math.min(4, Math.floor(diffDays / 7));
  }, [groupedDays, anchorDayKey]);

  const [weekOffset, setWeekOffset] = useState(0);

  useEffect(() => {
    if (weekOffset > maxWeekOffset) {
      setWeekOffset(maxWeekOffset);
    }
  }, [weekOffset, maxWeekOffset]);

  const weekDays = useMemo(() => {
    const startKey = shiftDay(anchorDayKey, weekOffset * 7);
    return Array.from({ length: 7 }, (_, index) => {
      const dayKey = shiftDay(startKey, index);
      return {
        dayKey,
        dayNum: dayKey.slice(8, 10),
        weekday: shortWeekdayLabel(dayKey, viewerTimezone),
        slots: slotsByDay.get(dayKey) ?? [],
      };
    });
  }, [anchorDayKey, weekOffset, viewerTimezone, slotsByDay]);

  const activeDayKey = useMemo(() => {
    if (selectedDay && weekDays.some((d) => d.dayKey === selectedDay)) {
      return selectedDay;
    }
    const firstWithSlotsInWeek = weekDays.find((d) => d.slots.length > 0);
    return firstWithSlotsInWeek?.dayKey ?? weekDays[0]?.dayKey ?? anchorDayKey;
  }, [selectedDay, weekDays, anchorDayKey]);

  const activeDaySlots = slotsByDay.get(activeDayKey) ?? [];
  const timeOfDayBuckets = useMemo(
    () => groupSlotsByTimeOfDay(activeDaySlots, viewerTimezone),
    [activeDaySlots, viewerTimezone],
  );

  const startDayKey = weekDays[0]?.dayKey ?? anchorDayKey;
  const endDayKey = weekDays[6]?.dayKey ?? anchorDayKey;
  const rangeLabel = buildTrialWeekRangeLabel(startDayKey, endDayKey);

  function handleShiftWeek(delta: number) {
    const nextOffset = Math.max(0, Math.min(maxWeekOffset, weekOffset + delta));
    if (nextOffset === weekOffset) return;
    setWeekOffset(nextOffset);
    const nextStart = shiftDay(anchorDayKey, nextOffset * 7);
    for (let i = 0; i < 7; i += 1) {
      const candidateKey = shiftDay(nextStart, i);
      const daySlots = slotsByDay.get(candidateKey) ?? [];
      if (daySlots.length > 0) {
        onSelectDay(candidateKey, pickPreferredSlotForDay(daySlots, viewerTimezone));
        return;
      }
    }
    onSelectDay(nextStart, null);
  }

  return (
    <div className="flex flex-col gap-3.5" data-testid="trial-week-slot-picker">
      {/* Week stepper bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          aria-label="Tuần trước"
          disabled={busy || weekOffset === 0}
          onClick={() => handleShiftWeek(-1)}
          className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-foreground transition-colors hover:border-primary/45 hover:bg-learner-accent-soft hover:text-[color:var(--learner-accent-ink)] focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
        >
          <IconArrowLeft size={17} aria-hidden="true" />
        </button>

        <span
          className="text-sm font-bold text-foreground tabular-nums"
          data-testid="trial-popup-week-range"
        >
          {rangeLabel}
        </span>

        <button
          type="button"
          aria-label="Tuần sau"
          disabled={busy || weekOffset >= maxWeekOffset}
          onClick={() => handleShiftWeek(1)}
          className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border bg-card text-foreground transition-colors hover:border-primary/45 hover:bg-learner-accent-soft hover:text-[color:var(--learner-accent-ink)] focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-40"
        >
          <IconArrowRight size={17} aria-hidden="true" />
        </button>
      </div>

      {/* 7-column horizontal weekday strip */}
      <div className="grid grid-cols-7 gap-1" role="group" aria-label="Chọn ngày học thử">
        {weekDays.map((day) => {
          const isSelected = day.dayKey === activeDayKey;
          const hasSlots = day.slots.length > 0;
          return (
            <button
              key={day.dayKey}
              type="button"
              disabled={busy || !hasSlots}
              aria-pressed={isSelected}
              title={fullDayInTimezone(day.dayKey, viewerTimezone)}
              onClick={() =>
                onSelectDay(day.dayKey, pickPreferredSlotForDay(day.slots, viewerTimezone))
              }
              className={cn(
                'flex min-h-14 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed',
                isSelected
                  ? 'text-[color:var(--learner-accent-ink)]'
                  : hasSlots
                    ? 'text-foreground hover:bg-muted/70'
                    : 'text-muted-foreground opacity-40',
              )}
            >
              <span
                className={cn(
                  'text-[11px] font-semibold',
                  isSelected ? 'text-primary' : 'text-muted-foreground',
                )}
              >
                {day.weekday}
              </span>
              <span
                className={cn(
                  'inline-flex h-9 w-9 items-center justify-center rounded-lg border text-sm font-bold tabular-nums',
                  isSelected
                    ? 'border-2 border-primary bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                    : 'border-transparent',
                )}
              >
                {day.dayNum}
              </span>
            </button>
          );
        })}
      </div>

      {/* Timezone notice */}
      <p className="m-0 border-t border-border pt-3 text-xs text-muted-foreground">
        Theo múi giờ của bạn,{' '}
        <span className="font-medium text-foreground">
          {viewerTimezone === VIETNAM_TIMEZONE
            ? 'Asia/Ho_Chi_Minh (GMT+7)'
            : timezoneDisplayLabel(viewerTimezone)}
        </span>
      </p>

      {/* Time-of-day grouped slots */}
      {timeOfDayBuckets.length === 0 ? (
        <p className="m-0 rounded-xl border border-dashed border-border bg-muted/30 px-4 py-6 text-center text-xs text-muted-foreground">
          Ngày này chưa có khung giờ trống. Hãy chọn ngày khác hoặc chuyển sang tuần tiếp theo.
        </p>
      ) : (
        <div
          className="flex max-h-[250px] flex-col gap-4 overflow-y-auto pr-1"
          data-testid="trial-popup-slot-groups"
        >
          {timeOfDayBuckets.map((bucket) => (
            <div key={bucket.period} className="flex flex-col gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-foreground">
                <PeriodIcon period={bucket.period} />
                <span>{bucket.label}</span>
              </div>
              <div
                className="grid grid-cols-3 gap-2"
                role="group"
                aria-label={`Khung giờ buổi ${bucket.label}`}
              >
                {bucket.slots.map((slot) => {
                  const key = `${slot.availability_id}:${slot.starts_at}`;
                  const isChosen = key === selectedSlotKey;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={busy}
                      aria-pressed={isChosen}
                      data-testid="trial-popup-slot-option"
                      title={timeRangeInTimezone(slot.starts_at, slot.ends_at, viewerTimezone)}
                      onClick={() => onSelectSlot(activeDayKey, slot)}
                      className={cn(
                        'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-2 py-2 text-sm font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                        isChosen
                          ? 'border-2 border-primary bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                          : 'border-border bg-card text-foreground hover:border-primary/45 hover:bg-muted/50',
                      )}
                    >
                      {timeLabelInTimezone(slot.starts_at, viewerTimezone)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export interface TrialPopupTeacher {
  id: string;
  display_name: string;
  avatar_url?: string | null | undefined;
  headline?: string | null | undefined;
}

export function BookTrialSlotModal({
  teacher,
  courseId,
  durationMinutes = 60,
  userId,
  initialDay,
  initialSlotKey,
  onConflict,
  onClose,
}: {
  teacher: TrialPopupTeacher;
  courseId: string;
  durationMinutes?: number;
  userId: string;
  initialDay?: string | undefined;
  initialSlotKey?: string | undefined;
  onConflict?: (() => void) | undefined;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const viewerTimezone = getUserTimezone();
  const action = useAction();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [selectedDay, setSelectedDay] = useState(initialDay ?? '');
  const [selectedSlotKey, setSelectedSlotKey] = useState(initialSlotKey ?? '');

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog?.showModal();
    const animation =
      dialog && !isMotionReduced()
        ? dialog.animate(
            { opacity: [0, 1] },
            { duration: 180, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' },
          )
        : undefined;
    const unsubscribe = subscribeMotion(() => {
      if (isMotionReduced()) animation?.cancel();
    });
    return () => {
      unsubscribe();
      animation?.cancel();
      dialog?.close();
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  const slotsLoad = useLoad(
    `book-trial-popup:${teacher.id}:${durationMinutes}`,
    async (signal) => {
      const limits = await loadScheduleLimits(signal).catch(() => null);
      const maxRangeMs = resolveSlotQueryRangeMs(limits) ?? 30 * 86_400_000;
      const now = new Date();
      const query = new URLSearchParams({
        teacher_id: teacher.id,
        duration_minutes: String(durationMinutes),
        from: now.toISOString(),
        to: new Date(now.getTime() + maxRangeMs).toISOString(),
      });
      return request<Slot[]>('/lesson-slots?' + query.toString(), { signal });
    },
    { retainOnReload: true },
  );

  const slots = useMemo(
    () => (slotsLoad.result.state === 'ready' ? slotsLoad.result.data : []),
    [slotsLoad.result],
  );
  const groupedDays = useMemo(
    () => groupSlotsByDay(slots, viewerTimezone, 31),
    [slots, viewerTimezone],
  );

  useEffect(() => {
    if (!groupedDays.length) return;
    const validSelected = slots.find(
      (s) => `${s.availability_id}:${s.starts_at}` === selectedSlotKey,
    );
    if (validSelected) {
      const slotDay = dateKeyInTimezone(validSelected.starts_at, viewerTimezone);
      if (slotDay !== selectedDay) setSelectedDay(slotDay);
      return;
    }
    const targetDayGroup =
      groupedDays.find((d) => d.dayKey === selectedDay) ?? groupedDays[0] ?? null;
    if (!targetDayGroup) return;
    if (targetDayGroup.dayKey !== selectedDay) {
      setSelectedDay(targetDayGroup.dayKey);
    }
    const preferred = pickPreferredSlotForDay(targetDayGroup.slots, viewerTimezone);
    if (preferred) {
      setSelectedSlotKey(`${preferred.availability_id}:${preferred.starts_at}`);
    }
  }, [groupedDays, slots, selectedDay, selectedSlotKey, viewerTimezone]);

  const selectedSlot = useMemo(
    () => slots.find((s) => `${s.availability_id}:${s.starts_at}` === selectedSlotKey) ?? null,
    [slots, selectedSlotKey],
  );
  const selectedSlotDayKey = selectedSlot
    ? dateKeyInTimezone(selectedSlot.starts_at, viewerTimezone)
    : '';

  function handleConfirmBooking() {
    if (!selectedSlot || action.busy) return;
    void action.run(async () => {
      try {
        const saved = await action.send<EnrollmentRequest>(
          '/student/enrollment-request',
          {
            method: 'POST',
            body: {
              course_id: courseId,
              mentor_id: teacher.id,
              request_kind: 'trial',
              initial_slot: {
                availability_id: selectedSlot.availability_id,
                starts_at: selectedSlot.starts_at,
              },
            },
          },
          true,
        );
        invalidateFirstConversationCache();
        invalidateStudentPceRoadmapCache();
        if (saved.enrollment_id) {
          markStudentEnrolled(userId, { silent: true });
          if (saved.booked_lesson_id) {
            void navigate('/student', {
              replace: true,
              state: {
                trialBooked: {
                  lessonId: saved.booked_lesson_id,
                  startsAt: selectedSlot.starts_at,
                  teacherName: teacher.display_name,
                },
              },
            });
          } else {
            void navigate(
              '/student/lich-hoc?ho-so=' + encodeURIComponent(saved.enrollment_id) + '&dat=1',
              { replace: true },
            );
          }
          onClose();
        }
      } catch (caught) {
        if (caught instanceof ApiError && caught.code === 'SLOT_CONFLICT') {
          setSelectedSlotKey('');
          slotsLoad.reload();
          onConflict?.();
        }
        throw caught;
      }
    });
  }

  return (
    <dialog
      ref={dialogRef}
      data-testid="book-trial-slot-modal"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        if (!action.busy) onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget && !action.busy) onClose();
      }}
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(calc(100%-24px),460px)] overflow-hidden rounded-2xl border border-border bg-card p-0 text-card-foreground shadow-2xl backdrop:bg-neutral-950/55"
    >
      <div className="flex max-h-[calc(100dvh-32px)] flex-col">
        {/* Top Teacher Header */}
        <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <TeacherAvatar name={teacher.display_name} avatarUrl={teacher.avatar_url} size="sm" />
            <div className="flex min-w-0 flex-col gap-0.5">
              <h2 id={titleId} className="m-0 text-base font-bold text-foreground">
                Đặt buổi học thử 1–1
              </h2>
              <p className="m-0 truncate text-xs text-muted-foreground">
                Trao đổi trình độ và lộ trình cùng {teacher.display_name}
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Đóng"
            disabled={action.busy}
            onClick={onClose}
            className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <IconX size={20} aria-hidden="true" />
          </button>
        </header>

        {/* Body */}
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          {/* Session Spec Pill Bar */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-muted/70 p-1 text-center text-xs">
            <span className="rounded-lg bg-card px-2.5 py-2 font-semibold text-foreground shadow-xs tabular-nums">
              {durationMinutes} phút · 1–1 trực tiếp
            </span>
            <span className="inline-flex items-center justify-center rounded-lg px-2.5 py-2 font-semibold text-primary">
              Miễn phí · 0 ₫
            </span>
          </div>

          {slotsLoad.result.state === 'loading' ? (
            <LoadState />
          ) : slotsLoad.result.state === 'error' ? (
            <LoadState message={slotsLoad.result.message} retry={slotsLoad.reload} />
          ) : (
            <TrialWeekSlotPicker
              slots={slots}
              viewerTimezone={viewerTimezone}
              selectedDay={selectedDay}
              selectedSlotKey={selectedSlotKey}
              busy={action.busy}
              onSelectDay={(dayKey, defaultSlot) => {
                setSelectedDay(dayKey);
                setSelectedSlotKey(
                  defaultSlot ? `${defaultSlot.availability_id}:${defaultSlot.starts_at}` : '',
                );
                action.clearError();
              }}
              onSelectSlot={(dayKey, slot) => {
                setSelectedDay(dayKey);
                setSelectedSlotKey(`${slot.availability_id}:${slot.starts_at}`);
                action.clearError();
              }}
            />
          )}

          {action.error && <Notice error>{action.error}</Notice>}
        </div>

        {/* Full-Width Pinned Brand Orange CTA Footer */}
        <footer className="border-t border-border bg-card px-5 py-4">
          <button
            type="button"
            data-testid="trial-popup-confirm"
            disabled={action.busy || !selectedSlot}
            onClick={handleConfirmBooking}
            className="inline-flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground disabled:opacity-70"
          >
            <span>
              {action.busy
                ? 'Đang xác nhận đặt lịch…'
                : selectedSlot && selectedSlotDayKey
                  ? `Tiếp tục · ${formatCompactTrialDay(selectedSlotDayKey, viewerTimezone)} lúc ${timeLabelInTimezone(selectedSlot.starts_at, viewerTimezone)}`
                  : 'Chọn khung giờ để tiếp tục'}
            </span>
          </button>
        </footer>
      </div>
    </dialog>
  );
}
