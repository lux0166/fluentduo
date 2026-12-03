import { IconArrowLeft, IconExternalLink } from '@tabler/icons-react';
import { Link, NavLink, useParams, useSearchParams } from 'react-router';
import { collectPages, getSubmission, listPath, request, useLoad } from './api';
import type { Assignment, Enrollment, Output, Plan, User } from './api';
import { ActivityGoals } from './activity-goals';
import { Assessments } from './assessments';
import { skillNames } from './assessment-data';
import { assignmentDeadline } from './assignment-state';
import { usePageCursor } from './cursor-history';
import { fullDay, timeLabel } from './dates';
import { PlanContent } from './plan-content';
import { StageProgress } from './stage-progress';
import { SubmissionHistory } from './submission-history';
import { LoadState } from './ui';
import { AdminEnrollmentSection } from '@/admin/admin-enrollment-toolbar';
import { AdminSelect } from '@/admin/admin-select';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/admin/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/admin/ui/empty';
import { Label } from '@/admin/ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/admin/ui/table';
import { cn } from '@/lib/utils';

const planStatus: Record<Plan['status'], string> = {
  draft: 'Bản nháp',
  published: 'Đã công bố',
  retired: 'Phiên bản trước',
};

const planStatusVariant: Record<Plan['status'], 'warning' | 'success' | 'secondary'> = {
  draft: 'warning',
  published: 'success',
  retired: 'secondary',
};

const assignmentStateLabel: Record<Assignment['submission_state'], string> = {
  not_submitted: 'Chưa nộp',
  submitted: 'Chờ chấm',
  reviewed: 'Đã chấm',
  revision_requested: 'Cần sửa bài',
  revision_expired: 'Quá hạn sửa',
};

const assignmentStateVariant: Record<
  Assignment['submission_state'],
  'secondary' | 'info' | 'success' | 'warning' | 'danger'
> = {
  not_submitted: 'secondary',
  submitted: 'info',
  reviewed: 'success',
  revision_requested: 'warning',
  revision_expired: 'danger',
};

const ACADEMIC_TABS: ReadonlyArray<{ to: string; label: string; withEnrollment: boolean }> = [
  { to: '/admin/lo-trinh', label: 'Lộ trình', withEnrollment: true },
  { to: '/admin/danh-gia', label: 'Đánh giá', withEnrollment: true },
  { to: '/admin/bai-tap', label: 'Bài tập', withEnrollment: true },
  { to: '/admin/tien-bo', label: 'Tiến bộ', withEnrollment: true },
  { to: '/admin/lich-su', label: 'Nhật ký thay đổi', withEnrollment: true },
  { to: '/admin/thang-danh-gia', label: 'Thang đánh giá', withEnrollment: false },
];

type AssignmentPage = Output<'/api/v1/assignments'>;
type View = 'assessments' | 'plans' | 'assignments';

const title: Record<View, string> = {
  assessments: 'Đánh giá năng lực',
  plans: 'Lộ trình học',
  assignments: 'Bài tập',
};

const noopPermissions = () => undefined;

/** Resolve subnav enrollment ID, falling back to `?ho-so=` before the selector finishes loading. */
export function resolveSubnavEnrollmentId(
  resolvedId?: string | null,
  queryParam?: string | null,
): string | null {
  const direct = resolvedId?.trim();
  if (direct) return direct;
  const fromQuery = queryParam?.trim();
  return fromQuery ? fromQuery : null;
}

/** Subnav variant that preserves `?ho-so=` from the URL until the resolved enrollment arrives. */
export function AdminSectionAcademicSubnav({ enrollmentId }: { enrollmentId?: string | null }) {
  const [params] = useSearchParams();
  return (
    <AdminAcademicSubnav
      enrollmentId={resolveSubnavEnrollmentId(enrollmentId, params.get('ho-so'))}
    />
  );
}

/** Builds an Admin Academic subnav URL, preserving `?ho-so=<id>` when present. */
export function buildAcademicSubnavHref(basePath: string, enrollmentId?: string | null): string {
  const normalized = enrollmentId?.trim();
  return normalized ? `${basePath}?ho-so=${encodeURIComponent(normalized)}` : basePath;
}

