import { useCallback, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  IconAlertCircle,
  IconCalendar,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconDownload,
  IconPlus,
  IconRepeat,
} from '@tabler/icons-react';
import { Link, useSearchParams } from 'react-router';
import {
  collectPages,
  isSessionLogoutInProgress,
  listPath,
  mapConcurrent,
  readStudentProfile,
  request,
  useAction,
  useLoad,
} from './api';
import type { Enrollment, Input, Lesson, Output, User } from './api';
import type { Availability } from './availability-data';
import { AvailabilityBatchModal } from './availability-batch-modal';
import { AvailabilityForm } from './availability-form';
import { downloadTeacherScheduleIcs } from './calendar-export';
import { errorCode, errorMessage } from './copy';
import {
  dateKey,
  fullDay,
  getUserTimezone,
  isValidTimezone,
  midnight,
  shiftDay,
  shortDay,
  timeLabel,
  timeRange,
  timezoneDisplayLabel,
  VIETNAM_TIMEZONE,
  weekStart,
} from './dates';
import { countActiveLessons } from './learner-schedule-utils';
import { CompletionForm } from './lesson-completion';
import { MeetingForm } from './lesson-meeting';
import { RescheduleModal } from './lesson-reschedule';
import { ReassessmentReminder } from './reassessment';
import { useRealtimeStream } from './realtime';
import { formatSummaryHours } from './teacher-monthly-summary';
import {
  availabilitiesForDays,
  avatarTone,
  buildScheduleSearch,
  classifyLessonStatus,
  computeInitialTimelineScrollHour,
  computePeriodJumpScrollLeft,
  computeScheduleCoverage,
  computeTimelineScrollLeft,
  computeTimelineWindow,
  countLessonsByTimelinePeriod,
  dayAvailabilitiesForKey,
  formatBlockTime,
  formatHourTick,
  formatHoursTotal,
  groupCoursesFromEnrollments,
  parseScheduleParams,
  resolveActiveTimelinePeriod,
  resolveStudentName,
  studentInitials,
  TIMELINE_PERIOD_JUMPS,
  timelineStatusLabels,
  vietnamMinutesOfDay,
  weekDays,
} from './teacher-schedule-data';
import type {
  ScheduleStatusFilter,
  ScheduleUrlState,
  TimelinePeriodJumpId,
} from './teacher-schedule-data';
import { LessonDetailPopover } from './teacher-schedule-popover';
import { ScheduleTrackCanvas } from './teacher-schedule-track';
import { useTeacherWorkspace } from './teacher-shell';
import { Empty, Field, Heading, LessonRow, LoadState, Modal, Notice, TextLink } from './ui';

const shortWeekdayLabels = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] as const;

function formatShortWeekdayInTimezone(date: Date, tz: string): string {
  const safeTz = isValidTimezone(tz) ? tz : VIETNAM_TIMEZONE;
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: safeTz,
    weekday: 'short',
  }).format(date);
}

const HOUR_COLUMN_WIDTH_PX = 95;
const MAX_TIMELINE_TRACK_WIDTH_PX = 1332;

