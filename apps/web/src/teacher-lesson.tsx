import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { IconChevronRight, IconClipboardText } from '@tabler/icons-react';
import {
  collectPages,
  listPath,
  readStudentProfile,
  request,
  safeHttpsUrl,
  timeoutSignal,
  useAction,
  useLoad,
} from './api';
import type { Assignment, Enrollment, Input, Lesson, Output, User } from './api';
import { skillNames } from './assessment-data';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { googleCalendarLessonUrl } from './calendar-export';
import { errorCode, errorMessage } from './copy';
import { fullDay, getUserTimezone, timeLabel, timeRange, timezoneDisplayLabel } from './dates';
import { AssignForm } from './learning';
import { LessonAgendaPanel, PreCompletionGoalPrompt } from './lesson-agenda';
import { LessonAttendanceLogCard } from './lesson-attendance-log';
import { ClassroomScratchpad } from './classroom-scratchpad';
const ClassroomWhiteboard = lazy(() =>
  import('./classroom-whiteboard').then((m) => ({ default: m.ClassroomWhiteboard })),
);
import { TeacherDisputeAlert } from './lesson-dispute-modal';
import { MeetingForm } from './lesson-meeting';
import { CompletionForm, resolveCompletionEligibility } from './lesson-completion';
import { EnrollmentHandoffNotesCard } from './enrollment-handoff-notes';
import { LessonNotes, preserveLessonFlags } from './lesson-notes';
import { LessonAttachmentsPanel } from './lesson-attachments-panel';
import { LessonVocabPushPanel } from './lesson-vocab-push';
import { LessonRecordingPlayer } from './lesson-recording-player';
import { LessonPcePanel } from './pce/lesson-pce-panel';
import { TeacherPreLessonBriefCard } from './teacher-pre-lesson-brief';
import { ActivityGoals } from './activity-goals';
import { TeachingContext } from './teaching-context';
import { StaffLessonScheduleActions } from './staff-lesson-schedule';
import {
  Empty,
  Field,
  Heading,
  isLessonInProgress,
  keepFocusedControlVisible,
  LoadState,
  Modal,
  Notice,
  TextLink,
  lessonStatus,
} from './ui';
import './lesson-workbench.css';

type SubstituteRequestItem = Output<'/api/v1/substitute-requests'>['items'][number];

const SUBSTITUTE_STATUS_LABELS: Record<SubstituteRequestItem['status'], string> = {
  open: 'Đang chờ giáo viên khác nhận dạy thay',
  accepted_by_teacher: 'Đã có giáo viên nhận — chờ Admin duyệt',
  approved: 'Đã duyệt dạy thay',
  rejected: 'Yêu cầu dạy thay bị từ chối',
  cancelled: 'Yêu cầu dạy thay đã hủy',
};

