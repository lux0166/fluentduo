import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  IconArrowRight,
  IconCalendarOff,
  IconCircleCheck,
  IconClock,
  IconMessageCheck,
  IconNotes,
  IconRefresh,
  IconStethoscope,
} from '@tabler/icons-react';
import { collectPages, useLoad } from './api';
import type { Enrollment, Lesson } from './api';
import { dateKey, fullDay, shortDay, timeRange } from './dates';
import { defaultHistoryRange, historyRange } from './history-data';
import { HistoryFilters } from './history-filters';
import {
  buildJournalPresetRange,
  detectJournalPreset,
  filterJournalLessons,
  groupJournalLessonsByMonth,
  JOURNAL_RANGE_PRESETS,
  lessonDurationMinutes,
  summarizeJournalLessons,
} from './learner-journal-utils';
import type { JournalStatusFilter } from './learner-journal-utils';
import { formatStudyDuration } from './learner-schedule-utils';
import { LearningLinks } from './learning-links';
import { LessonRecordingPlayer } from './lesson-recording-player';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import { InfoTip } from './components/ui/info-tip';
import { ToggleGroup, ToggleGroupItem } from './components/ui/toggle-group';
import { cn } from './lib/utils';
import {
  Empty,
  Heading,
  keepFocusedControlVisible,
  LessonStatusBadge,
  LoadState,
  Notice,
} from './ui';
import './learning-history.css';

