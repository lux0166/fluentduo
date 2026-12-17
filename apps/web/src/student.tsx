import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  Link,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router';
import {
  IconArrowRight,
  IconCalendar,
  IconChevronRight,
  IconExternalLink,
  IconMessageChatbot,
  IconRefresh,
  IconStethoscope,
  IconVideo,
} from '@tabler/icons-react';
import {
  collectPages,
  isSessionLogoutInProgress,
  readStudentProfile,
  request,
  safeHttpsUrl,
  useAction,
  useLoad,
} from './api';
import type {
  Assignment,
  Enrollment,
  Input,
  Lesson,
  Output,
  Plan,
  StudentProfile,
  User,
} from './api';
import { useRealtimeStream } from './realtime';
import { copy, errorCode, errorMessage } from './copy';
import { fullDay, midnight, shiftDay, timeLabel, timeRange, weekStart } from './dates';
import { EnrollmentArea, loadTeachers } from './enrollments';
import { loadScheduleLimits, resolveSlotQueryRangeMs } from './availability-data';
import { latestAssessment, loadAssessments, skillNames } from './assessment-data';
import { assignmentDeadline, AssignmentState } from './assignment-state';
import { preserveLessonFlags } from './lesson-flags';
import { LessonDisputeActions } from './lesson-dispute-modal';
import { LessonAttachmentsPanel } from './lesson-attachments-panel';
import { StudentLessonVocabList } from './lesson-vocab-push';
import { LessonPcePanel } from './pce/lesson-pce-panel';
import { loadStudentPceRoadmap, type PceRoadmapResponse } from './pce/pce-data';
import { LearnerAssignmentsView } from './learner-assignments';
import { loadFirstPurchase } from './first-purchase';
import { StudentJourneyCards } from './trial-offer-cta';
import { EnrollmentChangeActions } from './enrollment-change-modal';
import { LearnerDetailHeader } from './components/shell/learner-detail-header';
import { useLearnerAside } from './components/shell/learner-fleet-aside';
import {
  parsePracticeSkillSlug,
  resolveLegacyPracticeRedirect,
} from './components/shell/learner-shell-nav';
import {
  StudentAiSpeakingPage,
  StudentPhraseStudioPage,
  StudentPracticeGate,
  StudentSentenceDrillPage,
  StudentVideoShadowingPage,
} from './student-practice-studios';
import type { RecommendationsResponse } from './learner-dashboard';
import { parseScheduleWeek } from './learner-schedule-utils';
import { formatLessonCancellationHint } from './platform-policy';
import { findBaselineAssessment } from './learner-charts-utils';
import {
  resolveRubricMetadata,
  type CheckpointWithRubric,
  type ProgressWithRubric,
} from './rubric-catalog';
import { allPendingAssignments } from './today-tasks';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from './components/ui/tabs';
import { Textarea } from './components/ui/textarea';
import {
  isValidProgressTimeline,
  loadEnrollmentStudySummary,
  loadProgressTimeline,
  resolveRoadmapTabState,
  type ProgressTimelineOutput,
  type RoadmapTabId,
  type StudySummaryOutput,
} from './progress-timeline-api';
import { cn } from './lib/utils';
import './scheduling.css';
import {
  Balance,
  Empty,
  Field,
  Heading,
  LessonRow,
  LoadState,
  Modal,
  Notice,
  TextLink,
} from './ui';

const aiPracticeDescription = 'Tự luyện Nghe, Nói, Đọc, Viết cùng AI.';
const LearnerReviewWorkspace = lazy(() =>
  import('./learner-review').then((m) => ({ default: m.LearnerReviewWorkspace })),
);

const AssignmentDetail = lazy(() =>
  import('./learning').then((m) => ({ default: m.AssignmentDetail })),
);
const LessonBooking = lazy(() =>
  import('./lesson-booking').then((m) => ({ default: m.LessonBooking })),
);
const RescheduleModal = lazy(() =>
  import('./lesson-reschedule').then((m) => ({ default: m.RescheduleModal })),
);
const CompetencyProfile = lazy(() =>
  import('./competency-profile').then((m) => ({ default: m.CompetencyProfile })),
);
const ActivityGoals = lazy(() =>
  import('./activity-goals').then((m) => ({ default: m.ActivityGoals })),
);
const LessonAgendaPanel = lazy(() =>
  import('./lesson-agenda').then((m) => ({ default: m.LessonAgendaPanel })),
);
const LessonNotes = lazy(() => import('./lesson-notes').then((m) => ({ default: m.LessonNotes })));
const LessonFeedback = lazy(() =>
  import('./lesson-feedback').then((m) => ({ default: m.LessonFeedback })),
);
const LearnerRoadmap = lazy(() =>
  import('./learner-roadmap').then((m) => ({ default: m.LearnerRoadmap })),
);
const LearnerKanban = lazy(() =>
  import('./learner-kanban').then((m) => ({ default: m.LearnerKanban })),
);
const LearningProgress = lazy(() =>
  import('./learning-progress').then((m) => ({ default: m.LearningProgress })),
);
const LearningJournal = lazy(() =>
  import('./learning-journal').then((m) => ({ default: m.LearningJournal })),
);
const LearnerBillingConsole = lazy(() =>
  import('./learner-billing').then((m) => ({ default: m.LearnerBillingConsole })),
);
const LearnerDashboard = lazy(() =>
  import('./learner-dashboard').then((m) => ({ default: m.LearnerDashboard })),
);
const LearnerScheduleTimetable = lazy(() =>
  import('./learner-schedule').then((m) => ({ default: m.LearnerScheduleTimetable })),
);
const ReassessmentReminder = lazy(() =>
  import('./reassessment-reminder').then((m) => ({ default: m.ReassessmentReminder })),
);
const AiPracticeWorkspace = lazy(() =>
  import('./ai-practice').then((m) => ({ default: m.AiPracticeWorkspace })),
);
const StudentStudyHub = lazy(() =>
  import('./student-study-hub').then((m) => ({ default: m.StudentStudyHub })),
);
const ChatWorkspace = lazy(() =>
  import('./chat-workspace').then((m) => ({ default: m.ChatWorkspace })),
);
const SupportTicketsPage = lazy(() =>
  import('./support-tickets').then((m) => ({ default: m.SupportTicketsPage })),
);
const StudentExamsHub = lazy(() =>
  import('./exams/student-exams-hub').then((m) => ({ default: m.StudentExamsHub })),
);
const ExamGeneratorPage = lazy(() =>
  import('./exams/exam-generator-page').then((m) => ({ default: m.ExamGeneratorPage })),
);
const ExamRunner = lazy(() =>
  import('./exams/exam-runner').then((m) => ({ default: m.ExamRunner })),
);
const StudentCatalogPage = lazy(() =>
  import('./student-catalog').then((m) => ({ default: m.StudentCatalogPage })),
);
const LessonRecordingPlayer = lazy(() =>
  import('./lesson-recording-player').then((m) => ({ default: m.LessonRecordingPlayer })),
);
const LessonAttendanceLogCard = lazy(() =>
  import('./lesson-attendance-log').then((m) => ({ default: m.LessonAttendanceLogCard })),
);
const ClassroomScratchpad = lazy(() =>
  import('./classroom-scratchpad').then((m) => ({ default: m.ClassroomScratchpad })),
);
const ClassroomWhiteboard = lazy(() =>
  import('./classroom-whiteboard').then((m) => ({ default: m.ClassroomWhiteboard })),
);
const StudentRoadmapHub = lazy(() =>
  import('./student-roadmap-hub').then((m) => ({ default: m.StudentRoadmapHub })),
);
const StudentRoadmapView = lazy(() =>
  import('./pce/student-roadmap-view').then((m) => ({ default: m.StudentRoadmapView })),
);
const StudentPceProgressionSection = lazy(() =>
  import('./pce/competency-report-view').then((m) => ({
    default: m.StudentPceProgressionSection,
  })),
);

function lessonList(signal: AbortSignal, from: string, to: string, status?: Lesson['status']) {
  return collectPages<Lesson>(
    '/lessons',
    {
      from,
      to,
      ...(status && { status }),
    },
    signal,
  );
}

