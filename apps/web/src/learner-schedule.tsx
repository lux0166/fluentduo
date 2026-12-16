import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router';
import {
  IconArrowRight,
  IconBan,
  IconCalendarEvent,
  IconCalendarRepeat,
  IconCalendarWeek,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCircleCheck,
  IconClock,
  IconCopy,
  IconDownload,
  IconExternalLink,
  IconLink,
  IconList,
  IconMoon,
  IconMoonStars,
  IconNotes,
  IconRefresh,
  IconStethoscope,
  IconSun,
  IconSunrise,
  IconUserOff,
  IconVideo,
  IconWallet,
} from '@tabler/icons-react';
import { ApiError, safeHttpsUrl, useAction, useLoad } from './api';
import type { Credits, Enrollment, Lesson } from './api';
import { downloadStudentScheduleIcs } from './calendar-export';
import {
  getStudentCalendarFeedToken,
  rotateStudentCalendarFeedToken,
  type StudentCalendarFeedResponse,
} from './classroom-booking-api';
import { errorMessage } from './copy';
import {
  dateKey,
  fullDay,
  getUserTimezone,
  midnight,
  shiftDay,
  timeRange,
  timezoneDisplayLabel,
  weekStart,
} from './dates';
import {
  buildTimetableModel,
  countActiveLessons,
  formatScheduleCreditBadge,
  formatStudyDuration,
  formatWeekHeading,
  lessonPeriod,
  meetingLinkLabel,
  teacherInitials,
  TIMETABLE_PERIODS,
  type TimetableModel,
  type TimetablePeriodId,
  type WeekDayColumn,
} from './learner-schedule-utils';
import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Heading, isLessonInProgress, LoadState, Notice, TextLink, lessonStatus } from './ui';

export interface ScheduleWeekData {
  lessons: readonly Lesson[];
  teacherNames: ReadonlyMap<string, string>;
}

export interface ScheduleBookingState {
  label?: string | undefined;
  credits?: Credits | undefined;
}

const WIDE_TIMETABLE_QUERY = '(min-width: 1024px)';

