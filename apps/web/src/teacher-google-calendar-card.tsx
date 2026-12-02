import { useState } from 'react';
import { IconCalendarEvent, IconLink, IconRefresh, IconUnlink } from '@tabler/icons-react';
import { ApiError, request, useAction, useLoad } from './api';
import type { Output } from './api';
import { fullDay, timeLabel } from './dates';
import { Badge } from './components/ui/badge';
import { Button } from './components/ui/button';
import { Card, CardAction, CardContent, CardHeader, CardTitle } from './components/ui/card';
import { LoadState, Notice } from './ui';

type GoogleCalendarStatus = Output<'/api/v1/teacher/integrations/google-calendar'>;
type GoogleCalendarConnect = Output<'/api/v1/teacher/integrations/google-calendar/connect'>;

const EMPTY_STATUS: GoogleCalendarStatus = {
  connected: false,
  provider: 'google',
  calendar_email: null,
  calendar_id: 'primary',
  sync_two_way: true,
  last_synced_at: null,
  sync_error_code: null,
  busy_blocks_count: 0,
};

function isValidStatus(value: unknown): value is GoogleCalendarStatus {
  return (
    typeof value === 'object' &&
    value !== null &&
    'connected' in value &&
    typeof (value as { connected: unknown }).connected === 'boolean'
  );
}

export function TeacherGoogleCalendarCard({
  teacherId,
  onSynced,
}: {
  teacherId: string;
  onSynced?: () => void;
}) {
  const [notice, setNotice] = useState('');
  const action = useAction();
  const statusLoad = useLoad(`gcal-status:${teacherId}`, async (signal) => {
    try {
      const data = await request<unknown>('/teacher/integrations/google-calendar', { signal });
      return isValidStatus(data) ? data : EMPTY_STATUS;
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) return EMPTY_STATUS;
      throw error;
    }
  });

  const status = statusLoad.result.state === 'ready' ? statusLoad.result.data : undefined;

  async function handleConnect() {
    setNotice('');
    await action.run(async () => {
      const res = await request<GoogleCalendarConnect>(
        '/teacher/integrations/google-calendar/connect',
      );
      if (res.mode === 'sandbox') {
        const cb = await fetch(res.auth_url, {
          headers: { Accept: 'application/json' },
          credentials: 'same-origin',
        });
        if (!cb.ok) {
          throw new Error('Không thể kết nối Google Calendar (sandbox).');
        }
        setNotice('Đã kết nối Google Calendar thành công.');
        statusLoad.reload();
        onSynced?.();
        return;
      }
      window.location.assign(res.auth_url);
    });
  }

  async function handleSync() {
    setNotice('');
    await action.run(async () => {
      const updated = await request<GoogleCalendarStatus>(
        '/teacher/integrations/google-calendar/sync',
        {
          method: 'POST',
          body: {},
        },
      );
      setNotice(
        `Đã đồng bộ lịch Google Calendar (${updated.busy_blocks_count} khung bận sắp tới).`,
      );
      statusLoad.reload();
      onSynced?.();
    });
  }

  async function handleDisconnect() {
    setNotice('');
    await action.run(async () => {
      await request<void>('/teacher/integrations/google-calendar', {
        method: 'DELETE',
      });
      setNotice('Đã ngắt kết nối Google Calendar và xóa các khung bận đồng bộ.');
      statusLoad.reload();
      onSynced?.();
    });
  }

  return (
    <Card
      aria-label="Kết nối Google Calendar"
      data-testid="teacher-google-calendar-card"
      className="max-w-2xl"
    >
      <CardHeader className="items-center">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-full bg-secondary text-foreground">
            <IconCalendarEvent size={18} stroke={1.75} aria-hidden="true" />
          </span>
          <div>
            <CardTitle>Kết nối Google Calendar</CardTitle>
            <p className="text-xs text-muted-foreground">
              Đồng bộ 2 chiều sự kiện bận trên Google Calendar và tự động tạo phòng Meet theo lịch
              cá nhân.
            </p>
          </div>
        </div>
        {status && (
          <CardAction>
            <Badge variant={status.connected ? 'success' : 'secondary'}>
              {status.connected ? 'Đã kết nối' : 'Chưa kết nối'}
            </Badge>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {notice && <Notice>{notice}</Notice>}
        {action.error && <Notice error>{action.error}</Notice>}

        {statusLoad.result.state !== 'ready' ? (
          <LoadState
            {...(statusLoad.result.state === 'error' && {
              message: statusLoad.result.message,
              retry: statusLoad.reload,
            })}
          />
        ) : status?.connected ? (
          <>
            <dl className="divide-y divide-border text-sm">
              <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[170px_1fr]">
                <dt className="text-muted-foreground">Tài khoản lịch</dt>
                <dd className="font-medium text-foreground break-all">
                  {status.calendar_email ?? status.calendar_id}
                </dd>
              </div>
              <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[170px_1fr]">
                <dt className="text-muted-foreground">Đồng bộ gần nhất</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {status.last_synced_at
                    ? `${fullDay(status.last_synced_at)} · ${timeLabel(status.last_synced_at)}`
                    : 'Chưa đồng bộ'}
                </dd>
              </div>
              <div className="grid grid-cols-1 gap-1 py-2.5 sm:grid-cols-[170px_1fr]">
                <dt className="text-muted-foreground">Khung bận đã đồng bộ</dt>
                <dd className="font-medium text-foreground tabular-nums">
                  {status.busy_blocks_count} sự kiện
                </dd>
              </div>
            </dl>
            {status.sync_error_code && (
              <Notice error>
                Lỗi đồng bộ gần nhất ({status.sync_error_code}). Hãy thử đồng bộ lại hoặc kết nối
                lại tài khoản Google.
              </Notice>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={action.busy}
                onClick={() => void handleSync()}
                data-testid="gcal-sync-button"
              >
                <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                {action.busy ? 'Đang đồng bộ…' : 'Đồng bộ ngay'}
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={action.busy}
                onClick={() => void handleDisconnect()}
                data-testid="gcal-disconnect-button"
              >
                <IconUnlink data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                Ngắt kết nối
              </Button>
            </div>
          </>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              Kết nối Google Calendar cá nhân để ẩn tự động các khung giờ bạn bận khỏi lịch đặt của
              học viên.
            </p>
            <Button
              type="button"
              disabled={action.busy}
              onClick={() => void handleConnect()}
              data-testid="gcal-connect-button"
            >
              <IconLink data-icon="inline-start" stroke={1.75} aria-hidden="true" />
              {action.busy ? 'Đang kết nối…' : 'Kết nối Google Calendar'}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
