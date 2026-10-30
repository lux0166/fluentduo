import { useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  reviewCredits,
  reviewMovements,
  reviewDate,
  reviewLessons,
  reviewPastLessons,
} from './review-data';
import type { ReviewLesson } from './review-data';
import { LessonDetail } from './review-shared';

function delta(value: number) {
  return value > 0 ? `+${value}` : value === 0 ? '—' : String(value);
}

export function ReviewCredits() {
  const [selected, setSelected] = useState<ReviewLesson>();
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex flex-col gap-10">
      <dl className="credit-summary">
        <div>
          <dt>Có thể đặt</dt>
          <dd>{reviewCredits.available}</dd>
        </div>
        <div>
          <dt>Đang giữ lịch</dt>
          <dd>{reviewCredits.reserved}</dd>
        </div>
        <div>
          <dt>Đã sử dụng</dt>
          <dd>{reviewCredits.consumed}</dd>
        </div>
      </dl>
      <Button asChild className="self-start">
        <Link to="/preview/student/schedule">Chọn lịch học</Link>
      </Button>
      <section className="flex flex-col gap-5">
        <h2 className="text-lg font-semibold">Lịch sử số buổi</h2>
        <Table>
          <caption className="sr-only">Biến động số buổi trong dữ liệu mẫu</caption>
          <TableHeader>
            <TableRow>
              <TableHead>Ngày</TableHead>
              <TableHead>Nội dung</TableHead>
              <TableHead className="text-right">Có thể đặt</TableHead>
              <TableHead className="text-right">Đang giữ</TableHead>
              <TableHead className="text-right">Đã dùng</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {reviewMovements.map((item) => (
              <TableRow key={item.date}>
                <TableCell className="whitespace-nowrap">{reviewDate(item.date)}</TableCell>
                <TableCell className="min-w-48">
                  <Button
                    variant="link"
                    className="credit-event-link"
                    aria-haspopup="dialog"
                    aria-expanded={selected?.id === item.lessonId}
                    onClick={(event) => {
                      trigger.current = event.currentTarget;
                      setSelected(
                        [...reviewLessons, ...reviewPastLessons].find(
                          (lesson) => lesson.id === item.lessonId,
                        ),
                      );
                    }}
                  >
                    {item.text}
                    <span aria-hidden="true"> ↗</span>
                  </Button>
                </TableCell>
                <TableCell className="text-right tabular-nums">{delta(item.available)}</TableCell>
                <TableCell className="text-right tabular-nums">{delta(item.reserved)}</TableCell>
                <TableCell className="text-right tabular-nums">{delta(item.consumed)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
      <LessonDetail
        lesson={selected}
        onClose={() => setSelected(undefined)}
        restoreFocus={() => trigger.current?.focus()}
      />
    </div>
  );
}
