import { useState } from 'react';
import { useParams } from 'react-router';
import {
  IconAlertCircle,
  IconBan,
  IconCircleCheck,
  IconClock,
  IconRefresh,
} from '@tabler/icons-react';
import { listPath, request, useLoad } from './api';
import type { Output } from './api';
import { usePageCursor } from './cursor-history';
import { calendarDate, timeLabel } from './dates';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import { NativeSelect } from './components/ui/native-select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './components/ui/table';
import { Empty, Field, Heading, LoadState, PageControls, TextLink } from './ui';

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
const timestamp = (value: string | null) =>
  value ? calendarDate(value) + ' · ' + timeLabel(value) : 'Chưa có';

function JobStatusBadge({ status }: { status: Job['status'] }) {
  const variant =
    status === 'succeeded'
      ? 'success'
      : status === 'failed'
        ? 'destructive'
        : status === 'queued' || status === 'running'
          ? 'info'
          : status === 'stale'
            ? 'warning'
            : 'secondary';
  const icon =
    status === 'succeeded' ? (
      <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
    ) : status === 'failed' ? (
      <IconAlertCircle size={13} stroke={2} aria-hidden="true" />
    ) : status === 'cancelled' ? (
      <IconBan size={13} stroke={2} aria-hidden="true" />
    ) : (
      <IconClock size={13} stroke={2} aria-hidden="true" />
    );
  return (
    <Badge variant={variant} icon={icon} className="pill">
      {statusName[status]}
    </Badge>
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

  return (
    <>
      <Heading
        title="Giám sát tác vụ AI"
        aside={
          <Button type="button" variant="outline" onClick={reload}>
            <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
            Làm mới
          </Button>
        }
      />
      <Card aria-label="Danh sách tác vụ AI">
        <CardContent className="flex flex-col gap-4 pt-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:max-w-xl">
            <Field id="ai-monitor-task" label="Loại tác vụ">
              <NativeSelect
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
              </NativeSelect>
            </Field>
            <Field id="ai-monitor-status" label="Trạng thái">
              <NativeSelect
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
              </NativeSelect>
            </Field>
          </div>
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: reload })}
            />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={result.data.ai_enabled ? 'success' : 'secondary'}>
                  AI {result.data.ai_enabled ? 'đang bật' : 'đang tắt'}
                </Badge>
                <Badge variant="outline" className="tabular-nums">
                  Lượt hôm nay: {result.data.used_today}/{result.data.daily_limit}
                </Badge>
              </div>
              {result.data.items.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Tác vụ</TableHead>
                      <TableHead>Mô hình</TableHead>
                      <TableHead>Thời gian</TableHead>
                      <TableHead>Trạng thái</TableHead>
                      <TableHead className="text-right">Chi tiết</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.data.items.map((job) => (
                      <TableRow key={job.id}>
                        <TableCell>
                          <div className="font-semibold text-foreground">
                            {taskName[job.task_kind]}
                          </div>
                          {job.error_code && (
                            <span className="font-mono text-xs text-status-danger-fg">
                              {job.error_code}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {job.provider} / {job.model}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                          {timestamp(job.created_at)}
                        </TableCell>
                        <TableCell>
                          <JobStatusBadge status={job.status} />
                        </TableCell>
                        <TableCell className="text-right">
                          <TextLink to={'/admin/tac-vu-ai/' + job.id}>Chi tiết</TextLink>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <Empty>Không có tác vụ khớp với bộ lọc.</Empty>
              )}
            </>
          )}
          <PageControls
            label="Trang tác vụ AI"
            previous={pages.previous}
            next={next ? () => pages.next(next) : undefined}
          />
        </CardContent>
      </Card>
    </>
  );
}

export function AdminAiJobDetail() {
  const { id } = useParams();
  const { result, reload } = useLoad('admin-ai-job:' + id, (signal) =>
    request<Job>('/ai-jobs/' + encodeURIComponent(id ?? ''), { signal }),
  );
  return (
    <>
      <div className="mb-2">
        <TextLink direction="back" to="/admin/tac-vu-ai">
          Về danh sách tác vụ AI
        </TextLink>
      </div>
      {result.state !== 'ready' ? (
        <LoadState {...(result.state === 'error' && { message: result.message, retry: reload })} />
      ) : (
        <>
          <Heading
            title={taskName[result.data.task_kind]}
            aside={
              <Button type="button" variant="outline" onClick={reload}>
                <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                Làm mới
              </Button>
            }
          />
          <Card aria-label="Chi tiết tác vụ AI">
            <CardContent className="flex flex-col gap-4 pt-5">
              <dl className="divide-y divide-border text-sm">
                <div className="grid grid-cols-1 gap-1 py-2.5 first:pt-0 sm:grid-cols-[190px_1fr]">
                  <dt className="text-muted-foreground">Trạng thái</dt>
                  <dd>
                    <JobStatusBadge status={result.data.status} />
                  </dd>
                </div>
                <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[190px_1fr]">
                  <dt className="text-muted-foreground">Nhà cung cấp và mô hình</dt>
                  <dd className="font-medium text-foreground">
                    {result.data.provider} / {result.data.model}
                  </dd>
                </div>
                <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[190px_1fr]">
                  <dt className="text-muted-foreground">Số lần thử</dt>
                  <dd className="font-medium tabular-nums">{result.data.attempt_count}</dd>
                </div>
                <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[190px_1fr]">
                  <dt className="text-muted-foreground">Thời điểm tạo</dt>
                  <dd className="tabular-nums">{timestamp(result.data.created_at)}</dd>
                </div>
                <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[190px_1fr]">
                  <dt className="text-muted-foreground">Bắt đầu</dt>
                  <dd className="tabular-nums">{timestamp(result.data.started_at)}</dd>
                </div>
                <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[190px_1fr]">
                  <dt className="text-muted-foreground">Kết thúc</dt>
                  <dd className="tabular-nums">{timestamp(result.data.finished_at)}</dd>
                </div>
                {result.data.error_code && (
                  <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[190px_1fr]">
                    <dt className="text-muted-foreground">Mã lỗi</dt>
                    <dd className="font-mono text-status-danger-fg">{result.data.error_code}</dd>
                  </div>
                )}
                {result.data.error_message && (
                  <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[190px_1fr]">
                    <dt className="text-muted-foreground">Chi tiết lỗi</dt>
                    <dd className="whitespace-pre-wrap text-foreground">
                      {result.data.error_message}
                    </dd>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-1 py-2.5 last:pb-0 sm:grid-cols-[190px_1fr]">
                  <dt className="text-muted-foreground">Mã tác vụ</dt>
                  <dd className="font-mono text-xs break-all text-muted-foreground">
                    {result.data.id}
                  </dd>
                </div>
              </dl>
              <div className="border-t border-border pt-3">
                <TextLink to={'/admin/ho-so?ho-so=' + result.data.enrollment_id}>
                  Xem hồ sơ học
                </TextLink>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </>
  );
}
