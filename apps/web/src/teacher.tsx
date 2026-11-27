import { lazy, Suspense, useState } from 'react';
import { Link, Route, Routes, useSearchParams } from 'react-router';
import {
  IconChartBar,
  IconChevronRight,
  IconClipboardText,
  IconPlus,
  IconStar,
} from '@tabler/icons-react';
import { collectPages, mapConcurrent, readStudentProfile, useLoad } from './api';
import type { Assignment, Enrollment, Lesson, User } from './api';
import { skillNames } from './assessment-data';
import { midnight, shiftDay, weekStart } from './dates';
import { EnrollmentArea } from './enrollments';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { LearningLinks } from './learning-links';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { Empty, Heading, LessonRow, LoadState, Notice, TextLink, WeekControls } from './ui';

const AssignForm = lazy(() => import('./learning').then((m) => ({ default: m.AssignForm })));
const AssignmentDetail = lazy(() =>
  import('./learning').then((m) => ({ default: m.AssignmentDetail })),
);
const Assessments = lazy(() => import('./assessments').then((m) => ({ default: m.Assessments })));
const TeacherPlans = lazy(() =>
  import('./plan-workspace').then((m) => ({ default: m.TeacherPlans })),
);
const TeacherAvailability = lazy(() =>
  import('./teacher-availability').then((m) => ({ default: m.TeacherAvailability })),
);
const TeacherLesson = lazy(() =>
  import('./teacher-lesson').then((m) => ({ default: m.TeacherLesson })),
);
const RubricDirectory = lazy(() =>
  import('./rubric-directory').then((m) => ({ default: m.RubricDirectory })),
);
const LearningProgress = lazy(() =>
  import('./learning-progress').then((m) => ({ default: m.LearningProgress })),
);
const ReassessmentReminder = lazy(() =>
  import('./reassessment-reminder').then((m) => ({ default: m.ReassessmentReminder })),
);
const LearningHistory = lazy(() =>
  import('./learning-history').then((m) => ({ default: m.LearningHistory })),
);
const StudentProfileDetails = lazy(() =>
  import('./student-profile').then((m) => ({ default: m.StudentProfileDetails })),
);
const AiAssignmentSuggestionPanel = lazy(() =>
  import('./ai-assistant').then((m) => ({ default: m.AiAssignmentSuggestionPanel })),
);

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
    <div className="flex flex-col gap-5">
      <Heading
        title="Lịch dạy"
        aside={
          <Button variant="outline" asChild>
            <Link to="/teacher/chat-luong">
              <IconStar data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              Chất lượng giảng dạy
            </Link>
          </Button>
        }
      />
      <ReassessmentReminder role="teacher" />
      <Card>
        <CardHeader className="items-center">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle>Buổi dạy trong tuần</CardTitle>
            <Badge variant="outline">Giờ Việt Nam</Badge>
          </div>
          <CardAction>
            <WeekControls start={start} change={setStart} />
          </CardAction>
        </CardHeader>
        <CardContent>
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
                <div className="lesson-row-actions flex flex-wrap items-center gap-2">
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
        </CardContent>
      </Card>
    </div>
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
            : undefined
        }
        aside={
          <Button variant="outline" asChild>
            <Link to={'/teacher/danh-gia?ho-so=' + enrollment.id}>
              <IconChartBar data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              Xem đánh giá năng lực
            </Link>
          </Button>
        }
      />
      {confirmation && <Notice>{confirmation}</Notice>}
      <LearningLinks role="teacher" enrollment={enrollment} />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <div className="flex flex-col gap-5">
          {!editingPlan && (
            <Card className="student-profile" aria-label="Thông tin học viên">
              <CardHeader>
                <CardTitle>Thông tin học viên</CardTitle>
              </CardHeader>
              <CardContent>
                <StudentProfileDetails profile={result.data.profile} showContact={false} />
              </CardContent>
            </Card>
          )}
          <TeacherPlans
            enrollment={enrollment}
            user={user}
            profile={result.data.profile}
            onEditing={setEditingPlan}
          />
          {!editingPlan && (
            <Card>
              <CardHeader className="items-center">
                <div className="flex items-center gap-2">
                  <CardTitle>Bài tập</CardTitle>
                  {result.data.tasks.length > 0 && (
                    <Badge variant="secondary">{result.data.tasks.length}</Badge>
                  )}
                </div>
                <CardAction>
                  <Button type="button" onClick={() => setAssign(true)}>
                    <IconPlus data-icon="inline-start" stroke={2} aria-hidden="true" />
                    Giao bài tập
                  </Button>
                </CardAction>
              </CardHeader>
              <CardContent>
                {result.data.tasks.length ? (
                  <div className="divide-y divide-border">
                    {result.data.tasks.map((task) => (
                      <Link
                        className="task-link flex items-center gap-3 rounded-lg px-2 py-3.5 transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                        key={task.id}
                        to={'/teacher/hoc-vien/bai-tap/' + task.id + '?ho-so=' + enrollment.id}
                      >
                        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground">
                          <IconClipboardText size={19} stroke={1.75} aria-hidden="true" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <strong className="block truncate text-sm font-semibold text-foreground">
                            {task.title}
                          </strong>
                          <span className="block text-xs text-muted-foreground">
                            {assignmentDeadline(task)}
                            {task.focus_skill ? ' · ' + skillNames[task.focus_skill] : ''}
                          </span>
                        </span>
                        <AssignmentState assignment={task} />
                        <IconChevronRight
                          size={17}
                          stroke={1.75}
                          className="shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      </Link>
                    ))}
                  </div>
                ) : (
                  <Empty>Chưa có bài tập cho học viên này. Chọn Giao bài tập để tạo bài mới.</Empty>
                )}
              </CardContent>
            </Card>
          )}
        </div>
      )}
      {!editingPlan &&
        user.roles.includes('teacher') &&
        user.id === enrollment.mentor_id &&
        user.id !== enrollment.student_id &&
        enrollment.status !== 'closed' && (
          <div className="mt-5">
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
    <Suspense fallback={<LoadState />}>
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
              resetParamsOnEnrollmentChange={['tu', 'den', 'nhom', 'sau', 'loai', 'noi-dung']}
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
        <Route path="thang-danh-gia" element={<RubricDirectory role="teacher" />} />
        <Route path="gio-ranh" element={<TeacherAvailability teacherId={user.id} />} />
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
              resetParamsOnEnrollmentChange={['danh-gia']}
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
              resetParamsOnEnrollmentChange={['lo-trinh']}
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
    </Suspense>
  );
}
