import { useEffect, useState } from 'react';
import {
  Link,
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
  IconClipboardText,
  IconClock,
  IconMap2,
  IconSparkles,
} from '@tabler/icons-react';
import { collectPages, request, safeHttpsUrl, useAction, useLoad } from './api';
import type { Assignment, Enrollment, Input, Lesson, Output, Plan } from './api';
import { copy, errorCode, errorMessage } from './copy';
import {
  dateKey,
  dayWithWeekday,
  fullDay,
  midnight,
  shiftDay,
  timeRange,
  weekStart,
} from './dates';
import { EnrollmentArea, loadTeachers } from './enrollments';
import { loadScheduleLimits } from './availability-data';
import { AssignmentDetail } from './learning';
import { LessonBooking } from './lesson-booking';
import { RescheduleModal } from './lesson-reschedule';
import { skillNames } from './assessment-data';
import { CompetencyProfile } from './competency-profile';
import { ActivityGoals } from './activity-goals';
import { LessonAgendaPanel } from './lesson-agenda';
import { LessonNotes, preserveLessonFlags } from './lesson-notes';
import { LessonFeedback } from './lesson-feedback';
import type { User } from './api';
import { StageProgress } from './stage-progress';
import { LearningProgress } from './learning-progress';
import { LearningLinks } from './learning-links';
import { LearningJournal } from './learning-journal';
import { PaymentOrdersPanel } from './billing-orders';
import { RefundsPanel } from './billing-refunds';
import { CreditLedger } from './credit-ledger';
import { StudentPaymentRecords } from './billing-records';
import { pendingAssignments, taskStatus } from './today-tasks';
import { ReassessmentReminder } from './reassessment';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { aiPracticeDescription, AiPracticeWorkspace } from './ai-practice';
import { StudentDailyPlan } from './student-daily-plan';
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
  WeekControls,
} from './ui';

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
    const next = lessons
      .filter(
        (lesson) =>
          lesson.enrollment_id === enrollment.id && Date.parse(lesson.ends_at) > now.getTime(),
      )
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
    return {
      next,
      teacher: teachers.find((teacher) => teacher.id === next?.teacher_id)?.display_name,
    };
  });
  const { result, reload } = useLoad(enrollment.id + ':today', async (signal) => {
    const [credits, plans, assignments] = await Promise.all([
      ledger(enrollment.id, signal),
      publishedPlan(enrollment.id, signal),
      collectPages<Assignment>('/assignments', { enrollment_id: enrollment.id }, signal),
    ]);
    const tasks = pendingAssignments(assignments);
    return {
      credits: credits.totals,
      detailedCredits: credits.detailed_totals,
      plan: plans[0],
      tasks,
      hasAssignments: assignments.length > 0,
      hasSubmittedAssignments: assignments.some((row) => row.submission_state === 'submitted'),
      hasReviewedAssignments: assignments.some((row) => row.submission_state === 'reviewed'),
    };
  });
  const upcomingLesson = upcoming.result.state === 'ready' ? upcoming.result.data : undefined;
  const next = upcomingLesson?.next;
  const teacher = upcomingLesson?.teacher;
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
  const showLesson = !onboardingGate || upcoming.result.state !== 'ready' || Boolean(next);

  return (
    <>
      <Heading
        title="Hôm nay"
        description="Buổi học sắp tới, bài tập cần nộp và số buổi còn lại."
        aside={
          <span className="page-date">
            <IconCalendar size={18} aria-hidden="true" />
            {fullDay(new Date())}
          </span>
        }
      />
      <ReassessmentReminder role="student" />
      {onboardingGate && (
        <section className="panel section-gap" aria-label="Tiến trình đầu vào">
          <div className="panel-heading">
            <div>
              <p className="eyebrow">Đầu vào bắt buộc</p>
              <h2>
                {enrollment.onboarding_status === 'awaiting_diagnostic'
                  ? 'Đặt buổi đánh giá đầu vào với giáo viên phụ trách'
                  : 'Đang chờ hoàn tất đánh giá và lộ trình học'}
              </h2>
            </div>
            <span className="pill pending">
              {enrollment.onboarding_status === 'awaiting_diagnostic'
                ? 'Bước 1: Đánh giá đầu vào'
                : 'Bước 2: Chờ lộ trình'}
            </span>
          </div>
          <p className="muted">
            {enrollment.onboarding_status === 'awaiting_diagnostic'
              ? 'Hồ sơ này yêu cầu 1 buổi đánh giá đầu vào với giáo viên phụ trách trước khi đặt lịch học tự do.'
              : 'Bạn đã đặt hoặc hoàn thành buổi đánh giá đầu vào. Hãy chờ giáo viên công bố đánh giá năng lực và lộ trình học trước khi đặt buổi tiếp theo.'}
          </p>
          {enrollment.onboarding_status === 'awaiting_diagnostic' &&
            enrollment.status === 'active' &&
            result.state === 'ready' && (
              <div className="form-actions">
                {noCredits && <p>Đã hết số buổi có thể đặt.</p>}
                <Link
                  className="button primary"
                  to={noCredits ? billing : schedule + '&giao-vien=' + enrollment.mentor_id}
                >
                  {noCredits ? 'Xem học phí' : 'Đặt buổi đánh giá đầu vào'}
                  <IconArrowRight size={18} aria-hidden="true" />
                </Link>
              </div>
            )}
        </section>
      )}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          <div className={showLesson ? 'hero-grid' : undefined}>
            {showLesson && (
              <section className="lesson-hero" aria-labelledby="lesson-hero-title">
                {upcoming.result.state === 'ready' ? (
                  <>
                    <div className="hero-copy">
                      <p className="eyebrow">{next ? 'Buổi học tiếp theo' : 'Lịch học 1–1'}</p>
                      <h2 id="lesson-hero-title">
                        {next ? (
                          <>
                            Tiếng Anh <span className="keep-together">1–1</span>
                            {teacher && ' với ' + teacher}
                          </>
                        ) : (
                          'Bạn chưa có buổi học sắp tới.'
                        )}
                      </h2>
                      <p className="hero-detail">
                        {next ? (
                          <>
                            <IconClock size={21} aria-hidden="true" />{' '}
                            <span>
                              {dayWithWeekday(next.starts_at)} ·{' '}
                              <span className="keep-together">
                                {timeRange(next.starts_at, next.ends_at)}
                              </span>
                            </span>
                          </>
                        ) : enrollment.status !== 'active' ? (
                          'Hồ sơ hiện không thể đặt lịch.'
                        ) : noCredits ? (
                          'Đã hết số buổi có thể đặt.'
                        ) : (
                          'Chọn giáo viên và giờ còn trống để đặt buổi học.'
                        )}
                      </p>
                      {(next || bookingLabel || (noCredits && enrollment.status === 'active')) && (
                        <Link
                          className="button hero-button"
                          to={
                            next
                              ? withEnrollment('/student/lich-hoc/' + next.id, enrollment)
                              : noCredits
                                ? billing
                                : schedule
                          }
                        >
                          {next ? 'Xem buổi học' : noCredits ? 'Xem học phí' : bookingLabel}
                          <IconArrowRight size={20} aria-hidden="true" />
                        </Link>
                      )}
                    </div>
                    {next ? (
                      <div className="hero-date" aria-hidden="true">
                        <span>{dateKey(next.starts_at).slice(8)}</span>
                        <small>THÁNG {Number(dateKey(next.starts_at).slice(5, 7))}</small>
                      </div>
                    ) : (
                      <div className="hero-date hero-calendar" aria-hidden="true">
                        <IconCalendar size={78} stroke={1.15} />
                      </div>
                    )}
                  </>
                ) : (
                  <div className="hero-copy">
                    <h2 id="lesson-hero-title">Lịch học 1–1</h2>
                    <LoadState
                      {...(upcoming.result.state === 'error' && {
                        message: 'Không tải được buổi học sắp tới. ' + upcoming.result.message,
                        retry: upcoming.reload,
                      })}
                    />
                  </div>
                )}
              </section>
            )}
            <Balance
              credits={result.data.credits}
              detailed={result.data.detailedCredits}
              action={
                <>
                  {next && bookingLabel && !onboardingGate && (
                    <Link className="button secondary" to={schedule}>
                      {copy.book}
                      <IconArrowRight size={18} aria-hidden="true" />
                    </Link>
                  )}
                  <Link
                    className="button secondary"
                    to={withEnrollment('/student/hoc-phi', enrollment)}
                  >
                    Học phí &amp; hoàn buổi
                  </Link>
                </>
              }
            />
          </div>
          <div className="work-grid">
            <section className="panel">
              <div className="panel-heading">
                <h2>Bài tập cần làm</h2>
                <TextLink to={withEnrollment('/student/bai-tap', enrollment)}>Xem bài tập</TextLink>
              </div>
              {result.data.tasks.length ? (
                result.data.tasks.map((assignment) => (
                  <Link
                    key={assignment.id}
                    className="list-row task-link"
                    to={withEnrollment('/student/bai-tap/' + assignment.id, enrollment)}
                  >
                    <span className="tile-icon">
                      <IconClipboardText size={23} aria-hidden="true" />
                    </span>
                    <span className="row-copy">
                      <strong>{assignment.title}</strong>
                      <span>{assignmentDeadline(assignment)}</span>
                    </span>
                    <span className="pill pending">
                      {assignment.submission_state === 'revision_requested'
                        ? 'Cần sửa bài'
                        : assignment.submission_state === 'revision_expired'
                          ? 'Quá hạn sửa'
                          : taskStatus(assignment.action_due_at)}
                    </span>
                    <IconChevronRight size={18} aria-hidden="true" />
                  </Link>
                ))
              ) : (
                <Empty>
                  {result.data.hasAssignments
                    ? result.data.hasSubmittedAssignments
                      ? result.data.hasReviewedAssignments
                        ? 'Bạn đã nộp tất cả bài tập được giao. Một số bài đã có nhận xét; các bài còn lại đang chờ chấm.'
                        : 'Bạn đã nộp tất cả bài tập được giao. Các bài nộp đang chờ giáo viên chấm.'
                      : 'Bạn đã nộp tất cả bài tập được giao. Xem điểm và nhận xét trong Bài tập.'
                    : copy.noAssignments}
                </Empty>
              )}
            </section>
            <section className="panel">
              <div className="panel-heading">
                <h2>Lộ trình học</h2>
              </div>
              {result.data.plan ? (
                <>
                  <div className="list-row no-line">
                    <span className="tile-icon">
                      <IconMap2 size={23} aria-hidden="true" />
                    </span>
                    <div className="row-copy">
                      <strong>{result.data.plan.goal}</strong>
                      <span>{result.data.plan.items.length} mục tiêu học tập</span>
                    </div>
                  </div>
                  <TextLink to={withEnrollment('/student/lo-trinh', enrollment)}>
                    Xem lộ trình
                  </TextLink>
                </>
              ) : (
                <Empty>Giáo viên chưa công bố lộ trình của bạn.</Empty>
              )}
            </section>
          </div>
          <section className="panel" aria-label="Tự luyện AI giữa buổi học">
            <div className="panel-heading">
              <h2>Tự luyện AI giữa buổi học</h2>
              <Link
                className="button secondary"
                to={withEnrollment('/student/tu-luyen', enrollment)}
              >
                <IconSparkles size={18} aria-hidden="true" />
                <span>Tự luyện AI</span>
              </Link>
            </div>
            <StudentDailyPlan enrollment={enrollment} />
          </section>
        </>
      )}
    </>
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
  const [start, setStart] = useState(weekStart);
  const { result: booking, reload: retryBooking } = useLoad(
    enrollment.id + ':schedule-booking:' + enrollment.status + ':' + enrollment.onboarding_status,
    async (signal) => {
      if (!bookingActionLabel(enrollment, 1)) return undefined;
      const credits = await ledger(enrollment.id, signal);
      return bookingActionLabel(enrollment, credits.totals.available);
    },
  );
  const { result, reload } = useLoad(start, async (signal) => {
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
  const bookingLabel =
    booking.state === 'ready'
      ? booking.data
      : booking.state === 'error'
        ? bookingActionLabel(enrollment, 1)
        : undefined;
  return (
    <>
      <Heading
        title="Lịch học"
        description="Xem các buổi đã đặt theo tuần."
        aside={
          bookingLabel && (
            <Link
              className="button primary"
              to={withEnrollment('/student/lich-hoc', enrollment) + '&dat=1'}
            >
              {bookingLabel}
              <IconArrowRight size={18} aria-hidden="true" />
            </Link>
          )
        }
      />
      {booking.state === 'error' && (
        <LoadState message="Chưa kiểm tra được số buổi còn lại." retry={retryBooking} />
      )}
      <section className="panel">
        <div className="panel-heading">
          <h2>Buổi học trong tuần</h2>
          <WeekControls start={start} change={setStart} />
        </div>
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.lessons.length ? (
          result.data.lessons.map((lesson) => {
            const teacherName = result.data.teacherNames.get(lesson.teacher_id);
            return (
              <LessonRow
                key={lesson.id}
                lesson={lesson}
                name={teacherName ? 'Tiếng Anh 1–1 với ' + teacherName : 'Tiếng Anh 1–1'}
              >
                {lesson.lesson_kind === 'diagnostic' && (
                  <span className="pill">Đánh giá đầu vào</span>
                )}
                {lesson.reschedule_count > 0 && (
                  <span className="pill">Đã đổi lịch ({lesson.reschedule_count})</span>
                )}
                {lesson.series_id && <span className="pill">Lịch hàng tuần</span>}
                <TextLink to={withEnrollment('/student/lich-hoc/' + lesson.id, enrollment)}>
                  Xem buổi học
                </TextLink>
              </LessonRow>
            );
          })
        ) : (
          <Empty>Tuần này chưa có buổi học.</Empty>
        )}
      </section>
    </>
  );
}

