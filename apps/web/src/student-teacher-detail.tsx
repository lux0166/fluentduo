import { useEffect, useId, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  IconArrowLeft,
  IconArrowRight,
  IconAward,
  IconBook,
  IconCalendarEvent,
  IconChevronDown,
  IconCircleCheck,
  IconClock,
  IconPlayerPlay,
  IconShieldCheck,
  IconStar,
  IconStarFilled,
  IconVideo,
  IconWorld,
} from '@tabler/icons-react';
import { ApiError, request, safeHttpsUrl, useAction, useLoad } from './api';
import type { Output, Slot } from './api';
import { loadScheduleLimits, resolveSlotQueryRangeMs } from './availability-data';
import { getPublicTeacherReviews, type PublicTeacherReviewItem } from './classroom-booking-api';
import { getUserInitials } from './components/shell/user-initials';
import {
  buildSevenDayScheduleColumns,
  computeReviewStarHistogram,
  describeTeacherSpecialty,
  extractTeacherSpecialtyTags,
  resolveTeacherYoutubeEmbedUrl,
} from './components/teacher-avatar';
import { BookTrialSlotModal } from './components/book-trial-slot-modal';
import {
  calendarDate,
  fullDayInTimezone,
  getUserTimezone,
  midnightInTimezone,
  timeLabelInTimezone,
  timeRangeInTimezone,
  timezoneDisplayLabel,
} from './dates';
import { invalidateFirstConversationCache } from './first-conversation-data';
import { cn } from './lib/utils';
import { invalidateStudentPceRoadmapCache } from './pce/pce-data';
import {
  markStudentEnrolled,
  studentPreEnrollmentCatalogPath,
  studentPreEnrollmentPath,
} from './student-enrollment-gate';
import { normalizeTeacherCertifications } from './teacher-certifications';
import { formatCompactTrialDay, groupSlotsByDay, resolveTrialOffer } from './trial-offer';
import { LoadState, Notice } from './ui';

type PublicTeacherDetail = Output<'/api/v1/public/teachers/{id}'>;
type StudentCatalog = Output<'/api/v1/student/catalog'>;
type EnrollmentRequest = Output<'/api/v1/student/enrollment-request', 'post', 201>;

const LANGUAGE_LABELS: Readonly<Record<string, string>> = {
  vi: 'Tiếng Việt',
  en: 'Tiếng Anh',
  ja: 'Tiếng Nhật',
  ko: 'Tiếng Hàn',
  zh: 'Tiếng Trung',
  fr: 'Tiếng Pháp',
};

function languageLabel(code: string): string {
  return LANGUAGE_LABELS[code.toLowerCase()] ?? code.toUpperCase();
}

function shortWeekdayInTimezone(dayKey: string, tz: string): string {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: tz,
      weekday: 'short',
    }).format(new Date(midnightInTimezone(dayKey, tz)));
  } catch {
    return '';
  }
}

function StarRow({ rating, size = 14 }: { rating: number; size?: number }) {
  const rounded = Math.round(Math.max(0, Math.min(5, rating)));
  return (
    <span className="inline-flex items-center gap-0.5 text-primary" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((star) =>
        star <= rounded ? (
          <IconStarFilled key={star} size={size} />
        ) : (
          <IconStar key={star} size={size} stroke={1.75} />
        ),
      )}
    </span>
  );
}

