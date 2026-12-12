import type {
  ClassroomPresenceBody,
  ClassroomSignalBody,
  ClassroomTokenResponse,
} from './classroom-booking-api';

export type ClassroomParticipantRole = 'student' | 'teacher';
export type ClassroomConnectionMode = 'webrtc_p2p' | 'external_provider' | 'fallback';
export type WebRtcConnectionStatus =
  'idle' | 'waiting_peer' | 'connecting' | 'connected' | 'reconnecting' | 'failed' | 'disconnected';

export interface PeerMediaState {
  audio: boolean;
  video: boolean;
  screen: boolean;
}

export interface LessonTimerState {
  phase: 'upcoming' | 'live' | 'overtime';
  label: string;
}

export type WebRtcPeerFactory = (config: RTCConfiguration) => RTCPeerConnection;

export function isWebRtcSupported(): boolean {
  return typeof globalThis !== 'undefined' && typeof globalThis.RTCPeerConnection !== 'undefined';
}

export function attachMediaStreamToVideoElement(
  el: HTMLVideoElement | null,
  stream: MediaStream | null,
): void {
  if (!el) return;
  if (el.srcObject !== stream) {
    el.srcObject = stream;
  }
  if (stream && el.paused && typeof el.play === 'function') {
    void Promise.resolve(el.play()).catch(() => undefined);
  }
}

export function shouldInitiateOffer(role: ClassroomParticipantRole): boolean {
  return role === 'teacher';
}

export function normalizeIceServers(
  raw: readonly { urls: string | string[]; username?: string; credential?: string }[] | undefined,
): RTCIceServer[] {
  if (!Array.isArray(raw)) return [];
  const servers: RTCIceServer[] = [];
  for (const item of raw) {
    if (!item) continue;
    const validUrls =
      typeof item.urls === 'string'
        ? item.urls.trim()
        : Array.isArray(item.urls)
          ? item.urls.map((u: unknown) => (typeof u === 'string' ? u.trim() : '')).filter(Boolean)
          : '';
    if (!validUrls || (Array.isArray(validUrls) && validUrls.length === 0)) continue;
    servers.push({
      urls: validUrls,
      ...(typeof item.username === 'string' && item.username ? { username: item.username } : {}),
      ...(typeof item.credential === 'string' && item.credential
        ? { credential: item.credential }
        : {}),
    });
  }
  return servers;
}

export function resolveClassroomConnectionMode(
  token: Pick<ClassroomTokenResponse, 'mode' | 'provider' | 'room_url' | 'token'>,
  webrtcSupported: boolean = isWebRtcSupported(),
): ClassroomConnectionMode {
  if (token.mode === 'webrtc_p2p') {
    return webrtcSupported ? 'webrtc_p2p' : 'fallback';
  }
  if (token.room_url && token.token) {
    return 'external_provider';
  }
  return webrtcSupported ? 'webrtc_p2p' : 'fallback';
}

function formatMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hours > 0 ? `${String(hours).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatLessonTimer(
  startsAtIso: string,
  endsAtIso: string,
  nowMs: number = Date.now(),
): LessonTimerState {
  const startMs = Date.parse(startsAtIso);
  const endMs = Date.parse(endsAtIso);
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
    return { phase: 'live', label: 'Đang diễn ra' };
  }
  const durationMinutes = Math.max(1, Math.round((endMs - startMs) / 60_000));
  if (nowMs < startMs) {
    const remainingSec = Math.ceil((startMs - nowMs) / 1000);
    return { phase: 'upcoming', label: `Bắt đầu sau ${formatMmSs(remainingSec)}` };
  }
  if (nowMs <= endMs) {
    const elapsedSec = Math.floor((nowMs - startMs) / 1000);
    return {
      phase: 'live',
      label: `Đang học · ${formatMmSs(elapsedSec)} / ${durationMinutes} phút`,
    };
  }
  const overtimeSec = Math.floor((nowMs - endMs) / 1000);
  return { phase: 'overtime', label: `Đã quá giờ · +${formatMmSs(overtimeSec)}` };
}

export function resolveQuickChatThread<
  T extends { id: string; enrollment_id: string; teacher_id: string },
>(threads: readonly T[], enrollmentId: string, lessonTeacherId: string): T | undefined {
  if (!enrollmentId || !lessonTeacherId) return undefined;
  return threads.find(
    (item) => item.enrollment_id === enrollmentId && item.teacher_id === lessonTeacherId,
  );
}

export async function playSpeakerTestTone(): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return false;
  const ctx = new AudioCtx();
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 440;
    gain.gain.setValueAtTime(0.0001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.28);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.3);
    await new Promise((resolve) => window.setTimeout(resolve, 320));
    return true;
  } catch {
    return false;
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

export interface ClassroomWebRtcCallbacks {
  onStatusChange?: (status: WebRtcConnectionStatus) => void;
  onPeerConnectedChange?: (connected: boolean) => void;
  onRemoteStream?: (stream: MediaStream | null) => void;
  onRemoteMediaState?: (state: PeerMediaState) => void;
  onScreenShareChange?: (sharing: boolean) => void;
  onError?: (message: string) => void;
}

export interface ClassroomWebRtcOptions extends ClassroomWebRtcCallbacks {
  lessonId: string;
  role: ClassroomParticipantRole;
  iceServers: readonly RTCIceServer[];
  initialPeerConnected?: boolean;
  sendSignal: (
    kind: ClassroomSignalBody['kind'],
    payload: Record<string, unknown>,
  ) => Promise<void>;
  sendPresence: (action: ClassroomPresenceBody['action'], media?: PeerMediaState) => Promise<void>;
  peerFactory?: WebRtcPeerFactory;
  heartbeatIntervalMs?: number;
}

const DEFAULT_HEARTBEAT_MS = 30_000;

export class ClassroomWebRtcController {
  private readonly lessonId: string;
  private readonly role: ClassroomParticipantRole;
  private readonly iceServers: RTCIceServer[];
  private readonly sendSignal: ClassroomWebRtcOptions['sendSignal'];
  private readonly sendPresence: ClassroomWebRtcOptions['sendPresence'];
  private readonly peerFactory: WebRtcPeerFactory;
  private readonly heartbeatIntervalMs: number;
  private readonly callbacks: ClassroomWebRtcCallbacks;

  private pc: RTCPeerConnection | null = null;
  private localStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;
  private previousCameraTrack: MediaStreamTrack | null = null;
  private remoteStream: MediaStream | null = null;
  private pendingIce: RTCIceCandidateInit[] = [];
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private makingOffer = false;
  private ignoreOffer = false;
  private destroyed = false;
  private hasJoined = false;
  private pendingPresence: Promise<void> | null = null;
  private disconnectPromise: Promise<void> | null = null;
  private peerConnected: boolean;
  private localMedia: PeerMediaState = { audio: false, video: false, screen: false };

  constructor(options: ClassroomWebRtcOptions) {
    this.lessonId = options.lessonId;
    this.role = options.role;
    this.iceServers = normalizeIceServers(
      options.iceServers as readonly {
        urls: string | string[];
        username?: string;
        credential?: string;
      }[],
    );
    this.sendSignal = options.sendSignal;
    this.sendPresence = options.sendPresence;
    this.peerFactory =
      options.peerFactory ?? ((config) => new globalThis.RTCPeerConnection(config));
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_MS;
    this.peerConnected = Boolean(options.initialPeerConnected);
    this.callbacks = {
      ...(options.onStatusChange ? { onStatusChange: options.onStatusChange } : {}),
      ...(options.onPeerConnectedChange
        ? { onPeerConnectedChange: options.onPeerConnectedChange }
        : {}),
      ...(options.onRemoteStream ? { onRemoteStream: options.onRemoteStream } : {}),
      ...(options.onRemoteMediaState ? { onRemoteMediaState: options.onRemoteMediaState } : {}),
      ...(options.onScreenShareChange ? { onScreenShareChange: options.onScreenShareChange } : {}),
      ...(options.onError ? { onError: options.onError } : {}),
    };
  }

  getLessonId(): string {
    return this.lessonId;
  }

  getLocalMediaState(): PeerMediaState {
    return { ...this.localMedia };
  }

  private emitStatus(status: WebRtcConnectionStatus) {
    this.callbacks.onStatusChange?.(status);
  }

  private isTransportConnected(pc: RTCPeerConnection | null = this.pc): boolean {
    if (!pc) return false;
    if (pc.connectionState === 'connected') return true;
    if (
      pc.connectionState === 'failed' ||
      pc.connectionState === 'disconnected' ||
      pc.connectionState === 'closed'
    ) {
      return false;
    }
    return pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed';
  }

  private ensurePeerConnection(): RTCPeerConnection {
    if (this.pc) return this.pc;
    const pc = this.peerFactory({ iceServers: this.iceServers });
    this.pc = pc;

    pc.onicecandidate = (event) => {
      if (!event.candidate || this.destroyed) return;
      const serialized =
        typeof event.candidate.toJSON === 'function'
          ? event.candidate.toJSON()
          : {
              candidate: event.candidate.candidate,
              sdpMid: event.candidate.sdpMid,
              sdpMLineIndex: event.candidate.sdpMLineIndex,
            };
      void this.sendSignal('ice', { candidate: serialized }).catch(() => undefined);
    };

    pc.ontrack = (event) => {
      if (this.destroyed) return;
      const incoming = event.streams[0];
      if (incoming) {
        this.remoteStream = incoming;
      } else if (event.track) {
        if (!this.remoteStream && typeof MediaStream !== 'undefined') {
          this.remoteStream = new MediaStream();
        }
        this.remoteStream?.addTrack(event.track);
      }
      this.callbacks.onRemoteStream?.(this.remoteStream);
    };

    pc.onconnectionstatechange = () => {
      if (this.destroyed || !this.pc) return;
      const state = this.pc.connectionState;
      if (state === 'connected') {
        this.emitStatus('connected');
      } else if (state === 'connecting') {
        this.emitStatus('connecting');
      } else if (state === 'disconnected') {
        this.emitStatus('reconnecting');
      } else if (state === 'failed') {
        this.emitStatus('failed');
        this.callbacks.onError?.(
          'Kết nối video trực tiếp bị gián đoạn. Bạn có thể nhấn Kết nối lại hoặc dùng liên kết phòng dự phòng.',
        );
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (this.destroyed || !this.pc) return;
      const iceState = this.pc.iceConnectionState;
      if (iceState === 'connected' || iceState === 'completed') {
        this.emitStatus('connected');
      } else if (iceState === 'failed') {
        this.emitStatus('reconnecting');
        void this.reconnect().catch(() => {
          if (!this.destroyed) this.emitStatus('failed');
        });
      }
    };

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        pc.addTrack(track, this.localStream);
      }
    }

    return pc;
  }

  isJoined(): boolean {
    return this.hasJoined;
  }

  private trackPresence(task: Promise<void>): Promise<void> {
    const tracked = task.catch(() => undefined);
    this.pendingPresence = tracked;
    void tracked.finally(() => {
      if (this.pendingPresence === tracked) {
        this.pendingPresence = null;
      }
    });
    return task;
  }

  async connect(localStream?: MediaStream | null): Promise<void> {
    if (this.destroyed) return;
    if (localStream) {
      this.attachLocalStream(localStream);
    }
    this.ensurePeerConnection();
    this.emitStatus(this.peerConnected ? 'connecting' : 'waiting_peer');

    const joinTask = Promise.resolve()
      .then(() => this.sendPresence('join', this.getLocalMediaState()))
      .then(() => {
        this.hasJoined = true;
      });
    await this.trackPresence(joinTask);
    if (this.destroyed) return;
    this.startHeartbeat();

    if (this.peerConnected && shouldInitiateOffer(this.role)) {
      await this.initiateOffer(false);
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    const timer = setInterval(() => {
      if (this.destroyed || this.pendingPresence) return;
      void this.trackPresence(
        Promise.resolve().then(() => this.sendPresence('heartbeat', this.getLocalMediaState())),
      ).catch(() => undefined);
    }, this.heartbeatIntervalMs);
    if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
      (timer as { unref?: () => void }).unref?.();
    }
    this.heartbeatTimer = timer;
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  attachLocalStream(stream: MediaStream | null): void {
    this.localStream = stream;
    const audioTracks = stream?.getAudioTracks() ?? [];
    const videoTracks = stream?.getVideoTracks() ?? [];
    this.localMedia = {
      audio: audioTracks.some((t) => t.readyState === 'live' && t.enabled),
      video: videoTracks.some((t) => t.readyState === 'live' && t.enabled),
      screen: Boolean(this.screenStream),
    };

    if (!this.pc || !stream) return;
    const senders = this.pc.getSenders();
    for (const track of stream.getTracks()) {
      const existing = senders.find((s) => s.track?.kind === track.kind);
      if (existing) {
        if (track.kind === 'video' && this.screenStream) {
          continue;
        }
        void existing.replaceTrack(track).catch(() => undefined);
      } else {
        this.pc.addTrack(track, stream);
      }
    }
    if (this.peerConnected) {
      void this.requestRenegotiation();
    }
    void this.broadcastMediaState();
  }

  async syncMediaState(patch: Partial<PeerMediaState>): Promise<void> {
    this.localMedia = { ...this.localMedia, ...patch };
    await this.broadcastMediaState();
  }

  private async broadcastMediaState(): Promise<void> {
    if (this.destroyed) return;
    await this.sendSignal('media_state', { ...this.localMedia }).catch(() => undefined);
  }

  private async initiateOffer(iceRestart: boolean): Promise<void> {
    if (this.destroyed) return;
    const pc = this.ensurePeerConnection();
    if (this.makingOffer) return;
    this.makingOffer = true;
    try {
      if (iceRestart) {
        this.emitStatus('reconnecting');
      } else if (!this.isTransportConnected(pc)) {
        this.emitStatus('connecting');
      }
      const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
      if (this.destroyed) return;
      await pc.setLocalDescription(offer);
      await this.sendSignal('offer', {
        sdp: { type: offer.type, sdp: offer.sdp ?? '' },
      });
    } finally {
      this.makingOffer = false;
    }
  }

  private async requestRenegotiation(): Promise<void> {
    if (this.destroyed) return;
    if (shouldInitiateOffer(this.role)) {
      await this.initiateOffer(false);
    } else {
      await this.sendSignal('renegotiate', { reason: 'track_updated' }).catch(() => undefined);
    }
  }

  async reconnect(): Promise<void> {
    if (this.destroyed) return;
    this.emitStatus('reconnecting');
    await this.trackPresence(
      Promise.resolve().then(() => this.sendPresence('heartbeat', this.getLocalMediaState())),
    ).catch(() => undefined);
    if (this.destroyed) return;
    if (shouldInitiateOffer(this.role)) {
      await this.initiateOffer(true);
    } else {
      await this.sendSignal('renegotiate', { reason: 'ice_restart' });
    }
  }

  async handlePeerEvent(payload: Record<string, unknown>): Promise<void> {
    if (this.destroyed) return;
    const action = typeof payload.action === 'string' ? payload.action : '';
    const media = payload.media;
    if (media && typeof media === 'object' && !Array.isArray(media)) {
      const rec = media as Record<string, unknown>;
      this.callbacks.onRemoteMediaState?.({
        audio: rec.audio === true,
        video: rec.video === true,
        screen: rec.screen === true,
      });
    }

    if (action === 'join') {
      this.peerConnected = true;
      this.callbacks.onPeerConnectedChange?.(true);
      if (shouldInitiateOffer(this.role)) {
        await this.initiateOffer(false);
      } else if (!this.isTransportConnected(this.pc)) {
        this.emitStatus('connecting');
      }
      await this.broadcastMediaState();
    } else if (action === 'heartbeat') {
      if (!this.peerConnected) {
        this.peerConnected = true;
        this.callbacks.onPeerConnectedChange?.(true);
      }
    } else if (action === 'leave') {
      this.peerConnected = false;
      this.callbacks.onPeerConnectedChange?.(false);
      this.remoteStream = null;
      this.callbacks.onRemoteStream?.(null);
      this.emitStatus('waiting_peer');
    }
  }

  private async flushPendingIce(): Promise<void> {
    if (!this.pc || !this.pc.remoteDescription) return;
    const queued = this.pendingIce.splice(0, this.pendingIce.length);
    for (const candidate of queued) {
      await this.pc.addIceCandidate(candidate).catch(() => undefined);
    }
  }

  async handleSignalEvent(payload: Record<string, unknown>): Promise<void> {
    if (this.destroyed) return;
    const kind = typeof payload.kind === 'string' ? payload.kind : '';
    const body =
      payload.payload && typeof payload.payload === 'object' && !Array.isArray(payload.payload)
        ? (payload.payload as Record<string, unknown>)
        : {};

    if (kind === 'media_state') {
      this.callbacks.onRemoteMediaState?.({
        audio: body.audio === true,
        video: body.video === true,
        screen: body.screen === true,
      });
      return;
    }

    const pc = this.ensurePeerConnection();
    const polite = !shouldInitiateOffer(this.role);

    if (kind === 'renegotiate') {
      if (shouldInitiateOffer(this.role)) {
        await this.initiateOffer(body.reason === 'ice_restart');
      }
      return;
    }

    if (kind === 'offer') {
      const sdp = body.sdp as RTCSessionDescriptionInit | undefined;
      if (!sdp || typeof sdp.sdp !== 'string') return;
      this.peerConnected = true;
      this.callbacks.onPeerConnectedChange?.(true);
      const offerCollision = this.makingOffer || pc.signalingState !== 'stable';
      this.ignoreOffer = !polite && offerCollision;
      if (this.ignoreOffer) return;

      if (!this.isTransportConnected(pc)) {
        this.emitStatus('connecting');
      }
      await pc.setRemoteDescription(sdp);
      await this.flushPendingIce();
      const answer = await pc.createAnswer();
      if (this.destroyed) return;
      await pc.setLocalDescription(answer);
      await this.sendSignal('answer', {
        sdp: { type: answer.type, sdp: answer.sdp ?? '' },
      });
      if (!this.destroyed && this.isTransportConnected(pc)) {
        this.emitStatus('connected');
      }
      return;
    }

    if (kind === 'answer') {
      const sdp = body.sdp as RTCSessionDescriptionInit | undefined;
      if (!sdp || typeof sdp.sdp !== 'string') return;
      if (pc.signalingState !== 'have-local-offer') return;
      await pc.setRemoteDescription(sdp);
      await this.flushPendingIce();
      if (!this.destroyed && this.isTransportConnected(pc)) {
        this.emitStatus('connected');
      }
      return;
    }

    if (kind === 'ice') {
      const candidate = body.candidate as RTCIceCandidateInit | undefined;
      if (!candidate || typeof candidate.candidate !== 'string') return;
      if (!pc.remoteDescription) {
        this.pendingIce.push(candidate);
        return;
      }
      await pc.addIceCandidate(candidate).catch(() => {
        if (!this.ignoreOffer) {
          this.callbacks.onError?.('Không thể áp dụng đường truyền mạng P2P. Đang thử lại.');
        }
      });
    }
  }

  async startScreenShare(providedStream?: MediaStream): Promise<MediaStream | null> {
    if (this.destroyed) return null;
    const displayStream =
      providedStream ??
      (typeof navigator !== 'undefined' && navigator.mediaDevices?.getDisplayMedia
        ? await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false })
        : null);
    if (!displayStream) return null;
    if (this.destroyed) {
      displayStream.getTracks().forEach((t) => t.stop());
      return null;
    }

    const screenTrack = displayStream.getVideoTracks()[0];
    if (!screenTrack) {
      displayStream.getTracks().forEach((t) => t.stop());
      return null;
    }

    this.screenStream = displayStream;
    const pc = this.ensurePeerConnection();
    const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
    if (videoSender) {
      this.previousCameraTrack = videoSender.track ?? null;
      await videoSender.replaceTrack(screenTrack);
    } else {
      this.previousCameraTrack = null;
      pc.addTrack(screenTrack, displayStream);
      if (this.peerConnected) {
        await this.requestRenegotiation();
      }
    }
    if (this.destroyed) {
      if (this.screenStream === displayStream) {
        this.screenStream = null;
      }
      displayStream.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
      return null;
    }

    screenTrack.onended = () => {
      void this.stopScreenShare();
    };
    this.localMedia = { ...this.localMedia, screen: true };
    this.callbacks.onScreenShareChange?.(true);
    await this.broadcastMediaState();
    return displayStream;
  }

  async stopScreenShare(): Promise<void> {
    const activeScreen = this.screenStream;
    if (!activeScreen) return;
    this.screenStream = null;

    const cameraTrack =
      this.localStream?.getVideoTracks().find((t) => t.readyState === 'live') ??
      (this.previousCameraTrack?.readyState === 'live' ? this.previousCameraTrack : null);
    this.previousCameraTrack = null;
    if (this.pc) {
      const videoSender = this.pc.getSenders().find((s) => s.track?.kind === 'video');
      if (videoSender) {
        await videoSender.replaceTrack(cameraTrack).catch(() => undefined);
      }
    }

    activeScreen.getTracks().forEach((t) => {
      t.onended = null;
      t.stop();
    });

    this.localMedia = { ...this.localMedia, screen: false };
    this.callbacks.onScreenShareChange?.(false);
    await this.broadcastMediaState();
  }

  async disconnect(options?: { skipPresence?: boolean }): Promise<void> {
    if (this.destroyed) {
      if (options?.skipPresence) return;
      await this.disconnectPromise;
      return;
    }
    this.destroyed = true;
    this.stopHeartbeat();
    const run = (async () => {
      await this.stopScreenShare().catch(() => undefined);
      if (!options?.skipPresence && this.pendingPresence) {
        await this.pendingPresence;
      }
      const shouldSendLeave = !options?.skipPresence && this.hasJoined;
      this.hasJoined = false;
      if (shouldSendLeave) {
        await this.sendPresence('leave', { audio: false, video: false, screen: false }).catch(
          () => undefined,
        );
      }
      if (this.pc) {
        this.pc.onicecandidate = null;
        this.pc.ontrack = null;
        this.pc.onconnectionstatechange = null;
        this.pc.oniceconnectionstatechange = null;
        this.pc.close();
        this.pc = null;
      }
      this.remoteStream = null;
      this.pendingIce = [];
      this.emitStatus('disconnected');
    })();
    this.disconnectPromise = run;
    await run;
  }
}
