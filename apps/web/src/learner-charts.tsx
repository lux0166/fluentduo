import { useId, useState } from 'react';
import { IconArrowDownRight, IconArrowUpRight, IconFlag, IconMinus } from '@tabler/icons-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  XAxis,
  YAxis,
} from 'recharts';
import { assessmentSkills, skillNames, type Skill } from './assessment-data';
import {
  CEFR_LEVELS,
  cefrBandIndex,
  normalizeScore,
  type TrendPoint,
} from './learner-charts-utils';
import { LEARNER_SKILL_META, renderSkillIcon } from './learner-skill-meta';
import type { SkillVisualTheme } from './learner-skill-meta';
import { useMotion } from './motion';
import {
  formatDeltaWithUnit,
  formatNumberVi,
  formatScoreWithUnit,
  type CefrLevel,
  type CheckpointWithRubric,
  type ProgressWithRubric,
  type RubricMetadata,
} from './rubric-catalog';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from '@/components/ui/chart';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

export { LEARNER_SKILL_META, renderSkillIcon };
export type { SkillVisualTheme };

export function SkillRadarChart({
  currentScores,
  baselineScores,
  targetScores,
  rubric,
  activeSkill,
  onSelectSkill,
}: {
  currentScores: ReadonlyMap<Skill, number>;
  baselineScores?: ReadonlyMap<Skill, number> | undefined;
  targetScores?: ReadonlyMap<Skill, number> | undefined;
  rubric: RubricMetadata;
  activeSkill?: Skill | undefined;
  onSelectSkill?: ((skill: Skill) => void) | undefined;
}) {
  const { reduced } = useMotion();
  const [showBaseline, setShowBaseline] = useState(true);
  const [showTarget, setShowTarget] = useState(true);

  const hasBaseline = Boolean(baselineScores && baselineScores.size > 0);
  const hasTarget = Boolean(targetScores && targetScores.size > 0);

  const radarData = assessmentSkills.map((skill) => {
    const rawCurrent = currentScores.get(skill);
    const current = rawCurrent !== undefined && Number.isFinite(rawCurrent) ? rawCurrent : 0;
    const rawBaseline = baselineScores?.get(skill);
    const baseline = rawBaseline !== undefined && Number.isFinite(rawBaseline) ? rawBaseline : null;
    const rawTarget = targetScores?.get(skill);
    const target = rawTarget !== undefined && Number.isFinite(rawTarget) ? rawTarget : null;
    return {
      skill,
      label: skillNames[skill],
      current,
      currentDisplay: rawCurrent !== undefined && Number.isFinite(rawCurrent) ? rawCurrent : null,
      baseline,
      target,
    };
  });

  const definedTargetCount = radarData.filter((item) => item.target !== null).length;

  const radarChartConfig = {
    current: {
      label: 'Hiện tại',
      color: 'var(--primary)',
    },
    baseline: {
      label: 'Đầu vào',
      color: 'var(--muted-foreground)',
    },
    target: {
      label: 'Đích lộ trình',
      color: 'var(--learner-teal)',
    },
  } satisfies ChartConfig;

  const radarAriaLabel = `Biểu đồ radar 4 kỹ năng: ${radarData
    .map(
      (item) =>
        `${item.label} ${item.currentDisplay !== null ? formatScoreWithUnit(item.currentDisplay, rubric) : 'chưa có điểm'}`,
    )
    .join(', ')}`;

  const renderAngleTick = (props: {
    x?: number | string;
    y?: number | string;
    index?: number;
    textAnchor?: 'inherit' | 'start' | 'middle' | 'end';
  }) => {
    const idx = typeof props.index === 'number' ? props.index : 0;
    const item = radarData[idx];
    const numX = typeof props.x === 'number' ? props.x : Number(props.x ?? 0);
    const numY = typeof props.y === 'number' ? props.y : Number(props.y ?? 0);
    if (!item || !Number.isFinite(numX) || !Number.isFinite(numY)) {
      return <g />;
    }
    const anchor = props.textAnchor ?? 'middle';
    const baseDy = idx === 0 ? -6 : idx === 2 ? 4 : -2;
    const scoreText = item.currentDisplay !== null ? formatNumberVi(item.currentDisplay) : '—';
    return (
      <text
        x={numX}
        y={numY}
        textAnchor={anchor}
        className="fill-foreground text-[12px] font-semibold"
      >
        <tspan x={numX} dy={baseDy}>
          {item.label}
        </tspan>
        <tspan
          x={numX}
          dy={13}
          className="fill-muted-foreground text-[11px] font-semibold tabular-nums"
        >
          {scoreText}
        </tspan>
      </text>
    );
  };

  return (
    <div className="flex min-w-0 flex-col gap-3 border-t border-border/70 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold text-foreground">Năng lực 4 kỹ năng</span>
        {(hasBaseline || hasTarget) && (
          <div className="flex flex-wrap items-center gap-1.5">
            {hasBaseline && (
              <button
                type="button"
                aria-pressed={showBaseline}
                onClick={() => setShowBaseline((prev) => !prev)}
                className={cn(
                  'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                  showBaseline
                    ? 'border-foreground/30 bg-card text-foreground shadow-2xs'
                    : 'border-border bg-muted text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <span
                  aria-hidden="true"
                  className="inline-block w-3 border-t-2 border-dashed border-muted-foreground"
                />
                <span>Đầu vào</span>
              </button>
            )}
            {hasTarget && (
              <button
                type="button"
                aria-pressed={showTarget}
                onClick={() => setShowTarget((prev) => !prev)}
                className={cn(
                  'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                  showTarget
                    ? 'border-foreground/30 bg-card text-foreground shadow-2xs'
                    : 'border-border bg-muted text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                <span
                  aria-hidden="true"
                  className="inline-block w-3 border-t-2 border-dotted border-learner-teal"
                />
                <span>Đích</span>
              </button>
            )}
          </div>
        )}
      </div>

      <ChartContainer
        config={radarChartConfig}
        className="mx-auto aspect-square h-[250px] w-full max-w-[320px]"
        initialDimension={{ width: 300, height: 250 }}
        role="img"
        aria-label={radarAriaLabel}
      >
        <RadarChart
          data={radarData}
          outerRadius="68%"
          margin={{ top: 18, right: 32, bottom: 18, left: 32 }}
        >
          <ChartTooltip
            cursor={false}
            content={
              <ChartTooltipContent
                indicator="line"
                valueFormatter={(val) => formatScoreWithUnit(Number(val), rubric)}
              />
            }
          />
          <PolarGrid gridType="circle" radialLines className="fill-primary/5 stroke-border" />
          <PolarAngleAxis dataKey="label" tick={renderAngleTick} />
          <PolarRadiusAxis
            angle={90}
            domain={[rubric.scale_min, rubric.scale_max]}
            tickCount={rubric.scale_max === 9 ? 4 : 5}
            tick={false}
            axisLine={false}
          />
          {hasTarget && showTarget && definedTargetCount >= 3 && (
            <Radar
              name="Đích lộ trình"
              dataKey="target"
              stroke="var(--color-target)"
              strokeDasharray="3 3"
              strokeWidth={1.75}
              fill="var(--color-target)"
              fillOpacity={0.08}
              dot={{ r: 3.5, fill: 'var(--color-target)', stroke: 'var(--card)', strokeWidth: 1.5 }}
              isAnimationActive={!reduced}
              animationDuration={reduced ? 0 : 400}
            />
          )}
          {hasTarget && showTarget && definedTargetCount > 0 && definedTargetCount < 3 && (
            <Radar
              name="Đích lộ trình"
              dataKey="target"
              stroke="none"
              fill="none"
              connectNulls={false}
              dot={(dotProps) => {
                const { cx, cy, index, value } = dotProps;
                if (value == null || typeof cx !== 'number' || typeof cy !== 'number') {
                  return <g key={`target-empty-${index}`} />;
                }
                return (
                  <circle
                    key={`target-dot-${index}`}
                    cx={cx}
                    cy={cy}
                    r={4.5}
                    fill="var(--color-target)"
                    stroke="var(--card)"
                    strokeWidth={1.5}
                  />
                );
              }}
              isAnimationActive={!reduced}
            />
          )}
          {hasBaseline && showBaseline && (
            <Radar
              name="Đầu vào"
              dataKey="baseline"
              stroke="var(--color-baseline)"
              strokeDasharray="4 4"
              strokeWidth={1.75}
              fill="var(--color-baseline)"
              fillOpacity={0.06}
              dot={false}
              isAnimationActive={!reduced}
              animationDuration={reduced ? 0 : 400}
            />
          )}
          <Radar
            name="Hiện tại"
            dataKey="current"
            stroke="var(--color-current)"
            fill="var(--color-current)"
            fillOpacity={0.22}
            strokeWidth={2.25}
            dot={(dotProps) => {
              const { cx, cy, index } = dotProps;
              const item = typeof index === 'number' ? radarData[index] : undefined;
              if (!item || typeof cx !== 'number' || typeof cy !== 'number') {
                return <g key={`cur-empty-${index}`} />;
              }
              const meta = LEARNER_SKILL_META[item.skill];
              const isSelected = activeSkill === item.skill;
              return (
                <circle
                  key={`cur-dot-${item.skill}`}
                  cx={cx}
                  cy={cy}
                  r={isSelected ? 6.5 : 4.75}
                  fill={meta.strokeVar}
                  stroke="var(--card)"
                  strokeWidth={2}
                />
              );
            }}
            activeDot={{ r: 6, stroke: 'var(--card)', strokeWidth: 2 }}
            isAnimationActive={!reduced}
            animationDuration={reduced ? 0 : 450}
          />
        </RadarChart>
      </ChartContainer>

      {onSelectSkill && (
        <div
          className="grid grid-cols-2 gap-1.5 sm:grid-cols-4"
          role="group"
          aria-label="Chọn kỹ năng xem chi tiết"
        >
          {radarData.map((item) => {
            const meta = LEARNER_SKILL_META[item.skill];
            const isSelected = activeSkill === item.skill;
            return (
              <button
                key={item.skill}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectSkill(item.skill)}
                className={cn(
                  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border px-2 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                  isSelected
                    ? meta.chipClass
                    : 'border-border/80 bg-card text-foreground hover:bg-muted/60',
                )}
              >
                <span
                  className={cn('size-2 shrink-0 rounded-full', meta.dotClass)}
                  aria-hidden="true"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="sr-only">
        <table>
          <caption>Bảng số liệu biểu đồ radar năng lực</caption>
          <thead>
            <tr>
              <th>Kỹ năng</th>
              <th>Hiện tại</th>
              {hasBaseline && <th>Đầu vào</th>}
              {hasTarget && <th>Đích lộ trình</th>}
            </tr>
          </thead>
          <tbody>
            {radarData.map((item) => (
              <tr key={item.skill}>
                <td>{item.label}</td>
                <td>
                  {item.currentDisplay !== null
                    ? formatScoreWithUnit(item.currentDisplay, rubric)
                    : 'Chưa có điểm'}
                </td>
                {hasBaseline && (
                  <td>
                    {item.baseline !== null ? formatScoreWithUnit(item.baseline, rubric) : '—'}
                  </td>
                )}
                {hasTarget && (
                  <td>{item.target !== null ? formatScoreWithUnit(item.target, rubric) : '—'}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function CefrScaleGauge({
  currentLevel,
  baselineLevel,
}: {
  currentLevel: CefrLevel | null;
  baselineLevel?: CefrLevel | null | undefined;
}) {
  const currentIdx = cefrBandIndex(currentLevel);
  const baselineIdx = cefrBandIndex(baselineLevel);
  if (currentIdx < 0) return null;

  return (
    <div
      className="flex flex-col gap-2 pt-1"
      aria-label={`Thang trình độ CEFR hiện tại ${currentLevel}`}
    >
      <div className="flex items-center justify-between gap-2 text-xs">
        <span className="font-medium text-muted-foreground">Khung tham chiếu CEFR</span>
        <span className="font-semibold text-foreground tabular-nums">
          {baselineIdx >= 0 && baselineIdx !== currentIdx && baselineLevel
            ? `${baselineLevel} → ${currentLevel}`
            : currentLevel}
        </span>
      </div>
      <div
        className="grid grid-cols-4 gap-1.5 sm:grid-cols-7 sm:gap-1"
        role="list"
        aria-label="7 bậc CEFR"
      >
        {CEFR_LEVELS.map((level, index) => {
          const isCurrent = index === currentIdx;
          const isReached = index < currentIdx;
          const isBaseline = index === baselineIdx && baselineIdx !== currentIdx;
          return (
            <div
              key={level}
              role="listitem"
              aria-current={isCurrent ? 'step' : undefined}
              className={cn(
                'flex min-h-8 min-w-0 items-center justify-center rounded-lg border px-1 text-xs font-semibold tabular-nums',
                isCurrent
                  ? 'border-transparent bg-primary text-primary-foreground shadow-2xs'
                  : isBaseline
                    ? 'border-input border-dashed bg-secondary text-foreground'
                    : isReached
                      ? 'border-border bg-muted/70 text-foreground'
                      : 'border-border/70 bg-muted/40 text-muted-foreground',
              )}
            >
              {level}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SkillDumbbellChart({
  skills,
  targetMap,
  rubric,
  comparisonAvailable,
}: {
  skills: ProgressWithRubric['skills'];
  targetMap?: ReadonlyMap<Skill, number> | undefined;
  rubric: RubricMetadata;
  comparisonAvailable: boolean;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold tracking-tight text-foreground">
          Biên độ Đầu vào → Gần nhất
        </h3>
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-full border-2 border-muted-foreground bg-card"
            />
            <span>Đầu vào</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2.5 rounded-full bg-primary" />
            <span>Gần nhất</span>
          </span>
          {targetMap && targetMap.size > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="h-3 w-0.5 rounded-full bg-learner-teal" />
              <span>Đích</span>
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-col divide-y divide-border/70">
        {assessmentSkills.map((skill) => {
          const row = skills.find((item) => item.skill === skill);
          const meta = LEARNER_SKILL_META[skill];
          const deltaValue = comparisonAvailable ? row?.delta : null;
          const targetScore = targetMap?.get(skill);

          const baseRatio = normalizeScore(row?.baseline, rubric);
          const latestRatio = normalizeScore(row?.latest, rubric);
          const targetRatio = normalizeScore(targetScore, rubric);

          const pad = 12;
          const span = 336;
          const xBase = baseRatio !== null ? pad + baseRatio * span : null;
          const xLatest = latestRatio !== null ? pad + latestRatio * span : null;
          const xTarget = targetRatio !== null ? pad + targetRatio * span : null;
          const isDrop = deltaValue !== null && deltaValue !== undefined && deltaValue < 0;

          return (
            <section
              className="learning-skill flex flex-col gap-2 py-3 first:pt-1 last:pb-1"
              key={skill}
              aria-label={'Kỹ năng ' + skillNames[skill]}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={meta.textClass}>{renderSkillIcon(skill, 15)}</span>
                  <h4 className="text-sm font-semibold text-foreground">{skillNames[skill]}</h4>
                  {targetScore !== undefined && (
                    <span className="rounded-md border border-status-success-border/70 bg-learner-teal-soft/75 px-1.5 py-0.5 text-[11px] font-medium text-learner-teal tabular-nums">
                      Đích {formatNumberVi(targetScore)}
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {row?.baseline == null && row?.latest == null ? (
                    <>
                      <span className="text-xs font-medium text-muted-foreground">Chưa đo</span>
                      <Badge variant="secondary" className="text-[11px]">
                        GV xác nhận buổi 1
                      </Badge>
                    </>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5 text-xs tabular-nums">
                        <span className="sr-only">Lần đầu</span>
                        <span className="text-muted-foreground">
                          {row?.baseline == null
                            ? 'Chưa đo'
                            : formatScoreWithUnit(row.baseline, rubric)}
                        </span>
                        <span aria-hidden="true" className="text-muted-foreground">
                          →
                        </span>
                        <span className="sr-only">Gần nhất</span>
                        <strong className="font-bold text-foreground">
                          {row?.latest == null
                            ? 'Chưa đo'
                            : formatScoreWithUnit(row.latest, rubric)}
                        </strong>
                      </div>

                      <Badge
                        variant={
                          deltaValue === null || deltaValue === undefined
                            ? 'secondary'
                            : deltaValue > 0
                              ? 'success'
                              : deltaValue < 0
                                ? 'destructive'
                                : 'secondary'
                        }
                        className="learning-delta text-[11px]"
                        icon={
                          deltaValue !== null && deltaValue !== undefined ? (
                            deltaValue > 0 ? (
                              <IconArrowUpRight size={13} stroke={2} aria-hidden="true" />
                            ) : deltaValue < 0 ? (
                              <IconArrowDownRight size={13} stroke={2} aria-hidden="true" />
                            ) : (
                              <IconMinus size={13} stroke={2} aria-hidden="true" />
                            )
                          ) : undefined
                        }
                      >
                        {formatDeltaWithUnit(deltaValue, rubric)}
                      </Badge>
                    </>
                  )}
                </div>
              </div>

              <svg viewBox="0 0 360 28" className="h-7 w-full" aria-hidden="true">
                <rect x={pad} y={11} width={span} height={6} rx={3} fill="var(--secondary)" />
                {[0.25, 0.5, 0.75].map((pct) => (
                  <line
                    key={pct}
                    x1={pad + span * pct}
                    y1={10}
                    x2={pad + span * pct}
                    y2={18}
                    stroke="var(--card)"
                    strokeWidth={1.5}
                    opacity={0.75}
                  />
                ))}
                {xBase !== null && xLatest !== null && Math.abs(xLatest - xBase) > 0.5 && (
                  <line
                    x1={xBase}
                    y1={14}
                    x2={xLatest}
                    y2={14}
                    stroke={isDrop ? 'var(--destructive)' : meta.strokeVar}
                    strokeWidth={5}
                    strokeLinecap="round"
                    strokeDasharray={isDrop ? '3 3' : undefined}
                  />
                )}
                {xTarget !== null && (
                  <line
                    x1={xTarget}
                    y1={4}
                    x2={xTarget}
                    y2={24}
                    stroke="var(--learner-teal)"
                    strokeWidth={2}
                    strokeDasharray="2 2"
                  />
                )}
                {xBase !== null && (
                  <circle
                    cx={xBase}
                    cy={14}
                    r={5}
                    fill="var(--card)"
                    stroke="var(--muted-foreground)"
                    strokeWidth={2.25}
                  />
                )}
                {xLatest !== null && (
                  <circle
                    cx={xLatest}
                    cy={14}
                    r={6}
                    fill={isDrop ? 'var(--destructive)' : meta.strokeVar}
                    stroke="var(--card)"
                    strokeWidth={2}
                  />
                )}
              </svg>
            </section>
          );
        })}
      </div>
    </div>
  );
}

export function ScoreTrendChart({
  points,
  rubric,
  checkpoints = [],
}: {
  points: readonly TrendPoint[];
  rubric: RubricMetadata;
  checkpoints?: readonly CheckpointWithRubric[] | undefined;
}) {
  const areaGradId = useId();
  const [mode, setMode] = useState<'overall' | 'skills'>('overall');
  const [selectedIndex, setSelectedIndex] = useState<number>(() => Math.max(0, points.length - 1));

  const safeIdx = Math.min(Math.max(0, selectedIndex), Math.max(0, points.length - 1));
  const activePoint = points[safeIdx];

  if (points.length === 0) return null;

  const completedCheckpointDates = new Set(
    checkpoints
      .filter((cp) => cp.status === 'completed' && cp.rubric_version === rubric.version)
      .map((cp) => cp.comparison?.latest?.assessed_at)
      .filter((v): v is string => Boolean(v)),
  );

  const ticks =
    rubric.scale_max === 9 && rubric.scale_min === 0 ? [0, 3, 6, 9] : [0, 25, 50, 75, 100];

  const trendData = points.map((pt) => ({
    id: pt.id,
    label: pt.label,
    overall: pt.overall,
    listening: pt.scores.listening ?? null,
    speaking: pt.scores.speaking ?? null,
    reading: pt.scores.reading ?? null,
    writing: pt.scores.writing ?? null,
    isBaseline: pt.isBaseline,
    isLatest: pt.isLatest,
  }));

  const trendChartConfig = {
    overall: { label: 'Tổng điểm', color: 'var(--primary)' },
    listening: { label: skillNames.listening, color: LEARNER_SKILL_META.listening.strokeVar },
    speaking: { label: skillNames.speaking, color: LEARNER_SKILL_META.speaking.strokeVar },
    reading: { label: skillNames.reading, color: LEARNER_SKILL_META.reading.strokeVar },
    writing: { label: skillNames.writing, color: LEARNER_SKILL_META.writing.strokeVar },
  } satisfies ChartConfig;

  const trendAriaLabel = `Biểu đồ xu hướng ${points.length} lần đánh giá: ${points
    .map(
      (pt) => `${pt.label} ${pt.overall !== null ? formatScoreWithUnit(pt.overall, rubric) : ''}`,
    )
    .join(', ')}`;

  return (
    <div className="flex min-w-0 flex-col justify-between gap-3 border-t border-border/70 pt-4 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold tracking-tight text-foreground">
          Xu hướng qua các lần đánh giá
        </h3>
        {points.length >= 2 && (
          <ToggleGroup
            type="single"
            value={mode}
            onValueChange={(value) => {
              if (value === 'overall' || value === 'skills') setMode(value);
            }}
            aria-label="Chế độ xem xu hướng"
          >
            <ToggleGroupItem value="overall" className="px-3 text-xs">
              Tổng điểm
            </ToggleGroupItem>
            <ToggleGroupItem value="skills" className="px-3 text-xs">
              4 kỹ năng
            </ToggleGroupItem>
          </ToggleGroup>
        )}
      </div>

      {activePoint && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 pb-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <strong className="font-semibold text-foreground tabular-nums">
              {activePoint.label}
            </strong>
            {activePoint.isBaseline && (
              <Badge variant="outline" className="text-[11px]">
                Đầu vào
              </Badge>
            )}
            {completedCheckpointDates.has(activePoint.assessedAt) && (
              <Badge
                variant="success"
                className="text-[11px]"
                icon={<IconFlag size={12} stroke={2} aria-hidden="true" />}
              >
                Mốc tái đánh giá
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-semibold text-foreground tabular-nums">
            {activePoint.overall !== null && mode === 'overall' && (
              <span className="text-primary">
                Tổng {formatScoreWithUnit(activePoint.overall, rubric)}
              </span>
            )}
            {assessmentSkills.map((skill) => {
              const val = activePoint.scores[skill];
              if (val === undefined) return null;
              return (
                <span
                  key={skill}
                  className={cn(
                    'inline-flex items-center gap-1.5',
                    mode === 'skills' ? 'text-foreground' : 'text-muted-foreground',
                  )}
                >
                  {mode === 'skills' && (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'inline-block h-0.5 w-3 rounded-full',
                        LEARNER_SKILL_META[skill].barClass,
                      )}
                    />
                  )}
                  <span>
                    {skillNames[skill]} {formatNumberVi(val)}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      )}

      <ChartContainer
        config={trendChartConfig}
        className="aspect-auto h-[220px] w-full"
        initialDimension={{ width: 460, height: 220 }}
        role="img"
        aria-label={trendAriaLabel}
      >
        {mode === 'overall' || points.length === 1 ? (
          <AreaChart data={trendData} margin={{ top: 14, right: 18, left: 0, bottom: 4 }}>
            <defs>
              <linearGradient id={areaGradId} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="var(--color-overall)" stopOpacity={0.22} />
                <stop offset="95%" stopColor="var(--color-overall)" stopOpacity={0.02} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              padding={{ left: 22, right: 22 }}
            />
            <YAxis
              domain={[rubric.scale_min, rubric.scale_max]}
              ticks={ticks}
              tickLine={false}
              axisLine={false}
              width={34}
              tickFormatter={(val) => formatNumberVi(Number(val))}
            />
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  indicator="dot"
                  valueFormatter={(val) => formatScoreWithUnit(Number(val), rubric)}
                />
              }
            />
            <Area
              type="monotone"
              dataKey="overall"
              stroke="var(--color-overall)"
              fill={`url(#${areaGradId})`}
              strokeWidth={2.5}
              dot={(dotProps) => {
                const { cx, cy, index, value } = dotProps;
                const pt = typeof index === 'number' ? trendData[index] : undefined;
                if (value == null || !pt || typeof cx !== 'number' || typeof cy !== 'number') {
                  return <g key={`trend-empty-${index}`} />;
                }
                const isSelected = index === safeIdx;
                return (
                  <circle
                    key={`trend-dot-${pt.id}`}
                    cx={cx}
                    cy={cy}
                    r={isSelected ? 5.5 : 4}
                    fill={pt.isBaseline && !pt.isLatest ? 'var(--card)' : 'var(--color-overall)'}
                    stroke="var(--color-overall)"
                    strokeWidth={2}
                  />
                );
              }}
              activeDot={{ r: 6, stroke: 'var(--card)', strokeWidth: 2 }}
              isAnimationActive={false}
            />
          </AreaChart>
        ) : (
          <LineChart data={trendData} margin={{ top: 14, right: 18, left: 0, bottom: 4 }}>
            <CartesianGrid vertical={false} strokeDasharray="3 3" />
            <XAxis
              dataKey="label"
              tickLine={false}
              axisLine={false}
              tickMargin={8}
              padding={{ left: 22, right: 22 }}
            />
            <YAxis
              domain={[rubric.scale_min, rubric.scale_max]}
              ticks={ticks}
              tickLine={false}
              axisLine={false}
              width={34}
              tickFormatter={(val) => formatNumberVi(Number(val))}
            />
            <ChartTooltip
              cursor={false}
              content={
                <ChartTooltipContent
                  indicator="line"
                  valueFormatter={(val) => formatScoreWithUnit(Number(val), rubric)}
                />
              }
            />
            {assessmentSkills.map((skill) => (
              <Line
                key={skill}
                type="monotone"
                dataKey={skill}
                stroke={`var(--color-${skill})`}
                strokeWidth={2.25}
                connectNulls
                dot={{
                  r: 3.5,
                  fill: `var(--color-${skill})`,
                  strokeWidth: 1.5,
                  stroke: 'var(--card)',
                }}
                activeDot={{
                  r: 5.5,
                  fill: `var(--color-${skill})`,
                  stroke: 'var(--card)',
                  strokeWidth: 2,
                }}
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        )}
      </ChartContainer>

      {points.length >= 2 && (
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Chọn mốc đánh giá trên xu hướng"
        >
          {points.map((pt, idx) => {
            const isSelected = idx === safeIdx;
            return (
              <button
                key={pt.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedIndex(idx)}
                className={cn(
                  'inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-xs font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                  isSelected
                    ? 'border-foreground/25 bg-card text-foreground shadow-xs'
                    : 'border-border/80 bg-muted/40 text-muted-foreground hover:bg-muted/70 hover:text-foreground',
                )}
              >
                <span>{pt.isBaseline ? `Đầu vào (${pt.label})` : pt.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface EffortSegment {
  label: string;
  count: number;
  barClass: string;
  dotClass: string;
}

function SegmentedEffortRow({
  title,
  segments,
}: {
  title: string;
  segments: readonly EffortSegment[];
}) {
  const total = segments.reduce((sum, seg) => sum + Math.max(0, seg.count), 0);
  return (
    <div className="flex flex-col gap-3 lg:pr-6">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        <span className="text-xs font-semibold text-muted-foreground tabular-nums">
          Tổng {total}
        </span>
      </div>

      <div
        className="flex h-3 w-full overflow-hidden rounded-full bg-secondary"
        role="img"
        aria-label={`${title}: ${segments.map((s) => `${s.label} ${s.count}`).join(', ')}`}
      >
        {total > 0 &&
          segments.map((seg) =>
            seg.count > 0 ? (
              <div
                key={seg.label}
                style={{ width: `${(seg.count / total) * 100}%` }}
                className={cn('h-full first:rounded-l-full last:rounded-r-full', seg.barClass)}
              />
            ) : null,
          )}
      </div>

      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
        {segments.map((seg) => (
          <div
            key={seg.label}
            className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 text-xs"
          >
            <dt className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
              <span
                aria-hidden="true"
                className={cn('size-2 shrink-0 rounded-full', seg.dotClass)}
              />
              <span className="truncate">{seg.label}</span>
            </dt>
            <dd className="shrink-0 whitespace-nowrap font-bold text-foreground tabular-nums">
              {seg.count}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export function EffortBreakdownChart({
  lessons,
  assignments,
}: {
  lessons: ProgressWithRubric['lessons'];
  assignments: ProgressWithRubric['assignments'];
}) {
  const unsubmitted = Math.max(0, assignments.assigned - assignments.submitted);
  const awaitingReview = Math.max(0, assignments.submitted - assignments.reviewed);

  const lessonBarSegments: EffortSegment[] = [
    {
      label: 'Buổi đã học',
      count: lessons.completed,
      barClass: 'bg-learner-dot-teal',
      dotClass: 'bg-learner-dot-teal',
    },
    {
      label: 'Buổi đã đặt',
      count: lessons.scheduled,
      barClass: 'bg-primary',
      dotClass: 'bg-primary',
    },
    {
      label: 'Buổi đã đổi lịch',
      count: lessons.rescheduled ?? 0,
      barClass: 'bg-learner-dot-gold',
      dotClass: 'bg-learner-dot-gold',
    },
    {
      label: 'Buổi đã hủy',
      count: lessons.cancelled,
      barClass: 'bg-muted-foreground/45',
      dotClass: 'bg-muted-foreground/45',
    },
    {
      label: 'Buổi vắng',
      count: lessons.no_show,
      barClass: 'bg-destructive',
      dotClass: 'bg-destructive',
    },
  ];

  const assignmentBarSegments: EffortSegment[] = [
    {
      label: 'Bài tập đã chấm',
      count: assignments.reviewed,
      barClass: 'bg-learner-dot-teal',
      dotClass: 'bg-learner-dot-teal',
    },
    {
      label: 'Chờ chấm',
      count: awaitingReview,
      barClass: 'bg-primary',
      dotClass: 'bg-primary',
    },
    {
      label: 'Chưa nộp',
      count: unsubmitted,
      barClass: 'bg-learner-dot-gold',
      dotClass: 'bg-learner-dot-gold',
    },
  ];

  const totalAssignments = assignments.assigned;

  return (
    <div className="grid gap-6 lg:grid-cols-2 lg:divide-x lg:divide-border/70">
      <SegmentedEffortRow title="Buổi học 1–1" segments={lessonBarSegments} />

      <div className="flex flex-col gap-3 border-t border-border/70 pt-5 lg:border-t-0 lg:pt-0 lg:pl-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">Bài tập thực hành</h3>
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            Tổng {totalAssignments}
          </span>
        </div>

        <div
          className="flex h-3 w-full overflow-hidden rounded-full bg-secondary"
          role="img"
          aria-label={`Bài tập: Đã chấm ${assignments.reviewed}, Chờ chấm ${awaitingReview}, Chưa nộp ${unsubmitted}`}
        >
          {totalAssignments > 0 &&
            assignmentBarSegments.map((seg) =>
              seg.count > 0 ? (
                <div
                  key={seg.label}
                  style={{ width: `${(seg.count / totalAssignments) * 100}%` }}
                  className={cn('h-full first:rounded-l-full last:rounded-r-full', seg.barClass)}
                />
              ) : null,
            )}
        </div>

        <dl className="grid grid-cols-1 gap-x-4 gap-y-2 min-[420px]:grid-cols-3">
          <div className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 text-xs">
            <dt className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-border" />
              <span className="truncate">Bài tập đã giao</span>
            </dt>
            <dd className="shrink-0 whitespace-nowrap font-bold text-foreground tabular-nums">
              {assignments.assigned}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 text-xs">
            <dt className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-primary" />
              <span className="truncate">Bài tập đã nộp</span>
            </dt>
            <dd className="shrink-0 whitespace-nowrap font-bold text-foreground tabular-nums">
              {assignments.submitted}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2 border-b border-border/60 py-1.5 text-xs">
            <dt className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
              <span
                aria-hidden="true"
                className="size-2 shrink-0 rounded-full bg-learner-dot-teal"
              />
              <span className="truncate">Bài tập đã chấm</span>
            </dt>
            <dd className="shrink-0 whitespace-nowrap font-bold text-foreground tabular-nums">
              {assignments.reviewed}
            </dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
