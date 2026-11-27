import { lazy, Suspense, useId, useState } from 'react';
import { IconChevronDown, IconTarget } from '@tabler/icons-react';
import { request, useLoad } from './api';
import type { Output } from './api';
import { skillNames } from './assessment-data';
import { errorCode } from './copy';
import { AssessmentResult } from './competency-profile';
import { StructuredNoteDetails } from './lesson-notes';
import { PlanContent } from './plan-content';
import { resolveRubricMetadata } from './rubric-catalog';
import { fullDay, timeLabel, timeRange } from './dates';
import { Badge } from './components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { InfoTip } from './components/ui/info-tip';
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
    <section className="flex flex-col gap-3" aria-labelledby={titleId}>
      <h2 id={titleId} className="text-base font-semibold tracking-tight text-foreground">
        Lộ trình và kết quả học tập
      </h2>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !result.data ? (
        <Empty>
          Quyền xem hồ sơ học tập đã kết thúc. Bạn vẫn có thể mở buổi học và bài tập do mình phụ
          trách.
        </Empty>
      ) : (
        <ContextContent enrollmentId={enrollmentId} context={result.data} />
      )}
    </section>
  );
}

function TeacherKnowledgeGraphSection({ enrollmentId }: { enrollmentId: string }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <details
      className="group rounded-xl border border-border bg-card p-4"
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
        <span>Bản đồ tri thức học viên</span>
        <IconChevronDown
          size={16}
          stroke={1.75}
          aria-hidden="true"
          className="text-muted-foreground transition-transform group-open:rotate-180"
        />
      </summary>
      {expanded && (
        <div className="mt-3 border-t border-border pt-3">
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
    'summary' in result.data &&
    Array.isArray(result.data.nodes)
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

function ContextContent({ enrollmentId, context }: { enrollmentId: string; context: Context }) {
  const practice = context.recent_practice_summary;
  const activeRubric = context.latest_assessment
    ? resolveRubricMetadata(context.latest_assessment.rubric_version)
    : undefined;
  return (
    <div className="flex flex-col gap-3">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm">
            <IconTarget size={16} stroke={1.75} aria-hidden="true" />
            Mục tiêu của học viên
          </CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-sm">
          <p className="whitespace-pre-wrap text-foreground">
            {context.target_description || 'Học viên chưa ghi mục tiêu học tập.'}
          </p>
          <p className="text-xs text-muted-foreground">
            Giáo viên phụ trách: <strong className="text-foreground">{context.mentor_name}</strong>
          </p>
        </CardContent>
      </Card>

      <details className="group rounded-xl border border-border bg-card p-4">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
          <span>Lộ trình đang học</span>
          <IconChevronDown
            size={16}
            stroke={1.75}
            aria-hidden="true"
            className="text-muted-foreground transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="mt-3 border-t border-border pt-3">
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
        </div>
      </details>

      <TeacherKnowledgeGraphSection enrollmentId={enrollmentId} />

      <details className="group rounded-xl border border-border bg-card p-4">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
          <span>Đánh giá năng lực gần nhất</span>
          <IconChevronDown
            size={16}
            stroke={1.75}
            aria-hidden="true"
            className="text-muted-foreground transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="mt-3 border-t border-border pt-3">
          {context.latest_assessment ? (
            <AssessmentResult assessment={context.latest_assessment} embedded />
          ) : (
            <Empty>Chưa có đánh giá năng lực được công bố.</Empty>
          )}
        </div>
      </details>

      <details className="group rounded-xl border border-border bg-card p-4">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
          <span>Tổng kết các buổi gần đây</span>
          <IconChevronDown
            size={16}
            stroke={1.75}
            aria-hidden="true"
            className="text-muted-foreground transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="flex flex-col gap-3 mt-3">
          {context.recent_lessons.length ? (
            context.recent_lessons.map((lesson) => (
              <article
                className="flex flex-col gap-2 border-t border-border pt-3 first:border-t-0 first:pt-0 text-sm"
                key={lesson.id}
              >
                <div>
                  <h3 className="text-sm font-semibold text-foreground tabular-nums">
                    {fullDay(lesson.starts_at)} · {timeRange(lesson.starts_at, lesson.ends_at)}
                  </h3>
                  <p className="text-xs text-muted-foreground">Giáo viên: {lesson.teacher_name}</p>
                </div>
                <p className="whitespace-pre-wrap text-foreground">{lesson.note.summary}</p>
                {lesson.note.strengths && (
                  <div>
                    <h4 className="text-xs font-semibold text-muted-foreground">Điểm làm tốt</h4>
                    <p className="whitespace-pre-wrap text-foreground">{lesson.note.strengths}</p>
                  </div>
                )}
                {lesson.note.improvements && (
                  <div>
                    <h4 className="text-xs font-semibold text-muted-foreground">
                      Phần cần luyện thêm
                    </h4>
                    <p className="whitespace-pre-wrap text-foreground">
                      {lesson.note.improvements}
                    </p>
                  </div>
                )}
                <StructuredNoteDetails note={lesson.note} />
              </article>
            ))
          ) : (
            <Empty>Chưa có tổng kết từ buổi học đã hoàn thành.</Empty>
          )}
        </div>
      </details>

      <details
        className="group rounded-xl border border-border bg-card p-4"
        data-testid="teaching-context-practice-summary"
      >
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
          <span className="inline-flex items-center gap-1.5">
            <span>Tóm tắt tự luyện AI của học viên</span>
          </span>
          <IconChevronDown
            size={16}
            stroke={1.75}
            aria-hidden="true"
            className="text-muted-foreground transition-transform group-open:rotate-180"
          />
        </summary>
        <div className="flex flex-col gap-3 mt-3 text-sm">
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <span>Dữ liệu chẩn đoán chỉ đọc</span>
            <InfoTip label="Giải thích tóm tắt tự luyện AI">
              Tóm tắt chẩn đoán chỉ đọc từ hoạt động tự luyện giữa giờ — không tự động thay đổi điểm
              đánh giá hay lộ trình chính thức.
            </InfoTip>
          </div>
          {!practice ||
          (practice.total_sessions === 0 &&
            practice.due_review_count === 0 &&
            practice.mastered_review_count === 0) ? (
            <Empty>Học viên chưa có phiên tự luyện AI hoặc thẻ ôn tập FSRS nào.</Empty>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-1.5">
                <Badge variant="secondary">
                  Tổng: {practice.total_sessions} ({practice.completed_sessions} hoàn thành)
                </Badge>
                <Badge variant="warning">Đến hạn: {practice.due_review_count}</Badge>
                <Badge variant="success">Thành thạo: {practice.mastered_review_count}</Badge>
              </div>
              {practice.skill_breakdown.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold text-muted-foreground">
                    Phân bổ theo kỹ năng
                  </h3>
                  <ul className="flex flex-col gap-1 m-0 list-none p-0 text-xs">
                    {practice.skill_breakdown.map((row) => (
                      <li key={row.skill} className="flex items-center justify-between gap-2">
                        <strong className="text-foreground">{skillNames[row.skill]}</strong>
                        <span className="text-muted-foreground tabular-nums">
                          {row.session_count} phiên
                          {row.latest_band_estimate !== null
                            ? ` · ước tính ${row.latest_band_estimate}`
                            : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {practice.recurring_error_categories.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold text-muted-foreground">
                    Nhóm lỗi đang ôn tập
                  </h3>
                  <div className="flex flex-wrap gap-1">
                    {practice.recurring_error_categories.map((cat) => (
                      <Badge key={cat} variant="outline">
                        {PRACTICE_CATEGORY_LABELS[cat] ?? cat}
                      </Badge>
                    ))}
                  </div>
                </div>
              )}
              {practice.recent_sessions.length > 0 && (
                <div>
                  <h3 className="mb-1.5 text-xs font-semibold text-muted-foreground">
                    Các phiên tự luyện gần nhất
                  </h3>
                  <ul
                    className="m-0 list-none divide-y divide-border p-0 text-xs"
                    data-testid="teaching-context-recent-sessions"
                  >
                    {practice.recent_sessions.map((item) => (
                      <li key={item.id} className="py-2 first:pt-0 last:pb-0">
                        <strong className="text-foreground">{skillNames[item.skill]}</strong> ·{' '}
                        {item.topic_title} ·{' '}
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
        </div>
      </details>
    </div>
  );
}
