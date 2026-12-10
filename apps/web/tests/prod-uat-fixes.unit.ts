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
import { reconcileScratchpadLoad, type ScratchpadState } from '../src/classroom-scratchpad';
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
