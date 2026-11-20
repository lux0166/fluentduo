import { useState } from 'react';
import { Link, Route, Routes, useSearchParams } from 'react-router';
import { IconChevronRight, IconClipboardText } from '@tabler/icons-react';
import { collectPages, mapConcurrent, readStudentProfile, useLoad } from './api';
import type { Assignment, Enrollment, Lesson, User } from './api';
import { skillNames } from './assessment-data';
import { midnight, shiftDay, weekStart } from './dates';
import { EnrollmentArea } from './enrollments';
import { AssignForm, AssignmentDetail } from './learning';
import { Assessments } from './assessments';
import { TeacherPlans } from './plan-workspace';
import { TeacherAvailability } from './teacher-availability';
import { TeacherLesson } from './teacher-lesson';
import { RubricDirectory } from './rubric-directory';
import { LearningProgress } from './learning-progress';
import { ReassessmentReminder } from './reassessment';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { LearningLinks } from './learning-links';
import { LearningHistory } from './learning-history';
import { StudentProfileDetails } from './student-profile';
import { AiAssignmentSuggestionPanel } from './ai-assistant';
import { Empty, Heading, LessonRow, LoadState, Notice, TextLink, WeekControls } from './ui';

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
    const names = await mapConcurrent(ids, 4, async (id) => {
      const student = await readStudentProfile(id, signal);
      return [id, student.display_name] as const;
    });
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

function StudentFile({ enrollment, user }: { enrollment: Enrollment; user: User }) {
  const [assign, setAssign] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [confirmation, setConfirmation] = useState('');
  const { result, reload } = useLoad(enrollment.id, async (signal) => {
    const [profile, tasks] = await Promise.all([
      readStudentProfile(enrollment.student_id, signal),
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
                      <span>
                        {assignmentDeadline(task)}
                        {task.focus_skill ? ' · ' + skillNames[task.focus_skill] : ''}
                      </span>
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
      {!editingPlan &&
        user.roles.includes('teacher') &&
        user.id === enrollment.mentor_id &&
        user.id !== enrollment.student_id &&
        enrollment.status !== 'closed' && (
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
          enrollmentId={enrollment.id}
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
          <EnrollmentArea
            scope="teacher:history"
            heading={{
              title: 'Nhật ký thay đổi',
              description: 'Theo dõi lịch sử lộ trình, đánh giá và bài tập.',
            }}
          >
            {(enrollment) => <LearningHistory enrollment={enrollment} role="teacher" />}
          </EnrollmentArea>
        }
      />
      <Route
        path="hoc-vien/tien-bo"
        element={
          <EnrollmentArea
            scope="teacher:progress"
            heading={{
              title: 'Tiến bộ học tập',
              description: 'Theo dõi kết quả đánh giá và thay đổi qua từng giai đoạn.',
            }}
          >
            {(enrollment) => <LearningProgress enrollment={enrollment} role="teacher" />}
          </EnrollmentArea>
        }
      />
      <Route index element={<TeachingSchedule />} />
      <Route path="gio-ranh" element={<TeacherAvailability teacherId={user.id} />} />
      <Route path="thang-danh-gia" element={<RubricDirectory role="teacher" />} />
      <Route path="buoi-hoc/:id" element={<TeacherLesson user={user} />} />
      <Route
        path="danh-gia"
        element={
          <EnrollmentArea
            scope="teacher:assessments"
            heading={{
              title: 'Đánh giá năng lực',
              description: 'Ghi nhận điểm kỹ năng, nhận xét và công bố kết quả cho học viên.',
            }}
          >
            {(enrollment) => <Assessments enrollment={enrollment} user={user} />}
          </EnrollmentArea>
        }
      />
      <Route
        path="hoc-vien"
        element={
          <EnrollmentArea
            scope="teacher:files"
            heading={{
              title: 'Hồ sơ học viên',
              description: 'Xem lộ trình và bài tập của học viên.',
            }}
          >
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
