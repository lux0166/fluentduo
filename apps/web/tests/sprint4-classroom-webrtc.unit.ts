import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import {
  CLASSROOM_COLLAB_CHANNEL,
  ClassroomWebRtcController,
  formatLessonTimer,
  isTransientSignalError,
  normalizeIceServers,
  resolveClassroomConnectionMode,
  resolveQuickChatThread,
  shouldInitiateOffer,
  type WebRtcPeerFactory,
} from '../src/classroom-webrtc';
import {
  mergeScratchpadRemoteUpdate,
  validateScratchpadVocabItem,
  type ScratchpadState,
} from '../src/classroom-scratchpad';
import {
  createEnrollmentHandoffNote,
  getChatUnreadCount,
  getClassroomScratchpad,
  getLessonAttendanceLog,
  getPublicTeacherAvailabilityPreview,
  getPublicTeacherReviews,
  getStudentCalendarFeedToken,
  issueClassroomToken,
  listEnrollmentHandoffNotes,
  putClassroomScratchpad,
  recordClassroomPresence,
  rotateStudentCalendarFeedToken,
  sendClassroomSignal,
  uploadChatAttachment,
} from '../src/classroom-booking-api';
import { clearSessionToken } from '../src/api';

test('WebRTC role initiation, ICE normalization, and connection mode handle webrtc_p2p null token/room_url', () => {
  assert.equal(shouldInitiateOffer('teacher'), true);
  assert.equal(shouldInitiateOffer('student'), false);

  const normalized = normalizeIceServers([
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: ['turn:turn.example.com:3478'], username: 'u', credential: 'p' },
  ]);
  assert.equal(normalized.length, 2);
  assert.equal(normalized[0]?.urls, 'stun:stun.l.google.com:19302');

  assert.equal(
    resolveClassroomConnectionMode(
      {
        mode: 'webrtc_p2p',
        provider: 'webrtc_p2p',
        room_url: null,
        token: null,
      },
      true,
    ),
    'webrtc_p2p',
  );
  assert.equal(
    resolveClassroomConnectionMode(
      {
        mode: 'webrtc_p2p',
        provider: 'webrtc_p2p',
        room_url: null,
        token: null,
      },
      false,
    ),
    'fallback',
  );
  assert.equal(
    resolveClassroomConnectionMode(
      {
        mode: 'livekit',
        provider: 'livekit',
        room_url: 'https://livekit.example.com/room',
        token: 'jwt-token',
      },
      true,
    ),
    'external_provider',
  );
});

test('formatLessonTimer displays pre-start countdown, live elapsed progress, and overtime accurately', () => {
  const start = '2026-12-10T10:00:00.000Z';
  const end = '2026-12-10T11:00:00.000Z';

  const before = formatLessonTimer(start, end, Date.parse('2026-12-10T09:50:30.000Z'));
  assert.equal(before.phase, 'upcoming');
  assert.match(before.label, /09:30/);

  const farEarly = formatLessonTimer(start, end, Date.parse('2026-12-10T06:30:00.000Z'));
  assert.equal(farEarly.phase, 'upcoming');
  assert.equal(farEarly.label, 'Bắt đầu sau 3 giờ 30 phút');

  const live = formatLessonTimer(start, end, Date.parse('2026-12-10T10:15:05.000Z'));
  assert.equal(live.phase, 'live');
  assert.match(live.label, /15:05/);
  assert.match(live.label, /60 phút/);

  const overtime = formatLessonTimer(start, end, Date.parse('2026-12-10T11:04:10.000Z'));
  assert.equal(overtime.phase, 'overtime');
  assert.match(overtime.label, /\+04:10/);
});

test('M-P1-17: resolveQuickChatThread matches exact (enrollment_id, teacher_id) including substitute and NEVER falls back to items[0]', () => {
  const threads = [
    { id: 't-other', enrollment_id: 'enr-other', teacher_id: 'tea-1' },
    { id: 't-mentor', enrollment_id: 'enr-1', teacher_id: 'tea-mentor' },
    { id: 't-sub', enrollment_id: 'enr-1', teacher_id: 'tea-sub' },
  ];

  assert.equal(resolveQuickChatThread(threads, 'enr-1', 'tea-sub')?.id, 't-sub');
  assert.equal(resolveQuickChatThread(threads, 'enr-1', 'tea-mentor')?.id, 't-mentor');
  // Never leak another enrollment or another teacher's thread via items[0]
  assert.equal(resolveQuickChatThread(threads, 'enr-missing', 'tea-1'), undefined);
  assert.equal(resolveQuickChatThread(threads, 'enr-1', 'tea-unmatched'), undefined);
});

