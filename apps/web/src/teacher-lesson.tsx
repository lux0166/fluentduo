import { useEffect, useId, useRef, useState } from 'react';
import { useParams } from 'react-router';
import {
  IconBan,
  IconCalendarEvent,
  IconCheck,
  IconCircleCheck,
  IconClipboardPlus,
  IconExternalLink,
  IconLink,
  IconUserOff,
} from '@tabler/icons-react';
import {
  readStudentProfile,
  request,
  safeHttpsUrl,
  timeoutSignal,
  useAction,
  useLoad,
} from './api';
import type { Assignment, Lesson, User } from './api';
import { fullDay, timeLabel, timeRange } from './dates';
import { AssignForm } from './learning';
import { LessonAgendaPanel, PreCompletionGoalPrompt } from './lesson-agenda';
import { MeetingForm } from './lesson-meeting';
import { CompletionForm } from './lesson-completion';
import { LessonNotes, preserveLessonFlags } from './lesson-notes';
import { ActivityGoals } from './activity-goals';
import { TeachingContext } from './teaching-context';
import { StaffLessonScheduleActions } from './staff-lesson-schedule';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from './components/ui/card';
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
  const newTabHintId = useId();
  const [updated, setUpdated] = useState<Lesson>();
  const [meeting, setMeeting] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [notesSaved, setNotesSaved] = useState(false);
  const [createdAssignment, setCreatedAssignment] = useState<Assignment>();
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
    const student = await readStudentProfile(lesson.student_id, signal);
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
  const canTeach = user.roles.includes('teacher') && user.id === lesson.teacher_id;
  const statusVariant =
    lesson.status === 'completed'
      ? 'success'
      : lesson.status === 'scheduled'
        ? 'info'
        : lesson.status === 'no_show'
          ? 'warning'
          : 'secondary';
  const statusIcon =
    lesson.status === 'completed' ? (
      <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
    ) : lesson.status === 'scheduled' ? (
      <IconCalendarEvent size={13} stroke={2} aria-hidden="true" />
    ) : lesson.status === 'no_show' ? (
      <IconUserOff size={13} stroke={2} aria-hidden="true" />
    ) : (
      <IconBan size={13} stroke={2} aria-hidden="true" />
    );

  return (
    <>
      <div className="mb-2">
        <TextLink direction="back" to="/teacher">
          Về lịch dạy
        </TextLink>
      </div>
      <Heading
        title="Chi tiết buổi học"
        description={result.data.student.display_name + ' · ' + fullDay(lesson.starts_at)}
      />
      {message && <Notice>{message}</Notice>}
      {refresh.busy && (
        <p role="status" className="mb-3 text-xs text-muted-foreground">
          Đang cập nhật buổi học…
        </p>
      )}
      {refresh.error && (
        <div className="mb-4 flex flex-col items-start gap-2">
          <Notice error>{refresh.error}</Notice>
          <Button type="button" variant="outline" onClick={refreshLesson}>
            Thử tải lại buổi học
          </Button>
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5 min-w-0">
          <Card aria-labelledby="lesson-time-title">
            <CardHeader className="items-center">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle id="lesson-time-title" tabIndex={-1} className="text-lg tabular-nums">
                  {timeRange(lesson.starts_at, lesson.ends_at)}
                </CardTitle>
                <Badge variant="outline">Giờ Việt Nam</Badge>
              </div>
              <CardAction>
                <Badge variant={statusVariant} icon={statusIcon} className="pill">
                  {lessonStatus[lesson.status]}
                </Badge>
              </CardAction>
            </CardHeader>
            {canTeach && (
              <CardContent className="flex flex-col gap-3 border-t border-border pt-4">
                <h3 className="text-sm font-semibold text-foreground">Phòng học trực tuyến</h3>
                {lesson.status === 'scheduled' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {(() => {
                      const meetingLink = safeHttpsUrl(lesson.meeting_url);
                      return meetingLink ? (
                        <>
                          <Button asChild>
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
                          <span id={newTabHintId} className="sr-only">
                            Mở trong tab mới
                          </span>
                          <span className="text-xs text-muted-foreground">
                            ({meetingLink.host})
                          </span>
                        </>
                      ) : (
                        <p className="w-full text-sm text-muted-foreground">
                          Chưa có liên kết phòng học. Thêm liên kết để học viên tham gia.
                        </p>
                      );
                    })()}
                    {lesson.actions?.can_edit_meeting && (
                      <Button
                        id="lesson-meeting-edit"
                        type="button"
                        variant="outline"
                        disabled={refresh.busy || Boolean(refresh.error)}
                        onClick={() => {
                          setMessage('');
                          setMeeting(true);
                        }}
                      >
                        <IconLink data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                        {lesson.meeting_url ? 'Sửa liên kết học' : 'Thêm liên kết học'}
                      </Button>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {lesson.status === 'cancelled'
                      ? 'Buổi học đã bị hủy.'
                      : lesson.status === 'no_show'
                        ? 'Buổi học được ghi nhận vắng mặt.'
                        : 'Buổi học đã kết thúc.'}
                  </p>
                )}
              </CardContent>
            )}
          </Card>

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

          <LessonAgendaPanel lesson={lesson} revision={lesson.version} />

          <ActivityGoals
            kind="lesson"
            id={lesson.id}
            revision={lesson.version}
            onChanged={refreshLesson}
          />

          {canTeach && lesson.status === 'scheduled' && (
            <Card aria-labelledby="lesson-completion-title">
              <CardHeader className="items-center">
                <CardTitle id="lesson-completion-title">Kết thúc buổi học</CardTitle>
                <CardAction>
                  <Button
                    id="lesson-complete"
                    type="button"
                    disabled={refresh.busy || now < Date.parse(lesson.ends_at)}
                    onClick={() => {
                      setMessage('');
                      setCompleting(true);
                    }}
                  >
                    <IconCheck data-icon="inline-start" stroke={2} aria-hidden="true" />
                    Xác nhận kết thúc buổi học
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent className="flex flex-col gap-2 text-sm text-muted-foreground">
                {now < Date.parse(lesson.ends_at) && (
                  <p className="tabular-nums">
                    Có thể xác nhận từ {fullDay(lesson.ends_at)} · {timeLabel(lesson.ends_at)} (giờ
                    Việt Nam).
                  </p>
                )}
                <PreCompletionGoalPrompt lessonId={lesson.id} revision={lesson.version} />
              </CardContent>
            </Card>
          )}

          <LessonNotes
            key={id}
            lessonId={id}
            canEdit={canTeach}
            revision={lesson.version}
            hasNotes={notesSaved || lesson.has_notes}
            onSaved={() => setNotesSaved(true)}
          />

          {canTeach && lesson.status !== 'cancelled' && (
            <Card aria-labelledby="lesson-assign-title">
              <CardHeader className="items-center">
                <CardTitle id="lesson-assign-title">Bài tập sau buổi học</CardTitle>
                <CardAction>
                  <Button
                    id="lesson-assign-homework"
                    type="button"
                    variant="outline"
                    disabled={refresh.busy}
                    onClick={() => {
                      setMessage('');
                      setAssigning(true);
                    }}
                  >
                    <IconClipboardPlus data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                    Giao bài tập cho buổi học
                  </Button>
                </CardAction>
              </CardHeader>
              {createdAssignment && (
                <CardContent className="text-sm text-foreground">
                  Đã giao: <strong>{createdAssignment.title}</strong> ·{' '}
                  <TextLink
                    to={
                      '/teacher/hoc-vien/bai-tap/' +
                      createdAssignment.id +
                      '?ho-so=' +
                      lesson.enrollment_id
                    }
                  >
                    Xem bài tập
                  </TextLink>
                </CardContent>
              )}
            </Card>
          )}
        </div>

        <div className="min-w-0 xl:sticky xl:top-20">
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
            setCreatedAssignment(assignment);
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
