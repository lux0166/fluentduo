import { useRef, useState } from 'react';
import { ArrowRight, ChevronRight, Clock3 } from 'lucide-react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Card, CardHeader, CardTitle, CardContent, CardFooter } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Separator } from '@/components/ui/separator';
import {
  reviewLessons,
  reviewAssignments,
  reviewDate,
  reviewTime,
  reviewGoal,
  reviewCredits,
} from './review-data';
import type { ReviewLesson } from './review-data';
import { LessonDetail, TeacherLabel } from './review-shared';
import { ReviewAssignmentStatus } from './review-assignment-status';

export function ReviewOverview() {
  const [selected, setSelected] = useState<ReviewLesson>();
  const lessonTrigger = useRef<HTMLButtonElement>(null);
  const lesson = reviewLessons[0];
  return (
    <div className="overview-grid">
      <div className="overview-primary">
        {lesson && (
          <Card className="next-lesson">
            <CardHeader>
              <CardTitle>
                <h2 className="text-sm text-muted-foreground">Buổi học tiếp theo</h2>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="lesson-date">{reviewDate(lesson.startsAt, { weekday: 'long' })}</p>
              <p className="lesson-time">
                <Clock3 className="size-5" aria-hidden="true" />
                {reviewTime(lesson.startsAt)}–{reviewTime(lesson.endsAt)}
              </p>
            </CardContent>
            <CardFooter className="flex flex-wrap items-center justify-between gap-4">
              <TeacherLabel />
              <Button
                ref={lessonTrigger}
                aria-haspopup="dialog"
                aria-expanded={Boolean(selected)}
                onClick={() => setSelected(lesson)}
              >
                Xem buổi học
                <ArrowRight data-icon="inline-end" />
              </Button>
            </CardFooter>
          </Card>
        )}
        <section className="assignment-section" aria-labelledby="home-assignments">
          <div className="section-heading">
            <h2 id="home-assignments">Bài tập</h2>
            <Link to="assignments" className="quiet-link">
              Xem tất cả
              <ChevronRight aria-hidden="true" />
            </Link>
          </div>
          <ol className="assignment-list">
            {reviewAssignments.map((assignment, index) => (
              <li key={assignment.id}>
                <Link to={`assignments/${assignment.id}`} className="assignment-row">
                  <span className="row-index">{String(index + 1).padStart(2, '0')}</span>
                  <span className="assignment-name">
                    <span>{assignment.title}</span>
                    <ReviewAssignmentStatus assignmentId={assignment.id} />
                  </span>
                  <span className="assignment-due">Hạn {reviewDate(assignment.dueAt)}</span>
                  <ArrowRight aria-hidden="true" className="size-4" />
                </Link>
              </li>
            ))}
          </ol>
        </section>
      </div>
      <aside className="learning-context" aria-label="Mục tiêu và lộ trình">
        <div>
          <h2 className="context-label">Mục tiêu</h2>
          <p className="learning-goal">{reviewGoal}</p>
        </div>
        <Separator />
        <div>
          <h2 className="context-label">Lộ trình</h2>
          <p className="mt-4 text-sm">
            <strong>4/12</strong> nội dung hoàn thành
          </p>
          <Progress
            value={100 / 3}
            aria-label="Đã hoàn thành 4 trên 12 nội dung"
            className="my-4"
          />
          <p className="text-sm text-muted-foreground">Trao đổi trong cuộc họp</p>
          <Link to="plan" className="quiet-link mt-5">
            Xem lộ trình
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
        <Separator />
        <div className="credit-context">
          <h2 className="context-label">Số buổi có thể đặt</h2>
          <p className="credit-number">{reviewCredits.available}</p>
          <Link to="schedule" className="quiet-link">
            Chọn lịch học
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </aside>
      <LessonDetail
        lesson={selected}
        onClose={() => setSelected(undefined)}
        restoreFocus={() => lessonTrigger.current?.focus()}
      />
    </div>
  );
}
