import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  IconArrowLeft,
  IconCalendar,
  IconCalendarOff,
  IconCalendarPlus,
  IconCalendarTime,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconClockHour4,
  IconExternalLink,
  IconLink,
  IconMessageDots,
  IconNotes,
  IconRefresh,
  IconUser,
} from '@tabler/icons-react';
import {
  collectPages,
  mapConcurrent,
  readStudentProfile,
  request,
  safeHttpsUrl,
  useAction,
  useLoad,
} from './api';
import type { Input, Lesson, Output, User } from './api';
import { errorCode, errorMessage } from './copy';
import {
  dateKey,
  fullDay,
  getUserTimezone,
  midnight,
  shiftDay,
  shortDay,
  timeLabel,
  timeRange,
  timezoneDisplayLabel,
  weekStart,
} from './dates';
import { historyRange } from './history-data';
import { meetingLinkLabel } from './learner-schedule-utils';
import { AdminScheduleSubnav } from './admin/admin-subnav';
import { LessonAttendanceLogCard } from './lesson-attendance-log';
import { LessonBooking } from './lesson-booking';
import { LessonDisputeStatusBox } from './lesson-dispute-modal';
import { MeetingForm } from './lesson-meeting';
import {
  errorCategoryLabels,
  getLessonNote,
  preserveLessonFlags,
  type LessonNote,
} from './lesson-notes';
import { RescheduleModal } from './lesson-reschedule';
import { TeacherAvailability } from './teacher-availability';
import { LoadState, lessonStatus } from './ui';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/admin/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/admin/ui/dialog';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Field, FieldGroup, FieldLabel } from '@/admin/ui/field';
import { Label } from '@/admin/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { Textarea } from '@/admin/ui/textarea';
import { AdminEnrollmentSection } from '@/admin/admin-enrollment-toolbar';
import { hasAdminPermission, useAdminUser } from '@/admin/admin-permissions';
import { AdminSelect } from '@/admin/admin-select';

function staffTeachers(signal: AbortSignal) {
  return collectPages<User>('/users', { role: 'teacher' }, signal);
}

const statuses = Object.keys(lessonStatus) as Lesson['status'][];

const LESSON_STATUS_VARIANTS: Record<
  Lesson['status'],
  'info' | 'success' | 'warning' | 'destructive' | 'secondary'
> = {
  scheduled: 'info',
  completed: 'success',
  no_show: 'warning',
  teacher_no_show: 'destructive',
  cancelled: 'secondary',
};