function ledger(id: string, signal: AbortSignal) {
  return request<Output<'/api/v1/enrollments/{id}/credit-ledger'>>(
    '/enrollments/' + id + '/credit-ledger?limit=1',
    { signal },
  );
}

function publishedPlan(id: string, signal: AbortSignal) {
  return collectPages<Plan>(
    '/enrollments/' + id + '/learning-plans',
    { status: 'published' },
    signal,
  );
}

function withEnrollment(path: string, enrollment: Enrollment) {
  return path + '?ho-so=' + enrollment.id;
}

function bookingActionLabel(enrollment: Enrollment, available: number) {
  if (
    enrollment.status !== 'active' ||
    enrollment.onboarding_status === 'awaiting_plan' ||
    available < 1
  )
    return undefined;
  return enrollment.onboarding_status === 'awaiting_diagnostic'
    ? 'Đặt buổi đánh giá đầu vào'
    : copy.book;
}

function Today({ enrollment }: { enrollment: Enrollment }) {
  const { state } = useLocation();
  const asideCtx = useLearnerAside();
  const trialBooked =
    typeof state === 'object' &&
    state !== null &&
    'trialBooked' in state &&
    typeof (state as { trialBooked?: unknown }).trialBooked === 'object' &&
    (state as { trialBooked?: unknown }).trialBooked !== null
      ? (
          state as {
            trialBooked: { lessonId?: string | null; startsAt?: string; teacherName?: string };
          }
        ).trialBooked
      : null;
  const [dashboardView, setDashboardView] = useState<'overview' | 'throughput' | 'insights'>(
    'overview',
  );
  const upcoming = useLoad(enrollment.id + ':upcoming', async (signal) => {
    const now = new Date();
    const [lessons, teachers] = await Promise.all([
      loadScheduleLimits(signal).then((limits) =>
        lessonList(
          signal,
          now.toISOString(),
          new Date(now.getTime() + limits.max_range_ms).toISOString(),
          'scheduled',
        ),
      ),
      loadTeachers(signal),
    ]);
    const upcomingLessons = lessons
      .filter(
        (lesson) =>
          lesson.enrollment_id === enrollment.id && Date.parse(lesson.ends_at) > now.getTime(),
      )
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));
    const next = upcomingLessons[0];
    const teacherNames = new Map(teachers.map((teacher) => [teacher.id, teacher.display_name]));
    return {
      next,
      upcomingLessons,
      teacher: next ? teacherNames.get(next.teacher_id) : undefined,
      teacherNames,
    };
  });
  const { result, reload } = useLoad(enrollment.id + ':today', async (signal) => {
    const [credits, plans, assignments] = await Promise.all([
      ledger(enrollment.id, signal),
      publishedPlan(enrollment.id, signal),
      collectPages<Assignment>('/assignments', { enrollment_id: enrollment.id }, signal),
    ]);
    const tasks = allPendingAssignments(assignments);
    return {
      credits: credits.totals,
      detailedCredits: credits.detailed_totals,
      plan: plans[0],
      assignments,
      tasks,
      hasAssignments: assignments.length > 0,
      hasSubmittedAssignments: assignments.some((row) => row.submission_state === 'submitted'),
      hasReviewedAssignments: assignments.some((row) => row.submission_state === 'reviewed'),
    };
  });
  const progressLoad = useLoad(enrollment.id + ':today-progress', async (signal) => {
    const assessments = await loadAssessments(enrollment.id, signal).catch((caught) => {
      if (signal.aborted) throw caught;
      return [];
    });
    const published = assessments.filter((row) => row.status === 'published');
    const latestPublished = latestAssessment(published);
    const rubricVersion = latestPublished?.rubric_version ?? 'internal-v1';
    return request<ProgressWithRubric>(
      '/enrollments/' +
        encodeURIComponent(enrollment.id) +
        '/progress?rubric_version=' +
        encodeURIComponent(rubricVersion),
      { signal },
    );
  });
  const recsLoad = useLoad(enrollment.id + ':today-recs', (signal) =>
    request<RecommendationsResponse>(
      '/ai-practice/recommendations?enrollment_id=' + encodeURIComponent(enrollment.id),
      { signal },
    ),
  );
  const pceRoadmapLoad = useLoad(
    enrollment.id + ':today-pce-roadmap',
    (signal) => loadStudentPceRoadmap(signal, enrollment.id).catch(() => null),
    { retainOnReload: true },
  );
  const todayRealtimeTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (todayRealtimeTimerRef.current !== null) {
        window.clearTimeout(todayRealtimeTimerRef.current);
      }
    },
    [],
  );
  const handleTodayNotification = useEffectEvent((payload: Record<string, unknown>) => {
    if (isSessionLogoutInProgress()) return;
    const entityType = typeof payload.entity_type === 'string' ? payload.entity_type : '';
    const hasLessonId = typeof payload.lesson_id === 'string' && payload.lesson_id.length > 0;
    if (entityType !== 'lesson' && entityType !== 'assignment' && !hasLessonId) return;
    if (todayRealtimeTimerRef.current !== null) {
      window.clearTimeout(todayRealtimeTimerRef.current);
    }
    todayRealtimeTimerRef.current = window.setTimeout(() => {
      todayRealtimeTimerRef.current = null;
      if (isSessionLogoutInProgress()) return;
      if (entityType === 'lesson' || hasLessonId) upcoming.reload();
      reload();
    }, 200);
  });
  useRealtimeStream(
    { 'notification.created': handleTodayNotification },
    { enabled: Boolean(enrollment.student_id), userId: enrollment.student_id },
  );
  const pceRoadmap = pceRoadmapLoad.result.state === 'ready' ? pceRoadmapLoad.result.data : null;
  const upcomingLesson = upcoming.result.state === 'ready' ? upcoming.result.data : undefined;
  const next = upcomingLesson?.next;
  const schedule = withEnrollment('/student/lich-hoc', enrollment) + '&dat=1';
  const billing = withEnrollment('/student/hoc-phi', enrollment);
  const onboardingGate =
    enrollment.onboarding_policy_snapshot === 'diagnostic_required' &&
    enrollment.onboarding_status !== 'ready';
  const noCredits = result.state === 'ready' && result.data.credits.available < 1;
  const bookingLabel =
    result.state === 'ready'
      ? bookingActionLabel(enrollment, result.data.credits.available)
      : undefined;
  const setDashboardPendingState = asideCtx?.setDashboardPendingState;
  useLayoutEffect(() => {
    setDashboardPendingState?.({
      enrollmentId: enrollment.id,
      status: result.state === 'loading' ? 'loading' : result.state === 'error' ? 'error' : 'idle',
    });
  }, [setDashboardPendingState, enrollment.id, result.state]);
  useLayoutEffect(() => {
    return () => {
      setDashboardPendingState?.({ enrollmentId: null, status: 'idle' });
    };
  }, [setDashboardPendingState]);

  const showLesson = !onboardingGate || upcoming.result.state !== 'ready' || Boolean(next);

  return (
    <div className="flex min-w-0 flex-col">
      <div className="page-heading mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h1 className="text-xl font-semibold tracking-tight text-foreground sm:text-[1.375rem]">
            Hôm nay
          </h1>
          <p className="m-0 flex items-center gap-1.5 text-xs text-muted-foreground">
            <IconCalendar size={14} stroke={1.75} aria-hidden="true" />
            <span>{fullDay(new Date())}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <EnrollmentChangeActions
            enrollment={enrollment}
            size="sm"
            buttonClassName="rounded-lg font-medium"
          />
          <Button variant="outline" size="sm" className="rounded-lg font-medium" asChild>
            <Link to="/student/khoa-hoc">Khóa học</Link>
          </Button>
        </div>
      </div>

      {result.state === 'ready' && (
        <div
          role="group"
          aria-label="Góc nhìn tổng quan học tập"
          className="mb-4 flex flex-nowrap items-center gap-1 overflow-x-auto border-b border-border"
        >
          {(
            [
              ['overview', 'Tổng quan'],
              ['throughput', 'Nhịp độ'],
              ['insights', 'Phân tích'],
            ] as const
          ).map(([viewKey, viewLabel]) => {
            const active = dashboardView === viewKey;
            return (
              <button
                key={viewKey}
                type="button"
                aria-pressed={active}
                data-testid={`dashboard-view-${viewKey}`}
                onClick={() => setDashboardView(viewKey)}
                className={cn(
                  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-none border-0 border-b-2 px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset',
                  active
                    ? 'border-b-primary font-semibold text-foreground'
                    : 'border-b-transparent text-muted-foreground hover:text-foreground',
                )}
              >
                {viewLabel}
              </button>
            );
          })}
        </div>
      )}
      {trialBooked && (
        <div className="mb-3" data-testid="trial-booked-notice">
          <Notice>
            Đã đặt buổi học thử 1–1
            {trialBooked.teacherName ? ` với ${trialBooked.teacherName}` : ''}
            {trialBooked.startsAt
              ? ` lúc ${timeLabel(trialBooked.startsAt)}, ${fullDay(trialBooked.startsAt)}`
              : ''}
            .
          </Notice>
        </div>
      )}
      <StudentJourneyCards
        enrollment={enrollment}
        sharedCredits={result.state === 'ready' ? result.data.credits : null}
        sharedCreditsLoaded={result.state !== 'loading'}
        sharedRoadmap={pceRoadmap}
        sharedRoadmapLoaded={pceRoadmapLoad.result.state !== 'loading'}
      />
      <Suspense fallback={null}>
        <ReassessmentReminder role="student" />
      </Suspense>
      {onboardingGate && (
        <Card className="mb-5" aria-label="Tiến trình đầu vào">
          <CardHeader>
            <CardTitle>
              {enrollment.onboarding_status === 'awaiting_diagnostic'
                ? 'Đặt buổi đánh giá đầu vào với giáo viên phụ trách'
                : 'Đang chờ hoàn tất đánh giá và lộ trình học'}
            </CardTitle>
            <CardAction>
              <Badge
                variant="warning"
                className="pill pending"
                icon={<IconStethoscope size={13} stroke={2} aria-hidden="true" />}
              >
                {enrollment.onboarding_status === 'awaiting_diagnostic'
                  ? 'Bước 1: Đánh giá đầu vào'
                  : 'Bước 2: Chờ lộ trình'}
              </Badge>
            </CardAction>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              {enrollment.onboarding_status === 'awaiting_diagnostic'
                ? 'Hồ sơ này yêu cầu 1 buổi đánh giá đầu vào với giáo viên phụ trách trước khi đặt lịch học tự do.'
                : 'Bạn đã đặt hoặc hoàn thành buổi đánh giá đầu vào. Hãy chờ giáo viên công bố đánh giá năng lực và lộ trình học trước khi đặt buổi tiếp theo.'}
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {enrollment.onboarding_status === 'awaiting_diagnostic' &&
                enrollment.status === 'active' &&
                result.state === 'ready' && (
                  <>
                    {noCredits && (
                      <span className="text-sm font-medium text-status-danger-fg">
                        Đã hết số buổi có thể đặt.
                      </span>
                    )}
                    <Button asChild>
                      <Link
                        to={
                          noCredits
                            ? billing
                            : schedule + '&giao-vien=' + encodeURIComponent(enrollment.mentor_id)
                        }
                      >
                        {noCredits ? 'Xem học phí' : 'Đặt buổi đánh giá đầu vào'}
                        <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
                      </Link>
                    </Button>
                  </>
                )}
              <Button variant="outline" asChild>
                <Link to={withEnrollment('/student/lo-trinh', enrollment)}>Xem khung lộ trình</Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      )}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <Suspense fallback={<LoadState />}>
          <LearnerDashboard
            enrollment={enrollment}
            upcoming={upcoming}
            todayData={result.data}
            progressLoad={progressLoad}
            recsLoad={recsLoad}
            onboardingGate={onboardingGate || !showLesson}
            noCredits={noCredits}
            bookingLabel={bookingLabel}
            scheduleHref={schedule}
            billingHref={billing}
            dashboardView={dashboardView}
            pceRoadmap={pceRoadmap}
          />
        </Suspense>
      )}
    </div>
  );
}

