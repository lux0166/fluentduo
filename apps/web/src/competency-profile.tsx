import { lazy, Suspense } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { IconCircleCheck, IconClock, IconUser } from '@tabler/icons-react';
import { collectPages, readStudentProfile, request, useLoad } from './api';
import type { Enrollment, Output, Plan } from './api';
import { assessmentSkills, latestAssessment, loadAssessments, skillNames } from './assessment-data';
import type { Assessment } from './assessment-data';
import { calendarDate, fullDay, timeLabel } from './dates';
import {
  computeAssessmentOverallSummaryClient,
  formatCriterionScore,
  formatScaleSubtitle,
  loadRubrics,
  resolveRubricMetadata,
  taskDisplayLabel,
} from './rubric-catalog';
import type { RubricMetadata } from './rubric-catalog';
import { cn } from './lib/utils';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { NativeSelect } from './components/ui/native-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './components/ui/table';
import { Empty, Field, Heading, LoadState, Notice } from './ui';
import { LearningLinks } from './learning-links';
import { loadStudentPceRoadmap } from './pce/pce-data';
import { ReassessmentCheckpoints } from './reassessment';

const scoreFormat = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });

const LearnerCompetencyView = lazy(() =>
  import('./learner-competency').then((m) => ({ default: m.LearnerCompetencyView })),
);
const LearnerKnowledgeGraph = lazy(() =>
  import('./components/knowledge-graph/learner-knowledge-graph').then((m) => ({
    default: m.LearnerKnowledgeGraph,
  })),
);
type KnowledgeGraphData = Output<'/api/v1/enrollments/{id}/knowledge-graph'>;
type ReviewCardListResponse = Output<'/api/v1/ai-practice/review-cards'>;

