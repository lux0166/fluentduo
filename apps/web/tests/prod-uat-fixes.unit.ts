import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  beginSessionLogout,
  clearSessionToken,
  endSessionLogout,
  finishSessionLogoutTransition,
  isSessionLogoutInProgress,
  isSessionLogoutTransitionActive,
  login,
  registerPreLogoutHook,
  request,
  runPreLogoutHooks,
  waitForInFlightRequests,
} from '../src/api';
import { ClassroomWebRtcController, type WebRtcPeerFactory } from '../src/classroom-webrtc';
import { computeLivePresenceSeconds, resolveDashboardLiveLesson } from '../src/classroom-window';
import { reconcileScratchpadLoad, type ScratchpadState } from '../src/classroom-scratchpad';
import { defaultFutureDueLocal, localDateTimeInTimezone, timezoneDisplayLabel } from '../src/dates';
import { resolveProgressRoadmapKpi } from '../src/learner-charts-utils';
import {
  resolveNotificationDeepLink,
  shouldShowDeliveredTimestamp,
} from '../src/notifications-utils';
import {
  computeInitialTimelineScrollHour,
  computePeriodJumpScrollLeft,
  computeTimelineScrollLeft,
  countLessonsByTimelinePeriod,
  resolveActiveTimelinePeriod,
} from '../src/teacher-schedule-data';
import type { PceRoadmapResponse } from '../src/pce/pce-data';
import {
  buildTimelineSeriesData,
  isValidProgressTimeline,
  type ProgressTimelineOutput,
} from '../src/progress-timeline-api';
import { normalizeTeacherCertifications } from '../src/teacher-certifications';
import { isLessonInProgress, LessonStatusBadge } from '../src/status-badges';
import { beginRealtimeLogout, finishRealtimeLogout, resumeRealtimeStream } from '../src/realtime';
import {
  invalidateStudentEnrollmentGateCache,
  loadStudentHasEnrollment,
} from '../src/student-enrollment-gate';

test('reconcileScratchpadLoad preserves saved version 1 against stale cached load data (version 0)', () => {
  const savedLocal: ScratchpadState = {
    shared_notes: 'Practice past simple sentences',
    vocab_items: [{ term: 'elaborate', meaning: 'giải thích rõ' }],
    version: 1,
    dirty: false,
  };
  const staleInitialLoad = {
    lesson_id: 'lesson-1',
    shared_notes: '',
    vocab_items: [],
    version: 0,
    updated_by: null,
    updated_at: null,
  };

  // Same lesson, not forced reload -> MUST NOT revert to stale version 0
  const afterSave = reconcileScratchpadLoad(savedLocal, staleInitialLoad, {
    lessonChanged: false,
    forceReload: false,
  });
  assert.equal(afterSave.adopted, false);
  assert.equal(afterSave.conflict, null);
  assert.equal(afterSave.state.version, 1);
  assert.equal(afterSave.state.shared_notes, 'Practice past simple sentences');
  assert.equal(afterSave.state.vocab_items.length, 1);

  // Explicit "Tải lại" (forceReload) adopts freshly fetched server payload even if dirty
  const dirtyLocal: ScratchpadState = {
    ...savedLocal,
    shared_notes: 'Unsaved local draft',
    dirty: true,
  };
  const freshReloadPayload = {
    lesson_id: 'lesson-1',
    shared_notes: 'Server authoritative note',
    vocab_items: [{ term: 'concise', meaning: 'ngắn gọn' }],
    version: 2,
    updated_by: 'teacher-1',
    updated_at: '2026-12-10T01:00:00.000Z',
  };
  const forced = reconcileScratchpadLoad(dirtyLocal, freshReloadPayload, {
    lessonChanged: false,
    forceReload: true,
  });
  assert.equal(forced.adopted, true);
  assert.equal(forced.conflict, null);
  assert.equal(forced.state.version, 2);
  assert.equal(forced.state.dirty, false);
  assert.equal(forced.state.shared_notes, 'Server authoritative note');

  // Background reload after 409 VERSION_CONFLICT while dirty surfaces remoteConflict banner
  const conflicted = reconcileScratchpadLoad(dirtyLocal, freshReloadPayload, {
    lessonChanged: false,
    forceReload: false,
  });
  assert.equal(conflicted.adopted, false);
  assert.equal(conflicted.conflict?.version, 2);
  assert.equal(conflicted.state.shared_notes, 'Unsaved local draft');
  assert.equal(conflicted.state.dirty, true);

  // Switching to a different lesson adopts the new lesson's scratchpad even at version 0
  const switched = reconcileScratchpadLoad(savedLocal, staleInitialLoad, {
    lessonChanged: true,
    forceReload: false,
  });
  assert.equal(switched.adopted, true);
  assert.equal(switched.state.version, 0);
  assert.equal(switched.state.shared_notes, '');
});

test('normalizeTeacherCertifications handles string items, structured objects, and strips empty titles', () => {
  assert.deepEqual(
    normalizeTeacherCertifications([
      'TESOL',
      '  IELTS 8.0 ',
      { title: 'CELTA', issuer: 'Cambridge', year: 2022 },
      { title: '   ', issuer: 'Blank' },
      '',
      null,
    ]),
    [
      { title: 'TESOL', issuer: null, year: null },
      { title: 'IELTS 8.0', issuer: null, year: null },
      { title: 'CELTA', issuer: 'Cambridge', year: 2022 },
    ],
  );
  assert.deepEqual(normalizeTeacherCertifications(undefined), []);
});

