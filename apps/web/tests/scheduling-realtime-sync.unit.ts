import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('@/')) {
      const target = new URL('../src/' + specifier.slice(2), import.meta.url).href;
      return nextResolve(target, context);
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      return { format: 'module', shortCircuit: true, source: '' };
    }
    return nextLoad(url, context);
  },
});

const teacherScheduleModule = await import('../src/teacher-schedule');
const realtimeModule = await import('../src/realtime');

test('isScheduleRefreshPayload matches lesson_id and lesson*/substitute* kinds and ignores unrelated payloads', () => {
  const isScheduleRefreshPayload = (
    teacherScheduleModule as unknown as {
      isScheduleRefreshPayload: (payload: Record<string, unknown>) => boolean;
    }
  ).isScheduleRefreshPayload;

  assert.equal(typeof isScheduleRefreshPayload, 'function');

  // Matches non-empty lesson_id
  assert.equal(
    isScheduleRefreshPayload({ lesson_id: '00000000-0000-4000-8000-000000000001' }),
    true,
  );
  assert.equal(isScheduleRefreshPayload({ lesson_id: '  les-1  ' }), true);

  // Matches lesson* and substitute* event kinds
  assert.equal(isScheduleRefreshPayload({ kind: 'lesson.booked' }), true);
  assert.equal(isScheduleRefreshPayload({ kind: 'lesson.rescheduled' }), true);
  assert.equal(isScheduleRefreshPayload({ kind: 'lesson.cancelled' }), true);
  assert.equal(isScheduleRefreshPayload({ kind: 'lesson_series.booked' }), true);
  assert.equal(isScheduleRefreshPayload({ kind: 'substitute.approved' }), true);
  assert.equal(isScheduleRefreshPayload({ kind: 'substitute.claimed' }), true);

  // Ignores empty/invalid lesson_id and unrelated chat/payment/ticket payloads
  assert.equal(isScheduleRefreshPayload({}), false);
  assert.equal(isScheduleRefreshPayload({ lesson_id: '' }), false);
  assert.equal(isScheduleRefreshPayload({ lesson_id: '   ' }), false);
  assert.equal(isScheduleRefreshPayload({ lesson_id: 123 }), false);
  assert.equal(isScheduleRefreshPayload({ lesson_id: null }), false);
  assert.equal(isScheduleRefreshPayload({ kind: 'chat.message', thread_id: 'thr-1' }), false);
  assert.equal(
    isScheduleRefreshPayload({ kind: 'payment_order.updated', order_id: 'ord-1' }),
    false,
  );
  assert.equal(isScheduleRefreshPayload({ kind: 'ticket.updated', ticket_id: 'tkt-1' }), false);
  assert.equal(isScheduleRefreshPayload({ kind: 'assessment.published' }), false);
  assert.equal(isScheduleRefreshPayload({ kind: 42 }), false);
});