function useIsWideTimetable() {
  const [wide, setWide] = useState(() =>
    typeof window === 'undefined' ? true : window.matchMedia(WIDE_TIMETABLE_QUERY).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(WIDE_TIMETABLE_QUERY);
    const sync = () => setWide(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  return wide;
}

function buildWithEnrollment(path: string, enrollment: Enrollment, extraParams?: string) {
  return (
    path + '?ho-so=' + encodeURIComponent(enrollment.id) + (extraParams ? '&' + extraParams : '')
  );
}

function lessonDetailHref(lessonId: string, enrollment: Enrollment, weekParam?: string) {
  return buildWithEnrollment(
    '/student/lich-hoc/' + encodeURIComponent(lessonId),
    enrollment,
    weekParam ? 'tuan=' + encodeURIComponent(weekParam) : undefined,
  );
}

function periodIconClass(period: TimetablePeriodId): string {
  if (period === 'morning') return 'text-learner-highlight-accent';
  if (period === 'afternoon') return 'text-learner-teal';
  if (period === 'evening') return 'text-primary';
  return 'text-muted-foreground';
}

function PeriodIcon({ period }: { period: TimetablePeriodId }) {
  if (period === 'early') return <IconMoonStars size={16} stroke={1.75} aria-hidden="true" />;
  if (period === 'morning') return <IconSunrise size={16} stroke={1.75} aria-hidden="true" />;
  if (period === 'afternoon') return <IconSun size={16} stroke={1.75} aria-hidden="true" />;
  return <IconMoon size={16} stroke={1.75} aria-hidden="true" />;
}

function lessonSurfaceClasses(status: Lesson['status'], inProgress = false): string {
  if (status === 'scheduled' && inProgress) {
    return 'border-[color:var(--learner-accent-border)] bg-learner-accent-soft/45 text-foreground hover:bg-learner-accent-soft/65 hover:shadow-xs';
  }
  if (status === 'scheduled') {
    return 'border-border bg-muted/70 text-foreground hover:border-foreground/20 hover:bg-muted hover:shadow-xs';
  }
  if (status === 'completed') {
    return 'border-status-success-border bg-status-success-bg/75 text-foreground hover:bg-status-success-bg hover:shadow-xs';
  }
  if (status === 'no_show') {
    return 'border-status-warning-border bg-status-warning-bg/85 text-foreground hover:bg-status-warning-bg';
  }
  if (status === 'teacher_no_show') {
    return 'border-status-danger-border bg-status-danger-bg/85 text-foreground hover:bg-status-danger-bg';
  }
  return 'border-border bg-muted/60 text-muted-foreground hover:bg-muted';
}

function lessonTimeTextClass(status: Lesson['status']): string {
  if (status === 'scheduled') return 'text-status-info-fg';
  if (status === 'completed') return 'text-status-success-fg';
  if (status === 'no_show') return 'text-status-warning-fg';
  if (status === 'teacher_no_show') return 'text-status-danger-fg';
  return 'text-muted-foreground line-through decoration-muted-foreground/70';
}

function statusDotClass(status: Lesson['status']): string {
  if (status === 'scheduled') return 'bg-primary';
  if (status === 'completed') return 'bg-status-success-fg';
  if (status === 'no_show') return 'bg-status-warning-fg';
  if (status === 'teacher_no_show') return 'bg-status-danger-fg';
  return 'bg-muted-foreground/60';
}

const COMPACT_BADGE_CLASS =
  'min-h-5 max-w-full gap-1 px-1.5 py-0.5 text-[10.5px] leading-tight whitespace-normal text-left [&_svg]:size-3 xl:px-2 xl:text-[11px] xl:[&_svg]:size-3.5';

function CompactStatusBadge({
  status,
  inProgress = false,
  compact = true,
}: {
  status: Lesson['status'];
  inProgress?: boolean;
  compact?: boolean;
}) {
  const sizeClass = compact ? COMPACT_BADGE_CLASS : undefined;
  if (status === 'scheduled' && inProgress) {
    return (
      <Badge
        variant="success"
        className={cn('pill positive', sizeClass)}
        icon={<IconClock stroke={2} aria-hidden="true" />}
      >
        <span>Đang diễn ra</span>
      </Badge>
    );
  }
  if (status === 'scheduled') {
    return (
      <Badge
        variant="info"
        className={cn('pill', sizeClass)}
        icon={<IconCalendarEvent stroke={2} aria-hidden="true" />}
      >
        <span>{lessonStatus[status]}</span>
      </Badge>
    );
  }
  if (status === 'completed') {
    return (
      <Badge
        variant="success"
        className={cn('pill positive', sizeClass)}
        icon={<IconCircleCheck stroke={2} aria-hidden="true" />}
      >
        <span>{lessonStatus[status]}</span>
      </Badge>
    );
  }
  if (status === 'no_show' || status === 'teacher_no_show') {
    return (
      <Badge
        variant={status === 'teacher_no_show' ? 'destructive' : 'warning'}
        className={cn('pill pending', sizeClass)}
        icon={<IconUserOff stroke={2} aria-hidden="true" />}
      >
        <span>{lessonStatus[status]}</span>
      </Badge>
    );
  }
  return (
    <Badge
      variant="secondary"
      className={cn('pill', sizeClass)}
      icon={<IconBan stroke={2} aria-hidden="true" />}
    >
      <span>{lessonStatus[status]}</span>
    </Badge>
  );
}

function LessonMetadataBadges({ lesson, compact = false }: { lesson: Lesson; compact?: boolean }) {
  const sizeClass = compact ? COMPACT_BADGE_CLASS : undefined;
  return (
    <>
      {lesson.lesson_kind === 'diagnostic' && (
        <Badge
          variant="info"
          className={cn('pill', sizeClass)}
          icon={<IconStethoscope stroke={2} aria-hidden="true" />}
        >
          <span>Đánh giá đầu vào</span>
        </Badge>
      )}
      {lesson.reschedule_count > 0 && (
        <Badge
          variant="secondary"
          className={cn('pill', sizeClass)}
          icon={<IconRefresh stroke={2} aria-hidden="true" />}
        >
          <span>Đã đổi lịch ({lesson.reschedule_count})</span>
        </Badge>
      )}
      {lesson.series_id && (
        <Badge
          variant="secondary"
          className={cn('pill', sizeClass)}
          icon={<IconCalendarRepeat stroke={2} aria-hidden="true" />}
        >
          <span>Lịch hàng tuần</span>
        </Badge>
      )}
    </>
  );
}

function LessonReadinessCue({
  lesson,
  showLabel = false,
}: {
  lesson: Lesson;
  showLabel?: boolean;
}) {
  const hasMeeting = lesson.status === 'scheduled' && Boolean(safeHttpsUrl(lesson.meeting_url));
  const hasNotes = lesson.status === 'completed' && Boolean(lesson.has_notes);

  if (hasMeeting) {
    if (showLabel) {
      return (
        <span
          className="inline-flex items-center gap-1 text-xs font-medium text-status-info-fg"
          title="Phòng học sẵn sàng"
        >
          <IconVideo size={14} stroke={1.9} aria-hidden="true" />
          <span>Có phòng học</span>
        </span>
      );
    }
    return (
      <span
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-card/90 text-status-info-fg"
        title="Phòng học sẵn sàng"
      >
        <IconVideo size={13} stroke={2} aria-hidden="true" />
        <span className="sr-only">, Phòng học sẵn sàng</span>
      </span>
    );
  }

  if (hasNotes) {
    if (showLabel) {
      return (
        <span
          className="inline-flex items-center gap-1 text-xs font-medium text-status-success-fg"
          title="Đã có ghi chú buổi học"
        >
          <IconNotes size={14} stroke={1.9} aria-hidden="true" />
          <span>Có ghi chú</span>
        </span>
      );
    }
    return (
      <span
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-card/90 text-status-success-fg"
        title="Đã có ghi chú buổi học"
      >
        <IconNotes size={13} stroke={2} aria-hidden="true" />
        <span className="sr-only">, Đã có ghi chú buổi học</span>
      </span>
    );
  }

  return null;
}

function TimetableLessonBlock({
  lesson,
  nowMs,
  teacherName,
  href,
  classroomHref,
}: {
  lesson: Lesson;
  nowMs: number;
  teacherName?: string | undefined;
  href: string;
  classroomHref?: string | undefined;
}) {
  const newTabHintId = useId();
  const inProgress = isLessonInProgress(lesson, nowMs);
  const meetingLink = lesson.status === 'scheduled' ? safeHttpsUrl(lesson.meeting_url) : null;
  const meetLabel = meetingLink ? meetingLinkLabel(meetingLink.host) : null;
  return (
    <div
      className={cn(
        'group flex min-h-22 min-w-0 flex-col justify-between gap-1.5 rounded-xl border p-1.5 text-left transition-colors duration-150 xl:p-2.5',
        lessonSurfaceClasses(lesson.status, inProgress),
      )}
    >
      <Link
        to={href}
        className="flex min-w-0 flex-1 flex-col justify-between gap-1.5 rounded-md text-left focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <span className="sr-only">{fullDay(lesson.starts_at)} · </span>
        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <span
              className={cn(
                'whitespace-nowrap text-[11px] font-bold tracking-tight tabular-nums xl:text-xs',
                lessonTimeTextClass(lesson.status),
              )}
            >
              {timeRange(lesson.starts_at, lesson.ends_at)}
            </span>
            <LessonReadinessCue lesson={lesson} />
          </div>
          <span className="line-clamp-2 text-xs font-semibold leading-snug text-foreground">
            {teacherName ?? 'Tiếng Anh 1–1'}
          </span>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1 pt-0.5">
          <CompactStatusBadge status={lesson.status} inProgress={inProgress} compact />
          <LessonMetadataBadges lesson={lesson} compact />
        </div>
      </Link>
      {classroomHref && (
        <Link
          to={classroomHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-describedby={newTabHintId}
          className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg border border-[color:var(--learner-accent-border)] bg-learner-accent-soft px-2 py-1.5 text-center text-[11px] font-semibold leading-tight text-[color:var(--learner-accent-ink)] transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <IconVideo size={13} stroke={2} aria-hidden="true" className="shrink-0" />
          <span>Vào lớp học trực tiếp</span>
        </Link>
      )}
      {meetingLink && meetLabel && (
        <a
          href={meetingLink.href}
          target="_blank"
          rel="noopener noreferrer"
          title={meetingLink.href}
          aria-label={`Vào ${meetLabel} lúc ${timeRange(lesson.starts_at, lesson.ends_at)}`}
          aria-describedby={newTabHintId}
          className="inline-flex min-h-11 min-w-0 items-center justify-center gap-1 rounded-lg border border-status-info-border/70 bg-card/90 px-1.5 py-1.5 text-center text-[11px] font-semibold leading-tight text-status-info-fg transition-colors hover:bg-card focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <span>{meetLabel}</span>
          <IconExternalLink size={12} stroke={1.9} aria-hidden="true" className="shrink-0" />
        </a>
      )}
      {(classroomHref || (meetingLink && meetLabel)) && (
        <span id={newTabHintId} className="sr-only">
          Mở trong tab mới
        </span>
      )}
    </div>
  );
}

function TimetableEmptyPanel({
  isCurrentWeek,
  onJumpCurrentWeek,
}: {
  isCurrentWeek: boolean;
  onJumpCurrentWeek: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-6 py-14 text-center">
      <p className="text-sm font-semibold text-foreground">Tuần này chưa có buổi học.</p>
      <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
        Chuyển sang tuần khác để xem lịch đã đặt hoặc chọn khung giờ mới phù hợp.
      </p>
      {!isCurrentWeek && (
        <Button type="button" variant="outline" size="sm" onClick={onJumpCurrentWeek}>
          Quay về tuần hiện tại
        </Button>
      )}
    </div>
  );
}

function shortOffsetLabel(tz: string): string {
  const full = timezoneDisplayLabel(tz);
  const match = /\(([^)]+)\)$/.exec(full);
  return match?.[1] ?? full;
}

function TimetableSkeleton({
  days,
  isWide,
  timezoneOffset,
}: {
  days: readonly WeekDayColumn[];
  isWide: boolean;
  timezoneOffset: string;
}) {
  if (!isWide) {
    return (
      <div className="flex flex-col gap-4 p-4">
        <div className="overflow-x-auto">
          <div className="grid min-w-[332px] grid-cols-7 gap-1.5" aria-hidden="true">
            {days.map((day) => (
              <Skeleton key={day.key} className="h-14 w-full rounded-xl" />
            ))}
          </div>
        </div>
        <div className="flex flex-col gap-2.5" aria-hidden="true">
          <Skeleton className="h-20 w-full rounded-xl" />
          <Skeleton className="h-20 w-full rounded-xl" />
        </div>
      </div>
    );
  }
  return (
    <div aria-hidden="true">
      <div className="grid grid-cols-[62px_repeat(7,minmax(0,1fr))] border-b border-border bg-muted/35 xl:grid-cols-[84px_repeat(7,minmax(0,1fr))]">
        <div className="flex items-center justify-center px-1.5 py-3 text-[11px] font-medium text-muted-foreground">
          {timezoneOffset}
        </div>
        {days.map((day) => (
          <div
            key={day.key}
            className="flex flex-col items-center justify-center gap-1 border-l border-border/70 px-1.5 py-3"
          >
            <span className="text-[11px] font-medium text-muted-foreground">{day.fullLabel}</span>
            <span className="text-sm font-bold text-foreground tabular-nums">{day.dayNum}</span>
          </div>
        ))}
      </div>
      {(['morning', 'afternoon', 'evening'] as const).map((periodId) => {
        const period = TIMETABLE_PERIODS[periodId];
        return (
          <div
            key={periodId}
            className="grid grid-cols-[62px_repeat(7,minmax(0,1fr))] border-b border-border/75 last:border-b-0 xl:grid-cols-[84px_repeat(7,minmax(0,1fr))]"
          >
            <div className="flex flex-col items-center justify-center gap-0.5 bg-muted/20 px-1.5 py-6">
              <span className="text-xs font-semibold text-foreground">{period.label}</span>
              <span className="text-[11px] text-muted-foreground tabular-nums">{period.range}</span>
            </div>
            {days.map((day, index) => (
              <div key={day.key} className="min-h-24 border-l border-border/65 p-1.5 xl:p-2">
                {periodId === 'evening' && (index === 1 || index === 6) && (
                  <Skeleton className="h-20 w-full rounded-xl" />
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function DesktopTimetableMatrix({
  model,
  nowMs,
  weekHeading,
  weekParam,
  currentPeriod,
  teacherNames,
  enrollment,
  isCurrentWeek,
  viewerTimezone,
  onJumpCurrentWeek,
}: {
  model: TimetableModel;
  nowMs: number;
  weekHeading: string;
  weekParam?: string | undefined;
  currentPeriod: TimetablePeriodId;
  teacherNames: ReadonlyMap<string, string>;
  enrollment: Enrollment;
  isCurrentWeek: boolean;
  viewerTimezone: string;
  onJumpCurrentWeek: () => void;
}) {
  const tzFullLabel = timezoneDisplayLabel(viewerTimezone);
  const tzOffset = shortOffsetLabel(viewerTimezone);
  return (
    <Table className="w-full table-fixed border-collapse">
      <TableCaption className="sr-only">
        Thời khóa biểu tuần {weekHeading} theo múi giờ {tzFullLabel}
      </TableCaption>
      <TableHeader>
        <TableRow className="border-b border-border bg-muted/35 hover:bg-muted/35">
          <TableHead
            scope="col"
            className="h-auto w-[60px] px-1.5 py-3 text-center align-middle whitespace-normal xl:w-[84px]"
          >
            <div className="flex flex-col items-center justify-center">
              <span className="text-[11px] font-semibold text-foreground">Buổi</span>
              <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                {tzOffset}
              </span>
            </div>
          </TableHead>
          {model.days.map((day) => {
            const dayLessons = model.byDay.get(day.key) ?? [];
            return (
              <TableHead
                key={day.key}
                scope="col"
                aria-current={day.isToday ? 'date' : undefined}
                className={cn(
                  'h-auto border-l border-border/70 px-1.5 py-2.5 text-center align-middle whitespace-normal',
                  day.isToday && 'bg-learner-accent-soft/45',
                )}
              >
                <div className="flex flex-col items-center justify-center gap-1">
                  <span
                    className={cn(
                      'text-[11px] font-semibold',
                      day.isToday ? 'text-primary' : 'text-muted-foreground',
                    )}
                  >
                    {day.fullLabel}
                  </span>
                  <span
                    className={cn(
                      'flex size-8 items-center justify-center rounded-full text-sm font-bold tabular-nums',
                      day.isToday
                        ? 'bg-primary text-primary-foreground shadow-xs'
                        : day.isPast
                          ? 'text-muted-foreground'
                          : 'text-foreground',
                    )}
                  >
                    {day.dayNum}
                  </span>
                  <span className="sr-only">
                    {day.shortDate}
                    {day.isToday ? ' (Hôm nay)' : ''}
                    {dayLessons.length > 0
                      ? `, ${dayLessons.length} buổi học`
                      : ', chưa có buổi học'}
                  </span>
                  <div className="flex h-1.5 items-center justify-center gap-1" aria-hidden="true">
                    {dayLessons.slice(0, 4).map((lesson) => (
                      <span
                        key={lesson.id}
                        className={cn('size-1.5 rounded-full', statusDotClass(lesson.status))}
                      />
                    ))}
                  </div>
                </div>
              </TableHead>
            );
          })}
        </TableRow>
      </TableHeader>

      <TableBody>
        {model.counts.total === 0 ? (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={8} className="p-0">
              <TimetableEmptyPanel
                isCurrentWeek={isCurrentWeek}
                onJumpCurrentWeek={onJumpCurrentWeek}
              />
            </TableCell>
          </TableRow>
        ) : (
          model.periods.map((period) => {
            const rowHasLessons = model.days.some(
              (day) => (model.cells[period.id].get(day.key)?.length ?? 0) > 0,
            );
            const isNowPeriod = isCurrentWeek && period.id === currentPeriod;
            return (
              <TableRow key={period.id} className="border-b border-border/75 hover:bg-transparent">
                <TableHead
                  scope="row"
                  className={cn(
                    'h-auto w-[60px] px-1.5 py-4 text-center align-middle whitespace-normal xl:w-[84px]',
                    isNowPeriod ? 'bg-learner-accent-soft/25' : 'bg-muted/20',
                  )}
                >
                  <div className="flex flex-col items-center justify-center gap-1">
                    <span className={periodIconClass(period.id)}>
                      <PeriodIcon period={period.id} />
                    </span>
                    <span className="text-xs font-semibold text-foreground">{period.label}</span>
                    <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                      {period.range}
                    </span>
                  </div>
                </TableHead>
                {model.days.map((day) => {
                  const cellLessons = model.cells[period.id].get(day.key) ?? [];
                  const isCurrentSlot = day.isToday && period.id === currentPeriod;
                  return (
                    <TableCell
                      key={day.key}
                      className={cn(
                        'border-l border-border/65 p-1 align-top xl:p-2',
                        isCurrentSlot
                          ? 'bg-learner-accent-soft/35'
                          : day.isToday
                            ? 'bg-learner-accent-soft/18'
                            : day.isWeekend
                              ? 'bg-muted/15'
                              : 'bg-card',
                      )}
                    >
                      <div
                        className={cn(
                          'flex min-w-0 flex-col gap-1.5',
                          rowHasLessons ? 'min-h-26' : 'min-h-18',
                        )}
                      >
                        {cellLessons.map((lesson) => (
                          <TimetableLessonBlock
                            key={lesson.id}
                            lesson={lesson}
                            nowMs={nowMs}
                            teacherName={teacherNames.get(lesson.teacher_id)}
                            href={lessonDetailHref(lesson.id, enrollment, weekParam)}
                            classroomHref={
                              lesson.status === 'scheduled'
                                ? buildWithEnrollment(
                                    '/student/lop-hoc/' + encodeURIComponent(lesson.id),
                                    enrollment,
                                  )
                                : undefined
                            }
                          />
                        ))}
                      </div>
                    </TableCell>
                  );
                })}
              </TableRow>
            );
          })
        )}
      </TableBody>
    </Table>
  );
}

function MobileWeekStripTimetable({
  model,
  nowMs,
  weekParam,
  teacherNames,
  enrollment,
  selectedDay,
  onSelectDay,
  isCurrentWeek,
  onJumpCurrentWeek,
}: {
  model: TimetableModel;
  nowMs: number;
  weekParam?: string | undefined;
  teacherNames: ReadonlyMap<string, string>;
  enrollment: Enrollment;
  selectedDay: string | null;
  onSelectDay: (day: string | null) => void;
  isCurrentWeek: boolean;
  onJumpCurrentWeek: () => void;
}) {
  const daysToShow = selectedDay
    ? model.days.filter((day) => day.key === selectedDay)
    : model.days.filter((day) => (model.byDay.get(day.key)?.length ?? 0) > 0);
  const selectedDayColumn = selectedDay ? model.days.find((d) => d.key === selectedDay) : undefined;
  const selectedDayEmpty =
    selectedDay !== null && (model.byDay.get(selectedDay)?.length ?? 0) === 0;

  return (
    <div className="flex flex-col">
      <div className="overflow-x-auto border-b border-border/80 bg-muted/30">
        <div
          className="grid min-w-[332px] grid-cols-7 gap-1 p-2 sm:gap-1.5 sm:p-3"
          role="group"
          aria-label="Chọn ngày trong tuần"
        >
          {model.days.map((day) => {
            const dayLessons = model.byDay.get(day.key) ?? [];
            const active = selectedDay === day.key;
            return (
              <button
                key={day.key}
                type="button"
                aria-label={fullDay(day.key) + (day.isToday ? ' (Hôm nay)' : '')}
                aria-current={day.isToday ? 'date' : undefined}
                aria-pressed={active}
                onClick={() => onSelectDay(active ? null : day.key)}
                className={cn(
                  'flex min-h-14 min-w-11 cursor-pointer flex-col items-center justify-center gap-0.5 rounded-xl border px-0.5 py-1.5 text-center transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                  active
                    ? 'border-transparent bg-primary text-primary-foreground shadow-xs'
                    : day.isToday
                      ? 'border-foreground/20 bg-muted/80 text-foreground'
                      : 'border-border/60 bg-card text-foreground hover:bg-accent',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'text-[11px] font-semibold',
                    active
                      ? 'text-primary-foreground/90'
                      : day.isToday
                        ? 'text-primary'
                        : 'text-muted-foreground',
                  )}
                >
                  {day.shortLabel}
                </span>
                <span className="text-sm font-bold leading-none tabular-nums">{day.dayNum}</span>
                <span className="mt-0.5 flex h-1.5 items-center gap-0.5" aria-hidden="true">
                  {dayLessons.slice(0, 3).map((lesson) => (
                    <span
                      key={lesson.id}
                      className={cn(
                        'size-1.5 rounded-full',
                        active ? 'bg-primary-foreground' : statusDotClass(lesson.status),
                      )}
                    />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {selectedDayColumn && (
        <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/20 px-4 py-2 text-xs">
          <span className="font-medium text-foreground">
            {selectedDayColumn.fullLabel}, {selectedDayColumn.shortDate}
          </span>
          <Button type="button" variant="ghost" size="sm" onClick={() => onSelectDay(null)}>
            Xem cả tuần
          </Button>
        </div>
      )}

      {model.counts.total === 0 ? (
        <TimetableEmptyPanel isCurrentWeek={isCurrentWeek} onJumpCurrentWeek={onJumpCurrentWeek} />
      ) : selectedDayEmpty ? (
        <div className="flex flex-col items-center justify-center gap-2.5 px-5 py-10 text-center">
          <p className="text-sm font-medium text-foreground">
            Ngày {selectedDayColumn?.shortDate} chưa có buổi học.
          </p>
          <Button type="button" variant="outline" size="sm" onClick={() => onSelectDay(null)}>
            Xem cả tuần
          </Button>
        </div>
      ) : (
        <div className="divide-y divide-border/80">
          {daysToShow.map((day) => {
            const dayLessons = model.byDay.get(day.key) ?? [];
            return (
              <div key={day.key} className="flex flex-col gap-2.5 p-3.5 sm:p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn(
                        'inline-flex size-7 items-center justify-center rounded-full text-xs font-bold tabular-nums',
                        day.isToday
                          ? 'bg-primary text-primary-foreground'
                          : 'bg-learner-accent-soft text-primary',
                      )}
                    >
                      {day.dayNum}
                    </span>
                    <span className="text-sm font-semibold text-foreground">
                      {day.fullLabel}, {day.shortDate}
                    </span>
                    {day.isToday && <Badge variant="info">Hôm nay</Badge>}
                  </div>
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    {countActiveLessons(dayLessons)} buổi
                  </span>
                </div>
                <div className="flex flex-col gap-2">
                  {dayLessons.map((lesson) => {
                    const inProgress = isLessonInProgress(lesson, nowMs);
                    const teacherName = teacherNames.get(lesson.teacher_id);
                    const period = TIMETABLE_PERIODS[lessonPeriod(lesson.starts_at)];
                    const meetingLink =
                      lesson.status === 'scheduled' ? safeHttpsUrl(lesson.meeting_url) : null;
                    const meetLabel = meetingLink ? meetingLinkLabel(meetingLink.host) : null;
                    return (
                      <div
                        key={lesson.id}
                        className={cn(
                          'flex flex-col gap-2 rounded-xl border p-3 transition-colors',
                          lessonSurfaceClasses(lesson.status, inProgress),
                        )}
                      >
                        <Link
                          to={lessonDetailHref(lesson.id, enrollment, weekParam)}
                          className="flex min-h-14 items-center justify-between gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                        >
                          <div className="flex min-w-0 flex-1 flex-col gap-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={cn(
                                  'text-sm font-bold tabular-nums',
                                  lessonTimeTextClass(lesson.status),
                                )}
                              >
                                {timeRange(lesson.starts_at, lesson.ends_at)}
                              </span>
                              <span className="text-xs font-medium text-muted-foreground">
                                {period.label}
                              </span>
                              <LessonReadinessCue lesson={lesson} />
                            </div>
                            <span className="line-clamp-2 text-sm font-semibold leading-snug text-foreground">
                              {teacherName ? 'Tiếng Anh 1–1 với ' + teacherName : 'Tiếng Anh 1–1'}
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <CompactStatusBadge
                                status={lesson.status}
                                inProgress={inProgress}
                                compact
                              />
                              <LessonMetadataBadges lesson={lesson} compact />
                            </div>
                          </div>
                          <IconChevronRight
                            size={18}
                            stroke={1.75}
                            className="shrink-0 text-muted-foreground"
                            aria-hidden="true"
                          />
                        </Link>
                        {lesson.status === 'scheduled' && (
                          <>
                            <Link
                              to={buildWithEnrollment(
                                '/student/lop-hoc/' + encodeURIComponent(lesson.id),
                                enrollment,
                              )}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-describedby={'mobile-classroom-new-tab-' + lesson.id}
                              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-[color:var(--learner-accent-border)] bg-learner-accent-soft px-3 py-2 text-xs font-semibold text-[color:var(--learner-accent-ink)] transition-colors hover:bg-primary hover:text-primary-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                            >
                              <IconVideo size={15} stroke={2} aria-hidden="true" />
                              <span>Vào lớp học trực tiếp</span>
                            </Link>
                            <span id={'mobile-classroom-new-tab-' + lesson.id} className="sr-only">
                              Mở trong tab mới
                            </span>
                          </>
                        )}
                        {meetingLink && meetLabel && (
                          <>
                            <a
                              href={meetingLink.href}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={meetingLink.href}
                              aria-describedby={'mobile-meet-new-tab-' + lesson.id}
                              className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-lg border border-status-info-border bg-card px-3 py-2 text-xs font-semibold text-status-info-fg transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                            >
                              <IconVideo size={15} stroke={2} aria-hidden="true" />
                              <span>Vào {meetLabel}</span>
                              <IconExternalLink size={14} stroke={1.9} aria-hidden="true" />
                            </a>
                            <span id={'mobile-meet-new-tab-' + lesson.id} className="sr-only">
                              Mở trong tab mới
                            </span>
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function ScheduleAgendaList({
  model,
  nowMs,
  weekParam,
  teacherNames,
  enrollment,
  isCurrentWeek,
  onJumpCurrentWeek,
}: {
  model: TimetableModel;
  nowMs: number;
  weekParam?: string | undefined;
  teacherNames: ReadonlyMap<string, string>;
  enrollment: Enrollment;
  isCurrentWeek: boolean;
  onJumpCurrentWeek: () => void;
}) {
  if (model.counts.total === 0) {
    return (
      <TimetableEmptyPanel isCurrentWeek={isCurrentWeek} onJumpCurrentWeek={onJumpCurrentWeek} />
    );
  }
  const activeDays = model.days.filter((day) => (model.byDay.get(day.key)?.length ?? 0) > 0);
  return (
    <div className="divide-y divide-border">
      {activeDays.map((day) => {
        const dayLessons = model.byDay.get(day.key) ?? [];
        return (
          <div key={day.key} className="flex flex-col">
            <div className="flex items-center justify-between gap-2 bg-muted/30 px-4 py-2 sm:px-6">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-foreground">
                  {day.fullLabel}, {day.shortDate}
                </span>
                {day.isToday && <Badge variant="info">Hôm nay</Badge>}
              </div>
              <span className="text-xs text-muted-foreground tabular-nums">
                {countActiveLessons(dayLessons)} buổi
              </span>
            </div>
            <div className="flex flex-col gap-2 p-2.5 sm:p-3">
              {dayLessons.map((lesson) => {
                const inProgress = isLessonInProgress(lesson, nowMs);
                const teacherName = teacherNames.get(lesson.teacher_id);
                const period = TIMETABLE_PERIODS[lessonPeriod(lesson.starts_at)];
                const meetingLink =
                  lesson.status === 'scheduled' ? safeHttpsUrl(lesson.meeting_url) : null;
                const meetLabel = meetingLink ? meetingLinkLabel(meetingLink.host) : null;
                return (
                  <div
                    key={lesson.id}
                    className="fleet-row-wrap flex flex-wrap items-center justify-between gap-3 transition-colors hover:bg-muted/20"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <Avatar className="size-10 shrink-0">
                        <AvatarFallback className="bg-learner-accent-soft text-primary">
                          {teacherInitials(teacherName)}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={cn(
                              'text-sm font-bold tabular-nums',
                              lessonTimeTextClass(lesson.status),
                            )}
                          >
                            {timeRange(lesson.starts_at, lesson.ends_at)}
                          </span>
                          <span className="text-xs font-medium text-muted-foreground">
                            {period.label}
                          </span>
                          <LessonReadinessCue lesson={lesson} showLabel />
                        </div>
                        <span className="block truncate text-sm font-semibold text-foreground">
                          {teacherName ? 'Tiếng Anh 1–1 với ' + teacherName : 'Tiếng Anh 1–1'}
                        </span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <CompactStatusBadge
                        status={lesson.status}
                        inProgress={inProgress}
                        compact={false}
                      />
                      <LessonMetadataBadges lesson={lesson} />
                      {lesson.status === 'scheduled' && (
                        <>
                          <Link
                            to={buildWithEnrollment(
                              '/student/lop-hoc/' + encodeURIComponent(lesson.id),
                              enrollment,
                            )}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-describedby={'agenda-classroom-new-tab-' + lesson.id}
                            className="fleet-pill-btn inline-flex min-h-11 items-center gap-1.5"
                          >
                            <IconVideo size={15} stroke={1.9} aria-hidden="true" />
                            <span>Vào lớp học trực tiếp</span>
                          </Link>
                          <span id={'agenda-classroom-new-tab-' + lesson.id} className="sr-only">
                            Mở trong tab mới
                          </span>
                        </>
                      )}
                      {meetingLink && meetLabel && (
                        <>
                          <a
                            href={meetingLink.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            title={meetingLink.href}
                            aria-describedby={'agenda-meet-new-tab-' + lesson.id}
                            className="fleet-pill-btn inline-flex min-h-11 min-w-11 items-center gap-1.5"
                          >
                            <IconVideo size={15} stroke={1.9} aria-hidden="true" />
                            <span>Vào {meetLabel}</span>
                            <IconExternalLink size={14} stroke={1.9} aria-hidden="true" />
                          </a>
                          <span id={'agenda-meet-new-tab-' + lesson.id} className="sr-only">
                            Mở trong tab mới
                          </span>
                        </>
                      )}
                      <Link
                        to={buildWithEnrollment('/student/tu-luyen', enrollment)}
                        className="fleet-pill-btn inline-flex min-h-11 items-center"
                      >
                        Chuẩn bị bài
                      </Link>
                      <TextLink to={lessonDetailHref(lesson.id, enrollment, weekParam)}>
                        Xem buổi học
                      </TextLink>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function EnrollmentBookingStatusBadge({ enrollment }: { enrollment: Enrollment }) {
  if (enrollment.status === 'paused') {
    return (
      <Badge variant="warning" className="min-h-11 rounded-full px-3.5 text-xs">
        Hồ sơ tạm dừng
      </Badge>
    );
  }
  if (enrollment.status === 'closed') {
    return (
      <Badge variant="secondary" className="min-h-11 rounded-full px-3.5 text-xs">
        Hồ sơ đã đóng
      </Badge>
    );
  }
  if (enrollment.onboarding_status === 'awaiting_plan') {
    return (
      <Badge
        variant="warning"
        className="min-h-11 rounded-full px-3.5 text-xs"
        icon={<IconStethoscope stroke={2} aria-hidden="true" />}
      >
        Chờ công bố lộ trình
      </Badge>
    );
  }
  return null;
}

function StudentCalendarFeedCard({ enrollmentId }: { enrollmentId: string }) {
  const [feedOverride, setFeedOverride] = useState<StudentCalendarFeedResponse | null>(null);
  const [copiedKind, setCopiedKind] = useState<'webcal' | 'https' | null>(null);
  const [notice, setNotice] = useState('');
  const rotateAction = useAction();

  const feedLoad = useLoad(
    `student-calendar-feed:${enrollmentId}`,
    async (signal) => {
      try {
        const data = await getStudentCalendarFeedToken(signal);
        if (!data || typeof data.webcal_url !== 'string' || typeof data.feed_url !== 'string') {
          return null;
        }
        return data;
      } catch (err) {
        if (err instanceof ApiError && (err.status === 404 || err.status === 403)) {
          return null;
        }
        throw err;
      }
    },
    { retainOnReload: true },
  );

  const feed = feedOverride ?? (feedLoad.result.state === 'ready' ? feedLoad.result.data : null);
  if (feedLoad.result.state === 'ready' && !feed) {
    return null;
  }

  async function copyUrl(url: string, kind: 'webcal' | 'https') {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        setCopiedKind(kind);
        setNotice(
          kind === 'webcal'
            ? 'Đã sao chép liên kết webcal để dán vào Apple Calendar hoặc Outlook.'
            : 'Đã sao chép liên kết .ics (HTTPS) để thêm vào Google Calendar.',
        );
        window.setTimeout(() => setCopiedKind(null), 2500);
      } else {
        setNotice(
          'Trình duyệt không hỗ trợ sao chép tự động. Hãy chọn và sao chép trực tiếp từ ô liên kết.',
        );
      }
    } catch {
      setNotice('Không thể sao chép tự động. Hãy chọn và sao chép thủ công từ ô liên kết.');
    }
  }

  return (
    <Card
      className="rounded-2xl border-border bg-[color:var(--learner-surface-card)] shadow-none"
      data-testid="student-calendar-sync-card"
    >
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 pb-3">
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2">
            <IconLink size={17} stroke={1.75} className="text-primary" aria-hidden="true" />
            <CardTitle className="text-sm">Đồng bộ lịch (webcal / .ics)</CardTitle>
          </div>
          <CardDescription className="text-xs">
            Đăng ký lịch học cá nhân trên Google Calendar, Apple Calendar hoặc Outlook để tự động
            cập nhật khi có buổi học mới hoặc đổi giờ.
          </CardDescription>
        </div>
        {feed && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-h-11"
            disabled={rotateAction.busy}
            onClick={() => {
              setNotice('');
              void rotateAction.run(
                async () => {
                  const rotated = await rotateStudentCalendarFeedToken();
                  setFeedOverride(rotated);
                  setNotice('Đã tạo liên kết đồng bộ lịch mới. Liên kết cũ đã được vô hiệu hóa.');
                },
                (err) => errorMessage(err),
              );
            }}
          >
            <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            <span>{rotateAction.busy ? 'Đang tạo mã mới…' : 'Đổi mã liên kết'}</span>
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {feedLoad.result.state === 'loading' && !feed ? (
          <LoadState />
        ) : feedLoad.result.state === 'error' && !feed ? (
          <LoadState message={feedLoad.result.message} retry={feedLoad.reload} />
        ) : feed ? (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="calendar-webcal-url"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Liên kết webcal (Apple Calendar / Outlook)
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id="calendar-webcal-url"
                    type="text"
                    readOnly
                    value={feed.webcal_url}
                    className="font-mono text-xs"
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 shrink-0"
                    onClick={() => void copyUrl(feed.webcal_url, 'webcal')}
                  >
                    {copiedKind === 'webcal' ? (
                      <IconCheck data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    ) : (
                      <IconCopy data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    )}
                    <span>{copiedKind === 'webcal' ? 'Đã chép' : 'Sao chép'}</span>
                  </Button>
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor="calendar-ics-url"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Liên kết .ics qua HTTPS (Google Calendar · Thêm từ URL)
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id="calendar-ics-url"
                    type="text"
                    readOnly
                    value={feed.feed_url}
                    className="font-mono text-xs"
                    onFocus={(event) => event.currentTarget.select()}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 shrink-0"
                    onClick={() => void copyUrl(feed.feed_url, 'https')}
                  >
                    {copiedKind === 'https' ? (
                      <IconCheck data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    ) : (
                      <IconCopy data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    )}
                    <span>{copiedKind === 'https' ? 'Đã chép' : 'Sao chép'}</span>
                  </Button>
                </div>
              </div>
            </div>
            <p className="m-0 text-xs text-muted-foreground">
              Liên kết này chứa mã riêng của tài khoản. Nếu lỡ chia sẻ nhầm, hãy nhấn Đổi mã liên
              kết để vô hiệu hóa địa chỉ cũ ngay lập tức.
            </p>
          </>
        ) : null}
        {notice && <Notice>{notice}</Notice>}
        {rotateAction.error && <Notice error>{rotateAction.error}</Notice>}
      </CardContent>
    </Card>
  );
}

export function LearnerScheduleTimetable({
  enrollment,
  start,
  onChangeStart,
  booking,
  retryBooking,
  bookingFallbackLabel,
  lessonsLoad,
}: {
  enrollment: Enrollment;
  start: string;
  onChangeStart: (nextStart: string) => void;
  booking: ReturnType<typeof useLoad<ScheduleBookingState>>['result'];
  retryBooking: () => void;
  bookingFallbackLabel?: string | undefined;
  lessonsLoad: ReturnType<typeof useLoad<ScheduleWeekData>>;
}) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [icsNotice, setIcsNotice] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const icsAction = useAction();
  const isWide = useIsWideTimetable();
  const viewerTimezone = getUserTimezone();

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const now = new Date(nowMs);
  const todayIso = dateKey(now);
  const currentPeriod = lessonPeriod(now.toISOString());
  const currentWeekStart = weekStart(todayIso);
  const isCurrentWeek = start === currentWeekStart;
  const weekParam = isCurrentWeek ? undefined : start;
  const weekHeading = formatWeekHeading(start);

  const bookingLabel =
    booking.state === 'ready'
      ? booking.data.label
      : booking.state === 'error'
        ? bookingFallbackLabel
        : undefined;
  const credits = booking.state === 'ready' ? booking.data.credits : undefined;
  const availableCredits = credits?.available;

  const { result, reload } = lessonsLoad;
  const model = buildTimetableModel(
    result.state === 'ready' ? result.data.lessons : [],
    start,
    todayIso,
    viewerTimezone,
  );
  const activeWeekCount = model.counts.total - model.counts.cancelled;

  function moveWeek(nextStart: string) {
    setSelectedDay(null);
    onChangeStart(nextStart);
  }

  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Lịch học"
        hint={`Thời khóa biểu tuần theo múi giờ ${timezoneDisplayLabel(viewerTimezone)}. Chọn một buổi học để xem chi tiết, mở phòng học hoặc đổi lịch.`}
        aside={
          <>
            <EnrollmentBookingStatusBadge enrollment={enrollment} />
            <Button
              type="button"
              variant="outline"
              className="rounded-full px-3.5 text-xs font-semibold"
              disabled={icsAction.busy}
              onClick={() => {
                setIcsNotice('');
                void icsAction.run(
                  async () => {
                    const filename = await downloadStudentScheduleIcs(
                      midnight(shiftDay(start, -7)),
                      midnight(shiftDay(start, 35)),
                    );
                    setIcsNotice(`Đã tải lịch học (${filename}).`);
                  },
                  (error) => errorMessage(error),
                );
              }}
            >
              <IconDownload data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>{icsAction.busy ? 'Đang tải…' : 'Tải lịch .ics'}</span>
            </Button>
            {availableCredits !== undefined &&
              (() => {
                const creditBadge = formatScheduleCreditBadge(
                  availableCredits,
                  credits?.reserved ?? 0,
                );
                return (
                  <Button
                    asChild
                    variant="outline"
                    className={cn(
                      'rounded-full px-3.5 text-xs font-semibold tabular-nums',
                      creditBadge.isWarning
                        ? 'border-status-warning-border bg-status-warning-bg text-status-warning-fg hover:bg-status-warning-bg'
                        : 'border-border bg-card text-foreground hover:bg-accent',
                    )}
                  >
                    <Link
                      to={buildWithEnrollment('/student/hoc-phi', enrollment)}
                      title="Xem học phí và số buổi còn lại"
                    >
                      <IconWallet data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                      <span>{creditBadge.label}</span>
                    </Link>
                  </Button>
                );
              })()}
            {bookingLabel && (
              <Button asChild className="rounded-full px-5">
                <Link to={buildWithEnrollment('/student/lich-hoc', enrollment, 'dat=1')}>
                  {bookingLabel}
                  <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
                </Link>
              </Button>
            )}
          </>
        }
      />

      {icsNotice && <Notice>{icsNotice}</Notice>}
      {icsAction.error && <Notice error>{icsAction.error}</Notice>}

      {booking.state === 'error' && (
        <LoadState message="Chưa kiểm tra được số buổi còn lại." retry={retryBooking} />
      )}

      <section
        className="divide-y divide-border rounded-2xl border border-border bg-[color:var(--learner-surface-card)] lg:grid lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:divide-x lg:divide-y-0"
        aria-label="Sổ buổi toàn gói và thống kê tuần"
      >
        <div
          className="flex min-w-0 flex-col gap-3 p-4 sm:px-5"
          data-testid="schedule-credits-summary"
        >
          <h2 className="text-sm font-semibold text-foreground">Sổ buổi toàn gói</h2>
          <dl className="m-0 grid grid-cols-3 gap-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Khả dụng</dt>
              <dd className="m-0 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {credits !== undefined ? `${credits.available} buổi` : '—'}
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Đang giữ chỗ</dt>
              <dd className="m-0 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {credits !== undefined ? `${credits.reserved} buổi` : '—'}
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Đã học</dt>
              <dd className="m-0 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {credits !== undefined ? `${credits.consumed} buổi` : '—'}
              </dd>
            </div>
          </dl>
        </div>

        <div
          className="flex min-w-0 flex-col gap-3 p-4 sm:px-5"
          data-testid="schedule-week-summary"
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">Tuần đang xem</h2>
            <span className="text-xs text-muted-foreground tabular-nums">{weekHeading}</span>
          </div>
          <dl className="m-0 grid grid-cols-2 gap-3">
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Đã đặt tuần này</dt>
              <dd className="m-0 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {result.state === 'ready' ? `${model.counts.scheduled} buổi` : '—'}
              </dd>
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
              <dt className="text-xs text-muted-foreground">Hoàn thành tuần này</dt>
              <dd className="m-0 text-lg font-semibold tracking-tight text-foreground tabular-nums">
                {result.state === 'ready' ? `${model.counts.completed} buổi` : '—'}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      <Card
        className="overflow-hidden rounded-3xl border-border bg-[color:var(--learner-surface-card)] shadow-none"
        aria-label="Thời khóa biểu tuần"
      >
        <CardHeader className="items-center gap-3 border-b border-border bg-[color:var(--learner-surface-card)] px-4 py-3.5 sm:px-6">
          <div className="flex w-full flex-wrap items-center justify-between gap-2.5 sm:w-auto sm:justify-start sm:gap-3">
            <div className="week-controls inline-flex w-full items-center justify-between gap-0.5 rounded-full border border-border bg-muted/50 p-0.5 sm:w-auto sm:justify-start">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="rounded-full"
                onClick={() => moveWeek(shiftDay(start, -7))}
                aria-label="Tuần trước"
              >
                <IconChevronLeft stroke={1.75} aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="rounded-full px-3 text-xs font-semibold disabled:text-muted-foreground disabled:opacity-100"
                onClick={() => moveWeek(currentWeekStart)}
                disabled={isCurrentWeek}
              >
                Tuần này
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="rounded-full"
                onClick={() => moveWeek(shiftDay(start, 7))}
                aria-label="Tuần sau"
              >
                <IconChevronRight stroke={1.75} aria-hidden="true" />
              </Button>
            </div>

            <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-start">
              <CardTitle className="text-base font-semibold tracking-tight text-foreground tabular-nums sm:text-lg">
                {weekHeading}
              </CardTitle>
              {result.state === 'ready' && activeWeekCount > 0 && (
                <Badge variant="secondary" className="tabular-nums">
                  {activeWeekCount} buổi
                  {model.counts.studyMinutes > 0
                    ? ' · ' + formatStudyDuration(model.counts.studyMinutes)
                    : ''}
                </Badge>
              )}
            </div>
          </div>

          <CardAction className="w-full sm:w-auto">
            <ToggleGroup
              type="single"
              value={viewMode}
              onValueChange={(next) => {
                if (next === 'grid' || next === 'list') setViewMode(next);
              }}
              aria-label="Chế độ xem lịch học"
              className="w-full gap-0.5 rounded-full border border-border/70 bg-muted p-0.5 sm:w-auto"
            >
              <ToggleGroupItem
                value="grid"
                className="flex-1 gap-1.5 whitespace-nowrap border-transparent bg-transparent px-2 sm:flex-initial sm:px-3 [&_svg]:size-4 data-[state=on]:border-border/80 data-[state=on]:bg-card data-[state=on]:text-primary"
              >
                <IconCalendarWeek stroke={1.75} aria-hidden="true" />
                <span>Thời khóa biểu</span>
              </ToggleGroupItem>
              <ToggleGroupItem
                value="list"
                className="flex-1 gap-1.5 whitespace-nowrap border-transparent bg-transparent px-2 sm:flex-initial sm:px-3 [&_svg]:size-4 data-[state=on]:border-border/80 data-[state=on]:bg-card data-[state=on]:text-primary"
              >
                <IconList stroke={1.75} aria-hidden="true" />
                <span>Danh sách</span>
              </ToggleGroupItem>
            </ToggleGroup>
          </CardAction>
        </CardHeader>

        <CardContent className="p-0">
          {result.state === 'loading' ? (
            <TimetableSkeleton
              days={model.days}
              isWide={isWide}
              timezoneOffset={shortOffsetLabel(viewerTimezone)}
            />
          ) : result.state === 'error' ? (
            <div className="p-5 sm:p-6">
              <LoadState message={result.message} retry={reload} />
            </div>
          ) : viewMode === 'list' ? (
            <ScheduleAgendaList
              model={model}
              nowMs={nowMs}
              weekParam={weekParam}
              teacherNames={result.data.teacherNames}
              enrollment={enrollment}
              isCurrentWeek={isCurrentWeek}
              onJumpCurrentWeek={() => moveWeek(currentWeekStart)}
            />
          ) : isWide ? (
            <DesktopTimetableMatrix
              model={model}
              nowMs={nowMs}
              weekHeading={weekHeading}
              weekParam={weekParam}
              currentPeriod={currentPeriod}
              teacherNames={result.data.teacherNames}
              enrollment={enrollment}
              isCurrentWeek={isCurrentWeek}
              viewerTimezone={viewerTimezone}
              onJumpCurrentWeek={() => moveWeek(currentWeekStart)}
            />
          ) : (
            <MobileWeekStripTimetable
              model={model}
              nowMs={nowMs}
              weekParam={weekParam}
              teacherNames={result.data.teacherNames}
              enrollment={enrollment}
              selectedDay={selectedDay}
              onSelectDay={setSelectedDay}
              isCurrentWeek={isCurrentWeek}
              onJumpCurrentWeek={() => moveWeek(currentWeekStart)}
            />
          )}
        </CardContent>

        <CardFooter className="justify-between gap-3 bg-muted/25 px-4 py-2.5 text-xs text-muted-foreground sm:px-6">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <span className="size-2 rounded-full bg-primary" aria-hidden="true" />
              <span className="tabular-nums">
                {result.state === 'ready' ? `Đã đặt (${model.counts.scheduled})` : 'Đã đặt'}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <span className="size-2 rounded-full bg-status-success-fg" aria-hidden="true" />
              <span className="tabular-nums">
                {result.state === 'ready'
                  ? `Đã hoàn thành (${model.counts.completed})`
                  : 'Đã hoàn thành'}
              </span>
            </span>
            {result.state === 'ready' && model.counts.no_show > 0 && (
              <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                <span className="size-2 rounded-full bg-status-warning-fg" aria-hidden="true" />
                <span className="tabular-nums">Vắng mặt ({model.counts.no_show})</span>
              </span>
            )}
            {result.state === 'ready' && model.counts.cancelled > 0 && (
              <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
                <span className="size-2 rounded-full bg-muted-foreground/60" aria-hidden="true" />
                <span className="tabular-nums">Đã hủy ({model.counts.cancelled})</span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <span className="tabular-nums">{timezoneDisplayLabel(viewerTimezone)}</span>
            <Separator orientation="vertical" className="hidden h-3.5 sm:block" />
            <Link
              to={buildWithEnrollment('/student/lich-su-hoc', enrollment)}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg px-1 font-medium text-foreground underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span>Lịch sử buổi học</span>
              <IconArrowRight size={14} stroke={1.75} aria-hidden="true" />
            </Link>
          </div>
        </CardFooter>
      </Card>

      <StudentCalendarFeedCard enrollmentId={enrollment.id} />
    </div>
  );
}