function Schedule({
  enrollment,
  onEnrollmentUpdated,
}: {
  enrollment: Enrollment;
  onEnrollmentUpdated: (row: Enrollment) => void;
}) {
  const [params] = useSearchParams();
  return params.has('dat') ? (
    <LessonBooking enrollment={enrollment} onEnrollmentUpdated={onEnrollmentUpdated} />
  ) : (
    <ScheduleList enrollment={enrollment} />
  );
}

function ScheduleList({ enrollment }: { enrollment: Enrollment }) {
  const [params, setParams] = useSearchParams();
  const start = parseScheduleWeek(params.get('tuan'));
  function handleChangeStart(nextStart: string) {
    const next = new URLSearchParams(params);
    if (nextStart === weekStart()) next.delete('tuan');
    else next.set('tuan', nextStart);
    setParams(next);
  }
  const { result: booking, reload: retryBooking } = useLoad(
    enrollment.id + ':schedule-booking:' + enrollment.status + ':' + enrollment.onboarding_status,
    async (signal) => {
      const credits = await ledger(enrollment.id, signal);
      const totals = credits?.totals;
      return {
        label: totals ? bookingActionLabel(enrollment, totals.available) : undefined,
        credits: totals,
      };
    },
  );
  const lessonsLoad = useLoad(enrollment.id + ':schedule:' + start, async (signal) => {
    const [rows, teachers] = await Promise.all([
      lessonList(signal, midnight(start), midnight(shiftDay(start, 7))),
      loadTeachers(signal).catch(() => []),
    ]);
    return {
      lessons: rows
        .filter((lesson) => lesson.enrollment_id === enrollment.id)
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)),
      teacherNames: new Map(teachers.map((teacher) => [teacher.id, teacher.display_name])),
    };
  });
  const scheduleRealtimeTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (scheduleRealtimeTimerRef.current !== null) {
        window.clearTimeout(scheduleRealtimeTimerRef.current);
      }
    },
    [],
  );
  const handleScheduleNotification = useEffectEvent((payload: Record<string, unknown>) => {
    if (isSessionLogoutInProgress()) return;
    const entityType = typeof payload.entity_type === 'string' ? payload.entity_type : '';
    const hasLessonId = typeof payload.lesson_id === 'string' && payload.lesson_id.length > 0;
    if (entityType !== 'lesson' && !hasLessonId) return;
    if (scheduleRealtimeTimerRef.current !== null) {
      window.clearTimeout(scheduleRealtimeTimerRef.current);
    }
    scheduleRealtimeTimerRef.current = window.setTimeout(() => {
      scheduleRealtimeTimerRef.current = null;
      if (isSessionLogoutInProgress()) return;
      lessonsLoad.reload();
      retryBooking();
    }, 200);
  });
  useRealtimeStream(
    { 'notification.created': handleScheduleNotification },
    { enabled: Boolean(enrollment.student_id), userId: enrollment.student_id },
  );
  return (
    <Suspense fallback={<LoadState />}>
      <LearnerScheduleTimetable
        key={enrollment.id}
        enrollment={enrollment}
        start={start}
        onChangeStart={handleChangeStart}
        booking={booking}
        retryBooking={retryBooking}
        bookingFallbackLabel={bookingActionLabel(enrollment, 1)}
        lessonsLoad={lessonsLoad}
      />
    </Suspense>
  );
}

function LessonDetail({ user }: { user: User }) {
  const id = useParams().id ?? '';
  return <StudentLessonDetail key={id} id={id} user={user} />;
}