function LessonDetail({ user }: { user: User }) {
  const id = useParams().id ?? '';
  return <StudentLessonDetail key={id} id={id} user={user} />;
}

function StudentLessonDetail({ id, user }: { id: string; user: User }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [updated, setUpdated] = useState<Lesson>();
  const [cancel, setCancel] = useState(false);
  const [rescheduling, setRescheduling] = useState(false);
  const [late, setLate] = useState(false);
  const [reason, setReason] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [params] = useSearchParams();
  const action = useAction();
  useEffect(() => {
    const state = location.state as { confirmation?: string } | null;
    setUpdated(undefined);
    setCancel(false);
    setRescheduling(false);
    setConfirmation(state?.confirmation ?? '');
  }, [id, location.state]);
  const { result, reload } = useLoad(id, async (signal) => {
    const [lesson, teachers] = await Promise.all([
      request<Lesson>('/lessons/' + encodeURIComponent(id), { signal }),
      loadTeachers(signal).catch(() => []),
    ]);
    return {
      lesson,
      teacherName: teachers.find((teacher) => teacher.id === lesson.teacher_id)?.display_name,
    };
  });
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
  return (
    <>
      <TextLink direction="back" to={'/student/lich-hoc?' + params.toString()}>
        Về lịch học
      </TextLink>
      <Heading
        title="Chi tiết buổi học"
        description={
          lesson.status === 'scheduled'
            ? 'Kiểm tra giờ học, liên kết phòng học và trạng thái buổi đã đặt.'
            : lesson.status === 'cancelled'
              ? 'Xem trạng thái và số buổi còn lại.'
              : 'Xem kết quả và nhận xét của buổi học.'
        }
      />
      {confirmation && <Notice>{confirmation}</Notice>}
      {action.error && !cancel && <Notice error>{action.error}</Notice>}
      <section className="panel">
        <LessonRow
          lesson={lesson}
          name={teacherName ? 'Tiếng Anh 1–1 với ' + teacherName : 'Tiếng Anh 1–1'}
        >
          {lesson.lesson_kind === 'diagnostic' && <span className="pill">Đánh giá đầu vào</span>}
          {lesson.reschedule_count > 0 && (
            <span className="pill">
              Đã đổi lịch ({lesson.reschedule_count}
              {policy?.reschedule_limit != null ? '/' + policy.reschedule_limit : ''})
            </span>
          )}
          {lesson.series_id && <span className="pill">Lịch hàng tuần</span>}
        </LessonRow>
        <div className="form-actions">
          {(() => {
            const meetingLink =
              lesson.status === 'scheduled' ? safeHttpsUrl(lesson.meeting_url) : null;
            return (
              meetingLink && (
                <>
                  <a
                    className="button primary"
                    href={meetingLink.href}
                    title={meetingLink.host}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Mở liên kết buổi học
                  </a>
                  <span className="muted">({meetingLink.host})</span>
                </>
              )
            );
          })()}
          {!safeHttpsUrl(lesson.meeting_url) && lesson.status === 'scheduled' && (
            <p className="muted">Giáo viên chưa thêm liên kết cho buổi học này.</p>
          )}
          {canReschedule && (
            <button
              type="button"
              className="button secondary"
              disabled={action.busy}
              onClick={() => openScheduleAction('reschedule')}
            >
              Đổi giờ học
            </button>
          )}
          {policy?.cancellation && (
            <button
              className="button secondary"
              type="button"
              disabled={action.busy}
              onClick={() => openScheduleAction('cancel')}
            >
              Hủy buổi học
            </button>
          )}
        </div>
        {lesson.rescheduled_from_id && (
          <p className="muted">
            Buổi này được đổi từ buổi trước đó.{' '}
            <Link
              className="text-link"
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
          <p className="muted">
            Đã đạt giới hạn đổi giờ tối đa ({policy.reschedule_limit} lần) cho chuỗi buổi học này.
          </p>
        )}
        {policy?.reschedule_block === 'RESCHEDULE_WINDOW_CLOSED' && (
          <p className="muted">
            Cần đổi giờ trước giờ bắt đầu ít nhất {policy.reschedule_notice_hours} giờ.
            {policy.cancellation && ' Bạn vẫn có thể hủy buổi học nếu cần.'}
          </p>
        )}
      </section>
      <LessonAgendaPanel lesson={lesson} revision={lesson.version} />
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
      {(user.id === lesson.student_id || user.roles.includes('admin')) && (
        <LessonFeedback
          key={id + ':feedback'}
          lesson={lesson}
          canSubmit={user.id === lesson.student_id && user.roles.includes('student')}
        />
      )}
      <LessonCredits enrollmentId={lesson.enrollment_id} revision={lesson.version} />
      {cancel && (
        <Modal title="Hủy buổi học" busy={action.busy} close={() => setCancel(false)}>
          <p>
            {late
              ? copy.lateCancellation
              : 'Khi hủy, một buổi sẽ được trả lại vào số buổi còn lại của bạn.'}
          </p>
          <form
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
              <textarea
                id="cancel-reason"
                required
                maxLength={policy?.reason_max_length}
                value={reason}
                onChange={(event) => setReason(event.target.value)}
              />
            </Field>
            {action.error && <Notice error>{action.error}</Notice>}
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                disabled={action.busy}
                onClick={() => setCancel(false)}
              >
                Giữ lịch
              </button>
              <button
                className="button destructive"
                disabled={action.busy || !reason.trim() || !policy?.cancellation}
              >
                {action.busy ? 'Đang hủy…' : 'Hủy buổi học'}
              </button>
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
    </>
  );
}

function LessonCredits({ enrollmentId, revision }: { enrollmentId: string; revision: number }) {
  const { result, reload } = useLoad(enrollmentId + ':' + revision, (signal) =>
    ledger(enrollmentId, signal),
  );
  return (
    <div className="section-gap">
      {result.state === 'ready' ? (
        <Balance credits={result.data.totals} detailed={result.data.detailed_totals} />
      ) : (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      )}
    </div>
  );
}

function StudentPlan({ enrollment }: { enrollment: Enrollment }) {
  const [params, setParams] = useSearchParams();
  const { result, reload } = useLoad(enrollment.id, async (signal) => {
    const [current, previous] = await Promise.all([
      publishedPlan(enrollment.id, signal),
      collectPages<Plan>(
        '/enrollments/' + enrollment.id + '/learning-plans',
        { status: 'retired' },
        signal,
      ),
    ]);
    return [...current, ...previous]
      .filter((row) => row.published_at)
      .sort((a, b) => b.revision - a.revision);
  });
  const selected = params.get('lo-trinh');
  const current =
    result.state === 'ready'
      ? selected
        ? result.data.find((row) => row.id === selected)
        : (result.data.find((row) => row.status === 'published') ?? result.data[0])
      : undefined;
  return (
    <>
      <Heading
        title="Lộ trình học"
        description="Xem các mục tiêu đã được giáo viên công bố."
        aside={
          <Link className="button secondary" to={withEnrollment('/student/tu-luyen', enrollment)}>
            <IconSparkles size={18} aria-hidden="true" />
            <span>Tự luyện AI</span>
          </Link>
        }
      />
      <LearningLinks role="student" enrollment={enrollment} />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : result.data.length ? (
        <>
          <div className="panel student-plan-selection">
            <Field id="student-plan-choice" label="Phiên bản lộ trình">
              <select
                id="student-plan-choice"
                value={current?.id ?? ''}
                onChange={(event) => {
                  const next = new URLSearchParams(params);
                  next.set('ho-so', enrollment.id);
                  next.set('lo-trinh', event.target.value);
                  setParams(next);
                }}
              >
                {!current && (
                  <option value="" disabled>
                    Chọn phiên bản lộ trình
                  </option>
                )}
                {result.data.map((row) => (
                  <option key={row.id} value={row.id}>
                    Phiên bản {row.revision} ·{' '}
                    {row.status === 'published' ? 'Đang áp dụng' : 'Phiên bản trước'}
                    {row.published_at ? ' · Công bố ' + fullDay(row.published_at) : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>
          {current ? (
            <StageProgress
              key={current.id}
              plan={current}
              practiceHref={(item) =>
                current.status === 'published'
                  ? withEnrollment('/student/tu-luyen', enrollment) +
                    '&muc-tieu=' +
                    encodeURIComponent(item.id) +
                    '&ky-nang=' +
                    item.skill
                  : undefined
              }
              vocabHref={(item) =>
                current.status === 'published'
                  ? withEnrollment('/student/tu-luyen', enrollment) +
                    '&muc=so-tu&muc-tieu=' +
                    encodeURIComponent(item.id)
                  : undefined
              }
            />
          ) : (
            <Empty>
              Phiên bản này không có trong các lộ trình bạn được xem. Chọn một phiên bản ở phía
              trên.
            </Empty>
          )}
        </>
      ) : (
        <Empty>Giáo viên chưa công bố lộ trình của bạn.</Empty>
      )}
    </>
  );
}

function StudentAssignments({ enrollment }: { enrollment: Enrollment }) {
  const { result, reload } = useLoad(enrollment.id, (signal) =>
    collectPages<Assignment>('/assignments', { enrollment_id: enrollment.id }, signal),
  );
  return (
    <>
      <Heading
        title="Bài tập"
        description="Xem yêu cầu, nộp bài và đọc nhận xét từ giáo viên."
        aside={
          <Link className="button secondary" to={withEnrollment('/student/tu-luyen', enrollment)}>
            <IconSparkles size={18} aria-hidden="true" />
            <span>Tự luyện AI</span>
          </Link>
        }
      />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <section className="panel">
          {result.data.length ? (
            result.data.map((assignment) => (
              <Link
                className="list-row task-link"
                key={assignment.id}
                to={withEnrollment('/student/bai-tap/' + assignment.id, enrollment)}
              >
                <span className="tile-icon">
                  <IconClipboardText size={23} aria-hidden="true" />
                </span>
                <span className="row-copy">
                  <strong>{assignment.title}</strong>
                  <span>
                    {assignmentDeadline(assignment)}
                    {assignment.focus_skill ? ' · ' + skillNames[assignment.focus_skill] : ''}
                  </span>
                </span>
                <AssignmentState assignment={assignment} />
                <IconChevronRight size={19} aria-hidden="true" />
              </Link>
            ))
          ) : (
            <Empty>{copy.noAssignments}</Empty>
          )}
        </section>
      )}
    </>
  );
}

function StudentBilling({ enrollment }: { enrollment: Enrollment }) {
  const [refundSync, setRefundSync] = useState(0);
  const [ledgerSync, setLedgerSync] = useState(0);
  const { result, reload } = useLoad(enrollment.id + ':billing', (signal) =>
    ledger(enrollment.id, signal),
  );
  const bookingLabel =
    result.state === 'ready'
      ? bookingActionLabel(enrollment, result.data.totals.available)
      : undefined;
  return (
    <>
      <Heading
        title="Học phí & hoàn buổi"
        description="Tạo mã VietQR thanh toán học phí, theo dõi số buổi và gửi yêu cầu hoàn buổi."
      />
      <div className="section-gap">
        {result.state === 'ready' ? (
          <Balance
            credits={result.data.totals}
            detailed={result.data.detailed_totals}
            action={
              bookingLabel && (
                <Link
                  className="button secondary"
                  to={withEnrollment('/student/lich-hoc', enrollment) + '&dat=1'}
                >
                  {bookingLabel}
                  <IconArrowRight size={18} aria-hidden="true" />
                </Link>
              )
            }
          />
        ) : (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        )}
      </div>
      <div className="section-gap">
        <PaymentOrdersPanel
          enrollment={enrollment}
          onOrderPaid={() => {
            reload();
            setLedgerSync((n) => n + 1);
            setRefundSync((n) => n + 1);
          }}
        />
      </div>
      <div className="section-gap">
        <RefundsPanel
          key={enrollment.id + ':' + refundSync}
          enrollment={enrollment}
          role="student"
          onChanged={() => {
            reload();
            setLedgerSync((n) => n + 1);
          }}
        />
      </div>
      <CreditLedger enrollmentId={enrollment.id} role="student" revision={ledgerSync} />
      <StudentPaymentRecords enrollmentId={enrollment.id} revision={ledgerSync} />
    </>
  );
}

export function StudentArea({ user }: { user: User }) {
  const [params] = useSearchParams();
  return (
    <Routes>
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
              description: 'Xem các mục tiêu đã được giáo viên công bố.',
            }}
          >
            {(enrollment) => <StudentPlan enrollment={enrollment} />}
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
            {(enrollment) => <StudentAssignments enrollment={enrollment} />}
          </EnrollmentArea>
        }
      />
      <Route
        path="bai-tap/:id"
        element={<AssignmentDetail role="student" back={'/student/bai-tap?' + params.toString()} />}
      />
      <Route
        path="tu-luyen"
        element={
          <EnrollmentArea
            scope="student:practice"
            heading={{
              title: 'Tự luyện AI',
              description: aiPracticeDescription,
            }}
          >
            {(enrollment) => <AiPracticeWorkspace key={enrollment.id} enrollment={enrollment} />}
          </EnrollmentArea>
        }
      />
      <Route
        path="*"
        element={
          <Empty action={<TextLink to="/student">Về trang chính</TextLink>}>
            Không tìm thấy trang này.
          </Empty>
        }
      />
    </Routes>
  );
}
