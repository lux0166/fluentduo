import { useState } from 'react';
import { Link, NavLink, useParams } from 'react-router';
import {
  IconActivity,
  IconAlertTriangle,
  IconCpu,
  IconListDetails,
  IconRefresh,
  IconSparkles,
} from '@tabler/icons-react';
import { cn } from '@/lib/utils';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { usePageCursor } from './cursor-history';
import { calendarDate, timeLabel } from './dates';
import { Empty, Heading, LoadState, PageControls, TextLink } from './ui';
import { hasAdminPermission, useAdminUser } from '@/admin/admin-permissions';
import { AdminSelect } from '@/admin/admin-select';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

type Jobs = Output<'/api/v1/ai-jobs'>;
type Job = Output<'/api/v1/ai-jobs/{id}'>;

const taskName: Record<Job['task_kind'], string> = {
  assignment_suggestion: 'Gợi ý bài tập',
  plan_adaptation_suggestion: 'Gợi ý điều chỉnh lộ trình',
  writing_review: 'Gợi ý chấm bài viết',
};

const statusName: Record<Job['status'], string> = {
  queued: 'Đang chờ',
  running: 'Đang xử lý',
  succeeded: 'Hoàn tất',
  failed: 'Thất bại',
  stale: 'Dữ liệu đã thay đổi',
  cancelled: 'Đã hủy',
};

const statusVariant: Record<
  Job['status'],
  'success' | 'warning' | 'info' | 'danger' | 'secondary' | 'outline'
> = {
  queued: 'warning',
  running: 'info',
  succeeded: 'success',
  failed: 'danger',
  stale: 'outline',
  cancelled: 'secondary',
};

const executionModeName: Record<Jobs['execution_mode'], string> = {
  live: 'Trực tiếp',
  fixture: 'Mô phỏng kiểm thử',
  disabled: 'Đang tắt',
};

const timestamp = (value: string | null) =>
  value ? calendarDate(value) + ' · ' + timeLabel(value) : 'Chưa có';

const AI_SUBNAV_TABS: ReadonlyArray<{ to: string; label: string; end?: boolean }> = [
  { to: '/admin/tac-vu-ai', label: 'Hàng đợi tác vụ', end: true },
  { to: '/admin/tac-vu-ai/cau-hinh', label: 'Cấu hình AI' },
];

/** Crisp borderless underline tab strip shared across Admin AI pages. */
export function AdminAiSubnav() {
  const adminUser = useAdminUser();
  const canManageAiSettings =
    adminUser === undefined || hasAdminPermission(adminUser, 'ai.settings.manage');
  const tabs = canManageAiSettings
    ? AI_SUBNAV_TABS
    : AI_SUBNAV_TABS.filter((tab) => tab.to !== '/admin/tac-vu-ai/cau-hinh');

  return (
    <nav
      aria-label="Điều hướng tác vụ AI"
      className="flex min-w-0 flex-wrap items-center gap-1 border-b border-border"
    >
      {tabs.map((tab) => (
        <NavLink
          key={tab.to}
          to={tab.to}
          end={tab.end ?? false}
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
      ))}
    </nav>
  );
}

