import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { IconBook2, IconCheck, IconClock, IconGift, IconRoute } from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Output, Slot } from './api';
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
} from './student-enrollment-gate';
import {
  extractFrameworkProfile,
  invalidateStudentPceRoadmapCache,
  loadStudentPceRoadmap,
  mapCefrToPlacementLevel,
  mapGoalToTrialTrack,
} from './pce/pce-data';
import { DAY_MS, fullDay, MAX_BOOKING_DAYS, timeRange } from './dates';
import {
  isTrialTrackId,
  TRIAL_TRACK_ORDER,
  TRIAL_TRACKS,
  type TrialTrackId,
} from './trial-lesson-data';
import {
  complimentaryTrialUnits,
  rankTeachersForPlacement,
  type PlacementTarget,
} from './trial-offer';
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
];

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
  onEnrolled: (saved: EnrollmentRequest, course: CatalogCourse) => void;
}) {
  const canTrialThisCourse = course.is_trial_eligible && !trialUsed;
  const trialUnits = complimentaryTrialUnits(course);
  const [teacherId, setTeacherId] = useState(initialTeacherId ?? '');
  const autoSelectedTeacherRef = useRef(Boolean(initialTeacherId));
  const [requestKind, setRequestKind] = useState<'trial' | 'standard' | 'upgrade'>(
    initialRequestKind ??
      (canTrialThisCourse ? 'trial' : hasExistingEnrollment ? 'upgrade' : 'standard'),
  );
  const action = useAction();

  const teachersLoad = useLoad('student-catalog:teachers', async (signal) => {
    const teachers = await collectPages<TeacherOption>(
      '/teachers',
      { first_purchase: 'true' },
      signal,
    );
    return teachers.filter((teacher) => teacher.id !== userId);
  });

  const rankedTeachers =
    teachersLoad.result.state === 'ready'
      ? rankTeachersForPlacement(teachersLoad.result.data, placement)
      : [];

  useEffect(() => {
    if (teachersLoad.result.state !== 'ready') return;
    if (initialTeacherId) {
      const exists = teachersLoad.result.data.some((t) => t.id === initialTeacherId);
      if (!exists && teacherId === initialTeacherId) {
        autoSelectedTeacherRef.current = false;
        setTeacherId('');
        return;
      }
    }
    if (!autoSelectedTeacherRef.current && !teacherId) {
      const topRanked = rankTeachersForPlacement(teachersLoad.result.data, placement)[0];
      if (topRanked) {
        autoSelectedTeacherRef.current = true;
        setTeacherId(topRanked.teacher.id);
      }
    }
  }, [initialTeacherId, placement, teacherId, teachersLoad.result]);

  const slotsLoad = useLoad('student-catalog:slots:' + teacherId, (signal) => {
    if (!teacherId) return Promise.resolve<Slot[]>([]);
    const now = new Date();
    const query = new URLSearchParams({
      teacher_id: teacherId,
      from: now.toISOString(),
      to: new Date(now.getTime() + MAX_BOOKING_DAYS * DAY_MS).toISOString(),
    });
    return request<Slot[]>('/lesson-slots?' + query, { signal });
  });

  const teachers = teachersLoad.result.state === 'ready' ? teachersLoad.result.data : [];
  const selectedTeacher = teachers.find((t) => t.id === teacherId);
  const slots = slotsLoad.result.state === 'ready' ? slotsLoad.result.data : [];

  return (
    <Modal
      title={
        requestKind === 'trial'
          ? `Đăng ký học thử 1-1: ${course.title}`
          : `Đăng ký: ${course.title}`
      }
      busy={action.busy}
      close={onClose}
    >
      <div className="grid gap-4">
        <p className="text-sm text-muted-foreground">
          {requestKind === 'trial'
            ? `Tặng ngay ${trialUnits} buổi học thử 1-1 miễn phí (0 ₫) để bạn đặt lịch học thật với giáo viên trước khi mua gói.`
            : `${course.package_units} buổi, ${
                course.price_vnd === 0 ? 'Miễn phí' : formatVnd(course.price_vnd)
              } (${onboardingPolicies[course.onboarding_policy]})`}
        </p>

        {recommendation && (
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
              void action.run(async () => {
                const saved = await action.send<EnrollmentRequest>(
                  '/student/enrollment-request',
                  {
                    method: 'POST',
                    body: {
                      course_id: course.id,
                      mentor_id: selectedTeacher.id,
                      request_kind: requestKind,
                    },
                  },
                  true,
                );
                onEnrolled(saved, course);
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
                  action.clearError();
                }}
              >
                <option value="">Chọn giáo viên</option>
                {rankedTeachers.map(({ teacher: row, matched }) => (
                  <option key={row.id} value={row.id}>
                    {row.display_name}
                    {matched ? ' · Phù hợp' : ''}
                  </option>
                ))}
              </NativeSelect>
            </Field>

            {!teachers.length && (
              <Notice>
                Hiện chưa có giáo viên sẵn sàng nhận học viên mới. Vui lòng thử lại sau.
              </Notice>
            )}

            {selectedTeacher?.bio && (
              <p className="text-sm text-muted-foreground">{selectedTeacher.bio}</p>
            )}

            {selectedTeacher && (
              <div className="grid gap-2 rounded-lg border border-border p-3.5">
                <h3 className="text-sm font-semibold text-foreground">Giờ rảnh sắp tới</h3>
                {slotsLoad.result.state === 'loading' && <LoadState />}
                {slotsLoad.result.state === 'error' && (
                  <LoadState message={slotsLoad.result.message} retry={slotsLoad.reload} />
                )}
                {slotsLoad.result.state === 'ready' &&
                  (slots.length ? (
                    <ul className="grid gap-1 text-xs text-muted-foreground">
                      {slots.slice(0, 6).map((slot) => (
                        <li key={slot.availability_id + slot.starts_at}>
                          {fullDay(slot.starts_at)} · {timeRange(slot.starts_at, slot.ends_at)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Giáo viên này chưa có khung giờ khả dụng. Vui lòng chọn giáo viên khác.
                    </p>
                  ))}
              </div>
            )}

            {action.error && <Notice error>{action.error}</Notice>}

            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" disabled={action.busy} onClick={onClose}>
                Đóng
              </Button>
              <Button type="submit" disabled={action.busy || !selectedTeacher || !slots.length}>
                {action.busy
                  ? 'Đang xử lý…'
                  : requestKind === 'trial'
                    ? 'Xác nhận học thử miễn phí & chọn lịch'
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

  useEffect(() => {
    if (result.state !== 'ready') return;
    if (!hocThuParam && !goiParam) return;
    const { items: loadedItems, trial_used: loadedTrialUsed } = result.data.catalog;
    const hasEnrolled = loadedItems.some((c) => c.already_enrolled);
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
  }, [result, hocThuParam, goiParam, giaoVienParam, searchParams, setSearchParams]);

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

  function handleEnrolled(saved: EnrollmentRequest, course: CatalogCourse) {
    invalidateFirstConversationCache();
    invalidateStudentPceRoadmapCache();
    if (saved.enrollment_id) {
      const wasOnPreEnrollment = isStudentPreEnrollmentPath(pathname);
      markStudentEnrolled(userId, { silent: true });
      if (saved.request_kind === 'trial') {
        void navigate(
          '/student/lich-hoc?ho-so=' + encodeURIComponent(saved.enrollment_id) + '&dat=1',
        );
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

          {rec && (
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

          {course.syllabus_json.length > 0 && (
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
        title="Khóa học & Học thử 1-1"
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
                  {TRIAL_TRACKS[trackId].title}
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
          {freeTrialCourses.length > 0 && (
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