test('ClassroomWebRtcController executes offer/answer signaling, ICE queueing, screen share track swap, and presence lifecycle', async () => {
  const sentSignals: Array<{ kind: string; payload: Record<string, unknown> }> = [];
  const presenceActions: string[] = [];

  class FakePeerConnection {
    signalingState: RTCSignalingState = 'stable';
    connectionState: RTCPeerConnectionState = 'new';
    iceConnectionState: RTCIceConnectionState = 'new';
    localDescription: RTCSessionDescriptionInit | null = null;
    remoteDescription: RTCSessionDescriptionInit | null = null;
    onicecandidate: ((event: { candidate: RTCIceCandidate | null }) => void) | null = null;
    ontrack: ((event: { streams: MediaStream[]; track: MediaStreamTrack }) => void) | null = null;
    onconnectionstatechange: (() => void) | null = null;
    oniceconnectionstatechange: (() => void) | null = null;
    onnegotiationneeded: (() => void) | null = null;
    addedIce: RTCIceCandidateInit[] = [];
    replacedTracks: Array<MediaStreamTrack | null> = [];
    senders: Array<{
      track: { kind: string; stop?: () => void } | null;
      replaceTrack: (t: MediaStreamTrack | null) => Promise<void>;
    }> = [];
    closed = false;

    addTrack(track: MediaStreamTrack) {
      const sender: {
        track: { kind: string; stop?: () => void } | null;
        replaceTrack: (next: MediaStreamTrack | null) => Promise<void>;
      } = {
        track: track as unknown as { kind: string },
        replaceTrack: async (next: MediaStreamTrack | null) => {
          sender.track = next as unknown as { kind: string } | null;
          this.replacedTracks.push(next);
        },
      };
      this.senders.push(sender);
      return sender as unknown as RTCRtpSender;
    }
    getSenders() {
      return this.senders as unknown as RTCRtpSender[];
    }
    async createOffer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'offer', sdp: 'v=0\r\nfake-offer' };
    }
    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'answer', sdp: 'v=0\r\nfake-answer' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit) {
      this.localDescription = desc;
      this.signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
    }
    async setRemoteDescription(desc: RTCSessionDescriptionInit) {
      this.remoteDescription = desc;
      this.signalingState = desc.type === 'offer' ? 'have-remote-offer' : 'stable';
    }
    async addIceCandidate(candidate: RTCIceCandidateInit) {
      this.addedIce.push(candidate);
    }
    close() {
      this.closed = true;
    }
  }

  let fakePc: FakePeerConnection | null = null;
  const peerFactory: WebRtcPeerFactory = () => {
    fakePc = new FakePeerConnection();
    return fakePc as unknown as RTCPeerConnection;
  };

  // Teacher side initiates offer when student joins
  const teacherCtrl = new ClassroomWebRtcController({
    lessonId: 'lesson-1',
    role: 'teacher',
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    sendSignal: async (kind, payload) => {
      sentSignals.push({ kind, payload });
    },
    sendPresence: async (action) => {
      presenceActions.push(action);
    },
    peerFactory,
    heartbeatIntervalMs: 60_000,
  });

  await teacherCtrl.connect();
  assert.deepEqual(presenceActions, ['join']);

  await teacherCtrl.handlePeerEvent({ action: 'join', role: 'student' });
  assert.equal(sentSignals[0]?.kind, 'offer');

  // Student side queues ICE received before offer and flushes after setRemoteDescription
  const studentSignals: Array<{ kind: string; payload: Record<string, unknown> }> = [];
  let studentPc: FakePeerConnection | null = null;
  const studentCtrl = new ClassroomWebRtcController({
    lessonId: 'lesson-1',
    role: 'student',
    iceServers: [],
    sendSignal: async (kind, payload) => {
      studentSignals.push({ kind, payload });
    },
    sendPresence: async () => undefined,
    peerFactory: () => {
      studentPc = new FakePeerConnection();
      return studentPc as unknown as RTCPeerConnection;
    },
    heartbeatIntervalMs: 60_000,
  });

  await studentCtrl.connect();
  assert.ok(studentPc, 'Expected student RTCPeerConnection to be created');
  const activeStudentPc: FakePeerConnection = studentPc;
  await studentCtrl.handleSignalEvent({
    kind: 'ice',
    payload: { candidate: { candidate: 'candidate:1 1 udp 1 127.0.0.1 9 typ host' } },
  });
  assert.equal(activeStudentPc.addedIce.length, 0);

  await studentCtrl.handleSignalEvent({
    kind: 'offer',
    payload: { sdp: { type: 'offer', sdp: 'v=0\r\nfake-offer' } },
  });
  assert.equal(activeStudentPc.addedIce.length, 1);
  assert.equal(studentSignals[0]?.kind, 'answer');

  // Screen share swap & revert on track ended
  const camTrack = { kind: 'video', enabled: true, readyState: 'live', stop: () => undefined };
  const screenTrack = {
    kind: 'video',
    enabled: true,
    readyState: 'live',
    onended: null as (() => void) | null,
    stop: () => undefined,
  };
  assert.ok(fakePc, 'Expected teacher RTCPeerConnection to be created');
  const activeTeacherPc: FakePeerConnection = fakePc;
  activeTeacherPc.addTrack(camTrack as unknown as MediaStreamTrack);
  await teacherCtrl.startScreenShare({
    getVideoTracks: () => [screenTrack],
    getTracks: () => [screenTrack],
  } as unknown as MediaStream);
  assert.equal(activeTeacherPc.replacedTracks.at(-1), screenTrack as unknown as MediaStreamTrack);

  screenTrack.onended?.();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(activeTeacherPc.replacedTracks.at(-1), camTrack as unknown as MediaStreamTrack);

  await teacherCtrl.disconnect();
  assert.equal(presenceActions.at(-1), 'leave');
  assert.equal(activeTeacherPc.closed, true);
  await studentCtrl.disconnect();
});

