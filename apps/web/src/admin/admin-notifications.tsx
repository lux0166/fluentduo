import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconBellOff,
  IconCheck,
  IconChecks,
  IconClock,
  IconRefresh,
} from '@tabler/icons-react';
import { listPath, request, useAction, useLoad } from '../api';
import type { Output, Role, User } from '../api';
import { notifyUnreadNotificationsChanged } from '../components/shell/notification-bell-link';
import { errorCode, errorMessage } from '../copy';
import { useCursorHistory } from '../cursor-history';
import { fullDay, timeLabel } from '../dates';
import { shouldShowDeliveredTimestamp } from '../notifications-utils';
import { uncertainWrite } from '../setup-forms';
import { keepFocusedControlVisible, useFormFocusVisibility } from '../ui';
import { Alert, AlertDescription } from '@/admin/ui/alert';
import { Badge } from '@/admin/ui/badge';
import { Button } from '@/admin/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/admin/ui/card';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/admin/ui/empty';
import { Skeleton } from '@/admin/ui/skeleton';
import { cn } from '@/lib/utils';

type NotificationPage = Output<'/api/v1/notifications'>;

function NotificationsSkeleton() {
  return (
    <div className="flex flex-col divide-y divide-border" aria-busy="true" aria-label="Đang tải…">
      <span className="sr-only" role="status">
        Đang tải…
      </span>
      {[1, 2, 3].map((slot) => (
        <div key={slot} className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
          <div className="flex items-center justify-between gap-3">
            <Skeleton className="h-5 w-48 max-w-full" />
            <Skeleton className="h-5 w-20 rounded-full" />
          </div>
          <Skeleton className="h-4 w-full max-w-xl" />
          <Skeleton className="h-4 w-40" />
        </div>
      ))}
    </div>
  );
}