function StudentLessonDetail({ id, user }: { id: string; user: User }) {
  const newTabHintId = useId();
  const location = useLocation();
  const navigate = useNavigate();
  const [updated, setUpdated] = useState<Lesson>();
  const [cancel, setCancel] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const [late, setLate] = useState(false);
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [activeTab, setActiveTab] = useState<'all' | 'overview' | 'notes' | 'feedback'>('all');
  const [nowMs, setNowMs] = useState(Date.now);
  const [params] = useSearchParams();
  const action = useAction();
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);
  useEffect(() => {
    const state = location.state as { confirmation?: string } | null;
    setUpdated(undefined);
    setCancel(false);
    setRescheduling(false);
    setActiveTab('all');
    setConfirmation(state?.confirmation ?? '');
  }, [id, location.state]);
  const { result, reload } = useLoad(
    id,
    async (signal) => {
      const [lesson, teachers] = await Promise.all([
        request<Lesson>('/lessons/' + encodeURIComponent(id), { signal }),
        loadTeachers(signal).catch(() => []),
      ]);
      const centerMs = Date.parse(lesson.starts_at);
      const [siblings, lessonAssignments] = await Promise.all([
        Number.isFinite(centerMs)
          ? lessonList(
              signal,
              new Date(centerMs - 14 * 86400_000).toISOString(),
              new Date(centerMs + 14 * 86400_000).toISOString(),
            )
              .then((items) =>
                items
                  .filter((row) => row.enrollment_id === lesson.enrollment_id)
                  .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)),
              )
              .catch(() => [] as Lesson[])
          : Promise.resolve([] as Lesson[]),
        collectPages<Assignment>(
          '/assignments',
          { enrollment_id: lesson.enrollment_id, lesson_id: lesson.id },
          signal,
        ).catch(() => [] as Assignment[]),
      ]);
      return {
        lesson,
        teacherName: teachers.find((teacher) => teacher.id === lesson.teacher_id)?.display_name,
        siblings,
        lessonAssignments,
      };
    },
    { retainOnReload: true },
  );
  const detailRealtimeTimerRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (detailRealtimeTimerRef.current !== null) {
        window.clearTimeout(detailRealtimeTimerRef.current);
      }
    },
    [],
  );
  const handleDetailNotification = useEffectEvent((payload: Record<string, unknown>) => {
    if (isSessionLogoutInProgress()) return;
    const entityType = typeof payload.entity_type === 'string' ? payload.entity_type : '';
    const lessonIdPayload = typeof payload.lesson_id === 'string' ? payload.lesson_id : '';
    if (lessonIdPayload !== id && entityType !== 'assignment') return;
    if (detailRealtimeTimerRef.current !== null) {
      window.clearTimeout(detailRealtimeTimerRef.current);
    }
    detailRealtimeTimerRef.current = window.setTimeout(() => {
      detailRealtimeTimerRef.current = null;
      if (!isSessionLogoutInProgress()) reload();
    }, 200);
  });
  useRealtimeStream(
    { 'notification.created': handleDetailNotification },
    { enabled: Boolean(user.id && id), userId: user.id },
  );
  if (result.state !== 'ready')
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  const lesson = updated?.id === id ? updated : result.data.lesson;
  const teacherName = result.data.teacherName;
  const policy = lesson.actions;
  const canReschedule = policy?.can_reschedule;

  function openScheduleAction(kind: 'reschedule' | 'cancel') {
    setConfirmation('');
    void action.run(async () => {
      const current = await request<Lesson>('/lessons/' + encodeURIComponent(id));
      setUpdated(current);
      const latest = current.actions;
      if (kind === 'reschedule' && latest?.can_reschedule) {
        setRescheduling(true);
      } else if (kind === 'cancel' && latest?.cancellation) {
        setLate(latest.cancellation === 'consume');
        setReason('');
        setCancel(true);
      } else {
        setConfirmation('Buổi học đã thay đổi. Kiểm tra lại lịch trước khi thao tác tiếp.');
      }
    });
  }

  const backHref = '/student/lich-hoc?' + params.toString();
  const siblingList = result.data.siblings.some((item) => item.id === lesson.id)
    ? result.data.siblings
    : [lesson, ...result.data.siblings];
  const lessonSwitchOptions = siblingList.map((item) => ({
    id: item.id,
    label: `${fullDay(item.starts_at)} · ${timeRange(item.starts_at, item.ends_at)}`,
    to:
      '/student/lich-hoc/' +
      encodeURIComponent(item.id) +
      (params.toString() ? '?' + params.toString() : ''),
  }));
  const lessonTabs = [
    { id: 'all', label: 'Tất cả' },
    { id: 'overview', label: 'Tổng quan' },
    { id: 'notes', label: 'Nội dung & Ghi chú' },
    { id: 'feedback', label: 'Phản hồi & Số buổi' },
  ] as const;

  const lessonEnded = Date.parse(lesson.ends_at) <= nowMs;
  const isScheduledActive = lesson.status === 'scheduled' && !lessonEnded;

  return (
    <div className="flex flex-col gap-5">
      <LearnerDetailHeader
        kindLabel="Buổi học 1-1"
        title="Chi tiết buổi học"
        subtitle={`${fullDay(lesson.starts_at)} (${timeRange(lesson.starts_at, lesson.ends_at)})`}
        currentTitle={`${fullDay(lesson.starts_at)} · ${timeRange(lesson.starts_at, lesson.ends_at)}`}
        currentId={lesson.id}
        switchOptions={lessonSwitchOptions}
        tabs={lessonTabs}
        activeTab={activeTab}
        onTabChange={(next) => setActiveTab(next as 'all' | 'overview' | 'notes' | 'feedback')}
        backTo={backHref}
        backLabel="Về lịch học"
      />
      {confirmation && <Notice>{confirmation}</Notice>}
      {action.error && !cancel && <Notice error>{action.error}</Notice>}
      {(activeTab === 'all' || activeTab === 'overview') && (
        <>
          <Card>
            <CardContent className="flex flex-col gap-4 pt-5">
              <LessonRow
                lesson={lesson}
                nowMs={nowMs}
                name={teacherName ? 'Tiếng Anh 1–1 với ' + teacherName : 'Tiếng Anh 1–1'}
              >
                {lesson.lesson_kind === 'diagnostic' && (
                  <Badge variant="info" className="pill">
                    Đánh giá đầu vào
                  </Badge>
                )}
                {lesson.reschedule_count > 0 && (
                  <Badge variant="secondary" className="pill">
                    Đã đổi lịch ({lesson.reschedule_count}
                    {policy?.reschedule_limit != null ? '/' + policy.reschedule_limit : ''})
                  </Badge>
                )}
                {lesson.series_id && (
                  <Badge variant="secondary" className="pill">
                    Lịch hàng tuần
                  </Badge>
                )}
              </LessonRow>
              {(isScheduledActive || canReschedule || policy?.cancellation) && (
                <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  {lesson.status === 'scheduled' && !lessonEnded && (
                    <Button asChild>
                      <Link
                        to={
                          '/student/lop-hoc/' +
                          encodeURIComponent(lesson.id) +
                          (params.toString() ? '?' + params.toString() : '')
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-describedby={newTabHintId}
                      >
                        <IconVideo data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                        Vào lớp học trực tiếp
                      </Link>
                    </Button>
                  )}
                  {lesson.status === 'scheduled' && !lessonEnded && (
                    <span id={newTabHintId} className="sr-only">
                      Mở trong tab mới
                    </span>
                  )}
                  {(() => {
                    const meetingLink =
                      lesson.status === 'scheduled' && !lessonEnded
                        ? safeHttpsUrl(lesson.meeting_url)
                        : null;
                    return (
                      meetingLink && (
                        <>
                          <Button variant="outline" asChild>
                            <a
                              href={meetingLink.href}
                              title={meetingLink.host}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-describedby={newTabHintId}
                            >
                              <IconExternalLink
                                data-icon="inline-start"
                                stroke={1.75}
                                aria-hidden="true"
                              />
                              Mở liên kết buổi học
                            </a>
                          </Button>
                          <span className="text-xs text-muted-foreground">
                            ({meetingLink.host})
                          </span>
                        </>
                      )
                    );
                  })()}
                  {canReschedule && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={action.busy}
                      onClick={() => openScheduleAction('reschedule')}
                    >
                      Đổi giờ học
                    </Button>
                  )}
                  {policy?.cancellation && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={action.busy}
                      onClick={() => openScheduleAction('cancel')}
                    >
                      Hủy buổi học
                    </Button>
                  )}
                </div>
              )}
              {lesson.status === 'scheduled' && lessonEnded && !lesson.dispute && (
                <p className="border-t border-border pt-3 text-sm text-muted-foreground">
                  {lesson.actions?.can_open_dispute || lesson.actions?.can_report_teacher_no_show
                    ? 'Buổi học đã kết thúc nhưng giáo viên chưa chốt điểm danh. Bạn có thể gửi khiếu nại nếu buổi học chưa diễn ra.'
                    : 'Buổi học đã kết thúc và quá hạn khiếu nại 7 ngày. Vui lòng gửi yêu cầu hỗ trợ nếu cần đối chiếu.'}
                </p>
              )}
              {lesson.status === 'scheduled' && (canReschedule || policy?.cancellation) && (
                <p className="text-xs text-muted-foreground">
                  {formatLessonCancellationHint(policy?.refund_notice_hours)}
                </p>
              )}
              <LessonDisputeActions
                lesson={lesson}
                onChanged={(next) => setUpdated(preserveLessonFlags(lesson, next))}
                onReload={reload}
              />
              {lesson.rescheduled_from_id && (
                <p className="text-sm text-muted-foreground">
                  Buổi này được đổi từ buổi trước đó.{' '}
                  <Link
                    className="font-medium text-foreground underline underline-offset-4"
                    to={
                      '/student/lich-hoc/' +
                      lesson.rescheduled_from_id +
                      (params.toString() ? '?' + params.toString() : '')
                    }
                  >
                    Xem buổi trước
                  </Link>
                </p>
              )}
              {policy?.reschedule_block === 'RESCHEDULE_LIMIT_REACHED' && (
                <p className="text-sm text-muted-foreground">
                  Đã đạt giới hạn đổi giờ tối đa ({policy.reschedule_limit} lần) cho chuỗi buổi học
                  này.
                </p>
              )}
              {!(lessonEnded && !policy?.cancellation) &&
                policy?.reschedule_block === 'RESCHEDULE_WINDOW_CLOSED' && (
                  <p className="text-sm text-muted-foreground">
                    Cần đổi giờ trước giờ bắt đầu ít nhất {policy.reschedule_notice_hours} giờ.
                    {policy.cancellation && ' Bạn vẫn có thể hủy buổi học nếu cần.'}
                  </p>
                )}
            </CardContent>
          </Card>
          <LessonRecordingPlayer lessonId={lesson.id} status={lesson.status} />
          <Suspense fallback={null}>
            <LessonAttendanceLogCard
              lessonId={lesson.id}
              compact={lesson.status === 'scheduled'}
              hideWhenUnavailable
            />
          </Suspense>
        </>
      )}
      {(activeTab === 'all' || activeTab === 'notes') && (
        <>
          <LessonAgendaPanel lesson={lesson} revision={lesson.version} />
          <LessonPcePanel lessonId={lesson.id} role="student" />
          <ActivityGoals kind="lesson" id={lesson.id} revision={lesson.version} />
          <LessonNotes
            key={id}
            lessonId={id}
            canEdit={false}
            revision={lesson.version}
            hasNotes={lesson.has_notes}
            studentEnrollmentId={
              user.roles.includes('student') && user.id === lesson.student_id
                ? lesson.enrollment_id
                : undefined
            }
          />
          <Suspense fallback={null}>
            <ClassroomScratchpad
              lessonId={lesson.id}
              userId={user.id}
              readOnly
              variant="archive"
              hideWhenEmpty
            />
            <ClassroomWhiteboard
              lessonId={lesson.id}
              userId={user.id}
              readOnly
              variant="archive"
              hideWhenEmpty
            />
          </Suspense>
          {user.roles.includes('student') && user.id === lesson.student_id && (
            <StudentLessonVocabList
              lessonId={id}
              enrollmentId={lesson.enrollment_id}
              revision={lesson.version}
            />
          )}
          <LessonAttachmentsPanel
            lessonId={lesson.id}
            canUpload={false}
            refreshKey={lesson.version}
          />
          {result.data.lessonAssignments.length > 0 && (
            <Card aria-label="Bài tập của buổi học">
              <CardHeader>
                <CardTitle>Bài tập của buổi học</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-2">
                {result.data.lessonAssignments.map((task) => (
                  <Link
                    key={task.id}
                    to={
                      '/student/bai-tap/' +
                      encodeURIComponent(task.id) +
                      '?ho-so=' +
                      encodeURIComponent(task.enrollment_id)
                    }
                    state={{ returnTo: `${location.pathname}${location.search}` }}
                    className="flex min-h-11 items-center justify-between gap-3 rounded-xl border border-border bg-card px-3.5 py-2.5 text-sm transition-colors hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate font-medium text-foreground">{task.title}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {assignmentDeadline(task)}
                        {task.focus_skill ? ' · ' + skillNames[task.focus_skill] : ''}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <AssignmentState assignment={task} />
                      <IconChevronRight
                        size={16}
                        stroke={1.75}
                        className="text-muted-foreground"
                        aria-hidden="true"
                      />
                    </div>
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}
        </>
      )}
      {(activeTab === 'all' || activeTab === 'feedback') && (
        <>
          {(user.id === lesson.student_id || user.roles.includes('admin')) && (
            <LessonFeedback
              key={id + ':feedback'}
              lesson={lesson}
              canSubmit={user.id === lesson.student_id && user.roles.includes('student')}
            />
          )}
          <LessonCredits enrollmentId={lesson.enrollment_id} revision={lesson.version} />
        </>
      )}
      {cancel && (
        <Modal title="Hủy buổi học" busy={action.busy} close={() => setCancel(false)}>
          <p className="text-sm text-muted-foreground">
            {late
              ? copy.lateCancellation
              : 'Khi hủy, một buổi sẽ được trả lại vào số buổi còn lại của bạn.'}
          </p>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              void action.run(
                async () => {
                  const body: Input<'/api/v1/lessons/{id}/cancellations'> = {
                    reason: reason.trim(),
                    version: lesson.version,
                    accept_late_charge: late,
                  };
                  setUpdated(
                    preserveLessonFlags(
                      lesson,
                      await action.send<Lesson>(
                        '/lessons/' + encodeURIComponent(id) + '/cancellations',
                        { method: 'POST', body },
                        true,
                      ),
                    ),
                  );
                  setConfirmation('Đã hủy buổi học.');
                  setCancel(false);
                },
                (caught) => {
                  const code = errorCode(caught);
                  if (code === 'POLICY_CONFIRMATION_REQUIRED') {
                    setLate(true);
                    return '';
                  }
                  if (code === 'VERSION_CONFLICT' || code === 'INVALID_STATE') {
                    void request<Lesson>('/lessons/' + encodeURIComponent(id)).then(
                      setUpdated,
                      () => undefined,
                    );
                  }
                  return errorMessage(caught);
                },
              );
            }}
          >
            <Field id="cancel-reason" label="Lý do hủy">
              <Textarea
                id="cancel-reason"
                required
                maxLength={policy?.reason_max_length}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            {action.error && <Notice error>{action.error}</Notice>}
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={action.busy}
                onClick={() => setCancel(false)}
              >
                Giữ lịch
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={action.busy || !reason.trim() || !policy?.cancellation}
              >
                {action.busy ? 'Đang hủy…' : 'Hủy buổi học'}
              </Button>
            </div>
          </form>
        </Modal>
      )}
      {rescheduling && (
        <RescheduleModal
          lesson={lesson}
          onClose={() => setRescheduling(false)}
          onOutdated={() => {
            setRescheduling(false);
            setUpdated(undefined);
            setConfirmation('Buổi học đã thay đổi. Kiểm tra lại lịch trước khi thao tác tiếp.');
            reload();
          }}
          onRescheduled={(next) => {
            setRescheduling(false);
            const query = params.toString();
            void navigate('/student/lich-hoc/' + next.id + (query ? '?' + query : ''), {
              state: { confirmation: 'Đã đổi giờ học sang lịch mới.' },
            });
          }}
        />
      )}
    </div>
  );
}

