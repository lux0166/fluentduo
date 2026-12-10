import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { IconBell } from '@tabler/icons-react';
import { NavLink } from 'react-router';
import { isSessionLogoutInProgress, request, useLoad } from '@/api';
import type { Output } from '@/api';
import { cn } from '@/lib/utils';
import { useRealtimeStream } from '@/realtime';

const refreshListeners = new Set<() => void>();

export function notifyUnreadNotificationsChanged() {
  refreshListeners.forEach((listener) => listener());
}

export function useUnreadNotificationsCount(
  userId?: string | undefined,
  overrideCount?: number | undefined,
): number {
  const notifications = useLoad(
    overrideCount === undefined && userId ? 'unread-notifications:' + userId : '',
    (signal) =>
      overrideCount === undefined && userId && !isSessionLogoutInProgress()
        ? request<Output<'/api/v1/notifications'>>('/notifications?limit=1&include_unread=true', {
            signal,
          })
        : Promise.resolve(null),
    { retainOnReload: true },
  );

  const [optimisticBump, setOptimisticBump] = useState(0);
  const seenNotificationIds = useRef(new Set<string>());

  useEffect(() => {
    if (notifications.result.state === 'ready') {
      setOptimisticBump(0);
      seenNotificationIds.current.clear();
    }
  }, [notifications.result]);

  const refreshUnread = useEffectEvent(() => {
    if (overrideCount === undefined && userId && !isSessionLogoutInProgress()) {
      notifications.reload();
    }
  });

  const handleNotificationCreated = useEffectEvent((payload: Record<string, unknown>) => {
    if (overrideCount !== undefined || !userId || isSessionLogoutInProgress()) return;
    const id = typeof payload.notification_id === 'string' ? payload.notification_id : '';
    if (!id || !seenNotificationIds.current.has(id)) {
      if (id) seenNotificationIds.current.add(id);
      setOptimisticBump((count) => count + 1);
    }
    notifications.reload();
  });

  const { connected: sseConnected } = useRealtimeStream(
    {
      'notification.created': handleNotificationCreated,
      'chat.message': refreshUnread,
      'ticket.updated': refreshUnread,
      'payment_order.updated': refreshUnread,
    },
    { enabled: overrideCount === undefined && Boolean(userId), userId },
  );

  useEffect(() => {
    if (overrideCount !== undefined || !userId) return;
    const onVisibility = () => {
      if (!document.hidden) refreshUnread();
    };
    const onExternalChange = () => refreshUnread();
    refreshListeners.add(onExternalChange);
    if (sseConnected) {
      return () => {
        refreshListeners.delete(onExternalChange);
      };
    }
    document.addEventListener('visibilitychange', onVisibility);
    const interval = window.setInterval(onVisibility, 60_000);
    return () => {
      refreshListeners.delete(onExternalChange);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(interval);
    };
  }, [overrideCount, userId, sseConnected]);

  const serverUnread =
    notifications.result.state === 'ready' ? (notifications.result.data?.unread_count ?? 0) : 0;

  return overrideCount ?? serverUnread + optimisticBump;
}

export function NotificationBellLink({
  to,
  userId,
  unreadCount: overrideCount,
}: {
  to: string;
  userId?: string | undefined;
  unreadCount?: number | undefined;
}) {
  const unreadCount = useUnreadNotificationsCount(userId, overrideCount);

  return (
    <NavLink
      to={to}
      aria-label="Thông báo"
      aria-describedby={unreadCount ? 'unread-notification-count' : undefined}
      className={({ isActive }) =>
        cn(
          'notification-link relative inline-flex size-11 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
          isActive
            ? 'bg-primary text-primary-foreground'
            : 'bg-transparent text-foreground hover:bg-muted',
        )
      }
    >
      <IconBell size={20} stroke={1.75} aria-hidden="true" />
      {unreadCount > 0 && (
        <>
          <span
            className="absolute top-1 right-1 flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 py-0.5 text-[0.6875rem] font-bold leading-none text-destructive-foreground"
            aria-hidden="true"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
          <span className="sr-only" id="unread-notification-count">
            {unreadCount} thông báo chưa đọc
          </span>
        </>
      )}
    </NavLink>
  );
}
