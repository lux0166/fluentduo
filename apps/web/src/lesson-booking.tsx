import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { IconCalendarRepeat, IconCalendarTime, IconCircleCheck } from '@tabler/icons-react';
import { ApiError, request, timeoutSignal, useAction, useLoad } from './api';
import type { Enrollment, Input, Lesson, Output, Slot } from './api';
import { buildWeekSlotQueryWindow, countWeekSlotsByDay, WeekDayGrid } from './booking-calendar';
import { copy, errorCode, errorMessage } from './copy';
import {
  dateKey,
  dateKeyInTimezone,
  fullDay,
  getUserTimezone,
  HOUR_MS,
  midnightInTimezone,
  shiftDay,
  timeLabel,
  timeRange,
  timeRangeInTimezone,
  timezoneDisplayLabel,
  weekStart,
} from './dates';
import { invalidateTeachersCache, loadTeachers } from './enrollments';
import { resolveStudentBookingBlock } from './learner-schedule-utils';
import {
  Balance,
  Empty,
  Field,
  Heading,
  LoadState,
  Modal,
  Notice,
  TextLink,
  WeekControls,
} from './ui';
import {
  extractTeacherSpecialtyTags,
  formatTeacherLanguages,
  TeacherAvatar,
} from './components/teacher-avatar';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';

type BookingOptions = Output<'/api/v1/enrollments/{id}/booking-options'>;
type SeriesPreview = Output<'/api/v1/lesson-series/preview', 'post', 200>;
type SeriesBookResult = Output<'/api/v1/lesson-series', 'post', 201>;

const seriesSlotStatus: Record<SeriesPreview['slots'][number]['status'], string> = {
  available: 'Còn trống',
  conflict: 'Trùng lịch',
  outside_availability: 'Ngoài giờ rảnh',
  outside_window: 'Quá cửa sổ đặt lịch',
};

export function buildFutureSlotScanWindow(
  currentWeekStart: string,
  earliestSlotIso: string | undefined,
  latestSlotIso: string | undefined,
  lessonDurationMinutes: number,
  tz: string = getUserTimezone(),
): { from: string; to: string } | null {
  if (!earliestSlotIso || !latestSlotIso) return null;
  const earliestMs = Date.parse(earliestSlotIso);
  const latestMs = Date.parse(latestSlotIso);
  if (!Number.isFinite(earliestMs) || !Number.isFinite(latestMs) || latestMs <= earliestMs) {
    return null;
  }
  const nextWeekStart = shiftDay(currentWeekStart, 7);
  const limitDay = dateKeyInTimezone(latestSlotIso, tz);
  if (nextWeekStart > limitDay) return null;
  const nextWeekMidnightMs = Date.parse(midnightInTimezone(nextWeekStart, tz));
  if (!Number.isFinite(nextWeekMidnightMs)) return null;
  const fromMs = Math.max(nextWeekMidnightMs, earliestMs);
  if (fromMs >= latestMs) return null;
  const maxSpanMs = Math.max(HOUR_MS, latestMs - earliestMs);
  const desiredToMs = latestMs + Math.max(1, lessonDurationMinutes) * 60_000;
  const toMs = Math.min(desiredToMs, fromMs + maxSpanMs);
  if (toMs <= fromMs) return null;
  return {
    from: new Date(fromMs).toISOString(),
    to: new Date(toMs).toISOString(),
  };
}

export function findFirstAvailableWeekStart(
  slots: readonly Pick<Slot, 'starts_at'>[],
  currentWeekStart: string,
  today: string,
  limit: string,
  tz: string = getUserTimezone(),
): string | null {
  let earliestDay: string | null = null;
  for (const item of slots) {
    const dayKey = dateKeyInTimezone(item.starts_at, tz);
    if (dayKey < today || dayKey > limit) continue;
    if (earliestDay === null || dayKey < earliestDay) {
      earliestDay = dayKey;
    }
  }
  if (!earliestDay) return null;
  const targetWeek = weekStart(earliestDay);
  if (targetWeek <= currentWeekStart || targetWeek > weekStart(limit)) return null;
  return targetWeek;
}

