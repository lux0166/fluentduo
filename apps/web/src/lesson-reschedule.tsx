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
  const slotCounts =
    slots.result.state === 'ready'
      ? countWeekSlotsByDay(slots.result.data, start, today, limit, viewerTimezone)
      : undefined;

  return (
    <Modal title="Đổi giờ học" busy={action.busy} close={onClose}>
      <p className="muted">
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
      <div className="reschedule-calendar">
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
        ) : slots.result.data.some((time) => dateKey(time.starts_at) === day) ? (
          <div className="time-grid" role="group" aria-label="Khung giờ đổi lịch">
            {slots.result.data
              .filter((time) => dateKey(time.starts_at) === day)
              .map((time) => {
                const chosen =
                  selectedSlot?.availability_id === time.availability_id &&
                  selectedSlot.starts_at === time.starts_at;
                return (
                  <Button
                    key={time.availability_id + time.starts_at}
                    type="button"
                    variant={chosen ? 'default' : 'outline'}
                    className="h-auto flex-col py-2 tabular-nums"
                    aria-pressed={chosen}
                    disabled={action.busy}
                    onClick={() => {
                      action.clearError();
                      setSelectedSlot(time);
                    }}
                  >
                    <span>{timeRange(time.starts_at, time.ends_at)}</span>
                    {activeTeacher?.timezone && activeTeacher.timezone !== viewerTimezone && (
                      <span className="text-[11px] font-normal opacity-80">
                        GV:{' '}
                        {timeRangeInTimezone(time.starts_at, time.ends_at, activeTeacher.timezone)}
                      </span>
                    )}
                  </Button>
                );
              })}
          </div>
        ) : (
          <Empty>Ngày này chưa có khung giờ trống để đổi lịch.</Empty>
        )}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!selectedSlot) return;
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
        <Field id="reschedule-reason" label="Lý do đổi giờ">
          <Textarea
            id="reschedule-reason"
            required
            maxLength={lesson.actions?.reason_max_length}
            value={reason}
            disabled={action.busy}
            onChange={(event) => setReason(event.target.value)}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="form-actions flex flex-wrap gap-2">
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
