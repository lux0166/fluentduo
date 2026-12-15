import { useState } from 'react';
import { Link } from 'react-router';
import { IconActivity, IconArrowRight, IconCheck, IconSparkles } from '@tabler/icons-react';
import type { Assignment, Enrollment, Lesson } from './api';
import { skillNames, type Skill } from './assessment-data';
import { dateKey } from './dates';
import { formatExamPaperDisplay } from './exams/exams-utils';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  ACTIVITY_14D_CATEGORIES,
  buildActivity14dModel,
  buildInsightSankey,
  buildSkillMix,
  sanitizeInProgressItems,
  type DailyActivity14dEntry,
  type InProgressStudyItem,
  type SankeyFlow,
} from './learner-dashboard-analytics-utils';

const SOURCE_Y: Record<SankeyFlow['sourceKind'], number> = {
  assignments: 44,
  fsrs: 120,
  gaps: 196,
};

const TARGET_Y: Record<Skill, number> = {
  listening: 34,
  speaking: 92,
  reading: 150,
  writing: 208,
};

const SOURCE_STROKE: Record<SankeyFlow['sourceKind'], string> = {
  assignments: 'var(--learner-coral)',
  fsrs: 'var(--learner-dot-gold)',
  gaps: 'var(--learner-teal)',
};

function buildWeekDays(days = 7): ReadonlyArray<{ key: string; label: string }> {
  const result: Array<{ key: string; label: string }> = [];
  const today = new Date();
  for (let offset = -3; offset <= days - 4; offset++) {
    const d = new Date(today.getTime() + offset * 24 * 60 * 60 * 1000);
    const iso = d.toISOString();
    const key = dateKey(iso);
    const short = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      weekday: 'short',
    }).format(d);
    result.push({ key, label: short });
  }
  return result;
}

