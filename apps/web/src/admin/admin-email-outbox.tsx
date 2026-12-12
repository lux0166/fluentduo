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
import { AdminSystemSubnav } from './admin-subnav';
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

export function resolveOutboxStatusDisplay(
  item: Pick<OutboxItem, 'status' | 'provider_message_id'>,
): {
  label: string;
  variant: 'warning' | 'info' | 'success' | 'danger' | 'secondary';
  title?: string;
} {
  if (item.status === 'sent' && item.provider_message_id?.startsWith('skipped:')) {
    return {
      label: item.provider_message_id === 'skipped:undeliverable' ? 'Bỏ qua (miền test)' : 'Bỏ qua',
      variant: 'secondary',
      title: item.provider_message_id,
    };
  }
  return {
    label: OUTBOX_STATUS_LABELS[item.status],
    variant: OUTBOX_STATUS_VARIANT[item.status],
  };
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
      <AdminSystemSubnav active="email-outbox" />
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
              <option value="failed">Thất bại</option>
              <option value="dead_letter">Dead-letter</option>
              <option value="pending">Đang chờ</option>
              <option value="sending">Đang gửi</option>
              <option value="sent">Đã gửi</option>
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
                    <TableHead>Người nhận</TableHead>
                    <TableHead>Mẫu</TableHead>
                    <TableHead>Tiêu đề</TableHead>
                    <TableHead>Trạng thái</TableHead>
                    <TableHead>Lần thử</TableHead>
                    <TableHead>Mã lỗi</TableHead>
                    <TableHead>Cập nhật</TableHead>
                    <TableHead className="text-right">Thao tác</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => {
                    const retryable = canRetryOutboxItem(item.status);
                    const statusDisplay = resolveOutboxStatusDisplay(item);
                    return (
                      <TableRow key={item.id}>
                        <TableCell
                          title={item.to_email}
                          className="max-w-[180px] truncate font-mono text-xs"
                        >
                          {item.to_email}
                        </TableCell>
                        <TableCell
                          title={item.template_key}
                          className="max-w-[130px] truncate font-mono text-xs"
                        >
                          {item.template_key}
                        </TableCell>
                        <TableCell title={item.subject} className="max-w-[180px] truncate text-sm">
                          {item.subject}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge variant={statusDisplay.variant} title={statusDisplay.title}>
                            {statusDisplay.label}
                          </Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap tabular-nums text-xs">
                          {item.attempts}/{item.max_attempts}
                        </TableCell>
                        <TableCell
                          title={item.last_error ?? undefined}
                          className="max-w-[110px] truncate font-mono text-xs text-muted-foreground"
                        >
                          {item.last_error ?? '—'}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                          {calendarDate(item.updated_at)} · {timeLabel(item.updated_at)}
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right">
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
