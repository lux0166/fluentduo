import { useState } from 'react';
import { request, useAction, useLoad } from './api';
import type { Input, Lesson, Output, Slot } from './api';
import { buildWeekSlotQueryWindow, countWeekSlotsByDay, WeekDayGrid } from './booking-calendar';
import { errorCode, errorMessage } from './copy';
import {
  dateKey,
  getUserTimezone,
  shiftDay,
  timeRange,
  timeRangeInTimezone,
  timezoneDisplayLabel,
  weekStart,
} from './dates';
import { invalidateTeachersCache, loadTeachers } from './enrollments';
import { Empty, Field, LoadState, Modal, Notice, WeekControls } from './ui';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import './scheduling.css';

type RescheduledResult = Output<'/api/v1/lessons/{id}/reschedules', 'post', 201>;

export function isCurrentLessonSlot(
  slot: Pick<Slot, 'availability_id' | 'starts_at'>,
  lesson: Pick<Lesson, 'availability_id' | 'starts_at'>,
): boolean {
  if (slot.availability_id !== lesson.availability_id) return false;
  if (slot.starts_at === lesson.starts_at) return true;
  const slotMs = Date.parse(slot.starts_at);
  const lessonMs = Date.parse(lesson.starts_at);
  return Number.isFinite(slotMs) && Number.isFinite(lessonMs) && slotMs === lessonMs;
}

export function filterSelectableRescheduleSlots<
  T extends Pick<Slot, 'availability_id' | 'starts_at'>,
>(slots: readonly T[], lesson: Pick<Lesson, 'availability_id' | 'starts_at'>): T[] {
  return slots.filter((slot) => !isCurrentLessonSlot(slot, lesson));
}

export function RescheduleSlotGrid({
  daySlots,
  lesson,
  selectedSlot,
  busy,
  viewerTimezone,
  teacherTimezone,
  onSelect,
}: {
  daySlots: readonly Slot[];
  lesson: Pick<Lesson, 'availability_id' | 'starts_at'>;
  selectedSlot?: Slot | undefined;
  busy: boolean;
  viewerTimezone: string;
  teacherTimezone?: string | undefined;
  onSelect: (slot: Slot) => void;
}) {
  const hasSelectable = daySlots.some((time) => !isCurrentLessonSlot(time, lesson));
  return (
    <div className="flex flex-col gap-2">
      <div className="time-grid" role="group" aria-label="Khung giờ đổi lịch">
        {daySlots.map((time) => {
          const isCurrent = isCurrentLessonSlot(time, lesson);
          if (isCurrent) {
            return (
              <div
                key={time.availability_id + time.starts_at}
                data-current-slot="true"
                aria-disabled="true"
                className="inline-flex h-auto cursor-not-allowed flex-col items-center justify-center rounded-md border border-dashed border-border bg-muted/50 px-3 py-1.5 text-center text-xs text-muted-foreground tabular-nums opacity-75"
              >
                <span>{timeRange(time.starts_at, time.ends_at)}</span>
                <span className="text-[11px] font-medium">Giờ hiện tại</span>
                {teacherTimezone && teacherTimezone !== viewerTimezone && (
                  <span className="text-[11px] font-normal opacity-80">
                    GV: {timeRangeInTimezone(time.starts_at, time.ends_at, teacherTimezone)}
                  </span>
                )}
              </div>
            );
          }
          const chosen =
            selectedSlot?.availability_id === time.availability_id &&
            selectedSlot.starts_at === time.starts_at;
          return (
            <Button
              key={time.availability_id + time.starts_at}
              type="button"
              variant={chosen ? 'default' : 'outline'}
              className="h-auto flex-col py-1.5 tabular-nums"
              aria-pressed={chosen}
              disabled={busy}
              onClick={() => onSelect(time)}
            >
              <span>{timeRange(time.starts_at, time.ends_at)}</span>
              {teacherTimezone && teacherTimezone !== viewerTimezone && (
                <span className="text-[11px] font-normal opacity-80">
                  GV: {timeRangeInTimezone(time.starts_at, time.ends_at, teacherTimezone)}
                </span>
              )}
            </Button>
          );
        })}
      </div>
      {!hasSelectable && (
        <p className="m-0 text-xs text-muted-foreground">
          Ngày này chỉ còn khung giờ hiện tại. Hãy chọn ngày khác để đổi lịch.
        </p>
      )}
    </div>
  );
}

