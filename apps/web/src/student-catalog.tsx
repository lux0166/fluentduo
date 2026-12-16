import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { IconBook2, IconCheck, IconClock, IconGift, IconRoute } from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Output, Slot } from './api';
import { loadScheduleLimits, resolveSlotQueryRangeMs } from './availability-data';
import { formatVnd } from './billing-types';
import { onboardingPolicies } from './copy';
import {
  isPlacementCefrLevel,
  recommendCoursesForPlacement,
  type CurriculumRecommendation,
  type PlacementCefrLevel,
} from './curriculum-recommendation';
import { invalidateFirstConversationCache } from './first-conversation-data';
import {
  isStudentPreEnrollmentPath,
  markStudentEnrolled,
  notifyStudentEnrollmentsChanged,
  studentPreEnrollmentPath,
} from './student-enrollment-gate';
import {
  extractFrameworkProfile,
  invalidateStudentPceRoadmapCache,
  loadStudentPceRoadmap,
  mapCefrToPlacementLevel,
  mapGoalToTrialTrack,
} from './pce/pce-data';
import {
  fullDay,
  getUserTimezone,
  timeLabelInTimezone,
  timeRange,
  timeRangeInTimezone,
  timezoneDisplayLabel,
  VIETNAM_TIMEZONE,
} from './dates';
import {
  isTrialTrackId,
  TRIAL_TRACK_LABELS,
  TRIAL_TRACK_ORDER,
  type TrialTrackId,
} from './trial-lesson-data';
import {
  complimentaryTrialUnits,
  formatCompactTrialDay,
  formatTeacherSlotAvailability,
  groupSlotsByDay,
  rankTeachersForPlacement,
  resolvePreferredTeacherId,
  type PlacementTarget,
} from './trial-offer';
import { formatTeacherLanguages, TeacherAvatar } from './components/teacher-avatar';
import { cn } from './lib/utils';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from './components/ui/card';
import { NativeSelect } from './components/ui/native-select';
import { Empty, Field, Heading, LoadState, Modal, Notice } from './ui';

type StudentCatalog = Output<'/api/v1/student/catalog'>;
type CatalogCourse = StudentCatalog['items'][number];
type EnrollmentRequest = Output<'/api/v1/student/enrollment-request', 'post', 201>;
type TeacherOption = Output<'/api/v1/teachers'>['items'][number];

const CEFR_LEVEL_OPTIONS: readonly { value: PlacementCefrLevel; label: string }[] = [
  { value: 'A1', label: 'A1 - Cơ bản' },
  { value: 'A2', label: 'A2 - Sơ trung cấp' },
  { value: 'B1', label: 'B1 - Trung cấp' },
  { value: 'B2', label: 'B2 - Trung cao cấp' },
  { value: 'C1', label: 'C1 - Cao cấp' },
  { value: 'C2', label: 'C2 - Thành thạo' },
];

export function NoAvailableTeachersNotice() {
  return (
    <Notice tone="warning">
      Hiện chưa có giáo viên sẵn sàng nhận học viên mới. Bạn có thể gửi yêu cầu xếp lịch ở trang Đề
      xuất.
    </Notice>
  );
}

