import type { Lesson } from './api';

export const CLASSROOM_OPEN_BEFORE_START_MS = 15 * 60_000;
export const CLASSROOM_CLOSE_AFTER_END_MS = 30 * 60_000;

export type ClassroomWindowState =
  | { state: 'open' }
  | { state: 'too_early'; opensAtIso: string; minutesUntilOpen: number }
  | { state: 'closed'; closedAtIso: string }
  | { state: 'cancelled' };

export function getClassroomWindowState(
  lesson: Pick<Lesson, 'starts_at' | 'ends_at' | 'status'>,
  nowMs: number = Date.now(),
): ClassroomWindowState {
  if (lesson.status === 'cancelled') {
    return { state: 'cancelled' };
  }
  const startMs = Date.parse(lesson.starts_at);
  const endMs = Date.parse(lesson.ends_at);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { state: 'open' };
  }
  const opensAtMs = startMs - CLASSROOM_OPEN_BEFORE_START_MS;
  const closesAtMs = endMs + CLASSROOM_CLOSE_AFTER_END_MS;

  if (nowMs < opensAtMs) {
    return {
      state: 'too_early',
      opensAtIso: new Date(opensAtMs).toISOString(),
      minutesUntilOpen: Math.max(1, Math.ceil((opensAtMs - nowMs) / 60_000)),
    };
  }
  if (nowMs > closesAtMs) {
    return {
      state: 'closed',
      closedAtIso: new Date(closesAtMs).toISOString(),
    };
  }
  return { state: 'open' };
}

export function formatWaitDurationVi(minutes: number): string {
  if (minutes < 60) return `${minutes} phút`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours < 24) {
    return mins > 0 ? `${hours} giờ ${mins} phút` : `${hours} giờ`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `${days} ngày ${remHours} giờ` : `${days} ngày`;
}

const ACTIVE_PRESENCE_GRACE_MS = 95_000;

export function computeLivePresenceSeconds(input: {
  serverTotalSeconds: number;
  events?:
    | ReadonlyArray<{
        role: 'student' | 'teacher';
        event_type: 'joined' | 'heartbeat' | 'left';
        occurred_at: string;
      }>
    | undefined;
  role: 'student' | 'teacher';
  localActiveSinceMs?: number | null | undefined;
  nowMs?: number | undefined;
}): { seconds: number; active: boolean } {
  const nowMs = input.nowMs ?? Date.now();
  const baseSeconds = Math.max(0, Math.floor(input.serverTotalSeconds || 0));
  const roleEvents = (input.events ?? [])
    .filter((ev) => ev.role === input.role)
    .sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at));
  const latest = roleEvents.at(-1);

  if (latest && latest.event_type !== 'left') {
    const latestMs = Date.parse(latest.occurred_at);
    if (Number.isFinite(latestMs) && nowMs >= latestMs) {
      const elapsedSinceLatestMs = nowMs - latestMs;
      const isLocallyActive =
        typeof input.localActiveSinceMs === 'number' && Number.isFinite(input.localActiveSinceMs);
      if (isLocallyActive || elapsedSinceLatestMs <= ACTIVE_PRESENCE_GRACE_MS) {
        return {
          seconds: baseSeconds + Math.floor(elapsedSinceLatestMs / 1000),
          active: true,
        };
      }
    }
  }

  if (
    typeof input.localActiveSinceMs === 'number' &&
    Number.isFinite(input.localActiveSinceMs) &&
    nowMs >= input.localActiveSinceMs
  ) {
    return {
      seconds: baseSeconds + Math.floor((nowMs - input.localActiveSinceMs) / 1000),
      active: true,
    };
  }

  return { seconds: baseSeconds, active: false };
}