function JournalLessonCard({
  lesson,
  courseTitle,
  enrollmentId,
}: {
  lesson: Lesson;
  courseTitle: string;
  enrollmentId: string;
}) {
  const [showRecording, setShowRecording] = useState(false);
  const dayKey = dateKey(lesson.starts_at);
  const durationMinutes = lessonDurationMinutes(lesson);
  const hasNotes = lesson.status === 'completed' && Boolean(lesson.has_notes);
  const hasFeedback = lesson.status === 'completed' && Boolean(lesson.has_feedback);
  const cancellationCue =
    lesson.status === 'cancelled' && lesson.cancellation_policy
      ? lesson.cancellation_policy === 'refundable'
        ? 'Hoàn buổi giữ chỗ'
        : 'Hủy muộn (tính buổi)'
      : null;
  const hasSignals =
    hasNotes ||
    hasFeedback ||
    Boolean(cancellationCue) ||
    lesson.reschedule_count > 0 ||
    (lesson.status === 'cancelled' && Boolean(lesson.cancellation_reason));

  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-card p-3.5 transition-colors hover:bg-muted/20 sm:flex-row sm:items-center sm:justify-between sm:p-4">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <div
          aria-hidden="true"
          className="flex size-12 shrink-0 flex-col items-center justify-center rounded-xl border border-border/80 bg-muted/45 text-foreground"
        >
          <strong className="text-sm font-bold leading-none tabular-nums">{dayKey.slice(8)}</strong>
          <span className="mt-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
            {shortDay(lesson.starts_at)}
          </span>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-semibold text-foreground">{courseTitle}</span>
            {lesson.lesson_kind === 'diagnostic' && (
              <Badge
                variant="info"
                className="text-[11px]"
                icon={<IconStethoscope stroke={2} aria-hidden="true" />}
              >
                <span>Đánh giá đầu vào</span>
              </Badge>
            )}
          </div>

          <p className="text-xs text-muted-foreground tabular-nums">
            {fullDay(lesson.starts_at)} · {timeRange(lesson.starts_at, lesson.ends_at)}
            {durationMinutes > 0 ? ` · ${formatStudyDuration(durationMinutes)}` : ''}
          </p>

          {hasSignals && (
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              {hasNotes && (
                <span className="inline-flex items-center gap-1 rounded-full border border-status-success-border bg-status-success-bg/70 px-2 py-0.5 text-[11px] font-medium text-status-success-fg">
                  <IconNotes size={12} stroke={2} aria-hidden="true" />
                  <span>Có nhận xét</span>
                </span>
              )}
              {hasFeedback && (
                <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-foreground">
                  <IconMessageCheck size={12} stroke={2} aria-hidden="true" />
                  <span>Đã gửi phản hồi</span>
                </span>
              )}
              {cancellationCue && (
                <span
                  className={cn(
                    'inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium',
                    lesson.cancellation_policy === 'refundable'
                      ? 'border-status-info-border bg-status-info-bg text-status-info-fg'
                      : 'border-status-warning-border bg-status-warning-bg text-status-warning-fg',
                  )}
                >
                  {cancellationCue}
                </span>
              )}
              {lesson.reschedule_count > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-border/80 bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground tabular-nums">
                  <IconRefresh size={12} stroke={2} aria-hidden="true" />
                  <span>Đổi lịch ({lesson.reschedule_count})</span>
                </span>
              )}
              {lesson.status === 'cancelled' && lesson.cancellation_reason && (
                <span className="line-clamp-1 text-xs text-muted-foreground">
                  {lesson.cancellation_reason}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
        <LessonStatusBadge status={lesson.status} />
        {lesson.status === 'completed' && (
          <button
            type="button"
            onClick={() => setShowRecording((prev) => !prev)}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <span>{showRecording ? 'Ẩn bản ghi' : 'Xem lại bản ghi'}</span>
          </button>
        )}
        <Link
          to={'/student/lich-hoc/' + lesson.id + '?ho-so=' + encodeURIComponent(enrollmentId)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <span>Xem buổi học</span>
          <IconArrowRight size={14} stroke={2} aria-hidden="true" />
        </Link>
      </div>
      {showRecording && (
        <div className="w-full basis-full pt-2">
          <LessonRecordingPlayer lessonId={lesson.id} status={lesson.status} compact />
        </div>
      )}
    </article>
  );
}

export function LearningJournal({ enrollment }: { enrollment: Enrollment }) {
  const [params, setParams] = useSearchParams();
  const [defaults] = useState(defaultHistoryRange);
  const from = params.get('tu') ?? defaults.from;
  const to = params.get('den') ?? defaults.to;
  const range = historyRange(from, to, 30);
  const focusResults = useRef(false);

  const filterKey = `${enrollment.id}:${from}:${to}`;
  const [filterState, setFilterState] = useState<{
    key: string;
    value: JournalStatusFilter;
  }>({ key: filterKey, value: 'all' });
  const statusFilter: JournalStatusFilter =
    filterState.key === filterKey ? filterState.value : 'all';

  const setStatusFilter = (next: JournalStatusFilter) => {
    setFilterState({ key: filterKey, value: next });
  };

  const { result, reload } = useLoad(JSON.stringify([enrollment.id, from, to]), async (signal) => {
    if (range.error || !range.from || !range.to) return [];
    const rows = await collectPages<Lesson>('/lessons', { from: range.from, to: range.to }, signal);
    return rows
      .filter((row) => row.enrollment_id === enrollment.id && row.status !== 'scheduled')
      .sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  });

  useEffect(() => {
    if (focusResults.current && result.state !== 'loading') {
      const target = document.getElementById('journal-results-title');
      target?.focus();
      if (target) keepFocusedControlVisible(target);
      focusResults.current = false;
    }
  }, [result.state]);

  const activePreset = detectJournalPreset(from, to);
  const allLessons = result.state === 'ready' ? result.data : [];
  const summary = summarizeJournalLessons(allLessons);
  const filteredLessons = filterJournalLessons(allLessons, statusFilter);
  const monthGroups = groupJournalLessonsByMonth(filteredLessons);

  const applyRange = (start: string, end: string) => {
    focusResults.current = true;
    setParams({ 'ho-so': enrollment.id, tu: start, den: end });
    reload();
  };

  const completedPct =
    summary.total > 0 ? Math.round((summary.completed / summary.total) * 1000) / 10 : 0;
  const noShowPct =
    summary.total > 0 ? Math.round((summary.noShow / summary.total) * 1000) / 10 : 0;
  const cancelledPct =
    summary.total > 0 ? Math.max(0, Math.round((100 - completedPct - noShowPct) * 10) / 10) : 0;

  return (
    <div className="flex flex-col gap-5 learning-journal">
      <Heading title="Buổi học đã kết thúc" description={enrollment.course_title_snapshot} />
      <LearningLinks role="student" enrollment={enrollment} />

      <Card
        aria-label="Lịch sử buổi học"
        className="overflow-hidden rounded-3xl border-border/80 bg-card shadow-xs"
      >
        <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Khoảng thời gian
              </span>
              <ToggleGroup
                type="single"
                value={activePreset ? String(activePreset) : ''}
                onValueChange={(value) => {
                  if (!value) return;
                  const days = JOURNAL_RANGE_PRESETS.find((d) => String(d) === value);
                  if (!days) return;
                  const preset = buildJournalPresetRange(days);
                  applyRange(preset.from, preset.to);
                }}
                aria-label="Chọn nhanh khoảng ngày"
              >
                {JOURNAL_RANGE_PRESETS.map((days) => (
                  <ToggleGroupItem key={days} value={String(days)} className="px-3 text-xs">
                    {days} ngày
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            <HistoryFilters
              key={from + to}
              from={from}
              to={to}
              maxDays={30}
              apply={(start, end) => applyRange(start, end)}
            />
          </div>

          {!range.error && result.state === 'ready' && allLessons.length > 0 && (
            <div className="flex flex-col gap-3" role="group" aria-label="Tổng hợp buổi học">
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                <div className="flex flex-col justify-between gap-2 rounded-2xl border border-border/80 bg-card p-3.5 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">Đã hoàn thành</span>
                    <IconCircleCheck
                      size={16}
                      stroke={2}
                      className="text-status-success-fg"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                      {summary.completed} buổi
                    </strong>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {summary.attendanceRate !== null
                        ? `${summary.attendanceRate}% chuyên cần`
                        : 'Trong khoảng đã chọn'}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-2 rounded-2xl border border-border/80 bg-card p-3.5 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Thời lượng học
                    </span>
                    <IconClock size={16} stroke={2} className="text-primary" aria-hidden="true" />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                      {formatStudyDuration(summary.studyMinutes)}
                    </strong>
                    <span className="text-xs text-muted-foreground">Tổng buổi đã học</span>
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-2 rounded-2xl border border-border/80 bg-card p-3.5 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      Nhận xét giáo viên
                    </span>
                    <IconNotes
                      size={16}
                      stroke={2}
                      className="text-learner-teal"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                      {summary.completed > 0
                        ? `${summary.withNotes}/${summary.completed}`
                        : `${summary.withNotes} buổi`}
                    </strong>
                    <span className="text-xs text-muted-foreground">Buổi đã lưu nhận xét</span>
                  </div>
                </div>

                <div className="flex flex-col justify-between gap-2 rounded-2xl border border-border/80 bg-card p-3.5 shadow-2xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-muted-foreground">Hủy / Vắng</span>
                    <IconCalendarOff
                      size={16}
                      stroke={2}
                      className="text-muted-foreground"
                      aria-hidden="true"
                    />
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <strong className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                      {summary.cancelled + summary.noShow} buổi
                    </strong>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {summary.cancelled} hủy · {summary.noShow} vắng
                    </span>
                  </div>
                </div>
              </div>

              <div
                aria-hidden="true"
                className="flex h-2 w-full overflow-hidden rounded-full bg-muted"
              >
                {completedPct > 0 && (
                  <div
                    className="h-full bg-learner-dot-teal"
                    style={{ width: `${completedPct}%` }}
                  />
                )}
                {noShowPct > 0 && (
                  <div className="h-full bg-learner-dot-gold" style={{ width: `${noShowPct}%` }} />
                )}
                {cancelledPct > 0 && (
                  <div
                    className="h-full bg-muted-foreground/35"
                    style={{ width: `${cancelledPct}%` }}
                  />
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="journal-results-title"
                tabIndex={-1}
                className="text-base font-semibold tracking-tight text-foreground"
              >
                Buổi học trong khoảng đã chọn
              </h2>
              <InfoTip label="Giải thích lịch sử buổi học">
                Mở từng buổi để đọc nhận xét giáo viên đã lưu. Buổi đã hủy được giữ lại trong lịch
                sử.
              </InfoTip>
              {!range.error && result.state === 'ready' && allLessons.length > 0 && (
                <Badge variant="secondary" className="tabular-nums">
                  {allLessons.length} buổi
                </Badge>
              )}
            </div>

            {!range.error && result.state === 'ready' && allLessons.length > 0 && (
              <ToggleGroup
                type="single"
                value={statusFilter}
                onValueChange={(value) => {
                  if (
                    value === 'all' ||
                    value === 'completed' ||
                    value === 'cancelled' ||
                    value === 'no_show'
                  ) {
                    setStatusFilter(value);
                  }
                }}
                aria-label="Lọc trạng thái buổi học"
              >
                <ToggleGroupItem value="all" className="px-3 text-xs">
                  Tất cả ({summary.total})
                </ToggleGroupItem>
                <ToggleGroupItem value="completed" className="px-3 text-xs">
                  Hoàn thành ({summary.completed})
                </ToggleGroupItem>
                {summary.cancelled > 0 && (
                  <ToggleGroupItem value="cancelled" className="px-3 text-xs">
                    Đã hủy ({summary.cancelled})
                  </ToggleGroupItem>
                )}
                {summary.noShow > 0 && (
                  <ToggleGroupItem value="no_show" className="px-3 text-xs">
                    Vắng ({summary.noShow})
                  </ToggleGroupItem>
                )}
              </ToggleGroup>
            )}
          </div>

          {range.error ? (
            <Notice error>{range.error}</Notice>
          ) : result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && {
                message: result.message,
                retry: () => {
                  focusResults.current = true;
                  reload();
                },
              })}
            />
          ) : allLessons.length === 0 ? (
            <Empty>
              Chưa có buổi học đã kết thúc trong khoảng này. Bạn có thể chọn khoảng ngày khác.
            </Empty>
          ) : filteredLessons.length === 0 ? (
            <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border bg-muted/25 p-5">
              <p className="text-sm text-muted-foreground">
                Không có buổi học nào thuộc trạng thái này.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setStatusFilter('all')}
              >
                Xem tất cả
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {monthGroups.map((group) => (
                <section key={group.key} aria-label={group.label} className="flex flex-col gap-2.5">
                  {monthGroups.length > 1 && (
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {group.label} · {group.items.length} buổi
                    </h3>
                  )}
                  <ol className="flex flex-col gap-2.5">
                    {group.items.map((lesson) => (
                      <li key={lesson.id}>
                        <JournalLessonCard
                          lesson={lesson}
                          courseTitle={enrollment.course_title_snapshot}
                          enrollmentId={enrollment.id}
                        />
                      </li>
                    ))}
                  </ol>
                </section>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
