import { useState } from 'react';
import {
  IconAlertTriangle,
  IconCheck,
  IconMail,
  IconRefresh,
  IconRotateClockwise,
} from '@tabler/icons-react';
import { listPath, request, useAction, useLoad } from '../api';
import type { Output } from '../api';
import { errorMessage } from '../copy';
import { usePageCursor } from '../cursor-history';
import { calendarDate, timeLabel } from '../dates';
import { Empty, Heading, LoadState, PageControls } from '../ui';
import { AdminSelect } from './admin-select';
import { Alert, AlertDescription } from './ui/alert';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { Card, CardContent, CardHeader, CardTitle } from './ui/card';
import { Label } from './ui/label';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

type OutboxPage = Output<'/api/v1/admin/email-outbox'>;
type OutboxItem = OutboxPage['items'][number];
export type OutboxStatus = OutboxItem['status'];

export const OUTBOX_STATUS_LABELS: Record<OutboxStatus, string> = {
  pending: 'Đang chờ',
  sending: 'Đang gửi',
  sent: 'Đã gửi',
  failed: 'Thất bại',
  dead_letter: 'Dead-letter',
};

const OUTBOX_STATUS_VARIANT: Record<
  OutboxStatus,
  'warning' | 'info' | 'success' | 'danger' | 'secondary'
> = {
  pending: 'warning',
  sending: 'info',
  sent: 'success',
  failed: 'danger',
  dead_letter: 'danger',
};

export function canRetryOutboxItem(status: OutboxStatus): boolean {
  return status === 'failed' || status === 'dead_letter';
}

