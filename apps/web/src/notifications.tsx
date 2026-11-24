import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { listPath, request, useAction, useLoad } from './api';
import type { Output, Role, User } from './api';
import { errorCode, errorMessage } from './copy';
import { useCursorHistory } from './cursor-history';
import { fullDay, timeLabel } from './dates';
import { uncertainWrite } from './setup-forms';
import {
  Empty,
  Heading,
  keepFocusedControlVisible,
  LoadState,
  Notice,
  TextLink,
  useFormFocusVisibility,
} from './ui';
import './notifications.css';

type NotificationPage = Output<'/api/v1/notifications'>;
export function Notifications({ user, role }: { user: User; role: Role }) {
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
    if (!cursor && result.state === 'ready') {
      window.dispatchEvent(
        new CustomEvent('fluentduo:notifications-updated', {
          detail: {
            hasUnread: result.data.items.some((item) => item.status === 'delivered'),
          },
        }),
      );
    }
  }, [cursor, result]);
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
  }
  function changePage(next: string, direction: 'next' | 'prev' | 'reset' = 'next') {
    if (direction === 'next') pushCursor(next);
    else if (direction === 'reset') clearHistory();
    focusTarget.current = 'notifications-title';
    action.clearError();
    setMessage('');
    setParams(next ? { sau: next } : {});
  }
  const lessonRole =
    role === 'admin' ? user.roles.find((item) => item === 'student' || item === 'teacher') : role;
  return (
    <>
      <div id="notifications-title" tabIndex={-1}>
        <Heading
          title="Thông báo"
          description="Nhắc lịch và thông tin dành cho tài khoản của bạn."
          aside={
            <button
              className="button secondary"
              disabled={action.busy || result.state === 'loading'}
              onClick={refresh}
            >
              Tải lại thông báo
            </button>
          }
        />
      </div>
      {message && <Notice>{message}</Notice>}
      {action.error &&
        (result.state !== 'ready' || !result.data.items.some((row) => row.id === marking)) && (
          <Notice error>{action.error}</Notice>
        )}
      <section className="panel" aria-label="Thông báo cá nhân" {...focusVisibility}>
        {result.state !== 'ready' ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: refresh })}
          />
        ) : (
          <>
            {result.data.items.length ? (
              <ol className="notification-list">
                {result.data.items.map((row) => (
                  <li
                    className="notification-item"
                    key={row.id}
                    aria-labelledby={'notification-title-' + row.id}
                    data-status={row.status}
                  >
                    <div className="notification-heading">
                      <h2 id={'notification-title-' + row.id} tabIndex={-1}>
                        {row.title}
                      </h2>
                      <span
                        className={
                          'pill ' + (row.status === 'delivered' ? 'notification-unread' : '')
                        }
                      >
                        {row.status === 'delivered' ? 'Chưa đọc' : 'Đã đọc'}
                      </span>
                    </div>
                    <p className="prose">{row.body}</p>
                    <dl className="notification-dates">
                      <div>
                        <dt>Dự kiến gửi</dt>
                        <dd>
                          <time dateTime={row.due_at}>
                            {fullDay(row.due_at)} · {timeLabel(row.due_at)}
                          </time>
                        </dd>
                      </div>
                      {row.delivered_at && (
                        <div>
                          <dt>Đã gửi</dt>
                          <dd>
                            <time dateTime={row.delivered_at}>
                              {fullDay(row.delivered_at)} · {timeLabel(row.delivered_at)}
                            </time>
                          </dd>
                        </div>
                      )}
                      {row.read_at && (
                        <div>
                          <dt>Đọc lúc</dt>
                          <dd>
                            <time dateTime={row.read_at}>
                              {fullDay(row.read_at)} · {timeLabel(row.read_at)}
                            </time>
                          </dd>
                        </div>
                      )}
                    </dl>
                    <div className="notification-actions">
                      {row.lesson_id && lessonRole && (
                        <TextLink
                          to={
                            lessonRole === 'student'
                              ? '/student/lich-hoc/' + row.lesson_id
                              : '/teacher/buoi-hoc/' + row.lesson_id
                          }
                        >
                          Xem buổi học
                        </TextLink>
                      )}
                      {row.status === 'delivered' && (
                        <button
                          className="button secondary"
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
                                window.dispatchEvent(new Event('fluentduo:notifications-updated'));
                                reload();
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
                        </button>
                      )}
                    </div>
                    {action.error && marking === row.id && (
                      <>
                        <Notice error>{action.error}</Notice>
                        <button
                          className="button secondary"
                          onClick={() => {
                            action.clearError();
                            setMessage('');
                            focusTarget.current = 'notification-title-' + row.id;
                            reload();
                          }}
                        >
                          Kiểm tra trạng thái
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ol>
            ) : (
              <Empty>Bạn chưa có thông báo.</Empty>
            )}
            <div className="notification-pagination">
              {cursor && (
                <button
                  className="button secondary"
                  disabled={action.busy}
                  onClick={() => {
                    const next = popCursor();
                    changePage(next, 'prev');
                  }}
                >
                  {previous.some(Boolean) ? 'Trang trước' : 'Về trang đầu'}
                </button>
              )}
              {result.data.next_cursor && (
                <button
                  className="button secondary"
                  disabled={action.busy}
                  onClick={() => changePage(result.data.next_cursor ?? '')}
                >
                  Trang sau
                </button>
              )}
            </div>
          </>
        )}
        {result.state === 'error' && cursor && (
          <button className="button secondary" onClick={() => changePage('', 'reset')}>
            Về trang đầu
          </button>
        )}
      </section>
    </>
  );
}