test('isLessonInProgress and LessonStatusBadge render "Đang diễn ra" during live scheduled lesson window', () => {
  const start = '2026-12-10T02:00:00.000Z';
  const end = '2026-12-10T03:00:00.000Z';
  const lesson = { status: 'scheduled' as const, starts_at: start, ends_at: end };

  assert.equal(isLessonInProgress(lesson, Date.parse('2026-12-10T01:59:59.000Z')), false);
  assert.equal(isLessonInProgress(lesson, Date.parse('2026-12-10T02:00:00.000Z')), true);
  assert.equal(isLessonInProgress(lesson, Date.parse('2026-12-10T02:30:00.000Z')), true);
  assert.equal(isLessonInProgress(lesson, Date.parse('2026-12-10T03:00:00.000Z')), false);
  assert.equal(
    isLessonInProgress({ ...lesson, status: 'completed' }, Date.parse('2026-12-10T02:30:00.000Z')),
    false,
  );

  const liveHtml = renderToStaticMarkup(
    createElement(LessonStatusBadge, { status: 'scheduled', inProgress: true }),
  );
  assert.match(liveHtml, /Đang diễn ra/);
  assert.doesNotMatch(liveHtml, /Đã đặt/);

  const upcomingHtml = renderToStaticMarkup(
    createElement(LessonStatusBadge, { status: 'scheduled', inProgress: false }),
  );
  assert.match(upcomingHtml, /Đã đặt/);
});

test('landing finale heading has no stray space before period', () => {
  const srcPath = path.join(import.meta.dirname, '..', 'src', 'landing.tsx');
  const source = readFileSync(srcPath, 'utf8');
  assert.doesNotMatch(source, /chính bạn<span>\.<\/span>/);
  assert.match(source, /<span>chính bạn\.<\/span>/);
});

test('realtime logout lifecycle helpers settle safely without throwing in SSR/node environment', async () => {
  beginRealtimeLogout();
  await finishRealtimeLogout(0);
  resumeRealtimeStream();
  assert.ok(true);
});

test('session logout coordinator runs pre-logout hooks with timeout, suppresses post-logout fluentduo:expired, and restores expiry detection on login', async (t) => {
  const events: string[] = [];
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      dispatchEvent(ev: Event) {
        events.push(ev.type);
        return true;
      },
      addEventListener() {},
      removeEventListener() {},
    },
  });

  const hookOrder: string[] = [];
  const unregOk = registerPreLogoutHook(async () => {
    hookOrder.push('ok');
  });
  const unregThrow = registerPreLogoutHook(() => {
    hookOrder.push('throw');
    throw new Error('hook boom');
  });
  const unregRemoved = registerPreLogoutHook(() => {
    hookOrder.push('removed');
  });
  unregRemoved();

  try {
    endSessionLogout();
    assert.equal(isSessionLogoutInProgress(), false);

    await runPreLogoutHooks(500);
    assert.deepEqual(hookOrder, ['ok', 'throw']);

    // Slow hook respects timeout bound and does not hang logout
    const unregSlow = registerPreLogoutHook(
      () => new Promise<void>((resolve) => setTimeout(resolve, 2_000).unref()),
    );
    const start = Date.now();
    await runPreLogoutHooks(30);
    assert.ok(Date.now() - start < 500, 'Expected runPreLogoutHooks to resolve near timeoutMs');
    unregSlow();

    let enrollmentFetches = 0;
    t.mock.method(globalThis, 'fetch', async (input: string) => {
      const url = String(input);
      if (url.includes('/enrollments?role=student&limit=1')) {
        enrollmentFetches += 1;
        return new Response(JSON.stringify({ code: 'UNAUTHENTICATED' }), { status: 401 });
      }
      if (url.endsWith('/auth/csrf')) {
        return new Response(JSON.stringify({ csrf_token: 'csrf-relogin' }), { status: 200 });
      }
      if (url.endsWith('/auth/sessions')) {
        return new Response(
          JSON.stringify({
            csrf_token: 'csrf-session-new',
            user: {
              id: 'u-1',
              display_name: 'Learner',
              email: 'learner@example.invalid',
              status: 'active',
              roles: ['student'],
              permissions: [],
              admin_roles: [],
              must_change_password: false,
              version: 1,
              created_at: '2026-10-01T00:00:00Z',
            },
          }),
          { status: 201 },
        );
      }
      return new Response(JSON.stringify({ code: 'UNAUTHENTICATED' }), { status: 401 });
    });

    beginSessionLogout();
    assert.equal(isSessionLogoutInProgress(), true);

    // Enrollment gate must NOT hit network during logout
    const gateDuringLogout = await loadStudentHasEnrollment('u-1');
    assert.equal(gateDuringLogout, null);
    assert.equal(enrollmentFetches, 0);
    invalidateStudentEnrollmentGateCache();

    // Straggler 401 during/after intentional logout must NOT emit fluentduo:expired
    await assert.rejects(() => request('/lessons/123/classroom/presence'));
    assert.deepEqual(events, []);

    // Re-login clears logoutInProgress so genuine future 401s emit fluentduo:expired again
    await login({ email: 'learner@example.invalid', password: 'ValidPassword123!' });
    assert.equal(isSessionLogoutInProgress(), false);

    await assert.rejects(() => request('/lessons/123'));
    assert.deepEqual(events, ['fluentduo:expired']);
  } finally {
    unregOk();
    unregThrow();
    endSessionLogout();
    clearSessionToken();
    if (originalWindow) {
      Object.defineProperty(globalThis, 'window', originalWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  }
});

