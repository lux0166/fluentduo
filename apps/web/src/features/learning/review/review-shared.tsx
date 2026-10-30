import { CalendarDays, Clock3 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { reviewDate, reviewTime, reviewTeacher } from './review-data';
import type { ReviewLesson } from './review-data';

export function TeacherLabel() {
  return (
    <div className="flex items-center gap-3">
      <Avatar size="lg">
        <AvatarFallback>{reviewTeacher.initials}</AvatarFallback>
      </Avatar>
      <div>
        <p className="text-xs text-muted-foreground">Giáo viên</p>
        <p className="mt-1 text-sm font-medium">{reviewTeacher.name}</p>
      </div>
    </div>
  );
}

export function LessonDetail({
  lesson,
  onClose,
  restoreFocus,
}: {
  lesson: ReviewLesson | undefined;
  onClose: () => void;
  restoreFocus: () => void;
}) {
  return (
    <Dialog
      open={Boolean(lesson)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        <DialogHeader>
          <DialogTitle>Buổi học 1–1</DialogTitle>
          <DialogDescription>Giờ Việt Nam</DialogDescription>
        </DialogHeader>
        {lesson && (
          <div className="flex flex-col gap-5 py-2">
            <Badge variant="secondary">
              {lesson.status === 'completed' ? 'Đã hoàn thành' : 'Đã lên lịch'}
            </Badge>
            <p className="flex items-center gap-2">
              <CalendarDays className="size-4" aria-hidden="true" />
              {reviewDate(lesson.startsAt, { weekday: 'long' })}
            </p>
            <p className="flex items-center gap-2">
              <Clock3 className="size-4" aria-hidden="true" />
              {reviewTime(lesson.startsAt)}–{reviewTime(lesson.endsAt)}
            </p>
            <TeacherLabel />
            {lesson.status === 'scheduled' && (
              <p className="text-sm text-muted-foreground">Chưa có liên kết phòng học.</p>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
