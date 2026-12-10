import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  IconBellRinging,
  IconCheck,
  IconChecks,
  IconClock,
  IconRefresh,
} from '@tabler/icons-react';
import { listPath, request, useAction, useLoad } from './api';
import type { Output, Role, User } from './api';
import { notifyUnreadNotificationsChanged } from './components/shell/notification-bell-link';
import { errorCode, errorMessage } from './copy';
import { useCursorHistory } from './cursor-history';
import { fullDay, timeLabel } from './dates';
import { uncertainWrite } from './setup-forms';
import { cn } from './lib/utils';
import {
  classifyNotificationSeverity,
  filterNotificationsByTab,
  prependLiveNotification,
  resolveNotificationDeepLink,
  shouldShowDeliveredTimestamp,
  type NotificationFilterTab,
  type NotificationItemLike,
  type NotificationSeverity,
} from './notifications-utils';
import { useRealtimeStream } from './realtime';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent } from './components/ui/card';
import {
  Empty,
  Heading,
  keepFocusedControlVisible,
  LoadState,
  Notice,
  TextLink,
  useFormFocusVisibility,
} from './ui';

type NotificationPage = Output<'/api/v1/notifications'>;
type NotificationRow = NotificationPage['items'][number] & {
  action_url?: string | null | undefined;
  entity_type?: string | null | undefined;
  entity_id?: string | null | undefined;
};