test('ClassroomWebRtcController disconnect is idempotent, skips leave when never joined or skipPresence=true, and does not leak heartbeat if disconnected mid-join', async () => {
  const peerFactory: WebRtcPeerFactory = () =>
    ({
      signalingState: 'stable',
      connectionState: 'new',
      iceConnectionState: 'new',
      localDescription: null,
      remoteDescription: null,
      getSenders: () => [],
      addTrack: () => undefined,
      close() {},
    }) as unknown as RTCPeerConnection;

  // 1. Disconnecting before connect() must not send an orphan leave
  const neverJoinedActions: string[] = [];
  const ctrlNeverJoined = new ClassroomWebRtcController({
    lessonId: 'lesson-1',
    role: 'student',
    iceServers: [],
    sendSignal: async () => undefined,
    sendPresence: async (action) => {
      neverJoinedActions.push(action);
    },
    peerFactory,
    heartbeatIntervalMs: 50,
  });
  await ctrlNeverJoined.disconnect();
  assert.deepEqual(neverJoinedActions, []);

  // 2. disconnect({ skipPresence: true }) suppresses leave on post-logout unmount
  const skipLeaveActions: string[] = [];
  const ctrlSkip = new ClassroomWebRtcController({
    lessonId: 'lesson-1',
    role: 'teacher',
    iceServers: [],
    sendSignal: async () => undefined,
    sendPresence: async (action) => {
      skipLeaveActions.push(action);
    },
    peerFactory,
    heartbeatIntervalMs: 60_000,
  });
  await ctrlSkip.connect();
  await ctrlSkip.disconnect({ skipPresence: true });
  assert.deepEqual(skipLeaveActions, ['join']);

  // 3. Double disconnect sends leave only once
  const doubleActions: string[] = [];
  const ctrlDouble = new ClassroomWebRtcController({
    lessonId: 'lesson-1',
    role: 'student',
    iceServers: [],
    sendSignal: async () => undefined,
    sendPresence: async (action) => {
      doubleActions.push(action);
    },
    peerFactory,
    heartbeatIntervalMs: 60_000,
  });
  await ctrlDouble.connect();
  await ctrlDouble.disconnect();
  await ctrlDouble.disconnect();
  assert.deepEqual(doubleActions, ['join', 'leave']);

  // 4. Disconnecting while join is still awaiting must NOT start a leaked heartbeat timer
  let resolveJoin: (() => void) | undefined;
  const midJoinActions: string[] = [];
  const ctrlMidJoin = new ClassroomWebRtcController({
    lessonId: 'lesson-1',
    role: 'student',
    iceServers: [],
    sendSignal: async () => undefined,
    sendPresence: async (action) => {
      midJoinActions.push(action);
      if (action === 'join') {
        await new Promise<void>((resolve) => {
          resolveJoin = resolve;
        });
      }
    },
    peerFactory,
    heartbeatIntervalMs: 15,
  });
  const connectPromise = ctrlMidJoin.connect();
  await Promise.resolve();
  await ctrlMidJoin.disconnect({ skipPresence: true });
  resolveJoin?.();
  await connectPromise;
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.deepEqual(midJoinActions, ['join']);
});

