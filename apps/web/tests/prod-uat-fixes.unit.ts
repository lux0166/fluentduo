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
  isSessionLogoutInProgress,
  login,
  registerPreLogoutHook,
  request,
  runPreLogoutHooks,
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