function EnrollCourseModal({
  course,
  userId,
  hasExistingEnrollment,
  trialUsed,
  recommendation,
  placement,
  initialTeacherId,
  initialRequestKind,
  onClose,
  onEnrolled,
}: {
  course: CatalogCourse;
  userId: string;
  hasExistingEnrollment: boolean;
  trialUsed: boolean;
  recommendation?: CurriculumRecommendation | undefined;
  placement: PlacementTarget;
  initialTeacherId?: string | undefined;
  initialRequestKind?: 'trial' | 'standard' | 'upgrade' | undefined;
  onClose: () => void;
  onEnrolled: (
    saved: EnrollmentRequest,
    course: CatalogCourse,
    bookedMeta?: { startsAt?: string; teacherName?: string },
  ) => void;
}) {
  const canTrialThisCourse = course.is_trial_eligible && !trialUsed;
  const trialUnits = complimentaryTrialUnits(course);
  const durationMinutes = course.lesson_duration_minutes ?? 60;
  const viewerTimezone = getUserTimezone();
  const [teacherId, setTeacherId] = useState(initialTeacherId ?? '');
  const [selectedDay, setSelectedDay] = useState('');
  const [selectedSlotKey, setSelectedSlotKey] = useState('');
  const autoSelectedTeacherRef = useRef(Boolean(initialTeacherId));
  const [requestKind, setRequestKind] = useState<'trial' | 'standard' | 'upgrade'>(
    initialRequestKind ??
      (canTrialThisCourse ? 'trial' : hasExistingEnrollment ? 'upgrade' : 'standard'),
  );
  const action = useAction();

  const teachersLoad = useLoad(
    `student-catalog:teachers:${durationMinutes}`,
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

  useEffect(() => {
    if (teachersLoad.result.state !== 'ready') return;
    if (teacherId && !teachers.some((t) => t.id === teacherId)) {
      const fallback = resolvePreferredTeacherId(rankedTeachers, '');
      autoSelectedTeacherRef.current = Boolean(fallback);
      setTeacherId(fallback);
      setSelectedDay('');
      setSelectedSlotKey('');
      return;
    }
    if (!autoSelectedTeacherRef.current && !teacherId) {
      const preferred = resolvePreferredTeacherId(rankedTeachers, '');
      if (preferred) {
        autoSelectedTeacherRef.current = true;
        setTeacherId(preferred);
      }
    }
  }, [rankedTeachers, teacherId, teachers, teachersLoad.result.state]);

  const slotsLoad = useLoad(
    teacherId && maxRangeMs !== null
      ? `student-catalog:slots:${teacherId}:${durationMinutes}:${maxRangeMs}`
      : 'student-catalog:slots:skip',
    (signal) => {
      if (!teacherId || maxRangeMs === null) return Promise.resolve<Slot[]>([]);
      const now = new Date();
      const query = new URLSearchParams({
        teacher_id: teacherId,
        duration_minutes: String(durationMinutes),
        from: now.toISOString(),
        to: new Date(now.getTime() + maxRangeMs).toISOString(),
      });
      return request<Slot[]>('/lesson-slots?' + query.toString(), { signal });
    },
    { retainOnReload: true },
  );

  const selectedTeacher = teachers.find((t) => t.id === teacherId);
  const slots = useMemo(
    () =>
      slotsLoad.result.state === 'ready' && Array.isArray(slotsLoad.result.data)
        ? slotsLoad.result.data
        : [],
    [slotsLoad.result],
  );
  const dayGroups = useMemo(
    () => groupSlotsByDay(slots, viewerTimezone, 7),
    [slots, viewerTimezone],
  );

  useEffect(() => {
    if (dayGroups.length === 0) {
      if (selectedDay) setSelectedDay('');
      if (selectedSlotKey) setSelectedSlotKey('');
      return;
    }
    const activeGroup = dayGroups.find((g) => g.dayKey === selectedDay) ?? dayGroups[0];
    if (!activeGroup) return;
    if (activeGroup.dayKey !== selectedDay) {
      setSelectedDay(activeGroup.dayKey);
    }
    const valid = activeGroup.slots.some(
      (s) => `${s.availability_id}:${s.starts_at}` === selectedSlotKey,
    );
    if (!valid) {
      const first = activeGroup.slots[0];
      setSelectedSlotKey(first ? `${first.availability_id}:${first.starts_at}` : '');
    }
  }, [dayGroups, selectedDay, selectedSlotKey]);

  const activeDayGroup = dayGroups.find((g) => g.dayKey === selectedDay) ?? dayGroups[0];
  const selectedSlot =
    activeDayGroup?.slots.find((s) => `${s.availability_id}:${s.starts_at}` === selectedSlotKey) ??
    null;
  const allTeachersNoSlots =
    teachersLoad.result.state === 'ready' &&
    teachers.length > 0 &&
    teachers.every(
      (t) => typeof t.upcoming_slots_count === 'number' && t.upcoming_slots_count === 0,
    );
  const showStartRecommendation =
    Boolean(recommendation) && requestKind !== 'trial' && course.syllabus_json.length > 0;

  return (
    <Modal
      title={requestKind === 'trial' ? 'Đặt buổi học thử 1–1 miễn phí' : `Đăng ký: ${course.title}`}
      busy={action.busy}
      close={onClose}
    >
      <div className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          {requestKind === 'trial'
            ? `${trialUnits} buổi 1–1 miễn phí (${durationMinutes} phút · 0 ₫). Chọn giáo viên và khung giờ để đặt lịch ngay.`
            : `${course.package_units} buổi, ${
                course.price_vnd === 0 ? 'Miễn phí' : formatVnd(course.price_vnd)
              } (${onboardingPolicies[course.onboarding_policy]})`}
        </p>

        {showStartRecommendation && recommendation && (
          <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs text-foreground">
            <div className="font-semibold">
              Gợi ý điểm bắt đầu ({recommendation.level}): {recommendation.startingModuleTitle} ·
              Bài {recommendation.startingLessonNumber}
            </div>
            <div className="mt-1 text-muted-foreground">{recommendation.matchReason}</div>
          </div>
        )}

        {teachersLoad.result.state === 'loading' ? (
          <LoadState />
        ) : teachersLoad.result.state === 'error' ? (
          <LoadState message={teachersLoad.result.message} retry={teachersLoad.reload} />
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!selectedTeacher || !slots.length) return;
              if (requestKind === 'trial' && !selectedSlot) return;
              void action.run(async () => {
                try {
                  const saved = await action.send<EnrollmentRequest>(
                    '/student/enrollment-request',
                    {
                      method: 'POST',
                      body: {
                        course_id: course.id,
                        mentor_id: selectedTeacher.id,
                        request_kind: requestKind,
                        ...(requestKind === 'trial' && selectedSlot
                          ? {
                              initial_slot: {
                                availability_id: selectedSlot.availability_id,
                                starts_at: selectedSlot.starts_at,
                              },
                            }
                          : {}),
                      },
                    },
                    true,
                  );
                  onEnrolled(
                    saved,
                    course,
                    requestKind === 'trial'
                      ? {
                          ...(selectedSlot ? { startsAt: selectedSlot.starts_at } : {}),
                          teacherName: selectedTeacher.display_name,
                        }
                      : undefined,
                  );
                } catch (error) {
                  slotsLoad.reload();
                  teachersLoad.reload();
                  throw error;
                }
              });
            }}
          >
            {canTrialThisCourse && course.price_vnd > 0 ? (
              <Field id="catalog-request-kind" label="Hình thức bắt đầu">
                <NativeSelect
                  id="catalog-request-kind"
                  value={requestKind}
                  disabled={action.busy}
                  onChange={(event) =>
                    setRequestKind(event.target.value as 'trial' | 'standard' | 'upgrade')
                  }
                >
                  <option value="trial">Học thử 1-1 miễn phí ({trialUnits} buổi · 0 ₫)</option>
                  <option value={hasExistingEnrollment ? 'upgrade' : 'standard'}>
                    Đăng ký trọn gói {course.package_units} buổi ({formatVnd(course.price_vnd)})
                  </option>
                </NativeSelect>
              </Field>
            ) : (
              course.price_vnd > 0 &&
              hasExistingEnrollment && (
                <Field id="catalog-request-kind" label="Hình thức đăng ký">
                  <NativeSelect
                    id="catalog-request-kind"
                    value={requestKind}
                    disabled={action.busy}
                    onChange={(event) =>
                      setRequestKind(event.target.value as 'standard' | 'upgrade')
                    }
                  >
                    <option value="upgrade">Nâng cấp / Mở rộng lộ trình</option>
                    <option value="standard">Học song song khóa mới</option>
                  </NativeSelect>
                </Field>
              )
            )}

            <Field id="catalog-mentor-select" label="Giáo viên phụ trách">
              <NativeSelect
                id="catalog-mentor-select"
                value={teacherId}
                disabled={action.busy}
                onChange={(event) => {
                  autoSelectedTeacherRef.current = true;
                  setTeacherId(event.target.value);
                  setSelectedDay('');
                  setSelectedSlotKey('');
                  action.clearError();
                }}
              >
                <option value="">Chọn giáo viên</option>
                {rankedTeachers.map(({ teacher: row, matched }) => {
                  const slotSuffix =
                    typeof row.upcoming_slots_count === 'number'
                      ? ` · ${formatTeacherSlotAvailability(row.upcoming_slots_count)}`
                      : '';
                  return (
                    <option key={row.id} value={row.id}>
                      {row.display_name}
                      {matched ? ' · Phù hợp' : ''}
                      {slotSuffix}
                    </option>
                  );
                })}
              </NativeSelect>
            </Field>

            {!teachers.length && <NoAvailableTeachersNotice />}

            {selectedTeacher && (
              <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3">
                <TeacherAvatar
                  name={selectedTeacher.display_name}
                  avatarUrl={selectedTeacher.avatar_url}
                  size="md"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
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
                  {selectedTeacher.bio && (
                    <p className="m-0 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                      {selectedTeacher.bio}
                    </p>
                  )}
                </div>
              </div>
            )}

            {selectedTeacher && (
              <div className="grid gap-2.5 rounded-lg border border-border p-3.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-sm font-semibold text-foreground">
                    {requestKind === 'trial' ? 'Chọn khung giờ học thử' : 'Giờ rảnh sắp tới'}
                  </h3>
                  <span className="text-xs text-muted-foreground">
                    {viewerTimezone === VIETNAM_TIMEZONE
                      ? 'Giờ Việt Nam (GMT+7)'
                      : timezoneDisplayLabel(viewerTimezone)}
                  </span>
                </div>
                {slotsLoad.result.state === 'loading' && <LoadState />}
                {slotsLoad.result.state === 'error' && (
                  <LoadState message={slotsLoad.result.message} retry={slotsLoad.reload} />
                )}
                {slotsLoad.result.state === 'ready' &&
                  (slots.length ? (
                    requestKind === 'trial' ? (
                      <div className="grid gap-2.5">
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Chọn ngày">
                          {dayGroups.map((group) => {
                            const isSelected = group.dayKey === activeDayGroup?.dayKey;
                            return (
                              <button
                                key={group.dayKey}
                                type="button"
                                disabled={action.busy}
                                aria-pressed={isSelected}
                                onClick={() => {
                                  setSelectedDay(group.dayKey);
                                  const first = group.slots[0];
                                  setSelectedSlotKey(
                                    first ? `${first.availability_id}:${first.starts_at}` : '',
                                  );
                                  action.clearError();
                                }}
                                className={cn(
                                  'inline-flex min-h-11 cursor-pointer items-center rounded-lg border px-2.5 py-1.5 text-xs font-medium tabular-nums transition-colors',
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
                            className="grid max-h-44 grid-cols-2 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-3"
                            role="group"
                            aria-label="Chọn giờ"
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
                                  onClick={() => {
                                    setSelectedSlotKey(key);
                                    action.clearError();
                                  }}
                                  className={cn(
                                    'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-2 py-1.5 text-xs font-medium tabular-nums transition-colors',
                                    isSelected
                                      ? 'border-primary bg-learner-accent-soft font-semibold text-[color:var(--learner-accent-ink)]'
                                      : 'border-border bg-card text-foreground hover:bg-muted/60',
                                  )}
                                >
                                  {timeRangeInTimezone(
                                    slot.starts_at,
                                    slot.ends_at,
                                    viewerTimezone,
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : (
                      <ul className="grid gap-1 text-xs text-muted-foreground">
                        {slots.slice(0, 6).map((slot) => (
                          <li key={slot.availability_id + slot.starts_at}>
                            {fullDay(slot.starts_at)} · {timeRange(slot.starts_at, slot.ends_at)}
                          </li>
                        ))}
                      </ul>
                    )
                  ) : allTeachersNoSlots ? (
                    <div className="flex flex-col gap-2 text-xs text-muted-foreground">
                      <p className="m-0">
                        Hiện chưa có khung giờ trống từ các giáo viên. Bạn có thể gửi khung giờ mong
                        muốn để trung tâm xếp lịch.
                      </p>
                      <Button variant="outline" size="sm" className="self-start" asChild>
                        <Link
                          to={hasExistingEnrollment ? '/student/ho-tro' : studentPreEnrollmentPath}
                          onClick={onClose}
                        >
                          Nhờ trung tâm xếp lịch
                        </Link>
                      </Button>
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Giáo viên này chưa có khung giờ trống. Hãy chọn giáo viên khác có giờ trống
                      trong danh sách trên.
                    </p>
                  ))}
              </div>
            )}

            {action.error && <Notice error>{action.error}</Notice>}

            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" disabled={action.busy} onClick={onClose}>
                Đóng
              </Button>
              <Button
                type="submit"
                disabled={
                  action.busy ||
                  !selectedTeacher ||
                  !slots.length ||
                  (requestKind === 'trial' && !selectedSlot)
                }
              >
                {action.busy
                  ? 'Đang xử lý…'
                  : requestKind === 'trial'
                    ? selectedSlot && activeDayGroup
                      ? `Đặt buổi học thử · ${formatCompactTrialDay(activeDayGroup.dayKey, viewerTimezone)} ${timeLabelInTimezone(selectedSlot.starts_at, viewerTimezone)}`
                      : 'Chọn khung giờ để đặt lịch'
                    : 'Xác nhận và thanh toán'}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

export function resolveCatalogHeaderDescription(trialUsed: boolean): string {
  if (trialUsed) {
    return 'Chọn trình độ và mục tiêu để hệ thống gợi ý đúng lộ trình và khóa học chính thức phù hợp với bạn.';
  }
  return 'Chọn trình độ và mục tiêu để hệ thống gợi ý đúng gói học phù hợp và đặt 1 buổi học thử 1-1 miễn phí (0 ₫).';
}

export function shouldShowCatalogBillingLink(course: {
  already_enrolled: boolean;
  price_vnd: number;
}): boolean {
  return course.already_enrolled && course.price_vnd > 0;
}

export function StudentCatalogPage({
  userId,
  backTo = '/student',
  backLabel,
}: {
  userId: string;
  backTo?: string | undefined;
  backLabel?: string | undefined;
}) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [modalTarget, setModalTarget] = useState<{
    course: CatalogCourse;
    initialTeacherId?: string | undefined;
    initialRequestKind?: 'trial' | 'standard' | 'upgrade' | undefined;
  } | null>(null);
  const [notice, setNotice] = useState('');
  const [levelOverride, setLevelOverride] = useState<PlacementCefrLevel | null>(null);
  const [goalOverride, setGoalOverride] = useState<TrialTrackId | null>(null);

  const { result, reload } = useLoad('student-catalog:' + userId, async (signal) => {
    const [catalog, pceRoadmap] = await Promise.all([
      request<StudentCatalog>('/student/catalog', { signal }),
      loadStudentPceRoadmap(signal).catch(() => null),
    ]);
    return { catalog, pceRoadmap };
  });

  const hocThuParam = searchParams.get('hoc-thu');
  const goiParam = searchParams.get('goi');
  const giaoVienParam = searchParams.get('giao-vien');
  const isPreEnrollmentCatalog = isStudentPreEnrollmentPath(pathname);

  useEffect(() => {
    if (result.state !== 'ready') return;
    if (!hocThuParam && !goiParam) return;
    const { items: loadedItems, trial_used: loadedTrialUsed } = result.data.catalog;
    const hasEnrolled = loadedItems.some((c) => c.already_enrolled);
    if (isPreEnrollmentCatalog && hocThuParam && !goiParam) {
      if (!loadedTrialUsed) {
        void navigate(studentPreEnrollmentPath, { replace: true });
        return;
      }
      const next = new URLSearchParams(searchParams);
      next.delete('hoc-thu');
      next.delete('giao-vien');
      setSearchParams(next, { replace: true });
      return;
    }
    const targetId = hocThuParam ?? goiParam;
    const matchedCourse = loadedItems.find((c) => c.id === targetId && !c.already_enrolled);
    const blockedFreeTrial = Boolean(
      matchedCourse && matchedCourse.price_vnd === 0 && loadedTrialUsed,
    );
    if (matchedCourse && !blockedFreeTrial) {
      const canTrial = matchedCourse.is_trial_eligible && !loadedTrialUsed;
      const initialRequestKind: 'trial' | 'standard' | 'upgrade' =
        hocThuParam && canTrial ? 'trial' : hasEnrolled ? 'upgrade' : 'standard';
      setModalTarget({
        course: matchedCourse,
        initialTeacherId: giaoVienParam || undefined,
        initialRequestKind,
      });
    }
    const next = new URLSearchParams(searchParams);
    next.delete('hoc-thu');
    next.delete('goi');
    next.delete('giao-vien');
    setSearchParams(next, { replace: true });
  }, [
    result,
    hocThuParam,
    goiParam,
    giaoVienParam,
    isPreEnrollmentCatalog,
    navigate,
    searchParams,
    setSearchParams,
  ]);

  if (result.state === 'loading') return <LoadState />;
  if (result.state === 'error') return <LoadState message={result.message} retry={reload} />;

  const { items, trial_used: trialUsed } = result.data.catalog;
  const pceFramework = result.data.pceRoadmap?.framework ?? null;
  const serverLevel = mapCefrToPlacementLevel(pceFramework?.entry_cefr);
  const serverGoal = mapGoalToTrialTrack(
    extractFrameworkProfile(pceFramework)?.goal_synthesis?.primary_goal,
  );
  const selectedLevel = levelOverride ?? serverLevel ?? 'A2';
  const selectedGoal = goalOverride ?? serverGoal ?? 'career';
  const hasExistingEnrollment = items.some((course) => course.already_enrolled);
  const recommendations = recommendCoursesForPlacement(items, selectedLevel, selectedGoal);
  const recommendationMap = new Map(recommendations.map((rec) => [rec.courseId, rec]));
  const topRecommendationId = recommendations[0]?.courseId;

  const sortedItems = [...items].sort((a, b) => {
    const scoreA = recommendationMap.get(a.id)?.score ?? 0;
    const scoreB = recommendationMap.get(b.id)?.score ?? 0;
    return scoreB - scoreA;
  });
  const freeTrialCourses = sortedItems.filter((course) => course.price_vnd === 0);
  const paidCourses = sortedItems.filter((course) => course.price_vnd > 0);

  function handleEnrolled(
    saved: EnrollmentRequest,
    course: CatalogCourse,
    bookedMeta?: { startsAt?: string; teacherName?: string },
  ) {
    invalidateFirstConversationCache();
    invalidateStudentPceRoadmapCache();
    if (saved.enrollment_id) {
      const wasOnPreEnrollment = isStudentPreEnrollmentPath(pathname);
      markStudentEnrolled(userId, { silent: true });
      if (saved.request_kind === 'trial') {
        if (saved.booked_lesson_id) {
          void navigate('/student', {
            replace: true,
            state: {
              trialBooked: {
                lessonId: saved.booked_lesson_id,
                ...(bookedMeta?.startsAt ? { startsAt: bookedMeta.startsAt } : {}),
                ...(bookedMeta?.teacherName ? { teacherName: bookedMeta.teacherName } : {}),
              },
            },
          });
        } else {
          void navigate(
            '/student/lich-hoc?ho-so=' + encodeURIComponent(saved.enrollment_id) + '&dat=1',
          );
        }
      } else {
        void navigate('/student/hoc-phi?ho-so=' + encodeURIComponent(saved.enrollment_id));
      }
      if (!wasOnPreEnrollment) {
        notifyStudentEnrollmentsChanged();
      }
      return;
    }
    setModalTarget(null);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('fluentduo:enrollments-changed'));
    }
    setNotice('Đã gửi yêu cầu ghi danh cho khóa ' + course.title + '.');
    reload();
  }

  function renderCourseCard(course: CatalogCourse) {
    const isFreeTrialOnly = course.price_vnd === 0;
    const canOfferTrial = course.is_trial_eligible && !trialUsed && !course.already_enrolled;
    const trialBlocked = isFreeTrialOnly && trialUsed && !course.already_enrolled;
    const rec = recommendationMap.get(course.id);
    const isTopPick = course.id === topRecommendationId && !course.already_enrolled;
    const paidRequestKind: 'standard' | 'upgrade' = hasExistingEnrollment ? 'upgrade' : 'standard';

    return (
      <Card key={course.id} className="flex flex-col justify-between">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">{course.title}</CardTitle>
            <CardAction>
              {course.already_enrolled ? (
                <Badge
                  variant="success"
                  icon={<IconCheck size={13} stroke={2} aria-hidden="true" />}
                >
                  Đang theo học
                </Badge>
              ) : canOfferTrial ? (
                <Badge variant="info" icon={<IconGift size={13} stroke={2} aria-hidden="true" />}>
                  {isFreeTrialOnly ? 'Học thử 1–1 · 0 ₫' : 'Có học thử 1 buổi 0 ₫'}
                </Badge>
              ) : (
                <Badge
                  variant="outline"
                  icon={<IconBook2 size={13} stroke={2} aria-hidden="true" />}
                >
                  {course.code}
                </Badge>
              )}
            </CardAction>
          </div>
          <CardDescription>
            {canOfferTrial
              ? isFreeTrialOnly
                ? `Học thử miễn phí ${complimentaryTrialUnits(course)} buổi 1–1 (0 ₫)`
                : `Học thử 1 buổi 0 ₫ hoặc mua gói ${course.package_units} buổi (${formatVnd(course.price_vnd)})`
              : `${course.package_units} buổi (${
                  course.price_vnd === 0 ? 'Miễn phí' : formatVnd(course.price_vnd)
                })`}
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {(course.cefr_from || course.cefr_to) && (
              <Badge variant="outline">
                CEFR {course.cefr_from ?? 'Pre-A1'} – {course.cefr_to ?? 'C2'}
              </Badge>
            )}
            <span className="inline-flex items-center gap-1">
              <IconClock size={14} stroke={1.75} aria-hidden="true" />
              {course.lesson_duration_minutes} phút / buổi
            </span>
          </div>

          {course.description && (
            <p className="text-xs text-muted-foreground">{course.description}</p>
          )}

          {rec && !isFreeTrialOnly && course.syllabus_json.length > 0 && (
            <div className="rounded-lg border border-border/80 bg-muted/40 p-2.5 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-foreground">
                <IconRoute size={14} stroke={1.85} aria-hidden="true" />
                <span>
                  {isTopPick ? 'Đề xuất phù hợp nhất: ' : 'Điểm bắt đầu gợi ý: '}
                  {rec.startingModuleTitle} · Bài {rec.startingLessonNumber}
                </span>
              </div>
              <p className="mt-1 text-muted-foreground">{rec.matchReason}</p>
            </div>
          )}

          {!isFreeTrialOnly && course.syllabus_json.length > 0 && (
            <ul className="grid gap-1 pl-4 text-xs text-muted-foreground list-disc">
              {course.syllabus_json.slice(0, 3).map((mod, idx) => (
                <li key={idx}>
                  {mod.title}
                  {mod.lessons_count ? ` (${mod.lessons_count} buổi)` : ''}
                </li>
              ))}
            </ul>
          )}

          <p className="text-xs text-muted-foreground">
            {onboardingPolicies[course.onboarding_policy]}
          </p>

          <div className="flex flex-wrap gap-2">
            {course.already_enrolled && course.active_enrollment_id ? (
              <>
                <Button variant="outline" size="sm" className="rounded-xl font-medium" asChild>
                  <Link to={'/student?ho-so=' + encodeURIComponent(course.active_enrollment_id)}>
                    Mở hồ sơ học
                  </Link>
                </Button>
                {shouldShowCatalogBillingLink(course) && (
                  <Button variant="ghost" size="sm" className="rounded-xl font-medium" asChild>
                    <Link
                      to={
                        '/student/hoc-phi?ho-so=' + encodeURIComponent(course.active_enrollment_id)
                      }
                    >
                      Học phí
                    </Link>
                  </Button>
                )}
              </>
            ) : trialBlocked ? (
              <Button type="button" size="sm" className="rounded-xl font-medium" disabled>
                Đã dùng lượt học thử
              </Button>
            ) : canOfferTrial && isFreeTrialOnly ? (
              <Button
                type="button"
                size="sm"
                className="rounded-xl font-medium"
                onClick={() => setModalTarget({ course, initialRequestKind: 'trial' })}
              >
                Học thử 1-1 miễn phí
              </Button>
            ) : canOfferTrial && !isFreeTrialOnly ? (
              isPreEnrollmentCatalog ? (
                <>
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-xl font-medium"
                    onClick={() => setModalTarget({ course, initialRequestKind: paidRequestKind })}
                  >
                    Chọn gói học
                  </Button>
                  <Button variant="outline" size="sm" className="rounded-xl font-medium" asChild>
                    <Link to={studentPreEnrollmentPath}>Học thử 1-1 miễn phí</Link>
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-xl font-medium"
                    onClick={() => setModalTarget({ course, initialRequestKind: 'trial' })}
                  >
                    Học thử 1-1 miễn phí
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-xl font-medium"
                    onClick={() => setModalTarget({ course, initialRequestKind: paidRequestKind })}
                  >
                    Chọn gói học
                  </Button>
                </>
              )
            ) : (
              <Button
                type="button"
                size="sm"
                className="rounded-xl font-medium"
                disabled={course.already_enrolled}
                onClick={() => setModalTarget({ course, initialRequestKind: paidRequestKind })}
              >
                {hasExistingEnrollment ? 'Chọn gói học' : 'Đăng ký học'}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-5" data-testid="student-catalog-page">
      <Heading
        title={isPreEnrollmentCatalog ? 'Khóa học 1–1 chính thức' : 'Khóa học & Học thử 1-1'}
        description={resolveCatalogHeaderDescription(trialUsed)}
        aside={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="rounded-xl font-medium" asChild>
              <Link to={backTo}>
                {backLabel ?? (hasExistingEnrollment ? 'Về Hôm nay' : 'Về tổng quan')}
              </Link>
            </Button>
          </div>
        }
      />

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Gợi ý giáo trình & bài bắt đầu theo trình độ</CardTitle>
          <CardDescription>
            {pceFramework
              ? `Đã đồng bộ mức ${pceFramework.entry_cefr} từ đánh giá đầu vào; bạn có thể chỉnh lại bên dưới.`
              : 'Chọn trình độ ước tính và mục tiêu học để lọc đúng giáo trình và bài học bắt đầu.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <Field id="catalog-placement-level" label="Trình độ hiện tại">
            <NativeSelect
              id="catalog-placement-level"
              value={selectedLevel}
              onChange={(event) => {
                const val = event.target.value;
                if (isPlacementCefrLevel(val)) setLevelOverride(val);
              }}
            >
              {CEFR_LEVEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </NativeSelect>
          </Field>
          <Field id="catalog-placement-goal" label="Mục tiêu chính">
            <NativeSelect
              id="catalog-placement-goal"
              value={selectedGoal}
              onChange={(event) => {
                const val = event.target.value;
                if (isTrialTrackId(val)) setGoalOverride(val);
              }}
            >
              {TRIAL_TRACK_ORDER.map((trackId) => (
                <option key={trackId} value={trackId}>
                  {TRIAL_TRACK_LABELS[trackId]}
                </option>
              ))}
            </NativeSelect>
          </Field>
        </CardContent>
      </Card>

      {notice && <Notice>{notice}</Notice>}

      {!items.length ? (
        <Empty>Hiện chưa có khóa học nào mở ghi danh.</Empty>
      ) : (
        <>
          {isPreEnrollmentCatalog ? (
            !trialUsed && freeTrialCourses.length > 0 ? (
              <div
                data-testid="catalog-trial-redirect-banner"
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-learner-accent-soft px-4 py-3.5"
              >
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-semibold text-foreground">
                    Chưa sẵn sàng chọn gói dài hạn? Bạn có 1 buổi học thử 1–1 miễn phí (0 ₫)
                  </span>
                  <span className="text-xs text-muted-foreground">
                    So sánh giáo viên, xem hồ sơ chi tiết và chọn khung giờ trực tiếp tại trang Đề
                    xuất.
                  </span>
                </div>
                <Button variant="outline" size="sm" className="rounded-xl font-semibold" asChild>
                  <Link to={studentPreEnrollmentPath}>Chọn giáo viên học thử</Link>
                </Button>
              </div>
            ) : trialUsed && freeTrialCourses.length > 0 ? (
              <p className="m-0 text-xs text-muted-foreground">
                Bạn đã sử dụng quyền lợi 1 buổi học thử 1–1 miễn phí. Hãy chọn gói học chính thức
                phù hợp bên dưới.
              </p>
            ) : null
          ) : (
            freeTrialCourses.length > 0 && (
              <section className="flex flex-col gap-3" aria-label="Gói học thử 1-1 miễn phí">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold text-foreground">
                    Trải nghiệm học thử 1–1 miễn phí (0 ₫)
                  </h2>
                  <span className="text-xs text-muted-foreground">
                    {trialUsed
                      ? 'Bạn đã sử dụng quyền lợi 1 buổi học thử 1–1 miễn phí.'
                      : 'Mỗi học viên được tặng 1 buổi học thử 1–1 miễn phí (0 ₫).'}
                  </span>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {freeTrialCourses.map(renderCourseCard)}
                </div>
              </section>
            )
          )}

          {paidCourses.length > 0 && (
            <section className="flex flex-col gap-3" aria-label="Danh sách khóa học chính thức">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-semibold text-foreground">Các gói học chính thức</h2>
                {!trialUsed && paidCourses.some((course) => course.is_trial_eligible) && (
                  <span className="text-xs text-muted-foreground">
                    Các gói có nhãn học thử cho phép trải nghiệm trước 1 buổi 1–1 miễn phí (0 ₫).
                  </span>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {paidCourses.map(renderCourseCard)}
              </div>
            </section>
          )}
        </>
      )}

      {modalTarget && (
        <EnrollCourseModal
          key={modalTarget.course.id + ':' + (modalTarget.initialRequestKind ?? 'auto')}
          course={modalTarget.course}
          userId={userId}
          hasExistingEnrollment={hasExistingEnrollment}
          trialUsed={trialUsed}
          recommendation={recommendationMap.get(modalTarget.course.id)}
          placement={{ level: selectedLevel, goal: selectedGoal }}
          initialTeacherId={modalTarget.initialTeacherId}
          initialRequestKind={modalTarget.initialRequestKind}
          onClose={() => setModalTarget(null)}
          onEnrolled={handleEnrolled}
        />
      )}
    </div>
  );
}
