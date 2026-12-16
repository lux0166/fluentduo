import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { IconArrowRight, IconRefresh } from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Output, Slot } from './api';
import { loadScheduleLimits, resolveSlotQueryRangeMs } from './availability-data';
import {
  getUserTimezone,
  timeLabelInTimezone,
  timeRangeInTimezone,
  timezoneDisplayLabel,
  VIETNAM_TIMEZONE,
} from './dates';
import { invalidateFirstConversationCache } from './first-conversation-data';
import { invalidateStudentPceRoadmapCache } from './pce/pce-data';
import { markStudentEnrolled } from './student-enrollment-gate';
import {
  TICKET_STATUS_LABELS,
  TICKET_STATUS_VARIANT,
  type SupportTicketDetail,
  type SupportTicketPage,
} from './support-tickets';
import {
  formatCompactTrialDay,
  formatTeacherSlotAvailability,
  groupSlotsByDay,
  rankTeachersForPlacement,
  resolvePreferredTeacherId,
  type PlacementTarget,
  type TrialOfferResult,
} from './trial-offer';
import {
  extractTeacherSpecialtyTags,
  formatTeacherLanguages,
  TeacherAvatar,
} from './components/teacher-avatar';
import { cn } from './lib/utils';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Skeleton } from './components/ui/skeleton';
import { Textarea } from './components/ui/textarea';
import { Notice } from './ui';

type StudentCatalog = Output<'/api/v1/student/catalog'>;
type CatalogCourse = StudentCatalog['items'][number];
type TeacherOption = Output<'/api/v1/teachers'>['items'][number];
type EnrollmentRequest = Output<'/api/v1/student/enrollment-request', 'post', 201>;

const TEACHER_FILTER_OPTIONS = [
  { id: 'all', label: 'Tất cả', pattern: null },
  { id: 'ielts', label: 'IELTS / TOEIC', pattern: /ielts|toeic|học thuật/i },
  {
    id: 'career',
    label: 'Công việc',
    pattern: /công sở|công việc|phỏng vấn|doanh nghiệp|quản lý|thuyết trình|đàm phán|\bit\b/i,
  },
  {
    id: 'comm',
    label: 'Giao tiếp',
    pattern: /giao tiếp|hằng ngày|du lịch|đời sống|nền tảng|mất gốc/i,
  },
  { id: 'pronun', label: 'Phát âm', pattern: /phát âm|shadowing/i },
] as const;

type TeacherFilterId = (typeof TEACHER_FILTER_OPTIONS)[number]['id'];

export function filterRankedTeachersBySpecialty<
  T extends { display_name: string; headline?: string | null; specialties?: string; bio?: string },
>(ranked: readonly { teacher: T; matched: boolean }[], filterId: TeacherFilterId) {
  const option = TEACHER_FILTER_OPTIONS.find((item) => item.id === filterId);
  if (!option || !option.pattern) return ranked;
  const regex = option.pattern;
  return ranked.filter(({ teacher }) =>
    regex.test(`${teacher.headline ?? ''} ${teacher.specialties ?? ''} ${teacher.bio ?? ''}`),
  );
}

const TRIAL_SCHEDULE_BODY_PREFIX = 'Khung giờ rảnh mong muốn cho buổi học thử 1-1: ';

function formatTrialScheduleDisplay(rawBody: string): string {
  return rawBody.startsWith(TRIAL_SCHEDULE_BODY_PREFIX)
    ? rawBody.slice(TRIAL_SCHEDULE_BODY_PREFIX.length).trim()
    : rawBody;
}

function formatFriendlyTimezone(tz: string): string {
  return tz === VIETNAM_TIMEZONE ? 'Giờ Việt Nam (GMT+7)' : timezoneDisplayLabel(tz);
}

