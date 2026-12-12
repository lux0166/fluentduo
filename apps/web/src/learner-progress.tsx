import { Link } from 'react-router';
import {
  IconArrowUpRight,
  IconCalendarCheck,
  IconFlame,
  IconMap2,
  IconTargetArrow,
  IconTrendingUp,
} from '@tabler/icons-react';
import type { Enrollment, Plan, Role } from './api';
import { skillNames, type Assessment } from './assessment-data';
import { fullDay, timeLabel } from './dates';
import {
  EffortBreakdownChart,
  LEARNER_SKILL_META,
  renderSkillIcon,
  ScoreTrendChart,
  SkillDumbbellChart,
} from './learner-charts';
import {
  buildTrendSeries,
  computeEfficacyMetrics,
  extractPlanTargetMap,
  resolveProgressRoadmapKpi,
} from './learner-charts-utils';
import { isValidProgressTimeline, type ProgressTimelineOutput } from './progress-timeline-api';
import { ProgressTimelineChart } from './progress-timeline-chart';
import {
  formatDeltaWithUnit,
  formatNumberVi,
  formatScaleSubtitle,
  formatScoreWithUnit,
  type CheckpointWithRubric,
  type ProgressWithRubric,
  type RubricMetadata,
} from './rubric-catalog';
import type { StageReport } from './stage-data';
import type { PceRoadmapResponse } from './pce/pce-data';
import { Empty, Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { NativeSelect } from '@/components/ui/native-select';
import { cn } from '@/lib/utils';

type MeasurementSummary = ProgressWithRubric['baseline'];

function ProgressMeasurementCard({
  label,
  value,
  enrollmentId,
  assessmentBasePath,
  hasOfficialRecord,
  fallbackHref,
  highlight,
}: {
  label: string;
  value: MeasurementSummary;
  enrollmentId: string;
  assessmentBasePath: string;
  hasOfficialRecord: boolean;
  fallbackHref: string;
  highlight?: boolean | undefined;
}) {
  return (
    <section
      className={cn(
        'flex flex-col justify-between gap-2 py-2.5 sm:flex-row sm:items-center sm:py-1',
        highlight ? 'sm:pl-5' : 'sm:pr-5',
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <h3 className="text-sm font-semibold text-foreground">{label}</h3>
        <p className="text-xs text-muted-foreground tabular-nums">
          {value
            ? `${fullDay(value.assessed_at)} · ${timeLabel(value.assessed_at)}`
            : 'Chưa có đánh giá phù hợp.'}
        </p>
      </div>

      {value &&
        (hasOfficialRecord ? (
          <Link
            className="inline-flex min-h-11 shrink-0 items-center rounded-xl px-2.5 text-xs font-semibold text-primary underline-offset-4 hover:underline"
            to={`${assessmentBasePath}?ho-so=${encodeURIComponent(enrollmentId)}&danh-gia=${encodeURIComponent(value.id)}`}
          >
            Xem kết quả đánh giá
          </Link>
        ) : (
          <Link
            className="inline-flex min-h-11 shrink-0 items-center rounded-xl px-2.5 text-xs font-semibold text-primary underline-offset-4 hover:underline"
            to={fallbackHref}
          >
            Xem hồ sơ đầu vào
          </Link>
        ))}
    </section>
  );
}

export function LearnerProgressView({
  role = 'student',
  enrollment,
  progress,
  rubric,
  availableRubrics,
  assessments,
  activePlan,
  planRubricVersion,
  stageReport,
  checkpoints = [],
  pceRoadmap,
  timeline,
  onSelectRubric,
}: {
  role?: Role | undefined;
  enrollment: Enrollment;
  progress: ProgressWithRubric;
  rubric: RubricMetadata;
  availableRubrics: readonly RubricMetadata[];
  assessments: readonly Assessment[];
  activePlan?: Plan | undefined;
  planRubricVersion?: string | undefined;
  stageReport?: StageReport | null | undefined;
  checkpoints?: readonly CheckpointWithRubric[] | undefined;
  pceRoadmap?: PceRoadmapResponse | null | undefined;
  timeline?: ProgressTimelineOutput | null | undefined;
  onSelectRubric: (version: string) => void;
}) {
  const assessmentBasePath =
    role === 'teacher'
      ? '/teacher/danh-gia'
      : role === 'admin'
        ? '/admin/danh-gia'
        : '/student/nang-luc';
  const roadmapHref =
    role === 'teacher'
      ? `/teacher/hoc-vien?ho-so=${encodeURIComponent(enrollment.id)}`
      : role === 'admin'
        ? `/admin/ho-so?ho-so=${encodeURIComponent(enrollment.id)}`
        : `/student/lo-trinh?ho-so=${encodeURIComponent(enrollment.id)}`;
  const roadmapLabel = role === 'student' ? 'Lộ trình' : 'Hồ sơ học viên';
  const metrics = computeEfficacyMetrics(progress, rubric, stageReport);
  const roadmapKpi = resolveProgressRoadmapKpi(metrics, pceRoadmap);
  const trendPoints = buildTrendSeries(assessments, rubric);
  const targetMap = extractPlanTargetMap(activePlan, planRubricVersion, progress.rubric_version);

  const officialAssessmentIds = new Set(assessments.map((row) => row.id));
  const measuredLatestScores = (progress.skills ?? [])
    .map((row) => row.latest)
    .filter((score): score is number => typeof score === 'number' && Number.isFinite(score));
  const partialMeasuredAvg =
    measuredLatestScores.length > 0
      ? Math.round(
          (measuredLatestScores.reduce((sum, score) => sum + score, 0) /
            measuredLatestScores.length) *
            100,
        ) / 100
      : null;

  const deltaLabel = progress.comparison_available
    ? formatDeltaWithUnit(metrics.overallDelta, rubric)
    : metrics.overallLatest !== null
      ? formatScoreWithUnit(metrics.overallLatest, rubric)
      : partialMeasuredAvg !== null
        ? formatScoreWithUnit(partialMeasuredAvg, rubric)
        : 'Chưa có dữ liệu';
  const growthSubtitle =
    metrics.overallBaseline !== null &&
    metrics.overallLatest !== null &&
    progress.comparison_available
      ? `${formatNumberVi(metrics.overallBaseline)} → ${formatScoreWithUnit(metrics.overallLatest, rubric)}`
      : measuredLatestScores.length > 0 && measuredLatestScores.length < 4
        ? `Đánh giá đầu vào (${measuredLatestScores.length}/4 kỹ năng)`
        : 'Đánh giá đầu vào';

  const attendanceParts: string[] = [];
  if (metrics.attendanceRate !== null) {
    attendanceParts.push(`Chuyên cần ${formatNumberVi(metrics.attendanceRate)}%`);
  }
  if (metrics.assignmentRate !== null) {
    attendanceParts.push(`Bài tập ${formatNumberVi(metrics.assignmentRate)}%`);
  }

  return (
    <div className="flex flex-col gap-5">
      <Card
        aria-label="So sánh năng lực"
        className="overflow-hidden rounded-3xl border-border/80 bg-card shadow-xs"
      >
        <CardContent className="learning-comparison flex flex-col gap-5 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-4">
            <div className="flex min-w-0 flex-col gap-1">
              <div className="flex items-center gap-1.5">
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Điểm theo kỹ năng
                </h2>
                <InfoTip label="Quy tắc so sánh">
                  So sánh các kết quả đã công bố theo cùng bộ tiêu chí. Bản điều chỉnh chỉ thay kết
                  quả cũ sau khi được công bố.
                </InfoTip>
              </div>
              <p className="text-xs font-medium text-muted-foreground">
                {formatScaleSubtitle(rubric)}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="progress-rubric" className="sr-only">
                Bộ tiêu chí so sánh
              </label>
              <NativeSelect
                id="progress-rubric"
                value={progress.rubric_version}
                onChange={(event) => onSelectRubric(event.target.value)}
                className="min-h-11 min-w-[200px]"
              >
                {availableRubrics.map((item) => (
                  <option key={item.version} value={item.version}>
                    {formatScaleSubtitle(item)}
                  </option>
                ))}
              </NativeSelect>
              <Link
                to={roadmapHref}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <IconMap2 size={15} stroke={1.85} aria-hidden="true" />
                <span>{roadmapLabel}</span>
              </Link>
            </div>
          </div>

          {rubric.review_status === 'pending_specialist_review' && (
            <Notice>
              Bộ tiêu chí này đang chờ chuyên gia thẩm định nội dung trước khi áp dụng chính thức.
            </Notice>
          )}

          {!progress.baseline ? (
            pceRoadmap?.framework ? (
              <Empty>
                <div className="flex flex-col gap-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="info">
                      Đầu vào sơ bộ: {pceRoadmap.framework.entry_cefr} → Mục tiêu:{' '}
                      {pceRoadmap.framework.target_cefr}
                    </Badge>
                  </div>
                  <p className="m-0 font-medium text-foreground">
                    Đang chờ giáo viên xác nhận sau buổi 1.
                  </p>
                  <p className="m-0 text-xs text-muted-foreground">
                    Biểu đồ so sánh điểm 4 kỹ năng sẽ tự động cập nhật sau khi giáo viên công bố kết
                    quả đánh giá chính thức.
                  </p>
                </div>
              </Empty>
            ) : (
              <Empty>Chưa có kết quả đánh giá được công bố.</Empty>
            )
          ) : (
            <>
              {!progress.comparison_available && (
                <p className="learning-explanation text-sm text-muted-foreground">
                  Mới có một lần đánh giá. Cần thêm một lần đánh giá được công bố để so sánh.
                </p>
              )}

              <div
                className="grid grid-cols-1 gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/70 sm:grid-cols-2 lg:grid-cols-4"
                role="group"
                aria-label="Chỉ số hiệu quả lộ trình"
              >
                <div className="flex flex-col justify-between gap-2 bg-card p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Tăng trưởng thực
                    </span>
                    <IconTrendingUp
                      size={16}
                      stroke={2}
                      className="text-primary"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <strong className="text-lg font-bold tracking-tight text-primary tabular-nums">
                      {deltaLabel}
                    </strong>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {growthSubtitle}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-2 bg-card p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Kỹ năng tiến bộ rõ nhất
                    </span>
                    <IconFlame
                      size={16}
                      stroke={2}
                      className={
                        metrics.strongestGain
                          ? LEARNER_SKILL_META[metrics.strongestGain.skill].textClass
                          : 'text-muted-foreground'
                      }
                      aria-hidden="true"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {metrics.strongestGain && (
                        <span className={LEARNER_SKILL_META[metrics.strongestGain.skill].textClass}>
                          {renderSkillIcon(metrics.strongestGain.skill, 15)}
                        </span>
                      )}
                      <strong className="text-base font-bold tracking-tight text-foreground">
                        {metrics.strongestGain
                          ? skillNames[metrics.strongestGain.skill]
                          : progress.comparison_available
                            ? 'Cân bằng'
                            : 'Chờ tái đánh giá'}
                      </strong>
                    </div>
                    {metrics.strongestGain && (
                      <Badge
                        variant="success"
                        className="text-[11px]"
                        icon={<IconArrowUpRight size={12} stroke={2} aria-hidden="true" />}
                      >
                        {formatDeltaWithUnit(metrics.strongestGain.delta, rubric)}
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-2 bg-card p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Chuyên cần & Bài tập
                    </span>
                    <IconCalendarCheck
                      size={16}
                      stroke={2}
                      className="text-learner-teal"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                      {metrics.attendanceRate !== null && metrics.assignmentRate !== null
                        ? `${formatNumberVi(metrics.attendanceRate)}% / ${formatNumberVi(metrics.assignmentRate)}%`
                        : metrics.attendanceRate !== null
                          ? `${formatNumberVi(metrics.attendanceRate)}%`
                          : metrics.assignmentRate !== null
                            ? `${formatNumberVi(metrics.assignmentRate)}%`
                            : 'Chưa ghi nhận'}
                    </strong>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {attendanceParts.length > 0
                        ? attendanceParts.join(' · ')
                        : `${progress.lessons.completed} buổi · ${progress.assignments.reviewed} bài`}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-2 bg-card p-4">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Mục tiêu lộ trình
                    </span>
                    <IconTargetArrow
                      size={16}
                      stroke={2}
                      className="text-primary"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                      {roadmapKpi.value}
                    </strong>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {roadmapKpi.subtitle}
                    </span>
                  </div>
                </div>
              </div>

              <div className="learning-measurements grid divide-y divide-border/70 border-b border-border/70 pb-4 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                <ProgressMeasurementCard
                  label="Lần đầu"
                  value={progress.baseline}
                  enrollmentId={enrollment.id}
                  assessmentBasePath={assessmentBasePath}
                  hasOfficialRecord={Boolean(
                    progress.baseline && officialAssessmentIds.has(progress.baseline.id),
                  )}
                  fallbackHref={roadmapHref}
                />
                <ProgressMeasurementCard
                  label="Gần nhất"
                  value={progress.latest}
                  enrollmentId={enrollment.id}
                  assessmentBasePath={assessmentBasePath}
                  hasOfficialRecord={Boolean(
                    progress.latest && officialAssessmentIds.has(progress.latest.id),
                  )}
                  fallbackHref={roadmapHref}
                  highlight={Boolean(
                    progress.latest && progress.latest.id !== progress.baseline.id,
                  )}
                />
              </div>

              <div className="grid gap-5 lg:grid-cols-12">
                <div className="lg:col-span-6">
                  <SkillDumbbellChart
                    skills={progress.skills}
                    targetMap={targetMap}
                    rubric={rubric}
                    comparisonAvailable={progress.comparison_available}
                  />
                </div>
                <div className="lg:col-span-6">
                  {trendPoints.length > 0 ? (
                    <ScoreTrendChart
                      points={trendPoints}
                      rubric={rubric}
                      checkpoints={checkpoints}
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                      Chưa đủ mốc thời gian để dựng biểu đồ xu hướng.
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {isValidProgressTimeline(timeline) && (
        <ProgressTimelineChart timeline={timeline} enrollmentId={enrollment.id} role={role} />
      )}

      <Card
        aria-label="Buổi học và bài tập"
        className="rounded-3xl border-border/80 bg-card shadow-xs"
      >
        <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
          <div className="flex items-center gap-1.5">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Buổi học và bài tập
            </h2>
            <InfoTip label="Ghi chú theo dõi điểm">
              Điểm đánh giá năng lực được theo dõi riêng với điểm bài tập.
            </InfoTip>
          </div>
          <EffortBreakdownChart lessons={progress.lessons} assignments={progress.assignments} />
        </CardContent>
      </Card>
    </div>
  );
}
