import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import {
  attachMediaStreamToVideoElement,
  ClassroomWebRtcController,
  type WebRtcPeerFactory,
} from '../src/classroom-webrtc';
import { timezoneDisplayLabel } from '../src/dates';
import { SkillDumbbellChart } from '../src/learner-charts';
import { LearnerProgressView } from '../src/learner-progress';
import { FALLBACK_RUBRICS } from '../src/rubric-catalog';
import { AdminPermissionsProvider } from '../src/admin/admin-permissions';
import { DashboardWorkQueue } from '../src/admin/dashboard-work-queue';
import type { DashboardData } from '../src/admin/dashboard-utils';
import type { Enrollment, User } from '../src/api';
import { resolveOutboxStatusDisplay } from '../src/admin/admin-email-outbox';
import { formatRosterRemainingUnits } from '../src/teacher-schedule-data';
import { selectPriorityMeasuredSkill } from '../src/learner-charts-utils';

function readWebSrc(relPath: string): string {
  return readFileSync(path.join(import.meta.dirname, '..', 'src', relPath), 'utf8');
}

test('R9-01: attachMediaStreamToVideoElement binds srcObject reliably and classroom-room creates fresh MediaStream on camera toggle', () => {
  let playCalls = 0;
  const fakeStream = { id: 'stream-1' } as unknown as MediaStream;
  const fakeVideo = {
    srcObject: null as MediaStream | null,
    paused: true,
    play: async () => {
      playCalls += 1;
    },
  } as unknown as HTMLVideoElement;

  attachMediaStreamToVideoElement(fakeVideo, fakeStream);
  assert.equal(fakeVideo.srcObject, fakeStream);
  assert.equal(playCalls, 1);

  // Re-calling with same stream while already playing does not reset srcObject
  (fakeVideo as unknown as { paused: boolean }).paused = false;
  attachMediaStreamToVideoElement(fakeVideo, fakeStream);
  assert.equal(playCalls, 1);

  // Verify classroom-room binds both local & remote videos via callback refs, clones MediaStream, and clears camera track on off
  const roomSrc = readWebSrc('classroom-room.tsx');
  assert.match(roomSrc, /new MediaStream\(/);
  assert.match(roomSrc, /attachMediaStreamToVideoElement/);
  assert.match(roomSrc, /attachRemoteVideo/);
  const camOffStart = roomSrc.indexOf('if (camEnabled && currentStream)');
  assert.ok(camOffStart > 0);
  const camOffBlock = roomSrc.slice(camOffStart, camOffStart + 700);
  assert.match(
    camOffBlock,
    /attachLocalStream\(nextStream\)/,
    'Turning camera off must notify ClassroomWebRtcController to clear the video sender track',
  );
});

test('R9-02: ClassroomWebRtcController stays connected during mid-call camera renegotiation and restores connected after answer', async () => {
  class ConnectedFakePeer {
    signalingState: RTCSignalingState = 'stable';
    connectionState: RTCPeerConnectionState = 'new';
    iceConnectionState: RTCIceConnectionState = 'new';
    localDescription: RTCSessionDescriptionInit | null = null;
    remoteDescription: RTCSessionDescriptionInit | null = null;
    onicecandidate: ((event: { candidate: RTCIceCandidate | null }) => void) | null = null;
    ontrack: ((event: { streams: MediaStream[]; track: MediaStreamTrack }) => void) | null = null;
    onconnectionstatechange: (() => void) | null = null;
    oniceconnectionstatechange: (() => void) | null = null;
    senders: Array<{
      track: { kind: string } | null;
      replaceTrack: (t: MediaStreamTrack | null) => Promise<void>;
    }> = [];

    addTrack(track: MediaStreamTrack) {
      const sender: {
        track: { kind: string } | null;
        replaceTrack: (next: MediaStreamTrack | null) => Promise<void>;
      } = {
        track: track as unknown as { kind: string },
        replaceTrack: async (next: MediaStreamTrack | null) => {
          sender.track = next as unknown as { kind: string } | null;
        },
      };
      this.senders.push(sender);
      return sender as unknown as RTCRtpSender;
    }
    getSenders() {
      return this.senders as unknown as RTCRtpSender[];
    }
    async createOffer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'offer', sdp: 'v=0\r\nrenegotiated-offer' };
    }
    async createAnswer(): Promise<RTCSessionDescriptionInit> {
      return { type: 'answer', sdp: 'v=0\r\nrenegotiated-answer' };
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

  let teacherPc: ConnectedFakePeer | null = null;
  let studentPc: ConnectedFakePeer | null = null;
  const teacherStatuses: string[] = [];
  const studentStatuses: string[] = [];
  const pendingDeliveries: Array<() => Promise<void>> = [];

  const teacherCtrl = new ClassroomWebRtcController({
    lessonId: 'lesson-r9',
    role: 'teacher',
    iceServers: [],
    initialPeerConnected: true,
    sendSignal: async (kind, payload) => {
      pendingDeliveries.push(() => studentCtrl.handleSignalEvent({ kind, payload }));
    },
    sendPresence: async () => undefined,
    onStatusChange: (s) => teacherStatuses.push(s),
    peerFactory: (() => {
      teacherPc = new ConnectedFakePeer();
      return teacherPc as unknown as RTCPeerConnection;
    }) as WebRtcPeerFactory,
    heartbeatIntervalMs: 60_000,
  });

  const studentCtrl = new ClassroomWebRtcController({
    lessonId: 'lesson-r9',
    role: 'student',
    iceServers: [],
    initialPeerConnected: true,
    sendSignal: async (kind, payload) => {
      pendingDeliveries.push(() => teacherCtrl.handleSignalEvent({ kind, payload }));
    },
    sendPresence: async () => undefined,
    onStatusChange: (s) => studentStatuses.push(s),
    peerFactory: (() => {
      studentPc = new ConnectedFakePeer();
      return studentPc as unknown as RTCPeerConnection;
    }) as WebRtcPeerFactory,
    heartbeatIntervalMs: 60_000,
  });

  await studentCtrl.connect();
  await teacherCtrl.connect();
  while (pendingDeliveries.length > 0) {
    const fn = pendingDeliveries.shift();
    if (fn) await fn();
  }

  // Establish initial P2P connected state on both peers
  assert.ok(teacherPc && studentPc);
  const tPc: ConnectedFakePeer = teacherPc;
  const sPc: ConnectedFakePeer = studentPc;
  tPc.connectionState = 'connected';
  tPc.iceConnectionState = 'connected';
  tPc.onconnectionstatechange?.();
  sPc.connectionState = 'connected';
  sPc.iceConnectionState = 'connected';
  sPc.onconnectionstatechange?.();

  teacherStatuses.length = 0;
  studentStatuses.length = 0;

  // Teacher turns on camera mid-lesson -> triggers attachLocalStream + renegotiation
  const camTrack = { kind: 'video', enabled: true, readyState: 'live' } as MediaStreamTrack;
  const camStream = {
    getAudioTracks: () => [],
    getVideoTracks: () => [camTrack],
    getTracks: () => [camTrack],
  } as unknown as MediaStream;
  teacherCtrl.attachLocalStream(camStream);
  await new Promise((r) => setTimeout(r, 0));
  while (pendingDeliveries.length > 0) {
    const fn = pendingDeliveries.shift();
    if (fn) await fn();
  }

  assert.equal(
    teacherStatuses.includes('connecting'),
    false,
    `Teacher must not drop to 'connecting' on mid-call camera renegotiation; got ${JSON.stringify(teacherStatuses)}`,
  );
  assert.equal(
    studentStatuses.includes('connecting'),
    false,
    `Student must not drop to 'connecting' on mid-call camera renegotiation; got ${JSON.stringify(studentStatuses)}`,
  );
  assert.equal(teacherStatuses.at(-1), 'connected');
  assert.equal(studentStatuses.at(-1), 'connected');

  // Camera off -> replaceTrack(null), camera on again -> reuses existing video sender (no duplicate video transceivers)
  const senderCountBeforeOff = tPc.senders.length;
  teacherCtrl.attachLocalStream(null);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(
    tPc.senders.find((s) => s === tPc.senders[senderCountBeforeOff - 1])?.track,
    null,
    'Turning camera off must replaceTrack(null) on existing video sender',
  );
  const camTrack2 = { kind: 'video', enabled: true, readyState: 'live' } as MediaStreamTrack;
  const camStream2 = {
    getAudioTracks: () => [],
    getVideoTracks: () => [camTrack2],
    getTracks: () => [camTrack2],
  } as unknown as MediaStream;
  teacherCtrl.attachLocalStream(camStream2);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(
    tPc.senders.length,
    senderCountBeforeOff,
    'Re-enabling camera must reuse the existing video sender instead of adding duplicate video senders',
  );
  assert.equal(
    tPc.senders[senderCountBeforeOff - 1]?.track,
    camTrack2 as unknown as { kind: string },
  );

  // Overlapping renegotiation: while teacher is in have-local-offer, incoming student renegotiate must queue & run after answer settles
  let teacherOffersSent = 0;
  let queuedOfferReceivedByStudent = 0;
  const queuedPending: Array<() => Promise<void>> = [];
  let qTeacherPc: ConnectedFakePeer | null = null;
  let qStudentPc: ConnectedFakePeer | null = null;
  const qTeacher = new ClassroomWebRtcController({
    lessonId: 'lesson-r9-queue',
    role: 'teacher',
    iceServers: [],
    initialPeerConnected: true,
    sendSignal: async (kind, payload) => {
      if (kind === 'offer') teacherOffersSent += 1;
      queuedPending.push(() => qStudent.handleSignalEvent({ kind, payload }));
    },
    sendPresence: async () => undefined,
    peerFactory: (() => {
      qTeacherPc = new ConnectedFakePeer();
      return qTeacherPc as unknown as RTCPeerConnection;
    }) as WebRtcPeerFactory,
    heartbeatIntervalMs: 60_000,
  });
  const qStudent = new ClassroomWebRtcController({
    lessonId: 'lesson-r9-queue',
    role: 'student',
    iceServers: [],
    initialPeerConnected: true,
    sendSignal: async (kind, payload) => {
      queuedPending.push(() => qTeacher.handleSignalEvent({ kind, payload }));
    },
    sendPresence: async () => undefined,
    peerFactory: (() => {
      qStudentPc = new ConnectedFakePeer();
      return qStudentPc as unknown as RTCPeerConnection;
    }) as WebRtcPeerFactory,
    heartbeatIntervalMs: 60_000,
  });
  await qStudent.connect();
  await qTeacher.connect();
  assert.ok(qTeacherPc && qStudentPc);
  assert.equal((qTeacherPc as ConnectedFakePeer).signalingState, 'have-local-offer');
  assert.equal(teacherOffersSent, 1);

  // Student requests renegotiate BEFORE first answer is delivered to teacher
  await qTeacher.handleSignalEvent({ kind: 'renegotiate', payload: { reason: 'track_updated' } });
  assert.equal(
    teacherOffersSent,
    1,
    'Teacher must NOT send a colliding second offer while still in have-local-offer',
  );

  // Now deliver first offer -> answer; teacher must automatically flush the queued renegotiation offer
  while (queuedPending.length > 0) {
    const fn = queuedPending.shift();
    if (fn) await fn();
    if (qStudentPc && (qStudentPc as ConnectedFakePeer).remoteDescription) {
      queuedOfferReceivedByStudent = teacherOffersSent;
    }
  }
  assert.equal(
    teacherOffersSent,
    2,
    'Queued renegotiation must automatically execute once signalingState returns to stable',
  );
  assert.equal(queuedOfferReceivedByStudent, 2);
  assert.equal((qTeacherPc as ConnectedFakePeer).signalingState, 'stable');

  // Track-only ontrack (event.streams = []) must emit a fresh MediaStream reference when video track arrives after audio
  const remoteStreams: Array<MediaStream | null> = [];
  const origMediaStream = globalThis.MediaStream;
  class FakeMediaStream {
    private tracks: MediaStreamTrack[];
    constructor(tracks: MediaStreamTrack[] = []) {
      this.tracks = [...tracks];
    }
    getTracks() {
      return [...this.tracks];
    }
    addTrack(t: MediaStreamTrack) {
      this.tracks.push(t);
    }
  }
  (globalThis as unknown as { MediaStream: typeof FakeMediaStream }).MediaStream = FakeMediaStream;
  try {
    let rxPc: ConnectedFakePeer | null = null;
    const rxCtrl = new ClassroomWebRtcController({
      lessonId: 'lesson-r9-rx',
      role: 'student',
      iceServers: [],
      sendSignal: async () => undefined,
      sendPresence: async () => undefined,
      onRemoteStream: (s) => remoteStreams.push(s),
      peerFactory: (() => {
        rxPc = new ConnectedFakePeer();
        return rxPc as unknown as RTCPeerConnection;
      }) as WebRtcPeerFactory,
      heartbeatIntervalMs: 60_000,
    });
    await rxCtrl.connect();
    assert.ok(rxPc);
    const audioTrack = { kind: 'audio', id: 'a1' } as unknown as MediaStreamTrack;
    const videoTrack = { kind: 'video', id: 'v1' } as unknown as MediaStreamTrack;
    (rxPc as ConnectedFakePeer).ontrack?.({ streams: [], track: audioTrack });
    (rxPc as ConnectedFakePeer).ontrack?.({ streams: [], track: videoTrack });
    assert.equal(remoteStreams.length, 2);
    assert.notEqual(
      remoteStreams[0],
      remoteStreams[1],
      'Track-only ontrack must emit a new MediaStream reference so React updates <video> srcObject',
    );
    assert.equal(remoteStreams[1]?.getTracks().length, 2);
    await rxCtrl.disconnect({ skipPresence: true });
  } finally {
    (globalThis as unknown as { MediaStream: typeof MediaStream | undefined }).MediaStream =
      origMediaStream;
  }

  await qTeacher.disconnect({ skipPresence: true });
  await qStudent.disconnect({ skipPresence: true });
  await teacherCtrl.disconnect({ skipPresence: true });
  await studentCtrl.disconnect({ skipPresence: true });
});

test('R9-03/R9-08: timezoneDisplayLabel localizes Asia/Ho_Chi_Minh and Asia/Saigon to Giờ Việt Nam (GMT+7) while keeping non-VN timezones intact', () => {
  const at = new Date('2026-12-12T08:00:00Z');
  assert.equal(timezoneDisplayLabel('Asia/Ho_Chi_Minh', at), 'Giờ Việt Nam (GMT+7)');
  assert.equal(timezoneDisplayLabel('Asia/Saigon', at), 'Giờ Việt Nam (GMT+7)');
  assert.equal(timezoneDisplayLabel('Invalid/Zone', at), 'Giờ Việt Nam (GMT+7)');
  assert.equal(timezoneDisplayLabel('Asia/Tokyo', at), 'Asia/Tokyo (GMT+9)');
});

test('R9-04 frontend: partial placement shows Chưa đo for unmeasured skills, selects only measured priority skill, and avoids broken assessment link', () => {
  const skills = [
    { skill: 'listening' as const, baseline: null, latest: null, delta: null },
    { skill: 'speaking' as const, baseline: null, latest: null, delta: null },
    { skill: 'reading' as const, baseline: 28, latest: 28, delta: null },
    { skill: 'writing' as const, baseline: null, latest: null, delta: null },
  ];

  // Priority skill selector must ignore unmeasured weakestSkillCode='speaking' and return 'reading'
  assert.equal(selectPriorityMeasuredSkill(skills, 'speaking'), 'reading');
  assert.equal(selectPriorityMeasuredSkill(skills, undefined), 'reading');
  assert.equal(
    selectPriorityMeasuredSkill(
      skills.map((s) => ({ ...s, baseline: null, latest: null })),
      'speaking',
    ),
    undefined,
  );

  const internalRubric = FALLBACK_RUBRICS['internal-v1'];
  assert.ok(internalRubric);

  // SkillDumbbellChart shows Chưa đo for unmeasured skills and 28/100 only for reading
  const dumbbellHtml = renderToStaticMarkup(
    createElement(SkillDumbbellChart, {
      skills,
      rubric: internalRubric,
      comparisonAvailable: false,
    }),
  );
  assert.match(dumbbellHtml, /Chưa đo/);
  assert.match(dumbbellHtml, /GV xác nhận buổi 1/);
  assert.match(dumbbellHtml, /28\/100/);

  // LearnerProgressView with in-memory baseline not in assessments links to roadmap instead of missing /student/nang-luc?danh-gia
  const enrollment: Enrollment = {
    id: '11111111-1111-4111-8111-111111111111',
    student_id: '22222222-2222-4222-8222-222222222222',
    mentor_id: '33333333-3333-4333-8333-333333333333',
    course_id: '44444444-4444-4444-8444-444444444444',
    course_title_snapshot: 'Buổi học thử Tiếng Anh 1–1 miễn phí',
    package_units_snapshot: 1,
    agreed_price_vnd: 0,
    onboarding_policy_snapshot: 'flexible',
    onboarding_status: 'ready',
    status: 'active',
    version: 1,
    created_at: '2026-12-12T07:53:55Z',
  };
  const progressHtml = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(LearnerProgressView, {
        role: 'student',
        enrollment,
        progress: {
          enrollment_id: enrollment.id,
          rubric_version: 'internal-v1',
          rubric: internalRubric,
          baseline: {
            id: '55555555-5555-4555-8555-555555555555',
            assessed_at: '2026-12-11T14:08:00Z',
            scores: [{ skill: 'reading', score: 28, rationale: 'Placement' }],
          },
          latest: {
            id: '55555555-5555-4555-8555-555555555555',
            assessed_at: '2026-12-11T14:08:00Z',
            scores: [{ skill: 'reading', score: 28, rationale: 'Placement' }],
          },
          comparison_available: false,
          skills,
          lessons: { completed: 0, no_show: 0, cancelled: 0, scheduled: 1 },
          assignments: { assigned: 0, submitted: 0, reviewed: 0 },
        },
        rubric: internalRubric,
        availableRubrics: [internalRubric],
        assessments: [],
        onSelectRubric: () => undefined,
      }),
    ),
  );
  assert.doesNotMatch(progressHtml, /danh-gia=55555555-5555-4555-8555-555555555555/);
  assert.match(progressHtml, /Xem hồ sơ đầu vào/);
  assert.match(progressHtml, /1\/4 kỹ năng/);
});