test('api session generation isolates stale Session-1 401s after fast Session-2 login, drains in-flight requests with timeout, and separates logout transition flag', async (t) => {
  const events: string[] = [];
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: {
      dispatchEvent(ev: Event) {
        events.push(ev.type);
        return true;
      },
      addEventListener() {},
      removeEventListener() {},
    },
  });

  let releaseStaleSession1: (() => void) | undefined;
  let releaseDrainable: (() => void) | undefined;
  let releaseHung: (() => void) | undefined;
  let observedPostCsrf = '';

  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/stale-session-1')) {
      await new Promise<void>((resolve) => {
        releaseStaleSession1 = resolve;
      });
      return new Response(JSON.stringify({ code: 'UNAUTHENTICATED' }), { status: 401 });
    }
    if (url.includes('/drainable-get')) {
      await new Promise<void>((resolve) => {
        releaseDrainable = resolve;
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.includes('/hung-get')) {
      await new Promise<void>((resolve) => {
        releaseHung = resolve;
      });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    if (url.endsWith('/auth/csrf')) {
      return new Response(JSON.stringify({ csrf_token: 'csrf-prelogin' }), { status: 200 });
    }
    if (url.endsWith('/auth/sessions')) {
      return new Response(
        JSON.stringify({
          csrf_token: 'csrf-session-2',
          user: {
            id: 'u-2',
            display_name: 'Learner 2',
            email: 'learner2@example.invalid',
            status: 'active',
            roles: ['student'],
            permissions: [],
            admin_roles: [],
            must_change_password: false,
            version: 1,
            created_at: '2026-10-01T00:00:00Z',
          },
        }),
        { status: 201 },
      );
    }
    if (url.includes('/session-2-post')) {
      observedPostCsrf = new Headers(init?.headers).get('X-CSRF-Token') ?? '';
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return new Response(JSON.stringify({ code: 'UNAUTHENTICATED' }), { status: 401 });
  });

  try {
    endSessionLogout();
    assert.equal(isSessionLogoutInProgress(), false);
    assert.equal(isSessionLogoutTransitionActive(), false);

    // 1. Start a slow request in Session 1, then log out and quickly log into Session 2
    const staleReq = request('/stale-session-1').catch((err) => err);
    await new Promise((resolve) => setTimeout(resolve, 10));

    beginSessionLogout();
    assert.equal(isSessionLogoutInProgress(), true);
    assert.equal(isSessionLogoutTransitionActive(), true);

    finishSessionLogoutTransition();
    assert.equal(isSessionLogoutInProgress(), true);
    assert.equal(isSessionLogoutTransitionActive(), false);

    await login({ email: 'learner2@example.invalid', password: 'ValidPassword123!' });
    assert.equal(isSessionLogoutInProgress(), false);
    assert.equal(isSessionLogoutTransitionActive(), false);

    // Stale Session-1 401 arrives AFTER Session-2 login: MUST NOT fire expired or clear Session-2 CSRF
    releaseStaleSession1?.();
    await staleReq;
    assert.deepEqual(events, []);

    await request('/session-2-post', { method: 'POST', body: {} });
    assert.equal(observedPostCsrf, 'csrf-session-2');

    // Genuine Session-2 401 STILL fires fluentduo:expired
    await assert.rejects(() => request('/session-2-expired'));
    assert.deepEqual(events, ['fluentduo:expired']);

    // 2. waitForInFlightRequests drains active session GETs cleanly before logout DELETE
    let drained = false;
    const drainable = request('/drainable-get').then(() => {
      drained = true;
    });
    const waitPromise = waitForInFlightRequests(500);
    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.equal(drained, false);
    releaseDrainable?.();
    await waitPromise;
    await drainable;
    assert.equal(drained, true);

    // 3. Hung request respects waitForInFlightRequests timeout bound
    const hung = request('/hung-get').catch(() => undefined);
    const start = Date.now();
    await waitForInFlightRequests(30);
    assert.ok(Date.now() - start < 500);
    releaseHung?.();
    await hung;
  } finally {
    endSessionLogout();
    clearSessionToken();
    if (originalWindow) {
      Object.defineProperty(globalThis, 'window', originalWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  }
});

test('ClassroomWebRtcController serializes disconnect after in-flight join/heartbeat, skips orphan leave on failed join, and stops screen share if resolved after disconnect', async () => {
  const makePeer = () =>
    ({
      signalingState: 'stable',
      connectionState: 'new',
      iceConnectionState: 'new',
      localDescription: null,
      remoteDescription: null,
      getSenders: () => [],
      addTrack: () => undefined,
      close() {},
    }) as unknown as RTCPeerConnection;

  // 1. Disconnecting while join is in flight waits for join before sending leave
  const joinOrder: string[] = [];
  let releaseJoin: (() => void) | undefined;
  const ctrlJoinRace = new ClassroomWebRtcController({
    lessonId: 'lesson-1',
    role: 'student',
    iceServers: [],
    sendSignal: async () => undefined,
    sendPresence: async (action) => {
      joinOrder.push(`${action}:start`);
      if (action === 'join') {
        await new Promise<void>((resolve) => {
          releaseJoin = resolve;
        });
      }
      joinOrder.push(`${action}:end`);
    },
    peerFactory: makePeer,
    heartbeatIntervalMs: 15,
  });
  const connectP = ctrlJoinRace.connect();
  await Promise.resolve();
  const disconnectP = ctrlJoinRace.disconnect();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(joinOrder, ['join:start']);
  releaseJoin?.();
  await Promise.all([connectP, disconnectP]);
  assert.deepEqual(joinOrder, ['join:start', 'join:end', 'leave:start', 'leave:end']);
  assert.equal(ctrlJoinRace.isJoined(), false);

  // 2. Failed join never marks isJoined=true and never sends orphan leave
  const failedJoinActions: string[] = [];
  const ctrlFailedJoin = new ClassroomWebRtcController({
    lessonId: 'lesson-1',
    role: 'teacher',
    iceServers: [],
    sendSignal: async () => undefined,
    sendPresence: async (action) => {
      failedJoinActions.push(action);
      if (action === 'join') throw new Error('503');
    },
    peerFactory: makePeer,
    heartbeatIntervalMs: 60_000,
  });
  await assert.rejects(() => ctrlFailedJoin.connect());
  assert.equal(ctrlFailedJoin.isJoined(), false);
  await ctrlFailedJoin.disconnect();
  assert.deepEqual(failedJoinActions, ['join']);

  // 3. In-flight heartbeat completes before disconnect sends leave
  const hbOrder: string[] = [];
  let releaseHb: (() => void) | undefined;
  const ctrlHbRace = new ClassroomWebRtcController({
    lessonId: 'lesson-1',
    role: 'student',
    iceServers: [],
    sendSignal: async () => undefined,
    sendPresence: async (action) => {
      hbOrder.push(`${action}:start`);
      if (action === 'heartbeat') {
        await new Promise<void>((resolve) => {
          releaseHb = resolve;
        });
      }
      hbOrder.push(`${action}:end`);
    },
    peerFactory: makePeer,
    heartbeatIntervalMs: 15,
  });
  await ctrlHbRace.connect();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.ok(releaseHb, 'Expected heartbeat to be in flight');
  const disconnectHbP = ctrlHbRace.disconnect();
  await new Promise((resolve) => setTimeout(resolve, 15));
  assert.deepEqual(hbOrder, ['join:start', 'join:end', 'heartbeat:start']);
  releaseHb();
  await disconnectHbP;
  assert.deepEqual(hbOrder, [
    'join:start',
    'join:end',
    'heartbeat:start',
    'heartbeat:end',
    'leave:start',
    'leave:end',
  ]);

  // 4. Screen share resolving after disconnect() stops tracks immediately and creates no peer/signal
  let peerCreates = 0;
  let signalCalls = 0;
  let trackStopped = false;
  let resolveDisplay: ((stream: MediaStream) => void) | undefined;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      mediaDevices: {
        getDisplayMedia: () =>
          new Promise<MediaStream>((resolve) => {
            resolveDisplay = resolve;
          }),
      },
    },
  });
  try {
    const ctrlShare = new ClassroomWebRtcController({
      lessonId: 'lesson-1',
      role: 'student',
      iceServers: [],
      sendSignal: async () => {
        signalCalls += 1;
      },
      sendPresence: async () => undefined,
      peerFactory: () => {
        peerCreates += 1;
        return makePeer();
      },
      heartbeatIntervalMs: 60_000,
    });
    const shareP = ctrlShare.startScreenShare();
    await ctrlShare.disconnect();
    const fakeTrack = {
      kind: 'video',
      readyState: 'live',
      enabled: true,
      onended: null,
      stop() {
        trackStopped = true;
      },
    } as unknown as MediaStreamTrack;
    resolveDisplay?.({
      getVideoTracks: () => [fakeTrack],
      getTracks: () => [fakeTrack],
    } as unknown as MediaStream);
    const result = await shareP;
    assert.equal(result, null);
    assert.equal(trackStopped, true);
    assert.equal(peerCreates, 0);
    assert.equal(signalCalls, 0);
  } finally {
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator);
    } else {
      Reflect.deleteProperty(globalThis, 'navigator');
    }
  }
});

