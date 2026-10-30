import { useState } from 'react';
import { Link } from 'react-router';
import type { SessionUser } from '@/lib/auth/session-user';
import { useLiveData } from '@/lib/http/use-api-data';
import { list, nullableString, record, string } from '@/lib/http/response';
import { ActionForm } from '@/components/live/action-form';
import { DataStatus } from '@/components/live/data-state';
import { Badge } from '@/components/ui/badge';
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty';

function parseNotifications(input: unknown) {
  const page = record(input);
  return list(page['items']).map((value) => {
    const row = record(value),
      state = string(row['status']);
    if (state !== 'read' && state !== 'delivered')
      throw new Error('Trạng thái thông báo không hợp lệ.');
    return {
      id: string(row['id']),
      lessonId: nullableString(row['lesson_id']),
      title: string(row['title']),
      body: string(row['body']),
      status: state,
      time: string(row['created_at']),
    };
  });
}
export function NotificationsPage({ user }: { user: SessionUser }) {
  const [revision, setRevision] = useState(0),
    reload = () => setRevision((n) => n + 1);
  const data = useLiveData('/notifications?limit=100', parseNotifications, revision, true);
  return (
    <div className="flex max-w-4xl flex-col gap-7" key={user.id}>
      <h1 tabIndex={-1}>Thông báo</h1>
      <DataStatus {...data} reload={reload} />
      {data.data?.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Chưa có thông báo</EmptyTitle>
          </EmptyHeader>
        </Empty>
      )}
      {data.data?.map((item) => (
        <article key={item.id} className="flex flex-col gap-3 border-b py-5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="font-semibold">{item.title}</h2>
            {item.status === 'delivered' && <Badge variant="secondary">Chưa đọc</Badge>}
          </div>
          <p className="whitespace-pre-wrap break-words leading-relaxed">{item.body}</p>
          <time className="text-sm text-muted-foreground" dateTime={item.time}>
            {new Intl.DateTimeFormat('vi-VN', {
              dateStyle: 'short',
              timeStyle: 'short',
              timeZone: 'Asia/Ho_Chi_Minh',
            }).format(new Date(item.time))}
          </time>
          <div className="flex flex-wrap items-center gap-4">
            {item.lessonId && (
              <Link
                className="quiet-link underline underline-offset-4"
                to={`/schedule?lesson_id=${encodeURIComponent(item.lessonId)}`}
              >
                Xem buổi học
              </Link>
            )}
            {item.status === 'delivered' && (
              <ActionForm
                label="Đánh dấu đã đọc"
                onSuccess={reload}
                action={(_, send) => send('POST', `/notifications/${item.id}/reads`, undefined)}
              >
                {null}
              </ActionForm>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