function LessonCredits({ enrollmentId, revision }: { enrollmentId: string; revision: number }) {
  const { result, reload } = useLoad(enrollmentId + ':' + revision, (signal) =>
    ledger(enrollmentId, signal),
  );
  return (
    <div className="mt-5">
      {result.state === 'ready' ? (
        <Balance credits={result.data.totals} detailed={result.data.detailed_totals} />
      ) : (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      )}
    </div>
  );
}

function isValidStudySummary(value: unknown): value is StudySummaryOutput {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<StudySummaryOutput>;
  return (
    typeof candidate.as_of_date === 'string' &&
    typeof candidate.daily_plan === 'object' &&
    candidate.daily_plan !== null
  );
}

function isValidStudentProfile(value: unknown): value is StudentProfile {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    typeof (value as Partial<StudentProfile>).user_id === 'string'
  );
}

function StudentPlan({ enrollment }: { enrollment: Enrollment }) {
  const [params, setParams] = useSearchParams();
  const roadmapScopeKey = enrollment.id + ':' + enrollment.version;
  const [pceState, setPceState] = useState<{
    scopeKey: string;
    hasFramework: boolean;
    roadmap: PceRoadmapResponse | null;
  } | null>(null);
  const [roadmapTabState, setRoadmapTabState] = useState<{
    scopeKey: string;
    tab: RoadmapTabId;
  }>(() => ({ scopeKey: roadmapScopeKey, tab: 'pce' }));
  const [updatedProfileState, setUpdatedProfileState] = useState<{
    studentId: string;
    profile: StudentProfile;
  } | null>(null);

  const hasPceFramework = pceState?.scopeKey === roadmapScopeKey ? pceState.hasFramework : null;
  const pceRoadmap = pceState?.scopeKey === roadmapScopeKey ? pceState.roadmap : null;
  const roadmapTab: RoadmapTabId =
    roadmapTabState.scopeKey === roadmapScopeKey ? roadmapTabState.tab : 'pce';
  const tabState = resolveRoadmapTabState(hasPceFramework, roadmapTab);

  const handleFrameworkChange = useCallback(
    (hasFramework: boolean) => {
      setPceState((prev) => ({
        scopeKey: roadmapScopeKey,
        hasFramework,
        roadmap: prev?.scopeKey === roadmapScopeKey && hasFramework ? prev.roadmap : null,
      }));
    },
    [roadmapScopeKey],
  );
  const handleRoadmapChange = useCallback(
    (roadmap: PceRoadmapResponse | null) => {
      setPceState({
        scopeKey: roadmapScopeKey,
        hasFramework: Boolean(roadmap?.framework),
        roadmap: roadmap?.framework ? roadmap : null,
      });
    },
    [roadmapScopeKey],
  );

  const { result, reload } = useLoad(
    enrollment.id + ':' + enrollment.onboarding_status,
    async (signal) => {
      const [current, previous, assessments, checkpointsPage, creditsSnapshot] = await Promise.all([
        publishedPlan(enrollment.id, signal),
        collectPages<Plan>(
          '/enrollments/' + enrollment.id + '/learning-plans',
          { status: 'retired' },
          signal,
        ),
        loadAssessments(enrollment.id, signal).catch(() => []),
        request<{ items: CheckpointWithRubric[] }>(
          '/enrollments/' +
            encodeURIComponent(enrollment.id) +
            '/reassessment-checkpoints?limit=10',
          { signal },
        ).catch(() => null),
        ledger(enrollment.id, signal).catch(() => null),
      ]);
      const publishedAssessments = assessments.filter((row) => row.status === 'published');
      const latestPublished = latestAssessment(publishedAssessments);
      const rubric = resolveRubricMetadata(
        latestPublished?.rubric_version ?? 'internal-v1',
        undefined,
        latestPublished?.rubric,
      );
      const baselinePublished = findBaselineAssessment(publishedAssessments, rubric.version);
      return {
        plans: [...current, ...previous]
          .filter((row) => row.published_at)
          .sort((a, b) => b.revision - a.revision),
        rubric,
        latestPublished,
        baselinePublished,
        checkpoints: checkpointsPage?.items ?? [],
        availableCredits: creditsSnapshot?.totals?.available,
      };
    },
  );

  const hubData = useLoad(
    hasPceFramework === true ? enrollment.id + ':roadmap-hub-context' : 'roadmap-hub-context:idle',
    async (signal) => {
      if (hasPceFramework !== true) {
        return {
          studySummary: null as StudySummaryOutput | null,
          progressTimeline: null as ProgressTimelineOutput | null,
          studentProfile: null as StudentProfile | null,
          upcomingLesson: null as Lesson | null,
          pendingAssignments: [] as Assignment[],
          weakestSkills: null as RecommendationsResponse['weakest_skills'] | null,
        };
      }
      const now = new Date();
      const [
        rawStudySummary,
        rawTimeline,
        rawProfile,
        scheduledLessons,
        assignments,
        recommendations,
      ] = await Promise.all([
        loadEnrollmentStudySummary(enrollment.id, signal).catch(() => null),
        loadProgressTimeline(enrollment.id, signal).catch(() => null),
        readStudentProfile(enrollment.student_id, signal).catch(() => null),
        loadScheduleLimits(signal)
          .catch(() => null)
          .then((limits) =>
            lessonList(
              signal,
              now.toISOString(),
              new Date(now.getTime() + resolveSlotQueryRangeMs(limits)).toISOString(),
              'scheduled',
            ),
          )
          .catch(() => [] as Lesson[]),
        collectPages<Assignment>('/assignments', { enrollment_id: enrollment.id }, signal, 3).catch(
          () => [] as Assignment[],
        ),
        request<RecommendationsResponse>(
          '/ai-practice/recommendations?enrollment_id=' + encodeURIComponent(enrollment.id),
          { signal },
        ).catch(() => null),
      ]);

      const upcomingLessons = scheduledLessons
        .filter(
          (lesson) =>
            lesson &&
            typeof lesson.id === 'string' &&
            lesson.enrollment_id === enrollment.id &&
            lesson.status === 'scheduled' &&
            Date.parse(lesson.ends_at) > now.getTime(),
        )
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at));

      const validAssignments = assignments.filter(
        (row) => row && typeof row.id === 'string' && typeof row.submission_state === 'string',
      );

      return {
        studySummary: isValidStudySummary(rawStudySummary) ? rawStudySummary : null,
        progressTimeline: isValidProgressTimeline(rawTimeline) ? rawTimeline : null,
        studentProfile: isValidStudentProfile(rawProfile) ? rawProfile : null,
        upcomingLesson: upcomingLessons[0] ?? null,
        pendingAssignments: allPendingAssignments(validAssignments),
        weakestSkills: Array.isArray(recommendations?.weakest_skills)
          ? recommendations.weakest_skills
          : null,
      };
    },
    { retainOnReload: true },
  );

  const selected = params.get('lo-trinh');
  const plans = result.state === 'ready' ? result.data.plans : [];
  const rubric = result.state === 'ready' ? result.data.rubric : undefined;
  const latestPublished = result.state === 'ready' ? result.data.latestPublished : undefined;
  const baselinePublished = result.state === 'ready' ? result.data.baselinePublished : undefined;
  const checkpoints = result.state === 'ready' ? result.data.checkpoints : [];
  const availableCredits = result.state === 'ready' ? result.data.availableCredits : undefined;
  const current =
    result.state === 'ready'
      ? selected
        ? plans.find((row) => row.id === selected)
        : (plans.find((row) => row.status === 'published') ?? plans[0])
      : undefined;

  const hubContext = hubData.result.state === 'ready' ? hubData.result.data : null;
  const studentProfile =
    updatedProfileState?.studentId === enrollment.student_id
      ? updatedProfileState.profile
      : (hubContext?.studentProfile ?? null);
  const showCourseTabs = tabState.showTabs && plans.length > 0;

  function handleSelectPlan(planId: string) {
    const next = new URLSearchParams(params);
    next.set('ho-so', enrollment.id);
    next.set('lo-trinh', planId);
    setParams(next);
  }

  const pceUnifiedFlow = (
    <Suspense fallback={null}>
      {hasPceFramework === true && pceRoadmap && (
        <StudentRoadmapHub
          enrollment={enrollment}
          roadmap={pceRoadmap}
          plan={current}
          latestAssessment={latestPublished}
          rubric={rubric}
          studentProfile={studentProfile}
          onProfileUpdated={(updated) => {
            if (updated) {
              setUpdatedProfileState({ studentId: enrollment.student_id, profile: updated });
            }
            hubData.reload();
          }}
          studySummary={hubContext?.studySummary}
          upcomingLesson={hubContext?.upcomingLesson}
          pendingAssignments={hubContext?.pendingAssignments}
          progressTimeline={hubContext?.progressTimeline}
          weakestSkills={hubContext?.weakestSkills}
        />
      )}
      <StudentRoadmapView
        scopeKey={roadmapScopeKey}
        enrollmentId={enrollment.id}
        variant="workspace"
        mode="lessons-only"
        onFrameworkChange={handleFrameworkChange}
        onRoadmapChange={handleRoadmapChange}
      />
      {hasPceFramework !== false && <StudentPceProgressionSection enrollmentId={enrollment.id} />}
    </Suspense>
  );

  const legacyCourseRoadmap =
    result.state !== 'ready' ? (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    ) : (
      <Suspense fallback={<LoadState />}>
        <LearnerRoadmap
          enrollment={enrollment}
          plans={plans}
          current={current}
          rubric={rubric}
          latestAssessment={latestPublished}
          baselineAssessment={baselinePublished}
          checkpoints={checkpoints}
          availableCredits={availableCredits}
          onSelectPlan={handleSelectPlan}
        />
      </Suspense>
    );

  return (
    <>
      <Heading
        title="Lộ trình học"
        aside={
          <Button variant="outline" asChild>
            <Link to={withEnrollment('/student/tu-luyen', enrollment)}>
              <IconMessageChatbot data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Tự luyện AI</span>
            </Link>
          </Button>
        }
      />
      {showCourseTabs ? (
        <Tabs
          value={roadmapTab}
          onValueChange={(next) =>
            setRoadmapTabState({ scopeKey: roadmapScopeKey, tab: next as RoadmapTabId })
          }
          className="mb-4"
        >
          <TabsList className="mb-3">
            <TabsTrigger value="pce">Lộ trình cá nhân</TabsTrigger>
            <TabsTrigger value="course">Mục tiêu &amp; minh chứng khóa học</TabsTrigger>
          </TabsList>
          <TabsContent value="pce" className="flex flex-col gap-4">
            {pceUnifiedFlow}
          </TabsContent>
          <TabsContent value="course">{legacyCourseRoadmap}</TabsContent>
        </Tabs>
      ) : (
        <>
          <div className={cn('flex flex-col gap-4', hasPceFramework === true && 'mb-4')}>
            {pceUnifiedFlow}
          </div>
          {tabState.showLegacy && legacyCourseRoadmap}
        </>
      )}
    </>
  );
}