test('R9-05: /student/lo-trinh avoids internal PCE jargon and mobile tracker tabs wrap without clipping', () => {
  const studentSrc = readWebSrc('student.tsx');
  assert.doesNotMatch(studentSrc, /Lộ trình học PCE/);
  assert.match(studentSrc, /Lộ trình cá nhân/);

  const dashboardSrc = readWebSrc('learner-dashboard.tsx');
  assert.match(
    dashboardSrc,
    /aria-label="Lọc hoạt động học tập"[\s\S]{0,120}|flex-wrap[\s\S]{0,300}aria-label="Lọc hoạt động học tập"/,
  );
  // Ensure tracker TabsList specifically allows flex-wrap on mobile (< sm)
  const trackerIdx = dashboardSrc.indexOf('aria-label="Lọc hoạt động học tập"');
  assert.ok(trackerIdx > 0);
  const trackerSnippet = dashboardSrc.slice(Math.max(0, trackerIdx - 560), trackerIdx + 60);
  assert.match(trackerSnippet, /\bflex-wrap\b/);

  const timelineSrc = readWebSrc('progress-timeline-chart.tsx');
  assert.doesNotMatch(timelineSrc, /đánh giá chặng PCE/);
});

test('R9-06: /teacher/lich-day route redirects cleanly to /teacher preserving search and hash instead of rendering 404', () => {
  const teacherSrc = readWebSrc('teacher.tsx');
  assert.match(teacherSrc, /path="lich-day"/);
  assert.match(teacherSrc, /search,\s*hash/);
});