test('UAT-ISS-04: resolveProgressRoadmapKpi shows PCE roadmap progress instead of contradictory "Chưa có lộ trình"', () => {
  const baseMetrics = {
    overallDelta: 12,
    completedGoals: 0,
    totalGoals: 0,
    priorCompletedGoals: 0,
  };

  // 1. Legacy plan goals still take precedence
  const legacy = resolveProgressRoadmapKpi(
    { ...baseMetrics, completedGoals: 3, totalGoals: 5 },
    null,
  );
  assert.equal(legacy.value, '3/5 mục tiêu');
  assert.equal(legacy.subtitle, 'Đang đi đúng hướng');

  // 2. PCE approved module with lessons -> displays stage + delivered/total lessons + CEFR pair
  const pceWithLessons = {
    framework: {
      entry_cefr: 'B1',
      target_cefr: 'B2',
      roadmap: {
        module_outlines: [
          { module_index: 1, title: 'Chặng 1', target_cefr: 'B1' },
          { module_index: 2, title: 'Chặng 2', target_cefr: 'B2' },
        ],
      },
    },
    modules: [
      {
        module_index: 1,
        status: 'approved',
        lessons: [
          { id: 'l1', status: 'delivered' },
          { id: 'l2', status: 'approved' },
          { id: 'l3', status: 'outlined' },
        ],
      },
    ],
  } as unknown as PceRoadmapResponse;
  const fromPceLessons = resolveProgressRoadmapKpi(baseMetrics, pceWithLessons);
  assert.equal(fromPceLessons.value, 'Chặng 1 · 1/3 bài');
  assert.equal(fromPceLessons.subtitle, 'Lộ trình B1 → B2 · Đang đi đúng hướng');

  // 3. PCE framework with outlines only (pending approval)
  const pceOutlineOnly = {
    framework: {
      entry_cefr: 'A2',
      target_cefr: 'B1',
      roadmap: {
        module_outlines: [
          { module_index: 1, title: 'Nền tảng giao tiếp', target_cefr: 'A2' },
          { module_index: 2, title: 'Phản xạ tình huống', target_cefr: 'B1' },
          { module_index: 3, title: 'Trình bày chuyên đề', target_cefr: 'B1' },
        ],
      },
    },
    modules: [],
  } as unknown as PceRoadmapResponse;
  const fromOutline = resolveProgressRoadmapKpi(
    { ...baseMetrics, overallDelta: null },
    pceOutlineOnly,
  );
  assert.equal(fromOutline.value, '3 chặng · A2 → B1');
  assert.equal(fromOutline.subtitle, 'Lộ trình A2 → B1 · Chờ duyệt');

  // 4. Truly no roadmap at all -> subtitle does NOT contradict with "Đang đi đúng hướng"
  const empty = resolveProgressRoadmapKpi(baseMetrics, null);
  assert.equal(empty.value, 'Chưa có lộ trình');
  assert.equal(empty.subtitle, 'Chờ giáo viên thiết lập lộ trình');
});

test('UAT-ISS-05: computeLivePresenceSeconds ticks live while joined and stops once left', () => {
  const baseMs = Date.parse('2026-12-10T08:00:00.000Z');

  // Active joined event with 0 server seconds yet -> ticks elapsed seconds live
  const active = computeLivePresenceSeconds({
    serverTotalSeconds: 0,
    events: [{ role: 'student', event_type: 'joined', occurred_at: '2026-12-10T08:00:00.000Z' }],
    role: 'student',
    nowMs: baseMs + 12_400,
  });
  assert.equal(active.active, true);
  assert.equal(active.seconds, 12);

  // Left event stops live ticking and stays at serverTotalSeconds
  const left = computeLivePresenceSeconds({
    serverTotalSeconds: 185,
    events: [
      { role: 'student', event_type: 'joined', occurred_at: '2026-12-10T08:00:00.000Z' },
      { role: 'student', event_type: 'left', occurred_at: '2026-12-10T08:03:05.000Z' },
    ],
    role: 'student',
    nowMs: baseMs + 250_000,
  });
  assert.equal(left.active, false);
  assert.equal(left.seconds, 185);

  // Local fallback before attendance GET has returned the joined event
  const localFallback = computeLivePresenceSeconds({
    serverTotalSeconds: 0,
    events: [],
    role: 'student',
    localActiveSinceMs: baseMs,
    nowMs: baseMs + 7_000,
  });
  assert.equal(localFallback.active, true);
  assert.equal(localFallback.seconds, 7);

  // Stale heartbeat beyond 95s grace window is no longer considered active
  const stale = computeLivePresenceSeconds({
    serverTotalSeconds: 60,
    events: [{ role: 'teacher', event_type: 'heartbeat', occurred_at: '2026-12-10T08:00:00.000Z' }],
    role: 'teacher',
    nowMs: baseMs + 120_000,
  });
  assert.equal(stale.active, false);
  assert.equal(stale.seconds, 60);

  // Client clock slightly behind server clock (negative delta) still stays active and never drops below baseSeconds
  const behindClock = computeLivePresenceSeconds({
    serverTotalSeconds: 15,
    events: [{ role: 'student', event_type: 'joined', occurred_at: '2026-12-10T08:00:10.000Z' }],
    role: 'student',
    localActiveSinceMs: baseMs + 10_000,
    nowMs: baseMs + 4_000,
  });
  assert.equal(behindClock.active, true);
  assert.equal(behindClock.seconds, 15);

  // Early preview before official attendance window (starts_at - 15m) stays at 0 and inactive
  const attendanceStartsAtMs = Date.parse('2026-12-10T09:45:00.000Z');
  const attendanceEndsAtMs = Date.parse('2026-12-10T11:30:00.000Z');
  const earlyPreview = computeLivePresenceSeconds({
    serverTotalSeconds: 0,
    events: [],
    role: 'student',
    localActiveSinceMs: Date.parse('2026-12-10T07:00:00.000Z'),
    nowMs: Date.parse('2026-12-10T07:10:00.000Z'),
    attendanceStartsAtMs,
    attendanceEndsAtMs,
  });
  assert.equal(earlyPreview.active, false);
  assert.equal(earlyPreview.seconds, 0);

  // Staying continuously across starts_at - 15m only counts seconds from attendanceStartsAtMs onward
  const crossedIntoWindow = computeLivePresenceSeconds({
    serverTotalSeconds: 0,
    events: [],
    role: 'student',
    localActiveSinceMs: Date.parse('2026-12-10T09:30:00.000Z'),
    nowMs: Date.parse('2026-12-10T09:45:25.000Z'),
    attendanceStartsAtMs,
    attendanceEndsAtMs,
  });
  assert.equal(crossedIntoWindow.active, true);
  assert.equal(crossedIntoWindow.seconds, 25);
});

