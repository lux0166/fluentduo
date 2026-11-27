import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { IconBellRinging, IconCheck, IconClock, IconRefresh } from '@tabler/icons-react';
import { listPath, request, useAction, useLoad } from './api';
import type { Output, Role, User } from './api';
import { errorCode, errorMessage } from './copy';
import { useCursorHistory } from './cursor-history';
import { fullDay, timeLabel } from './dates';
import { uncertainWrite } from './setup-forms';
import { cn } from './lib/utils';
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

  return (
    <>
      <div id="notifications-title" tabIndex={-1}>
        <Heading
          title="Thông báo"
          aside={
            <Button
              type="button"
              variant="outline"
              disabled={action.busy || result.state === 'loading'}
              onClick={refresh}
            >
              <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              Tải lại thông báo
            </Button>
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
              {result.data.items.length ? (
                <ol className="m-0 list-none divide-y divide-border p-0">
                  {result.data.items.map((row) => {
                    const unread = row.status === 'delivered';
                    return (
                      <li
                        className="py-4 first:pt-0 last:pb-0"
                        key={row.id}
                        aria-labelledby={'notification-title-' + row.id}
                        data-status={row.status}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <h2
                            id={'notification-title-' + row.id}
                            tabIndex={-1}
                            className="text-base font-semibold text-foreground"
                          >
                            {row.title}
                          </h2>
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
                                'notification-unread bg-[var(--fd-color-sky)] text-[var(--fd-color-ink)] border-border/70',
                            )}
                          >
                            {unread ? 'Chưa đọc' : 'Đã đọc'}
                          </Badge>
                        </div>
                        <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
                          {row.body}
                        </p>
                        <dl className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground tabular-nums">
                          <div className="inline-flex items-center gap-1">
                            <dt className="sr-only">Dự kiến gửi</dt>
                            <dd className="inline-flex items-center gap-1">
                              <IconClock size={14} stroke={1.75} aria-hidden="true" />
                              <time dateTime={row.due_at}>
                                {fullDay(row.due_at)} · {timeLabel(row.due_at)}
                              </time>
                            </dd>
                          </div>
                          {row.delivered_at && (
                            <div className="inline-flex items-center gap-1">
                              <dt>Đã gửi:</dt>
                              <dd>
                                <time dateTime={row.delivered_at}>
                                  {fullDay(row.delivered_at)} · {timeLabel(row.delivered_at)}
                                </time>
                              </dd>
                            </div>
                          )}
                          {row.read_at && (
                            <div className="inline-flex items-center gap-1">
                              <dt>Đọc lúc:</dt>
                              <dd>
                                <time dateTime={row.read_at}>
                                  {fullDay(row.read_at)} · {timeLabel(row.read_at)}
                                </time>
                              </dd>
                            </div>
                          )}
                        </dl>
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          {row.lesson_id && (
                            <TextLink
                              to={
                                role === 'student'
                                  ? '/student/lich-hoc/' + row.lesson_id
                                  : '/' + role + '/buoi-hoc/' + row.lesson_id
                              }
                            >
                              Xem buổi học
                            </TextLink>
                          )}
                          {unread && (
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
                                    onChanged();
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
                        {action.error && marking === row.id && (
                          <div className="mt-2 flex flex-col items-start gap-2">
                            <Notice error>{action.error}</Notice>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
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
              ) : (
                <Empty>Bạn chưa có thông báo.</Empty>
              )}
              {(cursor || result.data.next_cursor) && (
                <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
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
                  {result.data.next_cursor && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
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
              className="mt-2"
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