export function TrialZeroSlotSupportCard({
  userId,
  onRecheck,
  rechecking = false,
}: {
  userId: string;
  onRecheck: () => void;
  rechecking?: boolean | undefined;
}) {
  const [preferredTime, setPreferredTime] = useState('');
  const [createdTicketId, setCreatedTicketId] = useState<string | null>(null);
  const submitAction = useAction();

  const ticketsLoad = useLoad(
    `trial-zero-slot-tickets:${userId}`,
    (signal) =>
      request<SupportTicketPage>('/support-tickets?category=scheduling&limit=5', { signal }).catch(
        () => ({ items: [], next_cursor: null }),
      ),
    { retainOnReload: true },
  );

  const openTicket = useMemo(() => {
    if (ticketsLoad.result.state !== 'ready') return null;
    const items = ticketsLoad.result.data.items;
    if (createdTicketId) {
      const created = items.find((item) => item.id === createdTicketId);
      if (created && created.status !== 'closed') return created;
    }
    return items.find((item) => item.status !== 'closed') ?? null;
  }, [ticketsLoad.result, createdTicketId]);

  const activeTicketId = openTicket?.id ?? createdTicketId;

  const detailLoad = useLoad(
    activeTicketId
      ? `trial-zero-slot-ticket-detail:${activeTicketId}`
      : 'trial-zero-slot-ticket:none',
    async (signal) => {
      if (!activeTicketId) return null as SupportTicketDetail | null;
      return request<SupportTicketDetail>(
        `/support-tickets/${encodeURIComponent(activeTicketId)}`,
        { signal },
      ).catch(() => null);
    },
    { retainOnReload: true },
  );

  const detail = detailLoad.result.state === 'ready' ? detailLoad.result.data : null;
  const latestStaffReply = useMemo(() => {
    if (!detail?.messages?.length) return null;
    const staffReplies = detail.messages.filter((msg) => msg.author_id !== userId);
    return staffReplies.length > 0 ? staffReplies[staffReplies.length - 1] : null;
  }, [detail, userId]);

  const requesterMessage = useMemo(() => {
    if (!detail?.messages?.length) return null;
    return detail.messages.find((msg) => msg.author_id === userId) ?? null;
  }, [detail, userId]);

  function handleSubmitRequest(event: React.FormEvent) {
    event.preventDefault();
    const note = preferredTime.trim();
    if (!note) return;
    void submitAction.run(async () => {
      const saved = await submitAction.send<{ id: string }>(
        '/support-tickets',
        {
          method: 'POST',
          body: {
            category: 'scheduling',
            priority: 'normal',
            subject: 'Hỗ trợ xếp lịch buổi học thử 1-1',
            body: `${TRIAL_SCHEDULE_BODY_PREFIX}${note}`,
            requester_role: 'student',
          },
        },
        true,
      );
      setCreatedTicketId(saved.id);
      setPreferredTime('');
      ticketsLoad.reload();
    });
  }

  return (
    <div
      data-testid="trial-no-slots-support"
      className="flex flex-1 flex-col justify-between gap-4"
    >
      {openTicket || detail ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 text-sm font-semibold text-foreground">Đã gửi yêu cầu xếp lịch thử</p>
            <Badge variant={TICKET_STATUS_VARIANT[openTicket?.status ?? detail?.status ?? 'open']}>
              {TICKET_STATUS_LABELS[openTicket?.status ?? detail?.status ?? 'open']}
            </Badge>
          </div>

          <p className="m-0 text-xs text-muted-foreground tabular-nums">
            Mã yêu cầu:{' '}
            <strong className="font-medium text-foreground">
              {openTicket?.ticket_code ?? detail?.ticket_code}
            </strong>
          </p>

          {requesterMessage && (
            <div className="rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs text-foreground">
              <p className="m-0 font-medium text-muted-foreground">Khung giờ bạn đã gửi</p>
              <p className="mt-1 mb-0 leading-relaxed">
                {formatTrialScheduleDisplay(requesterMessage.body)}
              </p>
            </div>
          )}

          {latestStaffReply ? (
            <div
              data-testid="trial-support-staff-reply"
              className="rounded-lg border border-primary/30 bg-learner-accent-soft/50 px-3 py-2.5 text-xs text-foreground"
            >
              <p className="m-0 font-semibold text-foreground">
                Phản hồi từ {latestStaffReply.author_name}
              </p>
              <p className="mt-1 mb-0 leading-relaxed">{latestStaffReply.body}</p>
            </div>
          ) : (
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              Trung tâm sẽ mở khung giờ phù hợp và phản hồi ngay tại đây.
            </p>
          )}
        </div>
      ) : (
        <form className="flex flex-col gap-3" onSubmit={handleSubmitRequest}>
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            Hiện chưa có khung giờ trống. Để lại thời gian bạn rảnh để trung tâm xếp giáo viên phù
            hợp.
          </p>

          <div className="flex flex-col gap-1.5">
            <label
              htmlFor="trial-preferred-schedule"
              className="text-xs font-medium text-foreground"
            >
              Khung giờ bạn rảnh
            </label>
            <Textarea
              id="trial-preferred-schedule"
              rows={2}
              value={preferredTime}
              disabled={submitAction.busy}
              placeholder="Ví dụ: Tối thứ 3, thứ 5 sau 19:00 hoặc sáng cuối tuần"
              onChange={(event) => {
                setPreferredTime(event.target.value);
                submitAction.clearError();
              }}
            />
          </div>

          {submitAction.error && <Notice error>{submitAction.error}</Notice>}

          <Button
            type="submit"
            size="sm"
            className="min-h-11 w-full font-medium"
            disabled={submitAction.busy || !preferredTime.trim()}
          >
            {submitAction.busy ? 'Đang gửi yêu cầu…' : 'Nhờ trung tâm xếp lịch'}
          </Button>
        </form>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--pce-hairline)] pt-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11 font-medium"
          disabled={rechecking}
          onClick={() => {
            ticketsLoad.reload();
            detailLoad.reload();
            onRecheck();
          }}
        >
          <IconRefresh data-icon="inline-start" stroke={1.8} aria-hidden="true" />
          <span>{rechecking ? 'Đang kiểm tra…' : 'Kiểm tra lại lịch trống'}</span>
        </Button>
      </div>
    </div>
  );
}

