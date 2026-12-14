import { useRef, useState } from 'react';
import { Link } from 'react-router';
import {
  IconAward,
  IconChartBar,
  IconFlame,
  IconMap2,
  IconMessageChatbot,
} from '@tabler/icons-react';
import { useLoad } from './api';
import { dateKey, fullDay, timeLabel } from './dates';
import { HeatmapDayDrilldown } from './heatmap-day-drilldown';
import { buildActivityHeatmapGrid, type ActivityHeatmapCell } from './learner-heatmap-utils';
import { CompetencyReportView } from './pce/competency-report-view';
import {
  extractFrameworkRoadmap,
  formatPceSkill,
  loadStudentCompetencyReport,
  loadStudentPceRoadmap,
  normalizeFrameworkStatusBadge,
  normalizeProvenanceBadge,
  stripModulePrefix,
  type PceRoadmapResponse,
  type PceStudentCompetencyReportResponse,
} from './pce/pce-data';
import {
  CONVERSATION_DIFFICULTY_ITEMS,
  CONVERSATION_ERROR_CATEGORY_LABELS,
  CONVERSATION_SCENARIO_ITEMS,
  formatTurnProgressLabel,
} from './practice-conversation-utils';
import {
  loadEnrollmentConversations,
  loadEnrollmentStudySummary,
  loadPlacementAssessment,
  type ConversationListOutput,
  type PlacementAssessmentOutput,
  type StudySummaryOutput,
} from './progress-timeline-api';
import { Empty, LoadState } from './ui';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

export type TeacherInsightTab =
  'placement' | 'pce_roadmap' | 'competency_report' | 'study_summary' | 'conversations';

const HEATMAP_LEVEL_CLASSES = [
  'bg-[color:var(--learner-heat-0)]',
  'bg-[color:var(--learner-heat-1)]',
  'bg-[color:var(--learner-heat-2)]',
  'bg-[color:var(--learner-heat-3)]',
  'bg-[color:var(--learner-heat-4)]',
] as const;

const SPEAKING_SIGNAL_LABELS: Record<string, string> = {
  observed: 'Đạt chuẩn cơ bản',
  needs_practice: 'Cần luyện thêm',
  insufficient: 'Chưa đủ dữ liệu',
};

const PLACEMENT_MODE_LABELS: Record<PlacementAssessmentOutput['mode'], string> = {
  ai_unique: 'Kiểm tra 4 kỹ năng tổng hợp',
  deep: 'Đánh giá Nghe – Đọc 7 phần',
  legacy_quick: 'Kiểm tra nhanh đầu vào',
};

const CONVERSATION_STATUS_LABELS: Record<string, string> = {
  active: 'Đang diễn ra',
  completed: 'Đã hoàn thành',
  abandoned: 'Đã dừng',
};

function scenarioLabel(kind: string): string {
  return CONVERSATION_SCENARIO_ITEMS.find((item) => item.kind === kind)?.label ?? kind;
}

function difficultyLabel(band: string): string {
  return CONVERSATION_DIFFICULTY_ITEMS.find((item) => item.band === band)?.label ?? band;
}

