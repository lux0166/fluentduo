import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { IconRefresh } from '@tabler/icons-react';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { usePageCursor } from './cursor-history';
import { calendarDate, timeLabel } from './dates';
import { Empty, Heading, LoadState, PageControls, TextLink } from './ui';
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
const timestamp = (value: string | null) =>
  value ? calendarDate(value) + ' · ' + timeLabel(value) : 'Chưa có';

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
  return (
    <div className="flex flex-col gap-5">
      <Heading
        title="Giám sát tác vụ AI"
        description="Theo dõi trạng thái xử lý, mô hình sử dụng và chi tiết lỗi của các tác vụ AI."
        aside={
          <Button type="button" variant="outline" size="sm" onClick={reload} className="gap-1.5">
            <IconRefresh className="size-4" data-icon="inline-start" />
            <span>Làm mới</span>
          </Button>
        }
      />

      <Card aria-label="Danh sách tác vụ AI" className="gap-4 py-4 shadow-none">
        <CardHeader className="flex flex-col gap-3 px-4 pb-0 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-base font-semibold">Hàng đợi tác vụ</CardTitle>
            {result.state === 'ready' && (
              <Badge variant={result.data.ai_enabled ? 'success' : 'secondary'}>
                {result.data.ai_enabled ? 'AI đang bật' : 'AI đang tắt'}
              </Badge>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="ai-monitor-task" className="text-xs text-muted-foreground">
                Loại tác vụ
              </Label>
              <select
                id="ai-monitor-task"
                value={task}
                onChange={(event) => {
                  setTask(event.target.value);
                  pages.reset();
                }}
                className="flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">Tất cả loại tác vụ</option>
                {Object.entries(taskName).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="ai-monitor-status" className="text-xs text-muted-foreground">
                Trạng thái
              </Label>
              <select
                id="ai-monitor-status"
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  pages.reset();
                }}
                className="flex h-9 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <option value="">Tất cả trạng thái</option>
                {Object.entries(statusName).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-4 px-4">
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : result.data.items.length ? (
            <div className="overflow-x-auto rounded-lg border border-border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tác vụ</TableHead>
                    <TableHead>Học viên / Khóa học</TableHead>
                    <TableHead>Mô hình</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Thời điểm tạo</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {result.data.items.map((job) => {
                    const studentLabel =
                      'student_display_name' in job && typeof job.student_display_name === 'string'
                        ? job.student_display_name
                        : undefined;
                    const courseLabel =
                      'course_title_snapshot' in job &&
                      typeof job.course_title_snapshot === 'string'
                        ? job.course_title_snapshot
                        : undefined;
                    return (
                      <TableRow key={job.id}>
                        <TableCell className="space-y-0.5">
                          <div className="font-medium">{taskName[job.task_kind]}</div>
                          {job.error_code && (
                            <div className="font-mono text-xs text-destructive">
                              {job.error_code}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-sm">
                          <div>{studentLabel ?? `Hồ sơ ${job.enrollment_id.slice(-8)}`}</div>
                          {courseLabel && (
                            <div className="text-xs text-muted-foreground">{courseLabel}</div>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {job.provider} / {job.model}
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusVariant[job.status]}>
                            {statusName[job.status]}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground whitespace-nowrap tabular-nums">
                          {timestamp(job.created_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <Button asChild variant="outline" size="sm">
                            <Link to={'/admin/tac-vu-ai/' + job.id}>Chi tiết</Link>
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          ) : (
            <Empty>Không có tác vụ khớp với bộ lọc.</Empty>
          )}
          <PageControls
            label="Trang tác vụ AI"
            previous={pages.previous}
            next={next ? () => pages.next(next) : undefined}
          />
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
    <div className="flex flex-col gap-5">
      <div>
        <TextLink to="/admin/tac-vu-ai">Về danh sách tác vụ AI</TextLink>
      </div>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          <Heading
            title={taskName[result.data.task_kind]}
            description="Xem tiến độ xử lý và thông tin lỗi của tác vụ."
            aside={
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={reload}
                className="gap-1.5"
              >
                <IconRefresh className="size-4" data-icon="inline-start" />
                <span>Làm mới</span>
              </Button>
            }
          />
          <Card aria-label="Chi tiết tác vụ AI" className="gap-4 py-4 shadow-none">
            <CardContent className="flex flex-col gap-4 px-4">
              <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1 rounded-lg border border-border bg-background/50 p-3">
                  <dt className="text-xs text-muted-foreground">Trạng thái</dt>
                  <dd>
                    <Badge variant={statusVariant[result.data.status]}>
                      {statusName[result.data.status]}
                    </Badge>
                  </dd>
                </div>
                <div className="space-y-1 rounded-lg border border-border bg-background/50 p-3">
                  <dt className="text-xs text-muted-foreground">Nhà cung cấp và mô hình</dt>
                  <dd className="font-mono text-xs">
                    {result.data.provider} / {result.data.model}
                  </dd>
                </div>
                <div className="space-y-1 rounded-lg border border-border bg-background/50 p-3">
                  <dt className="text-xs text-muted-foreground">Số lần thử</dt>
                  <dd className="font-medium tabular-nums">{result.data.attempt_count}</dd>
                </div>
                <div className="space-y-1 rounded-lg border border-border bg-background/50 p-3">
                  <dt className="text-xs text-muted-foreground">Thời điểm tạo</dt>
                  <dd className="tabular-nums">{timestamp(result.data.created_at)}</dd>
                </div>
                <div className="space-y-1 rounded-lg border border-border bg-background/50 p-3">
                  <dt className="text-xs text-muted-foreground">Bắt đầu</dt>
                  <dd className="tabular-nums">{timestamp(result.data.started_at)}</dd>
                </div>
                <div className="space-y-1 rounded-lg border border-border bg-background/50 p-3">
                  <dt className="text-xs text-muted-foreground">Kết thúc</dt>
                  <dd className="tabular-nums">{timestamp(result.data.finished_at)}</dd>
                </div>
                {result.data.error_code && (
                  <div className="space-y-1 rounded-lg border border-destructive/40 bg-destructive/5 p-3">
                    <dt className="text-xs text-muted-foreground">Mã lỗi</dt>
                    <dd className="font-mono text-xs text-destructive">{result.data.error_code}</dd>
                  </div>
                )}
                {result.data.error_message && (
                  <div className="space-y-1 rounded-lg border border-border bg-background/50 p-3 sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">Chi tiết lỗi</dt>
                    <dd className="prose text-sm">{result.data.error_message}</dd>
                  </div>
                )}
                <div className="space-y-1 rounded-lg border border-border bg-background/50 p-3 sm:col-span-2 lg:col-span-3">
                  <dt className="text-xs text-muted-foreground">Mã tác vụ</dt>
                  <dd className="font-mono text-xs break-all text-muted-foreground">
                    {result.data.id}
                  </dd>
                </div>
              </dl>
              <div>
                <Button asChild variant="outline" size="sm">
                  <Link to={'/admin/ho-so?ho-so=' + result.data.enrollment_id}>Xem hồ sơ học</Link>
                </Button>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
