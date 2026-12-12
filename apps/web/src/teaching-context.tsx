import { lazy, Suspense, useId, useState } from 'react';
import { request, useLoad } from './api';
import type { Output } from './api';
import { skillNames } from './assessment-data';
import { errorCode } from './copy';
import { AssessmentResult } from './competency-profile';
import { StructuredNoteDetails } from './lesson-notes';
import { PlanContent } from './plan-content';
import { loadRubrics, resolveRubricMetadata, type RubricMetadata } from './rubric-catalog';
import { fullDay, timeLabel, timeRange } from './dates';
import { Empty, LoadState } from './ui';
import './lesson-workbench.css';

type Context = Output<'/api/v1/enrollments/{id}/teaching-context'>;
type KnowledgeGraphData = Output<'/api/v1/enrollments/{id}/knowledge-graph'>;

const LearnerKnowledgeGraph = lazy(() =>
  import('./components/knowledge-graph/learner-knowledge-graph').then((m) => ({
    default: m.LearnerKnowledgeGraph,
  })),
);

const PRACTICE_CATEGORY_LABELS: Record<string, string> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
  comprehension: 'Hiểu nội dung',
  coherence: 'Mạch lạc',
};

const PRACTICE_SESSION_STATUS_LABELS: Record<string, string> = {
  queued: 'Đang tạo đề',
  ready: 'Sẵn sàng',
  in_progress: 'Đang làm',
  completed: 'Đã hoàn thành',
  failed: 'Lỗi tạo đề',
  expired: 'Hết hạn',
};

export type TeachingContextSection = 'goal' | 'plan' | 'assessment' | 'recent_lessons' | 'practice';

const ALL_SECTIONS: readonly TeachingContextSection[] = [
  'goal',
  'plan',
  'assessment',
  'recent_lessons',
  'practice',
];

export function TeachingContext({
  enrollmentId,
  revision,
  sections = ALL_SECTIONS,
  title = 'Lộ trình và kết quả học tập',
}: {
  enrollmentId: string;
  revision: number;
  sections?: readonly TeachingContextSection[];
  title?: string;
}) {
  const titleId = useId();
  const { result, reload } = useLoad(
    enrollmentId + ':teaching-context:' + revision,
    async (signal) => {
      try {
        const [context, rubrics] = await Promise.all([
          request<Context>('/enrollments/' + enrollmentId + '/teaching-context', {
            signal,
          }),
          loadRubrics(signal, true).catch(() => []),
        ]);
        return { context, rubrics };
      } catch (error) {
        if (errorCode(error) === 'NOT_FOUND') return null;
        throw error;
      }
    },
  );
  return (
    <section className="section-gap teaching-context" aria-labelledby={titleId}>
      <h2 id={titleId}>{title}</h2>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !result.data ? (
        <Empty>
          Quyền xem hồ sơ học tập đã kết thúc. Bạn vẫn có thể mở buổi học và bài tập do mình phụ
          trách.
        </Empty>
      ) : (
        <ContextContent
          enrollmentId={enrollmentId}
          context={result.data.context}
          rubrics={result.data.rubrics}
          sections={sections}
        />
      )}
    </section>
  );
}

function TeacherKnowledgeGraphSection({ enrollmentId }: { enrollmentId: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className="panel teaching-context-details"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary>Bản đồ tri thức học viên</summary>
      {expanded && (
        <div className="section-gap">
          <TeacherKnowledgeGraphLoader enrollmentId={enrollmentId} />
        </div>
      )}
    </details>
  );
}

function TeacherKnowledgeGraphLoader({ enrollmentId }: { enrollmentId: string }) {
  const { result, reload } = useLoad(`${enrollmentId}:teacher-knowledge-graph`, (signal) =>
    request<KnowledgeGraphData>(`/enrollments/${enrollmentId}/knowledge-graph`, { signal }),
  );
  const validGraphData =
    result.state === 'ready' &&
    typeof result.data === 'object' &&
    result.data !== null &&
    typeof result.data.summary === 'object' &&
    result.data.summary !== null &&
    Array.isArray(result.data.nodes) &&
    Array.isArray(result.data.edges)
      ? result.data
      : null;

  if (result.state !== 'ready') {
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  }
  if (!validGraphData) {
    return <Empty>Chưa có dữ liệu bản đồ tri thức cho hồ sơ này.</Empty>;
  }
  return (
    <Suspense fallback={<LoadState />}>
      <LearnerKnowledgeGraph
        data={validGraphData}
        enrollmentId={enrollmentId}
        role="teacher"
        compact
      />
    </Suspense>
  );
}