export function StudentTeacherDetailPage({ userId }: { userId: string }) {
  const { teacherId } = useParams();
  const navigate = useNavigate();
  const viewerTimezone = getUserTimezone();
  const action = useAction();
  const videoNewTabHintId = useId();

  const [selectedDay, setSelectedDay] = useState('');
  const [selectedSlotKey, setSelectedSlotKey] = useState('');
  const [scheduleExpanded, setScheduleExpanded] = useState(false);
  const [bookingPopupOpen, setBookingPopupOpen] = useState(false);
  const [extraReviews, setExtraReviews] = useState<PublicTeacherReviewItem[]>([]);
  const [extraCursor, setExtraCursor] = useState<string | null | undefined>(undefined);
  const [loadingMoreReviews, setLoadingMoreReviews] = useState(false);

  useEffect(() => {
    window.scrollTo({ top: 0 });
    setSelectedDay('');
    setSelectedSlotKey('');
    setScheduleExpanded(false);
    setExtraReviews([]);
    setExtraCursor(undefined);
  }, [teacherId]);

  const teacherLoad = useLoad(`student-teacher-detail:${teacherId ?? ''}`, (signal) =>
    teacherId
      ? request<PublicTeacherDetail>(`/public/teachers/${encodeURIComponent(teacherId)}`, {
          signal,
        })
      : Promise.reject(new Error('Thiếu mã giáo viên')),
  );

  const catalogLoad = useLoad(`student-teacher-detail:catalog:${userId}`, async (signal) => {
    const [catalog, limits] = await Promise.all([
      request<StudentCatalog>('/student/catalog', { signal }),
      loadScheduleLimits(signal).catch(() => null),
    ]);
    return {
      catalog,
      maxRangeMs: resolveSlotQueryRangeMs(limits),
    };
  });

  const reviewsLoad = useLoad(
    teacherId ? `student-teacher-detail:reviews:${teacherId}` : '',
    async (signal) => {
      if (!teacherId) return null;
      try {
        return await getPublicTeacherReviews(teacherId, { limit: 10 }, signal);
      } catch (caught) {
        if (signal.aborted) throw caught;
        return null;
      }
    },
  );

  const trialOffer = useMemo(() => {
    if (catalogLoad.result.state !== 'ready') return null;
    return resolveTrialOffer(catalogLoad.result.data.catalog, 'A2', 'career');
  }, [catalogLoad.result]);

  const trialUsed =
    catalogLoad.result.state === 'ready' ? catalogLoad.result.data.catalog.trial_used : false;
  const durationMinutes = trialOffer?.course.lesson_duration_minutes ?? 60;
  const maxRangeMs =
    catalogLoad.result.state === 'ready' ? catalogLoad.result.data.maxRangeMs : null;

  const slotsLoad = useLoad(
    teacherId ? `student-teacher-detail:slots:${teacherId}:${durationMinutes}` : '',
    (signal) => {
      if (!teacherId) return Promise.resolve<Slot[]>([]);
      const now = Date.now();
      const rangeMs = maxRangeMs ?? 7 * 86_400_000;
      const query = new URLSearchParams({
        teacher_id: teacherId,
        from: new Date(now + 10 * 60_000).toISOString(),
        to: new Date(now + Math.min(rangeMs, 7 * 86_400_000)).toISOString(),
        duration_minutes: String(durationMinutes),
      });
      return request<Slot[]>('/lesson-slots?' + query.toString(), { signal });
    },
  );

  const slots = useMemo(
    () => (slotsLoad.result.state === 'ready' ? slotsLoad.result.data : []),
    [slotsLoad.result],
  );
  const groupedDays = useMemo(
    () => groupSlotsByDay(slots, viewerTimezone),
    [slots, viewerTimezone],
  );
  const sevenDayColumns = useMemo(() => buildSevenDayScheduleColumns(groupedDays), [groupedDays]);
  const hasCollapsedSlots = sevenDayColumns.some((col) => col.slots.length > 6);

  const activeDayGroup = useMemo(() => {
    if (!groupedDays.length) return null;
    return groupedDays.find((day) => day.dayKey === selectedDay) ?? groupedDays[0] ?? null;
  }, [groupedDays, selectedDay]);

  const selectedSlot = useMemo(() => {
    const daySlots = activeDayGroup?.slots ?? [];
    if (!daySlots.length) return null;
    return (
      daySlots.find((s) => `${s.availability_id}:${s.starts_at}` === selectedSlotKey) ??
      daySlots[0] ??
      null
    );
  }, [activeDayGroup, selectedSlotKey]);

  const teacher = teacherLoad.result.state === 'ready' ? teacherLoad.result.data : undefined;
  const safeVideo = safeHttpsUrl(teacher?.intro_video_url);
  const introEmbedUrl = resolveTeacherYoutubeEmbedUrl(teacher?.intro_video_url);
  const normalizedCertifications = normalizeTeacherCertifications(teacher?.certifications);
  const specialtyTags = extractTeacherSpecialtyTags(teacher?.specialties, 8);
  const reviewsData = reviewsLoad.result.state === 'ready' ? reviewsLoad.result.data : null;

  const allReviews: PublicTeacherReviewItem[] = useMemo(() => {
    const initial = reviewsData?.items ?? [];
    const seen = new Set(initial.map((r) => r.id));
    return [...initial, ...extraReviews.filter((r) => !seen.has(r.id))];
  }, [reviewsData, extraReviews]);

  const reviewHistogram = useMemo(() => computeReviewStarHistogram(allReviews), [allReviews]);
  const reviewsNextCursor =
    extraCursor !== undefined ? extraCursor : (reviewsData?.next_cursor ?? null);
  const syncedAvgRating = reviewsData?.avg_rating ?? teacher?.avg_rating ?? null;
  const syncedReviewCount = reviewsData?.review_count ?? teacher?.review_count ?? 0;

  useEffect(() => {
    if (teacher) {
      document.title = `${teacher.display_name} · Đề xuất giảng viên · FluentDuo`;
    }
  }, [teacher]);

  async function handleLoadMoreReviews() {
    if (!teacherId || !reviewsNextCursor || loadingMoreReviews) return;
    setLoadingMoreReviews(true);
    try {
      const page = await getPublicTeacherReviews(teacherId, {
        limit: 10,
        cursor: reviewsNextCursor,
      });
      setExtraReviews((prev) => [...prev, ...page.items]);
      setExtraCursor(page.next_cursor);
    } finally {
      setLoadingMoreReviews(false);
    }
  }

  function handleSelectSlot(dayKey: string, slot: Slot) {
    setSelectedDay(dayKey);
    setSelectedSlotKey(`${slot.availability_id}:${slot.starts_at}`);
  }

  function handleBookTrial() {
    if (!teacher || !trialOffer || !selectedSlot || action.busy) return;
    void action.run(async () => {
      try {
        const saved = await action.send<EnrollmentRequest>('/student/enrollment-request', {
          method: 'POST',
          body: {
            course_id: trialOffer.course.id,
            mentor_id: teacher.id,
            request_kind: 'trial',
            initial_slot: {
              availability_id: selectedSlot.availability_id,
              starts_at: selectedSlot.starts_at,
            },
          },
        });
        invalidateFirstConversationCache();
        invalidateStudentPceRoadmapCache();
        if (saved.enrollment_id) {
          markStudentEnrolled(userId, { silent: true });
          if (saved.booked_lesson_id) {
            void navigate('/student', {
              replace: true,
              state: {
                trialBooked: {
                  lessonId: saved.booked_lesson_id,
                  startsAt: selectedSlot.starts_at,
                  teacherName: teacher.display_name,
                },
              },
            });
          } else {
            void navigate(
              '/student/lich-hoc?ho-so=' + encodeURIComponent(saved.enrollment_id) + '&dat=1',
              { replace: true },
            );
          }
        }
      } catch (caught) {
        if (caught instanceof ApiError && caught.code === 'SLOT_CONFLICT') {
          setSelectedSlotKey('');
          slotsLoad.reload();
        }
        throw caught;
      }
    });
  }

  return (
    <div className="flex flex-col gap-6" data-testid="student-teacher-detail-page">
      <div>
        <Link
          to={studentPreEnrollmentPath}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold text-primary transition-colors hover:bg-learner-accent-soft hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
        >
          <IconArrowLeft size={16} aria-hidden="true" />
          <span>Quay lại danh sách giáo viên</span>
        </Link>
      </div>

      {teacherLoad.result.state !== 'ready' || !teacher ? (
        <LoadState
          {...(teacherLoad.result.state === 'error' && {
            message: teacherLoad.result.message,
            retry: teacherLoad.reload,
          })}
        />
      ) : (
        <div className="grid grid-cols-1 items-start gap-7 lg:grid-cols-[minmax(0,1fr)_22.5rem]">
          {/* Left Scrollable Column — 7 Sections */}
          <article className="flex min-w-0 flex-col gap-6">
            {/* 1. Hero & Trust Highlights */}
            <section className="flex flex-col gap-5 rounded-2xl border border-border bg-card p-6 shadow-xs">
              <div className="flex flex-col items-start gap-5 sm:flex-row">
                {teacher.avatar_url ? (
                  <img
                    src={teacher.avatar_url}
                    alt={teacher.display_name}
                    className="h-32 w-32 shrink-0 rounded-2xl border border-border object-cover object-top bg-muted"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="inline-flex h-32 w-32 shrink-0 items-center justify-center rounded-2xl border border-primary/20 bg-learner-accent-soft text-2xl font-bold text-[color:var(--learner-accent-ink)]"
                  >
                    {getUserInitials(teacher.display_name, 'GV')}
                  </span>
                )}
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="m-0 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">
                      {teacher.display_name}
                    </h1>
                    <IconCircleCheck
                      size={22}
                      className="shrink-0 text-primary"
                      aria-hidden="true"
                    />
                  </div>
                  {teacher.headline && (
                    <p className="m-0 text-base font-medium leading-relaxed text-muted-foreground">
                      {teacher.headline}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-3.5 border-t border-border pt-4">
                <div className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-3">
                  <IconAward size={20} className="mt-0.5 text-primary" aria-hidden="true" />
                  <div className="flex flex-col gap-0.5">
                    <p className="m-0 text-sm font-semibold text-foreground">
                      {teacher.experience_years} năm kinh nghiệm giảng dạy
                    </p>
                    <p className="m-0 text-xs text-muted-foreground">
                      {normalizedCertifications.length > 0
                        ? `${normalizedCertifications.length} chứng chỉ chuyên môn đã được xác thực trên hệ thống.`
                        : 'Hướng dẫn lộ trình tiếng Anh 1–1 theo khung năng lực CEFR.'}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-3">
                  <IconShieldCheck size={20} className="mt-0.5 text-primary" aria-hidden="true" />
                  <div className="flex flex-col gap-0.5">
                    <p className="m-0 text-sm font-semibold text-foreground">
                      Học thử 1–1 miễn phí 0 ₫
                    </p>
                    <p className="m-0 text-xs text-muted-foreground">
                      Trải nghiệm {durationMinutes} phút kiểm tra phản xạ giao tiếp và chốt lộ trình
                      học cá nhân hóa.
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-[1.5rem_minmax(0,1fr)] items-start gap-3">
                  <IconBook size={20} className="mt-0.5 text-primary" aria-hidden="true" />
                  <div className="flex flex-col gap-0.5">
                    <p className="m-0 text-sm font-semibold text-foreground">
                      Giảng dạy tiếng Anh 1–1 trực tuyến
                    </p>
                    <p className="m-0 text-xs text-muted-foreground">
                      Phòng học tích hợp video trực tiếp, bảng trắng tương tác và ghi nhận tiến độ
                      sau buổi học.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* 2. About me */}
            <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6 shadow-xs">
              <h2 className="m-0 text-lg font-bold tracking-tight text-foreground">Giới thiệu</h2>
              <p className="m-0 whitespace-pre-wrap text-sm leading-7 text-foreground">
                {teacher.bio || 'Chưa có mô tả chi tiết.'}
              </p>
            </section>

            {/* 3. I speak */}
            {teacher.languages.length > 0 && (
              <section className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6 shadow-xs">
                <h2 className="m-0 text-lg font-bold tracking-tight text-foreground">
                  Ngôn ngữ giảng dạy
                </h2>
                <div className="flex flex-wrap gap-x-5 gap-y-2.5">
                  {teacher.languages.map((lang) => {
                    const lower = lang.toLowerCase();
                    const roleTag =
                      lower === 'en'
                        ? 'Ngôn ngữ giảng dạy'
                        : lower === 'vi'
                          ? 'Hỗ trợ giải thích'
                          : 'Ngôn ngữ giao tiếp';
                    return (
                      <div key={lang} className="inline-flex items-center gap-2 text-sm">
                        <span className="font-semibold text-foreground">{languageLabel(lang)}</span>
                        <span className="rounded-md bg-learner-accent-soft px-2 py-0.5 text-xs font-semibold text-[color:var(--learner-accent-ink)]">
                          {roleTag}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 4. What my students say */}
            <section
              className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-xs"
              data-testid="student-teacher-detail-reviews"
            >
              <h2 className="m-0 text-lg font-bold tracking-tight text-foreground">
                Đánh giá xác thực từ học viên
              </h2>
              {reviewsLoad.result.state === 'loading' ? (
                <LoadState />
              ) : allReviews.length === 0 ? (
                <p className="m-0 text-sm text-muted-foreground">
                  Chưa có nhận xét công khai nào từ học viên cho giáo viên này. Nhận xét chỉ hiển
                  thị từ học viên đã hoàn thành buổi học 1–1.
                </p>
              ) : (
                <div className="flex flex-col gap-5">
                  {syncedAvgRating !== null && (
                    <div className="grid grid-cols-1 items-center gap-5 border-b border-border pb-4 sm:grid-cols-[9.5rem_minmax(0,1fr)]">
                      <div className="flex flex-col gap-1.5">
                        <span className="text-4xl font-extrabold leading-none text-foreground tabular-nums">
                          {syncedAvgRating.toFixed(1)}
                        </span>
                        <StarRow rating={syncedAvgRating} size={16} />
                        <span className="text-xs text-muted-foreground tabular-nums">
                          {syncedReviewCount} đánh giá
                        </span>
                      </div>
                      <div className="flex flex-col gap-1.5" aria-label="Phân bố điểm đánh giá">
                        {reviewHistogram.map((bucket) => (
                          <div
                            key={bucket.star}
                            className="grid grid-cols-[1.1rem_minmax(0,1fr)_2.25rem] items-center gap-2.5 text-xs text-muted-foreground tabular-nums"
                          >
                            <span>{bucket.star}</span>
                            <div className="h-2 overflow-hidden rounded-full bg-muted">
                              <div
                                className="h-full rounded-full bg-primary"
                                style={{ width: `${bucket.percentage}%` }}
                              />
                            </div>
                            <span className="text-right">({bucket.count})</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <ol className="m-0 grid list-none grid-cols-1 gap-4 p-0 md:grid-cols-2">
                    {allReviews.map((review) => (
                      <li
                        key={review.id}
                        className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/30 p-4"
                      >
                        <div className="flex items-center gap-3">
                          <span
                            aria-hidden="true"
                            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-learner-accent-soft text-xs font-bold text-[color:var(--learner-accent-ink)]"
                          >
                            {getUserInitials(review.reviewer_name, 'HV')}
                          </span>
                          <div className="min-w-0">
                            <p className="m-0 truncate text-sm font-semibold text-foreground">
                              {review.reviewer_name}
                            </p>
                            <p className="m-0 text-xs text-muted-foreground tabular-nums">
                              {calendarDate(review.created_at)}
                            </p>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <StarRow rating={review.satisfaction} size={13} />
                          <span className="text-xs font-medium text-muted-foreground tabular-nums">
                            {review.satisfaction}/5 · Phù hợp {review.content_fit}/5
                          </span>
                        </div>
                        {review.comment && (
                          <p className="m-0 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                            {review.comment}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>

                  {reviewsNextCursor && (
                    <div>
                      <button
                        type="button"
                        disabled={loadingMoreReviews}
                        onClick={() => void handleLoadMoreReviews()}
                        className="inline-flex min-h-11 items-center justify-center rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                      >
                        {loadingMoreReviews ? 'Đang tải thêm…' : 'Xem thêm đánh giá'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 5. Schedule — Interactive 7-Column Grid */}
            <section
              className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-xs"
              data-testid="student-teacher-detail-schedule"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <IconCalendarEvent size={20} className="text-primary" aria-hidden="true" />
                  <h2 className="m-0 text-lg font-bold tracking-tight text-foreground">
                    Khung giờ trống 7 ngày tới
                  </h2>
                </div>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {timezoneDisplayLabel(viewerTimezone)} · {durationMinutes} phút/buổi
                </span>
              </div>

              {slotsLoad.result.state === 'loading' ? (
                <LoadState />
              ) : groupedDays.length === 0 ? (
                <p className="m-0 text-sm text-muted-foreground">
                  Giáo viên hiện chưa mở khung giờ trống nào trong 7 ngày tới. Bạn có thể quay lại
                  chọn giáo viên khác có lịch phù hợp.
                </p>
              ) : (
                <>
                  <div
                    className="grid grid-cols-2 gap-2 sm:grid-cols-4 md:grid-cols-7"
                    data-testid="student-detail-schedule-grid"
                  >
                    {sevenDayColumns.map((col) => {
                      const visibleSlots = scheduleExpanded ? col.slots : col.slots.slice(0, 6);
                      const dayLabel = fullDayInTimezone(col.dayKey, viewerTimezone);
                      return (
                        <div
                          key={col.dayKey}
                          className={cn(
                            'flex min-w-0 flex-col items-center gap-2 border-t-[3px] pt-2.5',
                            col.slots.length > 0 ? 'border-t-primary' : 'border-t-border',
                          )}
                        >
                          <div className="flex flex-col items-center text-center" title={dayLabel}>
                            <span className="text-xs font-bold text-foreground">
                              {shortWeekdayInTimezone(col.dayKey, viewerTimezone)}
                            </span>
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {col.dayKey.slice(8, 10)}/{col.dayKey.slice(5, 7)}
                            </span>
                          </div>
                          {visibleSlots.length === 0 ? (
                            <span
                              className="py-2 text-xs text-muted-foreground"
                              aria-label="Không có khung giờ trống"
                            >
                              —
                            </span>
                          ) : (
                            <div
                              className={cn(
                                'flex w-full flex-col gap-1.5',
                                scheduleExpanded && 'max-h-72 overflow-y-auto pr-0.5',
                              )}
                            >
                              {visibleSlots.map((slot) => {
                                const key = `${slot.availability_id}:${slot.starts_at}`;
                                const isChosen =
                                  selectedSlot &&
                                  `${selectedSlot.availability_id}:${selectedSlot.starts_at}` ===
                                    key;
                                return (
                                  <button
                                    key={key}
                                    type="button"
                                    aria-pressed={Boolean(isChosen)}
                                    data-testid="student-detail-schedule-slot"
                                    title={`${dayLabel} · ${timeRangeInTimezone(slot.starts_at, slot.ends_at, viewerTimezone)}`}
                                    onClick={() => handleSelectSlot(col.dayKey, slot)}
                                    className={cn(
                                      'inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-lg border px-1.5 py-1 text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                                      isChosen
                                        ? 'border-primary bg-primary text-primary-foreground shadow-xs'
                                        : 'border-transparent bg-transparent text-foreground underline decoration-border underline-offset-4 hover:bg-learner-accent-soft hover:text-[color:var(--learner-accent-ink)] hover:decoration-primary',
                                    )}
                                  >
                                    {timeLabelInTimezone(slot.starts_at, viewerTimezone)}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {hasCollapsedSlots && (
                    <div className="flex justify-center pt-1">
                      <button
                        type="button"
                        aria-expanded={scheduleExpanded}
                        onClick={() => setScheduleExpanded((prev) => !prev)}
                        className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-border bg-card px-5 py-2 text-sm font-semibold text-foreground transition-colors hover:border-primary/40 hover:bg-learner-accent-soft hover:text-[color:var(--learner-accent-ink)] focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {scheduleExpanded ? 'Thu gọn lịch trống' : 'Xem toàn bộ lịch'}
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>

            {/* 6. Resume / Certifications */}
            {normalizedCertifications.length > 0 && (
              <section
                className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-6 shadow-xs"
                data-testid="student-teacher-detail-certifications"
              >
                <h2 className="m-0 text-lg font-bold tracking-tight text-foreground">
                  Chứng chỉ &amp; Hồ sơ
                </h2>
                <div className="flex gap-6 border-b border-border">
                  <span className="-mb-px border-b-2 border-primary pb-2.5 text-sm font-bold text-foreground">
                    Chứng chỉ chuyên môn
                  </span>
                </div>
                <ul className="m-0 flex list-none flex-col gap-4 p-0">
                  {normalizedCertifications.map((cert, idx) => (
                    <li
                      key={`${cert.title}-${idx}`}
                      className="grid grid-cols-1 gap-1 sm:grid-cols-[6.5rem_minmax(0,1fr)] sm:gap-5"
                    >
                      <span className="text-sm font-semibold text-muted-foreground tabular-nums">
                        {cert.year ?? 'Đã cấp'}
                      </span>
                      <div className="flex flex-col gap-1">
                        <span className="text-sm text-foreground">
                          <strong className="font-semibold">{cert.title}</strong>
                          {cert.issuer ? ` — ${cert.issuer}` : ''}
                          {cert.year ? ` (${cert.year})` : ''}
                        </span>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-primary">
                          <IconCircleCheck size={15} aria-hidden="true" />
                          Chứng chỉ đã xác thực
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {/* 7. My specialties — Accordion */}
            {teacher.specialties && (
              <section
                className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-6 shadow-xs"
                data-testid="student-teacher-detail-specialties"
              >
                <h2 className="m-0 text-lg font-bold tracking-tight text-foreground">
                  Chuyên môn giảng dạy
                </h2>
                {specialtyTags.length > 0 ? (
                  <div className="flex flex-col divide-y divide-border">
                    {specialtyTags.map((tag, idx) => (
                      <details key={tag} className="group" open={idx === 0}>
                        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 py-3 text-sm font-semibold text-foreground [&::-webkit-details-marker]:hidden">
                          <span>{tag}</span>
                          <IconChevronDown
                            size={18}
                            className="shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                            aria-hidden="true"
                          />
                        </summary>
                        <p className="m-0 pb-3.5 text-sm leading-relaxed text-muted-foreground">
                          {describeTeacherSpecialty(tag)}
                        </p>
                      </details>
                    ))}
                  </div>
                ) : (
                  <p className="m-0 text-sm text-foreground">{teacher.specialties}</p>
                )}
              </section>
            )}
          </article>

          {/* Right Sticky Booking Card (Logged-In Student Trial Booking) */}
          <aside
            aria-label="Đặt buổi học thử 1–1 với giáo viên"
            data-testid="student-teacher-detail-sticky"
            className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm lg:sticky lg:top-20"
          >
            <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-border bg-muted">
              {introEmbedUrl ? (
                <iframe
                  src={introEmbedUrl}
                  title={`Video giới thiệu ${teacher.display_name}`}
                  className="h-full w-full border-0"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                />
              ) : teacher.avatar_url ? (
                <img
                  src={teacher.avatar_url}
                  alt=""
                  className="h-full w-full object-cover [object-position:50%_20%]"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center bg-learner-accent-soft text-3xl font-extrabold text-[color:var(--learner-accent-ink)]">
                  {getUserInitials(teacher.display_name, 'GV')}
                </div>
              )}
              <span className="absolute bottom-2.5 left-2.5 rounded-full bg-neutral-950/80 px-2.5 py-1 text-xs font-semibold text-white backdrop-blur-xs">
                Học thử 1–1 miễn phí · 0 ₫
              </span>
            </div>

            {safeVideo && !introEmbedUrl && (
              <div>
                <a
                  href={safeVideo.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-describedby={videoNewTabHintId}
                  className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-primary hover:underline"
                >
                  <IconPlayerPlay size={15} aria-hidden="true" />
                  <span>Xem video giới thiệu ({safeVideo.host})</span>
                </a>
                <span id={videoNewTabHintId} className="sr-only">
                  Mở liên kết video trong thẻ mới
                </span>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 border-y border-border py-3">
              {syncedAvgRating !== null ? (
                <>
                  <div className="flex flex-col gap-0.5">
                    <span className="inline-flex items-center gap-1 text-base font-extrabold text-foreground tabular-nums">
                      <IconStarFilled size={14} className="text-primary" aria-hidden="true" />
                      {syncedAvgRating.toFixed(1)}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      {syncedReviewCount} đánh giá
                    </span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-base font-extrabold text-foreground tabular-nums">
                      {teacher.experience_years} năm
                    </span>
                    <span className="text-[11px] text-muted-foreground">Kinh nghiệm</span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-base font-extrabold text-foreground tabular-nums">
                      0 ₫
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Học thử {durationMinutes}p
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-base font-extrabold text-foreground tabular-nums">
                      {teacher.experience_years} năm
                    </span>
                    <span className="text-[11px] text-muted-foreground">Kinh nghiệm</span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-base font-extrabold text-foreground tabular-nums">
                      {durationMinutes} phút
                    </span>
                    <span className="text-[11px] text-muted-foreground">Buổi học 1–1</span>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-base font-extrabold text-foreground tabular-nums">
                      0 ₫
                    </span>
                    <span className="text-[11px] text-muted-foreground">Buổi học thử</span>
                  </div>
                </>
              )}
            </div>

            {trialUsed ? (
              <div className="flex flex-col gap-2.5">
                <p className="m-0 text-xs text-muted-foreground">
                  Bạn đã sử dụng 1 buổi học thử 1–1 miễn phí. Xem các gói học chính thức để đăng ký
                  đồng hành cùng giáo viên.
                </p>
                <Link
                  to={studentPreEnrollmentCatalogPath}
                  className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span>Xem các gói học chính thức</span>
                  <IconArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {activeDayGroup && selectedSlot && (
                  <div className="flex flex-col gap-1 rounded-xl border border-primary/25 bg-learner-accent-soft p-3">
                    <span className="text-[11px] font-bold tracking-wide text-[color:var(--learner-accent-ink)] uppercase">
                      Khung giờ đã chọn
                    </span>
                    <span className="text-sm font-bold text-foreground tabular-nums">
                      {formatCompactTrialDay(activeDayGroup.dayKey, viewerTimezone)} ·{' '}
                      {timeRangeInTimezone(
                        selectedSlot.starts_at,
                        selectedSlot.ends_at,
                        viewerTimezone,
                      )}
                    </span>
                    <span className="text-[11px] text-muted-foreground">
                      Bấm vào bất kỳ giờ trống nào ở bảng 7 ngày bên trái để đổi giờ.
                    </span>
                  </div>
                )}

                {action.error && <Notice error>{action.error}</Notice>}

                <button
                  type="button"
                  data-testid="student-detail-book-trial"
                  disabled={action.busy || !trialOffer || !selectedSlot}
                  onClick={handleBookTrial}
                  className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-xs transition-opacity hover:opacity-95 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <span>
                    {action.busy
                      ? 'Đang đặt lịch học thử…'
                      : selectedSlot && activeDayGroup
                        ? `Đặt buổi học thử · ${formatCompactTrialDay(activeDayGroup.dayKey, viewerTimezone)} ${timeLabelInTimezone(selectedSlot.starts_at, viewerTimezone)}`
                        : 'Chọn khung giờ để đặt lịch'}
                  </span>
                  <IconArrowRight size={16} aria-hidden="true" />
                </button>

                <button
                  type="button"
                  data-testid="student-detail-open-popup"
                  disabled={action.busy || !trialOffer || slots.length === 0}
                  onClick={() => setBookingPopupOpen(true)}
                  className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl border border-primary/35 bg-learner-accent-soft px-4 py-2 text-xs font-semibold text-[color:var(--learner-accent-ink)] transition-colors hover:border-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Chọn lịch theo tuần (Sáng / Chiều / Tối)
                </button>

                <Link
                  to={studentPreEnrollmentPath}
                  className="inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-border bg-card px-4 py-2 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  So sánh giáo viên khác
                </Link>
              </div>
            )}

            <div className="flex flex-col gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
              <div className="flex items-start gap-2">
                <IconWorld size={15} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                <span>Múi giờ: {timezoneDisplayLabel(teacher.timezone)}</span>
              </div>
              <div className="flex items-start gap-2">
                <IconVideo size={15} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                <span>Lớp trực tuyến 1–1 tích hợp video &amp; bảng trắng</span>
              </div>
              <div className="flex items-start gap-2">
                <IconClock size={15} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                <span>Hỗ trợ chọn lịch linh hoạt 7 ngày trong tuần</span>
              </div>
            </div>
          </aside>
        </div>
      )}

      {bookingPopupOpen && teacher && trialOffer && (
        <BookTrialSlotModal
          key={teacher.id}
          teacher={teacher}
          courseId={trialOffer.course.id}
          durationMinutes={durationMinutes}
          userId={userId}
          initialDay={activeDayGroup?.dayKey}
          initialSlotKey={
            selectedSlot ? `${selectedSlot.availability_id}:${selectedSlot.starts_at}` : undefined
          }
          onClose={() => setBookingPopupOpen(false)}
        />
      )}
    </div>
  );
}