export function RescheduleModal({
  lesson,
  onClose,
  onOutdated,
  onRescheduled,
}: {
  lesson: Lesson;
  onClose: () => void;
  onOutdated?: () => void;
  onRescheduled: (next: RescheduledResult) => void;
}) {
  const today = dateKey(lesson.actions?.earliest_slot);
  const limit = dateKey(lesson.actions?.latest_slot);
  const fixedTeacher = lesson.actions?.reschedule_teacher_id;
  const lessonDay = dateKey(lesson.starts_at);
  const initialDay = lessonDay >= today && lessonDay <= limit ? lessonDay : today;
  const [teacherId, setTeacherId] = useState(fixedTeacher ?? lesson.teacher_id);
  const [start, setStart] = useState(() => weekStart(initialDay));
  const [day, setDay] = useState(initialDay);
  const [selectedSlot, setSelectedSlot] = useState<Slot>();
  const [reason, setReason] = useState('');
  const action = useAction();
  const viewerTimezone = getUserTimezone();
  const teachers = useLoad('reschedule-teachers:' + lesson.id, loadTeachers);
  const slots = useLoad(
    'reschedule-slots:' + lesson.id + ':' + teacherId + ':' + start + ':' + viewerTimezone,
    (signal) => {
      const window = buildWeekSlotQueryWindow(start, viewerTimezone);
      const search = new URLSearchParams({
        teacher_id: teacherId,
        lesson_id: lesson.id,
        from: window.from,
        to: window.to,
      });
      return request<Slot[]>('/lesson-slots?' + search.toString(), { signal });
    },
  );
  const activeTeacher =
    teachers.result.state === 'ready'
      ? teachers.result.data.find((row) => row.id === teacherId)
      : undefined;
  const selectableSlots =
    slots.result.state === 'ready'
      ? filterSelectableRescheduleSlots(slots.result.data, lesson)
      : undefined;
  const slotCounts = selectableSlots
    ? countWeekSlotsByDay(selectableSlots, start, today, limit, viewerTimezone)
    : undefined;
  const daySlots =
    slots.result.state === 'ready'
      ? slots.result.data.filter((time) => dateKey(time.starts_at) === day)
      : [];

  return (
    <Modal title="Đổi giờ học" busy={action.busy} close={onClose}>
      <form
        className="flex max-h-[calc(100dvh-160px)] flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!selectedSlot || isCurrentLessonSlot(selectedSlot, lesson)) return;
          void action.run(
            async () => {
              const body: Input<'/api/v1/lessons/{id}/reschedules'> = {
                availability_id: selectedSlot.availability_id,
                starts_at: selectedSlot.starts_at,
                version: lesson.version,
                reason: reason.trim(),
              };
              const next = await action.send<RescheduledResult>(
                '/lessons/' + lesson.id + '/reschedules',
                { method: 'POST', body },
                true,
              );
              onRescheduled(next);
            },
            (error) => {
              const code = errorCode(error);
              if (
                onOutdated &&
                [
                  'VERSION_CONFLICT',
                  'INVALID_STATE',
                  'RESCHEDULE_WINDOW_CLOSED',
                  'RESCHEDULE_LIMIT_REACHED',
                  'DIAGNOSTIC_REQUIRES_MENTOR',
                ].includes(code)
              ) {
                onOutdated();
                return '';
              }
              if (
                [
                  'SAME_SLOT',
                  'SLOT_CONFLICT',
                  'OUTSIDE_AVAILABILITY',
                  'INVALID_BOOKING_TIME',
                  'DAILY_LESSON_LIMIT_REACHED',
                  'TEACHER_UNAVAILABLE',
                ].includes(code)
              ) {
                setSelectedSlot(undefined);
                slots.reload();
                if (code === 'TEACHER_UNAVAILABLE') {
                  invalidateTeachersCache();
                  teachers.reload();
                }
              }
              return errorMessage(error);
            },
          );
        }}
      >
        <div
          className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1"
          data-testid="reschedule-modal-body"
        >
          <p className="muted m-0 text-xs">
            Số buổi đã giữ chỗ sẽ được cập nhật theo lịch mới. Giờ hiển thị:{' '}
            {timezoneDisplayLabel(viewerTimezone)}.
            {activeTeacher?.timezone && activeTeacher.timezone !== viewerTimezone
              ? ` Múi giờ giáo viên: ${timezoneDisplayLabel(activeTeacher.timezone)}.`
              : ''}
          </p>
          {teachers.result.state !== 'ready' ? (
            <LoadState
              {...(teachers.result.state === 'error' && {
                message: teachers.result.message,
                retry: teachers.reload,
              })}
            />
          ) : (
            <Field
              id="reschedule-teacher"
              label="Giáo viên mới"
              help={
                fixedTeacher
                  ? 'Buổi đánh giá đầu vào phải đặt với giáo viên phụ trách lộ trình.'
                  : undefined
              }
            >
              <NativeSelect
                id="reschedule-teacher"
                value={teacherId}
                disabled={Boolean(fixedTeacher) || action.busy}
                onChange={(event) => {
                  setSelectedSlot(undefined);
                  action.clearError();
                  setTeacherId(event.target.value);
                }}
              >
                {!activeTeacher && (
                  <option value={teacherId} disabled>
                    Giáo viên hiện tại
                  </option>
                )}
                {teachers.result.data
                  .filter((row) => row.id !== lesson.student_id)
                  .map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.display_name}
                    </option>
                  ))}
              </NativeSelect>
            </Field>
          )}
          <div className="reschedule-calendar !my-0 !gap-2.5">
            <div className="panel-heading">
              <strong>Chọn ngày mới</strong>
              <WeekControls
                start={start}
                change={(next) => {
                  setSelectedSlot(undefined);
                  setStart(next);
                  setDay(next < today ? today : next);
                }}
                previousDisabled={action.busy || start <= weekStart(today)}
                nextDisabled={action.busy || shiftDay(start, 7) > limit}
              />
            </div>
            <WeekDayGrid
              start={start}
              day={day}
              today={today}
              limit={limit}
              slotCounts={slotCounts}
              disabled={action.busy}
              onSelect={(nextDay) => {
                setSelectedSlot(undefined);
                setDay(nextDay);
              }}
            />
            {slots.result.state !== 'ready' ? (
              <LoadState
                {...(slots.result.state === 'error' && {
                  message: slots.result.message,
                  retry: slots.reload,
                })}
              />
            ) : daySlots.length > 0 ? (
              <RescheduleSlotGrid
                daySlots={daySlots}
                lesson={lesson}
                selectedSlot={selectedSlot}
                busy={action.busy}
                viewerTimezone={viewerTimezone}
                teacherTimezone={activeTeacher?.timezone}
                onSelect={(time) => {
                  action.clearError();
                  setSelectedSlot(time);
                }}
              />
            ) : (
              <Empty>Ngày này chưa có khung giờ trống để đổi lịch.</Empty>
            )}
          </div>
          <Field id="reschedule-reason" label="Lý do đổi giờ">
            <Textarea
              id="reschedule-reason"
              rows={2}
              className="min-h-14"
              required
              maxLength={lesson.actions?.reason_max_length}
              value={reason}
              disabled={action.busy}
              onChange={(event) => setReason(event.target.value)}
            />
          </Field>
          {action.error && <Notice error>{action.error}</Notice>}
        </div>
        <div className="form-actions flex shrink-0 flex-wrap justify-end gap-2 border-t border-border pt-3">
          <Button type="button" variant="outline" disabled={action.busy} onClick={onClose}>
            Giữ lịch cũ
          </Button>
          <Button type="submit" disabled={action.busy || !selectedSlot || !reason.trim()}>
            {action.busy ? 'Đang đổi giờ…' : 'Xác nhận đổi giờ'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