function ContextContent({
  enrollmentId,
  context,
  rubrics,
  sections,
}: {
  enrollmentId: string;
  context: Context;
  rubrics: readonly RubricMetadata[];
  sections: readonly TeachingContextSection[];
}) {
  const practice = context.recent_practice_summary;
  const recentLessons = context.recent_lessons ?? [];
  const latestWithRubric = context.latest_assessment as
    (NonNullable<Context['latest_assessment']> & { rubric?: RubricMetadata }) | null;
  const activeRubric = latestWithRubric
    ? resolveRubricMetadata(latestWithRubric.rubric_version, rubrics, latestWithRubric.rubric)
    : undefined;
  const has = (section: TeachingContextSection) => sections.includes(section);
  return (
    <>
      {has('goal') && (
        <div className="panel">
          <h3>Mục tiêu của học viên</h3>
          <p className="prose">
            {context.target_description || 'Học viên chưa ghi mục tiêu học tập.'}
          </p>
          <p className="muted">Giáo viên phụ trách: {context.mentor_name}</p>
        </div>
      )}
      {has('plan') && (
        <details className="panel teaching-context-details">
          <summary>Lộ trình đang học</summary>
          {context.current_plan ? (
            <PlanContent
              plan={context.current_plan.plan}
              progress={context.current_plan.progress}
              rubric={activeRubric}
              embedded
            />
          ) : (
            <Empty>Chưa có lộ trình được công bố.</Empty>
          )}
        </details>
      )}
      {(has('assessment') || has('plan')) && (
        <TeacherKnowledgeGraphSection enrollmentId={enrollmentId} />
      )}
      {has('assessment') && (
        <details className="panel teaching-context-details">
          <summary>Đánh giá năng lực gần nhất</summary>
          {context.latest_assessment ? (
            <AssessmentResult assessment={context.latest_assessment} rubrics={rubrics} />
          ) : (
            <Empty>Chưa có đánh giá năng lực được công bố.</Empty>
          )}
        </details>
      )}
      {has('recent_lessons') && (
        <details className="panel teaching-context-details">
          <summary>Tổng kết các buổi gần đây</summary>
          {recentLessons.length ? (
            recentLessons.map((lesson) => (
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
      )}
      {has('practice') && practice && (
        <details
          className="panel teaching-context-details"
          data-testid="teaching-context-practice-summary"
        >
          <summary>Tóm tắt tự luyện AI của học viên</summary>
          <p className="muted">
            Tóm tắt chẩn đoán chỉ đọc từ hoạt động tự luyện giữa giờ — không tự động thay đổi điểm
            đánh giá hay lộ trình chính thức.
          </p>
          {practice.total_sessions === 0 &&
          practice.due_review_count === 0 &&
          practice.mastered_review_count === 0 ? (
            <Empty>Học viên chưa có phiên tự luyện AI hoặc thẻ ôn tập FSRS nào.</Empty>
          ) : (
            <div className="section-gap">
              <p className="prose">
                Tổng số phiên tự luyện: <strong>{practice.total_sessions}</strong> (đã hoàn thành{' '}
                <strong>{practice.completed_sessions}</strong> phiên) · Thẻ FSRS đến hạn:{' '}
                <strong>{practice.due_review_count}</strong> · Thẻ đã thành thạo:{' '}
                <strong>{practice.mastered_review_count}</strong>.
              </p>
              {practice.skill_breakdown.length > 0 && (
                <div>
                  <h4>Phân bổ tự luyện theo kỹ năng</h4>
                  <ul className="lesson-structured-list">
                    {practice.skill_breakdown.map((row) => (
                      <li key={row.skill}>
                        <strong>{skillNames[row.skill]}:</strong> {row.session_count} phiên
                        {row.latest_band_estimate !== null
                          ? ` · điểm ước tính gần nhất: ${row.latest_band_estimate}`
                          : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {practice.recurring_error_categories.length > 0 && (
                <div>
                  <h4>Nhóm lỗi đang ôn tập</h4>
                  <p className="prose">
                    {practice.recurring_error_categories
                      .map((cat) => PRACTICE_CATEGORY_LABELS[cat] ?? cat)
                      .join(' · ')}
                  </p>
                </div>
              )}
              {practice.recent_sessions.length > 0 && (
                <div>
                  <h4>Các phiên tự luyện gần nhất</h4>
                  <ul
                    className="lesson-structured-list"
                    data-testid="teaching-context-recent-sessions"
                  >
                    {practice.recent_sessions.map((item) => (
                      <li key={item.id}>
                        <strong>{skillNames[item.skill]}</strong> · {item.topic_title} ·{' '}
                        {PRACTICE_SESSION_STATUS_LABELS[item.status] ?? item.status} (
                        {item.attempts_count}/3 lượt
                        {item.latest_band_estimate !== null
                          ? ` · ước tính ${item.latest_band_estimate}`
                          : ''}
                        ) · {fullDay(item.created_at)} {timeLabel(item.created_at)}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </details>
      )}
    </>
  );
}