test('localDateTimeInTimezone and defaultFutureDueLocal convert accurately across timezones', () => {
  // 2026-12-15T21:00 in Asia/Ho_Chi_Minh (+07:00) = 2026-12-15T14:00:00.000Z
  assert.equal(
    new Date(localDateTimeInTimezone('2026-12-15T21:00:00', 'Asia/Ho_Chi_Minh')).toISOString(),
    '2026-12-15T14:00:00.000Z',
  );
  // 2026-12-15T21:00 in Asia/Tokyo (+09:00) = 2026-12-15T12:00:00.000Z
  assert.equal(
    new Date(localDateTimeInTimezone('2026-12-15T21:00:00', 'Asia/Tokyo')).toISOString(),
    '2026-12-15T12:00:00.000Z',
  );
  // 2026-12-15T21:00 in America/New_York (EST -05:00 in December) = 2026-12-16T02:00:00.000Z
  assert.equal(
    new Date(localDateTimeInTimezone('2026-12-15T21:00:00', 'America/New_York')).toISOString(),
    '2026-12-16T02:00:00.000Z',
  );
  assert.ok(Number.isNaN(localDateTimeInTimezone('invalid', 'Asia/Ho_Chi_Minh')));
  // Invalid calendar dates and out-of-range times must return NaN (never silently roll over to March)
  assert.ok(Number.isNaN(localDateTimeInTimezone('2026-02-31T21:00:00', 'Asia/Ho_Chi_Minh')));
  assert.ok(Number.isNaN(localDateTimeInTimezone('2026-13-01T10:00:00', 'Asia/Ho_Chi_Minh')));
  assert.ok(Number.isNaN(localDateTimeInTimezone('2026-12-15T25:00:00', 'Asia/Ho_Chi_Minh')));
  // America/New_York EDT (summer, UTC-4)
  assert.equal(
    new Date(localDateTimeInTimezone('2026-07-15T21:00:00', 'America/New_York')).toISOString(),
    '2026-07-16T01:00:00.000Z',
  );

  const nowMs = Date.parse('2026-12-10T10:00:00.000Z');
  assert.equal(defaultFutureDueLocal(3, 21, 'Asia/Ho_Chi_Minh', nowMs), '2026-12-13T21:00');
  // At 2026-12-10T23:30Z, Tokyo (+9) is already 2026-12-11 -> +3 days = 2026-12-14T21:00
  assert.equal(
    defaultFutureDueLocal(3, 21, 'Asia/Tokyo', Date.parse('2026-12-10T23:30:00.000Z')),
    '2026-12-14T21:00',
  );
  // Edge cases: non-positive, fractional, or non-finite daysAhead stay safely in the future
  assert.equal(defaultFutureDueLocal(0, 21, 'Asia/Tokyo', nowMs), '2026-12-11T21:00');
  assert.equal(defaultFutureDueLocal(-5, 21, 'Asia/Tokyo', nowMs), '2026-12-11T21:00');
  assert.equal(defaultFutureDueLocal(2.9, 21, 'Asia/Ho_Chi_Minh', nowMs), '2026-12-12T21:00');
  assert.equal(
    defaultFutureDueLocal(Number.NaN, 21, 'Asia/Ho_Chi_Minh', nowMs),
    '2026-12-13T21:00',
  );
  // Works both without :ss suffix (raw datetime-local value) and with explicit :ss suffix
  assert.equal(
    new Date(localDateTimeInTimezone('2027-06-15T18:00', 'Asia/Tokyo')).toISOString(),
    '2027-06-15T09:00:00.000Z',
  );
  assert.equal(
    new Date(localDateTimeInTimezone('2027-06-15T18:00:30', 'Asia/Tokyo')).toISOString(),
    '2027-06-15T09:00:30.000Z',
  );
  assert.ok(Number.isNaN(localDateTimeInTimezone('', 'Asia/Tokyo')));
  assert.match(timezoneDisplayLabel('Asia/Tokyo', new Date(nowMs)), /^Asia\/Tokyo \(GMT\+9\)$/);

  // DST boundaries and midnight edge cases
  assert.equal(
    new Date(localDateTimeInTimezone('2027-03-14T01:30', 'America/New_York')).toISOString(),
    '2027-03-14T06:30:00.000Z',
  );
  assert.equal(
    new Date(localDateTimeInTimezone('2027-03-14T02:30', 'America/New_York')).toISOString(),
    '2027-03-14T07:30:00.000Z',
  );
  assert.equal(
    new Date(localDateTimeInTimezone('2027-11-07T01:30', 'America/New_York')).toISOString(),
    '2027-11-07T05:30:00.000Z',
  );
  assert.equal(
    new Date(localDateTimeInTimezone('2027-06-15T00:05', 'Asia/Tokyo')).toISOString(),
    '2027-06-14T15:05:00.000Z',
  );
});

test('RevisionForm, AI assignment, manual/template assignment, and exam assign forms respect viewer timezone cleanly', () => {
  const submissionHistorySrc = readFileSync(
    path.join(import.meta.dirname, '..', 'src', 'submission-history.tsx'),
    'utf8',
  );
  assert.doesNotMatch(submissionHistorySrc, /\bvietnamDateTime\b/);
  assert.doesNotMatch(submissionHistorySrc, /Giờ Việt Nam/);
  assert.match(submissionHistorySrc, /defaultFutureDueLocal\(3, 21, viewerTimezone\)/);
  assert.match(submissionHistorySrc, /localDateTimeInTimezone\(due, viewerTimezone\)/);
  assert.match(submissionHistorySrc, /help=\{timezoneDisplayLabel\(viewerTimezone\)\}/);

  const aiAssistantSrc = readFileSync(
    path.join(import.meta.dirname, '..', 'src', 'ai-assistant.tsx'),
    'utf8',
  );
  assert.doesNotMatch(aiAssistantSrc, /\bvietnamDateTime\b/);
  assert.doesNotMatch(aiAssistantSrc, /defaultVietnamDateTimeLocal/);
  assert.doesNotMatch(aiAssistantSrc, /Hạn nộp \(giờ Việt Nam\)/);
  assert.match(
    aiAssistantSrc,
    /defaultFutureDueLocal\(output\.suggested_due_days, 21, viewerTimezone\)/,
  );
  assert.match(aiAssistantSrc, /localDateTimeInTimezone\(editedDue, viewerTimezone\)/);
  assert.match(aiAssistantSrc, /help=\{timezoneDisplayLabel\(viewerTimezone\)\}/);

  const learningSrc = readFileSync(
    path.join(import.meta.dirname, '..', 'src', 'learning.tsx'),
    'utf8',
  );
  assert.doesNotMatch(learningSrc, /\bvietnamDateTime\b/);
  assert.doesNotMatch(learningSrc, /localDateTimeInTimezone\([^)]*\+\s*':00'/);

  const teacherLibrarySrc = readFileSync(
    path.join(import.meta.dirname, '..', 'src', 'teacher-library.tsx'),
    'utf8',
  );
  assert.doesNotMatch(teacherLibrarySrc, /\bvietnamDateTime\b/);
  assert.doesNotMatch(teacherLibrarySrc, /localDateTimeInTimezone\([^)]*\+\s*':00'/);

  const examGenSrc = readFileSync(
    path.join(import.meta.dirname, '..', 'src', 'exams', 'teacher-exam-generator-page.tsx'),
    'utf8',
  );
  assert.doesNotMatch(examGenSrc, /new Date\(assignDueAt\)/);
  assert.match(examGenSrc, /localDateTimeInTimezone\(assignDueAt, viewerTimezone\)/);
  assert.match(examGenSrc, /help=\{timezoneDisplayLabel\(viewerTimezone\)\}/);
});

