import { useSearchParams } from 'react-router';
import { collectPages, listPath, request, useLoad } from './api';
import type { Enrollment, Output, Plan } from './api';
import { AssignmentState, assignmentDeadline } from './assignment-state';
import { Assessments } from './assessments';
import type { User } from './api';
import { usePageCursor } from './cursor-history';
import { EnrollmentArea } from './enrollments';
import { AssignmentDetail } from './learning';
import { LearningLinks } from './learning-links';
import { PlanContent } from './plan-content';
import { StageProgress } from './stage-progress';
import { Empty, Field, Heading, LoadState, PageControls, TextLink } from './ui';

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
      heading={{ title: title[view], description: 'Chọn hồ sơ học để tra cứu.' }}
      resetParamsOnEnrollmentChange={view === 'plans' ? ['lo-trinh'] : undefined}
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
  const { result, reload } = useLoad(enrollment.id + ':admin-plans', (signal) =>
    collectPages<Plan>('/enrollments/' + enrollment.id + '/learning-plans', {}, signal),
  );
  const rows = result.state === 'ready' ? result.data : [];
  const plan = selected
    ? rows.find((row) => row.id === selected)
    : (rows.find((row) => row.status === 'published') ?? rows[0]);
  return (
    <>
      <Heading title="Lộ trình học" description={enrollment.course_title_snapshot} />
      <LearningLinks role="admin" enrollment={enrollment} />
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !rows.length ? (
        <Empty>Hồ sơ này chưa có lộ trình.</Empty>
      ) : (
        <>
          <section className="panel" aria-label="Chọn phiên bản lộ trình">
            <Field id="admin-plan-version" label="Phiên bản lộ trình">
              <select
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
              </select>
            </Field>
          </section>
          <div className="section-gap">
            {plan ? (
              plan.status === 'draft' ? (
                <PlanContent plan={plan} />
              ) : (
                <StageProgress key={plan.id} plan={plan} />
              )
            ) : (
              <Empty>Phiên bản đã chọn không có trong hồ sơ này.</Empty>
            )}
          </div>
        </>
      )}
    </>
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
    <>
      <Heading title="Bài tập" description={enrollment.course_title_snapshot} />
      <LearningLinks role="admin" enrollment={enrollment} />
      <section className="panel" aria-label="Bài tập trong hồ sơ học">
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : result.data.items.length ? (
          result.data.items.map((task) => (
            <div className="list-row payment-row" key={task.id}>
              <div className="row-copy">
                <strong>{task.title}</strong>
                <span>{assignmentDeadline(task)}</span>
              </div>
              <AssignmentState assignment={task} />
              <TextLink to={'/admin/bai-tap/' + task.id + '?ho-so=' + enrollment.id}>
                Xem bài tập
              </TextLink>
            </div>
          ))
        ) : (
          <Empty>Hồ sơ này chưa có bài tập.</Empty>
        )}
        <PageControls
          label="Trang bài tập"
          previous={pages.previous}
          next={next ? () => pages.next(next) : undefined}
        />
      </section>
    </>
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
