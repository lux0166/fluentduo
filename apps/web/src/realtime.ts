import { useEffect, useEffectEvent, useState } from 'react';

export type RealtimeEventName =
  'chat.message' | 'notification.created' | 'payment_order.updated' | 'ticket.updated';

export type RealtimeEventHandlers = Partial<
  Record<RealtimeEventName, (payload: Record<string, unknown>) => void>
>;

const REALTIME_EVENTS: readonly RealtimeEventName[] = [
  'chat.message',
  'notification.created',
  'payment_order.updated',
  'ticket.updated',
];

export function nextReconnectDelayMs(attempt: number): number {
  const safeAttempt = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  return Math.min(1000 * 2 ** Math.min(safeAttempt, 5), 30_000);
}

export interface ReconnectRefreshState {
  hadConnected: boolean;
  disconnected: boolean;
}

export function nextReconnectRefreshState(
  state: ReconnectRefreshState,
  connected: boolean,
): ReconnectRefreshState & { shouldRefresh: boolean } {
  if (connected) {
    return {
      hadConnected: true,
      disconnected: false,
      shouldRefresh: state.disconnected,
    };
  }
  return {
    hadConnected: state.hadConnected,
    disconnected: state.hadConnected || state.disconnected,
    shouldRefresh: false,
  };
}

export function parseRealtimePayload(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || raw.trim() === '') return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}

interface Subscriber {
  userId: string | undefined;
  dispatch: (eventName: RealtimeEventName, payload: Record<string, unknown>) => void;
}

const subscribers = new Map<symbol, Subscriber>();
const statusListeners = new Set<(connected: boolean) => void>();

let activeSource: EventSource | null = null;
let activeUserId: string | undefined;
let reconnectTimer: number | null = null;
let reconnectAttempt = 0;
let isConnected = false;

function notifyStatus(next: boolean) {
  if (isConnected === next) return;
  isConnected = next;
  for (const listener of [...statusListeners]) {
    listener(next);
  }
}

function clearReconnectTimer() {
  if (reconnectTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

function closeActiveSource() {
  if (!activeSource) return;
  const src = activeSource;
  activeSource = null;
  try {
    src.close();
  } catch {
    // Ignore close errors
  }
}

function scheduleReconnect() {
  if (typeof window === 'undefined' || subscribers.size === 0 || reconnectTimer !== null) return;
  const delay = nextReconnectDelayMs(reconnectAttempt);
  reconnectAttempt += 1;
  reconnectTimer = window.setTimeout(() => {
    reconnectTimer = null;
    if (subscribers.size > 0 && !activeSource) {
      openConnection();
    }
  }, delay);
}

function openConnection() {
  clearReconnectTimer();
  if (
    typeof window === 'undefined' ||
    typeof EventSource === 'undefined' ||
    subscribers.size === 0
  ) {
    notifyStatus(false);
    return;
  }
  closeActiveSource();
  try {
    const source = new EventSource('/api/v1/realtime/stream', { withCredentials: true });
    activeSource = source;

    source.onopen = () => {
      if (activeSource !== source) return;
      reconnectAttempt = 0;
      notifyStatus(true);
    };

    source.onerror = () => {
      if (activeSource !== source) return;
      closeActiveSource();
      notifyStatus(false);
      scheduleReconnect();
    };

    for (const eventName of REALTIME_EVENTS) {
      source.addEventListener(eventName, (event) => {
        if (activeSource !== source) return;
        const payload = parseRealtimePayload((event as MessageEvent).data);
        for (const subscriber of [...subscribers.values()]) {
          try {
            subscriber.dispatch(eventName, payload);
          } catch {
            // Isolate subscriber callback errors from the SSE stream
          }
        }
      });
    }
  } catch {
    closeActiveSource();
    notifyStatus(false);
    scheduleReconnect();
  }
}

function syncConnection() {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    notifyStatus(false);
    return;
  }
  if (subscribers.size === 0) {
    clearReconnectTimer();
    closeActiveSource();
    reconnectAttempt = 0;
    activeUserId = undefined;
    notifyStatus(false);
    return;
  }

  let nextUserId: string | undefined;
  for (const sub of subscribers.values()) {
    if (sub.userId) {
      nextUserId = sub.userId;
      break;
    }
  }
  if (nextUserId && activeUserId && nextUserId !== activeUserId) {
    clearReconnectTimer();
    closeActiveSource();
    reconnectAttempt = 0;
    notifyStatus(false);
  }
  if (nextUserId) {
    activeUserId = nextUserId;
  }

  if (!activeSource && reconnectTimer === null) {
    openConnection();
  }
}

export function useRealtimeStream(
  handlers?: RealtimeEventHandlers,
  options?: { enabled?: boolean; userId?: string | undefined },
): { connected: boolean } {
  const enabled = options?.enabled ?? true;
  const userId = options?.userId;
  const [connected, setConnected] = useState<boolean>(() =>
    enabled && typeof EventSource !== 'undefined' ? isConnected : false,
  );

  const dispatch = useEffectEvent(
    (eventName: RealtimeEventName, payload: Record<string, unknown>) => {
      handlers?.[eventName]?.(payload);
    },
  );

  useEffect(() => {
    if (!enabled || typeof window === 'undefined' || typeof EventSource === 'undefined') {
      setConnected(false);
      return;
    }

    const token = Symbol('realtime-subscriber');
    const onStatus = (next: boolean) => setConnected(next);
    statusListeners.add(onStatus);
    subscribers.set(token, { userId, dispatch });
    setConnected(isConnected);
    syncConnection();

    return () => {
      subscribers.delete(token);
      statusListeners.delete(onStatus);
      syncConnection();
    };
  }, [enabled, userId]);

  return { connected };
}