export function Notifications({
  user,
  role,
  onChanged,
}: {
  user: User;
  role: Role;
  onChanged: () => void;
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
  const [filterTab, setFilterTab] = useState<NotificationFilterTab>('all');
  const [liveItems, setLiveItems] = useState<NotificationRow[]>([]);
  const action = useAction();
  const focusTarget = useRef('');
  const { result, reload } = useLoad(user.id + ':notifications:' + cursor, (signal) =>
    request<NotificationPage>(listPath('/notifications', { ...(cursor && { cursor }) }), {
      signal,
    }),
  );

  const serverItems = useMemo(
    () => (result.state === 'ready' ? (result.data.items as NotificationRow[]) : []),
    [result],
  );

  useEffect(() => {
    if (result.state === 'ready') {
      setLiveItems((prev) =>
        prev.filter((item) => !serverItems.some((serverItem) => serverItem.id === item.id)),
      );
    }
  }, [result.state, serverItems]);

  const onNotificationCreated = useEffectEvent((payload: Record<string, unknown>) => {
    if (!cursor) {
      setLiveItems(
        (prev) =>
          prependLiveNotification(prev as NotificationItemLike[], {
            notification_id:
              typeof payload.notification_id === 'string' ? payload.notification_id : undefined,
            lesson_id: typeof payload.lesson_id === 'string' ? payload.lesson_id : null,
            title: typeof payload.title === 'string' ? payload.title : undefined,
            body: typeof payload.body === 'string' ? payload.body : undefined,
            action_url: typeof payload.action_url === 'string' ? payload.action_url : null,
            entity_type: typeof payload.entity_type === 'string' ? payload.entity_type : null,
            entity_id: typeof payload.entity_id === 'string' ? payload.entity_id : null,
            emitted_at: typeof payload.emitted_at === 'string' ? payload.emitted_at : undefined,
          }) as NotificationRow[],
      );
    }
    reload();
    onChanged();
    notifyUnreadNotificationsChanged();
  });

  useRealtimeStream(
    {
      'notification.created': onNotificationCreated,
    },
    { enabled: true, userId: user.id },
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
    onChanged();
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
        onChanged();
        notifyUnreadNotificationsChanged();
      },
      (caught) =>
        uncertainWrite(caught)
          ? 'Chưa xác nhận được trạng thái đã đọc. Tải lại thông báo để kiểm tra trước khi thử lại.'
          : errorMessage(caught),
    );
  }

  return (
    <>
      <div id="notifications-title" tabIndex={-1}>
        <Heading
          title="Thông báo"
          aside={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={action.busy || result.state !== 'ready'}
                onClick={handleReadAll}
              >
                <IconChecks data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                {action.busy && marking === 'read-all' ? 'Đang lưu…' : 'Đánh dấu đã đọc tất cả'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={action.busy || result.state === 'loading'}
                onClick={refresh}
              >
                <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                Tải lại thông báo
              </Button>
            </div>
          }
        />
      </div>
      {message && <Notice>{message}</Notice>}
      {action.error &&
        (result.state !== 'ready' || !result.data.items.some((row) => row.id === marking)) && (
          <Notice error>{action.error}</Notice>
        )}
      <Card aria-label="Thông báo cá nhân" {...focusVisibility}>
        <CardContent className="pt-5">
          {result.state !== 'ready' ? (
            <LoadState
              {...(result.state === 'error' && { message: result.message, retry: refresh })}
            />
          ) : (
            <>
              {(() => {
                const allItems: NotificationRow[] = !cursor
                  ? [
                      ...liveItems.filter(
                        (live) => !serverItems.some((existing) => existing.id === live.id),
                      ),
                      ...serverItems,
                    ]
                  : serverItems;
                const unreadCount = allItems.filter((row) => row.status === 'delivered').length;
                const readCount = allItems.length - unreadCount;
                const displayItems =
                  role === 'student' ? filterNotificationsByTab(allItems, filterTab) : allItems;
                const severityBadgeClasses: Record<NotificationSeverity, string> = {
                  urgent: 'border-status-danger-border bg-status-danger-bg text-status-danger-fg',
                  reminder:
                    'border-status-warning-border bg-status-warning-bg text-status-warning-fg',
                  info: 'border-status-info-border bg-status-info-bg text-status-info-fg',
                };

                return (
                  <>
                    {role === 'student' && (
                      <div
                        role="group"
                        aria-label="Lọc thông báo học viên"
                        className="mb-4 flex flex-wrap items-center gap-2 border-b border-border pb-3"
                      >
                        {(
                          [
                            ['all', 'Tất cả'],
                            ['unread', `Chưa đọc · ${unreadCount}`],
                            ['read', `Đã đọc · ${readCount}`],
                          ] as const
                        ).map(([tabKey, tabLabel]) => {
                          const active = filterTab === tabKey;
                          return (
                            <button
                              key={tabKey}
                              type="button"
                              aria-pressed={active}
                              data-testid={`notifications-filter-${tabKey}`}
                              onClick={() => setFilterTab(tabKey)}
                              className={cn(
                                'min-h-11 cursor-pointer rounded-full border px-3.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                                active
                                  ? 'border-[color:var(--learner-accent-border)] bg-learner-accent-soft text-[color:var(--learner-accent-ink)]'
                                  : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
                              )}
                            >
                              {tabLabel}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {displayItems.length ? (
                      <ol className="m-0 list-none divide-y divide-border p-0">
                        {displayItems.map((row) => {
                          const unread = row.status === 'delivered';
                          const classification =
                            role === 'student' ? classifyNotificationSeverity(row) : null;
                          return (
                            <li
                              className="flex flex-col gap-2 rounded-[10px] p-4"
                              key={row.id}
                              aria-labelledby={'notification-title-' + row.id}
                              data-status={row.status}
                            >
                              <div className="flex flex-wrap items-start justify-between gap-2">
                                <h2
                                  id={'notification-title-' + row.id}
                                  tabIndex={-1}
                                  className="text-sm font-medium leading-relaxed text-foreground"
                                >
                                  {row.title}
                                </h2>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {classification && (
                                    <Badge
                                      variant="outline"
                                      className={cn(
                                        'pill',
                                        severityBadgeClasses[classification.severity],
                                      )}
                                    >
                                      {classification.label}
                                    </Badge>
                                  )}
                                  <Badge
                                    variant={unread ? 'info' : 'secondary'}
                                    icon={
                                      unread ? (
                                        <IconBellRinging size={13} stroke={2} aria-hidden="true" />
                                      ) : (
                                        <IconCheck size={13} stroke={2} aria-hidden="true" />
                                      )
                                    }
                                    className={cn(
                                      'pill',
                                      unread &&
                                        (role === 'student'
                                          ? 'notification-unread border-primary/25 bg-learner-accent-soft text-foreground'
                                          : 'notification-unread border-border/70 bg-status-info-bg text-foreground'),
                                    )}
                                  >
                                    {unread ? 'Chưa đọc' : 'Đã đọc'}
                                  </Badge>
                                </div>
                              </div>
                              <p className="whitespace-pre-wrap text-[13px] font-medium leading-relaxed text-foreground">
                                {row.body}
                              </p>
                              {classification?.hint && (
                                <p className="flex items-center gap-1.5 rounded-[10px] bg-muted/45 px-3 py-2 text-[13px] font-medium leading-relaxed text-muted-foreground">
                                  <IconClock
                                    size={14}
                                    stroke={1.75}
                                    className="shrink-0 text-primary"
                                    aria-hidden="true"
                                  />
                                  <span>{classification.hint}</span>
                                </p>
                              )}
                              {(() => {
                                const formatMinute = (iso: string) =>
                                  `${fullDay(iso)} · ${timeLabel(iso)}`;
                                const showDelivered = shouldShowDeliveredTimestamp(
                                  row.due_at,
                                  row.delivered_at,
                                  formatMinute,
                                );
                                return (
                                  <dl className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] font-medium leading-relaxed text-muted-foreground tabular-nums">
                                    <div className="inline-flex items-center gap-1">
                                      <dt className="sr-only">
                                        {row.delivered_at && !showDelivered
                                          ? 'Thời gian gửi'
                                          : 'Dự kiến gửi'}
                                      </dt>
                                      <dd className="inline-flex items-center gap-1">
                                        <IconClock size={14} stroke={1.75} aria-hidden="true" />
                                        <time dateTime={row.due_at}>
                                          {formatMinute(row.due_at)}
                                        </time>
                                      </dd>
                                    </div>
                                    {showDelivered && row.delivered_at && (
                                      <div className="inline-flex items-center gap-1">
                                        <dt>Đã gửi:</dt>
                                        <dd>
                                          <time dateTime={row.delivered_at}>
                                            {formatMinute(row.delivered_at)}
                                          </time>
                                        </dd>
                                      </div>
                                    )}
                                    {row.read_at && (
                                      <div className="inline-flex items-center gap-1">
                                        <dt>Đọc lúc:</dt>
                                        <dd>
                                          <time dateTime={row.read_at}>
                                            {formatMinute(row.read_at)}
                                          </time>
                                        </dd>
                                      </div>
                                    )}
                                  </dl>
                                );
                              })()}
                              <div className="mt-3 flex flex-wrap items-center gap-2">
                                {(() => {
                                  const deepLink = resolveNotificationDeepLink(row, role);
                                  return deepLink ? (
                                    <TextLink to={deepLink.to}>{deepLink.label}</TextLink>
                                  ) : null;
                                })()}
                                {unread && (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className={role === 'student' ? 'min-h-11' : undefined}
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
                                          onChanged();
                                          notifyUnreadNotificationsChanged();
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
                                    {action.busy && marking === row.id
                                      ? 'Đang lưu…'
                                      : 'Đánh dấu đã đọc'}
                                  </Button>
                                )}
                              </div>
                              {action.error && marking === row.id && (
                                <div className="mt-2 flex flex-col items-start gap-2">
                                  <Notice error>{action.error}</Notice>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className={role === 'student' ? 'min-h-11' : undefined}
                                    onClick={() => {
                                      action.clearError();
                                      setMessage('');
                                      focusTarget.current = 'notification-title-' + row.id;
                                      reload();
                                      onChanged();
                                    }}
                                  >
                                    Kiểm tra trạng thái
                                  </Button>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ol>
                    ) : allItems.length > 0 ? (
                      <Empty>Không có thông báo nào trong mục này.</Empty>
                    ) : (
                      <Empty>Bạn chưa có thông báo.</Empty>
                    )}
                  </>
                );
              })()}
              {(cursor || result.data.next_cursor) && (
                <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
                  {cursor && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className={role === 'student' ? 'min-h-11' : undefined}
                      disabled={action.busy}
                      onClick={() => {
                        const next = popCursor();
                        changePage(next, 'prev');
                      }}
                    >
                      {previous.some(Boolean) ? 'Trang trước' : 'Về trang đầu'}
                    </Button>
                  )}
                  {result.data.next_cursor && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className={role === 'student' ? 'min-h-11' : undefined}
                      disabled={action.busy}
                      onClick={() => changePage(result.data.next_cursor ?? '')}
                    >
                      Trang sau
                    </Button>
                  )}
                </div>
              )}
            </>
          )}
          {result.state === 'error' && cursor && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className={cn('mt-2', role === 'student' && 'min-h-11')}
              onClick={() => changePage('', 'reset')}
            >
              Về trang đầu
            </Button>
          )}
        </CardContent>
      </Card>
    </>
  );
}