async function scheduleStudentName(id: string, signal: AbortSignal) {
  try {
    return (await readStudentProfile(id, signal)).display_name;
  } catch {
    signal.throwIfAborted();
    return 'Học viên';
  }
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_SHOW_GRACE_MS = 15 * 60 * 1000;

export function AdminSchedule() {
  const adminUser = useAdminUser();
  const canManageScheduling =
    adminUser === undefined || hasAdminPermission(adminUser, 'scheduling.manage');
  const [params, setParams] = useSearchParams();
  const week = params.get('tuan') ?? dateKey();
  const start = historyRange(week, week, 1).error ? weekStart() : weekStart(week);
  const teacherId = params.get('giao-vien') ?? '';
  const rawEnrollmentId = params.get('ho-so') ?? '';
  const enrollmentId = UUID_RE.test(rawEnrollmentId) ? rawEnrollmentId : '';
  const selectedStatus = statuses.find((status) => status === params.get('trang-thai'));
  const teachers = useLoad('admin-schedule-teachers', staffTeachers);
  const { result, reload } = useLoad(
    JSON.stringify([start, teacherId, selectedStatus, enrollmentId]),
    async (signal) => {
      const lessons = await collectPages<Lesson>(
        '/lessons',
        {
          from: midnight(start),
          to: midnight(shiftDay(start, 7)),
          ...(selectedStatus && { status: selectedStatus }),
          ...(teacherId && { teacher_id: teacherId }),
          ...(enrollmentId && { enrollment_id: enrollmentId }),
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

  const totalCount = lessons?.length ?? 0;
  const scheduledCount = lessons?.filter((item) => item.status === 'scheduled').length ?? 0;
  const completedCount = lessons?.filter((item) => item.status === 'completed').length ?? 0;
  const missedOrCancelledCount =
    lessons?.filter(
      (item) =>
        item.status === 'cancelled' ||
        item.status === 'no_show' ||
        item.status === 'teacher_no_show',
    ).length ?? 0;

  return (
    <div className="flex flex-col gap-5">
      <AdminScheduleSubnav active="schedule" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Lịch học trung tâm</h1>
          <p className="text-sm text-muted-foreground">
            Xem lịch dạy, đặt buổi và xử lý thay đổi cho học viên.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link to="/admin/gio-ranh">
              <IconCalendarTime data-icon="inline-start" />
              Giờ rảnh giáo viên
            </Link>
          </Button>
          {canManageScheduling && (
            <Button asChild size="sm">
              <Link to="/admin/lich-hoc/dat">
                <IconCalendarPlus data-icon="inline-start" />
                Đặt lịch cho học viên
              </Link>
            </Button>
          )}
        </div>
      </div>

      <section aria-label="Tổng hợp lịch tuần" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="gap-2 py-4">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Tổng buổi trong tuần
            </CardTitle>
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconCalendar className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {lessons ? totalCount : '—'}
            </div>
          </CardContent>
        </Card>

        <Card className="gap-2 py-4">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Đã đặt
            </CardTitle>
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconClockHour4 className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {lessons ? scheduledCount : '—'}
            </div>
          </CardContent>
        </Card>

        <Card className="gap-2 py-4">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Đã hoàn thành
            </CardTitle>
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconCheck className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {lessons ? completedCount : '—'}
            </div>
          </CardContent>
        </Card>

        <Card className="gap-2 py-4">
          <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
            <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Hủy / Vắng
            </CardTitle>
            <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
              <IconCalendarOff className="size-4" />
            </span>
          </CardHeader>
          <CardContent className="px-4">
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {lessons ? missedOrCancelledCount : '—'}
            </div>
          </CardContent>
        </Card>
      </section>

      <Card aria-labelledby="admin-schedule-week" className="gap-0 py-0">
        <CardHeader className="flex flex-col gap-4 border-b px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <CardTitle id="admin-schedule-week" className="text-base font-semibold">
                Buổi học trong tuần
              </CardTitle>
              <CardDescription className="text-xs">
                {timezoneDisplayLabel(getUserTimezone())}
              </CardDescription>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Tuần trước"
                onClick={() => change('tuan', shiftDay(start, -7))}
              >
                <IconChevronLeft />
              </Button>
              <span className="px-2 text-sm font-medium tabular-nums">
                {shortDay(start)}–{shortDay(shiftDay(start, 6))}
              </span>
              <Button
                type="button"
                variant="outline"
                size="icon-sm"
                aria-label="Tuần sau"
                onClick={() => change('tuan', shiftDay(start, 7))}
              >
                <IconChevronRight />
              </Button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label
                htmlFor="admin-schedule-teacher"
                className="text-xs font-medium text-muted-foreground"
              >
                Giáo viên
              </Label>
              <AdminSelect
                id="admin-schedule-teacher"
                value={teacherId}
                onChange={(event) => change('giao-vien', event.target.value)}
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
              </AdminSelect>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <Label
                htmlFor="admin-schedule-status"
                className="text-xs font-medium text-muted-foreground"
              >
                Trạng thái
              </Label>
              <AdminSelect
                id="admin-schedule-status"
                value={selectedStatus ?? ''}
                onChange={(event) => change('trang-thai', event.target.value)}
              >
                <option value="">Tất cả trạng thái</option>
                {statuses.map((status) => (
                  <option key={status} value={status}>
                    {lessonStatus[status]}
                  </option>
                ))}
              </AdminSelect>
            </div>
          </div>

          {enrollmentId && (
            <div
              data-testid="admin-schedule-enrollment-filter"
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs"
            >
              <span className="text-muted-foreground">
                Đang lọc theo hồ sơ học{' '}
                <span className="font-mono font-medium text-foreground">{enrollmentId}</span>
              </span>
              <Button type="button" variant="outline" size="sm" onClick={() => change('ho-so', '')}>
                Xem tất cả hồ sơ
              </Button>
            </div>
          )}
        </CardHeader>

        <CardContent className={lessons?.length ? 'p-0' : 'p-4'}>
          {teachers.result.state === 'error' && (
            <div className="mb-3">
              <LoadState message={teachers.result.message} retry={teachers.reload} />
            </div>
          )}
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : result.data.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Thời gian</TableHead>
                  <TableHead>Học viên &amp; Khóa học</TableHead>
                  <TableHead>Giáo viên</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.data.map((lesson) => {
                  const teacherName =
                    lesson.teacher_display_name ??
                    (teachers.result.state === 'ready'
                      ? teachers.result.data.find((teacher) => teacher.id === lesson.teacher_id)
                          ?.display_name
                      : undefined);
                  const studentName =
                    lesson.student_display_name ??
                    (names?.lessons === lessons
                      ? names?.values.get(lesson.student_id)
                      : undefined) ??
                    'Học viên';
                  const detailHref =
                    '/admin/buoi-hoc/' + lesson.id + (params.size ? '?' + params.toString() : '');
                  const meetingLink =
                    lesson.status === 'scheduled' ? safeHttpsUrl(lesson.meeting_url) : null;
                  return (
                    <TableRow key={lesson.id}>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium tabular-nums">
                            {timeRange(lesson.starts_at, lesson.ends_at)}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {fullDay(lesson.starts_at)}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex min-w-0 flex-col gap-0.5">
                          <span className="font-medium text-foreground">{studentName}</span>
                          {(lesson.course_title_snapshot ||
                            lesson.lesson_kind === 'diagnostic') && (
                            <span className="text-xs text-muted-foreground">
                              {[
                                lesson.course_title_snapshot,
                                lesson.lesson_kind === 'diagnostic' ? 'Đánh giá đầu vào' : '',
                              ]
                                .filter(Boolean)
                                .join(' · ')}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>{teacherName ?? 'Chưa rõ'}</TableCell>
                      <TableCell>
                        <Badge variant={LESSON_STATUS_VARIANTS[lesson.status]}>
                          {lessonStatus[lesson.status]}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {meetingLink && (
                            <>
                              <Button asChild variant="outline" size="sm">
                                <a
                                  href={meetingLink.href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  title={meetingLink.href}
                                  aria-describedby={'admin-sched-meet-new-tab-' + lesson.id}
                                >
                                  <IconExternalLink data-icon="inline-start" />
                                  {meetingLinkLabel(meetingLink.host)}
                                </a>
                              </Button>
                              <span
                                id={'admin-sched-meet-new-tab-' + lesson.id}
                                className="sr-only"
                              >
                                Mở trong tab mới
                              </span>
                            </>
                          )}
                          <Button asChild variant="outline" size="sm">
                            <Link to={detailHref}>Xem buổi học</Link>
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <Empty className="border-0 py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <IconCalendar />
                </EmptyMedia>
                <EmptyTitle className="text-base font-medium">Chưa có buổi học</EmptyTitle>
                <EmptyDescription>
                  Chưa có buổi học khớp với bộ lọc trong tuần này.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function AdminScheduleBooking() {
  return (
    <AdminEnrollmentSection
      scope="admin:booking"
      resetParamsOnEnrollmentChange={['giao-vien']}
      heading={{
        title: 'Đặt lịch cho học viên',
        description: 'Chọn hồ sơ học để đặt một buổi hoặc lịch lặp.',
      }}
      aside={
        <Button asChild variant="outline" size="sm">
          <Link to="/admin/lich-hoc">
            <IconArrowLeft data-icon="inline-start" />
            Về lịch học
          </Link>
        </Button>
      }
    >
      {(enrollment, updated) => (
        <div className="flex flex-col gap-5">
          <LessonBooking role="admin" enrollment={enrollment} onEnrollmentUpdated={updated} />
        </div>
      )}
    </AdminEnrollmentSection>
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
      <AdminScheduleSubnav active="availability" />
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-semibold tracking-tight">Giờ rảnh giáo viên</h1>
          <p className="text-sm text-muted-foreground">
            Chọn giáo viên để xem và cập nhật lịch nhận buổi.
          </p>
        </div>
        <Button asChild variant="outline" size="sm">
          <Link to="/admin/lich-hoc">
            <IconCalendar data-icon="inline-start" />
            Lịch học trung tâm
          </Link>
        </Button>
      </div>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !teacher ? (
        <Empty className="border bg-card py-10">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <IconCalendarTime />
            </EmptyMedia>
            <EmptyTitle className="text-base font-medium">Chưa có giáo viên</EmptyTitle>
            <EmptyDescription>Chưa có tài khoản giáo viên.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <Card className="py-3">
            <CardContent className="flex flex-wrap items-end justify-between gap-3 px-4">
              <div className="flex min-w-0 flex-1 flex-col gap-1.5 sm:max-w-sm">
                <Label
                  htmlFor="availability-teacher"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Giáo viên
                </Label>
                <AdminSelect
                  id="availability-teacher"
                  value={teacher.id}
                  onChange={(event) => {
                    const next = new URLSearchParams(params);
                    next.set('giao-vien', event.target.value);
                    setParams(next);
                  }}
                >
                  {result.data.map((row) => (
                    <option key={row.id} value={row.id}>
                      {row.display_name}
                      {row.status === 'blocked' ? ' · Đã khóa' : ''}
                    </option>
                  ))}
                </AdminSelect>
              </div>
              <Badge variant={teacher.status === 'blocked' ? 'danger' : 'success'}>
                {teacher.status === 'blocked' ? 'Tài khoản đã khóa' : 'Đang hoạt động'}
              </Badge>
            </CardContent>
          </Card>

          <TeacherAvailability
            key={teacher.id}
            teacherId={teacher.id}
            teacherName={teacher.display_name}
            scheduleHref="/admin/lich-hoc"
            lessonDetailBase="/admin/buoi-hoc"
          />
        </>
      )}
    </div>
  );
}

type LessonFeedback = Output<'/api/v1/lessons/{id}/feedback'>;

const NOTE_SECTIONS = [
  { key: 'summary', label: 'Tổng kết buổi học' },
  { key: 'strengths', label: 'Điểm làm tốt' },
  { key: 'improvements', label: 'Phần cần luyện thêm' },
] as const;

const FEEDBACK_RATING_LABELS = {
  satisfaction: ['Rất không hài lòng', 'Chưa hài lòng', 'Bình thường', 'Hài lòng', 'Rất hài lòng'],
  content_fit: [
    'Hoàn toàn chưa phù hợp',
    'Chưa phù hợp',
    'Phù hợp một phần',
    'Phù hợp',
    'Rất phù hợp',
  ],
} as const;

async function getLessonFeedback(id: string, signal?: AbortSignal) {
  try {
    return await request<LessonFeedback>(`/lessons/${encodeURIComponent(id)}/feedback`, {
      ...(signal && { signal }),
    });
  } catch (error) {
    if (errorCode(error) === 'NOT_FOUND') return null;
    throw error;
  }
}

export function AdminLesson({ actor }: { actor: User }) {
  const { id } = useParams();
  return <AdminLessonDetail key={id} id={id ?? ''} actor={actor} />;
}

function AdminLessonDetail({ id, actor }: { id: string; actor: User }) {
  const canManageScheduling = hasAdminPermission(actor, 'scheduling.manage');
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { search, state } = useLocation();
  const [updated, setUpdated] = useState<Lesson>();
  const [meeting, setMeeting] = useState(false);
  const [message, setMessage] = useState('');
  const [dialog, setDialog] = useState<'cancel' | 'reschedule' | 'complete'>();
  const [reason, setReason] = useState('');
  const [completionAttendance, setCompletionAttendance] = useState<'attended' | 'no_show'>(
    'attended',
  );
  const [completionSummary, setCompletionSummary] = useState('');
  const [scheduleMessage, setScheduleMessage] = useState('');
  const refresh = useAction();
  const scheduleAction = useAction();
  const scheduleHeadingRef = useRef<HTMLHeadingElement>(null);

  const { result, reload } = useLoad('admin-lesson:' + id, (signal) =>
    request<Lesson>('/lessons/' + id, { signal }),
  );
  const baseLesson = result.state === 'ready' ? result.data : undefined;
  const activeLesson =
    updated && (!baseLesson || updated.version >= baseLesson.version) ? updated : baseLesson;
  const shouldLoadNotes = activeLesson?.has_notes === true;
  const shouldLoadFeedback = activeLesson?.has_feedback === true;

  const notesLoad = useLoad(`admin-lesson-notes:${id}:${shouldLoadNotes ? '1' : '0'}`, (signal) =>
    shouldLoadNotes ? getLessonNote(id, signal) : Promise.resolve(null),
  );
  const feedbackLoad = useLoad(
    `admin-lesson-feedback:${id}:${shouldLoadFeedback ? '1' : '0'}`,
    (signal) => (shouldLoadFeedback ? getLessonFeedback(id, signal) : Promise.resolve(null)),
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

  function preserveDetailMetadata(previous: Lesson, next: Lesson): Lesson {
    return preserveLessonFlags(previous, {
      ...next,
      ...(previous.teacher_display_name && !next.teacher_display_name
        ? { teacher_display_name: previous.teacher_display_name }
        : {}),
      ...(previous.student_display_name && !next.student_display_name
        ? { student_display_name: previous.student_display_name }
        : {}),
      ...(previous.course_title_snapshot && !next.course_title_snapshot
        ? { course_title_snapshot: previous.course_title_snapshot }
        : {}),
    });
  }

  function openScheduleDialog(
    kind: 'cancel' | 'reschedule' | 'complete',
    defaultAttendance?: 'attended' | 'no_show',
  ) {
    scheduleAction.clearError();
    setReason('');
    setCompletionSummary('');
    if (defaultAttendance) setCompletionAttendance(defaultAttendance);
    setScheduleMessage('');
    setDialog(kind);
  }

  function reportScheduleChange() {
    setDialog(undefined);
    setScheduleMessage('Buổi học đã thay đổi. Kiểm tra lại lịch trước khi thao tác tiếp.');
    refreshLesson();
    requestAnimationFrame(() => scheduleHeadingRef.current?.focus({ preventScroll: true }));
  }

  if (result.state !== 'ready' || !activeLesson) {
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  }

  const lesson = activeLesson;
  const studentName =
    lesson.student_display_name ??
    (profile.result.state === 'ready' ? profile.result.data : 'Học viên');
  const teacherName = lesson.teacher_display_name ?? 'Chưa rõ';
  const nowMs = Date.now();
  const endsMs = Date.parse(lesson.ends_at);
  const startsMs = Date.parse(lesson.starts_at);
  const canMarkAttended =
    canManageScheduling &&
    lesson.status === 'scheduled' &&
    !Number.isNaN(endsMs) &&
    nowMs >= endsMs;
  const canMarkNoShow =
    canManageScheduling &&
    lesson.status === 'scheduled' &&
    !Number.isNaN(startsMs) &&
    nowMs >= startsMs + NO_SHOW_GRACE_MS;
  const canCompleteLesson = canMarkAttended || canMarkNoShow;
  const actionDisabled = refresh.busy || Boolean(refresh.error);
  const schedule = lesson.actions;
  const meetingLink = lesson.status === 'scheduled' ? safeHttpsUrl(lesson.meeting_url) : null;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Button asChild variant="ghost" size="sm" className="w-fit px-2">
          <Link to={'/admin/lich-hoc' + (params.size ? '?' + params.toString() : '')}>
            <IconArrowLeft data-icon="inline-start" />
            Về lịch học
          </Link>
        </Button>
      </div>

      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Chi tiết buổi học</h1>
        <p className="text-sm text-muted-foreground">
          {studentName + ' · ' + fullDay(lesson.starts_at)}
        </p>
      </div>

      {message && (
        <Alert>
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {refresh.error && (
        <Alert variant="destructive" className="flex flex-wrap items-center justify-between gap-2">
          <AlertDescription>{refresh.error}</AlertDescription>
          <Button type="button" variant="outline" size="sm" onClick={refreshLesson}>
            <IconRefresh data-icon="inline-start" />
            Thử lại
          </Button>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card aria-labelledby="admin-lesson-time" className="gap-4 py-4 lg:col-span-2">
          <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 border-b px-4 pb-4">
            <div className="flex flex-col gap-0.5">
              <CardTitle id="admin-lesson-time" className="text-lg font-semibold tabular-nums">
                {timeRange(lesson.starts_at, lesson.ends_at)}
              </CardTitle>
              <CardDescription className="text-xs">
                {fullDay(lesson.starts_at)} · {timezoneDisplayLabel(getUserTimezone())}
              </CardDescription>
            </div>
            <Badge variant={LESSON_STATUS_VARIANTS[lesson.status]}>
              {lessonStatus[lesson.status]}
            </Badge>
          </CardHeader>

          <CardContent className="flex flex-col gap-4 px-4">
            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-3">
                <dt className="text-xs text-muted-foreground">Học viên</dt>
                <dd className="font-medium text-foreground">{studentName}</dd>
              </div>
              <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-3">
                <dt className="text-xs text-muted-foreground">Giáo viên</dt>
                <dd className="font-medium text-foreground">{teacherName}</dd>
              </div>
              <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-3">
                <dt className="text-xs text-muted-foreground">Khóa học</dt>
                <dd>{lesson.course_title_snapshot ?? 'Theo hồ sơ học'}</dd>
              </div>
              <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-3">
                <dt className="text-xs text-muted-foreground">Loại buổi học</dt>
                <dd>
                  {lesson.lesson_kind === 'diagnostic' ? 'Đánh giá đầu vào' : 'Buổi học thường'}
                </dd>
              </div>
              {lesson.reschedule_count > 0 && (
                <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-3">
                  <dt className="text-xs text-muted-foreground">Số lần đổi lịch</dt>
                  <dd className="tabular-nums">{lesson.reschedule_count} lần</dd>
                </div>
              )}
              {lesson.cancellation_reason && (
                <div className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-3 sm:col-span-2">
                  <dt className="text-xs text-muted-foreground">Lý do hủy</dt>
                  <dd>{lesson.cancellation_reason}</dd>
                </div>
              )}
            </dl>

            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to={'/admin/ho-so?ho-so=' + lesson.enrollment_id}>
                  <IconUser data-icon="inline-start" />
                  Xem hồ sơ học
                </Link>
              </Button>
              {meetingLink && (
                <>
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={meetingLink.href}
                      title={meetingLink.host}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={'admin-meeting-new-tab-' + lesson.id}
                    >
                      <IconExternalLink data-icon="inline-start" />
                      Mở liên kết buổi học
                    </a>
                  </Button>
                  <span id={'admin-meeting-new-tab-' + lesson.id} className="sr-only">
                    Mở trong tab mới
                  </span>
                  <span className="text-xs text-muted-foreground">({meetingLink.host})</span>
                </>
              )}
              {canManageScheduling && lesson.actions?.can_edit_meeting && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={actionDisabled}
                  onClick={() => {
                    setMessage('');
                    setMeeting(true);
                  }}
                >
                  <IconLink data-icon="inline-start" />
                  {lesson.meeting_url ? 'Sửa liên kết học' : 'Thêm liên kết học'}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>

        <Card aria-label="Điều chỉnh lịch học" className="gap-4 py-4">
          <CardHeader className="border-b px-4 pb-4">
            <h2
              ref={scheduleHeadingRef}
              tabIndex={-1}
              className="text-base font-semibold tracking-tight outline-none"
            >
              Điều chỉnh lịch học
            </h2>
            <CardDescription className="text-xs">
              Đổi giờ học hoặc hủy buổi cho học viên.
            </CardDescription>
          </CardHeader>

          <CardContent className="flex flex-col gap-3 px-4">
            {scheduleMessage ? (
              <Alert>
                <AlertDescription>{scheduleMessage}</AlertDescription>
              </Alert>
            ) : (
              state?.rescheduled === true && (
                <Alert>
                  <AlertDescription>Đã đổi giờ học sang lịch mới.</AlertDescription>
                </Alert>
              )
            )}

            {!canManageScheduling ? (
              <p className="text-sm text-muted-foreground">
                Tài khoản hiện tại chỉ có quyền xem lịch học.
              </p>
            ) : (schedule && (schedule.can_reschedule || schedule.cancellation)) ||
              canCompleteLesson ? (
              <div className="flex flex-wrap items-center gap-2">
                {canCompleteLesson && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={actionDisabled}
                    onClick={() =>
                      openScheduleDialog('complete', canMarkAttended ? 'attended' : 'no_show')
                    }
                  >
                    Ghi nhận kết thúc
                  </Button>
                )}
                {schedule?.can_reschedule && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={actionDisabled}
                    onClick={() => openScheduleDialog('reschedule')}
                  >
                    Đổi giờ học
                  </Button>
                )}
                {schedule?.cancellation && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={actionDisabled}
                    onClick={() => openScheduleDialog('cancel')}
                  >
                    Hủy buổi học
                  </Button>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                Chỉ buổi đang được đặt mới có thể hủy hoặc đổi giờ.
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <AdminLessonNotesCard result={notesLoad.result} reload={notesLoad.reload} />
        <AdminLessonFeedbackCard result={feedbackLoad.result} reload={feedbackLoad.reload} />
      </div>

      <LessonAttendanceLogCard lessonId={lesson.id} />

      {lesson.dispute && (
        <Card className="gap-3 py-4">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 border-b px-4 pb-3">
            <CardTitle className="text-base">Khiếu nại của buổi học</CardTitle>
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/lich-hoc/khieu-nai">Xem chi tiết phản hồi</Link>
            </Button>
          </CardHeader>
          <CardContent className="px-4">
            <LessonDisputeStatusBox dispute={lesson.dispute} />
          </CardContent>
        </Card>
      )}

      <Dialog
        open={dialog === 'cancel' && Boolean(schedule?.cancellation)}
        onOpenChange={(next) => !next && !scheduleAction.busy && setDialog(undefined)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Hủy buổi học</DialogTitle>
            {schedule?.cancellation && (
              <DialogDescription>
                {schedule.cancellation === 'release'
                  ? 'Một buổi sẽ được trả lại vào số buổi còn lại của học viên.'
                  : 'Buổi này sẽ được tính là đã sử dụng.'}
              </DialogDescription>
            )}
          </DialogHeader>

          {schedule?.cancellation && (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (!reason.trim()) return;
                void scheduleAction.run(
                  async () => {
                    const body: Input<'/api/v1/lessons/{id}/cancellations'> = {
                      reason: reason.trim(),
                      version: lesson.version,
                      accept_late_charge: schedule.cancellation === 'consume',
                    };
                    const next = await scheduleAction.send<Lesson>(
                      '/lessons/' + lesson.id + '/cancellations',
                      { method: 'POST', body },
                      true,
                    );
                    setUpdated(preserveDetailMetadata(lesson, next));
                    setDialog(undefined);
                    setScheduleMessage(
                      next.cancellation_policy === 'refundable'
                        ? 'Đã hủy buổi học và trả lại một buổi cho học viên.'
                        : 'Đã hủy buổi học.',
                    );
                    requestAnimationFrame(() =>
                      scheduleHeadingRef.current?.focus({ preventScroll: true }),
                    );
                  },
                  (error) => {
                    if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(error))) {
                      reportScheduleChange();
                      return '';
                    }
                    return errorMessage(error);
                  },
                );
              }}
            >
              <FieldGroup className="gap-4">
                <Field>
                  <FieldLabel htmlFor="staff-cancel-reason">Lý do hủy</FieldLabel>
                  <Textarea
                    id="staff-cancel-reason"
                    autoFocus
                    maxLength={schedule.reason_max_length}
                    required
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </Field>

                {scheduleAction.error && (
                  <Alert variant="destructive">
                    <AlertDescription>{scheduleAction.error}</AlertDescription>
                  </Alert>
                )}

                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={scheduleAction.busy}
                    onClick={() => setDialog(undefined)}
                  >
                    Giữ lịch
                  </Button>
                  <Button
                    type="submit"
                    variant="destructive"
                    disabled={scheduleAction.busy || !reason.trim()}
                  >
                    {scheduleAction.busy ? 'Đang hủy…' : 'Xác nhận hủy buổi học'}
                  </Button>
                </DialogFooter>
              </FieldGroup>
            </form>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={dialog === 'complete' && canCompleteLesson}
        onOpenChange={(next) => !next && !scheduleAction.busy && setDialog(undefined)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ghi nhận kết thúc buổi học</DialogTitle>
            <DialogDescription>
              Ghi nhận hoàn thành hoặc vắng mặt cho buổi học này (tính 1 buổi đã sử dụng, không hoàn
              lại buổi).
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (!completionSummary.trim()) return;
              void scheduleAction.run(
                async () => {
                  const body: Input<'/api/v1/lessons/{id}/completions'> = {
                    attendance: completionAttendance,
                    summary: completionSummary.trim(),
                    version: lesson.version,
                  };
                  const next = await scheduleAction.send<Lesson>(
                    '/lessons/' + lesson.id + '/completions',
                    { method: 'POST', body },
                    true,
                  );
                  setUpdated(preserveDetailMetadata(lesson, { ...next, has_notes: true }));
                  setDialog(undefined);
                  setScheduleMessage(
                    completionAttendance === 'attended'
                      ? 'Đã ghi nhận buổi học hoàn thành.'
                      : 'Đã ghi nhận học viên vắng mặt.',
                  );
                  notesLoad.reload();
                  requestAnimationFrame(() =>
                    scheduleHeadingRef.current?.focus({ preventScroll: true }),
                  );
                },
                (error) => {
                  if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(error))) {
                    reportScheduleChange();
                    return '';
                  }
                  return errorMessage(error);
                },
              );
            }}
          >
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor="admin-complete-attendance">Tình trạng tham gia</FieldLabel>
                <AdminSelect
                  id="admin-complete-attendance"
                  value={completionAttendance}
                  disabled={scheduleAction.busy}
                  onChange={(event) =>
                    setCompletionAttendance(event.target.value as 'attended' | 'no_show')
                  }
                >
                  {canMarkAttended && <option value="attended">Đã học</option>}
                  <option value="no_show">Vắng mặt</option>
                </AdminSelect>
              </Field>
              <Field>
                <FieldLabel htmlFor="admin-complete-summary">
                  Tổng kết / ghi chú xác nhận
                </FieldLabel>
                <Textarea
                  id="admin-complete-summary"
                  rows={4}
                  maxLength={5000}
                  required
                  value={completionSummary}
                  disabled={scheduleAction.busy}
                  onChange={(event) => setCompletionSummary(event.target.value)}
                />
              </Field>

              {scheduleAction.error && (
                <Alert variant="destructive">
                  <AlertDescription>{scheduleAction.error}</AlertDescription>
                </Alert>
              )}

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={scheduleAction.busy}
                  onClick={() => setDialog(undefined)}
                >
                  Quay lại
                </Button>
                <Button type="submit" disabled={scheduleAction.busy || !completionSummary.trim()}>
                  {scheduleAction.busy ? 'Đang lưu…' : 'Xác nhận kết thúc'}
                </Button>
              </DialogFooter>
            </FieldGroup>
          </form>
        </DialogContent>
      </Dialog>

      {dialog === 'reschedule' && schedule?.can_reschedule && (
        <RescheduleModal
          lesson={lesson}
          onClose={() => setDialog(undefined)}
          onOutdated={reportScheduleChange}
          onRescheduled={(next) => {
            setDialog(undefined);
            void navigate('/admin/buoi-hoc/' + next.id + search, {
              state: { rescheduled: true },
            });
            if (next.teacher_id !== actor.id) refreshLesson();
          }}
        />
      )}

      {meeting && (
        <MeetingForm
          lesson={lesson}
          close={() => {
            setMeeting(false);
            refreshLesson();
          }}
          saved={(row, confirmation) => {
            setUpdated(
              preserveDetailMetadata(lesson, {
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

function AdminLessonCardState({
  state,
  loadingText,
  reload,
}: {
  state: { state: 'loading' } | { state: 'error'; message: string };
  loadingText: string;
  reload: () => void;
}) {
  if (state.state === 'loading') {
    return (
      <p role="status" className="text-sm text-muted-foreground">
        {loadingText}
      </p>
    );
  }
  return (
    <Alert variant="destructive" className="flex flex-wrap items-center justify-between gap-2">
      <AlertDescription>{state.message}</AlertDescription>
      <Button type="button" variant="outline" size="sm" onClick={reload}>
        <IconRefresh data-icon="inline-start" />
        Thử lại
      </Button>
    </Alert>
  );
}

function AdminLessonNotesCard({
  result,
  reload,
}: {
  result:
    | { state: 'loading' }
    | { state: 'ready'; data: LessonNote | null }
    | { state: 'error'; message: string };
  reload: () => void;
}) {
  const note = result.state === 'ready' ? result.data : null;
  return (
    <Card aria-labelledby="admin-lesson-notes-title" className="gap-4 py-4">
      <CardHeader className="flex flex-row items-start justify-between gap-3 border-b px-4 pb-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2
            id="admin-lesson-notes-title"
            data-slot="card-title"
            className="text-base leading-none font-semibold"
          >
            Ghi chú buổi học
          </h2>
          <CardDescription className="text-xs">
            Tổng kết và điểm cần luyện từ giáo viên.
          </CardDescription>
        </div>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          <IconNotes className="size-4" />
        </span>
      </CardHeader>

      <CardContent className="flex flex-col gap-4 px-4">
        {result.state !== 'ready' ? (
          <AdminLessonCardState
            state={result}
            loadingText="Đang tải ghi chú buổi học…"
            reload={reload}
          />
        ) : !note ? (
          <p className="text-sm text-muted-foreground">Chưa có ghi chú buổi học.</p>
        ) : (
          <>
            {NOTE_SECTIONS.map(
              (section) =>
                note[section.key] && (
                  <div key={section.key} className="flex flex-col gap-1 rounded-lg bg-muted/40 p-3">
                    <span className="text-xs font-medium text-muted-foreground">
                      {section.label}
                    </span>
                    <p className="text-sm break-words whitespace-pre-wrap text-foreground">
                      {note[section.key]}
                    </p>
                  </div>
                ),
            )}

            {note.error_items.length > 0 && (
              <div className="flex flex-col gap-2">
                <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Lỗi cần sửa
                </h3>
                <ul className="flex flex-col gap-2">
                  {note.error_items.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-col gap-1.5 rounded-lg border border-border bg-muted/30 p-3"
                    >
                      <Badge variant="secondary">{errorCategoryLabels[item.category]}</Badge>
                      <p className="flex flex-wrap items-baseline gap-1.5 text-sm break-words">
                        <span className="text-muted-foreground line-through">
                          {item.learner_expression}
                        </span>
                        <span aria-hidden="true" className="text-muted-foreground">
                          →
                        </span>
                        <span className="font-medium text-foreground">
                          {item.corrected_expression}
                        </span>
                      </p>
                      {item.explanation && (
                        <p className="text-xs break-words whitespace-pre-wrap text-muted-foreground">
                          {item.explanation}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {note.takeaways.length > 0 && (
              <div className="flex flex-col gap-2">
                <h3 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Cụm từ cần ghi nhớ
                </h3>
                <ul className="flex flex-col gap-2">
                  {note.takeaways.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-col gap-1 rounded-lg border border-border bg-muted/30 p-3"
                    >
                      <p className="text-sm font-medium break-words text-foreground">
                        {item.phrase}
                      </p>
                      {item.usage_note && (
                        <p className="text-xs break-words whitespace-pre-wrap text-muted-foreground">
                          {item.usage_note}
                        </p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Cập nhật {fullDay(note.updated_at)} · {timeLabel(note.updated_at)}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}

function AdminLessonFeedbackCard({
  result,
  reload,
}: {
  result:
    | { state: 'loading' }
    | { state: 'ready'; data: LessonFeedback | null }
    | { state: 'error'; message: string };
  reload: () => void;
}) {
  const feedback = result.state === 'ready' ? result.data : null;
  const ratings = feedback
    ? [
        {
          label: 'Mức độ hài lòng',
          score: feedback.satisfaction,
          meaning: FEEDBACK_RATING_LABELS.satisfaction[feedback.satisfaction - 1],
        },
        {
          label: 'Mức độ phù hợp nội dung',
          score: feedback.content_fit,
          meaning: FEEDBACK_RATING_LABELS.content_fit[feedback.content_fit - 1],
        },
      ]
    : [];

  return (
    <Card aria-labelledby="admin-lesson-feedback-title" className="gap-4 py-4">
      <CardHeader className="flex flex-row items-start justify-between gap-3 border-b px-4 pb-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2
            id="admin-lesson-feedback-title"
            data-slot="card-title"
            className="text-base leading-none font-semibold"
          >
            Phản hồi học viên
          </h2>
          <CardDescription className="text-xs">Đánh giá của học viên sau buổi học.</CardDescription>
        </div>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-muted text-muted-foreground">
          <IconMessageDots className="size-4" />
        </span>
      </CardHeader>

      <CardContent className="flex flex-col gap-4 px-4">
        {result.state !== 'ready' ? (
          <AdminLessonCardState
            state={result}
            loadingText="Đang tải phản hồi học viên…"
            reload={reload}
          />
        ) : !feedback ? (
          <p className="text-sm text-muted-foreground">Học viên chưa gửi phản hồi.</p>
        ) : (
          <>
            <dl className="grid gap-3 sm:grid-cols-2">
              {ratings.map((item) => (
                <div key={item.label} className="flex flex-col gap-0.5 rounded-lg bg-muted/40 p-3">
                  <dt className="text-xs font-medium text-muted-foreground">{item.label}</dt>
                  <dd className="flex flex-wrap items-baseline gap-1.5">
                    <span className="text-base font-semibold tabular-nums text-foreground">
                      {item.score}/5
                    </span>
                    {item.meaning && (
                      <span className="text-xs text-muted-foreground">· {item.meaning}</span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="flex flex-col gap-1 rounded-lg bg-muted/40 p-3">
              <span className="text-xs font-medium text-muted-foreground">Nhận xét</span>
              <p className="text-sm break-words whitespace-pre-wrap text-foreground">
                {feedback.comment || 'Không có nhận xét kèm theo.'}
              </p>
            </div>

            <p className="text-xs text-muted-foreground">
              Đã gửi {fullDay(feedback.created_at)} · {timeLabel(feedback.created_at)}
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
