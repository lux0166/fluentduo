import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import {
  collectPages,
  mapConcurrent,
  readStudentProfile,
  request,
  safeHttpsUrl,
  useAction,
  useLoad,
} from './api';
import type { Lesson, User } from './api';
import { dateKey, fullDay, midnight, shiftDay, timeRange, weekStart } from './dates';
import { EnrollmentArea } from './enrollments';
import { historyRange } from './history-data';
import { LessonBooking } from './lesson-booking';
import { MeetingForm } from './lesson-meeting';
import { preserveLessonFlags } from './lesson-notes';
import { StaffLessonScheduleActions } from './staff-lesson-schedule';
import { TeacherAvailability } from './teacher-availability';
import {
  Empty,
  Heading,
  LessonRow,
  LoadState,
  Notice,
  TextLink,
  WeekControls,
  lessonStatus,
} from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';

function staffTeachers(signal: AbortSignal) {
  return collectPages<User>('/users', { role: 'teacher' }, signal);
}

const statuses = Object.keys(lessonStatus) as Lesson['status'][];

async function scheduleStudentName(id: string, signal: AbortSignal) {
  try {
    return (await readStudentProfile(id, signal)).display_name;
  } catch {
    signal.throwIfAborted();
    return 'Học viên';
  }
}

export function AdminSchedule() {
  const [params, setParams] = useSearchParams();
  const week = params.get('tuan') ?? dateKey();
  const start = historyRange(week, week, 1).error ? weekStart() : weekStart(week);
  const teacherId = params.get('giao-vien') ?? '';
  const selectedStatus = statuses.find((status) => status === params.get('trang-thai'));
  const teachers = useLoad('admin-schedule-teachers', staffTeachers);
  const { result, reload } = useLoad(
    JSON.stringify([start, teacherId, selectedStatus]),
    async (signal) => {
      const lessons = await collectPages<Lesson>(
        '/lessons',
        {
          from: midnight(start),
          to: midnight(shiftDay(start, 7)),
          ...(selectedStatus && { status: selectedStatus }),
          ...(teacherId && { teacher_id: teacherId }),
        },
        signal,
      );
      return lessons.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    },
  );
  const lessons = result.state === 'ready' ? result.data : undefined;
  const [names, setNames] = useState<{ lessons: Lesson[]; values: Map<string, string> }>();
  useEffect(() => {
    if (!lessons?.length) return;
    const missingIds = [
      ...new Set(
        lessons.filter((lesson) => !lesson.student_display_name).map((lesson) => lesson.student_id),
      ),
    ];
    if (!missingIds.length) return;
    const controller = new AbortController();
    const { signal } = controller;
    void mapConcurrent(missingIds, 4, async (id) => {
      signal.throwIfAborted();
      const name = await scheduleStudentName(id, signal);
      if (signal.aborted) return;
      setNames((previous) => {
        const values = new Map(previous?.lessons === lessons ? previous.values : undefined);
        values.set(id, name);
        return { lessons, values };
      });
    }).catch(() => undefined);
    return () => controller.abort();
  }, [lessons]);
  function change(key: string, value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next);
  }

  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Lịch học trung tâm"
        description="Xem lịch dạy, đặt buổi và xử lý thay đổi cho học viên."
        aside={
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/gio-ranh">Giờ rảnh giáo viên</Link>
            </Button>
            <Button asChild size="sm">
              <Link to="/admin/lich-hoc/dat">Đặt lịch cho học viên</Link>
            </Button>
          </div>
        }
      />
      <Card aria-labelledby="admin-schedule-week" className="gap-4 py-4 shadow-none">
        <CardHeader className="flex flex-col gap-3 px-4 pb-0 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-0.5">
            <CardTitle id="admin-schedule-week" className="text-base font-semibold">
              Buổi học trong tuần
            </CardTitle>
            <p className="text-xs text-muted-foreground">Giờ Việt Nam</p>
          </div>
          <WeekControls start={start} change={(next) => change('tuan', next)} />
        </CardHeader>

        <CardContent className="flex flex-col gap-4 px-4">
          <div className="grid gap-3 rounded-lg border border-border bg-background/50 p-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="admin-schedule-teacher" className="text-xs text-muted-foreground">
                Giáo viên
              </Label>
              <select
                id="admin-schedule-teacher"
                value={teacherId}
                onChange={(event) => change('giao-vien', event.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">Tất cả giáo viên</option>
                {teacherId &&
                  (teachers.result.state !== 'ready' ||
                    !teachers.result.data.some((row) => row.id === teacherId)) && (
                    <option value={teacherId}>Giáo viên đã chọn</option>
                  )}
                {teachers.result.state === 'ready' &&
                  teachers.result.data.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.display_name}
                    </option>
                  ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="admin-schedule-status" className="text-xs text-muted-foreground">
                Trạng thái
              </Label>
              <select
                id="admin-schedule-status"
                value={selectedStatus ?? ''}
                onChange={(event) => change('trang-thai', event.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">Tất cả trạng thái</option>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {lessonStatus[status]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {teachers.result.state === 'error' && (
            <LoadState message={teachers.result.message} retry={teachers.reload} />
          )}
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : result.data.length ? (
            <div className="flex flex-col gap-2">
              {result.data.map((lesson) => {
                const teacherName =
                  lesson.teacher_display_name ??
                  (teachers.result.state === 'ready'
                    ? teachers.result.data.find((teacher) => teacher.id === lesson.teacher_id)
                        ?.display_name
                    : undefined);
                const studentName =
                  lesson.student_display_name ??
                  (names?.lessons === lessons ? names?.values.get(lesson.student_id) : undefined) ??
                  'Học viên';
                return (
                  <LessonRow
                    key={lesson.id}
                    lesson={lesson}
                    name={teacherName ? studentName + ' · ' + teacherName : studentName}
                  >
                    <TextLink
                      to={
                        '/admin/buoi-hoc/' +
                        lesson.id +
                        (params.size ? '?' + params.toString() : '')
                      }
                    >
                      Xem buổi học
                    </TextLink>
                  </LessonRow>
                );
              })}
            </div>
          ) : (
            <Empty>Chưa có buổi học khớp với bộ lọc trong tuần này.</Empty>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function AdminScheduleBooking() {
  return (
    <EnrollmentArea
      scope="admin:booking"
      heading={{
        title: 'Đặt lịch cho học viên',
        description: 'Chọn hồ sơ học để đặt một buổi hoặc lịch lặp.',
      }}
    >
      {(enrollment, updated) => (
        <LessonBooking role="admin" enrollment={enrollment} onEnrollmentUpdated={updated} />
      )}
    </EnrollmentArea>
  );
}

export function AdminAvailability() {
  const [params, setParams] = useSearchParams();
  const { result, reload } = useLoad('admin-availability-teachers', staffTeachers);
  const teacher =
    result.state === 'ready'
      ? (result.data.find((row) => row.id === params.get('giao-vien')) ?? result.data[0])
      : undefined;

  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Giờ rảnh giáo viên"
        description="Chọn giáo viên để xem và cập nhật lịch nhận buổi."
      />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !teacher ? (
        <Empty>Chưa có tài khoản giáo viên.</Empty>
      ) : (
        <>
          <Card className="py-3 shadow-none">
            <CardContent className="px-4">
              <div className="flex flex-col gap-1.5 sm:max-w-sm">
                <Label htmlFor="availability-teacher" className="text-xs text-muted-foreground">
                  Giáo viên
                </Label>
                <select
                  id="availability-teacher"
                  value={teacher.id}
                  onChange={(event) => {
                    const next = new URLSearchParams(params);
                    next.set('giao-vien', event.target.value);
                    setParams(next);
                  }}
                  className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                >
                  {result.data.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.display_name}
                      {row.status === 'blocked' ? ' · Đã khóa' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </CardContent>
          </Card>
          <TeacherAvailability
            key={teacher.id}
            teacherId={teacher.id}
            teacherName={teacher.display_name}
            scheduleHref="/admin/lich-hoc"
          />
        </>
      )}
    </div>
  );
}

export function AdminLesson({ actor }: { actor: User }) {
  const { id } = useParams();
  return <AdminLessonDetail key={id} id={id ?? ''} actor={actor} />;
}

function AdminLessonDetail({ id, actor }: { id: string; actor: User }) {
  const [params] = useSearchParams();
  const [updated, setUpdated] = useState<Lesson>();
  const [meeting, setMeeting] = useState(false);
  const [message, setMessage] = useState('');
  const refresh = useAction();
  const { result, reload } = useLoad('admin-lesson:' + id, (signal) =>
    request<Lesson>('/lessons/' + id, { signal }),
  );
  const resolvedName = result.state === 'ready' ? result.data.student_display_name : undefined;
  const studentId = result.state === 'ready' && !resolvedName ? result.data.student_id : undefined;
  const profile = useLoad(studentId ?? 'has-name', (signal) =>
    studentId
      ? scheduleStudentName(studentId, signal)
      : Promise.resolve(resolvedName ?? 'Học viên'),
  );
  function refreshLesson() {
    void refresh.run(async () => setUpdated(await request<Lesson>('/lessons/' + id)));
  }
  if (result.state !== 'ready')
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  const lesson = updated && updated.version >= result.data.version ? updated : result.data;
  const studentName =
    lesson.student_display_name ??
    (profile.result.state === 'ready' ? profile.result.data : 'Học viên');
  return (
    <div className="flex flex-col gap-5">
      <div>
        <TextLink to={'/admin/lich-hoc' + (params.size ? '?' + params.toString() : '')}>
          Về lịch học
        </TextLink>
      </div>
      <Heading
        title="Chi tiết buổi học"
        description={studentName + ' · ' + fullDay(lesson.starts_at)}
      />
      {message && <Notice>{message}</Notice>}
      {refresh.error && <LoadState message={refresh.error} retry={refreshLesson} />}
      <Card aria-labelledby="admin-lesson-time" className="gap-4 py-4 shadow-none">
        <CardHeader className="flex flex-row items-start justify-between gap-3 px-4 pb-0">
          <div className="space-y-0.5">
            <CardTitle id="admin-lesson-time" className="text-lg font-semibold">
              {timeRange(lesson.starts_at, lesson.ends_at)}
            </CardTitle>
            <p className="text-xs text-muted-foreground">Giờ Việt Nam</p>
          </div>
          <Badge variant="outline">{lessonStatus[lesson.status]}</Badge>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-2.5 px-4">
          <Button asChild variant="outline" size="sm">
            <Link to={'/admin/ho-so?ho-so=' + lesson.enrollment_id}>Xem hồ sơ học</Link>
          </Button>
          {(() => {
            const meetingLink =
              lesson.status === 'scheduled' ? safeHttpsUrl(lesson.meeting_url) : null;
            return (
              meetingLink && (
                <>
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={meetingLink.href}
                      title={meetingLink.host}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      Mở liên kết buổi học
                    </a>
                  </Button>
                  <span className="text-xs text-muted-foreground">({meetingLink.host})</span>
                </>
              )
            );
          })()}
          {lesson.actions?.can_edit_meeting && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={refresh.busy || Boolean(refresh.error)}
              onClick={() => {
                setMessage('');
                setMeeting(true);
              }}
            >
              {lesson.meeting_url ? 'Sửa liên kết học' : 'Thêm liên kết học'}
            </Button>
          )}
        </CardContent>
      </Card>
      <StaffLessonScheduleActions
        lesson={lesson}
        role="admin"
        actorId={actor.id}
        onChanged={(next) => setUpdated(preserveLessonFlags(lesson, next))}
        refresh={refreshLesson}
        disabled={refresh.busy || Boolean(refresh.error)}
      />
      {meeting && (
        <MeetingForm
          lesson={lesson}
          close={() => {
            setMeeting(false);
            refreshLesson();
          }}
          saved={(row, confirmation) => {
            setUpdated(
              preserveLessonFlags(lesson, {
                ...row,
                ...(lesson.actions && { actions: lesson.actions }),
              }),
            );
            setMeeting(false);
            setMessage(confirmation);
            refreshLesson();
          }}
        />
      )}
    </div>
  );
}
