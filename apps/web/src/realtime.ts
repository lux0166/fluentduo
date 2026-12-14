import { useEffect, useEffectEvent, useState } from 'react';

export type RealtimeEventName =
  | 'chat.message'
  | 'chat.read'
  | 'notification.created'
  | 'payment_order.updated'
  | 'ticket.updated'
  | 'classroom.signal'
  | 'classroom.peer'
  | 'classroom.scratchpad'
  | 'classroom.whiteboard'
  | 'classroom.agenda'
  | 'classroom.notes'
  | 'classroom.assignment';

export type RealtimeEventHandlers = Partial<
  Record<RealtimeEventName, (payload: Record<string, unknown>) => void>
>;

const REALTIME_EVENTS: readonly RealtimeEventName[] = [
  'chat.message',
  'chat.read',
  'notification.created',
  'payment_order.updated',
  'ticket.updated',
  'classroom.signal',
  'classroom.peer',
  'classroom.scratchpad',
  'classroom.whiteboard',
  'classroom.agenda',
  'classroom.notes',
  'classroom.assignment',
];

export function nextReconnectDelayMs(attempt: number): number {
  const safeAttempt = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  return Math.min(1000 * 2 ** Math.min(safeAttempt, 5), 30_000);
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
let serverEndTimer: number | null = null;
let reconnectAttempt = 0;
let isConnected = false;
let logoutSuspended = false;
const closeWaiters = new Set<() => void>();

function resolveCloseWaiters() {
  for (const resolve of [...closeWaiters]) {
    resolve();
  }
  closeWaiters.clear();
}

function notifyStatus(next: boolean, suppressListeners = false) {
  if (isConnected === next) return;
  isConnected = next;
  if (suppressListeners) return;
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

function clearServerEndTimer() {
  if (serverEndTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(serverEndTimer);
    serverEndTimer = null;
  }
}

function closeActiveSource() {
  clearServerEndTimer();
  if (!activeSource) {
    resolveCloseWaiters();
    return;
  }
  const src = activeSource;
  activeSource = null;
  try {
    src.close();
  } catch {
    // Ignore close errors
  }
  resolveCloseWaiters();
}

function scheduleReconnect() {
  if (
    logoutSuspended ||
    typeof window === 'undefined' ||
    subscribers.size === 0 ||
    reconnectTimer !== null
  ) {
    return;
  }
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
    logoutSuspended ||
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
    let serverEnded = false;
    activeSource = source;

    source.onopen = () => {
      if (activeSource !== source) return;
      reconnectAttempt = 0;
      notifyStatus(true, logoutSuspended);
    };

    source.onerror = () => {
      if (activeSource !== source) return;
      closeActiveSource();
      notifyStatus(false, logoutSuspended);
      if (!logoutSuspended && !serverEnded) {
        scheduleReconnect();
      }
    };

    source.addEventListener('session.ended', () => {
      if (activeSource !== source) return;
      serverEnded = true;
      clearReconnectTimer();
      notifyStatus(false, logoutSuspended);
      // Wait for the server's HTTP FIN/END_STREAM so EventSource finishes with HTTP 200
      // (zero net::ERR_ABORTED) before cleaning up; fall back only if a proxy keeps it open.
      if (typeof window !== 'undefined' && serverEndTimer === null) {
        serverEndTimer = window.setTimeout(() => {
          serverEndTimer = null;
          if (activeSource === source) {
            closeActiveSource();
          }
        }, 500);
      }
    });

    for (const eventName of REALTIME_EVENTS) {
      source.addEventListener(eventName, (event) => {
        if (logoutSuspended || activeSource !== source) return;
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
  if (logoutSuspended) {
    clearReconnectTimer();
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

export function beginRealtimeLogout(): void {
  logoutSuspended = true;
  clearReconnectTimer();
}

export async function finishRealtimeLogout(graceMs = 800): Promise<void> {
  clearReconnectTimer();
  if (activeSource && typeof window !== 'undefined' && graceMs > 0) {
    await new Promise<void>((resolve) => {
      const done = () => {
        window.clearTimeout(timer);
        closeWaiters.delete(done);
        resolve();
      };
      const timer = window.setTimeout(done, graceMs);
      closeWaiters.add(done);
    });
  }
  closeActiveSource();
  reconnectAttempt = 0;
  activeUserId = undefined;
  notifyStatus(false, true);
}

export function resumeRealtimeStream(): void {
  if (!logoutSuspended) return;
  logoutSuspended = false;
  for (const listener of [...statusListeners]) {
    listener(isConnected);
  }
  syncConnection();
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