test('ClassroomWebRtcController creates fluentduo-collab RTCDataChannel on offerer, accepts it on answerer, exchanges messages, and cleans up on disconnect', async () => {
  class FakeDataChannel {
    label: string;
    readyState: RTCDataChannelState = 'connecting';
    onopen: (() => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: (() => void) | null = null;
    onmessage: ((event: { data: unknown }) => void) | null = null;
    sent: string[] = [];
    closed = false;

    constructor(label: string) {
      this.label = label;
    }

    send(data: string) {
      this.sent.push(data);
    }

    close() {
      this.closed = true;
      this.readyState = 'closed';
      this.onclose?.();
    }
  }

  class FakeDcPeerConnection {
    signalingState: RTCSignalingState = 'stable';
    connectionState: RTCPeerConnectionState = 'connected';
    iceConnectionState: RTCIceConnectionState = 'connected';
    localDescription: RTCSessionDescriptionInit | null = null;
    remoteDescription: RTCSessionDescriptionInit | null = null;
    onicecandidate: (() => void) | null = null;
    ontrack: (() => void) | null = null;
    ondatachannel: ((event: { channel: FakeDataChannel }) => void) | null = null;
    onconnectionstatechange: (() => void) | null = null;
    oniceconnectionstatechange: (() => void) | null = null;
    createdChannels: FakeDataChannel[] = [];

    createDataChannel(label: string) {
      const ch = new FakeDataChannel(label);
      this.createdChannels.push(ch);
      return ch as unknown as RTCDataChannel;
    }
    getSenders() {
      return [];
    }
    async createOffer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'offer', sdp: 'v=0\r\nfake' };
    }
    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'answer', sdp: 'v=0\r\nfake' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit) {
      this.localDescription = desc;
    }
    async setRemoteDescription(desc: RTCSessionDescriptionInit) {
      this.remoteDescription = desc;
    }
    async addIceCandidate() {
      return undefined;
    }
    close() {
      return undefined;
    }
  }

  let teacherPc: FakeDcPeerConnection | null = null;
  let studentPc: FakeDcPeerConnection | null = null;
  const teacherStates: boolean[] = [];
  const studentReceived: string[] = [];

  const teacherCtrl = new ClassroomWebRtcController({
    lessonId: 'lesson-dc',
    role: 'teacher',
    iceServers: [],
    sendSignal: async () => undefined,
    sendPresence: async () => undefined,
    peerFactory: () => {
      teacherPc = new FakeDcPeerConnection();
      return teacherPc as unknown as RTCPeerConnection;
    },
    onDataChannelStateChange: (open) => teacherStates.push(open),
  });

  const studentCtrl = new ClassroomWebRtcController({
    lessonId: 'lesson-dc',
    role: 'student',
    iceServers: [],
    sendSignal: async () => undefined,
    sendPresence: async () => undefined,
    peerFactory: () => {
      studentPc = new FakeDcPeerConnection();
      return studentPc as unknown as RTCPeerConnection;
    },
    onDataChannelMessage: (raw) => studentReceived.push(raw),
  });

  await teacherCtrl.connect();
  await studentCtrl.connect();
  assert.ok(teacherPc && studentPc);
  const tPc: FakeDcPeerConnection = teacherPc;
  const sPc: FakeDcPeerConnection = studentPc;

  // Teacher (offerer) creates fluentduo-collab channel; student (answerer) waits for ondatachannel
  assert.equal(tPc.createdChannels.length, 1);
  assert.equal(tPc.createdChannels[0]?.label, CLASSROOM_COLLAB_CHANNEL);
  assert.equal(sPc.createdChannels.length, 0);

  // Sending before open returns false
  assert.equal(teacherCtrl.isDataChannelOpen(), false);
  assert.equal(teacherCtrl.sendDataChannelMessage('{"type":"wb:clear"}'), false);

  const teacherCh = tPc.createdChannels[0];
  assert.ok(teacherCh);
  teacherCh.readyState = 'open';
  teacherCh.onopen?.();
  assert.equal(teacherCtrl.isDataChannelOpen(), true);
  assert.deepEqual(teacherStates, [true]);

  const studentCh = new FakeDataChannel(CLASSROOM_COLLAB_CHANNEL);
  studentCh.readyState = 'open';
  sPc.ondatachannel?.({ channel: studentCh });
  assert.equal(studentCtrl.isDataChannelOpen(), true);

  assert.equal(teacherCtrl.sendDataChannelMessage('{"type":"wb:stage","open":true}'), true);
  assert.deepEqual(teacherCh.sent, ['{"type":"wb:stage","open":true}']);

  studentCh.onmessage?.({ data: '{"type":"wb:stage","open":true}' });
  assert.deepEqual(studentReceived, ['{"type":"wb:stage","open":true}']);

  await teacherCtrl.disconnect();
  assert.equal(teacherCh.closed, true);
  assert.equal(teacherCtrl.isDataChannelOpen(), false);
  await studentCtrl.disconnect();
  assert.equal(studentCh.closed, true);
});

