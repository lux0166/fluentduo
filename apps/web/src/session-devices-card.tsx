import { useState } from 'react';
import { IconDeviceDesktop, IconLogout } from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Output } from './api';
import { calendarDate, timeLabel } from './dates';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/ui/card';
import { LoadState, Notice } from './ui';
import { cn } from './lib/utils';

type SessionDevice = Output<'/api/v1/auth/sessions'>['items'][number];

export function SessionDevicesCard({ userId, className }: { userId: string; className?: string }) {
  const sessions = useLoad('auth-sessions:' + userId, async (signal) =>
    request<{ items: SessionDevice[] }>('/auth/sessions', { signal }),
  );
  const action = useAction();
  const [notice, setNotice] = useState('');

  const items = sessions.result.state === 'ready' ? (sessions.result.data.items ?? []) : [];
  const hasOtherSessions = items.some((item) => !item.is_current);

  return (
    <Card data-testid="session-devices-card" className={cn('min-w-0', className)}>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-col gap-1">
          <CardTitle>Thiết bị đang đăng nhập</CardTitle>
          <CardDescription>
            Theo dõi các phiên đang hoạt động và đăng xuất từ xa khỏi các thiết bị khác.
          </CardDescription>
        </div>
        {hasOtherSessions && (
          <Button
            type="button"
            variant="outline"
            className="min-h-11 min-w-11 shrink-0 rounded-full"
            disabled={action.busy}
            onClick={() => {
              setNotice('');
              void action.run(async () => {
                await request<void>('/auth/sessions/others', { method: 'DELETE' });
                setNotice('Đã đăng xuất tất cả thiết bị khác.');
                sessions.reload();
              });
            }}
          >
            <IconLogout data-icon="inline-start" aria-hidden="true" />
            <span>Đăng xuất tất cả thiết bị khác</span>
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {notice && <Notice>{notice}</Notice>}
        {action.error && <Notice error>{action.error}</Notice>}
        {sessions.result.state !== 'ready' ? (
          <LoadState
            {...(sessions.result.state === 'error' && {
              message: sessions.result.message,
              retry: sessions.reload,
            })}
          />
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground">Không có phiên đăng nhập nào đang mở.</p>
        ) : (
          <ul className="flex flex-col gap-2.5" aria-label="Danh sách thiết bị đang đăng nhập">
            {items.map((item) => (
              <li
                key={item.id}
                data-testid="session-device-row"
                className="flex min-w-0 flex-col gap-3 rounded-xl border border-border bg-muted/25 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                    <IconDeviceDesktop size={18} stroke={1.75} aria-hidden="true" />
                  </span>
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground break-words">
                        {item.device_label ?? 'Thiết bị không xác định'}
                      </span>
                      {item.is_current && <Badge variant="secondary">Thiết bị hiện tại</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground break-words tabular-nums">
                      {item.ip_address ? `IP ${item.ip_address} · ` : ''}
                      Hoạt động gần nhất: {calendarDate(item.last_seen_at)}{' '}
                      {timeLabel(item.last_seen_at)}
                    </p>
                  </div>
                </div>
                {!item.is_current && (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11 min-w-11 shrink-0 rounded-full"
                    disabled={action.busy}
                    onClick={() => {
                      setNotice('');
                      void action.run(async () => {
                        await request<void>(`/auth/sessions/${encodeURIComponent(item.id)}`, {
                          method: 'DELETE',
                        });
                        setNotice('Đã đăng xuất thiết bị.');
                        sessions.reload();
                      });
                    }}
                  >
                    Đăng xuất thiết bị này
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
