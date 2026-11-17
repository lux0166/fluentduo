import { useState } from 'react';
import { Link, Route, Routes, useSearchParams } from 'react-router';
import { IconChevronRight, IconClipboardText } from '@tabler/icons-react';
import { collectPages, request, useAction, useLoad } from './api';
import type { Assignment, Enrollment, Input, Lesson, Output, User } from './api';
import { midnight, shiftDay, vietnamDateTime, weekStart } from './dates';
import { EnrollmentArea } from './enrollments';
import { AssignmentDetail } from './learning';
import { Assessments } from './assessments';
import { TeacherPlans } from './plan-workspace';
import { TeacherAvailability } from './teacher-availability';
import { TeacherLesson } from './teacher-lesson';
import { LearningProgress } from './learning-progress';
import { ReassessmentReminder } from './reassessment';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { LearningLinks } from './learning-links';
import { LearningHistory } from './learning-history';
import { StudentProfileDetails } from './student-profile';
import { AiAssignmentSuggestionPanel } from './ai-assistant';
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
    const [items, profiles] = await Promise.all([
      collectPages<Lesson>(
        '/lessons',
        { from: midnight(start), to: midnight(shiftDay(start, 7)) },
        signal,
      ),
      collectPages<Enrollment>('/enrollments', {}, signal),
    ]);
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
      profileIds: new Set(profiles.map((profile) => profile.id)),
    };
  });
  return (
    <>
      <Heading
        title="Lịch dạy"
        description="Xem giờ học, mở phòng học và ghi nhận kết quả từng buổi."
        aside={
          <Link className="button secondary" to="/teacher/chat-luong">
            Chất lượng giảng dạy
          </Link>
        }
      />
      <section className="panel">
        <div className="panel-heading">
          <div>
            <h2>Buổi dạy trong tuần</h2>
            <p>Giờ Việt Nam</p>
          </div>
          <WeekControls start={start} change={setStart} />
        </div>
        <ReassessmentReminder role="teacher" />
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
              <div className="lesson-row-actions">
                <TextLink to={'/teacher/buoi-hoc/' + lesson.id}>Xem buổi học</TextLink>
                {result.data.profileIds.has(lesson.enrollment_id) && (
                  <TextLink to={'/teacher/hoc-vien?ho-so=' + lesson.enrollment_id}>
                    Xem hồ sơ
                  </TextLink>
                )}
              </div>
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
          const due = vietnamDateTime(String(fields.get('due')) + ':00');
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

function StudentFile({ enrollment, user }: { enrollment: Enrollment; user: User }) {
  const [assign, setAssign] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const { result, reload } = useLoad(enrollment.id, async (signal) => {
    const [profile, tasks] = await Promise.all([
      request<Output<'/api/v1/students/{id}'>>('/students/' + enrollment.student_id, { signal }),
      collectPages<Assignment>('/assignments', { enrollment_id: enrollment.id }, signal),
    ]);
    return { profile, tasks };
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
      <LearningLinks role="teacher" enrollment={enrollment} />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          {!editingPlan && (
            <section className="panel section-gap student-profile" aria-label="Thông tin học viên">
              <h2>Thông tin học viên</h2>
              <StudentProfileDetails profile={result.data.profile} showContact={false} />
            </section>
          )}
          <TeacherPlans
            enrollment={enrollment}
            user={user}
            profile={result.data.profile}
            onEditing={setEditingPlan}
          />
          {!editingPlan && (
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
                      <span>{assignmentDeadline(task)}</span>
                    </span>
                    <AssignmentState assignment={task} />
                    <IconChevronRight size={19} aria-hidden="true" />
                  </Link>
                ))
              ) : (
                <Empty>Chưa có bài tập cho học viên này. Chọn Giao bài tập để tạo bài mới.</Empty>
              )}
            </section>
          )}
        </>
      )}
      {!editingPlan && user.roles.includes('teacher') && user.id === enrollment.mentor_id && (
        <div className="section-gap">
          <AiAssignmentSuggestionPanel
            enrollmentId={enrollment.id}
            onCreated={() => {
              reload();
            }}
          />
        </div>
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
    </>
  );
}

export function TeacherArea({ user }: { user: User }) {
  const [params] = useSearchParams();
  return (
    <Routes>
      <Route
        path="hoc-vien/lich-su"
        element={
          <EnrollmentArea scope="teacher:history">
            {(enrollment) => <LearningHistory enrollment={enrollment} role="teacher" />}
          </EnrollmentArea>
        }
      />
      <Route
        path="hoc-vien/tien-bo"
        element={
          <EnrollmentArea scope="teacher:progress">
            {(enrollment) => <LearningProgress enrollment={enrollment} role="teacher" />}
          </EnrollmentArea>
        }
      />
      <Route index element={<TeachingSchedule />} />
      <Route path="gio-ranh" element={<TeacherAvailability user={user} />} />
      <Route path="buoi-hoc/:id" element={<TeacherLesson user={user} />} />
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
            {(enrollment) => <StudentFile enrollment={enrollment} user={user} />}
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
