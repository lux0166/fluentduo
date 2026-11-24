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
import { collectPages, request, timeoutSignal, useAction, useLoad } from './api';
import type { Assignment, Enrollment, Input, Lesson, Output, Plan, Slot } from './api';
import { copy, errorCode, errorMessage } from './copy';
import {
  DAY_MS,
  LATE_NOTICE_MS,
  MAX_BOOKING_DAYS,
  MAX_STUDENT_RESCHEDULES,
  SERIES_MAX_WEEKS,
  SERIES_MIN_WEEKS,
  SERIES_WEEK_OPTIONS,
  dateKey,
  dayWithWeekday,
  fullDay,
  midnight,
  shiftDay,
  timeLabel,
  timeRange,
  weekStart,
} from './dates';
import { EnrollmentArea, loadTeachers } from './enrollments';
import { AssignmentDetail } from './learning';
import { skillNames } from './assessment-data';
import { CompetencyProfile } from './competency-profile';
import { ActivityGoals } from './activity-goals';
import { LessonAgendaPanel } from './lesson-agenda';
import { LessonNotes } from './lesson-notes';
import { LessonFeedback } from './lesson-feedback';
import type { User } from './api';
import { StageProgress } from './stage-progress';
import { LearningProgress } from './learning-progress';
import { LearningLinks } from './learning-links';
import { LearningJournal } from './learning-journal';
import { PaymentOrdersPanel } from './billing-orders';
import { RefundsPanel } from './billing-refunds';
import { pendingAssignments, taskStatus } from './today-tasks';
import { ReassessmentReminder } from './reassessment';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { AiPracticeWorkspace } from './ai-practice';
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

