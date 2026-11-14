import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router';
import { request, timeoutSignal, useAction, useLoad } from './api';
import type { Lesson, Output, User } from './api';
import { fullDay, timeLabel, timeRange } from './dates';
import { MeetingForm } from './lesson-meeting';
import { CompletionForm } from './lesson-completion';
import { LessonNotes } from './lesson-notes';
import { ActivityGoals } from './activity-goals';
import { TeachingContext } from './teaching-context';
import {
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
  const [updated, setUpdated] = useState<Lesson>();
  const [meeting, setMeeting] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [message, setMessage] = useState('');
  const refresh = useAction();
  function refreshLesson() {
    void refresh.run(async () => {
      const row = await request<Lesson>('/lessons/' + id, { signal: timeoutSignal() });
      setUpdated(row);
      setNow(Date.now());
    });
  }
  const returnFocus = useRef<string | undefined>(undefined);
  const [now, setNow] = useState(Date.now);
  const { result, reload } = useLoad(id, async (signal) => {
    const lesson = await request<Lesson>('/lessons/' + id, { signal });
    const student = await request<Output<'/api/v1/students/{id}'>>(
      '/students/' + lesson.student_id,
      { signal },
    );
    return { lesson, student };
  });
  const current = result.state === 'ready' ? result.data.lesson : undefined;
  const lesson =
    updated?.id === id && (!current || updated.version >= current.version) ? updated : current;
  useEffect(() => {
    if (!lesson || lesson.status !== 'scheduled' || Date.parse(lesson.ends_at) <= now) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      Math.min(Date.parse(lesson.ends_at) - now + 50, 60_000),
    );
    return () => window.clearTimeout(timer);
  }, [lesson, now]);
  useEffect(() => {
    if (
      !meeting &&
      !completing &&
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
  }, [meeting, completing, refresh.busy, result.state]);
  if (result.state !== 'ready' || !lesson)
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  const canTeach = user.roles.includes('teacher') && user.id === lesson.teacher_id;
  return (
    <>
      <TextLink to="/teacher">Về lịch dạy</TextLink>
      <Heading
        title="Chi tiết buổi học"
        description={result.data.student.display_name + ' · ' + fullDay(lesson.starts_at)}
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
          <span className="pill">{lessonStatus[lesson.status]}</span>
        </div>
        {canTeach && (
          <div className="lesson-meeting-area">
            <h3>Phòng học trực tuyến</h3>
            {lesson.status === 'scheduled' ? (
              <>
                {lesson.meeting_url ? (
                  <a
                    className="button primary"
                    href={lesson.meeting_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Mở liên kết buổi học
                  </a>
                ) : (
                  <p className="muted">
                    Chưa có liên kết phòng học. Thêm liên kết để học viên tham gia.
                  </p>
                )}
                {canTeach && (
                  <button
                    id="lesson-meeting-edit"
                    disabled={refresh.busy}
                    className="button secondary"
                    onClick={() => {
                      setMessage('');
                      setMeeting(true);
                    }}
                  >
                    {lesson.meeting_url ? 'Sửa liên kết học' : 'Thêm liên kết học'}
                  </button>
                )}
              </>
            ) : (
              <p className="muted">
                {lesson.status === 'cancelled'
                  ? 'Buổi học đã bị hủy.'
                  : lesson.status === 'no_show'
                    ? 'Buổi học được ghi nhận vắng mặt.'
                    : 'Buổi học đã kết thúc.'}
              </p>
            )}
          </div>
        )}
      </section>
      <ActivityGoals
        kind="lesson"
        id={lesson.id}
        revision={lesson.version}
        onChanged={refreshLesson}
      />
      <TeachingContext enrollmentId={lesson.enrollment_id} revision={lesson.version} />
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
                Có thể xác nhận từ {fullDay(lesson.ends_at)} · {timeLabel(lesson.ends_at)} (giờ Việt
                Nam).
              </p>
            )}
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
      <LessonNotes key={id} lessonId={id} canEdit={canTeach} revision={lesson.version} />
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
            setUpdated(row);
            setMessage(confirmation);
            setMeeting(false);
          }}
        />
      )}
      {completing && (
        <CompletionForm
          lesson={lesson}
          close={() => {
            returnFocus.current = 'lesson-complete';
            setCompleting(false);
            refreshLesson();
          }}
          saved={(row) => {
            returnFocus.current = 'lesson-complete';
            setUpdated(row);
            setMessage('Đã xác nhận buổi học. Số buổi đã được cập nhật.');
            setCompleting(false);
          }}
        />
      )}
    </>
  );
}