test('isValidProgressTimeline and buildTimelineSeriesData safely handle malformed payloads without crashing', () => {
  assert.equal(isValidProgressTimeline(null), false);
  assert.equal(isValidProgressTimeline(undefined), false);
  assert.equal(isValidProgressTimeline({ items: [], next_cursor: null }), false);
  assert.equal(
    isValidProgressTimeline({
      points: [],
      total_study_hours: 4.5,
      total_completed_lessons: 3,
    }),
    true,
  );
  const degraded = buildTimelineSeriesData({
    items: [],
  } as unknown as ProgressTimelineOutput);
  assert.deepEqual(degraded.points, []);
  assert.equal(degraded.hasEnoughPoints, false);
  assert.equal(degraded.totalStudyHoursLabel, '0 giờ');
});

test('resolveNotificationDeepLink rewrites legacy /bai-tap/:id to valid /teacher/hoc-vien/bai-tap/:id for teachers', () => {
  const teacherDetail = resolveNotificationDeepLink(
    { action_url: '/bai-tap/abc-123', entity_type: 'assignment' },
    'teacher',
  );
  assert.equal(teacherDetail?.to, '/teacher/hoc-vien/bai-tap/abc-123');
  const teacherList = resolveNotificationDeepLink(
    { action_url: '/bai-tap', entity_type: 'assignment' },
    'teacher',
  );
  assert.equal(teacherList?.to, '/teacher/bai-tap');
  const studentDetail = resolveNotificationDeepLink(
    { action_url: '/bai-tap/abc-123', entity_type: 'assignment' },
    'student',
  );
  assert.equal(studentDetail?.to, '/student/bai-tap/abc-123');
});

test('RETEST-ISS-02: teacher timeline auto-scroll prioritizes live/evening lessons, counts periods, and computes clamped scrollLeft', () => {
  const window7to21 = { startHour: 7, endHour: 21 };

  // 1. Live evening lesson (19:57–20:57 VN = 12:57–13:57Z) at 20:25 VN overrides morning/afternoon lessons on other days
  const liveEveningHour = computeInitialTimelineScrollHour({
    timelineWindow: window7to21,
    lessons: [
      {
        status: 'scheduled',
        starts_at: '2026-12-11T03:00:00.000Z', // 10:00 VN
        ends_at: '2026-12-11T04:00:00.000Z',
      },
      {
        status: 'scheduled',
        starts_at: '2026-12-12T08:00:00.000Z', // 15:00 VN
        ends_at: '2026-12-12T09:00:00.000Z',
      },
      {
        status: 'scheduled',
        starts_at: '2026-12-10T12:57:00.000Z', // 19:57 VN (live!)
        ends_at: '2026-12-10T13:57:00.000Z',
      },
    ],
    includesToday: true,
    todayKey: '2026-12-10',
    nowMs: Date.parse('2026-12-10T13:25:00.000Z'), // 20:25 VN
    nowMin: 20 * 60 + 25,
    visibleHours: 6.5,
  });
  assert.equal(liveEveningHour, 14.5);

  // 2. Evening-only week scrolls to evening window instead of staying stuck at 07:00
  const eveningOnlyHour = computeInitialTimelineScrollHour({
    timelineWindow: window7to21,
    lessons: [
      {
        status: 'completed',
        starts_at: '2026-12-08T12:57:00.000Z', // 19:57 VN
        ends_at: '2026-12-08T13:57:00.000Z',
      },
    ],
    includesToday: false,
    todayKey: '2026-12-10',
    nowMs: Date.parse('2026-12-10T02:00:00.000Z'),
    nowMin: 9 * 60,
    visibleHours: 6,
  });
  assert.equal(eveningOnlyHour, 15);

  // 3. Morning-only lessons stay at 07:00
  const morningHour = computeInitialTimelineScrollHour({
    timelineWindow: window7to21,
    lessons: [
      {
        status: 'scheduled',
        starts_at: '2026-12-11T01:00:00.000Z', // 08:00 VN
        ends_at: '2026-12-11T02:00:00.000Z',
      },
    ],
    includesToday: false,
    todayKey: '2026-12-10',
    nowMs: Date.parse('2026-12-10T02:00:00.000Z'),
    nowMin: 9 * 60,
    visibleHours: 6,
  });
  assert.equal(morningHour, 7);

  // 4. Period counts ignore cancelled lessons
  const counts = countLessonsByTimelinePeriod([
    { status: 'scheduled', starts_at: '2026-12-11T03:00:00.000Z' }, // 10:00 VN -> morning
    { status: 'cancelled', starts_at: '2026-12-11T04:00:00.000Z' }, // ignored
    { status: 'scheduled', starts_at: '2026-12-12T08:00:00.000Z' }, // 15:00 VN -> afternoon
    { status: 'scheduled', starts_at: '2026-12-10T12:57:00.000Z' }, // 19:57 VN -> evening
    { status: 'completed', starts_at: '2026-12-08T12:57:00.000Z' }, // 19:57 VN -> evening
  ]);
  assert.deepEqual(counts, { morning: 1, afternoon: 1, evening: 2 });

  // 5. ScrollLeft clamping and period resolution
  assert.equal(computeTimelineScrollLeft(7, window7to21, 1736, 804), 0);
  assert.equal(computeTimelineScrollLeft(17, window7to21, 1736, 804), 932);
  assert.equal(computeTimelineScrollLeft(12, window7to21, 1736, 804), 620);
  assert.equal(resolveActiveTimelinePeriod(0, 1736, 804, window7to21), 'morning');
  assert.equal(resolveActiveTimelinePeriod(620, 1736, 804, window7to21), 'afternoon');
  assert.equal(resolveActiveTimelinePeriod(932, 1736, 804, window7to21), 'evening');

  // 6. Period quick-jump buttons land on 3 distinct non-colliding stops across 1024px–1600px viewports (both 14h & 16h windows)
  const window7to23 = { startHour: 7, endHour: 23 };
  for (const [win, trackW, viewW] of [
    [window7to21, 1330, 550],
    [window7to21, 1330, 792],
    [window7to21, 1330, 926],
    [window7to21, 1330, 1086],
    [window7to21, 1330, 1230],
    [window7to23, 1332, 792],
    [window7to23, 1332, 926],
  ] as const) {
    const mLeft = computePeriodJumpScrollLeft('morning', win, trackW, viewW);
    const aLeft = computePeriodJumpScrollLeft('afternoon', win, trackW, viewW);
    const eLeft = computePeriodJumpScrollLeft('evening', win, trackW, viewW);
    assert.ok(
      mLeft < aLeft && aLeft < eLeft,
      `Expected distinct stops for ${trackW}/${viewW}, got ${mLeft}, ${aLeft}, ${eLeft}`,
    );
    assert.equal(resolveActiveTimelinePeriod(mLeft, trackW, viewW, win), 'morning');
    assert.equal(resolveActiveTimelinePeriod(aLeft, trackW, viewW, win), 'afternoon');
    assert.equal(resolveActiveTimelinePeriod(eLeft, trackW, viewW, win), 'evening');
  }
});