test('ClassroomWebRtcController retries transient 502/503 signaling failures without throwing unhandled rejections', async () => {
  assert.equal(isTransientSignalError({ status: 502, code: 'BAD_GATEWAY' }), true);
  assert.equal(isTransientSignalError({ status: 503, code: 'SERVICE_UNAVAILABLE' }), true);
  assert.equal(isTransientSignalError(new TypeError('Failed to fetch')), true);
  assert.equal(isTransientSignalError({ status: 403, code: 'FORBIDDEN' }), false);
  assert.equal(isTransientSignalError({ status: 404, code: 'NOT_FOUND' }), false);

  class MinimalPc {
    signalingState: RTCSignalingState = 'stable';
    connectionState: RTCPeerConnectionState = 'new';
    iceConnectionState: RTCIceConnectionState = 'new';
    localDescription: RTCSessionDescriptionInit | null = null;
    remoteDescription: RTCSessionDescriptionInit | null = null;
    getSenders() {
      return [];
    }
    async createOffer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'offer', sdp: 'v=0\r\nfake-offer' };
    }
    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'answer', sdp: 'v=0\r\nfake-answer' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit) {
      this.localDescription = desc;
      this.signalingState = desc.type === 'offer' ? 'have-local-offer' : 'stable';
    }
    async setRemoteDescription(desc: RTCSessionDescriptionInit) {
      this.remoteDescription = desc;
      this.signalingState = desc.type === 'offer' ? 'have-remote-offer' : 'stable';
    }
    async addIceCandidate() {
      return undefined;
    }
    close() {
      return undefined;
    }
  }

  // 1. Transient 502 then 503 on answer retries twice and succeeds on 3rd attempt with zero errors
  let answerAttempts = 0;
  const studentErrors: string[] = [];
  const studentCtrl = new ClassroomWebRtcController({
    lessonId: 'lesson-retry',
    role: 'student',
    iceServers: [],
    signalRetryDelaysMs: [1, 1],
    sendSignal: async (kind) => {
      if (kind === 'answer') {
        answerAttempts += 1;
        if (answerAttempts === 1)
          throw Object.assign(new Error('502 Bad Gateway'), { status: 502 });
        if (answerAttempts === 2)
          throw Object.assign(new Error('SERVICE_UNAVAILABLE'), {
            status: 503,
            code: 'SERVICE_UNAVAILABLE',
          });
      }
    },
    sendPresence: async () => undefined,
    peerFactory: () => new MinimalPc() as unknown as RTCPeerConnection,
    onError: (msg) => studentErrors.push(msg),
  });

  await studentCtrl.connect();
  await studentCtrl.handleSignalEvent({
    kind: 'offer',
    payload: { sdp: { type: 'offer', sdp: 'v=0\r\nfake-offer' } },
  });
  assert.equal(answerAttempts, 3);
  assert.deepEqual(studentErrors, []);
  await studentCtrl.disconnect();

  // 2. Persistent 503 on offer exhausts retries, notifies onError cleanly, and does NOT reject
  let offerAttempts = 0;
  const teacherErrors: string[] = [];
  const teacherCtrl = new ClassroomWebRtcController({
    lessonId: 'lesson-retry-fail',
    role: 'teacher',
    iceServers: [],
    initialPeerConnected: true,
    signalRetryDelaysMs: [1, 1],
    sendSignal: async (kind) => {
      if (kind === 'offer') {
        offerAttempts += 1;
        throw Object.assign(new Error('SERVICE_UNAVAILABLE'), {
          status: 503,
          code: 'SERVICE_UNAVAILABLE',
        });
      }
    },
    sendPresence: async () => undefined,
    peerFactory: () => new MinimalPc() as unknown as RTCPeerConnection,
    onError: (msg) => teacherErrors.push(msg),
  });

  await teacherCtrl.connect();
  assert.equal(offerAttempts, 3);
  assert.equal(teacherErrors.length, 1);
  assert.equal(/\b(P2P|WebRTC)\b/i.test(teacherErrors[0] ?? ''), false);

  // 3. Non-transient 403 fails fast without extra retries and without throwing
  let forbiddenAttempts = 0;
  const fastFailCtrl = new ClassroomWebRtcController({
    lessonId: 'lesson-403',
    role: 'student',
    iceServers: [],
    signalRetryDelaysMs: [1, 1],
    sendSignal: async (kind) => {
      if (kind === 'renegotiate') {
        forbiddenAttempts += 1;
        throw Object.assign(new Error('Forbidden'), { status: 403, code: 'FORBIDDEN' });
      }
    },
    sendPresence: async () => undefined,
    peerFactory: () => new MinimalPc() as unknown as RTCPeerConnection,
  });

  await fastFailCtrl.connect();
  await fastFailCtrl.reconnect();
  assert.equal(forbiddenAttempts, 1);

  await teacherCtrl.disconnect();
  await fastFailCtrl.disconnect();
});