test('R9-07: formatRosterRemainingUnits splits available and booked units clearly while keeping exact label when booked=0', () => {
  assert.equal(formatRosterRemainingUnits(1, 0), 'Còn 1 buổi');
  assert.equal(formatRosterRemainingUnits(2, 2), 'Còn 2 buổi (2 giữ lịch)');
  assert.equal(formatRosterRemainingUnits(0, 1), 'Còn 0 buổi (1 giữ lịch)');
  assert.equal(formatRosterRemainingUnits(0, 0), 'Còn 0 buổi');
});

test('R9-09: DashboardWorkQueue renders wrapping detail cells and concise visible action text with accessible sr-only student name', () => {
  const adminUser: User = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'admin@fluentduo.tech',
    display_name: 'Admin',
    roles: ['admin'],
    permissions: ['dashboard.view', 'billing.view', 'scheduling.view', 'admissions.view'],
    admin_roles: [{ id: 'role-1', slug: 'super_admin', name: 'Super Admin' }],
    status: 'active',
    must_change_password: false,
    version: 1,
    created_at: '2026-12-01T00:00:00Z',
  };
  const data: DashboardData = {
    as_of: '2026-12-12T08:00:00Z',
    today: '2026-12-12',
    from: '2026-11-13',
    to: '2026-12-12',
    from_instant: '2026-11-12T17:00:00Z',
    to_exclusive: '2026-12-12T17:00:00Z',
    visible_sections: { billing: true, scheduling: true, admissions: true },
    counts: { active_students: 10, active_teachers: 5, active_enrollments: 6, active_courses: 4 },
    receipts: { amount_vnd: 0, count: 0 },
    refunds: { amount_vnd: 0, count: 0 },
    previous_period: {
      from: '2026-10-14',
      to: '2026-11-12',
      receipts: { amount_vnd: 0, count: 0 },
      refunds: { amount_vnd: 0, count: 0 },
    },
    lessons_summary: { completed: 0, scheduled: 1, no_show: 0, cancelled: 0 },
    series: [],
    bank_exceptions: 0,
    pending_refunds: { count: 0, items: [] },
    lessons_today: { count: 0, items: [] },
    overdue_lessons: { count: 0, items: [] },
    pending_payments: {
      count: 1,
      items: [
        {
          id: 'p1',
          enrollment_id: 'e1',
          student_name: 'Nguyễn Hà',
          amount_vnd: 1200000,
          created_at: '2026-12-12T07:00:00Z',
        },
      ],
    },
    admissions: { pending: 0, needs_information: 0 },
    low_credits: {
      count: 1,
      items: [
        {
          enrollment_id: 'e2',
          student_name: 'UAT R9 Minh Khang',
          course_title: 'Tiếng Anh Giao Tiếp 1–1 (Speakout · 12 buổi)',
          available: 2,
          reserved: 2,
        },
      ],
    },
  };

  const html = renderToStaticMarkup(
    createElement(
      MemoryRouter,
      null,
      createElement(AdminPermissionsProvider, {
        user: adminUser,
        children: createElement(DashboardWorkQueue, { data }),
      }),
    ),
  );
  assert.match(html, /whitespace-normal/);
  assert.match(html, /Xem hồ sơ<span class="sr-only"> của UAT R9 Minh Khang<\/span>/);
  assert.match(html, /Xem thanh toán<span class="sr-only"> của Nguyễn Hà<\/span>/);
});

test('R9-11: admin-schedule separates read-only !canManageScheduling notice from non-scheduled lesson notice', () => {
  const scheduleSrc = readWebSrc('admin-schedule.tsx');
  assert.match(scheduleSrc, /Tài khoản hiện tại chỉ có quyền xem lịch học\./);
});

test('R9-12: resolveOutboxStatusDisplay distinguishes skipped:undeliverable from real sent emails', () => {
  assert.deepEqual(
    resolveOutboxStatusDisplay({
      status: 'sent',
      provider_message_id: 'skipped:undeliverable',
    }),
    {
      label: 'Bỏ qua (miền test)',
      variant: 'secondary',
      title: 'skipped:undeliverable',
    },
  );
  assert.deepEqual(
    resolveOutboxStatusDisplay({
      status: 'sent',
      provider_message_id: 're_1234567890',
    }),
    {
      label: 'Đã gửi',
      variant: 'success',
    },
  );
  assert.deepEqual(
    resolveOutboxStatusDisplay({
      status: 'failed',
      provider_message_id: null,
    }),
    {
      label: 'Thất bại',
      variant: 'danger',
    },
  );
});
