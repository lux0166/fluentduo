import { useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { reviewLessons, reviewDate, reviewTime, reviewBookingSlots } from './review-data';
import type { ReviewLesson } from './review-data';
import { LessonDetail, TeacherLabel } from './review-shared';

export function ReviewSchedule() {
  const [week, setWeek] = useState(0);
  const [selected, setSelected] = useState<ReviewLesson>();
  const [bookingOpen, setBookingOpen] = useState(false);
  const lessonTrigger = useRef<HTMLButtonElement>(null);
  const bookingTrigger = useRef<HTMLButtonElement>(null);
  const [date, setDate] = useState('2026-10-28');
  const [slot, setSlot] = useState('19:00');
  const selectedSlot = reviewBookingSlots.find((item) => item.startsAt === slot);
  const start = new Date(Date.UTC(2026, 9, 26 + week * 7));
  const end = new Date(Date.UTC(2026, 9, 26 + week * 7 + 6));
  const lessons = week === 0 ? reviewLessons : [];
  return (
    <div className="flex flex-col gap-7">
      <div className="schedule-toolbar">
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            aria-label="Tuần trước"
            onClick={() => setWeek(week - 1)}
          >
            <ChevronLeft />
          </Button>
          <p className="week-label">
            {reviewDate(start.toISOString())} – {reviewDate(end.toISOString())}
          </p>
          <Button
            variant="outline"
            size="icon"
            aria-label="Tuần sau"
            onClick={() => setWeek(week + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
        <Button
          ref={bookingTrigger}
          aria-haspopup="dialog"
          aria-expanded={bookingOpen}
          onClick={() => setBookingOpen(true)}
        >
          <Plus data-icon="inline-start" />
          Chọn lịch học
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">Giờ Việt Nam</p>
      {lessons.length ? (
        <div className="lesson-agenda">
          {lessons.map((lesson) => (
            <article key={lesson.id} className="agenda-row">
              <div className="agenda-date">
                <span className="text-sm text-muted-foreground">
                  {reviewDate(lesson.startsAt, {
                    weekday: 'short',
                    day: undefined,
                    month: undefined,
                  })}
                </span>
                <strong>{reviewDate(lesson.startsAt)}</strong>
              </div>
              <div>
                <p className="font-semibold tabular-nums">
                  {reviewTime(lesson.startsAt)}–{reviewTime(lesson.endsAt)}
                </p>
                <p className="mt-2 text-sm text-muted-foreground">Ngọc Anh · 1–1</p>
              </div>
              <Button
                variant="outline"
                aria-haspopup="dialog"
                aria-expanded={selected?.id === lesson.id}
                onClick={(event) => {
                  lessonTrigger.current = event.currentTarget;
                  setSelected(lesson);
                }}
              >
                Chi tiết
                <ChevronRight data-icon="inline-end" />
              </Button>
            </article>
          ))}
        </div>
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>Chưa có lịch học trong tuần này</EmptyTitle>
          </EmptyHeader>
          <Button variant="outline" onClick={() => setWeek(0)}>
            Về tuần 26/10
          </Button>
        </Empty>
      )}
      <LessonDetail
        lesson={selected}
        onClose={() => setSelected(undefined)}
        restoreFocus={() => lessonTrigger.current?.focus()}
      />
      <Dialog open={bookingOpen} onOpenChange={setBookingOpen}>
        <DialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            bookingTrigger.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Chọn lịch học</DialogTitle>
            <DialogDescription>Bản thử · Khung giờ mẫu</DialogDescription>
          </DialogHeader>
          <TeacherLabel />
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="booking-date">Ngày học</FieldLabel>
              <Input
                id="booking-date"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel id="booking-slots">Khung giờ</FieldLabel>
              <RadioGroup
                value={slot}
                onValueChange={setSlot}
                aria-labelledby="booking-slots"
                className="grid grid-cols-2 gap-3"
              >
                {reviewBookingSlots.map((time) => (
                  <label
                    key={time.startsAt}
                    className="flex min-h-11 cursor-pointer items-center gap-3 rounded-lg border border-input p-3"
                  >
                    <RadioGroupItem value={time.startsAt} />
                    <span className="tabular-nums">
                      {time.startsAt}–{time.endsAt}
                    </span>
                  </label>
                ))}
              </RadioGroup>
            </Field>
          </FieldGroup>
          {selectedSlot && (
            <p className="text-sm">
              Khi xác nhận, giữ {selectedSlot.creditCost} buổi từ số buổi có thể đặt.
            </p>
          )}
          <p className="text-sm text-muted-foreground">Bản thử, chưa đặt buổi học.</p>
          <DialogFooter>
            <Button disabled>Xác nhận lịch</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