test('hasActiveRemoteVideo rejects muted, ended, or missing video tracks even when remoteMedia reports video=true', async () => {
  registerHooks({
    load(url, context, nextLoad) {
      if (url.endsWith('.css')) {
        return { format: 'module', source: 'export {};', shortCircuit: true };
      }
      return nextLoad(url, context);
    },
  });
  const { hasActiveRemoteVideo } = await import('../src/classroom-room');

  const mutedTrack = { readyState: 'live', enabled: true, muted: true } as MediaStreamTrack;
  const endedTrack = { readyState: 'ended', enabled: true, muted: false } as MediaStreamTrack;
  const liveTrack = { readyState: 'live', enabled: true, muted: false } as MediaStreamTrack;

  assert.equal(
    hasActiveRemoteVideo(
      { getVideoTracks: () => [mutedTrack] },
      { audio: true, video: true, screen: false },
      true,
    ),
    false,
  );
  assert.equal(
    hasActiveRemoteVideo(
      { getVideoTracks: () => [endedTrack] },
      { audio: true, video: true, screen: false },
      true,
    ),
    false,
  );
  assert.equal(
    hasActiveRemoteVideo(
      { getVideoTracks: () => [] },
      { audio: true, video: true, screen: false },
      true,
    ),
    false,
  );
  assert.equal(
    hasActiveRemoteVideo(
      { getVideoTracks: () => [liveTrack] },
      { audio: true, video: true, screen: false },
      true,
    ),
    true,
  );
});