export function AdminEmailOutboxPage() {
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [notice, setNotice] = useState('');
  const [retryingId, setRetryingId] = useState('');
  const pages = usePageCursor();
  const action = useAction();

  const path = listPath('/admin/email-outbox', {
    status: statusFilter || undefined,
    limit: '25',
    cursor: pages.cursor,
  });
  const { result, reload } = useLoad(path, (signal) => request<OutboxPage>(path, { signal }));
  const items = result.state === 'ready' ? result.data.items : [];
  const nextCursor = result.state === 'ready' ? result.data.next_cursor : null;

  function handleRetry(item: OutboxItem) {
    setRetryingId(item.id);
    setNotice('');
    void action.run(
      async () => {
        await request<OutboxItem>(`/admin/email-outbox/${item.id}/retry`, { method: 'POST' });
        setNotice(`Đã đưa email "${item.subject}" vào hàng đợi gửi lại.`);
        reload();
      },
      (err) => errorMessage(err),
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Heading
        title="Hàng đợi Email (Outbox)"
        description="Theo dõi trạng thái gửi email giao dịch và gửi lại các email lỗi hoặc dead-letter."
        aside={
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={action.busy || result.state === 'loading'}
            onClick={() => {
              setNotice('');
              action.clearError();
              reload();
            }}
          >
            <IconRefresh data-icon="inline-start" className="size-4" aria-hidden="true" />
            Tải lại
          </Button>
        }
      />

      {notice && (
        <Alert
          role="status"
          className="border-emerald-200/80 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
        >
          <IconCheck className="size-4" aria-hidden="true" />
          <AlertDescription className="text-current">{notice}</AlertDescription>
        </Alert>
      )}

      {action.error && (
        <Alert variant="destructive">
          <IconAlertTriangle className="size-4" aria-hidden="true" />
          <AlertDescription>{action.error}</AlertDescription>
        </Alert>
      )}

      <Card className="gap-0 overflow-hidden py-0">
        <CardHeader className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-4">
          <div className="flex items-center gap-2">
            <IconMail className="size-4 text-muted-foreground" aria-hidden="true" />
            <CardTitle className="text-base">Danh sách email gửi đi</CardTitle>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Label htmlFor="outbox-status-filter" className="text-xs text-muted-foreground">
              Trạng thái
            </Label>
            <AdminSelect
              id="outbox-status-filter"
              aria-label="Lọc trạng thái email outbox"
              className="w-auto min-w-[180px]"
              value={statusFilter}
              onChange={(event) => {
                setStatusFilter(event.target.value);
                pages.reset();
              }}
            >
              <option value="">Tất cả trạng thái</option>
              <option value="failed">Thất bại (failed)</option>
              <option value="dead_letter">Dead-letter</option>
              <option value="pending">Đang chờ (pending)</option>
              <option value="sending">Đang gửi (sending)</option>
              <option value="sent">Đã gửi (sent)</option>
            </AdminSelect>
          </div>
        </CardHeader>

        <CardContent className="p-0">
          {result.state !== 'ready' ? (
            <div className="p-5">
              <LoadState
                {...(result.state === 'error' && { message: result.message, retry: reload })}
              />
            </div>
          ) : items.length === 0 ? (
            <div className="p-6">
              <Empty>Không có bản ghi email outbox nào khớp bộ lọc.</Empty>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="px-3 pl-4">Người nhận</TableHead>
                    <TableHead className="hidden px-3 2xl:table-cell">Mẫu</TableHead>
                    <TableHead className="px-3">Tiêu đề</TableHead>
                    <TableHead className="px-3">Trạng thái</TableHead>
                    <TableHead className="hidden px-3 lg:table-cell">Lần thử</TableHead>
                    <TableHead className="hidden px-3 2xl:table-cell">Mã lỗi</TableHead>
                    <TableHead className="hidden px-3 lg:table-cell">Cập nhật</TableHead>
                    <TableHead className="px-3 pr-4 text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const retryable = canRetryOutboxItem(item.status);
                    return (
                      <TableRow key={item.id}>
                        <TableCell className="max-w-[220px] px-3 py-2.5 pl-4 whitespace-normal">
                          <div className="flex min-w-0 flex-col gap-0.5">
                            <span
                              title={item.to_email}
                              className="truncate font-mono text-xs text-foreground"
                            >
                              {item.to_email}
                            </span>
                            <span
                              title={item.template_key}
                              className="truncate font-mono text-[11px] text-muted-foreground 2xl:hidden"
                            >
                              {item.template_key}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="hidden px-3 py-2.5 font-mono text-xs 2xl:table-cell">
                          <span title={item.template_key}>{item.template_key}</span>
                        </TableCell>
                        <TableCell className="max-w-[220px] px-3 py-2.5 text-sm whitespace-normal">
                          <span title={item.subject} className="line-clamp-2">
                            {item.subject}
                          </span>
                        </TableCell>
                        <TableCell className="px-3 py-2.5 whitespace-normal">
                          <div className="flex flex-col items-start gap-1">
                            <Badge variant={OUTBOX_STATUS_VARIANT[item.status]}>
                              {OUTBOX_STATUS_LABELS[item.status]}
                            </Badge>
                            <span className="text-[11px] text-muted-foreground tabular-nums lg:hidden">
                              Thử {item.attempts}/{item.max_attempts} ·{' '}
                              {calendarDate(item.updated_at)}
                            </span>
                            {item.last_error && (
                              <span
                                title={item.last_error}
                                className="max-w-[160px] truncate font-mono text-[11px] text-destructive 2xl:hidden"
                              >
                                {item.last_error}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="hidden px-3 py-2.5 text-xs tabular-nums lg:table-cell">
                          {item.attempts}/{item.max_attempts}
                        </TableCell>
                        <TableCell className="hidden px-3 py-2.5 font-mono text-xs text-muted-foreground 2xl:table-cell">
                          {item.last_error ?? '—'}
                        </TableCell>
                        <TableCell className="hidden px-3 py-2.5 text-xs text-muted-foreground tabular-nums lg:table-cell">
                          {calendarDate(item.updated_at)} · {timeLabel(item.updated_at)}
                        </TableCell>
                        <TableCell className="px-3 py-2.5 pr-4 text-right">
                          {retryable ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={action.busy}
                              onClick={() => handleRetry(item)}
                            >
                              <IconRotateClockwise
                                data-icon="inline-start"
                                className="size-3.5"
                                aria-hidden="true"
                              />
                              {action.busy && retryingId === item.id ? 'Đang gửi…' : 'Gửi lại'}
                            </Button>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}

          {result.state === 'ready' && (pages.previous || nextCursor) && (
            <div className="border-t border-border px-4 py-3">
              <PageControls
                label="Trang hàng đợi email"
                previous={pages.previous}
                next={nextCursor ? () => pages.next(nextCursor) : undefined}
              />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
