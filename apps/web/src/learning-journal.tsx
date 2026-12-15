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
import { skillNames } from './assessment-data';
import { calendarDate, dateKey, fullDay, shortDay, timeLabel, timeRange } from './dates';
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
import { errorCategoryLabels, getLessonNote } from './lesson-notes';
import { LessonRecordingPlayer } from './lesson-recording-player';
import {
  filterStudyActivitiesByKind,
  loadStudyActivities,
  resolveStudyActivityHref,
  STUDY_ACTIVITY_BADGE_VARIANTS,
  STUDY_ACTIVITY_KIND_LABELS,
  STUDY_ACTIVITY_KIND_ORDER,
  type StudyActivityCountsByKind,
  type StudyActivityKind,
} from './study-activity-utils';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import { InfoTip } from './components/ui/info-tip';
import { ToggleGroup, ToggleGroupItem } from './components/ui/toggle-group';
import {
  ClickableTextWithLookup,
  SelectionTranslateWrapper,
} from './components/word-lookup-popover';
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

function JournalLessonNotesPreview({
  lessonId,
  enrollmentId,
}: {
  lessonId: string;
  enrollmentId: string;
}) {
  const { result, reload } = useLoad(`journal-lesson-note:${lessonId}`, (signal) =>
    getLessonNote(lessonId, signal),
  );

  if (result.state !== 'ready') {
    return (
      <div
        data-testid="journal-lesson-notes-preview"
        className="rounded-2xl border border-border/80 bg-muted/25 p-4"
      >
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      </div>
    );
  }

  const note = result.data;
  if (!note) {
    return (
      <div
        data-testid="journal-lesson-notes-preview"
        className="rounded-2xl border border-border/80 bg-muted/25 p-4 text-xs text-muted-foreground"
      >
        Chưa có nội dung nhận xét cho buổi học này.
      </div>
    );
  }

  return (
    <SelectionTranslateWrapper
      enabled={true}
      enrollmentId={enrollmentId}
      sourceLabel="Nhật ký buổi học 1–1"
      skill="speaking"
    >
      <div
        data-testid="journal-lesson-notes-preview"
        className="flex flex-col gap-3 rounded-2xl border border-border/80 bg-muted/25 p-4 text-sm text-foreground"
      >
        {note.summary && (
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted-foreground">Tổng kết buổi học</span>
            <p className="m-0 leading-relaxed text-foreground">
              <ClickableTextWithLookup
                text={note.summary}
                enrollmentId={enrollmentId}
                skill="speaking"
                sourceLabel="Nhật ký buổi học 1–1"
              />
            </p>
          </div>
        )}

        {note.strengths && (
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted-foreground">Điểm làm tốt</span>
            <p className="m-0 leading-relaxed text-foreground">
              <ClickableTextWithLookup
                text={note.strengths}
                enrollmentId={enrollmentId}
                skill="speaking"
                sourceLabel="Nhật ký buổi học 1–1"
              />
            </p>
          </div>
        )}

        {note.improvements && (
          <div className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-muted-foreground">Phần cần luyện thêm</span>
            <p className="m-0 leading-relaxed text-foreground">
              <ClickableTextWithLookup
                text={note.improvements}
                enrollmentId={enrollmentId}
                skill="speaking"
                sourceLabel="Nhật ký buổi học 1–1"
              />
            </p>
          </div>
        )}

        {note.takeaways.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground">Cụm từ cần ghi nhớ</span>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {note.takeaways.map((item) => (
                <li
                  key={item.id}
                  className="flex flex-col gap-0.5 rounded-xl border border-border/70 bg-card px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-foreground">
                    <ClickableTextWithLookup
                      text={item.phrase}
                      enrollmentId={enrollmentId}
                      skill="speaking"
                      sourceLabel="Ghi nhớ buổi học 1–1"
                    />
                  </span>
                  {item.usage_note && (
                    <span className="text-muted-foreground">
                      <ClickableTextWithLookup
                        text={item.usage_note}
                        enrollmentId={enrollmentId}
                        skill="speaking"
                        sourceLabel="Ghi nhớ buổi học 1–1"
                      />
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}

        {note.error_items.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-muted-foreground">Lỗi cần sửa</span>
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {note.error_items.map((item) => {
                const skill =
                  item.category === 'pronunciation' || item.category === 'fluency'
                    ? 'speaking'
                    : 'writing';
                return (
                  <li
                    key={item.id}
                    className="flex flex-col gap-1 rounded-xl border border-border/70 bg-card px-3 py-2 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant="outline" className="text-[11px]">
                        {errorCategoryLabels[item.category]}
                      </Badge>
                      <span className="text-muted-foreground">
                        <ClickableTextWithLookup
                          text={item.learner_expression}
                          enrollmentId={enrollmentId}
                          skill={skill}
                          sourceLabel="Lỗi buổi học 1–1"
                        />
                      </span>
                    </div>
                    <p className="m-0 font-medium text-foreground">
                      Diễn đạt đúng:{' '}
                      <ClickableTextWithLookup
                        text={item.corrected_expression}
                        enrollmentId={enrollmentId}
                        skill={skill}
                        sourceLabel="Diễn đạt chuẩn buổi 1–1"
                      />
                    </p>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
    </SelectionTranslateWrapper>
  );
}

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
  const [showNotes, setShowNotes] = useState(false);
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
    <article className="flex flex-col gap-3 py-3.5 transition-colors first:pt-1 last:pb-1">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div
            aria-hidden="true"
            className="flex size-12 shrink-0 flex-col items-center justify-center rounded-xl bg-muted/60 text-foreground"
          >
            <strong className="text-sm font-bold leading-none tabular-nums">
              {dayKey.slice(8)}
            </strong>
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
          {hasNotes && (
            <button
              type="button"
              aria-expanded={showNotes}
              data-testid="journal-lesson-notes-toggle"
              onClick={() => setShowNotes((prev) => !prev)}
              className="inline-flex min-h-11 min-w-11 cursor-pointer items-center gap-1.5 rounded-xl border border-border bg-card px-3 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span>{showNotes ? 'Ẩn nhận xét' : 'Xem nhận xét'}</span>
            </button>
          )}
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
      </div>
      {showNotes && hasNotes && (
        <div className="w-full pt-1">
          <JournalLessonNotesPreview lessonId={lesson.id} enrollmentId={enrollmentId} />
        </div>
      )}
      {showRecording && (
        <div className="w-full pt-1">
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

  const [activityKindState, setActivityKindState] = useState<{
    key: string;
    value: StudyActivityKind | 'all';
  }>({ key: filterKey, value: 'all' });
  const activityKindFilter: StudyActivityKind | 'all' =
    activityKindState.key === filterKey ? activityKindState.value : 'all';
  const setActivityKindFilter = (next: StudyActivityKind | 'all') => {
    setActivityKindState({ key: filterKey, value: next });
  };

  const { result, reload } = useLoad(JSON.stringify([enrollment.id, from, to]), async (signal) => {
    if (range.error || !range.from || !range.to) return [];
    const rows = await collectPages<Lesson>('/lessons', { from: range.from, to: range.to }, signal);
    return rows
      .filter((row) => row.enrollment_id === enrollment.id && row.status !== 'scheduled')
      .sort((a, b) => b.starts_at.localeCompare(a.starts_at));
  });

  const [rangeCountsState, setRangeCountsState] = useState<{
    key: string;
    counts: StudyActivityCountsByKind;
  } | null>(null);

  const activitiesLoad = useLoad(
    `student-study-activities:${enrollment.id}:${from}:${to}:${activityKindFilter}`,
    async (signal) => {
      if (range.error || !range.from || !range.to) return null;
      return loadStudyActivities(
        {
          enrollmentId: enrollment.id,
          from: range.from,
          to: range.to,
          ...(activityKindFilter !== 'all' && { kind: activityKindFilter }),
          includeMilestones: true,
          limit: 100,
        },
        signal,
      );
    },
    { retainOnReload: true },
  );

  useEffect(() => {
    if (activitiesLoad.result.state === 'ready' && activitiesLoad.result.data) {
      setRangeCountsState({
        key: filterKey,
        counts: activitiesLoad.result.data.counts_by_kind,
      });
    }
  }, [activitiesLoad.result, filterKey]);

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
    activitiesLoad.reload();
  };

  const activitiesData =
    activitiesLoad.result.state === 'ready' ? activitiesLoad.result.data : null;
  const effectiveCounts =
    activitiesData?.counts_by_kind ??
    (rangeCountsState?.key === filterKey ? rangeCountsState.counts : null);
  const allActivities = activitiesData?.items ?? [];
  const filteredActivities = filterStudyActivitiesByKind(allActivities, activityKindFilter);
  const allKindsTotal = effectiveCounts
    ? STUDY_ACTIVITY_KIND_ORDER.reduce((sum, kind) => sum + (effectiveCounts[kind] ?? 0), 0)
    : 0;
  const activeKinds = STUDY_ACTIVITY_KIND_ORDER.filter(
    (kind) => (effectiveCounts?.[kind] ?? 0) > 0,
  );
  const activeFilterTotal = activitiesData
    ? activitiesData.total_count
    : activityKindFilter === 'all'
      ? allKindsTotal
      : (effectiveCounts?.[activityKindFilter] ?? 0);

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
              <span className="text-sm font-semibold text-foreground">Khoảng thời gian</span>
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
              <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border/70 bg-border/70 lg:grid-cols-4">
                <div className="flex flex-col justify-between gap-2 bg-card p-3.5">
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

                <div className="flex flex-col justify-between gap-2 bg-card p-3.5">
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

                <div className="flex flex-col justify-between gap-2 bg-card p-3.5">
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

                <div className="flex flex-col justify-between gap-2 bg-card p-3.5">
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
                    <h3 className="text-sm font-semibold text-foreground">
                      {group.label} · {group.items.length} buổi
                    </h3>
                  )}
                  <ol className="flex flex-col divide-y divide-border/70">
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

      {!range.error && (
        <Card
          aria-label="Nhật ký hoạt động học tập"
          data-testid="student-unified-activity-timeline"
          className="overflow-hidden rounded-3xl border-border/80 bg-card shadow-xs"
        >
          <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold tracking-tight text-foreground">
                    Toàn bộ hoạt động học tập đã ghi nhận
                  </h2>
                  {effectiveCounts && allKindsTotal > 0 && (
                    <Badge variant="secondary" className="tabular-nums">
                      {allKindsTotal} hoạt động
                    </Badge>
                  )}
                </div>
                <p className="m-0 text-xs text-muted-foreground">
                  Tổng hợp buổi học 1–1, bài tập, tự luyện AI, hội thoại AI, ôn thẻ từ, bài kiểm tra
                  và đánh giá trong khoảng đã chọn.
                </p>
              </div>
            </div>

            {activeKinds.length > 0 && (
              <div
                role="group"
                aria-label="Lọc loại hoạt động học tập"
                className="flex flex-wrap items-center gap-1.5"
              >
                <button
                  type="button"
                  aria-pressed={activityKindFilter === 'all'}
                  onClick={() => setActivityKindFilter('all')}
                  className={cn(
                    'inline-flex min-h-11 cursor-pointer items-center rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                    activityKindFilter === 'all'
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-foreground hover:bg-muted',
                  )}
                >
                  Tất cả ({allKindsTotal || allActivities.length})
                </button>
                {activeKinds.map((kind) => {
                  const count = effectiveCounts?.[kind] ?? 0;
                  const active = activityKindFilter === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setActivityKindFilter(kind)}
                      className={cn(
                        'inline-flex min-h-11 cursor-pointer items-center rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                        active
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-card text-foreground hover:bg-muted',
                      )}
                    >
                      {STUDY_ACTIVITY_KIND_LABELS[kind]} ({count})
                    </button>
                  );
                })}
              </div>
            )}

            {activitiesLoad.result.state === 'loading' ? (
              <LoadState />
            ) : activitiesLoad.result.state === 'error' ? (
              <LoadState
                message={activitiesLoad.result.message}
                retry={() => activitiesLoad.reload()}
              />
            ) : filteredActivities.length === 0 ? (
              <Empty>
                {activityKindFilter === 'all'
                  ? 'Chưa có hoạt động tự học, bài tập hoặc đánh giá nào được ghi nhận trong khoảng này.'
                  : 'Không có hoạt động nào thuộc nhóm đã chọn trong khoảng này.'}
              </Empty>
            ) : (
              <>
                <SelectionTranslateWrapper
                  enabled={true}
                  enrollmentId={enrollment.id}
                  sourceLabel="Nhật ký học tập"
                  skill="reading"
                >
                  <ol className="m-0 flex list-none flex-col divide-y divide-border/70 p-0">
                    {filteredActivities.map((item) => {
                      const href = resolveStudyActivityHref(item, enrollment.id, 'student');
                      return (
                        <li
                          key={item.id}
                          className="flex min-w-0 flex-col gap-2.5 py-3 first:pt-1 last:pb-1 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Badge
                                variant={STUDY_ACTIVITY_BADGE_VARIANTS[item.kind]}
                                className="text-[11px]"
                              >
                                {STUDY_ACTIVITY_KIND_LABELS[item.kind]}
                              </Badge>
                              {item.skill && (
                                <Badge variant="outline" className="text-[11px]">
                                  {skillNames[item.skill]}
                                </Badge>
                              )}
                              <time
                                dateTime={item.occurred_at}
                                className="text-xs text-muted-foreground tabular-nums"
                              >
                                {calendarDate(item.occurred_at)} · {timeLabel(item.occurred_at)}
                              </time>
                            </div>
                            <p className="m-0 break-words text-sm font-semibold text-foreground">
                              <ClickableTextWithLookup
                                text={item.title}
                                enrollmentId={enrollment.id}
                                skill={item.skill ?? 'reading'}
                                sourceLabel={STUDY_ACTIVITY_KIND_LABELS[item.kind]}
                              />
                            </p>
                            {item.result_label && (
                              <p className="m-0 text-xs font-medium text-muted-foreground tabular-nums">
                                {item.result_label}
                              </p>
                            )}
                          </div>

                          {href && (
                            <div className="flex shrink-0 items-center">
                              <Link
                                to={href}
                                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border bg-card px-3.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                              >
                                <span>Xem chi tiết</span>
                                <IconArrowRight size={14} stroke={2} aria-hidden="true" />
                              </Link>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                </SelectionTranslateWrapper>
                {activeFilterTotal > filteredActivities.length && (
                  <p className="m-0 border-t border-border/60 pt-2.5 text-xs text-muted-foreground tabular-nums">
                    Đang hiển thị {filteredActivities.length}/{activeFilterTotal} hoạt động gần
                    nhất. Chọn nhóm hoạt động hoặc thu hẹp khoảng ngày để xem đầy đủ.
                  </p>
                )}
              </>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