test('Classroom scratchpad merge applies newer remote updates cleanly and flags conflict if local edits are dirty', () => {
  const localClean: ScratchpadState = {
    shared_notes: 'Old note',
    vocab_items: [{ term: 'elaborate', meaning: 'giải thích rõ' }],
    version: 2,
    dirty: false,
  };
  const remoteNewer = {
    shared_notes: 'Updated by teacher',
    vocab_items: [
      { term: 'elaborate', meaning: 'giải thích rõ' },
      { term: 'concise', meaning: 'súc tích' },
    ],
    version: 3,
  };

  const mergedClean = mergeScratchpadRemoteUpdate(localClean, remoteNewer);
  assert.equal(mergedClean.conflict, false);
  assert.equal(mergedClean.state.version, 3);
  assert.equal(mergedClean.state.shared_notes, 'Updated by teacher');
  assert.equal(mergedClean.state.vocab_items.length, 2);

  const localDirty: ScratchpadState = { ...localClean, shared_notes: 'Unsaved local', dirty: true };
  const mergedDirty = mergeScratchpadRemoteUpdate(localDirty, remoteNewer);
  assert.equal(mergedDirty.conflict, true);
  assert.equal(mergedDirty.state.shared_notes, 'Unsaved local');

  assert.equal(validateScratchpadVocabItem({ term: '   ' }), 'Nhập từ hoặc cụm từ cần ghi nhớ.');
  assert.equal(validateScratchpadVocabItem({ term: 'idiom', meaning: 'thành ngữ' }), null);
});

test('ClassroomWebRtcController serializes concurrent multi-tab answer signals without InvalidStateError', async () => {
  class StrictSignalingPc {
    signalingState: RTCSignalingState = 'stable';
    connectionState: RTCPeerConnectionState = 'new';
    iceConnectionState: RTCIceConnectionState = 'new';
    localDescription: RTCSessionDescriptionInit | null = null;
    remoteDescription: RTCSessionDescriptionInit | null = null;
    onicecandidate: (() => void) | null = null;
    ontrack: (() => void) | null = null;
    ondatachannel: (() => void) | null = null;
    onconnectionstatechange: (() => void) | null = null;
    oniceconnectionstatechange: (() => void) | null = null;
    remoteAnswerCalls = 0;

    createDataChannel() {
      return {
        label: CLASSROOM_COLLAB_CHANNEL,
        readyState: 'connecting',
        onopen: null,
        onclose: null,
        onerror: null,
        onmessage: null,
        send: () => undefined,
        close: () => undefined,
      } as unknown as RTCDataChannel;
    }
    getSenders() {
      return [];
    }
    async createOffer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'offer', sdp: 'v=0\r\nteacher-offer' };
    }
    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'answer', sdp: 'v=0\r\nstudent-answer' };
    }
    async setLocalDescription(desc: RTCSessionDescriptionInit) {
      this.localDescription = desc;
      if (desc.type === 'offer') this.signalingState = 'have-local-offer';
      if (desc.type === 'answer') this.signalingState = 'stable';
    }
    async setRemoteDescription(desc: RTCSessionDescriptionInit) {
      // Simulate real async browser WebRTC operations queue so concurrent calls overlap before state transitions
      await new Promise((r) => setTimeout(r, 15));
      if (desc.type === 'answer') {
        this.remoteAnswerCalls += 1;
        if (this.signalingState !== 'have-local-offer') {
          throw new DOMException(
            `Failed to execute 'setRemoteDescription' on 'RTCPeerConnection': Failed to set remote answer sdp: Called in wrong state: ${this.signalingState}`,
            'InvalidStateError',
          );
        }
        this.remoteDescription = desc;
        this.signalingState = 'stable';
        return;
      }
      this.remoteDescription = desc;
    }
    async addIceCandidate() {
      return undefined;
    }
    close() {
      this.signalingState = 'closed';
    }
  }

  let pc: StrictSignalingPc | null = null;
  const errors: string[] = [];
  const teacherCtrl = new ClassroomWebRtcController({
    lessonId: 'lesson-multitab-answer',
    role: 'teacher',
    iceServers: [],
    sendSignal: async () => undefined,
    sendPresence: async () => undefined,
    peerFactory: () => {
      pc = new StrictSignalingPc();
      return pc as unknown as RTCPeerConnection;
    },
    onError: (msg) => errors.push(msg),
    heartbeatIntervalMs: 60_000,
  });

  await teacherCtrl.connect();
  await teacherCtrl.handlePeerEvent({ action: 'join', media: { audio: true, video: true } });
  assert.ok(pc);
  const activePc: StrictSignalingPc = pc;
  assert.equal(activePc.signalingState, 'have-local-offer');

  // Fire two answers concurrently (e.g., Desktop + Mobile Student tabs answering the same offer)
  await Promise.all([
    teacherCtrl.handleSignalEvent({
      kind: 'answer',
      payload: { sdp: { type: 'answer', sdp: 'v=0\r\nanswer-tab-1' } },
    }),
    teacherCtrl.handleSignalEvent({
      kind: 'answer',
      payload: { sdp: { type: 'answer', sdp: 'v=0\r\nanswer-tab-2' } },
    }),
  ]);

  assert.equal(activePc.signalingState, 'stable');
  assert.equal(
    activePc.remoteAnswerCalls,
    1,
    'Duplicate concurrent answer should be skipped once state is stable',
  );
  assert.deepEqual(errors, [], 'Duplicate multi-tab answer must not surface an error banner');
  await teacherCtrl.disconnect();
});