/** Pure shadcn/ui Admin Notifications view (/admin/thong-bao). */
export function AdminNotificationsPage({
  user,
  onChanged,
}: {
  user: User;
  role?: Role | undefined;
  onChanged?: (() => void) | undefined;
}) {
  const focusVisibility = useFormFocusVisibility();
  const [params, setParams] = useSearchParams();
  const cursor = params.get('sau') ?? '';
  const { previous, pushCursor, popCursor, clearHistory } = useCursorHistory(
    'notifications:' + user.id,
    cursor,
  );
  const [message, setMessage] = useState('');
  const [marking, setMarking] = useState('');
  const action = useAction();
  const focusTarget = useRef('');

  const { result, reload } = useLoad(user.id + ':notifications:' + cursor, (signal) =>
    request<NotificationPage>(listPath('/notifications', { ...(cursor && { cursor }) }), {
      signal,
    }),
  );

  useEffect(() => {
    if (result.state !== 'loading' && focusTarget.current) {
      const target =
        document.getElementById(focusTarget.current) ??
        document.getElementById('notifications-title');
      target?.focus();
      if (target) keepFocusedControlVisible(target);
      focusTarget.current = '';
    }
  }, [result.state]);

  function refresh() {
    focusTarget.current = 'notifications-title';
    action.clearError();
    setMessage('');
    reload();
    onChanged?.();
  }

  function changePage(next: string, direction: 'next' | 'prev' | 'reset' = 'next') {
    if (direction === 'next') pushCursor(next);
    else if (direction === 'reset') clearHistory();
    focusTarget.current = 'notifications-title';
    action.clearError();
    setMessage('');
    setParams(next ? { sau: next } : {});
  }

  function handleReadAll() {
    setMarking('read-all');
    setMessage('');
    void action.run(
      async () => {
        await action.send('/notifications/read-all', { method: 'POST' });
        setMessage('Đã đánh dấu tất cả thông báo là đã đọc.');
        focusTarget.current = 'notifications-title';
        reload();
        onChanged?.();
        notifyUnreadNotificationsChanged();
      },
      (caught) =>
        uncertainWrite(caught)
          ? 'Chưa xác nhận được trạng thái đã đọc. Tải lại thông báo để kiểm tra trước khi thử lại.'
          : errorMessage(caught),
    );
  }

  const items = result.state === 'ready' ? result.data.items : [];
  const nextCursor = result.state === 'ready' ? result.data.next_cursor : null;

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="page-heading flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <h1
            id="notifications-title"
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight text-foreground outline-none"
          >
            Thông báo
          </h1>
          <p className="text-sm text-muted-foreground">
            Nhắc lịch và thông tin dành cho tài khoản của bạn.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={action.busy || result.state !== 'ready'}
            onClick={handleReadAll}
          >
            <IconChecks data-icon="inline-start" className="size-4" aria-hidden="true" />
            {action.busy && marking === 'read-all' ? 'Đang lưu…' : 'Đánh dấu đã đọc tất cả'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={action.busy || result.state === 'loading'}
            onClick={refresh}
          >
            <IconRefresh data-icon="inline-start" className="size-4" aria-hidden="true" />
            Tải lại thông báo
          </Button>
        </div>
      </div>

      {message && (
        <Alert
          role="status"
          className="border-emerald-200/80 bg-emerald-50/70 text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200"
        >
          <IconCheck className="size-4" aria-hidden="true" />
          <AlertDescription className="text-current">{message}</AlertDescription>
        </Alert>
      )}

      {action.error && (result.state !== 'ready' || !items.some((row) => row.id === marking)) && (
        <Alert variant="destructive">
          <IconAlertTriangle className="size-4" aria-hidden="true" />
          <AlertDescription>{action.error}</AlertDescription>
        </Alert>
      )}

      <Card aria-label="Thông báo cá nhân" className="gap-0 py-0" {...focusVisibility}>
        <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-border px-4 py-3.5 sm:px-6">
          <CardTitle className="text-sm font-medium text-foreground">
            Hộp thông báo quản trị
          </CardTitle>
          {result.state === 'ready' && (
            <span className="text-xs text-muted-foreground tabular-nums">
              {items.length} mục trên trang
            </span>
          )}
        </CardHeader>

        <CardContent className="px-4 py-4 sm:px-6 sm:py-5">
          {result.state === 'loading' && <NotificationsSkeleton />}

          {result.state === 'error' && (
            <div className="flex flex-col items-start gap-3">
              <Alert variant="destructive">
                <IconAlertTriangle className="size-4" aria-hidden="true" />
                <AlertDescription>{result.message}</AlertDescription>
              </Alert>
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={refresh}>
                  Thử lại
                </Button>
                {cursor && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => changePage('', 'reset')}
                  >
                    Về trang đầu
                  </Button>
                )}
              </div>
            </div>
          )}

          {result.state === 'ready' && items.length === 0 && (
            <Empty className="py-10">
              <EmptyHeader>
                <EmptyMedia variant="icon" className="rounded-[6px] bg-muted text-muted-foreground">
                  <IconBellOff className="size-5" aria-hidden="true" />
                </EmptyMedia>
                <EmptyTitle className="text-base font-medium text-foreground">
                  Bạn chưa có thông báo.
                </EmptyTitle>
                <EmptyDescription>
                  Các thông báo hệ thống và nhắc lịch buổi học sẽ xuất hiện tại đây.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {result.state === 'ready' && items.length > 0 && (
            <ul className="divide-y divide-border">
              {items.map((row) => {
                const isUnread = row.status === 'delivered';
                return (
                  <li
                    key={row.id}
                    aria-labelledby={'notification-title-' + row.id}
                    data-status={row.status}
                    className={cn(
                      'flex flex-col gap-2 rounded-[10px] p-4',
                      isUnread && 'border-l-2 border-l-primary',
                    )}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2.5">
                      <h2
                        id={'notification-title-' + row.id}
                        tabIndex={-1}
                        className="min-w-0 flex-1 text-[14px] leading-[16px] font-medium text-foreground break-words outline-none"
                      >
                        {row.title}
                      </h2>
                      <Badge
                        variant={isUnread ? 'outline' : 'secondary'}
                        className={cn(
                          'shrink-0',
                          isUnread &&
                            'notification-unread border-primary/40 bg-primary/10 text-foreground',
                        )}
                      >
                        {isUnread ? 'Chưa đọc' : 'Đã đọc'}
                      </Badge>
                    </div>

                    <p className="text-[13px] leading-[16px] font-medium text-muted-foreground whitespace-pre-line break-words">
                      {row.body}
                    </p>

                    {(() => {
                      const formatMinute = (iso: string) => `${fullDay(iso)} · ${timeLabel(iso)}`;
                      const showDelivered = shouldShowDeliveredTimestamp(
                        row.due_at,
                        row.delivered_at,
                        formatMinute,
                      );
                      return (
                        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-[13px] leading-[16px] font-medium">
                          <div className="flex items-center gap-1.5 text-muted-foreground">
                            <IconClock className="size-3.5 shrink-0" aria-hidden="true" />
                            <dt>
                              {row.delivered_at && !showDelivered
                                ? 'Thời gian gửi:'
                                : 'Dự kiến gửi:'}
                            </dt>
                            <dd className="text-foreground tabular-nums">
                              <time dateTime={row.due_at}>{formatMinute(row.due_at)}</time>
                            </dd>
                          </div>
                          {showDelivered && row.delivered_at && (
                            <div className="flex items-center gap-1.5 text-muted-foreground">
                              <dt>Đã gửi:</dt>
                              <dd className="text-foreground tabular-nums">
                                <time dateTime={row.delivered_at}>
                                  {formatMinute(row.delivered_at)}
                                </time>
                              </dd>
                            </div>
                          )}
                          {row.read_at && (
                            <div className="flex items-center gap-1.5 text-muted-foreground">
                              <dt>Đọc lúc:</dt>
                              <dd className="text-foreground tabular-nums">
                                <time dateTime={row.read_at}>{formatMinute(row.read_at)}</time>
                              </dd>
                            </div>
                          )}
                        </dl>
                      );
                    })()}

                    {(row.lesson_id || isUnread) && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        {row.lesson_id && (
                          <Button asChild variant="outline" size="sm">
                            <Link to={'/admin/buoi-hoc/' + row.lesson_id}>
                              Xem buổi học
                              <IconArrowRight
                                data-icon="inline-end"
                                className="size-4"
                                aria-hidden="true"
                              />
                            </Link>
                          </Button>
                        )}
                        {isUnread && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={action.busy}
                            onClick={() => {
                              setMarking(row.id);
                              setMessage('');
                              void action.run(
                                async () => {
                                  await action.send('/notifications/' + row.id + '/reads', {
                                    method: 'POST',
                                  });
                                  setMessage('Đã đánh dấu thông báo là đã đọc.');
                                  focusTarget.current = 'notification-title-' + row.id;
                                  reload();
                                  onChanged?.();
                                },
                                (caught) =>
                                  uncertainWrite(caught)
                                    ? 'Chưa xác nhận được trạng thái đã đọc. Tải lại thông báo để kiểm tra trước khi thử lại.'
                                    : errorCode(caught) === 'NOT_FOUND'
                                      ? 'Không tìm thấy thông báo này. Tải lại danh sách để kiểm tra.'
                                      : errorMessage(caught),
                              );
                            }}
                          >
                            {action.busy && marking === row.id ? 'Đang lưu…' : 'Đánh dấu đã đọc'}
                          </Button>
                        )}
                      </div>
                    )}

                    {action.error && marking === row.id && (
                      <div className="flex flex-col items-start gap-2 pt-1">
                        <Alert variant="destructive">
                          <IconAlertTriangle className="size-4" aria-hidden="true" />
                          <AlertDescription>{action.error}</AlertDescription>
                        </Alert>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            action.clearError();
                            setMessage('');
                            focusTarget.current = 'notification-title-' + row.id;
                            reload();
                            onChanged?.();
                          }}
                        >
                          Kiểm tra trạng thái
                        </Button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {result.state === 'ready' && (cursor || nextCursor) && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
              <div>
                {cursor && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={action.busy}
                    onClick={() => {
                      const next = popCursor();
                      changePage(next, 'prev');
                    }}
                  >
                    {previous.some(Boolean) ? 'Trang trước' : 'Về trang đầu'}
                  </Button>
                )}
              </div>
              <div>
                {nextCursor && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={action.busy}
                    onClick={() => changePage(nextCursor)}
                  >
                    Trang sau
                  </Button>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
