import { useState } from 'react';
import { Link, Route, Routes, useSearchParams } from 'react-router';
import { IconChevronRight, IconClipboardText } from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Assignment, Enrollment, Input, Lesson, Output, Plan, User } from './api';
import { copy, errorCode, errorMessage } from './copy';
import { midnight, shiftDay, shortDay, weekStart } from './dates';
import { EnrollmentArea } from './enrollments';
import { AssignmentDetail, PlanContent } from './learning';
import { Assessments } from './assessments';
import {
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

function TeachingSchedule() {
  const [start, setStart] = useState(weekStart);
  const { result, reload } = useLoad(start, async (signal) => {
    const items = await collectPages<Lesson>(
      '/lessons',
      { from: midnight(start), to: midnight(shiftDay(start, 7)) },
      signal,
    );
    const ids = [...new Set(items.map((item) => item.student_id))];
    const names = await Promise.all(
      ids.map(async (id) => {
        const student = await request<Output<'/api/v1/students/{id}'>>('/students/' + id, {
          signal,
        });
        return [id, student.display_name] as const;
      }),
    );
    return {
      items: items.sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at)),
      names: new Map(names),
    };
  });
  return (
    <>
      <Heading title="Lịch dạy" description="Xem các buổi học và mở hồ sơ của từng học viên." />
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Buổi dạy trong tuần</h2>
            <p>Giờ Việt Nam</p>
          </div>
          <WeekControls start={start} change={setStart} />
        </div>
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.items.length ? (
          result.data.items.map((lesson) => (
            <LessonRow
              key={lesson.id}
              lesson={lesson}
              name={result.data.names.get(lesson.student_id) ?? 'Buổi học 1–1'}
            >
              <TextLink to={'/teacher/hoc-vien?ho-so=' + lesson.enrollment_id}>Xem hồ sơ</TextLink>
            </LessonRow>
          ))
        ) : (
          <Empty>Tuần này chưa có buổi dạy được đặt.</Empty>
        )}
      </section>
    </>
  );
}