function PlacementTabPanel({ data }: { data: PlacementAssessmentOutput | null | undefined }) {
  if (!data || !data.session) {
    return <Empty>Học viên chưa có kết quả kiểm tra đầu vào cho hồ sơ này.</Empty>;
  }
  const session = data.session;
  const aiEval = session.ai_evaluation;
  const deepDiag = session.diagnostic_result;
  const listening = session.listening_result;
  const speaking = session.speaking_result;

  if (!aiEval && !deepDiag && !listening && !speaking) {
    return (
      <Empty>Học viên đã bắt đầu bài kiểm tra đầu vào nhưng chưa nộp kết quả chính thức.</Empty>
    );
  }

  return (
    <div className="flex flex-col gap-4" data-testid="teacher-insight-placement">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline">{PLACEMENT_MODE_LABELS[data.mode]}</Badge>
          {aiEval && <Badge variant="info">Ước lượng {aiEval.indicative_band}</Badge>}
          {!aiEval && deepDiag && (
            <Badge variant="info">Ước lượng {deepDiag.indicative_band}</Badge>
          )}
        </div>
        {session.submitted_at && (
          <span className="text-xs text-muted-foreground tabular-nums">
            Nộp lúc {fullDay(session.submitted_at)} · {timeLabel(session.submitted_at)}
          </span>
        )}
      </div>

      {aiEval && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/20 p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div>
              <span className="text-xs text-muted-foreground">Trắc nghiệm</span>
              <strong className="block text-base font-bold text-foreground tabular-nums">
                {aiEval.total_correct}/{aiEval.total_questions} ({aiEval.total_percent}%)
              </strong>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Ngữ pháp & Từ vựng</span>
              <strong className="block text-base font-bold text-foreground tabular-nums">
                {aiEval.skill_scores.grammar_vocab}/100
              </strong>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Đọc hiểu</span>
              <strong className="block text-base font-bold text-foreground tabular-nums">
                {aiEval.skill_scores.reading}/100
              </strong>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Viết</span>
              <strong className="block text-base font-bold text-foreground tabular-nums">
                {aiEval.skill_scores.writing !== null
                  ? `${aiEval.skill_scores.writing}/100`
                  : 'Chưa chấm'}
              </strong>
            </div>
          </div>

          {aiEval.overall_feedback_vi && (
            <p className="m-0 text-sm leading-relaxed text-foreground">
              {aiEval.overall_feedback_vi}
            </p>
          )}

          {(aiEval.strengths_vi.length > 0 || aiEval.priority_gaps_vi.length > 0) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {aiEval.strengths_vi.length > 0 && (
                <div>
                  <h4 className="mb-1 text-xs font-semibold text-foreground">Điểm mạnh</h4>
                  <ul className="m-0 list-disc pl-4 text-xs text-muted-foreground">
                    {aiEval.strengths_vi.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
              {aiEval.priority_gaps_vi.length > 0 && (
                <div>
                  <h4 className="mb-1 text-xs font-semibold text-foreground">Lỗ hổng ưu tiên</h4>
                  <ul className="m-0 list-disc pl-4 text-xs text-muted-foreground">
                    {aiEval.priority_gaps_vi.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {deepDiag && (
        <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/20 p-4">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <span className="text-xs text-muted-foreground">Tổng điểm đúng</span>
              <strong className="block text-base font-bold text-foreground tabular-nums">
                {deepDiag.total_correct}/{deepDiag.total_questions} ({deepDiag.total_percent}%)
              </strong>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Nghe</span>
              <strong className="block text-base font-bold text-foreground tabular-nums">
                {deepDiag.listening_correct}/{deepDiag.listening_total}
              </strong>
            </div>
            <div>
              <span className="text-xs text-muted-foreground">Đọc</span>
              <strong className="block text-base font-bold text-foreground tabular-nums">
                {deepDiag.reading_correct}/{deepDiag.reading_total}
              </strong>
            </div>
          </div>

          {deepDiag.part_breakdown.length > 0 && (
            <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
              {deepDiag.part_breakdown.map((part) => (
                <li
                  key={part.part}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs"
                >
                  <span className="text-foreground">
                    Phần {part.part}: {part.label}
                  </span>
                  <strong className="shrink-0 font-semibold text-foreground tabular-nums">
                    {part.correct}/{part.total} ({part.percent}%)
                  </strong>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {listening && !deepDiag && !aiEval && (
        <div className="rounded-xl border border-border bg-muted/20 p-4 text-sm text-foreground tabular-nums">
          Kết quả Nghe đầu vào: Ý chính {listening.gist}/2 · Chi tiết {listening.details}/2.
        </div>
      )}

      {speaking && (
        <div className="rounded-xl border border-border bg-muted/20 p-4">
          <h4 className="mb-2 text-xs font-semibold text-foreground">Tín hiệu phần Nói đầu vào</h4>
          <dl className="m-0 grid grid-cols-1 gap-2 text-xs sm:grid-cols-3">
            <div>
              <dt className="text-muted-foreground">Hoàn thành yêu cầu</dt>
              <dd className="font-medium text-foreground">
                {SPEAKING_SIGNAL_LABELS[speaking.criteria.task] ?? speaking.criteria.task}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Mạch lạc ý</dt>
              <dd className="font-medium text-foreground">
                {SPEAKING_SIGNAL_LABELS[speaking.criteria.organization] ??
                  speaking.criteria.organization}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Độ rõ phát âm</dt>
              <dd className="font-medium text-foreground">
                {SPEAKING_SIGNAL_LABELS[speaking.criteria.intelligibility] ??
                  speaking.criteria.intelligibility}
              </dd>
            </div>
          </dl>
        </div>
      )}
    </div>
  );
}

function PceRoadmapTabPanel({ data }: { data: PceRoadmapResponse | null | undefined }) {
  if (!data?.framework) {
    return <Empty>Hồ sơ chưa khởi tạo lộ trình cá nhân.</Empty>;
  }
  const framework = data.framework;
  const roadmap = extractFrameworkRoadmap(framework);
  const statusBadge = normalizeFrameworkStatusBadge(framework.status);
  const provenanceBadge = normalizeProvenanceBadge(framework.provenance);
  const hasPendingModule = data.modules.some((mod) => mod.status === 'pending_review');

  return (
    <div className="flex flex-col gap-4" data-testid="teacher-insight-pce-roadmap">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="info">
            {framework.entry_cefr} → {framework.target_cefr}
          </Badge>
          <Badge variant={statusBadge.tone}>{statusBadge.label}</Badge>
          {provenanceBadge && <Badge variant={provenanceBadge.tone}>{provenanceBadge.label}</Badge>}
          {roadmap?.total_weeks && <Badge variant="secondary">{roadmap.total_weeks} tuần</Badge>}
        </div>
        {hasPendingModule && (
          <Link
            to="/teacher/kiem-duyet-noi-dung"
            className="text-xs font-semibold text-primary underline underline-offset-4"
          >
            Mở hàng chờ kiểm duyệt giáo trình
          </Link>
        )}
      </div>

      {roadmap?.summary && (
        <p className="m-0 text-sm leading-relaxed text-muted-foreground">{roadmap.summary}</p>
      )}

      {data.modules.length === 0 ? (
        <Empty>Chưa có chặng học nào trong lộ trình cá nhân.</Empty>
      ) : (
        <ol className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
          {data.modules.map((mod) => {
            const modBadge = normalizeFrameworkStatusBadge(mod.status);
            return (
              <li
                key={mod.id}
                className="flex flex-col gap-2 rounded-xl border border-border bg-muted/20 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-foreground">
                    M{mod.module_index} · {stripModulePrefix(mod.title)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Badge variant="outline">{mod.target_cefr}</Badge>
                    <Badge variant={modBadge.tone}>{modBadge.label}</Badge>
                  </div>
                </div>
                {mod.learning_objectives.length > 0 && (
                  <ul className="m-0 list-disc pl-4 text-xs text-muted-foreground">
                    {mod.learning_objectives.slice(0, 3).map((obj) => (
                      <li key={obj}>{obj}</li>
                    ))}
                  </ul>
                )}
                {mod.topics.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {mod.topics.slice(0, 4).map((topic) => (
                      <Badge key={topic} variant="secondary">
                        {formatPceSkill(topic)}
                      </Badge>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function CompetencyReportTabPanel({
  data,
}: {
  data: PceStudentCompetencyReportResponse | null | undefined;
}) {
  if (!data) {
    return <Empty>Chưa có dữ liệu báo cáo năng lực tổng hợp cho học viên này.</Empty>;
  }
  return (
    <div className="flex flex-col gap-4" data-testid="teacher-insight-competency-report">
      {data.competency_report ? (
        <CompetencyReportView
          pkg={data.competency_report}
          role="teacher"
          continuationFrameworkId={data.continuation_framework_id}
        />
      ) : (
        <Empty>
          Chưa phát hành báo cáo năng lực tổng hợp. Hiện có {data.evaluations.length} bài đánh giá
          cuối chặng.
        </Empty>
      )}
    </div>
  );
}

function StudySummaryTabPanel({
  data,
  enrollmentId,
  onOpenConversations,
}: {
  data: StudySummaryOutput | null | undefined;
  enrollmentId?: string | undefined;
  onOpenConversations?: (() => void) | undefined;
}) {
  const [selectedHeatmapDate, setSelectedHeatmapDate] = useState<string | null>(null);
  const [focusedHeatmapDate, setFocusedHeatmapDate] = useState<string>('');
  const cellRefs = useRef(new Map<string, HTMLDivElement>());

  if (!data) {
    return <Empty>Chưa có dữ liệu tổng hợp tự học cho hồ sơ này.</Empty>;
  }
  const resolvedEnrollmentId = enrollmentId ?? data.enrollment_id;
  const heatmapGrid = buildActivityHeatmapGrid({
    todayKey: data.as_of_date || dateKey(),
    weeks: 36,
    apiHeatmap: data.activity_heatmap,
    weeklyDays: data.weekly_goal.days,
  });
  const allCells: ActivityHeatmapCell[] = [];
  for (const week of heatmapGrid.weeks) {
    for (const day of week.days) {
      allCells.push(day);
    }
  }
  const defaultFocusDate =
    allCells.find((cell) => cell.isToday)?.date ?? allCells[allCells.length - 1]?.date ?? '';
  const activeFocusDate =
    focusedHeatmapDate && allCells.some((cell) => cell.date === focusedHeatmapDate)
      ? focusedHeatmapDate
      : selectedHeatmapDate && allCells.some((cell) => cell.date === selectedHeatmapDate)
        ? selectedHeatmapDate
        : defaultFocusDate;

  const moveFocusTo = (weekIndex: number, weekdayIndex: number) => {
    const clampedWeek = Math.max(0, Math.min(heatmapGrid.weeks.length - 1, weekIndex));
    const clampedDay = Math.max(0, Math.min(6, weekdayIndex));
    const target = heatmapGrid.weeks[clampedWeek]?.days[clampedDay];
    if (!target) return;
    setFocusedHeatmapDate(target.date);
    const cellEl = cellRefs.current.get(target.date);
    if (cellEl) {
      cellEl.focus();
      cellEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  let selectedCell: ActivityHeatmapCell | null = null;
  if (selectedHeatmapDate) {
    for (const week of heatmapGrid.weeks) {
      const hit = week.days.find((day) => day.date === selectedHeatmapDate);
      if (hit) {
        selectedCell = hit;
        break;
      }
    }
  }
  const totalStudyHours =
    typeof data.total_study_minutes === 'number' && Number.isFinite(data.total_study_minutes)
      ? Math.round((data.total_study_minutes / 60) * 10) / 10
      : null;

  return (
    <div className="flex flex-col gap-4" data-testid="teacher-insight-study-summary">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/20 p-3">
          <span className="text-xs text-muted-foreground">Chuỗi học hiện tại</span>
          <strong className="text-base font-bold text-foreground tabular-nums">
            {data.streak.current_streak_days} ngày
          </strong>
          <span className="text-xs text-muted-foreground tabular-nums">
            Kỷ lục: {data.streak.longest_streak_days} ngày
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/20 p-3">
          <span className="text-xs text-muted-foreground">Mục tiêu tuần này</span>
          <strong className="text-base font-bold text-foreground tabular-nums">
            {data.weekly_goal.active_days}/{data.weekly_goal.target_days} ngày
          </strong>
          <span className="text-xs text-muted-foreground">
            {data.weekly_goal.goal_met ? 'Đã đạt mục tiêu tuần' : 'Đang tiến hành'}
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/20 p-3">
          <span className="text-xs text-muted-foreground">Sổ từ ôn tập</span>
          <strong className="text-base font-bold text-foreground tabular-nums">
            {data.vocab_deck.mastered_count} thành thạo
          </strong>
          <span className="text-xs text-muted-foreground tabular-nums">
            {data.vocab_deck.due_count} thẻ đến hạn · {data.vocab_deck.reviewed_today_count} hôm nay
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-xl border border-border bg-muted/20 p-3">
          <span className="text-xs text-muted-foreground">Tích lũy toàn khóa</span>
          <strong className="text-base font-bold text-foreground tabular-nums">
            {totalStudyHours !== null
              ? `${totalStudyHours.toLocaleString('vi-VN')} giờ`
              : `${data.roadmap.completion_percent}% lộ trình`}
          </strong>
          <span className="text-xs text-muted-foreground tabular-nums">
            {data.total_lessons_completed ?? 0} buổi ·{' '}
            {data.all_time_active_days ?? heatmapGrid.activeDays} ngày học
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-foreground">
            Bản đồ hoạt động 36 tuần gần nhất
          </span>
          <span className="text-xs text-muted-foreground tabular-nums">
            {heatmapGrid.activeDays} ngày học · {heatmapGrid.totalActivities} hoạt động · Chọn ô
            ngày để xem chi tiết
          </span>
        </div>
        <div className="overflow-x-auto pb-1" data-testid="teacher-study-heatmap">
          <div
            role="grid"
            aria-label="Bản đồ hoạt động 36 tuần gần nhất của học viên"
            className="flex min-w-[560px] gap-1"
          >
            {heatmapGrid.weeks.map((week) => (
              <div key={week.weekIndex} role="row" className="flex flex-col gap-1">
                {week.days.map((cell) => {
                  const isSelected = selectedHeatmapDate === cell.date;
                  const isTabbable = cell.date === activeFocusDate;
                  const ariaText = cell.isFuture
                    ? `${cell.labelVi}: Ngày sắp tới`
                    : cell.count > 0
                      ? `${cell.labelVi}: ${cell.count} hoạt động`
                      : `${cell.labelVi}: Chưa có hoạt động`;
                  return (
                    <div
                      key={cell.date}
                      ref={(node) => {
                        if (node) cellRefs.current.set(cell.date, node);
                        else cellRefs.current.delete(cell.date);
                      }}
                      role="gridcell"
                      tabIndex={isTabbable ? 0 : -1}
                      data-heatmap-date={cell.date}
                      data-heatmap-level={cell.level}
                      aria-label={ariaText}
                      aria-selected={isSelected}
                      title={ariaText}
                      onFocus={() => setFocusedHeatmapDate(cell.date)}
                      onClick={() => {
                        setFocusedHeatmapDate(cell.date);
                        if (cell.isFuture) return;
                        setSelectedHeatmapDate((prev) => (prev === cell.date ? null : cell.date));
                      }}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          setFocusedHeatmapDate(cell.date);
                          if (!cell.isFuture) {
                            setSelectedHeatmapDate((prev) =>
                              prev === cell.date ? null : cell.date,
                            );
                          }
                        } else if (event.key === 'ArrowRight') {
                          event.preventDefault();
                          moveFocusTo(cell.weekIndex + 1, cell.weekdayIndex);
                        } else if (event.key === 'ArrowLeft') {
                          event.preventDefault();
                          moveFocusTo(cell.weekIndex - 1, cell.weekdayIndex);
                        } else if (event.key === 'ArrowDown') {
                          event.preventDefault();
                          if (cell.weekdayIndex < 6) {
                            moveFocusTo(cell.weekIndex, cell.weekdayIndex + 1);
                          } else if (cell.weekIndex < heatmapGrid.weeks.length - 1) {
                            moveFocusTo(cell.weekIndex + 1, 0);
                          }
                        } else if (event.key === 'ArrowUp') {
                          event.preventDefault();
                          if (cell.weekdayIndex > 0) {
                            moveFocusTo(cell.weekIndex, cell.weekdayIndex - 1);
                          } else if (cell.weekIndex > 0) {
                            moveFocusTo(cell.weekIndex - 1, 6);
                          }
                        } else if (event.key === 'Home') {
                          event.preventDefault();
                          moveFocusTo(0, cell.weekdayIndex);
                        } else if (event.key === 'End') {
                          event.preventDefault();
                          moveFocusTo(heatmapGrid.weeks.length - 1, cell.weekdayIndex);
                        }
                      }}
                      className={cn(
                        'block size-3 rounded-[3px] transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1',
                        HEATMAP_LEVEL_CLASSES[cell.level],
                        cell.isFuture ? 'opacity-45' : 'cursor-pointer',
                        isSelected
                          ? 'ring-2 ring-foreground ring-offset-1 ring-offset-card'
                          : cell.isToday
                            ? 'ring-1 ring-primary'
                            : !cell.isFuture && 'hover:ring-1 hover:ring-foreground/50',
                      )}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
        {selectedCell && !selectedCell.isFuture && resolvedEnrollmentId && (
          <HeatmapDayDrilldown
            enrollmentId={resolvedEnrollmentId}
            date={selectedCell.date}
            labelVi={selectedCell.labelVi}
            expectedCount={selectedCell.count}
            role="teacher"
            onClose={() => setSelectedHeatmapDate(null)}
            onOpenConversations={onOpenConversations}
          />
        )}
      </div>
    </div>
  );
}

function ConversationsTabPanel({ data }: { data: ConversationListOutput | null | undefined }) {
  const items = data?.items ?? [];
  if (items.length === 0) {
    return <Empty>Học viên chưa có phiên hội thoại tự luyện AI nào.</Empty>;
  }

  return (
    <div className="flex flex-col gap-3" data-testid="teacher-insight-conversations">
      {items.map((conv) => (
        <article
          key={conv.id}
          className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/20 p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex min-w-0 flex-col gap-0.5">
              <strong className="text-sm font-semibold text-foreground">{conv.topic_title}</strong>
              <span className="text-xs text-muted-foreground">
                Nhân vật: {conv.persona_name} · {fullDay(conv.created_at)}{' '}
                {timeLabel(conv.created_at)}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">{scenarioLabel(conv.scenario_kind)}</Badge>
              <Badge variant="secondary">{difficultyLabel(conv.difficulty_band)}</Badge>
              <Badge variant={conv.status === 'completed' ? 'success' : 'secondary'}>
                {CONVERSATION_STATUS_LABELS[conv.status] ?? conv.status}
              </Badge>
              <Badge variant="outline">
                {formatTurnProgressLabel(conv.student_turn_count, conv.max_student_turns)}
              </Badge>
            </div>
          </div>

          {conv.summary_payload ? (
            <div className="flex flex-col gap-2 border-t border-border/70 pt-2.5 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="info">
                  Ước lượng: {Math.round(conv.summary_payload.estimated_score)}
                  {conv.summary_payload.unit_label} ({conv.summary_payload.cefr_level})
                </Badge>
                {conv.summary_payload.created_review_cards_count > 0 && (
                  <Badge variant="secondary">
                    +{conv.summary_payload.created_review_cards_count} thẻ FSRS
                  </Badge>
                )}
              </div>
              <p className="m-0 text-sm text-foreground">
                {conv.summary_payload.overall_comment_vi}
              </p>

              {conv.summary_payload.errors.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <span className="font-semibold text-foreground">
                    Lỗi ghi nhận trong hội thoại
                  </span>
                  <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                    {conv.summary_payload.errors.map((err, idx) => (
                      <li
                        key={`${conv.id}-err-${idx}`}
                        className="rounded-lg border border-border bg-card px-3 py-2"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge variant="outline">
                            {CONVERSATION_ERROR_CATEGORY_LABELS[err.category] ?? err.category}
                          </Badge>
                          <span className="line-through text-muted-foreground">
                            {err.learner_expression}
                          </span>
                          <span className="font-medium text-foreground">
                            → {err.corrected_expression}
                          </span>
                        </div>
                        {err.explanation && (
                          <p className="mt-1 mb-0 text-muted-foreground">{err.explanation}</p>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {conv.summary_payload.next_focus_vi && (
                <p className="m-0 text-muted-foreground">
                  <strong>Trọng tâm tiếp theo:</strong> {conv.summary_payload.next_focus_vi}
                </p>
              )}
            </div>
          ) : (
            <p className="m-0 text-xs text-muted-foreground">
              Phiên hội thoại chưa kết thúc nên chưa có bản tổng kết lỗi chi tiết.
            </p>
          )}
        </article>
      ))}
    </div>
  );
}

export function TeacherStudentInsightsContent({
  enrollmentId,
  activeTab,
  onSelectTab,
  placement,
  pceRoadmap,
  competency,
  studySummary,
  conversations,
  loading = false,
  errorMessage,
  onRetry,
}: {
  enrollmentId?: string | undefined;
  activeTab: TeacherInsightTab;
  onSelectTab: (tab: TeacherInsightTab) => void;
  placement?: PlacementAssessmentOutput | null | undefined;
  pceRoadmap?: PceRoadmapResponse | null | undefined;
  competency?: PceStudentCompetencyReportResponse | null | undefined;
  studySummary?: StudySummaryOutput | null | undefined;
  conversations?: ConversationListOutput | null | undefined;
  loading?: boolean | undefined;
  errorMessage?: string | undefined;
  onRetry?: (() => void) | undefined;
}) {
  return (
    <Card className="section-gap" aria-label="Dữ liệu tiến bộ chuyên sâu của học viên">
      <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Đánh giá đầu vào, lộ trình cá nhân &amp; tự học AI
          </h2>
          <p className="text-xs text-muted-foreground">
            Theo dõi kết quả đánh giá đầu vào, lộ trình cá nhân, chuỗi tự học 36 tuần và bản tổng
            kết hội thoại AI của học viên.
          </p>
        </div>

        <Tabs value={activeTab} onValueChange={(next) => onSelectTab(next as TeacherInsightTab)}>
          <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1 rounded-2xl p-1">
            <TabsTrigger value="placement">
              <IconChartBar size={15} stroke={1.75} aria-hidden="true" />
              <span>Đánh giá đầu vào</span>
            </TabsTrigger>
            <TabsTrigger value="pce_roadmap">
              <IconMap2 size={15} stroke={1.75} aria-hidden="true" />
              <span>Lộ trình cá nhân</span>
            </TabsTrigger>
            <TabsTrigger value="competency_report">
              <IconAward size={15} stroke={1.75} aria-hidden="true" />
              <span>Báo cáo năng lực tổng hợp</span>
            </TabsTrigger>
            <TabsTrigger value="study_summary">
              <IconFlame size={15} stroke={1.75} aria-hidden="true" />
              <span>Tự học & chuỗi ngày</span>
            </TabsTrigger>
            <TabsTrigger value="conversations">
              <IconMessageChatbot size={15} stroke={1.75} aria-hidden="true" />
              <span>Hội thoại AI</span>
            </TabsTrigger>
          </TabsList>

          {loading ? (
            <div className="pt-2">
              <LoadState />
            </div>
          ) : errorMessage ? (
            <div className="pt-2">
              <LoadState message={errorMessage} {...(onRetry ? { retry: onRetry } : {})} />
            </div>
          ) : (
            <>
              <TabsContent value="placement" className="pt-3">
                <PlacementTabPanel data={placement} />
              </TabsContent>
              <TabsContent value="pce_roadmap" className="pt-3">
                <PceRoadmapTabPanel data={pceRoadmap} />
              </TabsContent>
              <TabsContent value="competency_report" className="pt-3">
                <CompetencyReportTabPanel data={competency} />
              </TabsContent>
              <TabsContent value="study_summary" className="pt-3">
                <StudySummaryTabPanel
                  key={enrollmentId ?? studySummary?.enrollment_id ?? 'study-summary'}
                  data={studySummary}
                  enrollmentId={enrollmentId}
                  onOpenConversations={() => onSelectTab('conversations')}
                />
              </TabsContent>
              <TabsContent value="conversations" className="pt-3">
                <ConversationsTabPanel data={conversations} />
              </TabsContent>
            </>
          )}
        </Tabs>
      </CardContent>
    </Card>
  );
}

export function TeacherStudentInsights({ enrollmentId }: { enrollmentId: string }) {
  const [activeTab, setActiveTab] = useState<TeacherInsightTab>('placement');

  const { result, reload } = useLoad(
    `teacher-student-insights:${enrollmentId}:${activeTab}`,
    async (signal) => {
      switch (activeTab) {
        case 'placement':
          return { tab: activeTab, placement: await loadPlacementAssessment(enrollmentId, signal) };
        case 'pce_roadmap':
          return {
            tab: activeTab,
            pceRoadmap: await loadStudentPceRoadmap(signal, enrollmentId),
          };
        case 'competency_report':
          return {
            tab: activeTab,
            competency: await loadStudentCompetencyReport(enrollmentId, signal),
          };
        case 'study_summary':
          return {
            tab: activeTab,
            studySummary: await loadEnrollmentStudySummary(enrollmentId, signal),
          };
        case 'conversations':
          return {
            tab: activeTab,
            conversations: await loadEnrollmentConversations(enrollmentId, signal, 20),
          };
      }
    },
  );

  const data = result.state === 'ready' && result.data.tab === activeTab ? result.data : null;

  return (
    <TeacherStudentInsightsContent
      enrollmentId={enrollmentId}
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      placement={data && 'placement' in data ? data.placement : undefined}
      pceRoadmap={data && 'pceRoadmap' in data ? data.pceRoadmap : undefined}
      competency={data && 'competency' in data ? data.competency : undefined}
      studySummary={data && 'studySummary' in data ? data.studySummary : undefined}
      conversations={data && 'conversations' in data ? data.conversations : undefined}
      loading={result.state === 'loading'}
      errorMessage={result.state === 'error' ? result.message : undefined}
      onRetry={reload}
    />
  );
}