export function TeachingSchedule({ user }: { user: User }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [nowMs, setNowMs] = useState(Date.now);
  const todayKey = dateKey(new Date(nowMs));

  const urlState = useMemo(
    () => parseScheduleParams(searchParams, todayKey),
    [searchParams, todayKey],
  );
  const { focusDay, viewMode, groupBy, courseFilter, statusFilter } = urlState;

  const [selectedLessonId, setSelectedLessonId] = useState<string | null>(null);
  const [availabilityDraft, setAvailabilityDraft] = useState<{
    initial?: Availability | undefined;
    prefill?: { starts_at: string; ends_at: string } | undefined;
  } | null>(null);
  const [editingMeeting, setEditingMeeting] = useState<Lesson | null>(null);
  const [completingLesson, setCompletingLesson] = useState<Lesson | null>(null);
  const [reschedulingLesson, setReschedulingLesson] = useState<Lesson | null>(null);
  const [cancellingLesson, setCancellingLesson] = useState<Lesson | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const cancelAction = useAction();
  const [batchOpen, setBatchOpen] = useState(false);
  const bulkAction = useAction();
  const [bulkMissingDefaultUrl, setBulkMissingDefaultUrl] = useState(false);
  const icsAction = useAction();
  const subAction = useAction();
  const [notice, setNotice] = useState('');

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const suppressTrackClickRef = useRef(false);
  const suppressCleanupRef = useRef<(() => void) | null>(null);
  const [activePeriod, setActivePeriod] = useState<TimelinePeriodJumpId>('morning');
  const userScrolledScopeRef = useRef(false);
  const lastScopeKeyRef = useRef('');
  const lastAutoScrollKeyRef = useRef('');
  const programmaticScrollRef = useRef<{
    targetLeft: number;
    period: TimelinePeriodJumpId;
    expiresAt: number;
  } | null>(null);

  useEffect(() => () => suppressCleanupRef.current?.(), []);

  const workspace = useTeacherWorkspace();
  const start = weekStart(focusDay);

  const updateUrlState = useCallback(
    (patch: Partial<ScheduleUrlState>) => {
      setSelectedLessonId(null);
      const merged: ScheduleUrlState = {
        focusDay: patch.focusDay ?? focusDay,
        viewMode: patch.viewMode ?? viewMode,
        groupBy: patch.groupBy ?? groupBy,
        courseFilter: patch.courseFilter ?? courseFilter,
        statusFilter: patch.statusFilter ?? statusFilter,
      };
      setSearchParams(buildScheduleSearch(merged, todayKey), { replace: true });
    },
    [courseFilter, focusDay, groupBy, setSearchParams, statusFilter, todayKey, viewMode],
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const realtimeReloadTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (realtimeReloadTimerRef.current !== null) {
        window.clearTimeout(realtimeReloadTimerRef.current);
      }
    },
    [],
  );

  const { result, reload } = useLoad(
    user.id + ':' + start + ':' + (workspace.inShell ? 'shell' : 'solo'),
    async (signal) => {
      const [lessons, fallbackEnrollments] = await Promise.all([
        collectPages<Lesson>(
          '/lessons',
          { teacher_id: user.id, from: midnight(start), to: midnight(shiftDay(start, 7)) },
          signal,
        ),
        workspace.inShell
          ? Promise.resolve<Enrollment[] | null>(null)
          : collectPages<Enrollment>('/enrollments', { role: 'teacher' }, signal),
      ]);

      let lessonNames = new Map<string, string>();
      if (!workspace.inShell) {
        const studentIds = [
          ...new Set([
            ...lessons.map((item) => item.student_id),
            ...(fallbackEnrollments ?? []).map((item) => item.student_id),
          ]),
        ];
        const entries = await mapConcurrent(studentIds, 4, async (id) => {
          try {
            const student = await readStudentProfile(id, signal);
            return [id, student.display_name] as const;
          } catch {
            return [id, 'Học viên'] as const;
          }
        });
        lessonNames = new Map(entries);
      }

      return {
        items: lessons.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)),
        fallbackEnrollments,
        lessonNames,
      };
    },
    { retainOnReload: true },
  );

  const availabilitiesLoad = useLoad(
    'teacher-schedule:avail:' + user.id + ':' + start,
    (signal) =>
      collectPages<Availability>(
        '/teacher-availabilities',
        { teacher_id: user.id, from: midnight(start), to: midnight(shiftDay(start, 7)) },
        signal,
      ),
    { retainOnReload: true },
  );
  const availabilities = useMemo(
    () => (availabilitiesLoad.result.state === 'ready' ? availabilitiesLoad.result.data : []),
    [availabilitiesLoad.result],
  );
  const availabilitiesError =
    availabilitiesLoad.result.state === 'error' ? availabilitiesLoad.result.message : '';

  const handleScheduleNotification = useEffectEvent((payload: Record<string, unknown>) => {
    if (isSessionLogoutInProgress()) return;
    const entityType = typeof payload.entity_type === 'string' ? payload.entity_type : '';
    const hasLessonId = typeof payload.lesson_id === 'string' && payload.lesson_id.length > 0;
    if (entityType !== 'lesson' && !hasLessonId) return;
    if (realtimeReloadTimerRef.current !== null) {
      window.clearTimeout(realtimeReloadTimerRef.current);
    }
    realtimeReloadTimerRef.current = window.setTimeout(() => {
      realtimeReloadTimerRef.current = null;
      if (isSessionLogoutInProgress()) return;
      reload();
      availabilitiesLoad.reload();
    }, 200);
  });

  useRealtimeStream(
    {
      'notification.created': handleScheduleNotification,
    },
    { enabled: Boolean(user.id), userId: user.id },
  );

  const currentVnMonth = todayKey.slice(0, 7);
  const summaryLoad = useLoad(
    'teacher-schedule:summary:' + user.id + ':' + currentVnMonth,
    (signal) =>
      request<Output<'/api/v1/teacher/teaching-summary'>>(
        '/teacher/teaching-summary?' + new URLSearchParams({ month: currentVnMonth }),
        { signal },
      ),
    { retainOnReload: true },
  );
  const monthSummary = summaryLoad.result.state === 'ready' ? summaryLoad.result.data : null;

  type OpenSubstituteItem = Output<'/api/v1/substitute-requests'>['items'][number];
  const substitutesLoad = useLoad(
    'teacher-schedule:open-substitutes:' + user.id,
    async (signal) => {
      try {
        const page = await request<Output<'/api/v1/substitute-requests'>>(
          listPath('/substitute-requests', { status: 'open', limit: '20' }),
          { signal },
        );
        return page.items.filter((item) => item.requested_by_teacher_id !== user.id);
      } catch {
        return [] as OpenSubstituteItem[];
      }
    },
    { retainOnReload: true },
  );
  const openSubstitutes =
    substitutesLoad.result.state === 'ready' ? substitutesLoad.result.data : [];

  const scheduleData = result.state === 'ready' ? result.data : undefined;

  const missingStudentIds = useMemo(() => {
    if (!workspace.inShell || workspace.loading || !scheduleData) return [];
    const ids = new Set<string>();
    for (const lesson of scheduleData.items) {
      if (!workspace.studentNames.has(lesson.student_id)) {
        ids.add(lesson.student_id);
      }
    }
    return [...ids].sort();
  }, [workspace.inShell, workspace.loading, workspace.studentNames, scheduleData]);

  const missingNamesLoad = useLoad(
    missingStudentIds.length > 0
      ? 'teacher-schedule:missing:' + missingStudentIds.join(',')
      : 'teacher-schedule:missing:none',
    async (signal) => {
      if (missingStudentIds.length === 0) return new Map<string, string>();
      const entries = await mapConcurrent(missingStudentIds, 4, async (id) => {
        try {
          const student = await readStudentProfile(id, signal);
          return [id, student.display_name] as const;
        } catch {
          return [id, 'Học viên'] as const;
        }
      });
      return new Map(entries);
    },
    { retainOnReload: true },
  );

  const isReady = result.state === 'ready' && !workspace.loading;

  const enrollments = useMemo(
    () => (workspace.inShell ? workspace.enrollments : (scheduleData?.fallbackEnrollments ?? [])),
    [workspace.inShell, workspace.enrollments, scheduleData?.fallbackEnrollments],
  );

  const names = useMemo(() => {
    const merged = new Map<string, string>(workspace.studentNames);
    if (scheduleData) {
      for (const [id, displayName] of scheduleData.lessonNames) {
        if (!merged.has(id) || displayName !== 'Học viên') {
          merged.set(id, displayName);
        }
      }
    }
    if (missingNamesLoad.result.state === 'ready') {
      for (const [id, displayName] of missingNamesLoad.result.data) {
        if (!merged.has(id) || displayName !== 'Học viên') {
          merged.set(id, displayName);
        }
      }
    }
    return merged;
  }, [workspace.studentNames, scheduleData, missingNamesLoad.result]);

  const enrollmentById = useMemo(
    () => new Map(enrollments.map((row) => [row.id, row])),
    [enrollments],
  );

  const lessonCourseTitle = useCallback(
    (lesson: Lesson) =>
      lesson.course_title_snapshot?.trim() ||
      enrollmentById.get(lesson.enrollment_id)?.course_title_snapshot?.trim() ||
      '',
    [enrollmentById],
  );

  const profileIds = useMemo(() => new Set(enrollments.map((row) => row.id)), [enrollments]);

  const courses = useMemo(() => groupCoursesFromEnrollments(enrollments), [enrollments]);

  const courseOptions = useMemo(() => {
    const byTitle = new Map(courses.map((c) => [c.courseTitle, { ...c }]));
    const nonMentoredEnrollmentsByCourse = new Map<string, Set<string>>();
    for (const lesson of scheduleData?.items ?? []) {
      const title = lessonCourseTitle(lesson);
      if (!title || byTitle.has(title)) continue;
      let ids = nonMentoredEnrollmentsByCourse.get(title);
      if (!ids) {
        ids = new Set();
        nonMentoredEnrollmentsByCourse.set(title, ids);
      }
      ids.add(lesson.enrollment_id);
    }
    const extraCourses = [...nonMentoredEnrollmentsByCourse.entries()]
      .map(([courseTitle, ids]) => ({
        courseTitle,
        count: ids.size,
        firstEnrollmentId: '',
      }))
      .sort((a, b) => b.count - a.count || a.courseTitle.localeCompare(b.courseTitle, 'vi'));
    const combined = [...courses, ...extraCourses];
    if (!courseFilter || combined.some((c) => c.courseTitle === courseFilter)) return combined;
    return [{ courseTitle: courseFilter, count: 0, firstEnrollmentId: '' }, ...combined];
  }, [courses, courseFilter, scheduleData?.items, lessonCourseTitle]);

  const visibleLessons = useMemo(() => {
    if (!scheduleData) return [];
    return scheduleData.items.filter((lesson) => {
      if (viewMode === 'day' && dateKey(lesson.starts_at) !== focusDay) return false;
      if (courseFilter && lessonCourseTitle(lesson) !== courseFilter) return false;
      if (statusFilter) {
        const classified = classifyLessonStatus(lesson, nowMs);
        if (statusFilter === 'scheduled') {
          if (classified !== 'scheduled' && classified !== 'in_progress') return false;
        } else if (classified !== statusFilter) {
          return false;
        }
      }
      return true;
    });
  }, [scheduleData, viewMode, focusDay, courseFilter, statusFilter, lessonCourseTitle, nowMs]);

  const selectedLesson = useMemo(
    () =>
      selectedLessonId ? visibleLessons.find((item) => item.id === selectedLessonId) : undefined,
    [selectedLessonId, visibleLessons],
  );

  useEffect(() => {
    if (selectedLessonId && !selectedLesson) setSelectedLessonId(null);
  }, [selectedLessonId, selectedLesson]);

  const uniqueStudentsCount = useMemo(
    () => new Set(visibleLessons.map((lesson) => lesson.student_id)).size,
    [visibleLessons],
  );

  const coverageStats = useMemo(
    () => computeScheduleCoverage(visibleLessons, nowMs),
    [visibleLessons, nowMs],
  );

  const timelineDays = useMemo(
    () => (viewMode === 'week' ? weekDays(start) : [focusDay]),
    [viewMode, start, focusDay],
  );

  const scopedAvailabilities = useMemo(
    () => availabilitiesForDays(availabilities, timelineDays),
    [availabilities, timelineDays],
  );

  const focusDayAvailabilities = useMemo(
    () => dayAvailabilitiesForKey(availabilities, focusDay),
    [availabilities, focusDay],
  );

  const timelineWindow = useMemo(
    () => computeTimelineWindow(visibleLessons, scopedAvailabilities),
    [visibleLessons, scopedAvailabilities],
  );

  const studentRows = useMemo(() => {
    const byStudent = new Map<
      string,
      { studentId: string; name: string; courseTitle: string; lessons: Lesson[] }
    >();
    for (const lesson of visibleLessons) {
      const existing = byStudent.get(lesson.student_id);
      if (existing) {
        existing.lessons.push(lesson);
      } else {
        byStudent.set(lesson.student_id, {
          studentId: lesson.student_id,
          name: resolveStudentName(
            lesson.student_id,
            names,
            enrollmentById.get(lesson.enrollment_id)?.student_display_name,
          ),
          courseTitle: lessonCourseTitle(lesson) || 'Lịch học 1–1',
          lessons: [lesson],
        });
      }
    }
    if (byStudent.size === 0) {
      for (const enrollment of enrollments) {
        if (enrollment.status === 'closed') continue;
        if (courseFilter && enrollment.course_title_snapshot !== courseFilter) continue;
        if (!byStudent.has(enrollment.student_id)) {
          byStudent.set(enrollment.student_id, {
            studentId: enrollment.student_id,
            name: resolveStudentName(enrollment.student_id, names, enrollment.student_display_name),
            courseTitle: enrollment.course_title_snapshot,
            lessons: [],
          });
        }
      }
    }
    return [...byStudent.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [visibleLessons, enrollmentById, names, enrollments, courseFilter]);

  const nowMin = vietnamMinutesOfDay(new Date(nowMs).toISOString());
  const showNowMarker =
    timelineDays.includes(todayKey) &&
    nowMin >= timelineWindow.startHour * 60 &&
    nowMin <= timelineWindow.endHour * 60;
  const nowLeftPct = showNowMarker
    ? ((nowMin - timelineWindow.startHour * 60) /
        ((timelineWindow.endHour - timelineWindow.startHour) * 60)) *
      100
    : 0;

  function stepDate(direction: -1 | 1) {
    updateUrlState({
      focusDay: shiftDay(focusDay, direction * (viewMode === 'week' ? 7 : 1)),
    });
  }

  const handleSelectLesson = useCallback((lesson: Lesson, button: HTMLButtonElement) => {
    triggerRef.current = button;
    setSelectedLessonId((current) => (current === lesson.id ? null : lesson.id));
  }, []);

  const retryLoad = useCallback(() => {
    reload();
    availabilitiesLoad.reload();
    if (workspace.failed) workspace.reloadEnrollments();
  }, [reload, availabilitiesLoad, workspace]);

  const handleClosePopover = useCallback((restoreFocus = false, fromOutsidePointer = false) => {
    if (fromOutsidePointer) {
      suppressCleanupRef.current?.();
      suppressTrackClickRef.current = true;
      let timerId: number | undefined;
      const cleanup = () => {
        window.removeEventListener('pointerup', onPointerEnd, true);
        window.removeEventListener('pointercancel', onPointerCancel, true);
        if (timerId !== undefined) window.clearTimeout(timerId);
        if (suppressCleanupRef.current === cleanup) suppressCleanupRef.current = null;
      };
      const onPointerEnd = () => {
        window.removeEventListener('pointerup', onPointerEnd, true);
        window.removeEventListener('pointercancel', onPointerCancel, true);
        timerId = window.setTimeout(() => {
          suppressTrackClickRef.current = false;
          cleanup();
        }, 0);
      };
      const onPointerCancel = () => {
        suppressTrackClickRef.current = false;
        cleanup();
      };
      window.addEventListener('pointerup', onPointerEnd, true);
      window.addEventListener('pointercancel', onPointerCancel, true);
      suppressCleanupRef.current = cleanup;
    }
    setSelectedLessonId(null);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  }, []);

  const handleOpenAddSlot = useCallback((prefill: { starts_at: string; ends_at: string }) => {
    if (suppressTrackClickRef.current) {
      suppressTrackClickRef.current = false;
      suppressCleanupRef.current?.();
      return;
    }
    setSelectedLessonId(null);
    setNotice('');
    setAvailabilityDraft({ prefill });
  }, []);

  const handleSelectAvailability = useCallback(
    (availabilityId: string) => {
      if (suppressTrackClickRef.current) {
        suppressTrackClickRef.current = false;
        suppressCleanupRef.current?.();
        return;
      }
      const match = availabilities.find((row) => row.id === availabilityId);
      if (!match) return;
      setSelectedLessonId(null);
      setNotice('');
      setAvailabilityDraft({ initial: match });
    },
    [availabilities],
  );

  const viewerTimezone = getUserTimezone();
  const activeVisibleCount = countActiveLessons(visibleLessons);

  const subtitle =
    viewMode === 'week'
      ? `Tuần ${shortDay(start)} – ${shortDay(shiftDay(start, 6))} · ${activeVisibleCount} buổi dạy · ${uniqueStudentsCount} học viên · ${formatHoursTotal(visibleLessons)}`
      : `${fullDay(focusDay)} · ${activeVisibleCount} buổi dạy · ${uniqueStudentsCount} học viên`;

  const boardContextLabel =
    viewMode === 'week'
      ? `TUẦN ${shortDay(start)} – ${shortDay(shiftDay(start, 6))} · ${
          groupBy === 'day' ? 'THEO NGÀY' : 'THEO HỌC VIÊN'
        }`
      : `${formatShortWeekdayInTimezone(new Date(midnight(focusDay)), viewerTimezone).toUpperCase()}, ${shortDay(
          focusDay,
        )} · ${groupBy === 'student' ? 'THEO HỌC VIÊN' : 'THEO NGÀY'}`;

  const hoursCount = timelineWindow.endHour - timelineWindow.startHour;
  const trackMinWidth = Math.min(
    MAX_TIMELINE_TRACK_WIDTH_PX,
    Math.max(920, hoursCount * HOUR_COLUMN_WIDTH_PX),
  );
  const isHorizontalTimeline = !(viewMode === 'week' && groupBy === 'student');
  const periodCounts = useMemo(
    () => countLessonsByTimelinePeriod(visibleLessons),
    [visibleLessons],
  );
  const scopeAnchor = viewMode === 'day' ? focusDay : start;
  const timelineScopeKey = `${scopeAnchor}:${viewMode}:${groupBy}:${courseFilter}:${statusFilter}`;
  const timelineContentKey = `${timelineScopeKey}:${visibleLessons.length > 0 ? 'L' : '0'}:${scopedAvailabilities.length > 0 ? 'A' : '0'}:${timelineWindow.startHour}-${timelineWindow.endHour}`;
  const latestNowRef = useRef({ nowMs, nowMin, todayKey });
  latestNowRef.current = { nowMs, nowMin, todayKey };

  useEffect(() => {
    if (lastScopeKeyRef.current !== timelineScopeKey) {
      lastScopeKeyRef.current = timelineScopeKey;
      userScrolledScopeRef.current = false;
      lastAutoScrollKeyRef.current = '';
      programmaticScrollRef.current = null;
    }
    if (!isReady || !isHorizontalTimeline) return;
    if (userScrolledScopeRef.current || lastAutoScrollKeyRef.current === timelineContentKey) return;
    const container = scrollContainerRef.current;
    if (!container) return;

    const rafId = window.requestAnimationFrame(() => {
      if (userScrolledScopeRef.current) return;
      const stickyEl = container.querySelector<HTMLElement>('.schedule-sticky-col');
      const stickyWidth = stickyEl?.offsetWidth ?? 188;
      const viewportWidth = Math.max(240, container.clientWidth - stickyWidth);
      const actualTrackWidth = Math.max(trackMinWidth, container.scrollWidth - stickyWidth);
      const visibleHours = Math.max(
        2,
        (viewportWidth / Math.max(1, actualTrackWidth)) * Math.max(1, hoursCount),
      );
      const { nowMs: currentMs, nowMin: currentMin, todayKey: currentToday } = latestNowRef.current;
      const targetHour = computeInitialTimelineScrollHour({
        timelineWindow,
        lessons: visibleLessons,
        availabilities: scopedAvailabilities,
        includesToday: timelineDays.includes(currentToday),
        todayKey: currentToday,
        nowMs: currentMs,
        nowMin: currentMin,
        visibleHours,
      });
      const left = computeTimelineScrollLeft(
        targetHour,
        timelineWindow,
        actualTrackWidth,
        viewportWidth,
      );
      container.scrollLeft = left;
      lastAutoScrollKeyRef.current = timelineContentKey;
      setActivePeriod(
        resolveActiveTimelinePeriod(left, actualTrackWidth, viewportWidth, timelineWindow),
      );
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [
    isReady,
    isHorizontalTimeline,
    timelineScopeKey,
    timelineContentKey,
    trackMinWidth,
    hoursCount,
    timelineWindow,
    visibleLessons,
    scopedAvailabilities,
    timelineDays,
  ]);

  const handleTimelineScroll = useCallback(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const pendingJump = programmaticScrollRef.current;
    if (pendingJump) {
      if (Math.abs(container.scrollLeft - pendingJump.targetLeft) <= 2) {
        programmaticScrollRef.current = null;
        setActivePeriod(pendingJump.period);
        return;
      }
      if (Date.now() < pendingJump.expiresAt) {
        return;
      }
      programmaticScrollRef.current = null;
    }
    const stickyEl = container.querySelector<HTMLElement>('.schedule-sticky-col');
    const stickyWidth = stickyEl?.offsetWidth ?? 188;
    const viewportWidth = Math.max(240, container.clientWidth - stickyWidth);
    const actualTrackWidth = Math.max(trackMinWidth, container.scrollWidth - stickyWidth);
    setActivePeriod(
      resolveActiveTimelinePeriod(
        container.scrollLeft,
        actualTrackWidth,
        viewportWidth,
        timelineWindow,
      ),
    );
  }, [trackMinWidth, timelineWindow]);

  const handleJumpToPeriod = useCallback(
    (jump: (typeof TIMELINE_PERIOD_JUMPS)[number]) => {
      const container = scrollContainerRef.current;
      if (!container) return;
      userScrolledScopeRef.current = true;
      setActivePeriod(jump.id);
      const stickyEl = container.querySelector<HTMLElement>('.schedule-sticky-col');
      const stickyWidth = stickyEl?.offsetWidth ?? 188;
      const viewportWidth = Math.max(240, container.clientWidth - stickyWidth);
      const actualTrackWidth = Math.max(trackMinWidth, container.scrollWidth - stickyWidth);
      const left = computePeriodJumpScrollLeft(
        jump.id,
        timelineWindow,
        actualTrackWidth,
        viewportWidth,
      );
      const reduced =
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      programmaticScrollRef.current = {
        targetLeft: left,
        period: jump.id,
        expiresAt: Date.now() + (reduced ? 120 : 750),
      };
      if (typeof container.scrollTo === 'function') {
        container.scrollTo({ left, behavior: reduced ? 'auto' : 'smooth' });
      } else {
        container.scrollLeft = left;
      }
    },
    [trackMinWidth, timelineWindow],
  );

  const availCountLabel = availabilitiesError
    ? 'Chưa tải được giờ rảnh'
    : viewMode === 'day'
      ? `${focusDayAvailabilities.length} khung giờ rảnh trong ngày`
      : `${availabilities.length} khung giờ rảnh trong tuần`;

  const coverageRow = (
    <div className="schedule-coverage-bar">
      <div
        className={
          'schedule-sticky-col schedule-coverage-badge' +
          (coverageStats.needsAttentionCount > 0 ? ' is-warning' : '')
        }
      >
        <span className="schedule-coverage-icon" aria-hidden="true">
          {coverageStats.needsAttentionCount > 0 ? (
            <IconAlertCircle size={17} />
          ) : (
            <IconCheck size={17} />
          )}
        </span>
        <div>
          <strong>{coverageStats.needsAttentionCount > 0 ? 'Cần kiểm tra' : 'Sẵn sàng dạy'}</strong>
          <span>
            {coverageStats.scheduledCount > 0
              ? `${coverageStats.readyCount}/${coverageStats.scheduledCount} buổi sẵn sàng`
              : `${visibleLessons.length} buổi trong khung xem`}
          </span>
        </div>
      </div>

      <div className="schedule-coverage-track">
        <div className="schedule-coverage-callout">
          {coverageStats.needsAttentionCount > 0 ? (
            <>
              <span>
                {[
                  coverageStats.missingLinkCount > 0
                    ? `${coverageStats.missingLinkCount} buổi sắp tới chưa có liên kết phòng học`
                    : '',
                  coverageStats.overdueCount > 0
                    ? `${coverageStats.overdueCount} buổi đã qua giờ chờ xác nhận kết thúc`
                    : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}{' '}
                · Nhấn vào buổi trên lịch để kiểm tra.
              </span>
              {coverageStats.missingLinkCount > 0 && (
                <button
                  type="button"
                  className="button secondary schedule-bulk-link-btn"
                  disabled={bulkAction.busy}
                  onClick={() => {
                    setNotice('');
                    setBulkMissingDefaultUrl(false);
                    void bulkAction.run(
                      async () => {
                        const res = await bulkAction.send<
                          Output<'/api/v1/lessons/bulk-meeting-link', 'post', 200>
                        >(
                          '/lessons/bulk-meeting-link',
                          { method: 'POST', body: { only_missing: true } },
                          true,
                        );
                        setNotice(`Đã gán link phòng học cho ${res.updated_count} buổi.`);
                        reload();
                      },
                      (error) => {
                        if (errorCode(error) === 'DEFAULT_MEETING_URL_NOT_SET') {
                          setBulkMissingDefaultUrl(true);
                          return '';
                        }
                        return errorMessage(error);
                      },
                    );
                  }}
                >
                  {bulkAction.busy
                    ? 'Đang gán…'
                    : `Gán link mặc định (${coverageStats.missingLinkCount})`}
                </button>
              )}
            </>
          ) : (
            <span>
              <IconCheck size={14} aria-hidden="true" />{' '}
              {coverageStats.scheduledCount > 0
                ? `Tất cả buổi sắp tới đã có liên kết phòng học · ${availCountLabel}`
                : `Hiện có ${availCountLabel} · Nhấn vùng trống hoặc Thêm giờ rảnh để mở thêm ca`}
            </span>
          )}
        </div>
      </div>
    </div>
  );

  return (
    <div className="teacher-schedule-page">
      <Heading
        title="Lịch dạy"
        description={`${subtitle} · ${timezoneDisplayLabel(getUserTimezone())}`}
      />

      {notice && <Notice>{notice}</Notice>}
      {bulkMissingDefaultUrl && (
        <Notice error>
          Bạn chưa cài liên kết phòng học mặc định.{' '}
          <Link className="text-link" to="/teacher/thong-tin">
            Cài link mặc định ngay
          </Link>
        </Notice>
      )}
      {bulkAction.error && <Notice error>{bulkAction.error}</Notice>}
      {icsAction.error && <Notice error>{icsAction.error}</Notice>}
      {subAction.error && <Notice error>{subAction.error}</Notice>}

      {openSubstitutes.length > 0 && (
        <section className="panel section-gap" aria-label="Buổi học đang cần giáo viên dạy thay">
          <div className="panel-heading">
            <div>
              <h2>Buổi học cần dạy thay ({openSubstitutes.length})</h2>
              <p className="muted">
                Nhận dạy thay sẽ chuyển yêu cầu sang bước chờ Admin xác nhận phân công.
              </p>
            </div>
          </div>
          {openSubstitutes.map((item) => (
            <article key={item.id} className="availability-row">
              <dl>
                <div>
                  <dt>Học viên &amp; Khóa học</dt>
                  <dd>
                    {item.student_display_name} · {item.course_title_snapshot}
                  </dd>
                </div>
                <div>
                  <dt>Thời gian</dt>
                  <dd>
                    {fullDay(item.lesson_starts_at)} (
                    {timeRange(item.lesson_starts_at, item.lesson_ends_at)})
                  </dd>
                </div>
                <div>
                  <dt>Giáo viên nhờ</dt>
                  <dd>
                    {item.requested_by_teacher_name} — {item.reason}
                  </dd>
                </div>
              </dl>
              <div className="availability-actions">
                <button
                  id={`claim-substitute-${item.id}`}
                  type="button"
                  className="button primary"
                  disabled={subAction.busy}
                  onClick={() => {
                    setNotice('');
                    void subAction.run(async () => {
                      await subAction.send(
                        '/substitute-requests/' + encodeURIComponent(item.id) + '/claim',
                        { method: 'POST', body: { version: item.version } },
                        true,
                      );
                      setNotice(
                        `Đã nhận dạy thay buổi ${fullDay(item.lesson_starts_at)} (${timeRange(item.lesson_starts_at, item.lesson_ends_at)}). Đang chờ Admin duyệt.`,
                      );
                      substitutesLoad.reload();
                    });
                  }}
                >
                  {subAction.busy ? 'Đang gửi…' : 'Nhận dạy thay'}
                </button>
              </div>
            </article>
          ))}
        </section>
      )}

      {isReady && availabilitiesError && (
        <div className="load-state">
          <Notice error>Không thể tải khung giờ rảnh: {availabilitiesError}</Notice>
          <button
            type="button"
            className="button secondary"
            onClick={() => availabilitiesLoad.reload()}
          >
            Thử lại giờ rảnh
          </button>
        </div>
      )}

      <div className="schedule-toolbar" role="region" aria-label="Điều khiển lịch dạy">
        <div className="schedule-toolbar-group">
          <div className="schedule-stepper">
            <button
              type="button"
              className="schedule-step-btn"
              onClick={() => stepDate(-1)}
              aria-label={viewMode === 'week' ? 'Tuần trước' : 'Ngày trước'}
            >
              <IconChevronLeft size={16} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="schedule-today-btn"
              onClick={() => updateUrlState({ focusDay: todayKey })}
            >
              Hôm nay
            </button>
            <button
              type="button"
              className="schedule-step-btn"
              onClick={() => stepDate(1)}
              aria-label={viewMode === 'week' ? 'Tuần sau' : 'Ngày sau'}
            >
              <IconChevronRight size={16} aria-hidden="true" />
            </button>
          </div>

          <div className="schedule-segmented" role="group" aria-label="Chế độ xem">
            <button
              type="button"
              aria-pressed={viewMode === 'day'}
              onClick={() => updateUrlState({ viewMode: 'day', groupBy: 'student' })}
            >
              Ngày
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'week'}
              onClick={() => updateUrlState({ viewMode: 'week', groupBy: 'day' })}
            >
              Tuần
            </button>
          </div>

          <div className="schedule-segmented" role="group" aria-label="Nhóm hiển thị">
            <button
              type="button"
              aria-pressed={groupBy === 'day'}
              onClick={() => updateUrlState({ groupBy: 'day' })}
            >
              Theo ngày
            </button>
            <button
              type="button"
              aria-pressed={groupBy === 'student'}
              onClick={() => updateUrlState({ groupBy: 'student' })}
            >
              Theo học viên
            </button>
          </div>

          <select
            className="schedule-course-select"
            aria-label="Lọc theo khóa học"
            value={courseFilter}
            onChange={(event) => updateUrlState({ courseFilter: event.target.value })}
          >
            <option value="">Tất cả khóa học</option>
            {courseOptions.map((course) => (
              <option key={course.courseTitle} value={course.courseTitle}>
                {course.count > 0 ? `${course.courseTitle} (${course.count})` : course.courseTitle}
              </option>
            ))}
          </select>

          <select
            className="schedule-course-select"
            aria-label="Lọc theo trạng thái"
            value={statusFilter}
            onChange={(event) =>
              updateUrlState({ statusFilter: event.target.value as ScheduleStatusFilter })
            }
          >
            <option value="">Tất cả trạng thái</option>
            <option value="needs_attention">Cần xử lý</option>
            <option value="scheduled">Đã đặt</option>
            <option value="completed">Hoàn thành</option>
            <option value="cancelled_or_missed">Vắng / Hủy</option>
          </select>
        </div>

        <div className="schedule-toolbar-actions">
          <button
            type="button"
            className="button secondary schedule-toolbar-btn"
            disabled={icsAction.busy}
            onClick={() => {
              setNotice('');
              const exportFrom = viewMode === 'week' ? midnight(start) : midnight(focusDay);
              const exportTo =
                viewMode === 'week'
                  ? midnight(shiftDay(start, 7))
                  : midnight(shiftDay(focusDay, 1));
              void icsAction.run(async () => {
                await downloadTeacherScheduleIcs(exportFrom, exportTo);
                setNotice('Đã tải tệp lịch dạy (.ics).');
              });
            }}
          >
            <IconDownload size={16} aria-hidden="true" />
            <span>{icsAction.busy ? 'Đang xuất…' : 'Xuất .ics'}</span>
          </button>
          <button
            type="button"
            className="button secondary schedule-toolbar-btn"
            onClick={() => {
              setSelectedLessonId(null);
              setNotice('');
              setBatchOpen(true);
            }}
          >
            <IconRepeat size={16} aria-hidden="true" />
            <span>Lặp lại / Sao chép</span>
          </button>
          <button
            type="button"
            className="button primary schedule-add-btn"
            onClick={() => {
              setSelectedLessonId(null);
              setNotice('');
              setAvailabilityDraft({});
            }}
          >
            <IconPlus size={16} aria-hidden="true" />
            <span>Thêm giờ rảnh</span>
          </button>
        </div>
      </div>

      <section className="schedule-board" aria-label="Bảng thời gian lịch dạy">
        <div className="schedule-board-subheader">
          <div className="schedule-board-context">
            <IconCalendar size={15} aria-hidden="true" />
            <span>{boardContextLabel}</span>
            {monthSummary && (
              <Link className="schedule-summary-chip" to="/teacher/chat-luong">
                Tháng này: {monthSummary.completed_lessons} buổi ·{' '}
                {formatSummaryHours(monthSummary.taught_hours)} đã dạy
              </Link>
            )}
          </div>
          {isHorizontalTimeline && isReady && (
            <div className="schedule-period-jumps" role="group" aria-label="Nhảy nhanh khung giờ">
              {TIMELINE_PERIOD_JUMPS.map((jump) => {
                const count = periodCounts[jump.id];
                return (
                  <button
                    key={jump.id}
                    type="button"
                    aria-pressed={activePeriod === jump.id}
                    title={`${jump.label} (${jump.rangeLabel})${count > 0 ? ` · ${count} buổi` : ''}`}
                    onClick={() => handleJumpToPeriod(jump)}
                  >
                    <span>{jump.label}</span>
                    {count > 0 && <span className="schedule-period-count">{count}</span>}
                  </button>
                );
              })}
            </div>
          )}
          <div className="schedule-legend" aria-label="Chú giải trạng thái">
            {(
              [
                'scheduled',
                'in_progress',
                'completed',
                'cancelled_or_missed',
                'needs_attention',
              ] as const
            ).map((status) => (
              <span key={status} className="schedule-legend-item">
                <span className={'schedule-legend-swatch status-' + status} aria-hidden="true" />
                <span>{timelineStatusLabels[status]}</span>
              </span>
            ))}
          </div>
        </div>

        {!isReady ? (
          <div className="schedule-board-state">
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: retryLoad })}
            />
          </div>
        ) : viewMode === 'week' && groupBy === 'student' ? (
          <div ref={scrollContainerRef} className="schedule-grid-scroll">
            <div className="schedule-matrix">
              <div className="schedule-matrix-head">
                <div className="schedule-sticky-col schedule-col-header">
                  HỌC VIÊN · TUẦN {shortDay(start)}
                </div>
                {timelineDays.map((day, idx) => (
                  <div
                    key={day}
                    className={'schedule-matrix-day-head' + (day === todayKey ? ' is-today' : '')}
                  >
                    <strong>{shortWeekdayLabels[idx]}</strong>
                    <span>{shortDay(day)}</span>
                  </div>
                ))}
              </div>

              {coverageRow}

              {studentRows.length === 0 ? (
                <div className="schedule-board-empty">
                  <p>
                    {courseFilter
                      ? `Không có học viên hoặc buổi dạy nào thuộc khóa "${courseFilter}" trong tuần này.`
                      : 'Chưa có học viên hoặc buổi học nào trong tuần này.'}
                  </p>
                  {(courseFilter || statusFilter) && (
                    <button
                      type="button"
                      className="button secondary schedule-empty-clear-btn"
                      onClick={() => updateUrlState({ courseFilter: '', statusFilter: '' })}
                    >
                      {courseFilter && !statusFilter ? 'Xóa bộ lọc khóa học' : 'Xóa bộ lọc'}
                    </button>
                  )}
                </div>
              ) : (
                studentRows.map((row) => (
                  <div key={row.studentId} className="schedule-matrix-row">
                    <div className="schedule-sticky-col schedule-entity-cell">
                      <span
                        className={'teacher-avatar tone-' + avatarTone(row.studentId)}
                        aria-hidden="true"
                      >
                        {studentInitials(row.name)}
                      </span>
                      <div className="schedule-entity-copy">
                        <strong>{row.name}</strong>
                        <span>
                          {row.courseTitle} · {formatHoursTotal(row.lessons)}
                        </span>
                      </div>
                    </div>
                    {timelineDays.map((day) => {
                      const dayItems = row.lessons.filter(
                        (lesson) => dateKey(lesson.starts_at) === day,
                      );
                      return (
                        <div
                          key={day}
                          className={'schedule-matrix-cell' + (day === todayKey ? ' is-today' : '')}
                        >
                          {dayItems.map((lesson) => {
                            const status = classifyLessonStatus(lesson, nowMs);
                            const isSelected = selectedLessonId === lesson.id;
                            return (
                              <button
                                key={lesson.id}
                                type="button"
                                className={
                                  'schedule-matrix-chip status-' +
                                  status +
                                  (isSelected ? ' is-selected' : '')
                                }
                                aria-expanded={isSelected}
                                onClick={(event) => handleSelectLesson(lesson, event.currentTarget)}
                              >
                                <span className="schedule-chip-time">
                                  {formatBlockTime(lesson.starts_at, lesson.ends_at)}
                                </span>
                                <span className="schedule-chip-meta">
                                  {timelineStatusLabels[status]}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : (
          <div
            ref={scrollContainerRef}
            className="schedule-grid-scroll"
            onScroll={handleTimelineScroll}
            onWheel={() => {
              userScrolledScopeRef.current = true;
              programmaticScrollRef.current = null;
            }}
            onPointerDown={() => {
              userScrolledScopeRef.current = true;
              programmaticScrollRef.current = null;
            }}
            onTouchStart={() => {
              userScrolledScopeRef.current = true;
              programmaticScrollRef.current = null;
            }}
          >
            <div
              className="schedule-timeline"
              style={{ minWidth: `calc(var(--schedule-sticky-col, 188px) + ${trackMinWidth}px)` }}
            >
              <div className="schedule-ruler-row">
                <div className="schedule-sticky-col schedule-col-header">
                  {groupBy === 'day' ? 'NGÀY · GIỜ DẠY' : 'HỌC VIÊN · GIỜ DẠY'}
                </div>
                <div className="schedule-ruler-track">
                  {timelineWindow.hours.slice(0, -1).map((hour) => (
                    <div key={hour} className="schedule-hour-cell">
                      <span>{formatHourTick(hour)}</span>
                    </div>
                  ))}
                  {showNowMarker && (
                    <div
                      className="schedule-now-pill"
                      style={{ left: `clamp(24px, ${nowLeftPct}%, calc(100% - 24px))` }}
                      aria-hidden="true"
                    >
                      {timeLabel(new Date(nowMs).toISOString())}
                    </div>
                  )}
                </div>
              </div>

              {coverageRow}

              <div className="schedule-tracks-body">
                {groupBy === 'day' ? (
                  timelineDays.map((day, idx) => {
                    const dayLessons = visibleLessons.filter(
                      (lesson) => dateKey(lesson.starts_at) === day,
                    );
                    const dayAvail = dayAvailabilitiesForKey(availabilities, day);
                    const isToday = day === todayKey;
                    const weekdayIdx =
                      viewMode === 'week'
                        ? idx
                        : (new Date(day + 'T00:00:00Z').getUTCDay() + 6) % 7;

                    return (
                      <div
                        key={day}
                        className={'schedule-track-row' + (isToday ? ' is-today' : '')}
                      >
                        <div className="schedule-sticky-col schedule-entity-cell">
                          <span className={'schedule-day-badge' + (isToday ? ' is-today' : '')}>
                            {shortWeekdayLabels[weekdayIdx]}
                          </span>
                          <div className="schedule-entity-copy">
                            <strong>{shortDay(day)}</strong>
                            <span>
                              {countActiveLessons(dayLessons)} buổi · {formatHoursTotal(dayLessons)}
                            </span>
                          </div>
                        </div>
                        <ScheduleTrackCanvas
                          day={day}
                          lessons={dayLessons}
                          availabilities={dayAvail}
                          timelineWindow={timelineWindow}
                          trackMinWidth={trackMinWidth}
                          showNowLine={showNowMarker && isToday}
                          nowLeftPct={nowLeftPct}
                          nowMs={nowMs}
                          selectedLessonId={selectedLessonId}
                          getLessonLabel={(lesson) =>
                            names.get(lesson.student_id) ?? 'Buổi học 1–1'
                          }
                          onSelectLesson={handleSelectLesson}
                          onAddSlot={handleOpenAddSlot}
                          onSelectAvailability={handleSelectAvailability}
                        />
                      </div>
                    );
                  })
                ) : studentRows.length === 0 ? (
                  <div className="schedule-board-empty">
                    <p>
                      {courseFilter
                        ? `Không có buổi học nào thuộc khóa "${courseFilter}" trong ngày này.`
                        : 'Chưa có buổi học nào trong ngày này.'}
                    </p>
                    {(courseFilter || statusFilter) && (
                      <button
                        type="button"
                        className="button secondary schedule-empty-clear-btn"
                        onClick={() => updateUrlState({ courseFilter: '', statusFilter: '' })}
                      >
                        {courseFilter && !statusFilter ? 'Xóa bộ lọc khóa học' : 'Xóa bộ lọc'}
                      </button>
                    )}
                  </div>
                ) : (
                  studentRows.map((row) => (
                    <div
                      key={row.studentId}
                      className={'schedule-track-row' + (focusDay === todayKey ? ' is-today' : '')}
                    >
                      <div className="schedule-sticky-col schedule-entity-cell">
                        <span
                          className={'teacher-avatar tone-' + avatarTone(row.studentId)}
                          aria-hidden="true"
                        >
                          {studentInitials(row.name)}
                        </span>
                        <div className="schedule-entity-copy">
                          <strong>{row.name}</strong>
                          <span>
                            {row.courseTitle} · {formatHoursTotal(row.lessons)}
                          </span>
                        </div>
                      </div>
                      <ScheduleTrackCanvas
                        day={focusDay}
                        lessons={row.lessons}
                        availabilities={focusDayAvailabilities}
                        timelineWindow={timelineWindow}
                        trackMinWidth={trackMinWidth}
                        showNowLine={showNowMarker && focusDay === todayKey}
                        nowLeftPct={nowLeftPct}
                        nowMs={nowMs}
                        selectedLessonId={selectedLessonId}
                        getLessonLabel={() => row.name}
                        onSelectLesson={handleSelectLesson}
                        onAddSlot={handleOpenAddSlot}
                        onSelectAvailability={handleSelectAvailability}
                      />
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      <ReassessmentReminder role="teacher" />

      <section className="panel section-gap schedule-agenda-panel">
        <div className="panel-heading">
          <div>
            <h2>{viewMode === 'week' ? 'Danh sách buổi dạy trong tuần' : 'Buổi dạy trong ngày'}</h2>
            <p>{timezoneDisplayLabel(viewerTimezone)}</p>
          </div>
          <span className="pill">{activeVisibleCount} buổi</span>
        </div>
        {!isReady ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: retryLoad })}
          />
        ) : visibleLessons.length ? (
          visibleLessons.map((lesson) => (
            <LessonRow
              key={lesson.id}
              lesson={lesson}
              name={names.get(lesson.student_id) ?? 'Buổi học 1–1'}
              nowMs={nowMs}
            >
              <div className="lesson-row-actions">
                <TextLink to={'/teacher/buoi-hoc/' + lesson.id}>Xem buổi học</TextLink>
                {profileIds.has(lesson.enrollment_id) && (
                  <TextLink to={'/teacher/hoc-vien?ho-so=' + lesson.enrollment_id}>
                    Xem hồ sơ
                  </TextLink>
                )}
              </div>
            </LessonRow>
          ))
        ) : (
          <Empty
            action={
              courseFilter || statusFilter ? (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => updateUrlState({ courseFilter: '', statusFilter: '' })}
                >
                  {courseFilter && !statusFilter ? 'Xóa bộ lọc khóa học' : 'Xóa bộ lọc'}
                </button>
              ) : undefined
            }
          >
            {courseFilter
              ? `Không có buổi dạy nào thuộc khóa "${courseFilter}" trong ${
                  viewMode === 'week' ? 'tuần' : 'ngày'
                } này.`
              : viewMode === 'week'
                ? 'Tuần này chưa có buổi dạy được đặt.'
                : 'Ngày này chưa có buổi dạy được đặt.'}
          </Empty>
        )}
      </section>

      {selectedLesson && isReady && (
        <LessonDetailPopover
          lesson={selectedLesson}
          studentName={names.get(selectedLesson.student_id) ?? 'Buổi học 1–1'}
          courseTitle={
            lessonCourseTitle(selectedLesson) ||
            (selectedLesson.lesson_kind === 'diagnostic' ? 'Buổi đánh giá đầu vào' : 'Buổi học 1–1')
          }
          hasProfile={profileIds.has(selectedLesson.enrollment_id)}
          canEditMeeting={
            selectedLesson.status === 'scheduled' &&
            selectedLesson.teacher_id === user.id &&
            selectedLesson.student_id !== user.id
          }
          nowMs={nowMs}
          triggerRef={triggerRef}
          scrollContainerRef={scrollContainerRef}
          onClose={handleClosePopover}
          onEditMeeting={(lesson) => {
            setSelectedLessonId(null);
            setNotice('');
            setEditingMeeting(lesson);
          }}
          onCompleteLesson={(lesson) => {
            setSelectedLessonId(null);
            setNotice('');
            setCompletingLesson(lesson);
          }}
          onRescheduleLesson={(lesson) => {
            setSelectedLessonId(null);
            setNotice('');
            setReschedulingLesson(lesson);
          }}
          onCancelLesson={(lesson) => {
            setSelectedLessonId(null);
            setNotice('');
            setCancelReason('');
            cancelAction.clearError();
            setCancellingLesson(lesson);
          }}
        />
      )}

      {editingMeeting && (
        <MeetingForm
          lesson={editingMeeting}
          close={() => {
            setEditingMeeting(null);
            window.requestAnimationFrame(() => {
              triggerRef.current?.focus({ preventScroll: true });
            });
          }}
          saved={(_row, confirmation) => {
            setEditingMeeting(null);
            setNotice(confirmation);
            reload();
            window.requestAnimationFrame(() => {
              triggerRef.current?.focus({ preventScroll: true });
            });
          }}
        />
      )}

      {completingLesson && (
        <CompletionForm
          lesson={completingLesson}
          hasNotes={completingLesson.has_notes}
          close={() => {
            setCompletingLesson(null);
            reload();
          }}
          saved={() => {
            setCompletingLesson(null);
            setNotice('Đã xác nhận buổi học. Số buổi đã được cập nhật.');
            reload();
          }}
        />
      )}

      {reschedulingLesson && (
        <RescheduleModal
          lesson={reschedulingLesson}
          onClose={() => setReschedulingLesson(null)}
          onOutdated={() => {
            setReschedulingLesson(null);
            setNotice('Buổi học đã thay đổi. Đã tải lại lịch mới nhất.');
            reload();
          }}
          onRescheduled={(next) => {
            setReschedulingLesson(null);
            setNotice(
              next.teacher_id === user.id
                ? 'Đã đổi giờ học sang lịch mới.'
                : 'Đã đổi lịch và chuyển buổi học sang giáo viên đã chọn.',
            );
            reload();
          }}
        />
      )}

      {cancellingLesson && cancellingLesson.actions?.cancellation && (
        <Modal
          title="Hủy buổi học"
          busy={cancelAction.busy}
          close={() => setCancellingLesson(null)}
          initialFocusId="schedule-cancel-reason"
        >
          <p>
            {cancellingLesson.actions.cancellation === 'release'
              ? 'Một buổi sẽ được trả lại vào số buổi còn lại của học viên.'
              : 'Buổi này sẽ được tính là đã sử dụng.'}
          </p>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!cancelReason.trim()) return;
              void cancelAction.run(
                async () => {
                  const body: Input<'/api/v1/lessons/{id}/cancellations'> = {
                    reason: cancelReason.trim(),
                    version: cancellingLesson.version,
                    accept_late_charge: cancellingLesson.actions?.cancellation === 'consume',
                  };
                  const next = await cancelAction.send<Lesson>(
                    '/lessons/' + cancellingLesson.id + '/cancellations',
                    { method: 'POST', body },
                    true,
                  );
                  setCancellingLesson(null);
                  setNotice(
                    next.cancellation_policy === 'refundable'
                      ? 'Đã hủy buổi học và trả lại một buổi cho học viên.'
                      : 'Đã hủy buổi học.',
                  );
                  reload();
                },
                (error) => {
                  if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(error))) {
                    setCancellingLesson(null);
                    setNotice('Buổi học đã thay đổi. Đã tải lại lịch mới nhất.');
                    reload();
                    return '';
                  }
                  return errorMessage(error);
                },
              );
            }}
          >
            <Field id="schedule-cancel-reason" label="Lý do hủy">
              <textarea
                id="schedule-cancel-reason"
                maxLength={cancellingLesson.actions.reason_max_length}
                required
                value={cancelReason}
                onChange={(event) => setCancelReason(event.target.value)}
              />
            </Field>
            {cancelAction.error && <Notice error>{cancelAction.error}</Notice>}
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                disabled={cancelAction.busy}
                onClick={() => setCancellingLesson(null)}
              >
                Giữ lịch
              </button>
              <button
                type="submit"
                className="button destructive"
                disabled={cancelAction.busy || !cancelReason.trim()}
              >
                {cancelAction.busy ? 'Đang hủy…' : 'Xác nhận hủy buổi học'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {availabilityDraft && (
        <AvailabilityForm
          teacherId={user.id}
          initial={availabilityDraft.initial}
          prefill={availabilityDraft.prefill}
          close={() => setAvailabilityDraft(null)}
          saved={(row, confirmation) => {
            setAvailabilityDraft(null);
            updateUrlState({ focusDay: dateKey(row.starts_at) });
            setNotice(confirmation);
            availabilitiesLoad.reload();
          }}
          onDeleted={
            availabilityDraft.initial
              ? (_id, confirmation) => {
                  setAvailabilityDraft(null);
                  setNotice(confirmation);
                  availabilitiesLoad.reload();
                }
              : undefined
          }
        />
      )}

      {batchOpen && (
        <AvailabilityBatchModal
          teacherId={user.id}
          focusDay={focusDay}
          weekStartKey={start}
          currentWeekAvailabilities={availabilities}
          close={() => setBatchOpen(false)}
          onCompleted={(confirmation) => {
            setBatchOpen(false);
            setNotice(confirmation);
            availabilitiesLoad.reload();
            reload();
          }}
        />
      )}
    </div>
  );
}