export function AssessmentResult({
  assessment,
  replaced = false,
  embedded = false,
  rubrics,
}: {
  assessment: Assessment;
  replaced?: boolean;
  embedded?: boolean;
  rubrics?: readonly RubricMetadata[];
}) {
  const rubric = resolveRubricMetadata(assessment.rubric_version, rubrics, assessment.rubric);
  const criterionScores = assessment.criterion_scores ?? [];
  const criterionSkills = assessmentSkills.filter((skill) =>
    criterionScores.some((item) => item.skill === skill),
  );
  const computedOverall = computeAssessmentOverallSummaryClient(rubric, assessment.scores);
  const overallScore =
    assessment.overall_score !== undefined && assessment.overall_score !== null
      ? assessment.overall_score
      : (computedOverall?.overall_score ?? null);
  const cefrLevel =
    assessment.cefr_level !== undefined && assessment.cefr_level !== null
      ? assessment.cefr_level
      : (computedOverall?.cefr_level ?? null);

  const statusActions = (
    <>
      {assessment.supersedes_id && <Badge variant="outline">Bản điều chỉnh</Badge>}
      <Badge
        variant={assessment.status === 'draft' ? 'warning' : 'success'}
        className={cn('pill', assessment.status === 'draft' ? 'pending' : 'positive')}
        icon={
          assessment.status === 'draft' ? (
            <IconClock size={13} stroke={2} aria-hidden="true" />
          ) : (
            <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
          )
        }
      >
        {assessment.status === 'draft'
          ? 'Bản nháp'
          : replaced
            ? 'Đã được điều chỉnh'
            : 'Đã công bố'}
      </Badge>
    </>
  );

  const body = (
    <>
      {rubric.review_status === 'pending_specialist_review' && (
        <Notice>
          Bộ tiêu chí này đang chờ chuyên gia thẩm định nội dung trước khi áp dụng chính thức.
        </Notice>
      )}

      {overallScore !== null && cefrLevel && (
        <div
          className="assessment-overall-summary flex flex-wrap items-center gap-3 rounded-xl border border-border bg-muted/50 px-4 py-3"
          data-testid="assessment-overall-summary"
        >
          <strong className="text-base font-semibold text-foreground tabular-nums">
            {rubric.unit_label === 'band'
              ? `Overall Band ${scoreFormat.format(overallScore)}/${scoreFormat.format(rubric.scale_max)}`
              : `Tổng trung bình 4 kỹ năng: ${scoreFormat.format(overallScore)}/${scoreFormat.format(rubric.scale_max)}`}
          </strong>
          <Badge variant="success" className="pill positive">
            CEFR {cefrLevel}
          </Badge>
        </div>
      )}

      <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {assessmentSkills.map((skill) => {
          const value = assessment.scores.find((score) => score.skill === skill);
          return (
            <div
              className="flex flex-col gap-1 rounded-xl border border-border bg-muted/30 p-4"
              key={skill}
            >
              <dt className="text-xs font-semibold text-muted-foreground">{skillNames[skill]}</dt>
              <dd className="assessment-point text-2xl font-bold tracking-tight text-foreground tabular-nums">
                {value ? (
                  rubric.unit_label === 'band' ? (
                    <>
                      Band {scoreFormat.format(value.score)}
                      <span className="text-sm font-medium text-muted-foreground">
                        /{scoreFormat.format(rubric.scale_max)}
                      </span>
                    </>
                  ) : (
                    <>
                      {scoreFormat.format(value.score)}
                      <span className="text-sm font-medium text-muted-foreground">
                        /{scoreFormat.format(rubric.scale_max)}
                      </span>
                    </>
                  )
                ) : (
                  <span className="text-sm font-medium text-muted-foreground">Chưa đánh giá</span>
                )}
              </dd>
              {value?.rationale && (
                <dd className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                  {value.rationale}
                </dd>
              )}
            </div>
          );
        })}
      </dl>

      {criterionSkills.length > 0 && (
        <section className="flex flex-col gap-3" aria-label="Chi tiết tiêu chí chấm điểm">
          <h3 className="text-sm font-semibold text-foreground">Chi tiết theo tiêu chí</h3>
          {criterionSkills.map((skill) => {
            const items = criterionScores.filter((item) => item.skill === skill);
            const taskCode = items[0]?.task_code;
            return (
              <div className="overflow-hidden rounded-xl border border-border" key={skill}>
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/50 px-4 py-2.5">
                  <strong className="text-sm font-semibold text-foreground">
                    {skillNames[skill]}
                  </strong>
                  {taskCode && (
                    <span className="text-xs text-muted-foreground">
                      {taskDisplayLabel(taskCode)}
                    </span>
                  )}
                </div>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Tiêu chí</TableHead>
                      <TableHead className="text-right">Điểm</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((item) => (
                      <TableRow key={item.criterion_id}>
                        <TableCell>
                          <div className="font-medium text-foreground">{item.title}</div>
                          {item.rationale && (
                            <p className="mt-0.5 whitespace-pre-wrap text-xs text-muted-foreground">
                              {item.rationale}
                            </p>
                          )}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <Badge variant="secondary" className="pill">
                            {formatCriterionScore(item.score, rubric)}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            );
          })}
        </section>
      )}

      <div className="border-t border-border pt-4">
        <h3 className="text-sm font-semibold text-foreground">Nhận xét chung</h3>
        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
          {assessment.comment || 'Chưa có nhận xét chung.'}
        </p>
      </div>

      {assessment.correction_reason && (
        <div className="border-t border-border pt-4">
          <h3 className="text-sm font-semibold text-foreground">Lý do điều chỉnh</h3>
          <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
            {assessment.correction_reason}
          </p>
        </div>
      )}
    </>
  );

  if (embedded) {
    return (
      <div className="flex flex-col gap-4 assessment-result" aria-label="Kết quả đánh giá">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-semibold tracking-tight text-foreground">
              Ngày đánh giá {fullDay(assessment.assessed_at)}
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              {formatScaleSubtitle(rubric)}
              {assessment.published_at &&
                ' · Công bố ' +
                  fullDay(assessment.published_at) +
                  ' lúc ' +
                  timeLabel(assessment.published_at)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">{statusActions}</div>
        </div>
        <div className="flex flex-col gap-5">{body}</div>
      </div>
    );
  }

  return (
    <Card className="assessment-result" aria-label="Kết quả đánh giá">
      <CardHeader className="items-start">
        <div className="min-w-0">
          <CardTitle className="text-lg">Ngày đánh giá {fullDay(assessment.assessed_at)}</CardTitle>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatScaleSubtitle(rubric)}
            {assessment.published_at &&
              ' · Công bố ' +
                fullDay(assessment.published_at) +
                ' lúc ' +
                timeLabel(assessment.published_at)}
          </p>
        </div>
        <CardAction>{statusActions}</CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">{body}</CardContent>
    </Card>
  );
}

export function AssessmentPicker({
  rows,
  selected,
  choose,
  rubrics,
}: {
  rows: Assessment[];
  selected: string;
  choose: (id: string) => void;
  rubrics?: readonly RubricMetadata[];
}) {
  return (
    <Field id="assessment-choice" label="Lần đánh giá">
      <NativeSelect
        id="assessment-choice"
        value={selected}
        onChange={(event) => choose(event.target.value)}
      >
        {!rows.some((row) => row.id === selected) && (
          <option value="" disabled>
            Chọn lần đánh giá
          </option>
        )}
        {rows.map((row) => {
          const rubric = resolveRubricMetadata(row.rubric_version, rubrics, row.rubric);
          return (
            <option key={row.id} value={row.id}>
              {calendarDate(row.assessed_at)} {timeLabel(row.assessed_at)}
              {row.rubric_version !== 'internal-v1' ? ' · ' + rubric.title : ''} ·{' '}
              {row.status === 'draft' ? 'Bản nháp' : 'Đã công bố'}
              {row.supersedes_id ? ' · Điều chỉnh' : ''}
              {rows.some((item) => item.status === 'published' && item.supersedes_id === row.id)
                ? ' · Đã thay thế'
                : ''}
            </option>
          );
        })}
      </NativeSelect>
    </Field>
  );
}

export function CompetencyProfile({ enrollment }: { enrollment: Enrollment }) {
  const location = useLocation();
  const returnTo = `${location.pathname}${location.search}`;
  const [params, setParams] = useSearchParams();
  const graphState = useLoad(`${enrollment.id}:knowledge-graph`, (signal) =>
    request<KnowledgeGraphData>(`/enrollments/${enrollment.id}/knowledge-graph`, { signal }),
  );
  const reviewCardsState = useLoad(`${enrollment.id}:error-ledger`, (signal) =>
    request<ReviewCardListResponse>(
      `/ai-practice/review-cards?enrollment_id=${encodeURIComponent(enrollment.id)}&limit=6`,
      { signal },
    ).catch(() => undefined),
  );
  const errorCards =
    reviewCardsState.result.state === 'ready' &&
    reviewCardsState.result.data &&
    Array.isArray(reviewCardsState.result.data.items)
      ? reviewCardsState.result.data.items
      : [];
  const { result, reload } = useLoad(enrollment.id, async (signal) => {
    const [rows, profile, plans, pceRoadmap, rubrics] = await Promise.all([
      loadAssessments(enrollment.id, signal),
      readStudentProfile(enrollment.student_id, signal),
      collectPages<Plan>(
        '/enrollments/' + enrollment.id + '/learning-plans',
        { status: 'published' },
        signal,
      ).catch(() => []),
      loadStudentPceRoadmap(signal, enrollment.id).catch(() => null),
      loadRubrics(signal, true).catch(() => []),
    ]);
    const publishedRows = rows.filter((row) => row.status === 'published');
    const latestPublished = latestAssessment(publishedRows);
    return {
      rows: publishedRows,
      profile,
      activePlan: plans[0],
      planRubricVersion: latestPublished?.rubric_version ?? 'internal-v1',
      pceRoadmap,
      rubrics,
    };
  });
  const selected = params.get('danh-gia');
  const current =
    result.state === 'ready'
      ? selected
        ? result.data.rows.find((row) => row.id === selected)
        : latestAssessment(result.data.rows)
      : undefined;

  function chooseAssessment(id: string) {
    const next = new URLSearchParams(params);
    next.set('ho-so', enrollment.id);
    next.set('danh-gia', id);
    setParams(next);
  }

  return (
    <>
      <Heading
        title="Hồ sơ năng lực"
        aside={
          <Button variant="outline" asChild>
            <Link to="/student/ho-so">
              <IconUser data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              Thông tin và mục tiêu học
            </Link>
          </Button>
        }
      />
      <LearningLinks role="student" enrollment={enrollment} />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !result.data.rows.length ? (
        result.data.pceRoadmap?.framework ? (
          <Empty
            action={
              <Button variant="outline" size="sm" asChild>
                <Link to={'/student/lo-trinh?ho-so=' + encodeURIComponent(enrollment.id)}>
                  Xem lộ trình đề xuất
                </Link>
              </Button>
            }
          >
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="info">
                  Đầu vào sơ bộ: {result.data.pceRoadmap.framework.entry_cefr} → Mục tiêu:{' '}
                  {result.data.pceRoadmap.framework.target_cefr}
                </Badge>
              </div>
              <p className="m-0 font-medium text-foreground">
                Đang chờ giáo viên xác nhận sau buổi 1.
              </p>
              <p className="m-0">
                Điểm năng lực chi tiết theo 4 kỹ năng sẽ xuất hiện tại đây ngay sau khi giáo viên
                công bố kết quả đánh giá chính thức.
              </p>
            </div>
          </Empty>
        ) : (
          <Empty>
            <p>Bạn chưa có kết quả đánh giá được công bố.</p>
            <p>Kết quả sẽ xuất hiện tại đây sau khi giáo viên công bố.</p>
          </Empty>
        )
      ) : current ? (
        <Suspense fallback={<LoadState />}>
          <LearnerCompetencyView
            enrollment={enrollment}
            studentName={result.data.profile.display_name}
            assessments={result.data.rows}
            current={current}
            activePlan={result.data.activePlan}
            planRubricVersion={result.data.planRubricVersion}
            rubrics={result.data.rubrics}
            onSelectAssessment={chooseAssessment}
          />
        </Suspense>
      ) : (
        <div className="flex flex-col gap-4">
          <Card>
            <CardContent className="grid gap-4 pt-5 sm:grid-cols-[minmax(0,1fr)_minmax(240px,360px)] sm:items-end">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-foreground">
                  {enrollment.course_title_snapshot}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {result.data.profile.display_name}
                </p>
              </div>
              <AssessmentPicker
                rows={result.data.rows}
                selected=""
                choose={chooseAssessment}
                rubrics={result.data.rubrics}
              />
            </CardContent>
          </Card>
          <Empty>
            Đánh giá này không có trong các kết quả bạn được xem. Chọn một lần đánh giá ở phía trên.
          </Empty>
        </div>
      )}
      {errorCards.length > 0 && (
        <section
          className="fleet-surface mt-5 flex flex-col gap-3"
          aria-label="Sổ lỗi cá nhân đang theo dõi"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Sổ lỗi cá nhân đang theo dõi
            </h2>
            <Badge variant="outline">{errorCards.length} mục đang theo dõi</Badge>
          </div>
          <div className="flex flex-col divide-y divide-border/70">
            {errorCards.map((card) => (
              <div
                key={card.id}
                className="flex flex-col gap-2 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="line-through text-status-danger-fg">{card.prompt_front}</span>
                    <span aria-hidden="true" className="text-muted-foreground">
                      →
                    </span>
                    <strong className="font-semibold text-learner-teal">{card.answer_back}</strong>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {card.skill in skillNames && (
                      <Badge variant="outline" className="text-[11px]">
                        {skillNames[card.skill as keyof typeof skillNames]}
                      </Badge>
                    )}
                    <span>
                      {card.status === 'mastered'
                        ? 'Đã vững'
                        : card.status === 'archived'
                          ? 'Đã lưu trữ'
                          : 'Đang theo dõi'}
                    </span>
                  </div>
                </div>
                <Button variant="outline" size="sm" className="shrink-0 rounded-full" asChild>
                  <Link
                    to={
                      '/student/tu-luyen?ho-so=' +
                      encodeURIComponent(enrollment.id) +
                      '&ky-nang=' +
                      encodeURIComponent(card.skill)
                    }
                    state={{ returnTo }}
                  >
                    Sửa lỗi
                  </Link>
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}
      {graphState.result.state === 'error' ? (
        <div className="mt-5">
          <Notice error>
            Không tải được Bản đồ tri thức. {graphState.result.message}{' '}
            <Button type="button" variant="outline" size="sm" onClick={graphState.reload}>
              Thử lại
            </Button>
          </Notice>
        </div>
      ) : (
        graphState.result.state === 'ready' &&
        typeof graphState.result.data === 'object' &&
        graphState.result.data !== null &&
        'summary' in graphState.result.data &&
        Array.isArray(graphState.result.data.nodes) && (
          <div className="mt-5">
            <Suspense fallback={<LoadState />}>
              <LearnerKnowledgeGraph
                data={graphState.result.data}
                enrollmentId={enrollment.id}
                role="student"
              />
            </Suspense>
          </div>
        )
      )}
      {result.state === 'ready' && (
        <div className="mt-5">
          <ReassessmentCheckpoints enrollmentId={enrollment.id} role="student" />
        </div>
      )}
    </>
  );
}
