import { useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation, useSearchParams } from 'react-router';
import { IconChevronRight, IconClipboardText, IconPlus } from '@tabler/icons-react';
import { Button } from '@/components/ui/button';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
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

type StudentFileSection = 'all' | 'roadmap' | 'assignments' | 'insights' | 'profile';

const STUDENT_FILE_TABS: ReadonlyArray<{ value: StudentFileSection; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'roadmap', label: 'Lộ trình & Chặng' },
  { value: 'assignments', label: 'Bài tập' },
  { value: 'insights', label: 'Phân tích & Ngữ cảnh' },
  { value: 'profile', label: 'Thông tin' },
];

function StudentFile({ enrollment, user }: { enrollment: Enrollment; user: User }) {
  const [assign, setAssign] = useState(false);
  const [editingPlan, setEditingPlan] = useState(false);
  const [activeSection, setActiveSection] = useState<StudentFileSection>('all');
  const [confirmation, setConfirmation] = useState('');
  const { result, reload } = useLoad(enrollment.id, async (signal) => {
    const [profile, tasks] = await Promise.all([
      readStudentProfile(enrollment.student_id, signal),
      collectPages<Assignment>('/assignments', { enrollment_id: enrollment.id }, signal),
    ]);
    return { profile, tasks };
  });
  const canManageEnrollment =
    user.roles.includes('teacher') &&
    user.id === enrollment.mentor_id &&
    user.id !== enrollment.student_id &&
    enrollment.status !== 'closed';
  const showProfile = !editingPlan && (activeSection === 'all' || activeSection === 'profile');
  const showRoadmap = editingPlan || activeSection === 'all' || activeSection === 'roadmap';
  const showInsights = !editingPlan && (activeSection === 'all' || activeSection === 'insights');
  const showAssignments =
    !editingPlan && (activeSection === 'all' || activeSection === 'assignments');
  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Hồ sơ học viên"
        description={
          result.state === 'ready'
            ? result.data.profile.display_name + ' · ' + enrollment.course_title_snapshot
            : undefined
        }
        aside={
          <Button variant="outline" size="sm" asChild>
            <Link to={'/teacher/danh-gia?ho-so=' + enrollment.id}>Xem đánh giá năng lực</Link>
          </Button>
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
        <div className="flex flex-col gap-5">
          {!editingPlan && (
            <div className="border-b border-border">
              <Tabs
                value={activeSection}
                onValueChange={(value) => setActiveSection(value as StudentFileSection)}
              >
                <TabsList
                  variant="line"
                  aria-label="Khu vực hồ sơ học viên"
                  className="w-full justify-start overflow-x-auto p-0 sm:w-auto"
                >
                  {STUDENT_FILE_TABS.map((tab) => (
                    <TabsTrigger
                      key={tab.value}
                      value={tab.value}
                      className="rounded-none border-x-0 border-t-0 border-b-2 px-3 py-2 text-sm font-medium focus-visible:ring-offset-0 focus-visible:ring-inset data-[state=active]:border-x-0 data-[state=active]:border-t-0 data-[state=active]:border-b-primary"
                    >
                      <span>{tab.label}</span>
                      {tab.value === 'assignments' && (
                        <span className="text-xs font-normal text-muted-foreground tabular-nums">
                          ({result.data.tasks.length})
                        </span>
                      )}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
          )}

          {showProfile && (
            <section
              className="student-profile rounded-xl border border-border bg-card p-5"
              aria-label="Thông tin học viên"
            >
              <h2 className="mb-3 text-base font-semibold text-foreground">Thông tin học viên</h2>
              <StudentProfileDetails profile={result.data.profile} showContact={false} />
            </section>
          )}

          {showRoadmap && (
            <div className="flex flex-col gap-5">
              <TeacherPlans
                enrollment={enrollment}
                user={user}
                profile={result.data.profile}
                onEditing={setEditingPlan}
              />
              {!editingPlan && (
                <TeacherEnrollmentEvaluationsPanel
                  enrollmentId={enrollment.id}
                  canManage={canManageEnrollment}
                />
              )}
            </div>
          )}

          {showInsights && (
            <div className="flex flex-col gap-5">
              <TeachingContext
                enrollmentId={enrollment.id}
                revision={enrollment.version}
                sections={['assessment', 'recent_lessons', 'practice']}
                title="Bản đồ tri thức, đánh giá & tự luyện AI"
              />
              <TeacherStudentInsights enrollmentId={enrollment.id} />
            </div>
          )}

          {showAssignments && (
            <div className="flex flex-col gap-5">
              <section
                className="overflow-hidden rounded-xl border border-border bg-card"
                aria-label="Bài tập của học viên"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
                  <div className="flex items-center gap-2">
                    <h2 className="m-0 text-base font-semibold text-foreground">Bài tập</h2>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      ({result.data.tasks.length})
                    </span>
                  </div>
                  {enrollment.status !== 'closed' && (
                    <Button type="button" size="sm" onClick={() => setAssign(true)}>
                      <IconPlus data-icon="inline-start" aria-hidden="true" />
                      <span>Giao bài tập</span>
                    </Button>
                  )}
                </div>
                {result.data.tasks.length ? (
                  <div className="divide-y divide-border">
                    {result.data.tasks.map((task) => (
                      <Link
                        className="task-link flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-muted/35"
                        key={task.id}
                        to={'/teacher/hoc-vien/bai-tap/' + task.id + '?ho-so=' + enrollment.id}
                      >
                        <span className="tile-icon shrink-0">
                          <IconClipboardText size={20} aria-hidden="true" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <strong className="truncate text-sm font-semibold text-foreground">
                            {task.title}
                          </strong>
                          <span className="truncate text-xs text-muted-foreground">
                            {assignmentDeadline(task)}
                            {task.focus_skill ? ' · ' + skillNames[task.focus_skill] : ''}
                          </span>
                        </span>
                        <AssignmentState assignment={task} />
                        <IconChevronRight
                          size={18}
                          className="shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </Link>
                    ))}
                  </div>
                ) : (
                  <div className="p-5">
                    <Empty>
                      Chưa có bài tập cho học viên này. Chọn Giao bài tập để tạo bài mới.
                    </Empty>
                  </div>
                )}
              </section>

              {canManageEnrollment && (
                <AiAssignmentSuggestionPanel
                  enrollmentId={enrollment.id}
                  onCreated={() => {
                    reload();
                  }}
                />
              )}
            </div>
          )}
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
    </div>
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