function StudentPracticeRoute() {
  const [searchParams] = useSearchParams();
  const { hash, state } = useLocation();
  const legacyRedirect = resolveLegacyPracticeRedirect(searchParams, hash);
  if (legacyRedirect) {
    return <Navigate to={legacyRedirect} replace state={state} />;
  }
  return (
    <EnrollmentArea
      scope="student:practice"
      heading={{
        title: 'Chọn ôn tập',
        description: aiPracticeDescription,
      }}
      resetParamsOnEnrollmentChange={[
        'phien',
        'muc-tieu',
        'loi',
        'loi-buoi-hoc',
        'ghi-nho',
        'ky-nang',
      ]}
    >
      {(enrollment) => (
        <StudentPracticeGate enrollment={enrollment}>
          <StudentStudyHub key={enrollment.id} enrollment={enrollment} />
        </StudentPracticeGate>
      )}
    </EnrollmentArea>
  );
}

function StudentSkillPracticeRoute() {
  const { skillSlug } = useParams();
  const [searchParams] = useSearchParams();
  const skill = parsePracticeSkillSlug(skillSlug);
  if (!skill) {
    const hoSo = searchParams.get('ho-so');
    return (
      <Navigate
        to={hoSo ? `/student/tu-luyen?ho-so=${encodeURIComponent(hoSo)}` : '/student/tu-luyen'}
        replace
      />
    );
  }
  const skillHeadingTitle = `Luyện ${skillNames[skill]}`;
  return (
    <EnrollmentArea
      scope={`student:practice:${skill}`}
      heading={{
        title: skillHeadingTitle,
        description: aiPracticeDescription,
      }}
      resetParamsOnEnrollmentChange={['phien', 'muc-tieu', 'loi', 'loi-buoi-hoc', 'ghi-nho']}
    >
      {(enrollment) => (
        <StudentPracticeGate enrollment={enrollment}>
          <AiPracticeWorkspace
            key={`${enrollment.id}:${skill}`}
            enrollment={enrollment}
            skill={skill}
          />
        </StudentPracticeGate>
      )}
    </EnrollmentArea>
  );
}

