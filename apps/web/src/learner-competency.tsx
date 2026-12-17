import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import {
  IconArrowDownRight,
  IconArrowUpRight,
  IconCircleCheck,
  IconClock,
  IconMinus,
} from '@tabler/icons-react';
import type { Enrollment, Plan } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Assessment, Skill } from './assessment-data';
import { calendarDate, fullDay, timeLabel } from './dates';
import {
  CefrScaleGauge,
  LEARNER_SKILL_META,
  renderSkillIcon,
  SkillRadarChart,
} from './learner-charts';
import {
  extractPlanTargetMap,
  findBaselineAssessment,
  normalizeScore,
} from './learner-charts-utils';
import {
  computeAssessmentOverallSummaryClient,
  formatCriterionScore,
  formatDeltaWithUnit,
  formatNumberVi,
  formatScaleSubtitle,
  formatScoreWithUnit,
  resolveRubricMetadata,
  taskDisplayLabel,
} from './rubric-catalog';
import type { RubricMetadata } from './rubric-catalog';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { NativeSelect } from '@/components/ui/native-select';
import { Notice } from './ui';

export function LearnerCompetencyView({
  enrollment,
  studentName,
  assessments,
  current,
  activePlan,
  planRubricVersion,
  rubrics,
  onSelectAssessment,
}: {
  enrollment: Enrollment;
  studentName: string;
  assessments: readonly Assessment[];
  current: Assessment;
  activePlan?: Plan | undefined;
  planRubricVersion?: string | undefined;
  rubrics?: readonly RubricMetadata[];
  onSelectAssessment: (id: string) => void;
}) {
  const location = useLocation();
  const returnTo = `${location.pathname}${location.search}`;
  const [activeSkill, setActiveSkill] = useState<Skill | undefined>(undefined);

  const rubric = resolveRubricMetadata(current.rubric_version, rubrics, current.rubric);
  const replaced = assessments.some((row) => row.supersedes_id === current.id);

  const baseline = findBaselineAssessment(assessments, rubric.version);
  const hasBaselineOverlay = Boolean(baseline && baseline.id !== current.id);

  const currentMap = new Map<Skill, number>();
  for (const row of current.scores) {
    if (Number.isFinite(row.score)) currentMap.set(row.skill, row.score);
  }

  const baselineMap = new Map<Skill, number>();
  if (hasBaselineOverlay && baseline) {
    for (const row of baseline.scores) {
      if (Number.isFinite(row.score)) baselineMap.set(row.skill, row.score);
    }
  }

  const targetMap = extractPlanTargetMap(activePlan, planRubricVersion, rubric.version);

  const computedOverall = computeAssessmentOverallSummaryClient(rubric, current.scores);
  const overallScore =
    current.overall_score !== undefined && current.overall_score !== null
      ? current.overall_score
      : (computedOverall?.overall_score ?? null);
  const cefrLevel =
    current.cefr_level !== undefined && current.cefr_level !== null
      ? current.cefr_level
      : (computedOverall?.cefr_level ?? null);

  const baselineComputed =
    hasBaselineOverlay && baseline
      ? computeAssessmentOverallSummaryClient(rubric, baseline.scores)
      : null;
  const baselineOverall =
    hasBaselineOverlay && baseline
      ? baseline.overall_score !== undefined && baseline.overall_score !== null
        ? baseline.overall_score
        : (baselineComputed?.overall_score ?? null)
      : null;
  const baselineCefr =
    hasBaselineOverlay && baseline
      ? baseline.cefr_level !== undefined && baseline.cefr_level !== null
        ? baseline.cefr_level
        : (baselineComputed?.cefr_level ?? null)
      : null;

  const overallDelta =
    hasBaselineOverlay && overallScore !== null && baselineOverall !== null
      ? Math.round((overallScore - baselineOverall) * 100) / 100
      : null;

  const criterionScores = current.criterion_scores ?? [];
  const criterionSkills = assessmentSkills.filter((skill) =>
    criterionScores.some((item) => item.skill === skill),
  );

  const sortedSkills = [...current.scores]
    .filter((item) => Number.isFinite(item.score))
    .sort((a, b) => b.score - a.score);
  const strongestSkill = sortedSkills[0];
  const prioritySkill =
    sortedSkills.length >= 2 ? sortedSkills[sortedSkills.length - 1] : undefined;
  const showSkillInsights = Boolean(
    strongestSkill && prioritySkill && strongestSkill.score > prioritySkill.score,
  );

  return (
    <Card
      className="assessment-result overflow-hidden rounded-3xl border-border bg-[color:var(--learner-surface-card)] shadow-none"
      aria-label="Kết quả đánh giá"
    >
      <section className="border-b border-border/70 bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={current.status === 'draft' ? 'warning' : 'success'}
                className={cn('pill', current.status === 'draft' ? 'pending' : 'positive')}
                icon={
                  current.status === 'draft' ? (
                    <IconClock size={13} stroke={2} aria-hidden="true" />
                  ) : (
                    <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
                  )
                }
              >
                {current.status === 'draft'
                  ? 'Bản nháp'
                  : replaced
                    ? 'Đã được điều chỉnh'
                    : 'Đã công bố'}
              </Badge>
              {current.supersedes_id && <Badge variant="outline">Bản điều chỉnh</Badge>}
              <span className="text-xs font-medium text-muted-foreground">
                {formatScaleSubtitle(rubric)}
              </span>
            </div>
            <h2 className="mt-2 text-lg font-bold tracking-tight text-foreground sm:text-xl">
              {enrollment.course_title_snapshot} · {studentName}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              Đánh giá {fullDay(current.assessed_at)}
              {current.published_at &&
                ` · Công bố ${fullDay(current.published_at)} · ${timeLabel(current.published_at)}`}
            </p>
          </div>

          <div className="w-full min-w-0 max-w-full sm:w-auto sm:min-w-[290px]">
            <label htmlFor="assessment-choice" className="sr-only">
              Lần đánh giá
            </label>
            <NativeSelect
              id="assessment-choice"
              value={current.id}
              className="w-full min-w-0 max-w-full rounded-xl border-border/80 bg-card text-xs sm:text-sm"
              onChange={(event) => onSelectAssessment(event.target.value)}
            >
              {assessments.map((row) => {
                const rowRubric = resolveRubricMetadata(row.rubric_version, rubrics, row.rubric);
                return (
                  <option key={row.id} value={row.id}>
                    {calendarDate(row.assessed_at)} {timeLabel(row.assessed_at)}
                    {row.rubric_version !== 'internal-v1' ? ' · ' + rowRubric.title : ''} ·{' '}
                    {row.status === 'draft' ? 'Bản nháp' : 'Đã công bố'}
                    {row.supersedes_id ? ' · Điều chỉnh' : ''}
                    {assessments.some(
                      (item) => item.status === 'published' && item.supersedes_id === row.id,
                    )
                      ? ' · Đã thay thế'
                      : ''}
                  </option>
                );
              })}
            </NativeSelect>
          </div>
        </div>

        {rubric.review_status === 'pending_specialist_review' && (
          <div className="mt-4">
            <Notice>
              Bộ tiêu chí này đang chờ chuyên gia thẩm định nội dung trước khi áp dụng chính thức.
            </Notice>
          </div>
        )}

        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(300px,0.95fr)] lg:items-stretch">
          <div className="flex min-w-0 flex-col justify-between gap-3.5">
            {overallScore !== null && cefrLevel && (
              <div
                className="assessment-overall-summary flex flex-col gap-3 border-b border-border/70 pb-4"
                data-testid="assessment-overall-summary"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">Tổng hợp năng lực</span>
                  <Badge variant="success" className="pill positive">
                    CEFR {cefrLevel}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <strong className="text-2xl font-bold tracking-tight text-foreground tabular-nums sm:text-3xl">
                    {rubric.unit_label === 'band'
                      ? `Overall Band ${formatNumberVi(overallScore)}/${formatNumberVi(rubric.scale_max)}`
                      : `Tổng trung bình 4 kỹ năng: ${formatNumberVi(overallScore)}/${formatNumberVi(rubric.scale_max)}`}
                  </strong>
                  {overallDelta !== null && (
                    <Badge
                      variant={
                        overallDelta > 0
                          ? 'success'
                          : overallDelta < 0
                            ? 'destructive'
                            : 'secondary'
                      }
                      icon={
                        overallDelta > 0 ? (
                          <IconArrowUpRight size={13} stroke={2} aria-hidden="true" />
                        ) : overallDelta < 0 ? (
                          <IconArrowDownRight size={13} stroke={2} aria-hidden="true" />
                        ) : (
                          <IconMinus size={13} stroke={2} aria-hidden="true" />
                        )
                      }
                    >
                      {formatDeltaWithUnit(overallDelta, rubric)}
                    </Badge>
                  )}
                </div>

                {hasBaselineOverlay && baselineOverall !== null && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    So với đầu vào ({formatScoreWithUnit(baselineOverall, rubric)} ·{' '}
                    {calendarDate(baseline?.assessed_at ?? '')})
                  </p>
                )}
              </div>
            )}

            {showSkillInsights && strongestSkill && prioritySkill && (
              <div
                className="grid grid-cols-1 divide-y divide-border/70 border-b border-border/70 pb-3.5 sm:grid-cols-2 sm:divide-x sm:divide-y-0"
                role="group"
                aria-label="Phân tích nhanh kỹ năng"
              >
                <div className="flex items-center justify-between gap-2 py-2 sm:py-0 sm:pr-4">
                  <div className="min-w-0">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Điểm mạnh nhất
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-foreground">
                      <span className={LEARNER_SKILL_META[strongestSkill.skill].textClass}>
                        {renderSkillIcon(strongestSkill.skill, 14)}
                      </span>
                      <span className="truncate">{skillNames[strongestSkill.skill]}</span>
                    </span>
                  </div>
                  <strong className="shrink-0 text-sm font-bold text-learner-teal tabular-nums">
                    {formatScoreWithUnit(strongestSkill.score, rubric)}
                  </strong>
                </div>

                <div className="flex items-center justify-between gap-2 py-2 sm:py-0 sm:pl-4">
                  <div className="min-w-0">
                    <span className="block text-[11px] font-medium text-muted-foreground">
                      Ưu tiên cải thiện
                    </span>
                    <span className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-foreground">
                      <span className={LEARNER_SKILL_META[prioritySkill.skill].textClass}>
                        {renderSkillIcon(prioritySkill.skill, 14)}
                      </span>
                      <span className="truncate">{skillNames[prioritySkill.skill]}</span>
                    </span>
                  </div>
                  <strong className="shrink-0 text-sm font-bold text-foreground tabular-nums">
                    {formatScoreWithUnit(prioritySkill.score, rubric)}
                  </strong>
                </div>
              </div>
            )}

            <CefrScaleGauge currentLevel={cefrLevel} baselineLevel={baselineCefr} />
          </div>

          <SkillRadarChart
            currentScores={currentMap}
            baselineScores={hasBaselineOverlay ? baselineMap : undefined}
            targetScores={targetMap.size > 0 ? targetMap : undefined}
            rubric={rubric}
            activeSkill={activeSkill}
            onSelectSkill={(skill) =>
              setActiveSkill((prev) => (prev === skill ? undefined : skill))
            }
          />
        </div>
      </section>

      <div className="flex flex-col gap-5 p-5 sm:p-6">
        <div
          className="flex flex-col divide-y divide-border/70"
          role="group"
          aria-label="Điểm theo 4 kỹ năng"
        >
          {assessmentSkills.map((skill) => {
            const value = current.scores.find((score) => score.skill === skill);
            const meta = LEARNER_SKILL_META[skill];
            const ratio = normalizeScore(value?.score, rubric) ?? 0;
            const baseVal = baselineMap.get(skill);
            const targetVal = targetMap.get(skill);
            const delta =
              hasBaselineOverlay && value && baseVal !== undefined
                ? Math.round((value.score - baseVal) * 100) / 100
                : null;
            const isHighlighted = activeSkill === skill;

            return (
              <section
                key={skill}
                aria-label={skillNames[skill]}
                className={cn(
                  'flex flex-col gap-2.5 py-4 transition-colors first:pt-1 last:pb-1',
                  isHighlighted &&
                    'rounded-xl bg-learner-accent-soft/60 px-3 ring-1 ring-inset ring-primary/30',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                        <span className={meta.textClass}>{renderSkillIcon(skill, 15)}</span>
                        <span>{skillNames[skill]}</span>
                      </h3>
                      {delta !== null && (
                        <span
                          className={cn(
                            'text-xs font-semibold tabular-nums',
                            delta > 0
                              ? 'text-learner-teal'
                              : delta < 0
                                ? 'text-status-danger-fg'
                                : 'text-muted-foreground',
                          )}
                        >
                          {delta > 0 ? '+' : ''}
                          {formatNumberVi(delta)}
                        </span>
                      )}
                      {(baseVal !== undefined || targetVal !== undefined) && (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {baseVal !== undefined ? `Đầu vào ${formatNumberVi(baseVal)}` : ''}
                          {baseVal !== undefined && targetVal !== undefined ? ' · ' : ''}
                          {targetVal !== undefined
                            ? `Đích ${formatScoreWithUnit(targetVal, rubric)}`
                            : ''}
                        </span>
                      )}
                    </div>
                    {value?.rationale && (
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                        {value.rationale}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 shrink-0">
                    <p className="assessment-point text-xl font-bold tracking-tight text-foreground tabular-nums">
                      {value ? (
                        rubric.unit_label === 'band' ? (
                          <>
                            Band {formatNumberVi(value.score)}
                            <span className="text-xs font-medium text-muted-foreground">
                              /{formatNumberVi(rubric.scale_max)}
                            </span>
                          </>
                        ) : (
                          <>
                            {formatNumberVi(value.score)}
                            <span className="text-xs font-medium text-muted-foreground">
                              /{formatNumberVi(rubric.scale_max)}
                            </span>
                          </>
                        )
                      ) : (
                        <span className="text-sm font-medium text-muted-foreground">
                          Chưa đánh giá
                        </span>
                      )}
                    </p>
                    <Link
                      to={
                        '/student/tu-luyen?ho-so=' +
                        encodeURIComponent(enrollment.id) +
                        '&ky-nang=' +
                        encodeURIComponent(skill)
                      }
                      state={{ returnTo }}
                      className="fleet-pill-btn"
                    >
                      Luyện {skillNames[skill]}
                    </Link>
                  </div>
                </div>

                <div className="learner-bar-track" aria-hidden="true">
                  <div
                    className={cn('h-full rounded-full', meta.barClass)}
                    style={{ width: `${Math.round(ratio * 100)}%` }}
                  />
                </div>
              </section>
            );
          })}
        </div>

        {criterionSkills.length > 0 && (
          <section className="flex flex-col gap-3" aria-label="Chi tiết tiêu chí chấm điểm">
            <div className="flex items-center gap-1">
              <h3 className="text-sm font-semibold text-foreground">Chi tiết theo tiêu chí</h3>
              <InfoTip label="Giải thích chi tiết tiêu chí">
                Điểm từng tiêu chí thành phần cấu thành nên điểm tổng của mỗi kỹ năng theo bộ rubric
                đã chọn.
              </InfoTip>
            </div>
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {criterionSkills.map((skill) => {
                const items = criterionScores.filter((item) => item.skill === skill);
                const taskCode = items[0]?.task_code;
                const meta = LEARNER_SKILL_META[skill];
                return (
                  <div className="flex flex-col gap-3 border-t border-border/70 pt-3.5" key={skill}>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5">
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                        <span className={meta.textClass}>{renderSkillIcon(skill, 15)}</span>
                        <span>{skillNames[skill]}</span>
                      </span>
                      {taskCode && (
                        <span className="text-xs text-muted-foreground">
                          {taskDisplayLabel(taskCode)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col gap-3">
                      {items.map((item) => {
                        const pct = Math.round((normalizeScore(item.score, rubric) ?? 0) * 100);
                        return (
                          <div key={item.criterion_id} className="flex flex-col gap-1">
                            <div className="flex items-baseline justify-between gap-2 text-xs">
                              <span className="font-medium text-foreground">{item.title}</span>
                              <span className="shrink-0 font-bold text-foreground tabular-nums">
                                {formatCriterionScore(item.score, rubric)}
                              </span>
                            </div>
                            <div
                              className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
                              aria-hidden="true"
                            >
                              <div
                                className={cn('h-full rounded-full', meta.barClass)}
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                            {item.rationale && (
                              <p className="whitespace-pre-wrap text-[11px] leading-relaxed text-muted-foreground">
                                {item.rationale}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        <div className="grid gap-4 border-t border-border/70 pt-4 md:grid-cols-2">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Nhận xét chung</h3>
            <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
              {current.comment || 'Chưa có nhận xét chung.'}
            </p>
          </div>

          {current.correction_reason && (
            <div>
              <h3 className="text-sm font-semibold text-foreground">Lý do điều chỉnh</h3>
              <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                {current.correction_reason}
              </p>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
