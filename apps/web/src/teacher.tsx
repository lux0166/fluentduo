import { useState, lazy, Suspense } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router';
import { IconChevronRight, IconClipboardText } from '@tabler/icons-react';
import { collectPages, readStudentProfile, useLoad } from './api';
import type { Assignment, Enrollment, User } from './api';
import { skillNames } from './assessment-data';
import { EnrollmentArea } from './enrollments';
import { AssignForm, AssignmentDetail } from './learning';
import { Assessments } from './assessments';
import { TeacherPlans } from './plan-workspace';
import { TeacherAvailability } from './teacher-availability';
import { TeacherLesson } from './teacher-lesson';
import { RubricDirectory } from './rubric-directory';
import { LearningProgress } from './learning-progress';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { LearningLinks } from './learning-links';
import { LearningHistory } from './learning-history';
import { StudentProfileDetails } from './student-profile';
import { AiAssignmentSuggestionPanel } from './ai-assistant';
import { TeachingSchedule } from './teacher-schedule';
import { TeachingContext } from './teaching-context';
import { TeacherToday } from './teacher-today';
import { TeacherRoster } from './teacher-roster';
import { TeacherAssignments } from './teacher-assignments';
import { TeacherLibrary } from './teacher-library';
import { TeacherGradingQueue } from './teacher-grading-queue';
import { TeacherAiJobs } from './teacher-ai-jobs';
import { TeacherLessonHistory } from './teacher-lesson-history';
import { ChatWorkspace } from './chat-workspace';
import { SupportTicketsPage } from './support-tickets';
import { TeacherPayslips } from './teacher-payslips';
import { TeacherExamsWorkspace } from './exams/teacher-exams-workspace';
import { TeacherExamGeneratorPage } from './exams/teacher-exam-generator-page';
import { TeacherEnrollmentEvaluationsPanel } from './pce/module-eval-panel';
import { TeacherStudentInsights } from './teacher-student-insights';
import { Empty, Heading, LoadState, Notice, TextLink } from './ui';

const ClassroomRoomPage = lazy(() =>
  import('./classroom-room').then((m) => ({ default: m.ClassroomRoomPage })),
);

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
            : undefined
        }
        aside={
          <Link className="button secondary" to={'/teacher/danh-gia?ho-so=' + enrollment.id}>
            Xem đánh giá năng lực
          </Link>
        }
      />
      {confirmation && <Notice>{confirmation}</Notice>}
      {enrollment.status === 'active' &&
        (enrollment.onboarding_status === 'awaiting_diagnostic' ||
          enrollment.onboarding_status === 'awaiting_plan') && (
          <Notice>
            {enrollment.onboarding_status === 'awaiting_diagnostic'
              ? 'Học viên cần hoàn tất đánh giá đầu vào trước khi kích hoạt lộ trình học tập.'
              : 'Học viên đã có đánh giá đầu vào, vui lòng thiết lập và lưu lộ trình học tập.'}{' '}
            <Link to={'/teacher/danh-gia?ho-so=' + enrollment.id}>Đi tới đánh giá năng lực</Link>
          </Notice>
        )}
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
            <TeacherEnrollmentEvaluationsPanel
              enrollmentId={enrollment.id}
              canManage={
                user.roles.includes('teacher') &&
                user.id === enrollment.mentor_id &&
                user.id !== enrollment.student_id &&
                enrollment.status !== 'closed'
              }
            />
          )}
          {!editingPlan && (
            <TeachingContext
              enrollmentId={enrollment.id}
              revision={enrollment.version}
              sections={['assessment', 'recent_lessons', 'practice']}
              title="Bản đồ tri thức, đánh giá & tự luyện AI"
            />
          )}
          {!editingPlan && <TeacherStudentInsights enrollmentId={enrollment.id} />}
          {!editingPlan && (
            <section className="panel section-gap">
              <div className="panel-heading">
                <h2>Bài tập</h2>
                {enrollment.status !== 'closed' && (
                  <button className="button primary" onClick={() => setAssign(true)}>
                    Giao bài tập
                  </button>
                )}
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

function RedirectToTeacherSchedule() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: '/teacher', search, hash }} replace />;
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
            }}
          >
            {(enrollment) => <LearningProgress enrollment={enrollment} role="teacher" />}
          </EnrollmentArea>
        }
      />
      <Route index element={<TeachingSchedule user={user} />} />
      <Route path="lich-day" element={<RedirectToTeacherSchedule />} />
      <Route path="hom-nay" element={<TeacherToday user={user} />} />
      <Route path="bai-tap" element={<TeacherAssignments user={user} />} />
      <Route path="de-thi" element={<TeacherExamsWorkspace user={user} />} />
      <Route path="de-thi/tao-de" element={<TeacherExamGeneratorPage user={user} />} />
      <Route path="bai-tap/cham-lien-tiep" element={<TeacherGradingQueue user={user} />} />
      <Route path="tac-vu-ai" element={<TeacherAiJobs user={user} />} />
      <Route path="lich-su-buoi-hoc" element={<TeacherLessonHistory user={user} />} />
      <Route path="thang-danh-gia" element={<RubricDirectory role="teacher" />} />
      <Route path="hoc-lieu" element={<TeacherLibrary user={user} />} />
      <Route path="gio-ranh" element={<TeacherAvailability teacherId={user.id} />} />
      <Route path="tin-nhan" element={<ChatWorkspace user={user} role="teacher" />} />
      <Route path="ho-tro" element={<SupportTicketsPage user={user} role="teacher" />} />
      <Route path="thu-nhap" element={<TeacherPayslips user={user} />} />
      <Route path="buoi-hoc/:id" element={<TeacherLesson user={user} />} />
      <Route
        path="lop-hoc/:id"
        element={
          <Suspense fallback={<LoadState />}>
            <ClassroomRoomPage user={user} role="teacher" />
          </Suspense>
        }
      />
      <Route
        path="danh-gia"
        element={
          <EnrollmentArea
            scope="teacher:assessments"
            heading={{
              title: 'Đánh giá năng lực',
            }}
          >
            {(enrollment) => <Assessments enrollment={enrollment} user={user} />}
          </EnrollmentArea>
        }
      />
      <Route
        path="hoc-vien"
        element={
          params.get('ho-so') ? (
            <EnrollmentArea
              scope="teacher:files"
              heading={{
                title: 'Hồ sơ học viên',
              }}
            >
              {(enrollment) => <StudentFile enrollment={enrollment} user={user} />}
            </EnrollmentArea>
          ) : (
            <TeacherRoster user={user} />
          )
        }
      />
      <Route
        path="hoc-vien/bai-tap/:id"
        element={
          <AssignmentDetail
            role="teacher"
            back={
              params.get('ho-so')
                ? '/teacher/hoc-vien?ho-so=' + encodeURIComponent(params.get('ho-so') ?? '')
                : undefined
            }
          />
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