function StudentPracticeSessionRoute() {
  const { sessionId } = useParams();
  const id = (sessionId ?? '').trim();
  if (!id) {
    return <Navigate to="/student/tu-luyen" replace />;
  }
  return (
    <EnrollmentArea
      scope="student:practice:session"
      heading={{
        title: 'Phiên ôn tập',
        description: aiPracticeDescription,
      }}
      resetParamsOnEnrollmentChange={['muc-tieu', 'loi', 'loi-buoi-hoc', 'ghi-nho']}
    >
      {(enrollment) => (
        <StudentPracticeGate enrollment={enrollment}>
          <AiPracticeWorkspace
            key={`${enrollment.id}:session:${id}`}
            enrollment={enrollment}
            initialSessionId={id}
          />
        </StudentPracticeGate>
      )}
    </EnrollmentArea>
  );
}

function StudentBilling({ enrollment }: { enrollment: Enrollment }) {
  const [revision, setRevision] = useState(0);
  const creditsLoad = useLoad(enrollment.id + ':billing', (signal) =>
    ledger(enrollment.id, signal),
  );
  const { result, reload } = creditsLoad;
  const purchase = useLoad(
    enrollment.id + ':billing-first-purchase:' + revision,
    loadFirstPurchase,
  );
  const firstPurchase =
    purchase.result.state === 'ready' &&
    purchase.result.data.request?.enrollment_id === enrollment.id
      ? purchase.result.data
      : undefined;
  const bookingLabel =
    result.state === 'ready' && firstPurchase?.paid !== false
      ? bookingActionLabel(enrollment, result.data.totals.available)
      : undefined;
  function handleRefreshAll() {
    reload();
    setRevision((n) => n + 1);
  }
  return (
    <>
      <Heading
        title="Học phí & hoàn buổi"
        hint="Mua buổi qua VietQR, theo dõi gói học và hoàn buổi chưa sử dụng."
        aside={
          <>
            <Button type="button" variant="outline" size="sm" onClick={handleRefreshAll}>
              <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              <span>Làm mới</span>
            </Button>
            {bookingLabel && (
              <Button variant="outline" size="sm" asChild>
                <Link to={withEnrollment('/student/lich-hoc', enrollment) + '&dat=1'}>
                  {bookingLabel}
                  <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
                </Link>
              </Button>
            )}
          </>
        }
      />
      <LearnerBillingConsole
        enrollment={enrollment}
        creditsLoad={creditsLoad}
        revision={revision}
        onBillingChanged={handleRefreshAll}
        firstPurchase={
          firstPurchase?.request && !firstPurchase.paid ? firstPurchase.request : undefined
        }
      />
    </>
  );
}