/** Crisp borderless shadcn Link tab strip shared across Admin Academic pages. */
export function AdminAcademicSubnav({ enrollmentId }: { enrollmentId?: string | null }) {
  return (
    <nav
      aria-label="Điều hướng học vụ"
      className="flex min-w-0 flex-wrap items-center gap-1 border-b border-border"
    >
      {ACADEMIC_TABS.map((tab) => {
        const to = tab.withEnrollment ? buildAcademicSubnavHref(tab.to, enrollmentId) : tab.to;
        return (
          <NavLink
            key={tab.to}
            to={to}
            end
            className={({ isActive }) =>
              cn(
                'relative inline-flex min-h-9 items-center px-3 py-2 text-sm font-medium whitespace-nowrap transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                isActive
                  ? 'text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full after:bg-primary'
                  : 'text-muted-foreground hover:text-foreground',
              )
            }
          >
            {tab.label}
          </NavLink>
        );
      })}
    </nav>
  );
}

export function AdminAcademics({ view, actor }: { view: View; actor: User }) {
  const [params] = useSearchParams();
  const selectedEnrollmentId = params.get('ho-so');

  return (
    <AdminEnrollmentSection
      scope={'admin:' + view}
      heading={{ title: title[view], description: 'Chọn hồ sơ học để tra cứu.' }}
      resetParamsOnEnrollmentChange={view === 'plans' ? ['lo-trinh'] : undefined}
      beforeToolbar={(enrollment) => (
        <AdminAcademicSubnav enrollmentId={enrollment?.id ?? selectedEnrollmentId} />
      )}
    >
      {(enrollment) =>
        view === 'assessments' ? (
          <div className="flex min-w-0 flex-col gap-5">
            <Assessments enrollment={enrollment} user={actor} role="admin" hideLinks />
          </div>
        ) : view === 'plans' ? (
          <AdminPlans enrollment={enrollment} />
        ) : (
          <AdminAssignments enrollment={enrollment} />
        )
      }
    </AdminEnrollmentSection>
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
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Lộ trình học</h1>
        <p className="text-sm text-muted-foreground">
          {[enrollment.student_display_name, enrollment.course_title_snapshot]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : !rows.length ? (
        <Empty className="border border-dashed py-10 md:py-10">
          <EmptyHeader>
            <EmptyTitle className="text-base font-medium">Chưa có lộ trình</EmptyTitle>
            <EmptyDescription>Hồ sơ này chưa có lộ trình.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <>
          <Card className="py-3" aria-label="Chọn phiên bản lộ trình">
            <CardContent className="flex flex-col gap-3 px-4 sm:flex-row sm:items-end sm:justify-between">
              <div className="flex min-w-0 flex-col gap-1.5 sm:max-w-sm sm:flex-1">
                <Label
                  htmlFor="admin-plan-version"
                  className="text-xs font-medium text-muted-foreground"
                >
                  Phiên bản lộ trình
                </Label>
                <AdminSelect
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
                </AdminSelect>
              </div>
              {plan && (
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={planStatusVariant[plan.status]}>{planStatus[plan.status]}</Badge>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Phiên bản {plan.revision}
                  </span>
                </div>
              )}
            </CardContent>
          </Card>

          <div className="flex min-w-0 flex-col gap-5">
            {plan ? (
              plan.status === 'draft' ? (
                <PlanContent plan={plan} />
              ) : (
                <StageProgress key={plan.id} plan={plan} />
              )
            ) : (
              <Empty className="border border-dashed py-10 md:py-10">
                <EmptyHeader>
                  <EmptyTitle className="text-base font-medium">
                    Không tìm thấy phiên bản
                  </EmptyTitle>
                  <EmptyDescription>Phiên bản đã chọn không có trong hồ sơ này.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </div>
        </>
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
  const items = result.state === 'ready' ? result.data.items : [];

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Bài tập</h1>
        <p className="text-sm text-muted-foreground">
          {[enrollment.student_display_name, enrollment.course_title_snapshot]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>

      <Card className="gap-0 py-0" aria-label="Bài tập trong hồ sơ học">
        <CardHeader className="flex flex-col gap-1 border-b px-4 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-0.5">
            <CardTitle className="text-base font-semibold">Danh sách bài tập</CardTitle>
            <CardDescription>{enrollment.course_title_snapshot}</CardDescription>
          </div>
          {result.state === 'ready' && (
            <Badge variant="secondary" className="tabular-nums">
              {items.length} bài tập
            </Badge>
          )}
        </CardHeader>

        <CardContent className="p-0">
          {result.state !== 'ready' ? (
            <div className="p-4">
              <LoadState
                {...(result.state === 'error' && { message: result.message, retry: reload })}
              />
            </div>
          ) : items.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="px-4">Bài tập</TableHead>
                  <TableHead>Hạn nộp</TableHead>
                  <TableHead>Trạng thái</TableHead>
                  <TableHead className="px-4 text-right">Thao tác</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((task) => (
                  <TableRow key={task.id}>
                    <TableCell className="max-w-xs px-4 whitespace-normal">
                      <div className="flex flex-col gap-0.5">
                        <span className="font-medium text-foreground">{task.title}</span>
                        {task.focus_skill && (
                          <span className="text-xs text-muted-foreground">
                            {skillNames[task.focus_skill]}
                          </span>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-muted-foreground tabular-nums">
                      {assignmentDeadline(task)}
                    </TableCell>
                    <TableCell>
                      <Badge variant={assignmentStateVariant[task.submission_state]}>
                        {assignmentStateLabel[task.submission_state]}
                      </Badge>
                    </TableCell>
                    <TableCell className="px-4 text-right">
                      <Button asChild variant="outline" size="sm">
                        <Link to={'/admin/bai-tap/' + task.id + '?ho-so=' + enrollment.id}>
                          Xem bài tập
                        </Link>
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <div className="p-4">
              <Empty className="border border-dashed py-8 md:py-8">
                <EmptyHeader>
                  <EmptyTitle className="text-base font-medium">Chưa có bài tập</EmptyTitle>
                  <EmptyDescription>Hồ sơ này chưa có bài tập.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            </div>
          )}
        </CardContent>

        {(pages.previous || next) && (
          <CardFooter className="flex items-center justify-end gap-2 border-t px-4 py-3">
            <nav aria-label="Trang bài tập" className="flex items-center gap-2">
              {pages.previous && (
                <Button type="button" variant="outline" size="sm" onClick={pages.previous}>
                  Trang trước
                </Button>
              )}
              {next && (
                <Button type="button" variant="outline" size="sm" onClick={() => pages.next(next)}>
                  Trang sau
                </Button>
              )}
            </nav>
          </CardFooter>
        )}
      </Card>
    </div>
  );
}

export function AdminAssignmentDetail() {
  const id = useParams().id ?? '';
  const [params] = useSearchParams();
  const enrollmentId = params.get('ho-so');
  const backHref =
    '/admin/bai-tap' + (enrollmentId ? '?ho-so=' + encodeURIComponent(enrollmentId) : '');

  const { result, reload } = useLoad(id + ':admin', async (signal) => {
    const assignment = await request<Assignment>('/assignments/' + encodeURIComponent(id), {
      signal,
    });
    const hasSubmission = assignment.submission_state !== 'not_submitted';
    const submission = hasSubmission ? await getSubmission(id, signal) : null;
    return { assignment, submission };
  });

  if (result.state !== 'ready') {
    return (
      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex items-center">
          <Button asChild variant="outline" size="sm">
            <Link to={backHref}>
              <IconArrowLeft data-icon="inline-start" />
              Về bài tập
            </Link>
          </Button>
        </div>
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      </div>
    );
  }

  const { assignment, submission } = result.data;
  const reviewed = Boolean(submission?.reviewed_at);
  const revisionRequested = Boolean(submission?.revision_request_id);
  const pastDue = Date.parse(submission?.revision_due_at ?? assignment.due_at) <= Date.now();
  const historyRevision =
    String(submission?.version ?? 0) + ':' + (submission?.revision_request_id ?? '');

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="outline" size="sm">
          <Link to={backHref}>
            <IconArrowLeft data-icon="inline-start" />
            Về bài tập
          </Link>
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {assignment.focus_skill && (
            <Badge variant="outline">Kỹ năng: {skillNames[assignment.focus_skill]}</Badge>
          )}
          <Badge variant={assignmentStateVariant[assignment.submission_state]}>
            {assignmentStateLabel[assignment.submission_state]}
          </Badge>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">{assignment.title}</h1>
        <p className="text-sm text-muted-foreground tabular-nums">
          Hạn nộp {fullDay(assignment.due_at)} · {timeLabel(assignment.due_at)}
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <Card className="gap-3 py-4">
            <CardHeader className="flex flex-row items-center justify-between gap-3 border-b px-4 pb-3">
              <CardTitle className="text-base font-semibold">Yêu cầu bài tập</CardTitle>
              {assignment.focus_skill && (
                <Badge variant="secondary">{skillNames[assignment.focus_skill]}</Badge>
              )}
            </CardHeader>
            <CardContent className="px-4">
              <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                {assignment.instructions}
              </p>
            </CardContent>
          </Card>

          <Card className="gap-3 py-4">
            <CardHeader className="flex flex-row items-center justify-between gap-3 border-b px-4 pb-3">
              <CardTitle className="text-base font-semibold">Bài nộp</CardTitle>
              <Badge variant={assignmentStateVariant[assignment.submission_state]}>
                {assignmentStateLabel[assignment.submission_state]}
              </Badge>
            </CardHeader>
            <CardContent className="flex flex-col gap-4 px-4">
              {revisionRequested && (
                <div className="flex flex-col gap-1 rounded-lg border border-border bg-muted/40 p-3 text-sm">
                  <span className="font-medium text-foreground">
                    {pastDue ? 'Đã quá hạn sửa bài' : 'Yêu cầu sửa bài'}
                  </span>
                  {submission?.revision_instructions && (
                    <p className="whitespace-pre-wrap text-foreground">
                      {submission.revision_instructions}
                    </p>
                  )}
                  <span className="text-xs text-muted-foreground tabular-nums">
                    Hạn sửa {fullDay(submission?.revision_due_at ?? '')} ·{' '}
                    {timeLabel(submission?.revision_due_at ?? '')}
                  </span>
                </div>
              )}

              {!submission ? (
                <Empty className="border border-dashed py-8 md:py-8">
                  <EmptyHeader>
                    <EmptyTitle className="text-base font-medium">Chưa có bài nộp</EmptyTitle>
                    <EmptyDescription>Học viên chưa nộp bài.</EmptyDescription>
                  </EmptyHeader>
                </Empty>
              ) : (
                <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                  {submission.answer_text}
                </p>
              )}

              {submission?.answer_url && (
                <div data-testid="submission-answer-url-display">
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={submission.answer_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby="submission-answer-url-new-tab"
                    >
                      <IconExternalLink data-icon="inline-start" />
                      Mở liên kết bài làm
                    </a>
                  </Button>
                  <span id="submission-answer-url-new-tab" className="sr-only">
                    Mở trong tab mới
                  </span>
                </div>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card className="gap-3 py-4">
            <CardHeader className="border-b px-4 pb-3">
              <CardTitle className="text-base font-semibold">
                {reviewed
                  ? revisionRequested
                    ? 'Điểm và nhận xét trước khi sửa'
                    : 'Điểm và nhận xét'
                  : 'Kết quả chấm bài'}
              </CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 px-4">
              {reviewed && submission ? (
                <>
                  <div className="text-2xl font-semibold text-foreground tabular-nums">
                    {submission.score}/100
                  </div>
                  <p className="text-sm leading-relaxed whitespace-pre-wrap text-foreground">
                    {submission.feedback}
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  {submission ? 'Đang chờ giáo viên chấm.' : 'Chưa có bài nộp để chấm.'}
                </p>
              )}

              <dl className="flex flex-col gap-2 border-t pt-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Trạng thái</dt>
                  <dd className="font-normal text-foreground">
                    {assignmentStateLabel[assignment.submission_state]}
                  </dd>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <dt className="text-muted-foreground">Hạn xử lý</dt>
                  <dd className="font-normal text-foreground tabular-nums">
                    {assignmentDeadline(assignment)}
                  </dd>
                </div>
                {assignment.focus_skill && (
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">Kỹ năng</dt>
                    <dd className="font-normal text-foreground">
                      {skillNames[assignment.focus_skill]}
                    </dd>
                  </div>
                )}
              </dl>
            </CardContent>
          </Card>
        </div>
      </div>

      {submission && (
        <SubmissionHistory
          key={historyRevision}
          assignmentId={assignment.id}
          revision={historyRevision}
          permissions={noopPermissions}
          alwaysShow
        />
      )}

      <ActivityGoals
        kind="assignment"
        id={assignment.id}
        revision={submission?.version ?? 0}
        readOnly
      />
    </div>
  );
}