export function AdminAiJobs() {
  const [status, setStatus] = useState('');
  const [task, setTask] = useState('');
  const pages = usePageCursor();
  const path = listPath('/ai-jobs', {
    status: status || undefined,
    task_kind: task || undefined,
    limit: '25',
    cursor: pages.cursor,
  });
  const { result, reload } = useLoad(path, (signal) => request<Jobs>(path, { signal }));
  const next = result.state === 'ready' ? result.data.next_cursor : null;
  const failedCount =
    result.state === 'ready'
      ? result.data.items.filter((item) => item.status === 'failed').length
      : 0;
  const activeCount =
    result.state === 'ready'
      ? result.data.items.filter((item) => item.status === 'queued' || item.status === 'running')
          .length
      : 0;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Heading
        title="Giám sát tác vụ AI"
        description="Theo dõi hàng đợi, mô hình và kết quả AI."
        aside={
          <Button type="button" variant="outline" size="sm" onClick={reload}>
            <IconRefresh data-icon="inline-start" />
            <span>Làm mới</span>
          </Button>
        }
      />

      <AdminAiSubnav />

      {result.state === 'ready' && (
        <section
          aria-label="Tổng quan tác vụ AI"
          className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
        >
          <Card className="gap-2.5 py-4">
            <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
              <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Trạng thái AI
              </CardTitle>
              <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <IconSparkles className="size-4" />
              </span>
            </CardHeader>
            <CardContent className="flex flex-col gap-1 px-4">
              <div className="text-xl font-semibold text-foreground">
                {result.data.ai_enabled ? 'Đang bật' : 'Đang tắt'}
              </div>
              <p className="text-xs text-muted-foreground">
                {executionModeName[result.data.execution_mode]}
              </p>
            </CardContent>
          </Card>

          <Card className="gap-2.5 py-4">
            <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
              <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Mô hình mặc định
              </CardTitle>
              <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <IconCpu className="size-4" />
              </span>
            </CardHeader>
            <CardContent className="flex flex-col gap-1 px-4">
              <div className="truncate font-mono text-sm font-semibold text-foreground">
                {result.data.model}
              </div>
              <p className="truncate font-mono text-xs text-muted-foreground">
                {result.data.provider}
              </p>
            </CardContent>
          </Card>

          <Card className="gap-2.5 py-4">
            <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
              <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Lượt dùng hôm nay
              </CardTitle>
              <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <IconActivity className="size-4" />
              </span>
            </CardHeader>
            <CardContent className="flex flex-col gap-1 px-4">
              <div className="text-xl font-semibold text-foreground tabular-nums">
                {result.data.used_today} / {result.data.daily_limit}
              </div>
              <p className="text-xs text-muted-foreground">Giới hạn trong ngày</p>
            </CardContent>
          </Card>

          <Card className="gap-2.5 py-4">
            <CardHeader className="flex flex-row items-center justify-between gap-2 px-4 pb-0">
              <CardTitle className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Trang hiện tại
              </CardTitle>
              <span className="flex size-7 items-center justify-center rounded-md bg-muted text-muted-foreground">
                <IconListDetails className="size-4" />
              </span>
            </CardHeader>
            <CardContent className="flex flex-col gap-1 px-4">
              <div className="text-xl font-semibold text-foreground tabular-nums">
                {result.data.items.length}
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                {activeCount} đang chạy · {failedCount} thất bại
              </p>
            </CardContent>
          </Card>
        </section>
      )}

      <Card aria-label="Danh sách tác vụ AI" className="gap-0 overflow-hidden py-0">
        <CardHeader className="flex flex-col gap-3 border-b px-4 py-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <CardTitle className="text-base font-semibold">Hàng đợi tác vụ</CardTitle>
            {result.state === 'ready' && (
              <Badge variant={result.data.ai_enabled ? 'success' : 'secondary'}>
                {result.data.ai_enabled ? 'AI đang bật' : 'AI đang tắt'}
              </Badge>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="ai-monitor-task" className="text-xs text-muted-foreground">
                Loại tác vụ
              </Label>
              <AdminSelect
                id="ai-monitor-task"
                value={task}
                onChange={(event) => {
                  setTask(event.target.value);
                  pages.reset();
                }}
              >
                <option value="">Tất cả loại tác vụ</option>
                {Object.entries(taskName).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </AdminSelect>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <Label htmlFor="ai-monitor-status" className="text-xs text-muted-foreground">
                Trạng thái
              </Label>
              <AdminSelect
                id="ai-monitor-status"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  pages.reset();
                }}
              >
                <option value="">Tất cả trạng thái</option>
                {Object.entries(statusName).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </AdminSelect>
            </div>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {result.state !== 'ready' ? (
            <div className="p-6">
              <LoadState
                {...(result.state === 'error' && { message: result.message, retry: reload })}
              />
            </div>
          ) : result.data.items.length ? (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="px-4">Tác vụ</TableHead>
                  <TableHead className="px-4">Đối tượng</TableHead>
                  <TableHead className="px-4">Trạng thái</TableHead>
                  <TableHead className="px-4">Thời gian</TableHead>
                  <TableHead className="px-4 text-right">Xem chi tiết</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {result.data.items.map((job) => {
                  const studentLabel =
                    'student_display_name' in job && typeof job.student_display_name === 'string'
                      ? job.student_display_name
                      : undefined;
                  const courseLabel =
                    'course_title_snapshot' in job && typeof job.course_title_snapshot === 'string'
                      ? job.course_title_snapshot
                      : undefined;
                  return (
                    <TableRow key={job.id}>
                      <TableCell className="px-4">
                        <div className="flex flex-col gap-0.5">
                          <span className="font-medium text-foreground">
                            {taskName[job.task_kind]}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">
                            {job.provider} / {job.model}
                          </span>
                          {job.error_code && (
                            <span className="font-mono text-xs text-destructive">
                              {job.error_code}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="px-4 text-sm">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-foreground">
                            {studentLabel ?? `Hồ sơ ${job.enrollment_id.slice(-8)}`}
                          </span>
                          {courseLabel && (
                            <span className="text-xs text-muted-foreground">{courseLabel}</span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="px-4">
                        <Badge variant={statusVariant[job.status]}>{statusName[job.status]}</Badge>
                      </TableCell>
                      <TableCell className="px-4 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                        {timestamp(job.created_at)}
                      </TableCell>
                      <TableCell className="px-4 text-right">
                        <Button asChild variant="outline" size="sm">
                          <Link to={'/admin/tac-vu-ai/' + job.id}>Xem chi tiết</Link>
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          ) : (
            <div className="p-6">
              <Empty>Không có tác vụ khớp với bộ lọc.</Empty>
            </div>
          )}

          {(pages.previous || next) && (
            <div className="border-t border-border px-4 py-3">
              <PageControls
                label="Trang tác vụ AI"
                previous={pages.previous}
                next={next ? () => pages.next(next) : undefined}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export function AdminAiJobDetail() {
  const { id } = useParams();
  const { result, reload } = useLoad('admin-ai-job:' + id, (signal) =>
    request<Job>('/ai-jobs/' + (id ?? ''), { signal }),
  );

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div>
        <TextLink to="/admin/tac-vu-ai" direction="back">
          Về danh sách tác vụ AI
        </TextLink>
      </div>

      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          <Heading
            title={taskName[result.data.task_kind]}
            description="Chi tiết thực thi và dữ liệu đầu vào, đầu ra."
            aside={
              <div className="flex flex-wrap items-center gap-2">
                <Button asChild variant="outline" size="sm">
                  <Link to={'/admin/ho-so?ho-so=' + result.data.enrollment_id}>Xem hồ sơ học</Link>
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={reload}>
                  <IconRefresh data-icon="inline-start" />
                  <span>Kiểm tra lại</span>
                </Button>
              </div>
            }
          />

          {result.data.error_code && (
            <Alert variant="destructive">
              <IconAlertTriangle className="size-4" />
              <AlertTitle className="font-mono text-xs">{result.data.error_code}</AlertTitle>
              {result.data.error_message && (
                <AlertDescription>{result.data.error_message}</AlertDescription>
              )}
            </Alert>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Card aria-label="Thông số thực thi" className="gap-3 py-4">
              <CardHeader className="border-b px-4 pb-3">
                <CardTitle className="text-base font-semibold">Thông số thực thi</CardTitle>
              </CardHeader>
              <CardContent className="px-4">
                <dl className="divide-y divide-border text-sm">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">Trạng thái</dt>
                    <dd>
                      <Badge variant={statusVariant[result.data.status]}>
                        {statusName[result.data.status]}
                      </Badge>
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">Mô hình</dt>
                    <dd className="font-mono text-xs text-foreground">
                      {result.data.provider} / {result.data.model}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">Số lần thử</dt>
                    <dd className="font-medium text-foreground tabular-nums">
                      {result.data.attempt_count}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">Mã tác vụ</dt>
                    <dd className="font-mono text-xs break-all text-muted-foreground">
                      {result.data.id}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>

            <Card aria-label="Mốc thời gian và đối tượng" className="gap-3 py-4">
              <CardHeader className="border-b px-4 pb-3">
                <CardTitle className="text-base font-semibold">Thời gian &amp; Đối tượng</CardTitle>
              </CardHeader>
              <CardContent className="px-4">
                <dl className="divide-y divide-border text-sm">
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">Tạo lúc</dt>
                    <dd className="text-foreground tabular-nums">
                      {timestamp(result.data.created_at)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">Bắt đầu</dt>
                    <dd className="text-foreground tabular-nums">
                      {timestamp(result.data.started_at)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">Kết thúc</dt>
                    <dd className="text-foreground tabular-nums">
                      {timestamp(result.data.finished_at)}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 py-2.5">
                    <dt className="text-xs font-medium text-muted-foreground">Hồ sơ học</dt>
                    <dd className="min-w-0 text-right font-mono text-xs break-all text-muted-foreground">
                      {result.data.student_display_name ?? result.data.enrollment_id}
                    </dd>
                  </div>
                </dl>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card aria-label="Dữ liệu đầu vào" className="gap-3 py-4">
              <CardHeader className="border-b px-4 pb-3">
                <CardTitle className="text-base font-semibold">Dữ liệu đầu vào</CardTitle>
              </CardHeader>
              <CardContent className="px-4">
                <pre className="max-h-96 overflow-auto rounded-lg bg-muted/50 p-3 font-mono text-xs leading-relaxed text-foreground">
                  {JSON.stringify(result.data.input_payload, null, 2)}
                </pre>
              </CardContent>
            </Card>

            <Card aria-label="Dữ liệu đầu ra" className="gap-3 py-4">
              <CardHeader className="border-b px-4 pb-3">
                <CardTitle className="text-base font-semibold">Dữ liệu đầu ra</CardTitle>
              </CardHeader>
              <CardContent className="px-4">
                {result.data.output_payload ? (
                  <pre className="max-h-96 overflow-auto rounded-lg bg-muted/50 p-3 font-mono text-xs leading-relaxed text-foreground">
                    {JSON.stringify(result.data.output_payload, null, 2)}
                  </pre>
                ) : (
                  <p className="text-sm text-muted-foreground">Chưa có dữ liệu đầu ra.</p>
                )}
              </CardContent>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
