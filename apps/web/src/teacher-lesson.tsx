import { useEffect, useId, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { IconChevronRight, IconClipboardText } from '@tabler/icons-react';
import {
  collectPages,
  readStudentProfile,
  request,
  safeHttpsUrl,
  timeoutSignal,
  useAction,
  useLoad,
} from './api';
import type { Assignment, Enrollment, Lesson, Output, User } from './api';
import { skillNames } from './assessment-data';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { googleCalendarLessonUrl } from './calendar-export';
import { errorCode } from './copy';
import { fullDay, timeLabel, timeRange } from './dates';
import { AssignForm } from './learning';
import { LessonAgendaPanel, PreCompletionGoalPrompt } from './lesson-agenda';
import { TeacherDisputeAlert } from './lesson-dispute-modal';
import { MeetingForm } from './lesson-meeting';
import { CompletionForm } from './lesson-completion';
import { LessonNotes, preserveLessonFlags } from './lesson-notes';
import { LessonAttachmentsPanel } from './lesson-attachments-panel';
import { LessonVocabPushPanel } from './lesson-vocab-push';
import { ActivityGoals } from './activity-goals';
import { TeachingContext } from './teaching-context';
import { StaffLessonScheduleActions } from './staff-lesson-schedule';
import {
  Empty,
  Heading,
  keepFocusedControlVisible,
  LoadState,
  Notice,
  TextLink,
  lessonStatus,
} from './ui';
import './lesson-workbench.css';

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
  const [notesSaved, setNotesSaved] = useState(false);
  const [createdAssignments, setCreatedAssignments] = useState<Assignment[]>([]);
  const [message, setMessage] = useState('');
  const refresh = useAction();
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
  const planGoals = goalsLoad.result.state === 'ready' ? goalsLoad.result.data : [];
  useEffect(() => {
    if (!lesson || lesson.status !== 'scheduled') return;
    const startsMs = Date.parse(lesson.starts_at);
    const endsMs = Date.parse(lesson.ends_at);
    if (Number.isNaN(startsMs) || Number.isNaN(endsMs) || endsMs <= now) return;
    const nearOrLive = now >= startsMs - 90 * 60_000;
    const nextBoundary = now < startsMs ? startsMs - now + 50 : endsMs - now + 50;
    const delay = Math.min(nextBoundary, nearOrLive ? 30_000 : 60_000);
    const timer = window.setTimeout(() => setNow(Date.now()), Math.max(50, delay));
    return () => window.clearTimeout(timer);
  }, [lesson, now]);
  useEffect(() => {
    if (
      !meeting &&
      !completing &&
      !assigning &&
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
  }, [meeting, completing, assigning, refresh.busy, result.state]);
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
        <div className="panel-heading">
          <div>
            <h2 id="lesson-time-title" tabIndex={-1}>
              {timeRange(lesson.starts_at, lesson.ends_at)}
            </h2>
            <p>Giờ Việt Nam</p>
          </div>
          <div className="form-actions">
            {lesson.lesson_kind === 'diagnostic' && (
              <span className="pill pending">Đánh giá đầu vào</span>
            )}
            {lesson.reschedule_count > 0 && (
              <span className="pill">Đã đổi lịch {lesson.reschedule_count} lần</span>
            )}
            <span className="pill">{lessonStatus[lesson.status]}</span>
          </div>
        </div>
        {(() => {
          const liveStatus = getLessonLiveStatus(lesson, now);
          if (!liveStatus) return null;
          return (
            <div className="lesson-live-status-bar">
              <span className="lesson-live-badge" data-live-state={liveStatus.state}>
                <span className="lesson-live-dot" aria-hidden="true" />
                <span>{liveStatus.label}</span>
              </span>
            </div>
          );
        })()}
        {canTeach && (
          <div className="lesson-meeting-area">
            <h3>Phòng học trực tuyến</h3>
            {lesson.status === 'scheduled' ? (
              <div className="lesson-meeting-actions">
                <span id={newTabHintId} className="sr-only">
                  Mở trong tab mới
                </span>
                {(() => {
                  const meetingLink = safeHttpsUrl(lesson.meeting_url);
                  return meetingLink ? (
                    <>
                      <a
                        className="button primary"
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
                      Chưa có liên kết phòng học. Thêm liên kết để học viên tham gia.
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
      {lesson.dispute && <TeacherDisputeAlert dispute={lesson.dispute} />}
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
            <section
              className="panel section-gap lesson-completion-panel"
              aria-labelledby="lesson-completion-title"
            >
              <div>
                <h2 id="lesson-completion-title">Kết thúc buổi học</h2>
                <p className="muted">Ghi nhận học viên đã học hoặc vắng mặt và lưu tổng kết.</p>
                {now < Date.parse(lesson.ends_at) && (
                  <p className="muted">
                    Có thể xác nhận từ {fullDay(lesson.ends_at)} · {timeLabel(lesson.ends_at)} (giờ
                    Việt Nam).
                  </p>
                )}
                <PreCompletionGoalPrompt lessonId={lesson.id} revision={lesson.version} />
              </div>
              <button
                id="lesson-complete"
                className="button primary"
                disabled={refresh.busy || now < Date.parse(lesson.ends_at)}
                onClick={() => {
                  setMessage('');
                  setCompleting(true);
                }}
              >
                Xác nhận kết thúc buổi học
              </button>
            </section>
          )}
          <LessonNotes
            key={id}
            lessonId={id}
            canEdit={canTeach}
            revision={lesson.version}
            hasNotes={notesSaved || lesson.has_notes}
            onSaved={() => setNotesSaved(true)}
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
          <LessonAgendaPanel lesson={lesson} revision={lesson.version} />
          <ActivityGoals
            kind="lesson"
            id={lesson.id}
            revision={lesson.version}
            onChanged={refreshLesson}
          />
          <TeachingContext enrollmentId={lesson.enrollment_id} revision={lesson.version} />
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