export function TeacherLesson({ user }: { user: User }) {
  const id = useParams().id ?? '';
  return <TeacherLessonContent key={id} id={id} user={user} />;
}
function TeacherLessonContent({ id, user }: { id: string; user: User }) {
  const newTabHintId = useId();
  const [updated, setUpdated] = useState<Lesson>();
  const [meeting, setMeeting] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [subModalOpen, setSubModalOpen] = useState(false);
  const [subReason, setSubReason] = useState('');
  const [notesSaved, setNotesSaved] = useState(false);
  const [agendaRevision, setAgendaRevision] = useState(0);
  const [createdAssignments, setCreatedAssignments] = useState<Assignment[]>([]);
  const [message, setMessage] = useState('');
  const refresh = useAction();
  const subAction = useAction();
  function refreshLesson() {
    void refresh.run(async () => {
      const row = await request<Lesson>('/lessons/' + encodeURIComponent(id), {
        signal: timeoutSignal(),
      });
      setUpdated(row);
      setNow(Date.now());
    });
  }
  const returnFocus = useRef<string | undefined>(undefined);
  const [now, setNow] = useState(Date.now);
  const { result, reload } = useLoad(id, async (signal) => {
    const lesson = await request<Lesson>('/lessons/' + encodeURIComponent(id), { signal });
    const [student, enrollment] = await Promise.all([
      readStudentProfile(lesson.student_id, signal),
      request<Enrollment>('/enrollments/' + encodeURIComponent(lesson.enrollment_id), {
        signal,
      }).catch((error) => {
        if (errorCode(error) === 'NOT_FOUND') return null;
        throw error;
      }),
    ]);
    return { lesson, student, enrollment };
  });
  const current = result.state === 'ready' ? result.data.lesson : undefined;
  const lesson =
    updated?.id === id && (!current || updated.version >= current.version) ? updated : current;
  const assignmentsLoad = useLoad(
    lesson ? 'teacher-lesson-assignments:' + lesson.id + ':' + lesson.enrollment_id : '',
    async (signal) => {
      if (!lesson) return null;
      try {
        return await collectPages<Assignment>(
          '/assignments',
          { enrollment_id: lesson.enrollment_id, lesson_id: lesson.id },
          signal,
        );
      } catch (error) {
        if (errorCode(error) === 'NOT_FOUND') return [] as Assignment[];
        throw error;
      }
    },
    { retainOnReload: true },
  );
  const goalsLoad = useLoad(
    lesson ? `${lesson.id}:vocab-plan-goals:${lesson.version}` : '',
    async (signal) => {
      if (!lesson) return [];
      try {
        const res = await request<Output<'/api/v1/lessons/{id}/learning-goals'>>(
          `/lessons/${lesson.id}/learning-goals`,
          { signal },
        );
        return res.available_items;
      } catch {
        return [];
      }
    },
    { retainOnReload: true },
  );
  const substituteLoad = useLoad(
    lesson && user.roles.includes('teacher') ? `lesson-substitutes:${lesson.id}` : '',
    async (signal) => {
      if (!lesson || !user.roles.includes('teacher')) return [] as SubstituteRequestItem[];
      try {
        const page = await request<Output<'/api/v1/substitute-requests'>>(
          listPath('/substitute-requests', { lesson_id: lesson.id }),
          { signal },
        );
        return page.items;
      } catch {
        return [] as SubstituteRequestItem[];
      }
    },
    { retainOnReload: true },
  );
  const substituteRequests =
    substituteLoad.result.state === 'ready' ? substituteLoad.result.data : [];
  const activeSubstitute = substituteRequests.find(
    (item) => item.status === 'open' || item.status === 'accepted_by_teacher',
  );
  const latestSubstitute = activeSubstitute ?? substituteRequests[0];
  const planGoals = goalsLoad.result.state === 'ready' ? goalsLoad.result.data : [];
  useEffect(() => {
    if (!lesson || lesson.status !== 'scheduled') return;
    const startsMs = Date.parse(lesson.starts_at);
    const endsMs = Date.parse(lesson.ends_at);
    if (Number.isNaN(startsMs) || Number.isNaN(endsMs) || endsMs <= now) return;
    const noShowUnlockMs = startsMs + 15 * 60_000;
    const nearOrLive = now >= startsMs - 90 * 60_000;
    const nextBoundary =
      now < startsMs
        ? startsMs - now + 50
        : now < noShowUnlockMs && noShowUnlockMs < endsMs
          ? noShowUnlockMs - now + 50
          : endsMs - now + 50;
    const delay = Math.min(nextBoundary, nearOrLive ? 30_000 : 60_000);
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(50, delay));
    return () => window.clearTimeout(timer);
  }, [lesson, now]);
  useEffect(() => {
    if (
      !meeting &&
      !completing &&
      !assigning &&
      !subModalOpen &&
      !refresh.busy &&
      result.state === 'ready' &&
      returnFocus.current
    ) {
      const target =
        document.getElementById(returnFocus.current) ??
        document.getElementById('lesson-time-title');
      target?.focus();
      if (target) keepFocusedControlVisible(target);
      returnFocus.current = undefined;
    }
  }, [meeting, completing, assigning, subModalOpen, refresh.busy, result.state]);
  if (result.state !== 'ready' || !lesson)
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  const canTeach =
    user.roles.includes('teacher') &&
    user.id === lesson.teacher_id &&
    user.id !== lesson.student_id;
  const enrollment = result.data.enrollment;
  const isMentor = Boolean(
    enrollment && user.id === enrollment.mentor_id && user.id !== enrollment.student_id,
  );
  const enrollmentClosed = enrollment?.status === 'closed';
  const lessonAssignments = (() => {
    const base =
      assignmentsLoad.result.state === 'ready' && assignmentsLoad.result.data
        ? assignmentsLoad.result.data.filter((item) => item.lesson_id === lesson.id)
        : [];
    const extras = createdAssignments.filter(
      (created) => !base.some((item) => item.id === created.id),
    );
    return [...extras, ...base];
  })();
  return (
    <>
      <TextLink direction="back" to="/teacher">
        Về lịch dạy
      </TextLink>
      <Heading
        title="Chi tiết buổi học"
        description={result.data.student.display_name + ' · ' + fullDay(lesson.starts_at)}
        aside={
          isMentor ? (
            <Link
              className="button secondary"
              to={'/teacher/hoc-vien?ho-so=' + lesson.enrollment_id}
            >
              Xem hồ sơ học viên
            </Link>
          ) : undefined
        }
      />
      {message && <Notice>{message}</Notice>}
      {refresh.busy && (
        <p role="status" className="muted">
          Đang cập nhật buổi học…
        </p>
      )}
      {refresh.error && (
        <div className="section-gap">
          <Notice error>{refresh.error}</Notice>
          <button className="button secondary" onClick={refreshLesson}>
            Thử tải lại buổi học
          </button>
        </div>
      )}
      <section className="panel lesson-overview" aria-labelledby="lesson-time-title">
        {(() => {
          const liveStatus = getLessonLiveStatus(lesson, now);
          const inProgress = isLessonInProgress(lesson, now);
          const showRightStatusPill = !(inProgress && liveStatus?.state === 'live');
          return (
            <>
              <div className="panel-heading">
                <div>
                  <h2 id="lesson-time-title" tabIndex={-1}>
                    {timeRange(lesson.starts_at, lesson.ends_at)}
                  </h2>
                  <p>
                    {timezoneDisplayLabel(getUserTimezone())} · {lesson.duration_minutes} phút
                  </p>
                </div>
                <div className="form-actions">
                  {lesson.lesson_kind === 'diagnostic' && (
                    <span className="pill pending">Đánh giá đầu vào</span>
                  )}
                  {lesson.reschedule_count > 0 && (
                    <span className="pill">Đã đổi lịch {lesson.reschedule_count} lần</span>
                  )}
                  {showRightStatusPill && (
                    <span className={'pill' + (inProgress ? ' positive' : '')}>
                      {inProgress ? 'Đang diễn ra' : lessonStatus[lesson.status]}
                    </span>
                  )}
                </div>
              </div>
              {liveStatus && (
                <div className="lesson-live-status-bar">
                  <span className="lesson-live-badge" data-live-state={liveStatus.state}>
                    <span className="lesson-live-dot" aria-hidden="true" />
                    <span>{liveStatus.label}</span>
                  </span>
                </div>
              )}
            </>
          );
        })()}
        {canTeach && (
          <div className="lesson-meeting-area">
            <h3>Phòng học trực tuyến</h3>
            {lesson.status === 'scheduled' ? (
              <div className="lesson-meeting-actions">
                <Link
                  className="button primary"
                  to={'/teacher/lop-hoc/' + encodeURIComponent(lesson.id)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-describedby={newTabHintId}
                >
                  Vào lớp học trực tiếp
                </Link>
                <span id={newTabHintId} className="sr-only">
                  Mở trong tab mới
                </span>
                {(() => {
                  const meetingLink = safeHttpsUrl(lesson.meeting_url);
                  return meetingLink ? (
                    <>
                      <a
                        className="button secondary"
                        href={meetingLink.href}
                        title={meetingLink.host}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-describedby={newTabHintId}
                      >
                        Mở liên kết buổi học
                      </a>
                      <span className="muted">({meetingLink.host})</span>
                    </>
                  ) : (
                    <p className="muted">
                      Phòng học trực tuyến 1–1 FluentDuo đã sẵn sàng. Có thể thêm liên kết ngoài làm
                      dự phòng.
                    </p>
                  );
                })()}
                <a
                  className="button secondary"
                  href={googleCalendarLessonUrl({
                    starts_at: lesson.starts_at,
                    ends_at: lesson.ends_at,
                    student_name: result.data.student.display_name,
                    course_title_snapshot: enrollment?.course_title_snapshot,
                    lesson_kind: lesson.lesson_kind,
                    meeting_url: lesson.meeting_url,
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-describedby={newTabHintId}
                >
                  Thêm vào Google Calendar
                </a>
                {lesson.actions?.can_edit_meeting && (
                  <button
                    id="lesson-meeting-edit"
                    disabled={refresh.busy || Boolean(refresh.error)}
                    className="button secondary"
                    onClick={() => {
                      setMessage('');
                      setMeeting(true);
                    }}
                  >
                    {lesson.meeting_url ? 'Sửa liên kết học' : 'Thêm liên kết học'}
                  </button>
                )}
                {!activeSubstitute && Date.parse(lesson.starts_at) > now && (
                  <button
                    id="lesson-request-substitute"
                    type="button"
                    className="button secondary"
                    disabled={refresh.busy || Boolean(refresh.error) || subAction.busy}
                    onClick={() => {
                      subAction.clearError();
                      setMessage('');
                      setSubReason('');
                      setSubModalOpen(true);
                    }}
                  >
                    Nhờ dạy thay
                  </button>
                )}
              </div>
            ) : (
              <p className="muted">
                {lesson.status === 'cancelled'
                  ? 'Buổi học đã bị hủy.'
                  : lesson.status === 'teacher_no_show'
                    ? 'Buổi học được ghi nhận giáo viên vắng mặt.'
                    : lesson.status === 'no_show'
                      ? 'Buổi học được ghi nhận vắng mặt.'
                      : 'Buổi học đã kết thúc.'}
              </p>
            )}
          </div>
        )}
      </section>
      <LessonRecordingPlayer lessonId={lesson.id} status={lesson.status} />
      <LessonAttendanceLogCard lessonId={lesson.id} />
      {lesson.dispute && <TeacherDisputeAlert dispute={lesson.dispute} />}
      {canTeach && latestSubstitute && (
        <section className="panel section-gap" aria-label="Trạng thái nhờ dạy thay">
          <div className="panel-heading">
            <div>
              <h2>Nhờ dạy thay</h2>
              <p className="muted">
                {SUBSTITUTE_STATUS_LABELS[latestSubstitute.status]}
                {latestSubstitute.candidate_teacher_name
                  ? ` · GV thay thế: ${latestSubstitute.candidate_teacher_name}`
                  : ''}
              </p>
            </div>
            {(latestSubstitute.status === 'open' ||
              latestSubstitute.status === 'accepted_by_teacher') &&
              latestSubstitute.requested_by_teacher_id === user.id && (
                <button
                  id="lesson-cancel-substitute"
                  type="button"
                  className="button secondary"
                  disabled={subAction.busy}
                  onClick={() => {
                    setMessage('');
                    void subAction.run(async () => {
                      await subAction.send(
                        '/substitute-requests/' +
                          encodeURIComponent(latestSubstitute.id) +
                          '/cancel',
                        { method: 'POST', body: { version: latestSubstitute.version } },
                        true,
                      );
                      setMessage('Đã hủy yêu cầu nhờ dạy thay.');
                      substituteLoad.reload();
                    });
                  }}
                >
                  {subAction.busy ? 'Đang hủy…' : 'Hủy yêu cầu dạy thay'}
                </button>
              )}
          </div>
          <p>{latestSubstitute.reason}</p>
          {latestSubstitute.review_note && (
            <p className="muted">Ghi chú duyệt: {latestSubstitute.review_note}</p>
          )}
          {subAction.error && !subModalOpen && <Notice error>{subAction.error}</Notice>}
        </section>
      )}
      {canTeach && (
        <StaffLessonScheduleActions
          lesson={lesson}
          role="teacher"
          actorId={user.id}
          disabled={refresh.busy || Boolean(refresh.error)}
          onChanged={(next) => setUpdated(preserveLessonFlags(lesson, next))}
          refresh={refreshLesson}
        />
      )}
      <div className="lesson-live-grid">
        <div className="lesson-live-primary">
          {canTeach && lesson.status === 'scheduled' && (
            <TeacherPreLessonBriefCard
              lessonId={lesson.id}
              canApplyAgenda={canTeach}
              onAgendaApplied={() => setAgendaRevision((v) => v + 1)}
            />
          )}
          {canTeach &&
            lesson.status === 'scheduled' &&
            (() => {
              const eligibility = resolveCompletionEligibility(lesson, now);
              const noShowIso = new Date(eligibility.noShowAvailableAtMs).toISOString();
              const tzLabel = timezoneDisplayLabel(getUserTimezone());
              return (
                <section
                  className="panel section-gap lesson-completion-panel"
                  aria-labelledby="lesson-completion-title"
                >
                  <div>
                    <h2 id="lesson-completion-title">Kết thúc buổi học</h2>
                    <p className="muted">Ghi nhận học viên đã học hoặc vắng mặt và lưu tổng kết.</p>
                    {!eligibility.canComplete ? (
                      <p className="muted">
                        Báo học viên vắng mặt mở từ {fullDay(noShowIso)} · {timeLabel(noShowIso)};
                        xác nhận Đã học mở từ {timeLabel(lesson.ends_at)} ({tzLabel}).
                      </p>
                    ) : !eligibility.canMarkAttended ? (
                      <p className="muted">
                        Đã đủ {eligibility.noshowGraceMinutes} phút chờ — có thể báo học viên vắng
                        mặt ngay. Lựa chọn Đã học mở từ {timeLabel(lesson.ends_at)} ({tzLabel}).
                      </p>
                    ) : null}
                    <PreCompletionGoalPrompt lessonId={lesson.id} revision={lesson.version} />
                  </div>
                  <button
                    id="lesson-complete"
                    className="button primary"
                    disabled={refresh.busy || !eligibility.canComplete}
                    onClick={() => {
                      setMessage('');
                      setCompleting(true);
                    }}
                  >
                    {eligibility.canMarkAttended
                      ? 'Xác nhận kết thúc buổi học'
                      : eligibility.canMarkNoShow
                        ? 'Báo vắng / Kết thúc sớm'
                        : 'Xác nhận kết thúc buổi học'}
                  </button>
                </section>
              );
            })()}
          <LessonNotes
            key={id}
            lessonId={id}
            canEdit={canTeach}
            revision={lesson.version}
            hasNotes={notesSaved || lesson.has_notes}
            onSaved={() => setNotesSaved(true)}
          />
          <ClassroomScratchpad
            lessonId={lesson.id}
            userId={user.id}
            readOnly
            variant="archive"
            hideWhenEmpty
          />
          <Suspense fallback={null}>
            <ClassroomWhiteboard
              lessonId={lesson.id}
              userId={user.id}
              readOnly
              variant="archive"
              hideWhenEmpty
            />
          </Suspense>
          <LessonPcePanel
            verificationEnrollment={lesson.enrollment_id}
            verificationOpen={Date.parse(lesson.starts_at) <= now}
            lessonId={lesson.id}
            role="teacher"
            canManage={canTeach && lesson.status !== 'cancelled' && !enrollmentClosed}
            onChanged={assignmentsLoad.reload}
          />
          <LessonVocabPushPanel
            lessonId={lesson.id}
            enrollmentId={lesson.enrollment_id}
            revision={lesson.version}
            canTeach={canTeach}
            enrollmentClosed={enrollmentClosed}
            lessonCancelled={lesson.status === 'cancelled'}
            planGoals={planGoals}
          />
          <LessonAttachmentsPanel
            lessonId={lesson.id}
            canUpload={canTeach && lesson.status !== 'cancelled' && !enrollmentClosed}
            refreshKey={lesson.version}
          />
          {canTeach && lesson.status !== 'cancelled' && (
            <section
              className="panel section-gap lesson-completion-panel"
              aria-labelledby="lesson-assign-title"
            >
              <div style={{ width: '100%' }}>
                <div className="panel-heading">
                  <div>
                    <h2 id="lesson-assign-title">Bài tập sau buổi học</h2>
                    <p className="muted">
                      Giao nhanh bài tập gắn với buổi học và kỹ năng trọng tâm để học viên luyện
                      tập.
                    </p>
                  </div>
                  {!enrollmentClosed && (
                    <button
                      id="lesson-assign-homework"
                      className="button secondary"
                      disabled={refresh.busy}
                      onClick={() => {
                        setMessage('');
                        setAssigning(true);
                      }}
                    >
                      Giao bài tập cho buổi học
                    </button>
                  )}
                </div>
                {enrollmentClosed && (
                  <Notice>Hồ sơ học đã kết thúc nên không thể giao thêm bài tập mới.</Notice>
                )}
                {lessonAssignments.map((task) => (
                  <Link
                    className="list-row task-link"
                    key={task.id}
                    to={'/teacher/hoc-vien/bai-tap/' + task.id + '?ho-so=' + lesson.enrollment_id}
                  >
                    <span className="tile-icon">
                      <IconClipboardText size={21} aria-hidden="true" />
                    </span>
                    <span className="row-copy">
                      <strong>{task.title}</strong>
                      <span>
                        {assignmentDeadline(task)}
                        {task.focus_skill ? ' · ' + skillNames[task.focus_skill] : ''}
                      </span>
                    </span>
                    <AssignmentState assignment={task} />
                    <IconChevronRight size={19} aria-hidden="true" />
                  </Link>
                ))}
                {assignmentsLoad.result.state === 'error' ? (
                  <LoadState
                    message={assignmentsLoad.result.message}
                    retry={assignmentsLoad.reload}
                  />
                ) : assignmentsLoad.result.state === 'loading' && lessonAssignments.length === 0 ? (
                  <LoadState />
                ) : lessonAssignments.length === 0 ? (
                  <Empty>Chưa có bài tập nào gắn với buổi học này.</Empty>
                ) : null}
              </div>
            </section>
          )}
        </div>
        <div className="lesson-live-context">
          <LessonAgendaPanel lesson={lesson} revision={lesson.version + agendaRevision} />
          <ActivityGoals
            kind="lesson"
            id={lesson.id}
            revision={lesson.version}
            onChanged={refreshLesson}
          />
          <TeachingContext enrollmentId={lesson.enrollment_id} revision={lesson.version} />
          <EnrollmentHandoffNotesCard
            enrollmentId={lesson.enrollment_id}
            canCreate={canTeach || isMentor || user.roles.includes('admin')}
            defaultKind={activeSubstitute ? 'substitute' : 'general'}
            fromTeacherId={canTeach ? user.id : null}
          />
        </div>
      </div>
      {assigning && (
        <AssignForm
          enrollmentId={lesson.enrollment_id}
          lessonId={lesson.id}
          close={() => {
            returnFocus.current = 'lesson-assign-homework';
            setAssigning(false);
          }}
          saved={(assignment) => {
            returnFocus.current = 'lesson-assign-homework';
            setCreatedAssignments((prev) => [
              assignment,
              ...prev.filter((item) => item.id !== assignment.id),
            ]);
            setMessage('Đã giao bài tập cho buổi học.');
            setAssigning(false);
          }}
        />
      )}
      {meeting && (
        <MeetingForm
          lesson={lesson}
          close={() => {
            returnFocus.current = 'lesson-meeting-edit';
            setMeeting(false);
            refreshLesson();
          }}
          saved={(row, confirmation) => {
            returnFocus.current = 'lesson-meeting-edit';
            setUpdated(
              preserveLessonFlags(lesson, {
                ...row,
                ...(lesson.actions && { actions: lesson.actions }),
              }),
            );
            setMessage(confirmation);
            setMeeting(false);
            refreshLesson();
          }}
        />
      )}
      {completing && (
        <CompletionForm
          lesson={lesson}
          hasNotes={notesSaved || lesson.has_notes}
          close={() => {
            returnFocus.current = 'lesson-complete';
            setCompleting(false);
            refreshLesson();
          }}
          saved={(row) => {
            returnFocus.current = 'lesson-complete';
            setNotesSaved(true);
            setUpdated(preserveLessonFlags(lesson, row, { has_notes: true }));
            setMessage('Đã xác nhận buổi học. Số buổi đã được cập nhật.');
            setCompleting(false);
          }}
        />
      )}
      {subModalOpen && (
        <Modal
          title="Nhờ giáo viên khác dạy thay"
          close={() => {
            returnFocus.current = 'lesson-request-substitute';
            setSubModalOpen(false);
          }}
          busy={subAction.busy}
        >
          <p className="muted">
            {fullDay(lesson.starts_at)} ({timeRange(lesson.starts_at, lesson.ends_at)}) ·{' '}
            {result.data.student.display_name}
          </p>
          <form
            className="form-grid"
            onSubmit={(event) => {
              event.preventDefault();
              if (!subReason.trim()) return;
              void subAction.run(
                async () => {
                  const body: Input<'/api/v1/lessons/{id}/substitute-requests'> = {
                    reason: subReason.trim(),
                  };
                  await subAction.send(
                    '/lessons/' + encodeURIComponent(lesson.id) + '/substitute-requests',
                    { method: 'POST', body },
                    true,
                  );
                  returnFocus.current = 'lesson-time-title';
                  setSubModalOpen(false);
                  setSubReason('');
                  setMessage('Đã gửi yêu cầu nhờ dạy thay cho các giáo viên khác.');
                  substituteLoad.reload();
                },
                (error) => errorMessage(error),
              );
            }}
          >
            <Field id="substitute-reason" label="Lý do cần dạy thay">
              <textarea
                id="substitute-reason"
                required
                maxLength={1000}
                rows={3}
                placeholder="Ví dụ: Có lịch công tác đột xuất, nhờ thầy/cô hỗ trợ dạy thay buổi này."
                value={subReason}
                onChange={(event) => setSubReason(event.target.value)}
              />
            </Field>
            {subAction.error && <Notice error>{subAction.error}</Notice>}
            <div className="form-actions">
              <button
                type="button"
                className="button secondary"
                disabled={subAction.busy}
                onClick={() => {
                  returnFocus.current = 'lesson-request-substitute';
                  setSubModalOpen(false);
                }}
              >
                Đóng
              </button>
              <button
                type="submit"
                className="button primary"
                disabled={subAction.busy || !subReason.trim()}
              >
                {subAction.busy ? 'Đang gửi…' : 'Gửi yêu cầu dạy thay'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

function getLessonLiveStatus(
  lesson: Lesson,
  now: number,
): { state: 'upcoming' | 'live' | 'ended'; label: string } | null {
  if (lesson.status !== 'scheduled') return null;
  const startsMs = Date.parse(lesson.starts_at);
  const endsMs = Date.parse(lesson.ends_at);
  if (Number.isNaN(startsMs) || Number.isNaN(endsMs)) return null;
  if (now < startsMs) {
    if (startsMs - now <= 90 * 60_000) {
      const mins = Math.max(1, Math.ceil((startsMs - now) / 60_000));
      return { state: 'upcoming', label: `Bắt đầu sau ${mins} phút` };
    }
    return null;
  }
  if (now < endsMs) {
    const mins = Math.max(1, Math.ceil((endsMs - now) / 60_000));
    return { state: 'live', label: `Đang diễn ra · Còn ${mins} phút` };
  }
  return { state: 'ended', label: 'Đã đến giờ xác nhận kết thúc' };
}