test('teacher-schedule, learner-schedule, and notification-bell-link subscribe to notification.created and register visibilitychange unconditionally', () => {
  const webSrc = path.resolve(import.meta.dirname, '..', 'src');

  const teacherSrc = readFileSync(path.join(webSrc, 'teacher-schedule.tsx'), 'utf8');
  assert.match(teacherSrc, /useRealtimeStream\([\s\S]*?'notification\.created'\s*:/);
  assert.match(teacherSrc, /isScheduleRefreshPayload\(/);
  assert.match(teacherSrc, /summaryLoad\.reload\(\)/);
  assert.match(teacherSrc, /substitutesLoad\.reload\(\)/);
  assert.match(teacherSrc, /document\.addEventListener\(\s*'visibilitychange'/);
  assert.doesNotMatch(teacherSrc, /if\s*\(\s*sseConnected\s*\)\s*return/);

  const learnerSrc = readFileSync(path.join(webSrc, 'learner-schedule.tsx'), 'utf8');
  assert.match(learnerSrc, /useRealtimeStream\([\s\S]*?'notification\.created'\s*:/);
  assert.match(learnerSrc, /isScheduleRefreshPayload\(/);
  assert.match(learnerSrc, /document\.addEventListener\(\s*'visibilitychange'/);
  assert.doesNotMatch(learnerSrc, /if\s*\(\s*sseConnected\s*\)\s*return/);

  const bellSrc = readFileSync(
    path.join(webSrc, 'components', 'shell', 'notification-bell-link.tsx'),
    'utf8',
  );
  assert.match(bellSrc, /useRealtimeStream\([\s\S]*?'notification\.created'\s*:/);
  assert.match(bellSrc, /document\.addEventListener\(\s*'visibilitychange'/);
  // visibilitychange must never be skipped when sseConnected is true
  const bellEffectMatch = bellSrc.match(
    /useEffect\(\(\) => \{[\s\S]*?\}, \[overrideCount, userId, sseConnected\]\)/,
  );
  assert.ok(bellEffectMatch, 'Expected useEffect in notification-bell-link.tsx');
  const bellEffect = bellEffectMatch[0];
  assert.doesNotMatch(
    bellEffect,
    /if\s*\(\s*sseConnected\s*\)\s*\{[\s\S]*?\}\s*document\.addEventListener\(\s*'visibilitychange'/,
    'sseConnected must not short-circuit before registering visibilitychange',
  );
  assert.match(bellEffect, /sseConnected[\s\S]*setInterval|!sseConnected[\s\S]*setInterval/);

  // CodeRabbit 4779305036 & 4779305043: retryBooking() and reconnect refresh recovery
  assert.match(learnerSrc, /refreshSchedule\s*=\s*useEffectEvent\([\s\S]*retryBooking\(\)/);
  assert.match(teacherSrc, /\{\s*connected:\s*sseConnected\s*\}\s*=\s*useRealtimeStream\(/);
  assert.match(teacherSrc, /nextReconnectRefreshState\(/);
  assert.match(learnerSrc, /\{\s*connected:\s*sseConnected\s*\}\s*=\s*useRealtimeStream\(/);
  assert.match(learnerSrc, /nextReconnectRefreshState\(/);
});

test('nextReconnectRefreshState triggers refresh only after an established SSE connection drops and reconnects', () => {
  const nextReconnectRefreshState = (
    realtimeModule as unknown as {
      nextReconnectRefreshState: (
        state: { hadConnected: boolean; disconnected: boolean },
        connected: boolean,
      ) => { hadConnected: boolean; disconnected: boolean; shouldRefresh: boolean };
    }
  ).nextReconnectRefreshState;

  assert.equal(typeof nextReconnectRefreshState, 'function');

  // Initial connection: false -> true does not trigger redundant reload
  const initialConnect = nextReconnectRefreshState(
    { hadConnected: false, disconnected: false },
    true,
  );
  assert.deepEqual(initialConnect, {
    hadConnected: true,
    disconnected: false,
    shouldRefresh: false,
  });

  // Steady true -> true: no reload
  assert.deepEqual(nextReconnectRefreshState(initialConnect, true), {
    hadConnected: true,
    disconnected: false,
    shouldRefresh: false,
  });

  // Drop while connected: marks disconnected, no reload yet
  const dropped = nextReconnectRefreshState(initialConnect, false);
  assert.deepEqual(dropped, {
    hadConnected: true,
    disconnected: true,
    shouldRefresh: false,
  });

  // Repeated false while still disconnected: remains disconnected
  const stillDropped = nextReconnectRefreshState(dropped, false);
  assert.deepEqual(stillDropped, {
    hadConnected: true,
    disconnected: true,
    shouldRefresh: false,
  });

  // Reconnect after drop: triggers refresh once and resets disconnected
  const recovered = nextReconnectRefreshState(stillDropped, true);
  assert.deepEqual(recovered, {
    hadConnected: true,
    disconnected: false,
    shouldRefresh: true,
  });

  // Subsequent steady true after recovery: does not refresh again
  assert.deepEqual(nextReconnectRefreshState(recovered, true), {
    hadConnected: true,
    disconnected: false,
    shouldRefresh: false,
  });
});
