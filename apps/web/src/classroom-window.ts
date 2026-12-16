import type { Lesson } from './api';

export const CLASSROOM_OPEN_BEFORE_START_MS = 15 * 60_000;
export const CLASSROOM_CLOSE_AFTER_END_MS = 30 * 60_000;

export type ClassroomWindowState =
  | { state: 'open' }
  | { state: 'too_early'; opensAtIso: string; minutesUntilOpen: number }
  | { state: 'closed'; closedAtIso: string }
  | { state: 'cancelled' };

export function isWithinAttendanceWindow(
  lesson: Pick<Lesson, 'starts_at' | 'ends_at' | 'status'>,
  nowMs: number = Date.now(),
): boolean {
  if (lesson.status === 'cancelled') return false;
  const startMs = Date.parse(lesson.starts_at);
  const endMs = Date.parse(lesson.ends_at);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return true;
  return (
    nowMs >= startMs - CLASSROOM_OPEN_BEFORE_START_MS &&
    nowMs <= endMs + CLASSROOM_CLOSE_AFTER_END_MS
  );
}

export function getClassroomWindowState(
  lesson: Pick<Lesson, 'starts_at' | 'ends_at' | 'status'>,
  nowMs: number = Date.now(),
  role: 'student' | 'teacher' = 'teacher',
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

  if (role !== 'student' && nowMs < opensAtMs) {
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

export interface DashboardLiveLessonState<
  T extends Pick<Lesson, 'starts_at' | 'ends_at' | 'status'> = Lesson,
> {
  lesson: T;
  phase: 'live' | 'opening_soon';
}

export function resolveDashboardLiveLesson<
  T extends Pick<Lesson, 'starts_at' | 'ends_at' | 'status'>,
>(lessons: readonly T[], nowMs: number = Date.now()): DashboardLiveLessonState<T> | null {
  let bestLive: { lesson: T; startMs: number } | null = null;
  let bestOpeningSoon: { lesson: T; startMs: number } | null = null;

  for (const lesson of lessons) {
    if (lesson.status !== 'scheduled') continue;
    const startMs = Date.parse(lesson.starts_at);
    const endMs = Date.parse(lesson.ends_at);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;

    if (startMs <= nowMs && nowMs < endMs) {
      if (!bestLive || startMs < bestLive.startMs) {
        bestLive = { lesson, startMs };
      }
      continue;
    }

    const opensAtMs = startMs - CLASSROOM_OPEN_BEFORE_START_MS;
    if (opensAtMs <= nowMs && nowMs < startMs) {
      if (!bestOpeningSoon || startMs < bestOpeningSoon.startMs) {
        bestOpeningSoon = { lesson, startMs };
      }
    }
  }

  if (bestLive) return { lesson: bestLive.lesson, phase: 'live' };
  if (bestOpeningSoon) return { lesson: bestOpeningSoon.lesson, phase: 'opening_soon' };
  return null;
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
  attendanceStartsAtMs?: number | null | undefined;
  attendanceEndsAtMs?: number | null | undefined;
}): { seconds: number; active: boolean } {
  const nowMs = input.nowMs ?? Date.now();
  const baseSeconds = Math.max(0, Math.floor(input.serverTotalSeconds || 0));
  const hasStartBound =
    typeof input.attendanceStartsAtMs === 'number' && Number.isFinite(input.attendanceStartsAtMs);
  const hasEndBound =
    typeof input.attendanceEndsAtMs === 'number' && Number.isFinite(input.attendanceEndsAtMs);

  // Early preview visits before the official attendance window never accumulate attendance seconds.
  if (hasStartBound && nowMs < (input.attendanceStartsAtMs as number)) {
    return { seconds: baseSeconds, active: false };
  }

  const effectiveNowMs = hasEndBound ? Math.min(nowMs, input.attendanceEndsAtMs as number) : nowMs;
  const clampStart = (startMs: number) =>
    hasStartBound ? Math.max(startMs, input.attendanceStartsAtMs as number) : startMs;

  const roleEvents = (input.events ?? [])
    .filter((ev) => ev.role === input.role)
    .sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at));
  const latest = roleEvents.at(-1);

  const isLocallyActive =
    typeof input.localActiveSinceMs === 'number' && Number.isFinite(input.localActiveSinceMs);

  if (latest && latest.event_type !== 'left') {
    const latestMs = Date.parse(latest.occurred_at);
    if (Number.isFinite(latestMs)) {
      const elapsedSinceLatestMs = Math.max(0, effectiveNowMs - clampStart(latestMs));
      const rawAgeMs = Math.max(0, nowMs - latestMs);
      if (isLocallyActive || rawAgeMs <= ACTIVE_PRESENCE_GRACE_MS) {
        return {
          seconds: baseSeconds + Math.floor(elapsedSinceLatestMs / 1000),
          active: true,
        };
      }
    }
  }

  if (isLocallyActive) {
    const localStart = clampStart(input.localActiveSinceMs as number);
    return {
      seconds: baseSeconds + Math.floor(Math.max(0, effectiveNowMs - localStart) / 1000),
      active: true,
    };
  }

  return { seconds: baseSeconds, active: false };
}