test('classroom-booking-api helpers hit exact Wave 1 OpenAPI paths and methods', async (t) => {
  clearSessionToken();
  const calls: Array<{ url: string; method: string }> = [];

  t.mock.method(globalThis, 'fetch', async (input: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url: String(input), method });
    if (String(input) === '/api/v1/auth/csrf') {
      return new Response(JSON.stringify({ csrf_token: 'csrf-test' }), { status: 200 });
    }
    return new Response(JSON.stringify({ ok: true, items: [], slots: [], events: [] }), {
      status: 200,
    });
  });

  try {
    await issueClassroomToken('les-1');
    await sendClassroomSignal('les-1', { kind: 'media_state', payload: { audio: true } });
    await recordClassroomPresence('les-1', { action: 'join', media: { audio: true } });
    await getClassroomScratchpad('les-1');
    await putClassroomScratchpad('les-1', { shared_notes: 'Hi', vocab_items: [], version: 0 });
    await getLessonAttendanceLog('les-1');
    await getChatUnreadCount();
    await uploadChatAttachment('thr-1', new File(['hello'], 'note.txt', { type: 'text/plain' }));
    await getPublicTeacherAvailabilityPreview('tea-1', 7);
    await getPublicTeacherReviews('tea-1');
    await getStudentCalendarFeedToken();
    await rotateStudentCalendarFeedToken();
    await listEnrollmentHandoffNotes('enr-1');
    await createEnrollmentHandoffNote('enr-1', {
      handoff_kind: 'mentor_change',
      summary: 'Chuyển giáo viên theo khung giờ tối',
    });

    const apiCalls = calls.filter((c) => c.url !== '/api/v1/auth/csrf');
    assert.deepEqual(apiCalls, [
      { url: '/api/v1/lessons/les-1/classroom/token', method: 'POST' },
      { url: '/api/v1/lessons/les-1/classroom/signal', method: 'POST' },
      { url: '/api/v1/lessons/les-1/classroom/presence', method: 'POST' },
      { url: '/api/v1/lessons/les-1/classroom/scratchpad', method: 'GET' },
      { url: '/api/v1/lessons/les-1/classroom/scratchpad', method: 'PUT' },
      { url: '/api/v1/lessons/les-1/attendance-log', method: 'GET' },
      { url: '/api/v1/chat/unread-count', method: 'GET' },
      { url: '/api/v1/chat/threads/thr-1/attachments', method: 'POST' },
      { url: '/api/v1/public/teachers/tea-1/availability-preview?days=7', method: 'GET' },
      { url: '/api/v1/public/teachers/tea-1/reviews?limit=10', method: 'GET' },
      { url: '/api/v1/student/calendar-feed-token', method: 'GET' },
      { url: '/api/v1/student/calendar-feed-token/rotate', method: 'POST' },
      { url: '/api/v1/enrollments/enr-1/handoff-notes?limit=20', method: 'GET' },
      { url: '/api/v1/enrollments/enr-1/handoff-notes', method: 'POST' },
    ]);
  } finally {
    clearSessionToken();
  }
});