function AssignForm({
  enrollment,
  close,
  saved,
}: {
  enrollment: Enrollment;
  close: () => void;
  saved: () => void;
}) {
  const action = useAction();
  const [dueError, setDueError] = useState('');
  return (
    <Modal title="Giao bài tập" close={close} busy={action.busy}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const due = Date.parse(String(fields.get('due')) + ':00+07:00');
          if (!Number.isFinite(due) || due <= Date.now()) {
            setDueError('Hãy chọn hạn nộp sau thời điểm hiện tại.');
            return;
          }
          const body: Input<'/api/v1/assignments'> = {
            enrollment_id: enrollment.id,
            title: String(fields.get('title')).trim(),
            instructions: String(fields.get('instructions')).trim(),
            due_at: new Date(due).toISOString(),
          };
          if (!body.title || !body.instructions) return;
          void action.run(async () => {
            await action.send('/assignments', { method: 'POST', body });
            saved();
          });
        }}
      >
        <Field id="task-title" label="Tên bài tập">
          <input id="task-title" name="title" required maxLength={250} />
        </Field>
        <Field id="task-instructions" label="Yêu cầu">
          <textarea
            id="task-instructions"
            name="instructions"
            rows={4}
            required
            maxLength={10000}
          />
        </Field>
        <Field id="task-due" label="Hạn nộp" help="Giờ Việt Nam." error={dueError}>
          <input
            id="task-due"
            name="due"
            type="datetime-local"
            required
            aria-invalid={Boolean(dueError)}
            aria-describedby={dueError ? 'task-due-error' : 'task-due-help'}
            onChange={() => setDueError('')}
          />
        </Field>
        {action.error && <Notice error>{action.error}</Notice>}
        <div className="form-actions">
          <button type="button" className="button secondary" onClick={close} disabled={action.busy}>
            Quay lại
          </button>
          <button className="button primary" disabled={action.busy}>
            {action.busy ? 'Đang giao…' : 'Giao bài tập'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function StudentFile({ enrollment }: { enrollment: Enrollment }) {
  const [assign, setAssign] = useState(false);
  const [publish, setPublish] = useState<Plan>();
  const [confirmation, setConfirmation] = useState('');
  const action = useAction();
  const { result, reload } = useLoad(enrollment.id, async (signal) => {
    const [profile, plans, tasks] = await Promise.all([
      request<Output<'/api/v1/students/{id}'>>('/students/' + enrollment.student_id, { signal }),
      request<Plan[]>('/enrollments/' + enrollment.id + '/learning-plans', { signal }),
      collectPages<Assignment>('/assignments', { enrollment_id: enrollment.id }, signal),
    ]);
    return { profile, plans, tasks };
  });
  return (
    <>
      <Heading
        title="Hồ sơ học viên"
        description={
          result.state === 'ready'
            ? result.data.profile.display_name + ' · ' + enrollment.course_title_snapshot
            : 'Xem lộ trình và bài tập của học viên.'
        }
        aside={
          <Link className="button secondary" to={'/teacher/danh-gia?ho-so=' + enrollment.id}>
            Xem đánh giá năng lực
          </Link>
        }
      />
      {confirmation && <Notice>{confirmation}</Notice>}
      {action.error && !publish && <Notice error>{action.error}</Notice>}
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          <div className="section-heading">
            <h2>Lộ trình</h2>
            {result.data.plans.find((plan) => plan.status === 'draft') && (
              <button
                className="button secondary"
                onClick={() => {
                  action.clearError();
                  setPublish(result.data.plans.find((plan) => plan.status === 'draft'));
                }}
              >
                Công bố lộ trình
              </button>
            )}
          </div>
          {result.data.plans[0] ? (
            <PlanContent plan={result.data.plans[0]} />
          ) : (
            <Empty>Chưa có lộ trình cho hồ sơ này.</Empty>
          )}
          <section className="panel section-gap">
            <div className="panel-heading">
              <h2>Bài tập</h2>
              <button className="button primary" onClick={() => setAssign(true)}>
                Giao bài tập
              </button>
            </div>
            {result.data.tasks.length ? (
              result.data.tasks.map((task) => (
                <Link
                  className="list-row task-link"
                  key={task.id}
                  to={'/teacher/hoc-vien/bai-tap/' + task.id + '?ho-so=' + enrollment.id}
                >
                  <span className="tile-icon">
                    <IconClipboardText size={23} aria-hidden="true" />
                  </span>
                  <span className="row-copy">
                    <strong>{task.title}</strong>
                    <span>Hạn nộp {shortDay(task.due_at)}</span>
                  </span>
                  <IconChevronRight size={19} aria-hidden="true" />
                </Link>
              ))
            ) : (
              <Empty>Chưa có bài tập cho học viên này. Chọn Giao bài tập để tạo bài mới.</Empty>
            )}
          </section>
        </>
      )}
      {assign && (
        <AssignForm
          enrollment={enrollment}
          close={() => setAssign(false)}
          saved={() => {
            setAssign(false);
            setConfirmation('Đã giao bài tập. Học viên có thể xem yêu cầu và hạn nộp.');
            reload();
          }}
        />
      )}
      {publish && (
        <Modal title="Công bố lộ trình" close={() => setPublish(undefined)} busy={action.busy}>
          <p>Khi công bố, học viên sẽ thấy phiên bản lộ trình này.</p>
          <p className="muted">
            {publish.goal} · Phiên bản {publish.revision}
          </p>
          {action.error && <Notice error>{action.error}</Notice>}
          <div className="form-actions">
            <button
              type="button"
              className="button secondary"
              disabled={action.busy}
              onClick={() => setPublish(undefined)}
            >
              Giữ bản nháp
            </button>
            <button
              className="button primary"
              disabled={action.busy}
              onClick={() =>
                void action.run(
                  async () => {
                    const body: Input<'/api/v1/learning-plans/{id}/publications'> = {
                      version: publish.version,
                    };
                    await action.send(
                      '/learning-plans/' + publish.id + '/publications',
                      { method: 'POST', body },
                      true,
                    );
                    setPublish(undefined);
                    setConfirmation(copy.planPublished);
                    reload();
                  },
                  (caught) => {
                    if (['VERSION_CONFLICT', 'INVALID_STATE'].includes(errorCode(caught))) {
                      setPublish(undefined);
                      reload();
                    }
                    return errorMessage(caught);
                  },
                )
              }
            >
              {action.busy ? 'Đang công bố…' : 'Công bố lộ trình'}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function TeacherArea({ user }: { user: User }) {
  const [params] = useSearchParams();
  return (
    <Routes>
      <Route index element={<TeachingSchedule />} />
      <Route
        path="danh-gia"
        element={
          <EnrollmentArea scope="teacher:assessments">
            {(enrollment) => <Assessments enrollment={enrollment} user={user} />}
          </EnrollmentArea>
        }
      />
      <Route
        path="hoc-vien"
        element={
          <EnrollmentArea scope="teacher:files">
            {(enrollment) => <StudentFile enrollment={enrollment} />}
          </EnrollmentArea>
        }
      />
      <Route
        path="hoc-vien/bai-tap/:id"
        element={
          <AssignmentDetail role="teacher" back={'/teacher/hoc-vien?' + params.toString()} />
        }
      />
      <Route
        path="*"
        element={
          <Empty action={<TextLink to="/teacher">Về trang chính</TextLink>}>
            Không tìm thấy trang này.
          </Empty>
        }
      />
    </Routes>
  );
}