function Today({ enrollment }: { enrollment: Enrollment }) {
  const { result, reload } = useLoad(enrollment.id + ':today', async (signal) => {
    const now = new Date();
    const [lessons, teachers, credits, plans, assignments] = await Promise.all([
      lessonList(
        signal,
        now.toISOString(),
        new Date(now.getTime() + MAX_BOOKING_DAYS * DAY_MS).toISOString(),
        'scheduled',
      ),
      loadTeachers(signal),
      ledger(enrollment.id, signal),
      publishedPlan(enrollment.id, signal),
      collectPages<Assignment>('/assignments', { enrollment_id: enrollment.id }, signal),
    ]);
    const next = lessons
      .filter(
        (lesson) =>
          lesson.enrollment_id === enrollment.id && Date.parse(lesson.ends_at) > now.getTime(),
      )
      .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];
    const tasks = pendingAssignments(assignments);
    return {
      next,
      teacher: teachers.find((teacher) => teacher.id === next?.teacher_id)?.display_name,
      credits: credits.totals,
      detailedCredits: credits.detailed_totals,
      plan: plans[0],
      tasks,
      hasAssignments: assignments.length > 0,
      hasSubmittedAssignments: assignments.some((row) => row.submission_state === 'submitted'),
      hasReviewedAssignments: assignments.some((row) => row.submission_state === 'reviewed'),
    };
  });
  const schedule = withEnrollment('/student/lich-hoc', enrollment) + '&dat=1';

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
      {enrollment.onboarding_policy_snapshot === 'diagnostic_required' &&
        enrollment.onboarding_status !== 'ready' && (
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
            {enrollment.onboarding_status === 'awaiting_diagnostic' && (
              <div className="form-actions">
                <Link
                  className="button primary"
                  to={schedule + '&giao-vien=' + enrollment.mentor_id}
                >
                  Đặt buổi đánh giá đầu vào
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
          <div className="hero-grid">
            <section className="lesson-hero" aria-labelledby="lesson-hero-title">
              <div className="hero-copy">
                <p className="eyebrow">
                  <span className="signal" />{' '}
                  {result.data.next ? 'Buổi học tiếp theo' : 'Lịch học 1–1'}
                </p>
                <h2 id="lesson-hero-title">
                  {result.data.next ? (
                    <>
                      Tiếng Anh <span className="keep-together">1–1</span>
                      {result.data.teacher && ' với ' + result.data.teacher}
                    </>
                  ) : (
                    'Bạn chưa có buổi học sắp tới.'
                  )}
                </h2>
                <p className="hero-detail">
                  {result.data.next ? (
                    <>
                      <IconClock size={21} aria-hidden="true" />{' '}
                      <span>
                        {dayWithWeekday(result.data.next.starts_at)} ·{' '}
                        <span className="keep-together">
                          {timeRange(result.data.next.starts_at, result.data.next.ends_at)}
                        </span>
                      </span>
                    </>
                  ) : (
                    'Chọn giáo viên và giờ còn trống để đặt buổi học.'
                  )}
                </p>
                <Link
                  className="button hero-button"
                  to={
                    result.data.next
                      ? withEnrollment('/student/lich-hoc/' + result.data.next.id, enrollment)
                      : schedule
                  }
                >
                  {result.data.next ? 'Xem buổi học' : copy.book}
                  <IconArrowRight size={20} aria-hidden="true" />
                </Link>
              </div>
              {result.data.next ? (
                <div className="hero-date" aria-hidden="true">
                  <span>{dateKey(result.data.next.starts_at).slice(8)}</span>
                  <small>THÁNG {Number(dateKey(result.data.next.starts_at).slice(5, 7))}</small>
                </div>
              ) : (
                <div className="hero-date hero-calendar" aria-hidden="true">
                  <IconCalendar size={78} stroke={1.15} />
                </div>
              )}
            </section>
            <Balance
              credits={result.data.credits}
              detailed={result.data.detailedCredits}
              action={
                <>
                  {result.data.next && (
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
              <div>
                <p className="eyebrow">Luyện tập Nghe, Nói, Đọc &amp; Viết</p>
                <h2>Tự luyện AI giữa buổi học</h2>
              </div>
              <Link
                className="button secondary"
                to={withEnrollment('/student/tu-luyen', enrollment)}
              >
                <IconSparkles size={18} aria-hidden="true" />
                <span>Tự luyện AI</span>
              </Link>
            </div>
          </section>
        </>
      )}
    </>
  );
}

type SeriesPreview = Output<'/api/v1/lesson-series/preview', 'post', 200>;
type SeriesBookResult = Output<'/api/v1/lesson-series', 'post', 201>;
type RescheduledResult = Output<'/api/v1/lessons/{id}/reschedules', 'post', 201>;

const seriesSlotStatus: Record<SeriesPreview['slots'][number]['status'], string> = {
  available: 'Còn trống',
  conflict: 'Trùng lịch',
  outside_availability: 'Ngoài giờ rảnh',
  outside_window: 'Quá cửa sổ đặt lịch',
};

function WeekDayGrid({
  start,
  day,
  today,
  limit,
  onSelect,
}: {
  start: string;
  day: string;
  today: string;
  limit: string;
  onSelect: (nextDay: string) => void;
}) {
  return (
    <div className="day-grid" aria-label="Ngày học">
      {['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'].map((label, index) => {
        const value = shiftDay(start, index);
        return (
          <button
            key={value}
            type="button"
            className="day-button"
            disabled={value < today || value > limit}
            aria-label={fullDay(value)}
            aria-pressed={day === value}
            onClick={() => onSelect(value)}
          >
            <span>{label}</span>
            <strong>{value.slice(8)}</strong>
          </button>
        );
      })}
    </div>
  );
}

function Booking({
  enrollment,
  onEnrollmentUpdated,
}: {
  enrollment: Enrollment;
  onEnrollmentUpdated: (row: Enrollment) => void;
}) {
  const [params, setParams] = useSearchParams();
  const teacherId = params.get('giao-vien') ?? enrollment.mentor_id;
  const [mode, setMode] = useState<'single' | 'weekly'>('single');
  const [seriesWeeks, setSeriesWeeks] = useState<number>(SERIES_MAX_WEEKS);
  const [start, setStart] = useState(weekStart);
  const [day, setDay] = useState(dateKey);
  const [slot, setSlot] = useState<Slot>();
  const [seriesPreview, setSeriesPreview] = useState<SeriesPreview>();
  const [selectedWeeks, setSelectedWeeks] = useState<number[]>([]);
  const [confirmation, setConfirmation] = useState('');
  const action = useAction();
  const today = dateKey();
  const limit = shiftDay(today, MAX_BOOKING_DAYS);
  const teachers = useLoad(enrollment.id + ':booking-teachers', loadTeachers);
  const selectedTeacher =
    teachers.result.state === 'ready'
      ? teachers.result.data.find((row) => row.id === teacherId)
      : undefined;
  useEffect(() => {
    setSlot(undefined);
    setSeriesPreview(undefined);
  }, [teacherId, start]);
  const credits = useLoad(enrollment.id + ':booking-credits', (signal) =>
    ledger(enrollment.id, signal),
  );
  const slots = useLoad(
    enrollment.id + ':' + teacherId + ':' + start + ':' + teachers.result.state,
    async (signal) => {
      const search = new URLSearchParams({
        teacher_id: teacherId,
        from: midnight(start),
        to: midnight(shiftDay(start, 7)),
      });
      const times = selectedTeacher
        ? await request<Slot[]>('/lesson-slots?' + search.toString(), { signal })
        : [];
      return {
        times,
        teacher: selectedTeacher?.display_name,
      };
    },
  );

  function moveWeek(next: string) {
    setStart(next);
    setDay(next < today ? today : next);
  }

  async function refreshEnrollment() {
    const rows = await collectPages<Enrollment>(
      '/enrollments',
      { student_id: enrollment.student_id },
      timeoutSignal(),
    );
    const fresh = rows.find((row) => row.id === enrollment.id);
    if (fresh) onEnrollmentUpdated(fresh);
  }

  const onboardingUnlocked =
    enrollment.onboarding_status === 'not_applicable' || enrollment.onboarding_status === 'ready';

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
    void action.run(async () => {
      const preview = await action.send<SeriesPreview>('/lesson-series/preview', {
        method: 'POST',
        body: {
          enrollment_id: enrollment.id,
          teacher_id: anchorSlot.teacher_id,
          anchor_starts_at: anchorSlot.starts_at,
          weeks: seriesWeeks,
        },
      });
      setSeriesPreview(preview);
      setSelectedWeeks(
        preview.slots.filter((item) => item.status === 'available').map((item) => item.week_index),
      );
    });
  }

  return (
    <>
      <TextLink direction="back" to={withEnrollment('/student/lich-hoc', enrollment)}>
        Về lịch học
      </TextLink>
      <Heading title={copy.book} description="Chọn giáo viên, ngày và khung giờ còn trống." />
      {confirmation && <Notice>{confirmation}</Notice>}
      {action.error && !slot && !seriesPreview && <Notice error>{action.error}</Notice>}
      {teachers.result.state !== 'ready' ? (
        <LoadState
          {...(teachers.result.state === 'error' && {
            message: teachers.result.message,
            retry: teachers.reload,
          })}
        />
      ) : (
        <section className="panel booking-teacher">
          <div className="booking-mode-bar">
            <div className="booking-mode-tabs" role="group" aria-label="Chế độ đặt lịch">
              <button
                type="button"
                className={mode === 'single' ? 'button primary' : 'button secondary'}
                aria-pressed={mode === 'single'}
                onClick={() => {
                  action.clearError();
                  setSeriesPreview(undefined);
                  setMode('single');
                }}
              >
                Đặt từng buổi
              </button>
              <button
                type="button"
                className={mode === 'weekly' ? 'button primary' : 'button secondary'}
                aria-pressed={mode === 'weekly'}
                onClick={() => {
                  action.clearError();
                  setSlot(undefined);
                  setMode('weekly');
                }}
              >
                Lặp hàng tuần ({SERIES_MIN_WEEKS}–{SERIES_MAX_WEEKS} tuần)
              </button>
            </div>
            {mode === 'weekly' && (
              <div className="series-weeks-field">
                <Field id="series-weeks" label="Số tuần lặp">
                  <select
                    id="series-weeks"
                    value={String(seriesWeeks)}
                    onChange={(event) => {
                      setSeriesPreview(undefined);
                      setSeriesWeeks(Number(event.target.value));
                    }}
                  >
                    {SERIES_WEEK_OPTIONS.map((weeks) => (
                      <option key={weeks} value={String(weeks)}>
                        {weeks} tuần
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            )}
          </div>
          <Field id="booking-teacher" label="Giáo viên cho buổi học">
            <select
              id="booking-teacher"
              value={teacherId}
              disabled={!teachers.result.data.length}
              onChange={(event) => {
                setSlot(undefined);
                setSeriesPreview(undefined);
                action.clearError();
                setConfirmation('');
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
              {teachers.result.data.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.display_name}
                  {row.id === enrollment.mentor_id ? ' · Giáo viên phụ trách' : ''}
                </option>
              ))}
            </select>
          </Field>
          <p>
            {enrollment.onboarding_status === 'awaiting_diagnostic'
              ? 'Buổi học đầu tiên là buổi đánh giá đầu vào và cần đặt với giáo viên phụ trách lộ trình.'
              : enrollment.onboarding_status === 'awaiting_plan'
                ? 'Hồ sơ đang chờ hoàn tất đánh giá năng lực và công bố lộ trình học trước khi đặt thêm buổi mới.'
                : 'Giáo viên phụ trách theo dõi hồ sơ và lộ trình. Bạn có thể đặt buổi với giáo viên khác còn giờ trống.'}
          </p>
        </section>
      )}
      {teachers.result.state !== 'ready' ? null : slots.result.state !== 'ready' ||
        credits.result.state !== 'ready' ? (
        <LoadState
          {...(slots.result.state === 'error'
            ? { message: slots.result.message, retry: slots.reload }
            : credits.result.state === 'error'
              ? { message: credits.result.message, retry: credits.reload }
              : {})}
        />
      ) : (
        <div className="hero-grid booking-grid">
          <section className="panel">
            <div className="panel-heading">
              <div>
                <h2>Chọn ngày học</h2>
                <p>
                  {slots.result.data.teacher ?? 'Chọn giáo viên để xem giờ trống'} · Giờ Việt Nam
                </p>
              </div>
              <WeekControls
                start={start}
                change={moveWeek}
                previousDisabled={start <= weekStart(today)}
                nextDisabled={shiftDay(start, 7) > limit}
              />
            </div>
            <WeekDayGrid start={start} day={day} today={today} limit={limit} onSelect={setDay} />
            <h3>Khung giờ</h3>
            {!selectedTeacher ? (
              <Empty>
                {teachers.result.data.length
                  ? 'Giáo viên này hiện không nhận đặt lịch. Hãy chọn giáo viên khác.'
                  : 'Hiện chưa có giáo viên đang nhận lịch. Hãy thử lại sau hoặc liên hệ quản trị.'}
              </Empty>
            ) : enrollment.status !== 'active' ? (
              <Empty>
                Hồ sơ đang tạm dừng hoặc đã kết thúc. Liên hệ quản trị nếu bạn muốn đặt thêm buổi
                học.
              </Empty>
            ) : mode === 'weekly' && !onboardingUnlocked ? (
              <Empty>
                Cần hoàn tất đánh giá đầu vào và công bố lộ trình học trước khi đặt lịch lặp hàng
                tuần.
              </Empty>
            ) : enrollment.onboarding_status === 'awaiting_plan' ? (
              <Empty>
                Bạn đã có buổi đánh giá đầu vào. Chờ giáo viên hoàn tất đánh giá năng lực và công bố
                lộ trình học trước khi đặt thêm buổi mới.
              </Empty>
            ) : enrollment.onboarding_status === 'awaiting_diagnostic' &&
              teacherId !== enrollment.mentor_id ? (
              <Empty
                action={
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => {
                      setSlot(undefined);
                      action.clearError();
                      const next = new URLSearchParams(params);
                      next.set('giao-vien', enrollment.mentor_id);
                      setParams(next, { replace: true });
                    }}
                  >
                    Chọn giáo viên phụ trách
                  </button>
                }
              >
                Buổi đánh giá đầu vào cần đặt với giáo viên phụ trách lộ trình.
              </Empty>
            ) : credits.result.data.totals.available <
              (mode === 'weekly' ? SERIES_MIN_WEEKS : 1) ? (
              <Empty>
                {mode === 'weekly'
                  ? `Cần ít nhất ${SERIES_MIN_WEEKS} buổi còn lại để đặt lịch lặp hàng tuần.`
                  : 'Bạn đã hết số buổi có thể đặt. Hãy liên hệ quản trị để kiểm tra gói học.'}
              </Empty>
            ) : slots.result.data.times.length === 0 ? (
              <Empty>{copy.noSlots}</Empty>
            ) : slots.result.data.times.some((time) => dateKey(time.starts_at) === day) ? (
              <div className="time-grid">
                {slots.result.data.times
                  .filter((time) => dateKey(time.starts_at) === day)
                  .map((time) => (
                    <button
                      key={time.availability_id + time.starts_at}
                      className="button secondary"
                      disabled={action.busy}
                      onClick={() => {
                        action.clearError();
                        if (mode === 'weekly') openSeriesPreview(time);
                        else setSlot(time);
                      }}
                    >
                      {timeLabel(time.starts_at)}
                    </button>
                  ))}
              </div>
            ) : (
              <Empty>Ngày này chưa có khung giờ trống. Hãy chọn ngày khác.</Empty>
            )}
          </section>
          <Balance
            credits={credits.result.data.totals}
            detailed={credits.result.data.detailed_totals}
            action={
              <Link
                className="button secondary"
                to={withEnrollment('/student/hoc-phi', enrollment)}
              >
                Học phí &amp; hoàn buổi
              </Link>
            }
          />
        </div>
      )}
      {slot && slot.teacher_id === teacherId && (
        <Modal title="Xác nhận đặt buổi" busy={action.busy} close={() => setSlot(undefined)}>
          <p>
            Giáo viên:{' '}
            {teachers.result.state === 'ready'
              ? teachers.result.data.find((row) => row.id === slot.teacher_id)?.display_name
              : slots.result.state === 'ready'
                ? slots.result.data.teacher
                : ''}
          </p>
          <p>
            {fullDay(slot.starts_at)} · {timeRange(slot.starts_at, slot.ends_at)} (giờ Việt Nam)
          </p>
          {enrollment.onboarding_status === 'awaiting_diagnostic' && (
            <p className="muted">Đây là buổi đánh giá đầu vào với giáo viên phụ trách lộ trình.</p>
          )}
          <p className="muted">FluentDuo sẽ giữ chỗ 1 buổi trong số buổi còn lại của bạn.</p>
          {action.error && <Notice error>{action.error}</Notice>}
          <div className="form-actions">
            <button
              type="button"
              className="button secondary"
              disabled={action.busy}
              onClick={() => setSlot(undefined)}
            >
              Chọn giờ khác
            </button>
            <button
              type="button"
              className="button primary"
              disabled={action.busy}
              onClick={() =>
                void action.run(
                  async () => {
                    const body: Input<'/api/v1/lessons'> = {
                      enrollment_id: enrollment.id,
                      availability_id: slot.availability_id,
                      starts_at: slot.starts_at,
                    };
                    await action.send('/lessons', { method: 'POST', body }, true);
                    setSlot(undefined);
                    setConfirmation('Đã đặt buổi học. Bạn có thể xem buổi này trong lịch học.');
                    await refreshEnrollment().catch(() => undefined);
                    slots.reload();
                    credits.reload();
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
                        'ONBOARDING_INCOMPLETE',
                        'NOT_FOUND',
                      ].includes(errorCode(caught))
                    ) {
                      setSlot(undefined);
                      void refreshEnrollment().catch(() => undefined);
                      slots.reload();
                      credits.reload();
                      if (['TEACHER_UNAVAILABLE', 'NOT_FOUND'].includes(errorCode(caught)))
                        teachers.reload();
                    }
                    if (errorCode(caught) === 'NOT_FOUND')
                      return 'Khung giờ này không còn nhận đặt lịch. Hãy chọn giờ khác.';
                    return errorMessage(caught);
                  },
                )
              }
            >
              {action.busy ? 'Đang đặt…' : 'Xác nhận đặt buổi'}
            </button>
          </div>
        </Modal>
      )}
      {seriesPreview && (
        <Modal
          title="Xác nhận lịch lặp hàng tuần"
          busy={action.busy}
          close={() => setSeriesPreview(undefined)}
        >
          <p>
            Giáo viên:{' '}
            {teachers.result.state === 'ready'
              ? teachers.result.data.find((row) => row.id === seriesPreview.teacher_id)
                  ?.display_name
              : ''}
            {' · '}Khung giờ {seriesPreview.local_time} hàng tuần (giờ Việt Nam)
          </p>
          <p className="muted">
            Buổi còn lại: {seriesPreview.credits_available} · Đã chọn: {selectedSeriesItems.length}{' '}
            buổi
          </p>
          <div className="series-preview-list" role="group" aria-label="Danh sách các tuần dự kiến">
            {seriesPreview.slots.map((item) => {
              const available = item.status === 'available';
              const checked = available && selectedWeeks.includes(item.week_index);
              return (
                <label key={item.week_index} className="series-preview-item">
                  <input
                    type="checkbox"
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
                  <div>
                    <strong>Tuần {item.week_index}</strong>
                    <span>
                      {fullDay(item.starts_at)} · {timeRange(item.starts_at, item.ends_at)}
                    </span>
                  </div>
                  <span className={'pill ' + (available ? 'positive' : '')}>
                    {seriesSlotStatus[item.status]}
                  </span>
                </label>
              );
            })}
          </div>
          {selectedSeriesItems.length < SERIES_MIN_WEEKS && (
            <Notice error>
              Chọn ít nhất {SERIES_MIN_WEEKS} tuần còn trống để tạo chuỗi lịch hàng tuần.
            </Notice>
          )}
          {selectedSeriesItems.length >= SERIES_MIN_WEEKS &&
            seriesPreview.credits_available < selectedSeriesItems.length && (
              <Notice error>Số buổi còn lại không đủ cho số tuần đã chọn.</Notice>
            )}
          {action.error && <Notice error>{action.error}</Notice>}
          <div className="form-actions">
            <button
              type="button"
              className="button secondary"
              disabled={action.busy}
              onClick={() => setSeriesPreview(undefined)}
            >
              Chọn giờ khác
            </button>
            <button
              type="button"
              className="button primary"
              disabled={
                action.busy ||
                selectedSeriesItems.length < SERIES_MIN_WEEKS ||
                seriesPreview.credits_available < selectedSeriesItems.length
              }
              onClick={() =>
                void action.run(async () => {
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
                  setConfirmation(
                    `Đã đặt chuỗi ${created.lessons.length} buổi học hàng tuần (${created.local_time}).`,
                  );
                  await refreshEnrollment().catch(() => undefined);
                  slots.reload();
                  credits.reload();
                })
              }
            >
              {action.busy ? 'Đang đặt chuỗi…' : `Đặt ${selectedSeriesItems.length} buổi hàng tuần`}
            </button>
          </div>
        </Modal>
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
    <Booking enrollment={enrollment} onEnrollmentUpdated={onEnrollmentUpdated} />
  ) : (
    <ScheduleList enrollment={enrollment} />
  );
}

function ScheduleList({ enrollment }: { enrollment: Enrollment }) {
  const [start, setStart] = useState(weekStart);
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
  return (
    <>
      <Heading
        title="Lịch học"
        description="Xem các buổi đã đặt và tìm khung giờ học tiếp theo."
        aside={
          <Link
            className="button primary"
            to={withEnrollment('/student/lich-hoc', enrollment) + '&dat=1'}
          >
            {copy.book}
            <IconArrowRight size={18} aria-hidden="true" />
          </Link>
        }
      />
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

function RescheduleModal({
  lesson,
  onClose,
  onRescheduled,
}: {
  lesson: Lesson;
  onClose: () => void;
  onRescheduled: (next: RescheduledResult) => void;
}) {
  const today = dateKey();
  const limit = shiftDay(today, MAX_BOOKING_DAYS);
  const lessonDay = dateKey(lesson.starts_at);
  const initialDay = lessonDay >= today && lessonDay <= limit ? lessonDay : today;
  const [teacherId, setTeacherId] = useState(lesson.teacher_id);
  const [start, setStart] = useState(() => weekStart(initialDay));
  const [day, setDay] = useState(initialDay);
  const [selectedSlot, setSelectedSlot] = useState<Slot>();
  const [reason, setReason] = useState('');
  const action = useAction();
  const teachers = useLoad('reschedule-teachers:' + lesson.id, loadTeachers);
  const slots = useLoad(
    'reschedule-slots:' + lesson.id + ':' + teacherId + ':' + start,
    (signal) => {
      const search = new URLSearchParams({
        teacher_id: teacherId,
        from: midnight(start),
        to: midnight(shiftDay(start, 7)),
      });
      return request<Slot[]>('/lesson-slots?' + search.toString(), { signal });
    },
  );
  const activeTeacher =
    teachers.result.state === 'ready'
      ? teachers.result.data.find((row) => row.id === teacherId)
      : undefined;

  return (
    <Modal title="Đổi giờ học" busy={action.busy} close={onClose}>
      <p className="muted">
        Đổi giờ hoàn 1 buổi cũ và giữ 1 buổi mới trong cùng giao dịch, không tốn thêm buổi học.
      </p>
      {teachers.result.state !== 'ready' ? (
        <LoadState
          {...(teachers.result.state === 'error' && {
            message: teachers.result.message,
            retry: teachers.reload,
          })}
        />
      ) : (
        <Field
          id="reschedule-teacher"
          label="Giáo viên mới"
          help={
            lesson.lesson_kind === 'diagnostic'
              ? 'Buổi đánh giá đầu vào giữ nguyên giáo viên phụ trách lộ trình.'
              : undefined
          }
        >
          <select
            id="reschedule-teacher"
            value={teacherId}
            disabled={lesson.lesson_kind === 'diagnostic' || action.busy}
            onChange={(event) => {
              setSelectedSlot(undefined);
              action.clearError();
              setTeacherId(event.target.value);
            }}
          >
            {!activeTeacher && (
              <option value={teacherId} disabled>
                Giáo viên hiện tại
              </option>
            )}
            {teachers.result.data.map((row) => (
              <option key={row.id} value={row.id}>
                {row.display_name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="reschedule-calendar">
        <div className="panel-heading">
          <strong>Chọn ngày mới</strong>
          <WeekControls
            start={start}
            change={(next) => {
              setSelectedSlot(undefined);
              setStart(next);
              setDay(next < today ? today : next);
            }}
            previousDisabled={start <= weekStart(today)}
            nextDisabled={shiftDay(start, 7) > limit}
          />
        </div>
        <WeekDayGrid
          start={start}
          day={day}
          today={today}
          limit={limit}
          onSelect={(nextDay) => {
            setSelectedSlot(undefined);
            setDay(nextDay);
          }}
        />
        {slots.result.state !== 'ready' ? (
          <LoadState
            {...(slots.result.state === 'error' && {
              message: slots.result.message,
              retry: slots.reload,
            })}
          />
        ) : slots.result.data.some((time) => dateKey(time.starts_at) === day) ? (
          <div className="time-grid" role="group" aria-label="Khung giờ đổi lịch">
            {slots.result.data
              .filter((time) => dateKey(time.starts_at) === day)
              .map((time) => {
                const chosen =
                  selectedSlot?.availability_id === time.availability_id &&
                  selectedSlot.starts_at === time.starts_at;
                return (
                  <button
                    key={time.availability_id + time.starts_at}
                    type="button"
                    className={chosen ? 'button primary' : 'button secondary'}
                    aria-pressed={chosen}
                    onClick={() => {
                      action.clearError();
                      setSelectedSlot(time);
                    }}
                  >
                    {timeLabel(time.starts_at)}
                  </button>
                );
              })}
          </div>
        ) : (
          <Empty>Ngày này chưa có khung giờ trống để đổi lịch.</Empty>
        )}
      </div>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!selectedSlot) return;
          void action.run(async () => {
            const body: Input<'/api/v1/lessons/{id}/reschedules'> = {
              availability_id: selectedSlot.availability_id,
              starts_at: selectedSlot.starts_at,
              version: lesson.version,
              reason: reason.trim(),
            };
            const next = await action.send<RescheduledResult>(
              '/lessons/' + lesson.id + '/reschedules',
              { method: 'POST', body },
              true,
            );
            onRescheduled(next);
          });
        }}
      >
        <Field id="reschedule-reason" label="Lý do đổi giờ">
          <textarea
            id="reschedule-reason"
            required
            maxLength={1000}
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
            onClick={onClose}
          >
            Giữ lịch cũ
          </button>
          <button
            className="button primary"
            disabled={action.busy || !selectedSlot || !reason.trim()}
          >
            {action.busy ? 'Đang đổi giờ…' : 'Xác nhận đổi giờ'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LessonDetail({ user }: { user: User }) {
  const id = useParams().id ?? '';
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
      request<Lesson>('/lessons/' + id, { signal }),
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
  const remaining = Date.parse(lesson.starts_at) - Date.now();
  const isStaff =
    user.roles.includes('admin') ||
    (user.roles.includes('teacher') && user.id === lesson.teacher_id);
  const canReschedule =
    remaining > 0 &&
    lesson.status === 'scheduled' &&
    (isStaff || (remaining >= LATE_NOTICE_MS && lesson.reschedule_count < MAX_STUDENT_RESCHEDULES));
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
      <section className="panel">
        <LessonRow
          lesson={lesson}
          name={teacherName ? 'Tiếng Anh 1–1 với ' + teacherName : 'Tiếng Anh 1–1'}
        >
          {lesson.lesson_kind === 'diagnostic' && <span className="pill">Đánh giá đầu vào</span>}
          {lesson.reschedule_count > 0 && (
            <span className="pill">
              Đã đổi lịch ({lesson.reschedule_count}/{MAX_STUDENT_RESCHEDULES})
            </span>
          )}
          {lesson.series_id && <span className="pill">Lịch hàng tuần</span>}
        </LessonRow>
        {!lesson.meeting_url && lesson.status === 'scheduled' && (
          <p className="muted">Giáo viên chưa thêm liên kết cho buổi học này.</p>
        )}
        <div className="form-actions">
          {lesson.meeting_url && lesson.status === 'scheduled' && (
            <a
              className="button primary"
              href={lesson.meeting_url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Mở liên kết buổi học
            </a>
          )}
          {canReschedule && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                action.clearError();
                setRescheduling(true);
              }}
            >
              Đổi giờ học
            </button>
          )}
          {remaining > 0 && lesson.status === 'scheduled' && (
            <button
              className="button secondary"
              onClick={() => {
                action.clearError();
                setLate(remaining < LATE_NOTICE_MS);
                setReason('');
                setCancel(true);
              }}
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
        {lesson.status === 'scheduled' &&
          remaining > 0 &&
          !isStaff &&
          lesson.reschedule_count >= MAX_STUDENT_RESCHEDULES && (
            <p className="muted">
              Đã đạt giới hạn đổi giờ tối đa ({MAX_STUDENT_RESCHEDULES} lần) cho chuỗi buổi học này.
            </p>
          )}
        {lesson.status === 'scheduled' &&
          remaining > 0 &&
          !isStaff &&
          lesson.reschedule_count < MAX_STUDENT_RESCHEDULES &&
          remaining < LATE_NOTICE_MS && (
            <p className="muted">
              Cần đổi giờ trước giờ bắt đầu ít nhất 12 giờ. Bạn vẫn có thể hủy buổi học nếu cần.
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
                    await action.send<Lesson>(
                      '/lessons/' + id + '/cancellations',
                      { method: 'POST', body },
                      true,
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
                    void request<Lesson>('/lessons/' + id).then(setUpdated, () => undefined);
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
                maxLength={1000}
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
                disabled={action.busy || !reason.trim() || lesson.status !== 'scheduled'}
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
  const { result, reload } = useLoad(enrollment.id + ':billing', (signal) =>
    ledger(enrollment.id, signal),
  );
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
              <Link
                className="button secondary"
                to={withEnrollment('/student/lich-hoc', enrollment) + '&dat=1'}
              >
                {copy.book}
                <IconArrowRight size={18} aria-hidden="true" />
              </Link>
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
            setRefundSync((n) => n + 1);
          }}
        />
      </div>
      <div className="section-gap">
        <RefundsPanel
          key={enrollment.id + ':' + refundSync}
          enrollment={enrollment}
          role="student"
          onChanged={reload}
        />
      </div>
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
              description:
                'Luyện tập đủ 4 kỹ năng Nghe, Nói, Đọc, Viết có phản hồi theo thang đánh giá giữa các buổi học.',
            }}
          >
            {(enrollment) => <AiPracticeWorkspace enrollment={enrollment} />}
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