test('RETEST-ISS-03: resolveDashboardLiveLesson detects [starts_at - 15m, ends_at) and prefers live over opening_soon', () => {
  const liveLesson = {
    id: 'live-1',
    status: 'scheduled' as const,
    starts_at: '2026-12-10T12:57:00.000Z',
    ends_at: '2026-12-10T13:57:00.000Z',
  };
  const soonLesson = {
    id: 'soon-1',
    status: 'scheduled' as const,
    starts_at: '2026-12-10T13:35:00.000Z',
    ends_at: '2026-12-10T14:35:00.000Z',
  };

  // Before T-15m -> null
  assert.equal(
    resolveDashboardLiveLesson([liveLesson], Date.parse('2026-12-10T12:41:59.000Z')),
    null,
  );
  // At T-15m -> opening_soon
  assert.deepEqual(
    resolveDashboardLiveLesson([liveLesson], Date.parse('2026-12-10T12:42:00.000Z')),
    { lesson: liveLesson, phase: 'opening_soon' },
  );
  // During lesson -> live (even when soonLesson appears earlier in array)
  assert.deepEqual(
    resolveDashboardLiveLesson([soonLesson, liveLesson], Date.parse('2026-12-10T13:24:00.000Z')),
    { lesson: liveLesson, phase: 'live' },
  );
  // At exact ends_at -> null
  assert.equal(
    resolveDashboardLiveLesson([liveLesson], Date.parse('2026-12-10T13:57:00.000Z')),
    null,
  );
  // Cancelled or completed -> null
  assert.equal(
    resolveDashboardLiveLesson(
      [
        { ...liveLesson, status: 'cancelled' },
        { ...liveLesson, status: 'completed' },
      ],
      Date.parse('2026-12-10T13:24:00.000Z'),
    ),
    null,
  );
});

test('RETEST-ISS-04: ClassroomScratchpad stacks all 3 vocab inputs full-width 1-column to prevent placeholder clipping at 1280px', () => {
  const scratchpadSrc = readFileSync(
    path.join(import.meta.dirname, '..', 'src', 'classroom-scratchpad.tsx'),
    'utf8',
  );
  assert.doesNotMatch(scratchpadSrc, /grid-cols-1 gap-2 xl:grid-cols-2/);
  assert.match(scratchpadSrc, /placeholder="Từ \/ cụm từ \(vd: follow up\)"/);
  assert.match(scratchpadSrc, /placeholder="Nghĩa \(không bắt buộc\)"/);
  assert.match(scratchpadSrc, /placeholder="Câu ví dụ ngắn \(không bắt buộc\)"/);
  const gridMatch = scratchpadSrc.match(
    /<div className="grid grid-cols-1 gap-2">([\s\S]*?)<\/div>/,
  );
  assert.ok(gridMatch?.[1], 'Expected stacked 1-column vocab grid');
  assert.match(gridMatch[1], /placeholder="Câu ví dụ ngắn \(không bắt buộc\)"/);
});

test('RETEST-ISS-05: shouldShowDeliveredTimestamp suppresses duplicate minute labels while keeping delayed reminders', () => {
  const fmt = (iso: string) => iso.slice(0, 16);
  // Missing delivered_at -> false
  assert.equal(shouldShowDeliveredTimestamp('2026-12-10T13:33:00.000Z', null, fmt), false);
  // Exact same timestamp (instant notification) -> false
  assert.equal(
    shouldShowDeliveredTimestamp('2026-12-10T13:33:12.000Z', '2026-12-10T13:33:12.000Z', fmt),
    false,
  );
  // Different seconds in the same displayed minute -> false
  assert.equal(
    shouldShowDeliveredTimestamp('2026-12-10T13:33:00.000Z', '2026-12-10T13:33:48.000Z', fmt),
    false,
  );
  // Delayed scheduled reminder in a later minute -> true
  assert.equal(
    shouldShowDeliveredTimestamp('2026-12-10T13:33:00.000Z', '2026-12-10T13:35:00.000Z', fmt),
    true,
  );
});
