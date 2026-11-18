import { useId } from 'react';
import './lesson-workbench.css';
import { request, useLoad } from './api';
import type { Output } from './api';
import { errorCode } from './copy';
import { AssessmentResult } from './competency-profile';
import { StructuredNoteDetails } from './lesson-notes';
import { PlanContent } from './plan-content';
import { fullDay, timeRange } from './dates';
import { Empty, LoadState } from './ui';

type Context = Output<'/api/v1/enrollments/{id}/teaching-context'>;

export function TeachingContext({
  enrollmentId,
  revision,
}: {
  enrollmentId: string;
  revision: number;
}) {
  const titleId = useId();
  const { result, reload } = useLoad(
    enrollmentId + ':teaching-context:' + revision,
    async (signal) => {
      try {
        return await request<Context>('/enrollments/' + enrollmentId + '/teaching-context', {
          signal,
        });
      } catch (error) {
        if (errorCode(error) === 'NOT_FOUND') return null;
        throw error;
      }
    },
  );
  return (
    <section className="section-gap teaching-context" aria-labelledby={titleId}>
      <h2 id={titleId}>Lộ trình và kết quả học tập</h2>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !result.data ? (
        <Empty>
          Quyền xem hồ sơ học tập đã kết thúc. Bạn vẫn có thể mở buổi học và bài tập do mình phụ
          trách.
        </Empty>
      ) : (
        <ContextContent context={result.data} />
      )}
    </section>
  );
}

function ContextContent({ context }: { context: Context }) {
  return (
    <>
      <div className="panel">
        <h3>Mục tiêu của học viên</h3>
        <p className="prose">
          {context.target_description || 'Học viên chưa ghi mục tiêu học tập.'}
        </p>
        <p className="muted">Giáo viên phụ trách: {context.mentor_name}</p>
      </div>
      <details className="panel teaching-context-details">
        <summary>Lộ trình đang học</summary>
        {context.current_plan ? (
          <PlanContent plan={context.current_plan.plan} progress={context.current_plan.progress} />
        ) : (
          <Empty>Chưa có lộ trình được công bố.</Empty>
        )}
      </details>
      <details className="panel teaching-context-details">
        <summary>Đánh giá năng lực gần nhất</summary>
        {context.latest_assessment ? (
          <AssessmentResult assessment={context.latest_assessment} />
        ) : (
          <Empty>Chưa có đánh giá năng lực được công bố.</Empty>
        )}
      </details>
      <details className="panel teaching-context-details">
        <summary>Tổng kết các buổi gần đây</summary>
        {context.recent_lessons.length ? (
          context.recent_lessons.map((lesson) => (
            <article className="teaching-context-note" key={lesson.id}>
              <h3>
                {fullDay(lesson.starts_at)} · {timeRange(lesson.starts_at, lesson.ends_at)}
              </h3>
              <p className="muted">Giáo viên: {lesson.teacher_name}</p>
              <p className="prose">{lesson.note.summary}</p>
              {lesson.note.strengths && (
                <>
                  <h4>Điểm làm tốt</h4>
                  <p className="prose">{lesson.note.strengths}</p>
                </>
              )}
              {lesson.note.improvements && (
                <>
                  <h4>Phần cần luyện thêm</h4>
                  <p className="prose">{lesson.note.improvements}</p>
                </>
              )}
              <StructuredNoteDetails note={lesson.note} />
            </article>
          ))
        ) : (
          <Empty>Chưa có tổng kết từ buổi học đã hoàn thành.</Empty>
        )}
      </details>
    </>
  );
}