export function LessonBooking({
  role = 'student',
  enrollment,
  onEnrollmentUpdated,
}: {
  role?: 'admin' | 'student';
  enrollment: Enrollment;
  onEnrollmentUpdated: (row: Enrollment) => void;
}) {
  const [params, setParams] = useSearchParams();
  const schedulePath = '/' + role + '/lich-hoc';
  const billingPath = role === 'admin' ? '/admin/thanh-toan' : '/student/hoc-phi';
  const diagnostic = role === 'student' && enrollment.onboarding_status === 'awaiting_diagnostic';
  const teacherId = diagnostic
    ? enrollment.mentor_id
    : (params.get('giao-vien') ?? enrollment.mentor_id);
  const [mode, setMode] = useState<'single' | 'weekly'>('single');
  const [requestedWeeks, setSeriesWeeks] = useState<number>();
  const [start, setStart] = useState(weekStart);
  const [requestedDay, setDay] = useState<string>();
  const [slot, setSlot] = useState<Slot>();
  const [seriesResult, setSeriesPreview] = useState<{ scope: string; preview: SeriesPreview }>();
  const previewRequest = useRef<{ scope: string; controller: AbortController }>(undefined);
  const [selectedWeeks, setSelectedWeeks] = useState<number[]>([]);
  const [confirmation, setConfirmation] = useState('');
  const [confirmationSeq, setConfirmationSeq] = useState(0);
  const confirmationRef = useRef<HTMLDivElement | null>(null);
  const autoAdvancedScopeRef = useRef('');
  const manualWeekNavScopeRef = useRef('');
  const [bookedLessonId, setBookedLessonId] = useState<string | null>(null);
  const action = useAction();
  const teachers = useLoad(enrollment.id + ':booking-teachers', loadTeachers);
  const selectedTeacher =
    teachers.result.state === 'ready'
      ? teachers.result.data.find((row) => row.id === teacherId)
      : undefined;
  useEffect(() => {
    setSlot(undefined);
    setSeriesPreview(undefined);
  }, [teacherId, start]);
  const bookingOptions = useLoad(enrollment.id + ':booking-options:' + teacherId, (signal) =>
    request<BookingOptions>(
      '/enrollments/' +
        enrollment.id +
        '/booking-options?teacher_id=' +
        encodeURIComponent(teacherId),
      { signal },
    ),
  );
  const viewerTimezone = getUserTimezone();
  const slots = useLoad(
    enrollment.id +
      ':slots:' +
      teacherId +
      ':' +
      start +
      ':' +
      viewerTimezone +
      ':' +
      (selectedTeacher ? '1' : '0'),
    (signal) => {
      if (!selectedTeacher) return Promise.resolve<Slot[]>([]);
      const window = buildWeekSlotQueryWindow(start, viewerTimezone);
      const search = new URLSearchParams({
        teacher_id: teacherId,
        enrollment_id: enrollment.id,
        from: window.from,
        to: window.to,
      });
      return request<Slot[]>('/lesson-slots?' + search.toString(), { signal });
    },
  );

  function reloadBooking() {
    bookingOptions.reload();
    slots.reload();
  }

  const options = bookingOptions.result.state === 'ready' ? bookingOptions.result.data : undefined;
  const lessonDurationMinutes = options?.lesson_duration_minutes ?? 60;
  const mentorOnly = diagnostic || options?.first_paid_lesson_mentor_only === true;
  useEffect(() => {
    if (mentorOnly && params.get('giao-vien') && params.get('giao-vien') !== enrollment.mentor_id) {
      const next = new URLSearchParams(params);
      next.delete('giao-vien');
      setParams(next, { replace: true });
    }
  }, [enrollment.mentor_id, mentorOnly, params, setParams]);
  const bookingError =
    bookingOptions.result.state === 'error'
      ? bookingOptions.result.message
      : slots.result.state === 'error'
        ? slots.result.message
        : undefined;
  const today = dateKey(options?.earliest_slot);
  const limit = dateKey(options?.latest_slot);
  const seriesWeeks = requestedWeeks ?? options?.default_weeks;
  const seriesMinimum = options?.min_weeks;
  const bookingBlock = options?.[mode === 'weekly' ? 'series_block' : 'single_block'];
  const studentBlock = resolveStudentBookingBlock({
    role,
    enrollmentStatus: enrollment.status,
    onboardingStatus: enrollment.onboarding_status,
    options,
  });
  const hideModeToggle =
    diagnostic ||
    (role === 'student' && (!options || options.credits.available < (options.min_weeks ?? 2)));
  const slotCounts =
    slots.result.state === 'ready'
      ? countWeekSlotsByDay(slots.result.data, start, today, limit, viewerTimezone)
      : new Map<string, number>();
  const day =
    requestedDay && requestedDay >= today
      ? requestedDay
      : ([...slotCounts.keys()].sort()[0] ?? (start < today ? today : start));
  const previewScope = JSON.stringify([enrollment.id, teacherId, start, day, mode, seriesWeeks]);
  const seriesPreview = seriesResult?.scope === previewScope ? seriesResult.preview : undefined;

  useEffect(
    () => () => {
      const active = previewRequest.current;
      if (active?.scope === previewScope) active.controller.abort();
    },
    [previewScope],
  );

  const initialWeek = weekStart(today);
  const teacherScope = `${enrollment.id}:${teacherId}`;
  const autoScanScope = `${teacherScope}:${today}:${limit}:${viewerTimezone}`;

  useEffect(() => {
    if (start < initialWeek) setStart(initialWeek);
  }, [initialWeek, start]);

  useEffect(() => {
    if (studentBlock || bookingBlock || !selectedTeacher || !options) return;
    if (slots.result.state !== 'ready' || slots.result.data.length > 0) return;
    if (start !== initialWeek) return;
    if (manualWeekNavScopeRef.current === teacherScope) return;
    if (autoAdvancedScopeRef.current === autoScanScope) return;

    const scanWindow = buildFutureSlotScanWindow(
      start,
      options.earliest_slot,
      options.latest_slot,
      lessonDurationMinutes,
      viewerTimezone,
    );
    autoAdvancedScopeRef.current = autoScanScope;
    if (!scanWindow) return;

    const controller = new AbortController();
    const search = new URLSearchParams({
      teacher_id: teacherId,
      enrollment_id: enrollment.id,
      from: scanWindow.from,
      to: scanWindow.to,
    });
    void request<Slot[]>('/lesson-slots?' + search.toString(), { signal: controller.signal })
      .then((futureSlots) => {
        if (controller.signal.aborted || !Array.isArray(futureSlots)) return;
        const nextWeek = findFirstAvailableWeekStart(
          futureSlots,
          start,
          today,
          limit,
          viewerTimezone,
        );
        if (nextWeek) {
          setStart(nextWeek);
          setDay(undefined);
        }
      })
      .catch(() => undefined);

    return () => controller.abort();
  }, [
    autoScanScope,
    bookingBlock,
    enrollment.id,
    initialWeek,
    lessonDurationMinutes,
    limit,
    options,
    selectedTeacher,
    slots.result,
    start,
    studentBlock,
    teacherId,
    teacherScope,
    today,
    viewerTimezone,
  ]);

  useEffect(() => {
    if (!confirmation || confirmationSeq === 0) return;
    const rafId = window.requestAnimationFrame(() => {
      const el = confirmationRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const topClearance = 80;
      const inView = rect.top >= topClearance && rect.bottom <= window.innerHeight;
      if (!inView) {
        const reduced =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
      }
      el.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [confirmation, confirmationSeq]);

  function moveWeek(next: string) {
    manualWeekNavScopeRef.current = teacherScope;
    setStart(next);
    setDay(undefined);
  }

  async function refreshEnrollment() {
    const fresh = await request<Enrollment>('/enrollments/' + enrollment.id);
    onEnrollmentUpdated(fresh);
  }

  const selectedSeriesItems =
    seriesPreview?.slots.filter(
      (item) =>
        item.status === 'available' &&
        item.availability_id &&
        selectedWeeks.includes(item.week_index),
    ) ?? [];

  function openSeriesPreview(anchorSlot: Slot) {
    action.clearError();
    setConfirmation('');
    setBookedLessonId(null);
    void action.run(async () => {
      const controller = new AbortController();
      previewRequest.current = { scope: previewScope, controller };
      try {
        const preview = await action.send<SeriesPreview>('/lesson-series/preview', {
          method: 'POST',
          signal: AbortSignal.any([controller.signal, timeoutSignal()]),
          body: {
            enrollment_id: enrollment.id,
            teacher_id: anchorSlot.teacher_id,
            anchor_starts_at: anchorSlot.starts_at,
            ...(seriesWeeks !== undefined && { weeks: seriesWeeks }),
          },
        });
        if (controller.signal.aborted) return;
        setSeriesPreview({ scope: previewScope, preview });
        setSelectedWeeks(
          preview.slots
            .filter((item) => item.status === 'available')
            .map((item) => item.week_index),
        );
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      } finally {
        previewRequest.current = undefined;
      }
    });
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <TextLink direction="back" to={schedulePath + '?ho-so=' + enrollment.id}>
          Về lịch học
        </TextLink>
      </div>
      <Heading
        title={
          role === 'admin'
            ? 'Đặt lịch cho học viên'
            : diagnostic
              ? 'Đặt buổi đánh giá đầu vào'
              : copy.book
        }
        hint={
          studentBlock
            ? undefined
            : mentorOnly
              ? 'Chọn ngày và giờ trống của giáo viên phụ trách.'
              : 'Chọn giáo viên, ngày và khung giờ còn trống.'
        }
      />
      {confirmation && (
        <div
          ref={confirmationRef}
          tabIndex={-1}
          data-testid="booking-confirmation"
          className="scroll-mt-24 outline-none"
        >
          <Notice>
            <div className="flex flex-col gap-2">
              <span>{confirmation}</span>
              <div className="flex flex-wrap items-center gap-2">
                {role === 'student' && bookedLessonId && (
                  <Button asChild size="sm">
                    <Link
                      to={
                        '/student/lich-hoc/' +
                        encodeURIComponent(bookedLessonId) +
                        '?ho-so=' +
                        encodeURIComponent(enrollment.id)
                      }
                    >
                      Xem buổi học vừa đặt
                    </Link>
                  </Button>
                )}
                <Button asChild variant="outline" size="sm">
                  <Link to={schedulePath + '?ho-so=' + encodeURIComponent(enrollment.id)}>
                    Xem lịch học
                  </Link>
                </Button>
              </div>
            </div>
          </Notice>
        </div>
      )}
      {action.error && !slot && !seriesPreview && <Notice error>{action.error}</Notice>}
      {studentBlock ? (
        <Empty
          action={
            studentBlock === 'ALL_CREDITS_RESERVED' ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button asChild size="sm">
                  <Link to={'/student?ho-so=' + enrollment.id}>Về Hôm nay</Link>
                </Button>
                <Button asChild variant="outline" size="sm">
                  <Link to={schedulePath + '?ho-so=' + enrollment.id}>Xem lịch học</Link>
                </Button>
              </div>
            ) : studentBlock === 'INSUFFICIENT_CREDITS' ? (
              enrollment.agreed_price_vnd === 0 && options?.first_payment_confirmed !== false ? (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <Button asChild size="sm">
                    <Link to="/student/khoa-hoc">Chọn gói học chính thức</Link>
                  </Button>
                  <TextLink to={billingPath + '?ho-so=' + enrollment.id}>Xem học phí</TextLink>
                </div>
              ) : (
                <TextLink to={billingPath + '?ho-so=' + enrollment.id}>Xem học phí</TextLink>
              )
            ) : undefined
          }
        >
          {studentBlock === 'ALL_CREDITS_RESERVED'
            ? `Bạn đã đặt lịch cho toàn bộ số buổi hiện có (đang giữ chỗ ${options?.credits.reserved ?? 1} buổi).`
            : studentBlock === 'INSUFFICIENT_CREDITS'
              ? options?.first_payment_confirmed === false
                ? 'Bạn có thể đặt buổi đầu sau khi học phí được xác nhận.'
                : enrollment.agreed_price_vnd === 0
                  ? 'Bạn đã dùng hết quyền lợi buổi học thử miễn phí. Hãy chọn gói học chính thức để tiếp tục lộ trình 1-1.'
                  : 'Bạn đã hết số buổi có thể đặt.'
              : studentBlock === 'INVALID_STATE'
                ? 'Hồ sơ đang tạm dừng hoặc đã kết thúc. Liên hệ quản trị nếu bạn muốn đặt thêm buổi học.'
                : 'Bạn đã có buổi đánh giá đầu vào. Chờ giáo viên hoàn tất đánh giá năng lực và công bố lộ trình học trước khi đặt thêm buổi mới.'}
        </Empty>
      ) : teachers.result.state !== 'ready' ? (
        <LoadState
          {...(teachers.result.state === 'error' && {
            message: teachers.result.message,
            retry: teachers.reload,
          })}
        />
      ) : (
        <Card>
          <CardContent className="flex flex-col gap-4 p-5 sm:p-6">
            {!hideModeToggle && (
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div className="flex flex-wrap gap-2" role="group" aria-label="Chế độ đặt lịch">
                  <Button
                    type="button"
                    variant={mode === 'single' ? 'default' : 'outline'}
                    aria-pressed={mode === 'single'}
                    onClick={() => {
                      action.clearError();
                      setSeriesPreview(undefined);
                      setMode('single');
                    }}
                  >
                    <IconCalendarTime data-icon="inline-start" aria-hidden="true" />
                    <span>Đặt từng buổi</span>
                  </Button>
                  <Button
                    type="button"
                    variant={mode === 'weekly' ? 'default' : 'outline'}
                    aria-pressed={mode === 'weekly'}
                    disabled={
                      role === 'student' && options?.series_block === 'INSUFFICIENT_CREDITS'
                    }
                    onClick={() => {
                      action.clearError();
                      setSlot(undefined);
                      setMode('weekly');
                    }}
                  >
                    <IconCalendarRepeat data-icon="inline-start" aria-hidden="true" />
                    <span>
                      {options
                        ? `Lặp hàng tuần (${options.min_weeks}–${options.max_weeks} tuần)`
                        : 'Lặp hàng tuần'}
                    </span>
                  </Button>
                </div>
                {mode === 'weekly' && options && (
                  <div className="w-full sm:w-44">
                    <Field id="series-weeks" label="Số tuần lặp">
                      <NativeSelect
                        id="series-weeks"
                        value={seriesWeeks ?? ''}
                        onChange={(event) => {
                          setSeriesPreview(undefined);
                          setSeriesWeeks(Number(event.target.value));
                        }}
                      >
                        {options?.week_options.map((weeks) => (
                          <option key={weeks} value={String(weeks)}>
                            {weeks} tuần
                          </option>
                        ))}
                      </NativeSelect>
                    </Field>
                  </div>
                )}
              </div>
            )}

            <div className="max-w-md">
              <Field id="booking-teacher" label="Giáo viên cho buổi học">
                <NativeSelect
                  id="booking-teacher"
                  value={teacherId}
                  disabled={mentorOnly || !teachers.result.data.length}
                  onChange={(event) => {
                    setDay(undefined);
                    setSlot(undefined);
                    setSeriesPreview(undefined);
                    action.clearError();
                    setConfirmation('');
                    setBookedLessonId(null);
                    const next = new URLSearchParams(params);
                    next.set('giao-vien', event.target.value);
                    setParams(next, { replace: true });
                  }}
                >
                  {!selectedTeacher && (
                    <option value={teacherId} disabled>
                      Giáo viên đã chọn không có trong danh sách nhận lịch
                    </option>
                  )}
                  {(mentorOnly
                    ? teachers.result.data.filter((row) => row.id === teacherId)
                    : teachers.result.data
                  ).map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.display_name}
                      {row.id === enrollment.mentor_id ? ' · Giáo viên phụ trách' : ''}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            </div>

            {selectedTeacher && (
              <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3">
                <TeacherAvatar
                  name={selectedTeacher.display_name}
                  avatarUrl={selectedTeacher.avatar_url}
                  size="md"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sm font-semibold text-foreground">
                      {selectedTeacher.display_name}
                    </span>
                    {typeof selectedTeacher.experience_years === 'number' &&
                      selectedTeacher.experience_years > 0 && (
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {selectedTeacher.experience_years} năm KN
                        </span>
                      )}
                    {selectedTeacher.languages?.length ? (
                      <span className="text-xs text-muted-foreground">
                        · {formatTeacherLanguages(selectedTeacher.languages)}
                      </span>
                    ) : null}
                  </div>
                  {selectedTeacher.headline && (
                    <p className="m-0 text-xs font-medium text-foreground/90">
                      {selectedTeacher.headline}
                    </p>
                  )}
                  {extractTeacherSpecialtyTags(selectedTeacher.specialties, 3).length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {extractTeacherSpecialtyTags(selectedTeacher.specialties, 3).map((tag) => (
                        <span
                          key={tag}
                          className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                  {(selectedTeacher.bio ||
                    (selectedTeacher.timezone && selectedTeacher.timezone !== viewerTimezone)) && (
                    <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                      {selectedTeacher.bio && <span>{selectedTeacher.bio} </span>}
                      {selectedTeacher.timezone && selectedTeacher.timezone !== viewerTimezone && (
                        <span>
                          Múi giờ của giáo viên: {timezoneDisplayLabel(selectedTeacher.timezone)}.
                        </span>
                      )}
                    </p>
                  )}
                </div>
              </div>
            )}
            {options && (
              <div className="flex flex-wrap gap-2">
                <Badge variant="secondary">Thời lượng: {lessonDurationMinutes} phút/buổi</Badge>
                <Badge variant="outline">
                  Giờ hiển thị: {timezoneDisplayLabel(viewerTimezone)}
                </Badge>
              </div>
            )}
            <p className="text-xs text-muted-foreground">
              {enrollment.onboarding_status === 'awaiting_diagnostic'
                ? 'Buổi học đầu tiên là buổi đánh giá đầu vào và cần đặt với giáo viên phụ trách lộ trình.'
                : enrollment.onboarding_status === 'awaiting_plan'
                  ? 'Hồ sơ đang chờ hoàn tất đánh giá năng lực và công bố lộ trình học trước khi đặt thêm buổi mới.'
                  : mentorOnly
                    ? 'Bạn cần hoàn thành buổi đầu với giáo viên phụ trách trước khi đặt buổi với giáo viên khác.'
                    : 'Giáo viên phụ trách theo dõi hồ sơ và lộ trình. Bạn có thể đặt buổi với giáo viên khác còn giờ trống.'}
            </p>
            {options?.first_paid_lesson_mentor_only && options.first_payment_confirmed && (
              <p className="text-xs text-muted-foreground">
                Nếu không tìm được giờ phù hợp, hãy liên hệ FluentDuo để được hỗ trợ đổi giáo viên
                hoặc xem mục hoàn buổi trong Học phí.
              </p>
            )}
          </CardContent>
        </Card>
      )}
      {studentBlock || teachers.result.state !== 'ready' ? null : !options ||
        slots.result.state !== 'ready' ? (
        <LoadState
          {...(bookingError && {
            message: bookingError,
            retry: reloadBooking,
          })}
        />
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(18rem,0.75fr)]">
          <Card>
            <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
              <ol
                aria-label="Các bước đặt lịch"
                className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-border pb-3 text-xs text-muted-foreground tabular-nums"
              >
                <li className="font-medium text-foreground">
                  1. Chọn giáo viên &amp; số buổi ({options.credits.available} buổi khả dụng)
                </li>
                <li>2. Chọn ngày có lịch trống</li>
                <li>3. Chọn khung giờ ({lessonDurationMinutes} phút)</li>
              </ol>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-foreground">
                    Chọn ngày học
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {selectedTeacher?.display_name ?? 'Chọn giáo viên để xem giờ trống'} ·{' '}
                    {lessonDurationMinutes} phút/buổi
                  </p>
                </div>
                <WeekControls
                  start={start}
                  change={moveWeek}
                  previousDisabled={start <= weekStart(today)}
                  nextDisabled={shiftDay(start, 7) > limit}
                />
              </div>
              <WeekDayGrid
                start={start}
                day={day}
                today={today}
                limit={limit}
                slotCounts={selectedTeacher && !bookingBlock ? slotCounts : undefined}
                onSelect={setDay}
              />
              <div className="flex flex-col gap-3 border-t border-border pt-4">
                <h3 className="text-sm font-semibold text-foreground">Khung giờ</h3>
                {!selectedTeacher ? (
                  <Empty>
                    {diagnostic
                      ? 'Giáo viên phụ trách chưa nhận đặt lịch. Hãy thử lại sau hoặc liên hệ quản trị.'
                      : teachers.result.data.length
                        ? 'Giáo viên này hiện không nhận đặt lịch. Hãy chọn giáo viên khác.'
                        : 'Hiện chưa có giáo viên đang nhận lịch. Hãy thử lại sau hoặc liên hệ quản trị.'}
                  </Empty>
                ) : bookingBlock ? (
                  <Empty
                    action={
                      bookingBlock === 'DIAGNOSTIC_REQUIRES_MENTOR' ? (
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setSlot(undefined);
                            action.clearError();
                            const next = new URLSearchParams(params);
                            next.set('giao-vien', enrollment.mentor_id);
                            setParams(next, { replace: true });
                          }}
                        >
                          Chọn giáo viên phụ trách
                        </Button>
                      ) : undefined
                    }
                  >
                    {bookingBlock === 'INVALID_STATE'
                      ? 'Hồ sơ đang tạm dừng hoặc đã kết thúc. Liên hệ quản trị nếu bạn muốn đặt thêm buổi học.'
                      : errorMessage(new ApiError(bookingBlock, 409))}
                  </Empty>
                ) : slots.result.data.length === 0 ? (
                  <Empty
                    action={
                      shiftDay(start, 7) <= limit ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => moveWeek(shiftDay(start, 7))}
                        >
                          Xem tuần tiếp theo
                        </Button>
                      ) : undefined
                    }
                  >
                    {copy.noSlots}
                  </Empty>
                ) : slots.result.data.some((time) => dateKey(time.starts_at) === day) ? (
                  <div className="time-grid grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4">
                    {slots.result.data
                      .filter((time) => dateKey(time.starts_at) === day)
                      .map((time) => (
                        <Button
                          key={time.availability_id + time.starts_at}
                          type="button"
                          variant="outline"
                          className="h-auto flex-col py-2 tabular-nums"
                          disabled={action.busy}
                          onClick={() => {
                            action.clearError();
                            if (mode === 'weekly') openSeriesPreview(time);
                            else setSlot(time);
                          }}
                        >
                          <span>{timeRange(time.starts_at, time.ends_at)}</span>
                          {selectedTeacher?.timezone &&
                            selectedTeacher.timezone !== viewerTimezone && (
                              <span className="text-[11px] font-normal text-muted-foreground">
                                GV:{' '}
                                {timeLabel(time.starts_at) &&
                                  timeRangeInTimezone(
                                    time.starts_at,
                                    time.ends_at,
                                    selectedTeacher.timezone,
                                  )}
                              </span>
                            )}
                        </Button>
                      ))}
                  </div>
                ) : (
                  <Empty>Ngày này chưa có khung giờ trống. Hãy chọn ngày khác.</Empty>
                )}
              </div>
            </CardContent>
          </Card>
          <Balance
            credits={options.credits}
            action={
              <Button asChild variant="outline" size="sm">
                <Link to={billingPath + '?ho-so=' + enrollment.id}>Học phí &amp; hoàn buổi</Link>
              </Button>
            }
          />
        </div>
      )}
      {slot && slot.teacher_id === teacherId && (
        <Modal title="Xác nhận đặt buổi" busy={action.busy} close={() => setSlot(undefined)}>
          <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 px-3.5 py-2.5 text-sm">
            <p className="font-medium text-foreground">
              Giáo viên:{' '}
              {teachers.result.state === 'ready'
                ? teachers.result.data.find((row) => row.id === slot.teacher_id)?.display_name
                : (selectedTeacher?.display_name ?? '')}
            </p>
            <p className="tabular-nums text-muted-foreground">
              {fullDay(slot.starts_at)}, {timeRange(slot.starts_at, slot.ends_at)} (
              {timezoneDisplayLabel(viewerTimezone)}, {lessonDurationMinutes} phút)
            </p>
            {selectedTeacher?.timezone && selectedTeacher.timezone !== viewerTimezone && (
              <p className="text-xs tabular-nums text-muted-foreground">
                Giờ giáo viên ({timezoneDisplayLabel(selectedTeacher.timezone)}):{' '}
                {timeRangeInTimezone(slot.starts_at, slot.ends_at, selectedTeacher.timezone)}
              </p>
            )}
          </div>
          {options?.lesson_kind === 'diagnostic' && (
            <p className="mt-3 text-xs font-medium text-foreground">
              Đây là buổi đánh giá đầu vào với giáo viên phụ trách lộ trình.
            </p>
          )}
          <p className="mt-2 text-xs text-muted-foreground">
            Số buổi đã giữ chỗ {role === 'admin' ? 'của học viên' : 'của bạn'} sẽ được cập nhật sau
            khi đặt lịch.
          </p>
          {action.error && (
            <div className="mt-3">
              <Notice error>{action.error}</Notice>
            </div>
          )}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => setSlot(undefined)}
            >
              Chọn giờ khác
            </Button>
            <Button
              type="button"
              disabled={action.busy}
              onClick={() =>
                void action.run(
                  async () => {
                    const body: Input<'/api/v1/lessons'> = {
                      enrollment_id: enrollment.id,
                      availability_id: slot.availability_id,
                      starts_at: slot.starts_at,
                    };
                    const created = await action.send<Lesson>(
                      '/lessons',
                      { method: 'POST', body },
                      true,
                    );
                    setSlot(undefined);
                    setBookedLessonId(created?.id ?? null);
                    setConfirmation('Đã đặt buổi học. Bạn có thể xem buổi này trong lịch học.');
                    setConfirmationSeq((seq) => seq + 1);
                    await refreshEnrollment().catch(() => undefined);
                    reloadBooking();
                  },
                  (caught) => {
                    if (
                      [
                        'SLOT_CONFLICT',
                        'OUTSIDE_AVAILABILITY',
                        'INVALID_BOOKING_TIME',
                        'INSUFFICIENT_CREDITS',
                        'TEACHER_UNAVAILABLE',
                        'DIAGNOSTIC_REQUIRES_MENTOR',
                        'FIRST_LESSON_REQUIRES_MENTOR',
                        'DAILY_LESSON_LIMIT_REACHED',
                        'ONBOARDING_INCOMPLETE',
                        'INVALID_STATE',
                        'NOT_FOUND',
                      ].includes(errorCode(caught))
                    ) {
                      setSlot(undefined);
                      void refreshEnrollment().catch(() => undefined);
                      reloadBooking();
                      if (['TEACHER_UNAVAILABLE', 'NOT_FOUND'].includes(errorCode(caught))) {
                        invalidateTeachersCache();
                        teachers.reload();
                      }
                    }
                    if (errorCode(caught) === 'NOT_FOUND')
                      return 'Khung giờ này không còn nhận đặt lịch. Hãy chọn giờ khác.';
                    return errorMessage(caught);
                  },
                )
              }
            >
              {action.busy ? 'Đang đặt…' : 'Xác nhận đặt buổi'}
            </Button>
          </div>
        </Modal>
      )}
      {seriesPreview && seriesMinimum !== undefined && (
        <Modal
          title="Xác nhận lịch lặp hàng tuần"
          busy={action.busy}
          close={() => setSeriesPreview(undefined)}
        >
          <p className="text-sm font-medium text-foreground">
            Giáo viên:{' '}
            {teachers.result.state === 'ready'
              ? teachers.result.data.find((row) => row.id === seriesPreview.teacher_id)
                  ?.display_name
              : ''}
          </p>
          <p className="mt-1 text-xs tabular-nums text-muted-foreground">
            Khung giờ {seriesPreview.local_time} hàng tuần (
            {selectedTeacher?.timezone
              ? timezoneDisplayLabel(selectedTeacher.timezone)
              : timezoneDisplayLabel(viewerTimezone)}
            , {lessonDurationMinutes} phút/buổi)
          </p>
          <p className="mt-1 text-xs tabular-nums text-muted-foreground">
            Buổi còn lại: {seriesPreview.credits_available} · Đã chọn: {selectedSeriesItems.length}{' '}
            buổi
          </p>
          <div
            className="flex flex-col gap-2 mt-3 max-h-72 overflow-y-auto"
            role="group"
            aria-label="Danh sách các tuần dự kiến"
          >
            {seriesPreview.slots.map((item) => {
              const available = item.status === 'available';
              const checked = available && selectedWeeks.includes(item.week_index);
              return (
                <label
                  key={item.week_index}
                  className={cn(
                    'series-preview-item flex min-h-11 items-center gap-3 rounded-lg border border-border px-3 py-2 text-sm',
                    available
                      ? 'cursor-pointer bg-background hover:bg-accent/50'
                      : 'bg-muted/40 opacity-75',
                  )}
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    disabled={!available || action.busy}
                    checked={checked}
                    onChange={(event) => {
                      setSelectedWeeks((prev) =>
                        event.target.checked
                          ? [...prev, item.week_index].sort((a, b) => a - b)
                          : prev.filter((value) => value !== item.week_index),
                      );
                    }}
                  />
                  <div className="min-w-0 flex-1">
                    <strong className="block font-semibold text-foreground">
                      Tuần {item.week_index}
                    </strong>
                    <span className="block text-xs tabular-nums text-muted-foreground">
                      {fullDay(item.starts_at)} · {timeRange(item.starts_at, item.ends_at)}
                    </span>
                  </div>
                  <Badge
                    variant={available ? 'success' : 'secondary'}
                    className={cn('pill', available && 'positive')}
                  >
                    {available && <IconCircleCheck size={14} aria-hidden="true" />}
                    <span>{seriesSlotStatus[item.status]}</span>
                  </Badge>
                </label>
              );
            })}
          </div>
          <div className="flex flex-col gap-2 mt-3">
            {seriesPreview.onboarding_blocked && (
              <Notice error>{errorMessage(new ApiError('ONBOARDING_INCOMPLETE', 409))}</Notice>
            )}
            {selectedSeriesItems.length < seriesMinimum && (
              <Notice error>
                Chọn ít nhất {seriesMinimum} tuần còn trống để tạo chuỗi lịch hàng tuần.
              </Notice>
            )}
            {selectedSeriesItems.length >= seriesMinimum &&
              seriesPreview.max_bookable_items < selectedSeriesItems.length && (
                <Notice error>Số buổi còn lại không đủ cho số tuần đã chọn.</Notice>
              )}
            {action.error && <Notice error>{action.error}</Notice>}
          </div>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={action.busy}
              onClick={() => setSeriesPreview(undefined)}
            >
              Chọn giờ khác
            </Button>
            <Button
              type="button"
              disabled={
                action.busy ||
                selectedSeriesItems.length < seriesMinimum ||
                seriesPreview.onboarding_blocked ||
                seriesPreview.max_bookable_items < selectedSeriesItems.length
              }
              onClick={() =>
                void action.run(
                  async () => {
                    const body: Input<'/api/v1/lesson-series'> = {
                      enrollment_id: seriesPreview.enrollment_id,
                      teacher_id: seriesPreview.teacher_id,
                      anchor_starts_at: seriesPreview.anchor_starts_at,
                      weeks_requested: seriesPreview.weeks_requested,
                      items: selectedSeriesItems.flatMap((item) =>
                        item.availability_id
                          ? [
                              {
                                week_index: item.week_index,
                                availability_id: item.availability_id,
                                starts_at: item.starts_at,
                              },
                            ]
                          : [],
                      ),
                    };
                    const created = await action.send<SeriesBookResult>(
                      '/lesson-series',
                      { method: 'POST', body },
                      true,
                    );
                    setSeriesPreview(undefined);
                    setBookedLessonId(created.lessons[0]?.id ?? null);
                    setConfirmation(
                      `Đã đặt chuỗi ${created.lessons.length} buổi học hàng tuần (${created.local_time}).`,
                    );
                    setConfirmationSeq((seq) => seq + 1);
                    await refreshEnrollment().catch(() => undefined);
                    reloadBooking();
                  },
                  (caught) => {
                    const code = errorCode(caught);
                    if (
                      [
                        'SLOT_CONFLICT',
                        'OUTSIDE_AVAILABILITY',
                        'INSUFFICIENT_CREDITS',
                        'ONBOARDING_INCOMPLETE',
                        'INVALID_STATE',
                        'INVALID_BOOKING_TIME',
                        'DAILY_LESSON_LIMIT_REACHED',
                        'FIRST_LESSON_REQUIRES_MENTOR',
                        'TEACHER_UNAVAILABLE',
                      ].includes(code)
                    ) {
                      setSeriesPreview(undefined);
                      void refreshEnrollment().catch(() => undefined);
                      reloadBooking();
                      if (code === 'TEACHER_UNAVAILABLE') {
                        invalidateTeachersCache();
                        teachers.reload();
                      }
                    }
                    return errorMessage(caught);
                  },
                )
              }
            >
              {action.busy ? 'Đang đặt chuỗi…' : `Đặt ${selectedSeriesItems.length} buổi hàng tuần`}
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
