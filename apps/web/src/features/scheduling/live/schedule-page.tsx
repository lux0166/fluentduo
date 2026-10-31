import { useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import { ActionForm, textValue } from '@/components/live/action-form';
import { DataStatus } from '@/components/live/data-state';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import {
  parseLessons,
  parseEnrollments,
  parseSlots,
  localDate,
  dateRange,
  dateTime,
  time,
  lessonLabels,
} from './scheduling-model';
import { LessonDetails } from './lesson-detail';

export function SchedulingPage({ user }: { user: SessionUser }) {
  const [date, setDate] = useState(localDate),
    [revision, setRevision] = useState(0),
    [params, setParams] = useSearchParams();
  const [selected, setSelected] = useState<string | null>(null),
    trigger = useRef<HTMLButtonElement>(null);
  const range = dateRange(date),
    data = useLiveData(
      `/lessons?${new URLSearchParams({ ...range, limit: '100' })}`,
      parseLessons,
      revision,
      true,
    ),
    reload = () => setRevision((n) => n + 1);
  const selectedId = selected ?? params.get('lesson_id');
  return (
    <div className="flex flex-col gap-7">
      <h1 tabIndex={-1}>{user.roles.includes('teacher') ? 'Lịch dạy' : 'Lịch học'}</h1>
      <div className="schedule-toolbar">
        <label className="flex flex-col gap-2 text-sm">
          Tuần từ ngày
          <Input
            type="date"
            required
            value={date}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
        </label>
        {user.roles.some((r) => r === 'student' || r === 'admin') && (
          <Booking user={user} onBooked={reload} />
        )}
      </div>
      <p className="text-sm text-muted-foreground">Giờ Việt Nam</p>
      <DataStatus {...data} reload={reload} />
      {data.data?.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Chưa có lịch học trong tuần này</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
      <div className="lesson-agenda">
        {data.data
          ?.slice()
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
          .map((lesson) => (
            <article className="agenda-row" key={lesson.id}>
              <div className="agenda-date">
                <strong>{dateTime(lesson.startsAt)}</strong>
                <span>
                  {time(lesson.startsAt)}–{time(lesson.endsAt)}
                </span>
              </div>
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {user.roles.includes('teacher')
                    ? lesson.studentName
                    : user.roles.includes('admin')
                      ? `${lesson.studentName ?? 'Chưa có tên'} · ${lesson.teacherName ?? 'Chưa có tên'}`
                      : lesson.teacherName}
                </p>
                {lesson.courseTitle && (
                  <p className="text-sm text-muted-foreground">{lesson.courseTitle}</p>
                )}
              </div>
              <Badge variant="secondary">{lessonLabels[lesson.status]}</Badge>
              <Button
                variant="outline"
                aria-label={`Chi tiết buổi học ${dateTime(lesson.startsAt)}`}
                onClick={(e) => {
                  trigger.current = e.currentTarget;
                  setSelected(lesson.id);
                }}
              >
                Chi tiết
              </Button>
            </article>
          ))}
      </div>
      <LessonDetails
        id={selectedId}
        user={user}
        onChanged={reload}
        onClose={() => {
          setSelected(null);
          const next = new URLSearchParams(params);
          next.delete('lesson_id');
          setParams(next, { replace: true });
        }}
        restoreFocus={() => trigger.current?.focus()}
      />
    </div>
  );
}
function Booking({ user, onBooked }: { user: SessionUser; onBooked: () => void }) {
  const [open, setOpen] = useState(false),
    [enrollment, setEnrollment] = useState(''),
    [date, setDate] = useState(localDate),
    [revision, setRevision] = useState(0);
  const enrollments = useLiveData(
      open ? '/enrollments?status=active&limit=100' : null,
      parseEnrollments,
      revision,
      true,
    ),
    chosen = enrollments.data?.find((e) => e.id === enrollment);
  const range = dateRange(date, 1);
  const slots = useLiveData(
    open && chosen
      ? `/lesson-slots?${new URLSearchParams({ ...range, teacher_id: chosen.mentorId })}`
      : null,
    parseSlots,
    revision,
  );
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!busy) setOpen(value);
      }}
    >
      <DialogTrigger asChild>
        <Button>Chọn lịch học</Button>
      </DialogTrigger>
      <DialogContent
        className="sm:max-w-xl"
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (busy) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle>Chọn lịch học</DialogTitle>
          <DialogDescription>
            Giữ 1 buổi từ số buổi có thể đặt khi xác nhận. Giờ Việt Nam.
          </DialogDescription>
        </DialogHeader>
        <label className="flex flex-col gap-2 text-sm">
          Khóa học
          <select
            disabled={busy}
            className="min-h-11 w-full rounded-lg border border-input bg-card px-3"
            value={enrollment}
            onChange={(e) => setEnrollment(e.target.value)}
          >
            <option value="">Chọn khóa học</option>
            {enrollments.data
              ?.filter((e) => user.roles.includes('admin') || e.studentId === user.id)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title}
                </option>
              ))}
          </select>
        </label>
        <label className="flex flex-col gap-2 text-sm">
          Ngày học
          <Input
            type="date"
            disabled={busy}
            required
            value={date}
            onChange={(e) => {
              if (e.target.value) setDate(e.target.value);
            }}
          />
        </label>
        <DataStatus
          loading={enrollments.loading || slots.loading}
          error={enrollments.error || slots.error}
          reload={() => setRevision((n) => n + 1)}
        />
        {slots.data?.length === 0 && <p>Chưa có khung giờ có thể đặt trong ngày này.</p>}
        {chosen && slots.data && slots.data.length > 0 && (
          <ActionForm
            key={`${enrollment}:${date}:${revision}`}
            label="Xác nhận lịch"
            disabled={busy}
            onPendingChange={setBusy}
            onSuccess={() => {
              onBooked();
              setOpen(false);
            }}
            action={(form, send) => {
              const selectedSlot = slots.data?.find(
                (_, index) => String(index) === textValue(form, 'slot'),
              );
              if (!selectedSlot) throw new Error('Chọn lại khung giờ đang mở.');
              return send(
                'POST',
                '/lessons',
                {
                  enrollment_id: chosen.id,
                  availability_id: selectedSlot.id,
                  starts_at: selectedSlot.startsAt,
                },
                true,
              );
            }}
          >
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-3 text-sm font-medium">Khung giờ</legend>
              {slots.data.map((slot, index) => (
                <label
                  key={`${slot.id}:${slot.startsAt}`}
                  className="flex min-h-11 items-center gap-3 rounded-lg border border-input p-3 text-sm"
                >
                  <input type="radio" name="slot" value={index} required className="size-4" />
                  <span className="tabular-nums">
                    {time(slot.startsAt)}–{time(slot.endsAt)}
                  </span>
                </label>
              ))}
            </fieldset>
          </ActionForm>
        )}
        <Button variant="outline" disabled={busy} onClick={() => setRevision((n) => n + 1)}>
          Cập nhật khung giờ
        </Button>
      </DialogContent>
    </Dialog>
  );
}
