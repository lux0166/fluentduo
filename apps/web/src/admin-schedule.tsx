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
  Field,
  Heading,
  LessonRow,
  LoadState,
  Notice,
  TextLink,
  WeekControls,
  lessonStatus,
} from './ui';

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
    const controller = new AbortController();
    const { signal } = controller;
    const ids = [...new Set(lessons.map((lesson) => lesson.student_id))];
    void mapConcurrent(ids, 4, async (id) => {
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
    <>
      <Heading
        title="Lịch học trung tâm"
        description="Xem lịch dạy, đặt buổi và xử lý thay đổi cho học viên."
        aside={
          <div className="form-actions">
            <Link className="button secondary" to="/admin/gio-ranh">
              Giờ rảnh giáo viên
            </Link>
            <Link className="button primary" to="/admin/lich-hoc/dat">
              Đặt lịch cho học viên
            </Link>
          </div>
        }
      />
      <section className="panel" aria-labelledby="admin-schedule-week">
        <div className="panel-heading">
          <div>
            <h2 id="admin-schedule-week">Buổi học trong tuần</h2>
            <p>Giờ Việt Nam</p>
          </div>
          <WeekControls start={start} change={(next) => change('tuan', next)} />
        </div>
        <div className="form-grid">
          <Field id="admin-schedule-teacher" label="Giáo viên">
            <select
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
            </select>
          </Field>
          <Field id="admin-schedule-status" label="Trạng thái">
            <select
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
            </select>
          </Field>
        </div>
        {teachers.result.state === 'error' && (
          <LoadState message={teachers.result.message} retry={teachers.reload} />
        )}
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.length ? (
          result.data.map((lesson) => {
            const teacherName =
              teachers.result.state === 'ready'
                ? teachers.result.data.find((teacher) => teacher.id === lesson.teacher_id)
                    ?.display_name
                : undefined;
            const studentName =
              (names?.lessons === lessons ? names?.values.get(lesson.student_id) : undefined) ??
              'Học viên';
            return (
              <LessonRow
                key={lesson.id}
                lesson={lesson}
                name={teacherName ? studentName + ' · ' + teacherName : studentName}
              >
                <TextLink
                  to={'/admin/buoi-hoc/' + lesson.id + (params.size ? '?' + params.toString() : '')}
                >
                  Xem buổi học
                </TextLink>
              </LessonRow>
            );
          })
        ) : (
          <Empty>Chưa có buổi học khớp với bộ lọc trong tuần này.</Empty>
        )}
      </section>
    </>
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
  if (result.state !== 'ready') {
    return (
      <>
        <Heading
          title="Giờ rảnh giáo viên"
          description="Chọn giáo viên để xem và cập nhật lịch nhận buổi."
        />
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      </>
    );
  }
  const teacher = result.data.find((row) => row.id === params.get('giao-vien')) ?? result.data[0];
  if (!teacher) return <Empty>Chưa có tài khoản giáo viên.</Empty>;
  return (
    <>
      <div className="enrollment-switch">
        <Field id="availability-teacher" label="Giáo viên">
          <select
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
          </select>
        </Field>
      </div>
      <TeacherAvailability
        key={teacher.id}
        teacherId={teacher.id}
        teacherName={teacher.display_name}
        scheduleHref="/admin/lich-hoc"
        lessonDetailBase="/admin/buoi-hoc"
      />
    </>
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
  const studentId = result.state === 'ready' ? result.data.student_id : undefined;
  const profile = useLoad(studentId ?? '', (signal) =>
    studentId ? scheduleStudentName(studentId, signal) : Promise.resolve('Học viên'),
  );
  function refreshLesson() {
    void refresh.run(async () => setUpdated(await request<Lesson>('/lessons/' + id)));
  }
  if (result.state !== 'ready')
    return (
      <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
    );
  const lesson = updated && updated.version >= result.data.version ? updated : result.data;
  const studentName = profile.result.state === 'ready' ? profile.result.data : 'Học viên';
  return (
    <>
      <TextLink to={'/admin/lich-hoc' + (params.size ? '?' + params.toString() : '')}>
        Về lịch học
      </TextLink>
      <Heading
        title="Chi tiết buổi học"
        description={studentName + ' · ' + fullDay(lesson.starts_at)}
      />
      {message && <Notice>{message}</Notice>}
      {refresh.error && <LoadState message={refresh.error} retry={refreshLesson} />}
      <section className="panel" aria-labelledby="admin-lesson-time">
        <div className="panel-heading">
          <div>
            <h2 id="admin-lesson-time">{timeRange(lesson.starts_at, lesson.ends_at)}</h2>
            <p>Giờ Việt Nam</p>
          </div>
          <span className="pill">{lessonStatus[lesson.status]}</span>
        </div>
        <div className="form-actions">
          <TextLink to={'/admin/ho-so?ho-so=' + lesson.enrollment_id}>Xem hồ sơ học</TextLink>
          {(() => {
            const meetingLink =
              lesson.status === 'scheduled' ? safeHttpsUrl(lesson.meeting_url) : null;
            return (
              meetingLink && (
                <>
                  <a
                    className="button secondary"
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
          {lesson.actions?.can_edit_meeting && (
            <button
              className="button secondary"
              disabled={refresh.busy || Boolean(refresh.error)}
              onClick={() => {
                setMessage('');
                setMeeting(true);
              }}
            >
              {lesson.meeting_url ? 'Sửa liên kết học' : 'Thêm liên kết học'}
            </button>
          )}
        </div>
      </section>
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
    </>
  );
}