export function StudentArea({ user }: { user: User }) {
  const [params] = useSearchParams();
  return (
    <Suspense fallback={<LoadState />}>
      <Routes>
        <Route path="mua-buoi-dau" element={<Navigate to="/student/khoa-hoc" replace />} />
        <Route path="khoa-hoc" element={<StudentCatalogPage userId={user.id} />} />
        <Route
          path="hoc-phi"
          element={
            <EnrollmentArea
              scope="student:billing"
              heading={{
                title: 'Học phí & hoàn buổi',
                description:
                  'Tạo mã VietQR thanh toán học phí, theo dõi số buổi và gửi yêu cầu hoàn buổi.',
              }}
            >
              {(enrollment) => <StudentBilling enrollment={enrollment} />}
            </EnrollmentArea>
          }
        />
        <Route
          path="thanh-toan"
          element={
            <EnrollmentArea
              scope="student:billing"
              heading={{
                title: 'Học phí & hoàn buổi',
                description:
                  'Tạo mã VietQR thanh toán học phí, theo dõi số buổi và gửi yêu cầu hoàn buổi.',
              }}
            >
              {(enrollment) => <StudentBilling enrollment={enrollment} />}
            </EnrollmentArea>
          }
        />
        <Route
          path="lich-su-hoc"
          element={
            <EnrollmentArea
              scope="student:journal"
              heading={{
                title: 'Buổi học đã kết thúc',
                description: 'Xem lại lịch sử các buổi học theo khoảng thời gian.',
              }}
              resetParamsOnEnrollmentChange={['tu', 'den']}
            >
              {(enrollment) => <LearningJournal enrollment={enrollment} />}
            </EnrollmentArea>
          }
        />
        <Route
          path="tien-bo"
          element={
            <EnrollmentArea
              scope="student:progress"
              heading={{
                title: 'Tiến bộ học tập',
                description: 'Theo dõi kết quả đánh giá và thay đổi qua từng giai đoạn.',
              }}
            >
              {(enrollment) => <LearningProgress enrollment={enrollment} role="student" />}
            </EnrollmentArea>
          }
        />
        <Route
          index
          element={
            <EnrollmentArea
              scope="student:today"
              heading={{
                title: 'Hôm nay',
                description: 'Buổi học sắp tới, bài tập cần nộp và số buổi còn lại.',
              }}
            >
              {(enrollment) => <Today enrollment={enrollment} />}
            </EnrollmentArea>
          }
        />
        <Route
          path="lich-hoc"
          element={
            <EnrollmentArea
              scope="student:schedule"
              heading={{
                title: 'Lịch học',
                description: 'Xem các buổi đã đặt và tìm khung giờ học tiếp theo.',
              }}
              resetParamsOnEnrollmentChange={['dat', 'giao-vien', 'tuan']}
            >
              {(enrollment, updated) => (
                <Schedule enrollment={enrollment} onEnrollmentUpdated={updated} />
              )}
            </EnrollmentArea>
          }
        />
        <Route path="lich-hoc/:id" element={<LessonDetail user={user} />} />
        <Route
          path="nang-luc"
          element={
            <EnrollmentArea
              scope="student:competency"
              heading={{
                title: 'Hồ sơ năng lực',
                description: 'Xem điểm và nhận xét giáo viên đã công bố.',
              }}
              resetParamsOnEnrollmentChange={['danh-gia']}
            >
              {(enrollment) => <CompetencyProfile enrollment={enrollment} />}
            </EnrollmentArea>
          }
        />
        <Route
          path="lo-trinh"
          element={
            <EnrollmentArea
              scope="student:plan"
              heading={{
                title: 'Lộ trình học',
                description: 'Lộ trình theo mục tiêu, giáo viên duyệt trước khi học.',
              }}
              resetParamsOnEnrollmentChange={['lo-trinh']}
            >
              {(enrollment) => <StudentPlan enrollment={enrollment} />}
            </EnrollmentArea>
          }
        />
        <Route
          path="bang-hoc"
          element={
            <EnrollmentArea
              scope="student:kanban"
              heading={{
                title: 'Bảng học',
                description: 'Quản lý lộ trình, bài tập, gợi ý AI và thẻ tự thêm theo tiến độ.',
              }}
              resetParamsOnEnrollmentChange={['the']}
            >
              {(enrollment) => (
                <>
                  <Heading
                    title="Bảng học"
                    description="Quản lý lộ trình, bài tập, gợi ý AI và thẻ tự thêm."
                  />
                  <LearnerKanban enrollment={enrollment} />
                </>
              )}
            </EnrollmentArea>
          }
        />
        <Route
          path="bai-tap"
          element={
            <EnrollmentArea
              scope="student:assignments"
              heading={{
                title: 'Bài tập',
                description: 'Xem yêu cầu, nộp bài và đọc nhận xét từ giáo viên.',
              }}
            >
              {(enrollment) => <LearnerAssignmentsView enrollment={enrollment} />}
            </EnrollmentArea>
          }
        />
        <Route
          path="bai-tap/:id"
          element={
            <AssignmentDetail role="student" back={'/student/bai-tap?' + params.toString()} />
          }
        />
        <Route
          path="on-tap"
          element={
            <EnrollmentArea
              scope="student:review"
              heading={{
                title: 'Ôn tập & Sổ tay',
                description: 'Ôn từ vựng theo lịch nhắc thông minh và xem lại lỗi từ buổi học 1–1.',
              }}
              resetParamsOnEnrollmentChange={['ky-nang', 'muc-tieu', 'den-han', 'xem']}
            >
              {(enrollment) => (
                <LearnerReviewWorkspace key={enrollment.id} enrollment={enrollment} />
              )}
            </EnrollmentArea>
          }
        />
        <Route path="tu-luyen" element={<StudentPracticeRoute />} />
        <Route path="tu-luyen/phien/:sessionId" element={<StudentPracticeSessionRoute />} />
        <Route path="tu-luyen/:skillSlug" element={<StudentSkillPracticeRoute />} />
        <Route
          path="luyen-cau"
          element={
            <EnrollmentArea
              scope="student:sentence-drills"
              heading={{
                title: 'Chép & dịch câu',
                description: 'Nghe chép chính tả, xếp câu và dịch câu trong 5 phút.',
              }}
            >
              {(enrollment) => (
                <StudentSentenceDrillPage key={enrollment.id} enrollment={enrollment} />
              )}
            </EnrollmentArea>
          }
        />
        <Route
          path="cum-tu"
          element={
            <EnrollmentArea
              scope="student:phrases"
              heading={{
                title: 'Cụm từ thực chiến',
                description: 'Học 4 nhóm cụm từ thiết yếu theo lộ trình 4 bước.',
              }}
              resetParamsOnEnrollmentChange={['module']}
            >
              {(enrollment) => (
                <StudentPhraseStudioPage key={enrollment.id} enrollment={enrollment} />
              )}
            </EnrollmentArea>
          }
        />
        <Route
          path="video"
          element={
            <EnrollmentArea
              scope="student:video"
              heading={{
                title: 'Video & Shadowing',
                description: 'Luyện nghe, Shadowing, xếp câu và trắc nghiệm theo video.',
              }}
              resetParamsOnEnrollmentChange={['clip']}
            >
              {(enrollment) => (
                <StudentVideoShadowingPage key={enrollment.id} enrollment={enrollment} />
              )}
            </EnrollmentArea>
          }
        />
        <Route
          path="luyen-noi"
          element={
            <EnrollmentArea
              scope="student:speaking-ai"
              heading={{
                title: 'Luyện nói với AI',
                description: 'Hội thoại 1–1 theo chủ đề tự do, nhập vai và IELTS Speaking.',
              }}
              resetParamsOnEnrollmentChange={['chu-de']}
            >
              {(enrollment) => (
                <StudentAiSpeakingPage key={enrollment.id} enrollment={enrollment} />
              )}
            </EnrollmentArea>
          }
        />
        <Route path="tin-nhan" element={<ChatWorkspace user={user} role="student" />} />
        <Route path="ho-tro" element={<SupportTicketsPage user={user} role="student" />} />
        <Route
          path="de-thi"
          element={
            <EnrollmentArea
              scope="student:exams"
              heading={{
                title: 'Thi & Luyện đề',
                description: 'Làm bài kiểm tra giảng viên giao, đề AI bấm giờ và kho luyện đề.',
              }}
              resetParamsOnEnrollmentChange={['tab']}
            >
              {(enrollment) => <StudentExamsHub key={enrollment.id} enrollment={enrollment} />}
            </EnrollmentArea>
          }
        />
        <Route
          path="de-thi/tao-de"
          element={
            <EnrollmentArea
              scope="student:exam-generator"
              heading={{
                title: 'Tạo đề thi',
                description: 'Tạo đề luyện tập theo kỹ năng còn yếu từ ngân hàng đề.',
              }}
            >
              {(enrollment) => <ExamGeneratorPage key={enrollment.id} enrollment={enrollment} />}
            </EnrollmentArea>
          }
        />
        <Route path="de-thi/lam-bai/:attemptId" element={<ExamRunner />} />
        <Route
          path="*"
          element={
            <Empty action={<TextLink to="/student">Về trang chính</TextLink>}>
              Không tìm thấy trang này.
            </Empty>
          }
        />
      </Routes>
    </Suspense>
  );
}
