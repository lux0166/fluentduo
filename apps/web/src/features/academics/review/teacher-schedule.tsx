import { useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { teacherLessons } from './staff-data';
import { PreviewSaveForm } from './staff-controls';

export function TeacherSchedule() {
  const [view, setView] = useState('scheduled');
  const lessons = teacherLessons.filter((item) => item.state === view);
  return (
    <div className="flex flex-col gap-6">
      <Select value={view} onValueChange={setView}>
        <SelectTrigger aria-label="Trạng thái buổi dạy" className="min-h-11 w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectGroup>
            <SelectItem value="scheduled">Sắp tới</SelectItem>
            <SelectItem value="completed">Đã hoàn thành</SelectItem>
          </SelectGroup>
        </SelectContent>
      </Select>
      <p className="text-sm text-muted-foreground">Giờ Việt Nam</p>
      <div className="lesson-agenda">
        {lessons.map((lesson) => (
          <article key={lesson.id} className="agenda-row">
            <div className="agenda-date">
              <strong>{lesson.day}</strong>
              <span className="text-sm text-muted-foreground">{lesson.time}</span>
            </div>
            <div>
              <p className="font-semibold">{lesson.student}</p>
              <p className="mt-2 text-sm text-muted-foreground">Học 1–1</p>
            </div>
            <Dialog>
              <DialogTrigger asChild>
                <Button variant="outline">
                  {lesson.state === 'completed' ? 'Nhận xét' : 'Chi tiết'}
                  <ArrowRight data-icon="inline-end" />
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>
                    {lesson.student} · {lesson.day}
                  </DialogTitle>
                  <DialogDescription>{lesson.time} · Giờ Việt Nam</DialogDescription>
                </DialogHeader>
                {lesson.state === 'completed' ? (
                  <PreviewSaveForm label="Lưu nhận xét">
                    <FieldGroup>
                      <Field>
                        <FieldLabel htmlFor={`${lesson.id}-strengths`}>Điểm làm tốt</FieldLabel>
                        <Textarea id={`${lesson.id}-strengths`} required rows={3} />
                      </Field>
                      <Field>
                        <FieldLabel htmlFor={`${lesson.id}-next`}>Cần luyện thêm</FieldLabel>
                        <Textarea id={`${lesson.id}-next`} required rows={3} />
                      </Field>
                    </FieldGroup>
                  </PreviewSaveForm>
                ) : (
                  <div className="flex flex-col gap-4">
                    <Badge variant="secondary">Đã lên lịch</Badge>
                    <p className="text-sm text-muted-foreground">Chưa có liên kết phòng học.</p>
                    <Button disabled>Hoàn thành buổi học</Button>
                    <p className="text-xs text-muted-foreground">
                      Bản thử: chưa cập nhật buổi học.
                    </p>
                  </div>
                )}
              </DialogContent>
            </Dialog>
          </article>
        ))}
      </div>
    </div>
  );
}
