import { useSearchParams } from 'react-router';
import { collectPages, listPath, request, useLoad } from './api';
import type { Enrollment, Output, Plan, User } from './api';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { latestAssessment, loadAssessments } from './assessment-data';
import { Assessments } from './assessments';
import { usePageCursor } from './cursor-history';
import { EnrollmentArea } from './enrollments';
import { AssignmentDetail } from './learning';
import { LearningLinks } from './learning-links';
import { PlanContent } from './plan-content';
import { resolveRubricMetadata } from './rubric-catalog';
import { StageProgress } from './stage-progress';
import { Empty, Field, Heading, LoadState, PageControls, TextLink } from './ui';
import { Card, CardContent } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/native-select';

const planStatus: Record<Plan['status'], string> = {
  draft: 'Bản nháp',
  published: 'Đã công bố',
  retired: 'Phiên bản trước',
};
type AssignmentPage = Output<'/api/v1/assignments'>;
type View = 'assessments' | 'plans' | 'assignments';
const title: Record<View, string> = {
  assessments: 'Đánh giá năng lực',
  plans: 'Lộ trình học',
  assignments: 'Bài tập',
};

export function AdminAcademics({ view, actor }: { view: View; actor: User }) {
  return (
    <EnrollmentArea
      scope={'admin:' + view}
      heading={{ title: title[view], hint: 'Chọn hồ sơ học để tra cứu.' }}
      resetParamsOnEnrollmentChange={
        view === 'plans' ? ['lo-trinh'] : view === 'assessments' ? ['danh-gia'] : undefined
      }
    >
      {(enrollment) =>
        view === 'assessments' ? (
          <Assessments enrollment={enrollment} user={actor} role="admin" />
        ) : view === 'plans' ? (
          <AdminPlans enrollment={enrollment} />
        ) : (
          <AdminAssignments enrollment={enrollment} />
        )
      }
    </EnrollmentArea>
  );
}

function AdminPlans({ enrollment }: { enrollment: Enrollment }) {
  const [params, setParams] = useSearchParams();
  const selected = params.get('lo-trinh');
  const { result, reload } = useLoad(enrollment.id + ':admin-plans', async (signal) => {
    const [plans, assessments] = await Promise.all([
      collectPages<Plan>('/enrollments/' + enrollment.id + '/learning-plans', {}, signal),
      loadAssessments(enrollment.id, signal).catch(() => []),
    ]);
    const latestPublished = latestAssessment(
      assessments.filter((row) => row.status === 'published'),
    );
    const rubric = resolveRubricMetadata(
      latestPublished?.rubric_version ?? 'internal-v1',
      undefined,
      latestPublished?.rubric,
    );
    return { plans, rubric };
  });
  const rows = result.state === 'ready' ? result.data.plans : [];
  const rubric = result.state === 'ready' ? result.data.rubric : undefined;
  const plan = selected
    ? rows.find((row) => row.id === selected)
    : (rows.find((row) => row.status === 'published') ?? rows[0]);
  return (
    <div className="flex flex-col gap-5">
      <Heading title="Lộ trình học" description={enrollment.course_title_snapshot} />
      <LearningLinks role="admin" enrollment={enrollment} />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !rows.length ? (
        <Empty>Hồ sơ này chưa có lộ trình.</Empty>
      ) : (
        <div className="flex flex-col gap-5">
          <Card aria-label="Chọn phiên bản lộ trình">
            <CardContent className="p-4 sm:p-5">
              <div className="max-w-sm">
                <Field id="admin-plan-version" label="Phiên bản lộ trình">
                  <NativeSelect
                    id="admin-plan-version"
                    value={plan?.id ?? ''}
                    onChange={(event) => {
                      setParams({ 'ho-so': enrollment.id, 'lo-trinh': event.target.value });
                    }}
                  >
                    {!plan && (
                      <option value="" disabled>
                        Chọn phiên bản
                      </option>
                    )}
                    {rows.map((row) => (
                      <option key={row.id} value={row.id}>
                        Phiên bản {row.revision} · {planStatus[row.status]}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
              </div>
            </CardContent>
          </Card>
          {plan ? (
            plan.status === 'draft' ? (
              <PlanContent plan={plan} rubric={rubric} />
            ) : (
              <StageProgress key={plan.id} plan={plan} rubric={rubric} />
            )
          ) : (
            <Empty>Phiên bản đã chọn không có trong hồ sơ này.</Empty>
          )}
        </div>
      )}
    </div>
  );
}

function AdminAssignments({ enrollment }: { enrollment: Enrollment }) {
  const pages = usePageCursor();
  const path = listPath('/assignments', {
    enrollment_id: enrollment.id,
    limit: '25',
    cursor: pages.cursor,
  });
  const { result, reload } = useLoad(path, (signal) => request<AssignmentPage>(path, { signal }));
  const next = result.state === 'ready' ? result.data.next_cursor : null;
  return (
    <div className="flex flex-col gap-5">
      <Heading title="Bài tập" description={enrollment.course_title_snapshot} />
      <LearningLinks role="admin" enrollment={enrollment} />
      <Card aria-label="Bài tập trong hồ sơ học">
        <CardContent className="p-5 sm:p-6">
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : result.data.items.length ? (
            <div className="divide-y divide-border">
              {result.data.items.map((task) => (
                <div
                  className="flex flex-wrap items-center justify-between gap-3 py-3.5 first:pt-0 last:pb-0"
                  key={task.id}
                >
                  <div className="flex flex-col gap-0.5 min-w-0 flex-1">
                    <strong className="block text-sm font-semibold text-foreground">
                      {task.title}
                    </strong>
                    <span className="block text-xs text-muted-foreground">
                      {assignmentDeadline(task)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <AssignmentState assignment={task} />
                    <TextLink to={'/admin/bai-tap/' + task.id + '?ho-so=' + enrollment.id}>
                      Xem bài tập
                    </TextLink>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty>Hồ sơ này chưa có bài tập.</Empty>
          )}
          <PageControls
            label="Trang bài tập"
            previous={pages.previous}
            next={next ? () => pages.next(next) : undefined}
          />
        </CardContent>
      </Card>
    </div>
  );
}

export function AdminAssignmentDetail() {
  const [params] = useSearchParams();
  const enrollmentId = params.get('ho-so');
  return (
    <AssignmentDetail
      role="admin"
      back={'/admin/bai-tap' + (enrollmentId ? '?ho-so=' + encodeURIComponent(enrollmentId) : '')}
    />
  );
}