export function LearnerDashboardThroughputView({
  enrollment,
  assignments,
  upcomingLessons,
  dailyUsed,
  dailyLimit,
  dueReviewCount,
  consumedCredits,
  totalCredits,
}: {
  enrollment: Enrollment;
  assignments: readonly Assignment[];
  upcomingLessons: readonly Lesson[];
  dailyUsed: number;
  dailyLimit: number | null;
  dueReviewCount: number;
  consumedCredits: number;
  totalCredits: number;
}) {
  const days = buildWeekDays(7);
  const dailyCounts = days.map((day) => {
    const lessonHits = upcomingLessons.filter((l) => dateKey(l.starts_at) === day.key).length;
    const taskHits = assignments.filter((a) => dateKey(a.action_due_at) === day.key).length;
    return {
      ...day,
      total: lessonHits + taskHits,
      lessonHits,
      taskHits,
    };
  });
  const maxDayTotal = Math.max(1, ...dailyCounts.map((d) => d.total));

  const skillMix = buildSkillMix(
    assignments.map((a) => ({
      skill: a.focus_skill,
    })),
  );
  const creditRatio =
    totalCredits > 0 ? Math.min(100, Math.round((consumedCredits / totalCredits) * 100)) : 0;

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="learner-dashboard-throughput">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Card className="gap-1.5 rounded-2xl bg-[color:var(--learner-surface-card)] p-4 shadow-none">
          <span className="text-xs font-medium text-muted-foreground">Tổng bài tập hồ sơ</span>
          <strong className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {assignments.length}
          </strong>
          <span className="text-xs text-muted-foreground">
            {upcomingLessons.length} buổi học sắp tới trong khung lịch
          </span>
        </Card>

        <Card className="gap-1.5 rounded-2xl bg-[color:var(--learner-surface-card)] p-4 shadow-none">
          <span className="text-xs font-medium text-muted-foreground">
            Nhịp tự luyện &amp; ôn thẻ
          </span>
          <strong className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {dailyLimit !== null ? `${dailyUsed}/${dailyLimit} lượt` : `${dailyUsed} lượt hôm nay`}
          </strong>
          <span className="text-xs text-muted-foreground">
            {dueReviewCount} thẻ ôn tập đang chờ
          </span>
        </Card>

        <Card className="gap-1.5 rounded-2xl bg-[color:var(--learner-surface-card)] p-4 shadow-none">
          <span className="text-xs font-medium text-muted-foreground">Tiến độ quỹ buổi học</span>
          <strong className="text-2xl font-bold tracking-tight text-foreground tabular-nums">
            {consumedCredits}/{totalCredits}
          </strong>
          <span className="text-xs text-muted-foreground">Đã sử dụng {creditRatio}% gói học</span>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
        <Card className="gap-3 rounded-2xl bg-[color:var(--learner-surface-card)] p-5 shadow-none">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Mật độ lịch & hạn bài 7 ngày quanh hôm nay
              </h2>
              <p className="text-xs text-muted-foreground">
                Tổng hợp buổi học 1-1 và hạn nộp bài tập theo ngày (giờ Việt Nam).
              </p>
            </div>
            <Badge variant="outline">7 ngày</Badge>
          </div>
          <div className="grid grid-cols-7 gap-2 pt-2">
            {dailyCounts.map((day) => {
              const barPct =
                day.total > 0 ? Math.max(18, Math.round((day.total / maxDayTotal) * 100)) : 8;
              return (
                <div key={day.key} className="flex flex-col items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-foreground tabular-nums">
                    {day.total}
                  </span>
                  <div className="flex h-24 w-full max-w-8 items-end justify-center rounded-xl bg-muted/55 p-1">
                    <div
                      className={cn(
                        'w-full rounded-lg transition-colors',
                        day.total > 0 ? 'bg-[color:var(--learner-teal)]' : 'bg-border',
                      )}
                      style={{ height: `${barPct}%` }}
                    />
                  </div>
                  <span className="text-[11px] font-medium text-muted-foreground">{day.label}</span>
                </div>
              );
            })}
          </div>
        </Card>

        <Card className="gap-3 rounded-2xl bg-[color:var(--learner-surface-card)] p-5 shadow-none">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Phân bổ bài tập theo 4 kỹ năng
            </h2>
            <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
              <Link to={`/student/bai-tap?ho-so=${encodeURIComponent(enrollment.id)}`}>
                <span>Mở Bài tập</span>
                <IconArrowRight data-icon="inline-end" aria-hidden="true" />
              </Link>
            </Button>
          </div>
          {skillMix.length > 0 ? (
            <div className="flex flex-col gap-3 pt-1">
              {skillMix.map((slice) => (
                <div key={slice.skill} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground">{slice.label}</span>
                    <span className="text-muted-foreground tabular-nums">
                      {slice.count} bài ({slice.percent}%)
                    </span>
                  </div>
                  <div className="learner-bar-track" aria-hidden="true">
                    <div className="learner-bar-fill-teal" style={{ width: `${slice.percent}%` }} />
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-xl border border-dashed border-border bg-muted/35 p-3 text-xs text-muted-foreground">
              Chưa có bài tập gán kỹ năng cụ thể trong hồ sơ này.
            </p>
          )}
        </Card>
      </div>
    </div>
  );
}

export function LearnerDashboardInsightsView({
  enrollmentId,
  overdueTasks,
  dueReviewCount,
  skills,
}: {
  enrollmentId: string;
  overdueTasks: number;
  dueReviewCount: number;
  skills: ReadonlyArray<{ skill: Skill; gap: number; taskCount: number }>;
}) {
  const { totalIssues, flows, cards } = buildInsightSankey({
    enrollmentId,
    overdueTasks,
    dueReviewCount,
    skills,
  });
  const [selectedFlowId, setSelectedFlowId] = useState<string | null>(null);
  const [dismissedCardIds, setDismissedCardIds] = useState<ReadonlySet<string>>(new Set());

  const activeFlow = flows.find((f) => f.id === selectedFlowId) ?? flows[0] ?? null;
  const visibleCards = cards.filter((c) => !dismissedCardIds.has(c.id));

  if (totalIssues === 0) {
    return (
      <Card
        data-testid="learner-dashboard-insights"
        className="flex flex-col items-start gap-3 rounded-2xl bg-[color:var(--learner-surface-card)] p-6 shadow-none"
      >
        <div className="inline-flex items-center gap-2 rounded-full bg-status-success-bg px-3 py-1 text-xs font-semibold text-status-success-fg">
          <IconCheck size={14} stroke={2} aria-hidden="true" />
          <span>Nhịp học ổn định</span>
        </div>
        <h2 className="text-base font-semibold text-foreground">
          Chưa phát hiện điểm nghẽn nào trên lộ trình hiện tại
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">
          Không có bài tập quá hạn, thẻ ôn tập tồn đọng hay kỹ năng lệch mục tiêu. Bạn có thể luyện
          thêm hội thoại Nói 1–1 để giữ phản xạ.
        </p>
        <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
          <Link to={`/student/tu-luyen?ho-so=${encodeURIComponent(enrollmentId)}`}>
            <span>Mở Tự luyện AI</span>
            <IconArrowRight data-icon="inline-end" aria-hidden="true" />
          </Link>
        </Button>
      </Card>
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-4" data-testid="learner-dashboard-insights">
      <Card className="gap-4 rounded-2xl bg-[color:var(--learner-surface-card)] p-5 shadow-none">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Điểm cần ưu tiên theo 4 kỹ năng
            </h2>
            <p className="text-xs text-muted-foreground">
              Theo dõi nguồn tác động (Bài tập, Ôn tập, Mục tiêu) đổ về từng kỹ năng để chọn việc
              cần xử lý trước.
            </p>
          </div>
          <Badge variant="info">{totalIssues} điểm cần chú ý</Badge>
        </div>

        <div className="overflow-x-auto">
          <svg
            viewBox="0 0 640 242"
            role="img"
            aria-label="Phân bổ nguồn cần chú ý theo 4 kỹ năng"
            className="h-auto w-full min-w-[300px]"
          >
            {flows.map((flow) => {
              const y1 = SOURCE_Y[flow.sourceKind];
              const y2 = TARGET_Y[flow.targetSkill];
              const isSelected = activeFlow?.id === flow.id;
              const strokeWidth = Math.max(3, Math.min(18, Math.round(flow.percent * 0.35)));
              const d = `M 194 ${y1} C 324 ${y1}, 344 ${y2}, 476 ${y2}`;
              return (
                <path
                  key={flow.id}
                  d={d}
                  fill="none"
                  stroke={SOURCE_STROKE[flow.sourceKind]}
                  strokeWidth={isSelected ? strokeWidth + 3 : strokeWidth}
                  strokeOpacity={isSelected ? 0.92 : 0.38}
                  strokeLinecap="round"
                />
              );
            })}

            {(['assignments', 'fsrs', 'gaps'] as const).map((sourceKind) => {
              const label =
                sourceKind === 'assignments'
                  ? 'Bài tập cần xử lý'
                  : sourceKind === 'fsrs'
                    ? 'Thẻ ôn tập đến hạn'
                    : 'Khoảng cách mục tiêu';
              const y = SOURCE_Y[sourceKind];
              return (
                <g key={sourceKind}>
                  <rect
                    x={8}
                    y={y - 18}
                    width={186}
                    height={36}
                    rx={12}
                    fill="var(--card)"
                    stroke="var(--border)"
                  />
                  <circle cx={24} cy={y} r={5} fill={SOURCE_STROKE[sourceKind]} />
                  <text x={36} y={y + 4} fontSize={12} fontWeight={600} fill="var(--foreground)">
                    {label}
                  </text>
                </g>
              );
            })}

            {(['listening', 'speaking', 'reading', 'writing'] as const).map((skill) => {
              const y = TARGET_Y[skill];
              const hasIncoming = flows.some((f) => f.targetSkill === skill);
              return (
                <g key={skill}>
                  <rect
                    x={476}
                    y={y - 18}
                    width={156}
                    height={36}
                    rx={12}
                    fill={hasIncoming ? 'var(--learner-accent-soft)' : 'var(--card)'}
                    stroke={hasIncoming ? 'var(--learner-accent-border)' : 'var(--border)'}
                  />
                  <text
                    x={492}
                    y={y + 4}
                    fontSize={12}
                    fontWeight={600}
                    fill={hasIncoming ? 'var(--learner-accent-ink)' : 'var(--muted-foreground)'}
                  >
                    {skillNames[skill]}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="Chọn nhóm ưu tiên theo kỹ năng để xem chi tiết"
        >
          {flows.map((flow) => {
            const selected = activeFlow?.id === flow.id;
            return (
              <button
                key={flow.id}
                type="button"
                aria-pressed={selected}
                onClick={() => setSelectedFlowId(flow.id)}
                className={cn(
                  'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                  selected
                    ? 'border-[color:var(--learner-accent-border)] bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                    : 'border-border bg-card text-foreground hover:bg-muted',
                )}
              >
                <span>
                  {flow.sourceLabel} → {flow.targetLabel} ({flow.percent}%)
                </span>
              </button>
            );
          })}
        </div>

        {activeFlow && (
          <div
            className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-3"
            data-testid="learner-sankey-detail"
          >
            <div className="flex items-center gap-2 text-xs text-foreground">
              <IconActivity
                size={16}
                stroke={1.75}
                className="shrink-0 text-primary"
                aria-hidden="true"
              />
              <span>
                <strong>{activeFlow.sourceLabel}</strong> đóng góp khoảng{' '}
                <strong>{activeFlow.percent}%</strong> trọng số chú ý vào kỹ năng{' '}
                <strong>{activeFlow.targetLabel}</strong>.
              </span>
            </div>
            <Button variant="outline" size="sm" className="min-h-11 rounded-full bg-card" asChild>
              <Link to={activeFlow.href}>
                <span>Xử lý nhánh này</span>
                <IconArrowRight data-icon="inline-end" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        )}
      </Card>

      {visibleCards.length > 0 && (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {visibleCards.map((card) => {
            const severityBadgeClass =
              card.severity === 'warning'
                ? 'border-status-warning-border bg-status-warning-bg text-status-warning-fg'
                : card.severity === 'highlight'
                  ? 'border-[color:var(--learner-accent-border)] bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                  : 'border-status-info-border bg-status-info-bg text-status-info-fg';
            return (
              <Card
                key={card.id}
                className="justify-between gap-3 rounded-2xl bg-[color:var(--learner-surface-card)] p-4 shadow-none"
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-foreground">
                      <IconSparkles
                        size={14}
                        stroke={1.75}
                        className="shrink-0 text-primary"
                        aria-hidden="true"
                      />
                      <span>{card.title}</span>
                    </span>
                    <Badge variant="outline" className={cn('shrink-0', severityBadgeClass)}>
                      {card.metric}
                    </Badge>
                  </div>
                  <p className="text-xs leading-relaxed text-muted-foreground">{card.detail}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                    <Link to={card.to}>{card.actionLabel}</Link>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11 rounded-full"
                    onClick={() =>
                      setDismissedCardIds((prev) => {
                        const next = new Set(prev);
                        next.add(card.id);
                        return next;
                      })
                    }
                  >
                    Để sau
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function DashboardInProgressCard({
  items,
}: {
  items?: readonly InProgressStudyItem[] | null | undefined;
}) {
  const safeItems = sanitizeInProgressItems(items);
  if (safeItems.length === 0) return null;

  return (
    <Card
      aria-label="Bài đang làm"
      data-testid="dashboard-in-progress-card"
      className="gap-3 rounded-2xl border-border bg-[color:var(--learner-surface-card)] px-4 py-3 shadow-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold tracking-tight text-foreground">Bài đang làm</h2>
        <Badge variant="info" className="tabular-nums">
          {safeItems.length} phiên chưa xong
        </Badge>
      </div>

      <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
        {safeItems.map((item) => (
          <div
            key={`${item.kind}:${item.id}`}
            className="flex min-w-0 items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-3.5 py-2.5"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant={item.kind === 'exam' ? 'warning' : 'secondary'}
                  className="px-2 py-0 text-[11px]"
                >
                  {item.kind === 'exam' ? 'Luyện đề' : 'Tự luyện AI'}
                </Badge>
              </div>
              <span className="truncate text-sm font-semibold text-foreground">
                {item.kind === 'exam' ? formatExamPaperDisplay(item.title).title : item.title}
              </span>
              {item.subtitle && (
                <span className="truncate text-xs text-muted-foreground">{item.subtitle}</span>
              )}
            </div>

            <Button
              variant="outline"
              size="sm"
              className="min-h-11 shrink-0 rounded-full px-3.5 text-xs font-semibold"
              asChild
            >
              <Link to={item.href}>
                <span>Tiếp tục</span>
                <IconArrowRight data-icon="inline-end" stroke={1.85} aria-hidden="true" />
              </Link>
            </Button>
          </div>
        ))}
      </div>
    </Card>
  );
}

export function DashboardActivity14dCard({
  entries,
  asOfDate,
}: {
  entries?: readonly DailyActivity14dEntry[] | null | undefined;
  asOfDate?: string | null | undefined;
}) {
  const model = buildActivity14dModel({ entries, asOfDate });
  const activeSummary =
    model.grandTotal > 0
      ? `${model.grandTotal} hoạt động trong ${model.activeDays}/14 ngày`
      : 'Chưa có hoạt động trong 14 ngày qua';

  return (
    <Card
      aria-label="Hoạt động 14 ngày qua"
      data-testid="dashboard-activity-14d"
      className="gap-3 rounded-2xl border-border bg-[color:var(--learner-surface-card)] px-4 py-3.5 shadow-none"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold tracking-tight text-foreground">14 ngày qua</h2>
        <span className="text-xs font-medium text-muted-foreground tabular-nums">
          {activeSummary}
        </span>
      </div>

      <ul
        className="m-0 flex list-none flex-wrap items-center gap-x-3.5 gap-y-1.5 p-0 text-xs text-muted-foreground"
        aria-label="Phân loại hoạt động trong 14 ngày qua"
      >
        {ACTIVITY_14D_CATEGORIES.map((category) => {
          const catTotal = model.categoryTotals[category.key];
          return (
            <li key={category.key} className="inline-flex items-center gap-1.5 tabular-nums">
              <span
                className="inline-block size-2.5 shrink-0 rounded-[3px]"
                style={{ backgroundColor: category.colorVar }}
                aria-hidden="true"
              />
              <span className="font-medium text-foreground">{category.label}</span>
              <span>({catTotal})</span>
            </li>
          );
        })}
      </ul>

      <figure
        className="m-0 flex min-w-0 flex-col gap-1.5 pt-1"
        role="img"
        aria-label={`Tổng hợp hoạt động học tập 14 ngày qua: ${activeSummary}`}
      >
        <div
          className="grid min-w-0 items-end gap-1 border-b border-border/80 pb-1.5 sm:gap-2"
          style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}
        >
          {model.days.map((day) => {
            const heightPct =
              day.total > 0 ? Math.max(16, Math.round((day.total / model.maxTotal) * 100)) : 0;
            const detailParts = ACTIVITY_14D_CATEGORIES.filter(
              (cat) => day.segments[cat.key] > 0,
            ).map((cat) => `${cat.label}: ${day.segments[cat.key]}`);
            const tooltipText =
              day.total > 0
                ? `${day.shortLabel} (${day.weekdayLabel}): ${day.total} hoạt động (${detailParts.join(', ')})`
                : `${day.shortLabel} (${day.weekdayLabel}): Chưa có hoạt động`;

            return (
              <div
                key={day.date}
                title={tooltipText}
                data-activity-date={day.date}
                data-activity-total={day.total}
                className="flex min-w-0 flex-col items-center gap-1"
              >
                <span className="h-3.5 text-[10px] leading-none font-semibold text-foreground tabular-nums">
                  {day.total > 0 ? day.total : ''}
                </span>
                <div className="flex h-24 w-full items-end justify-center">
                  {day.total > 0 ? (
                    <div
                      className="flex w-full max-w-6 flex-col-reverse overflow-hidden rounded-t-[4px]"
                      style={{ height: `${heightPct}%` }}
                    >
                      {ACTIVITY_14D_CATEGORIES.map((cat) => {
                        const count = day.segments[cat.key];
                        if (count <= 0) return null;
                        return (
                          <div
                            key={cat.key}
                            data-category={cat.key}
                            style={{
                              flexGrow: count,
                              backgroundColor: cat.colorVar,
                              minHeight: '3px',
                            }}
                          />
                        );
                      })}
                    </div>
                  ) : (
                    <div className="h-[2px] w-full max-w-6 bg-border/80" aria-hidden="true" />
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div
          className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums sm:hidden"
          aria-hidden="true"
        >
          <span>{model.days[0]?.shortLabel}</span>
          <span>{model.days[4]?.shortLabel}</span>
          <span>{model.days[9]?.shortLabel}</span>
          <span className="font-semibold text-foreground">Hôm nay</span>
        </div>

        <div
          className="hidden min-w-0 gap-2 sm:grid"
          style={{ gridTemplateColumns: 'repeat(14, minmax(0, 1fr))' }}
          aria-hidden="true"
        >
          {model.days.map((day) => (
            <span
              key={`lbl-${day.date}`}
              className={cn(
                'truncate text-center text-[10px] leading-tight tabular-nums',
                day.isToday ? 'font-semibold text-foreground' : 'text-muted-foreground',
              )}
            >
              {day.isToday ? 'Nay' : day.shortLabel}
            </span>
          ))}
        </div>

        <figcaption className="sr-only">
          {model.grandTotal > 0
            ? `Trong 14 ngày gần nhất có ${model.grandTotal} lượt học trải đều trên ${model.activeDays} ngày.`
            : 'Chưa có hoạt động học tập nào được ghi nhận trong 14 ngày qua.'}
        </figcaption>
      </figure>
    </Card>
  );
}