export function InlineTrialBookingPanel({
  offer,
  userId,
  placement,
}: {
  offer: TrialOfferResult<CatalogCourse>;
  userId: string;
  placement: PlacementTarget;
}) {
  const navigate = useNavigate();
  const durationMinutes = offer.course.lesson_duration_minutes ?? 60;
  const viewerTimezone = getUserTimezone();
  const [selectedTeacherId, setSelectedTeacherId] = useState('');
  const [specialtyFilter, setSpecialtyFilter] = useState<TeacherFilterId>('all');
  const [selectedDay, setSelectedDay] = useState('');
  const [selectedSlotKey, setSelectedSlotKey] = useState('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const action = useAction();

  const teachersLoad = useLoad(
    `inline-trial-teachers:${userId}:${durationMinutes}:${reloadNonce}`,
    async (signal) => {
      const [teachers, limits] = await Promise.all([
        collectPages<TeacherOption>(
          '/teachers',
          { first_purchase: 'true', duration_minutes: String(durationMinutes) },
          signal,
        ),
        loadScheduleLimits(signal).catch(() => null),
      ]);
      return {
        teachers: teachers.filter((teacher) => teacher.id !== userId),
        maxRangeMs: resolveSlotQueryRangeMs(limits),
      };
    },
    { retainOnReload: true },
  );

  const teachers = useMemo(
    () => (teachersLoad.result.state === 'ready' ? teachersLoad.result.data.teachers : []),
    [teachersLoad.result],
  );
  const maxRangeMs =
    teachersLoad.result.state === 'ready' ? teachersLoad.result.data.maxRangeMs : null;

  const rankedTeachers = useMemo(
    () => rankTeachersForPlacement(teachers, placement),
    [teachers, placement],
  );

  const visibleTeachers = useMemo(
    () => filterRankedTeachersBySpecialty(rankedTeachers, specialtyFilter),
    [rankedTeachers, specialtyFilter],
  );

  const hasKnownCounts = useMemo(
    () =>
      teachers.length > 0 &&
      teachers.every((teacher) => typeof teacher.upcoming_slots_count === 'number'),
    [teachers],
  );

  const allTeachersEmptyByMetadata =
    teachersLoad.result.state === 'ready' &&
    (teachers.length === 0 ||
      (hasKnownCounts && teachers.every((teacher) => (teacher.upcoming_slots_count ?? 0) === 0)));

  useEffect(() => {
    if (teachersLoad.result.state !== 'ready') return;
    const nextTeacherId = resolvePreferredTeacherId(rankedTeachers, selectedTeacherId);
    if (nextTeacherId !== selectedTeacherId) {
      setSelectedTeacherId(nextTeacherId);
    }
  }, [rankedTeachers, selectedTeacherId, teachersLoad.result.state]);

  const selectedTeacher = teachers.find((teacher) => teacher.id === selectedTeacherId) ?? null;

  const slotsLoad = useLoad(
    selectedTeacherId && maxRangeMs !== null && !allTeachersEmptyByMetadata
      ? `inline-trial-slots:${selectedTeacherId}:${durationMinutes}:${maxRangeMs}:${reloadNonce}`
      : 'inline-trial-slots:skip',
    (signal) => {
      if (!selectedTeacherId || maxRangeMs === null || allTeachersEmptyByMetadata) {
        return Promise.resolve<Slot[]>([]);
      }
      const now = new Date();
      const query = new URLSearchParams({
        teacher_id: selectedTeacherId,
        duration_minutes: String(durationMinutes),
        from: now.toISOString(),
        to: new Date(now.getTime() + maxRangeMs).toISOString(),
      });
      return request<Slot[]>('/lesson-slots?' + query.toString(), { signal });
    },
    { retainOnReload: true },
  );

  const dayGroups = useMemo(
    () =>
      slotsLoad.result.state === 'ready' && Array.isArray(slotsLoad.result.data)
        ? groupSlotsByDay(slotsLoad.result.data, viewerTimezone, 7)
        : [],
    [slotsLoad.result, viewerTimezone],
  );

  useEffect(() => {
    if (dayGroups.length === 0) {
      if (selectedDay) setSelectedDay('');
      if (selectedSlotKey) setSelectedSlotKey('');
      return;
    }
    const activeGroup = dayGroups.find((group) => group.dayKey === selectedDay) ?? dayGroups[0];
    if (!activeGroup) return;
    if (activeGroup.dayKey !== selectedDay) {
      setSelectedDay(activeGroup.dayKey);
    }
    const stillValid = activeGroup.slots.some(
      (slot) => `${slot.availability_id}:${slot.starts_at}` === selectedSlotKey,
    );
    if (!stillValid) {
      const first = activeGroup.slots[0];
      setSelectedSlotKey(first ? `${first.availability_id}:${first.starts_at}` : '');
    }
  }, [dayGroups, selectedDay, selectedSlotKey]);

  const activeDayGroup = dayGroups.find((group) => group.dayKey === selectedDay) ?? dayGroups[0];
  const selectedSlot =
    activeDayGroup?.slots.find(
      (slot) => `${slot.availability_id}:${slot.starts_at}` === selectedSlotKey,
    ) ?? null;

  const fallbackAllZero =
    teachersLoad.result.state === 'ready' &&
    !allTeachersEmptyByMetadata &&
    slotsLoad.result.state === 'ready' &&
    dayGroups.length === 0 &&
    !teachers.some(
      (teacher) => teacher.id !== selectedTeacherId && (teacher.upcoming_slots_count ?? 1) > 0,
    );

  function handleRecheck() {
    action.clearError();
    setReloadNonce((n) => n + 1);
  }

  function handleBookTrial() {
    if (!selectedTeacher || !selectedSlot || action.busy) return;
    void action.run(async () => {
      try {
        const saved = await action.send<EnrollmentRequest>(
          '/student/enrollment-request',
          {
            method: 'POST',
            body: {
              course_id: offer.course.id,
              mentor_id: selectedTeacher.id,
              request_kind: 'trial',
              initial_slot: {
                availability_id: selectedSlot.availability_id,
                starts_at: selectedSlot.starts_at,
              },
            },
          },
          true,
        );
        invalidateFirstConversationCache();
        invalidateStudentPceRoadmapCache();
        markStudentEnrolled(userId, { silent: true });
        if (saved.booked_lesson_id) {
          void navigate('/student', {
            replace: true,
            state: {
              trialBooked: {
                lessonId: saved.booked_lesson_id,
                startsAt: selectedSlot.starts_at,
                teacherName: selectedTeacher.display_name,
              },
            },
          });
        } else if (saved.enrollment_id) {
          void navigate(
            '/student/lich-hoc?ho-so=' + encodeURIComponent(saved.enrollment_id) + '&dat=1',
            { replace: true },
          );
        }
      } catch (error) {
        setReloadNonce((n) => n + 1);
        throw error;
      }
    });
  }

  return (
    <section
      data-testid="trial-offer-card"
      aria-label="Đặt buổi học thử miễn phí"
      className="flex min-w-0 flex-col bg-card"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[color:var(--pce-hairline)] p-5 sm:p-6">
        <h2 className="m-0 text-base font-semibold tracking-tight text-foreground sm:text-lg">
          Đặt buổi học thử miễn phí
        </h2>
        <span className="shrink-0 text-xs font-medium text-muted-foreground tabular-nums">
          1–1 · {durationMinutes} phút · 0 ₫
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-5 p-5 sm:p-6">
        {teachersLoad.result.state === 'loading' ? (
          <div className="flex flex-col gap-3" aria-busy="true">
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : teachersLoad.result.state === 'error' ? (
          <div className="flex flex-col gap-3">
            <Notice error>{teachersLoad.result.message}</Notice>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 self-start font-medium"
              onClick={handleRecheck}
            >
              Thử lại
            </Button>
          </div>
        ) : allTeachersEmptyByMetadata || fallbackAllZero ? (
          <TrialZeroSlotSupportCard
            userId={userId}
            onRecheck={handleRecheck}
            rechecking={teachersLoad.result.state !== 'ready'}
          />
        ) : (
          <>
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold tracking-tight text-foreground">
                  Chọn giáo viên 1–1
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  {visibleTeachers.length === rankedTeachers.length
                    ? `${rankedTeachers.length} giáo viên`
                    : `${visibleTeachers.length}/${rankedTeachers.length} giáo viên`}
                </span>
              </div>

              {rankedTeachers.length >= 4 && (
                <div
                  role="group"
                  aria-label="Lọc giáo viên theo chuyên môn"
                  className="flex flex-wrap gap-1.5"
                >
                  {TEACHER_FILTER_OPTIONS.map((opt) => {
                    const active = opt.id === specialtyFilter;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setSpecialtyFilter(opt.id)}
                        className={cn(
                          'inline-flex min-h-11 cursor-pointer items-center rounded-full border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                          active
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-card text-foreground hover:bg-muted/60',
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {visibleTeachers.length === 0 ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
                  <span>Chưa có giáo viên khớp bộ lọc này.</span>
                  <button
                    type="button"
                    onClick={() => setSpecialtyFilter('all')}
                    className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-primary underline underline-offset-4"
                  >
                    Xem tất cả
                  </button>
                </div>
              ) : (
                <div
                  role="group"
                  aria-label="Chọn giáo viên học thử"
                  className={cn(
                    'flex flex-col gap-2.5',
                    visibleTeachers.length > 3 && 'max-h-[410px] overflow-y-auto pr-1.5',
                  )}
                >
                  {visibleTeachers.map(({ teacher, matched }) => {
                    const isSelected = teacher.id === selectedTeacherId;
                    const slotCount = teacher.upcoming_slots_count;
                    const hasCount = typeof slotCount === 'number';
                    const noSlots = hasCount && slotCount === 0;
                    const tags = extractTeacherSpecialtyTags(teacher.specialties, 3);
                    const languagesText = formatTeacherLanguages(teacher.languages);
                    const metaItems: string[] = [];
                    if (typeof teacher.avg_rating === 'number') {
                      metaItems.push(
                        teacher.review_count
                          ? `★ ${teacher.avg_rating.toFixed(1)} (${teacher.review_count})`
                          : `★ ${teacher.avg_rating.toFixed(1)}`,
                      );
                    }
                    if (
                      typeof teacher.experience_years === 'number' &&
                      teacher.experience_years > 0
                    ) {
                      metaItems.push(`${teacher.experience_years} năm KN`);
                    }
                    if (languagesText) {
                      metaItems.push(languagesText);
                    }
                    return (
                      <button
                        key={teacher.id}
                        type="button"
                        disabled={action.busy || noSlots}
                        aria-pressed={isSelected}
                        data-testid={`trial-teacher-option-${teacher.id}`}
                        onClick={() => {
                          setSelectedTeacherId(teacher.id);
                          setSelectedDay('');
                          setSelectedSlotKey('');
                          action.clearError();
                        }}
                        className={cn(
                          'flex min-h-11 w-full shrink-0 min-w-0 cursor-pointer items-start gap-3.5 rounded-xl border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
                          isSelected
                            ? 'border-primary bg-learner-accent-soft/50 text-foreground ring-1 ring-primary/20'
                            : 'border-border bg-card text-foreground hover:border-primary/40 hover:bg-muted/40',
                        )}
                      >
                        <TeacherAvatar
                          name={teacher.display_name}
                          avatarUrl={teacher.avatar_url}
                          size="lg"
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-semibold text-foreground">
                                {teacher.display_name}
                              </span>
                              {matched && (
                                <span className="shrink-0 rounded-full bg-learner-accent-soft px-2 py-0.5 text-[11px] font-semibold text-[color:var(--learner-accent-ink)]">
                                  Phù hợp
                                </span>
                              )}
                            </div>
                            {hasCount && (
                              <span
                                className={cn(
                                  'shrink-0 text-xs tabular-nums',
                                  noSlots
                                    ? 'text-muted-foreground'
                                    : isSelected
                                      ? 'font-semibold text-[color:var(--learner-accent-ink)]'
                                      : 'font-medium text-primary',
                                )}
                              >
                                {formatTeacherSlotAvailability(slotCount)}
                              </span>
                            )}
                          </div>

                          {metaItems.length > 0 && (
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {metaItems.join(' · ')}
                            </span>
                          )}

                          {teacher.headline && (
                            <span className="line-clamp-1 text-xs font-medium text-foreground/90">
                              {teacher.headline}
                            </span>
                          )}

                          {tags.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {tags.map((tag) => (
                                <span
                                  key={tag}
                                  className="rounded-md bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
                                >
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}

                          {teacher.bio && (
                            <span className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                              {teacher.bio}
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">Khung giờ rảnh</span>
                <span className="text-[11px] text-muted-foreground">
                  {formatFriendlyTimezone(viewerTimezone)}
                </span>
              </div>

              {slotsLoad.result.state === 'loading' ? (
                <div className="flex flex-col gap-2" aria-busy="true">
                  <Skeleton className="h-11 w-full" />
                  <Skeleton className="h-20 w-full" />
                </div>
              ) : slotsLoad.result.state === 'error' ? (
                <div className="flex flex-col gap-2">
                  <Notice error>{slotsLoad.result.message}</Notice>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="min-h-11 self-start font-medium"
                    onClick={handleRecheck}
                  >
                    Tải lại khung giờ
                  </Button>
                </div>
              ) : dayGroups.length === 0 ? (
                <p className="m-0 text-xs text-muted-foreground">
                  Giáo viên này tạm hết lịch trống. Chọn giáo viên khác phía trên.
                </p>
              ) : (
                <>
                  <div
                    role="group"
                    aria-label="Chọn ngày học thử"
                    className="flex flex-wrap gap-1.5"
                  >
                    {dayGroups.map((group) => {
                      const isSelected = group.dayKey === activeDayGroup?.dayKey;
                      return (
                        <button
                          key={group.dayKey}
                          type="button"
                          disabled={action.busy}
                          aria-pressed={isSelected}
                          data-testid={`trial-day-option-${group.dayKey}`}
                          onClick={() => {
                            setSelectedDay(group.dayKey);
                            const first = group.slots[0];
                            setSelectedSlotKey(
                              first ? `${first.availability_id}:${first.starts_at}` : '',
                            );
                            action.clearError();
                          }}
                          className={cn(
                            'inline-flex min-h-11 cursor-pointer items-center rounded-lg border px-3 py-2 text-xs font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                            isSelected
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-border bg-card text-foreground hover:bg-muted/60',
                          )}
                        >
                          {formatCompactTrialDay(group.dayKey, viewerTimezone)}
                        </button>
                      );
                    })}
                  </div>

                  {activeDayGroup && (
                    <div
                      role="group"
                      aria-label="Chọn giờ học thử"
                      className="grid grid-cols-2 gap-2 sm:grid-cols-3"
                    >
                      {activeDayGroup.slots.map((slot) => {
                        const key = `${slot.availability_id}:${slot.starts_at}`;
                        const isSelected = key === selectedSlotKey;
                        return (
                          <button
                            key={key}
                            type="button"
                            disabled={action.busy}
                            aria-pressed={isSelected}
                            data-testid="trial-slot-option"
                            onClick={() => {
                              setSelectedSlotKey(key);
                              action.clearError();
                            }}
                            className={cn(
                              'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-2.5 py-2 text-xs font-medium tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                              isSelected
                                ? 'border-primary bg-learner-accent-soft text-[color:var(--learner-accent-ink)] font-semibold'
                                : 'border-border bg-card text-foreground hover:bg-muted/60',
                            )}
                          >
                            {timeRangeInTimezone(slot.starts_at, slot.ends_at, viewerTimezone)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>

            {action.error && <Notice error>{action.error}</Notice>}

            <div className="mt-auto flex flex-col gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                className="min-h-11 w-full justify-between font-medium"
                disabled={action.busy || !selectedTeacher || !selectedSlot}
                data-testid="trial-inline-submit"
                onClick={handleBookTrial}
              >
                <span>
                  {action.busy
                    ? 'Đang đặt lịch học thử…'
                    : selectedSlot && activeDayGroup
                      ? `Đặt lịch thử · ${formatCompactTrialDay(activeDayGroup.dayKey, viewerTimezone)} ${timeLabelInTimezone(selectedSlot.starts_at, viewerTimezone)}`
                      : 'Chọn khung giờ để đặt lịch'}
                </span>
                <IconArrowRight data-icon="inline-end" stroke={1.85} aria-hidden="true" />
              </Button>
              <p className="m-0 text-xs text-muted-foreground">
                Miễn phí · giáo viên xác nhận Nói &amp; Viết và chốt lộ trình sau buổi học.
              </p>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
