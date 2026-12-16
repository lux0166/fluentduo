import type {
  ClassroomPresenceBody,
  ClassroomSignalBody,
  ClassroomTokenResponse,
} from './classroom-booking-api';
import { formatWaitDurationVi } from './classroom-window';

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
    if (remainingSec >= 3600) {
      return {
        phase: 'upcoming',
        label: `Bắt đầu sau ${formatWaitDurationVi(Math.ceil(remainingSec / 60))}`,
      };
    }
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
  onDataChannelMessage?: (raw: string) => void;
  onDataChannelStateChange?: (open: boolean) => void;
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
  signalRetryDelaysMs?: readonly number[];
}

const DEFAULT_HEARTBEAT_MS = 30_000;
const DEFAULT_SIGNAL_RETRY_DELAYS_MS: readonly number[] = [200, 500];
export const CLASSROOM_COLLAB_CHANNEL = 'fluentduo-collab';

const TRANSIENT_SIGNAL_CODES = new Set([
  'SERVICE_UNAVAILABLE',
  'BAD_GATEWAY',
  'GATEWAY_TIMEOUT',
  'NETWORK_ERROR',
  'TIMEOUT',
  'ECONNRESET',
  'INTERNAL_ERROR',
]);

export function isTransientSignalError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof TypeError) return true;
  if (typeof error === 'object') {
    const rec = error as { status?: unknown; code?: unknown; name?: unknown; message?: unknown };
    if (typeof rec.status === 'number') {
      if (rec.status === 0 || rec.status === 429 || rec.status >= 500) return true;
      if (rec.status >= 400 && rec.status < 500) return false;
    }
    if (typeof rec.code === 'string' && TRANSIENT_SIGNAL_CODES.has(rec.code.toUpperCase())) {
      return true;
    }
    if (rec.name === 'AbortError' || rec.name === 'TimeoutError') return true;
    if (
      typeof rec.message === 'string' &&
      /\b(500|502|503|504|429)\b|service_unavailable|bad gateway|gateway timeout|network|failed to fetch|connection reset|timeout/i.test(
        rec.message,
      )
    ) {
      return true;
    }
  }
  return false;
}

export class ClassroomWebRtcController {
  private readonly lessonId: string;
  private readonly role: ClassroomParticipantRole;
  private readonly iceServers: RTCIceServer[];
  private readonly sendSignal: ClassroomWebRtcOptions['sendSignal'];
  private readonly sendPresence: ClassroomWebRtcOptions['sendPresence'];
  private readonly peerFactory: WebRtcPeerFactory;
  private readonly heartbeatIntervalMs: number;
  private readonly signalRetryDelaysMs: readonly number[];
  private readonly callbacks: ClassroomWebRtcCallbacks;

  private pc: RTCPeerConnection | null = null;
  private collabChannel: RTCDataChannel | null = null;
  private sendersByKind: Partial<Record<'audio' | 'video', RTCRtpSender>> = {};
  private localStream: MediaStream | null = null;
  private screenStream: MediaStream | null = null;
  private previousCameraTrack: MediaStreamTrack | null = null;
  private remoteStream: MediaStream | null = null;
  private pendingIce: RTCIceCandidateInit[] = [];
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private signalingChain: Promise<void> = Promise.resolve();
  private makingOffer = false;
  private pendingOffer: { iceRestart: boolean } | null = null;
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
    this.signalRetryDelaysMs = options.signalRetryDelaysMs ?? DEFAULT_SIGNAL_RETRY_DELAYS_MS;
    this.peerConnected = Boolean(options.initialPeerConnected);
    this.callbacks = {
      ...(options.onStatusChange ? { onStatusChange: options.onStatusChange } : {}),
      ...(options.onPeerConnectedChange
        ? { onPeerConnectedChange: options.onPeerConnectedChange }
        : {}),
      ...(options.onRemoteStream ? { onRemoteStream: options.onRemoteStream } : {}),
      ...(options.onRemoteMediaState ? { onRemoteMediaState: options.onRemoteMediaState } : {}),
      ...(options.onScreenShareChange ? { onScreenShareChange: options.onScreenShareChange } : {}),
      ...(options.onDataChannelMessage
        ? { onDataChannelMessage: options.onDataChannelMessage }
        : {}),
      ...(options.onDataChannelStateChange
        ? { onDataChannelStateChange: options.onDataChannelStateChange }
        : {}),
      ...(options.onError ? { onError: options.onError } : {}),
    };
  }

  getLessonId(): string {
    return this.lessonId;
  }

  getLocalMediaState(): PeerMediaState {
    return { ...this.localMedia };
  }

  isDataChannelOpen(): boolean {
    return Boolean(!this.destroyed && this.collabChannel?.readyState === 'open');
  }

  sendDataChannelMessage(payload: string): boolean {
    if (this.destroyed || !this.collabChannel || this.collabChannel.readyState !== 'open') {
      return false;
    }
    try {
      this.collabChannel.send(payload);
      return true;
    } catch {
      return false;
    }
  }

  private clearDataChannel(closeChannel: boolean): void {
    const channel = this.collabChannel;
    if (!channel) return;
    this.collabChannel = null;
    channel.onopen = null;
    channel.onclose = null;
    channel.onerror = null;
    channel.onmessage = null;
    if (closeChannel) {
      try {
        channel.close();
      } catch {
        // Ignore close errors
      }
    }
  }

  private bindDataChannel(channel: RTCDataChannel): void {
    if (this.collabChannel && this.collabChannel !== channel) {
      this.clearDataChannel(false);
    }
    this.collabChannel = channel;
    channel.onopen = () => {
      if (!this.destroyed && this.collabChannel === channel) {
        this.callbacks.onDataChannelStateChange?.(true);
      }
    };
    channel.onclose = () => {
      if (this.collabChannel === channel) {
        this.collabChannel = null;
      }
      if (!this.destroyed) {
        this.callbacks.onDataChannelStateChange?.(false);
      }
    };
    channel.onerror = () => {
      if (!this.destroyed && channel.readyState !== 'open') {
        this.callbacks.onDataChannelStateChange?.(false);
      }
    };
    channel.onmessage = (event) => {
      if (this.destroyed) return;
      if (typeof event.data === 'string') {
        this.callbacks.onDataChannelMessage?.(event.data);
      }
    };
    if (channel.readyState === 'open' && !this.destroyed) {
      this.callbacks.onDataChannelStateChange?.(true);
    }
  }

  private async sendSignalResilient(
    kind: ClassroomSignalBody['kind'],
    payload: Record<string, unknown>,
    options?: { retries?: number; notifyOnFailure?: boolean },
  ): Promise<boolean> {
    if (this.destroyed) return false;
    const maxRetries = Math.max(0, options?.retries ?? 2);
    for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
      if (this.destroyed) return false;
      try {
        await this.sendSignal(kind, payload);
        return true;
      } catch (error) {
        if (this.destroyed) return false;
        const canRetry = attempt < maxRetries && isTransientSignalError(error);
        if (!canRetry) {
          if (options?.notifyOnFailure) {
            this.callbacks.onError?.('Đường truyền đang tạm gián đoạn. Hãy thử kết nối lại.');
          }
          return false;
        }
        const delayMs =
          this.signalRetryDelaysMs[attempt] ??
          this.signalRetryDelaysMs[this.signalRetryDelaysMs.length - 1] ??
          500;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, Math.max(0, delayMs));
          if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
            (timer as { unref?: () => void }).unref?.();
          }
        });
      }
    }
    return false;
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

  private findSender(kind: 'audio' | 'video'): RTCRtpSender | undefined {
    const cached = this.sendersByKind[kind];
    if (cached) return cached;
    if (!this.pc) return undefined;
    const fromSenders = this.pc.getSenders().find((s) => s.track?.kind === kind);
    if (fromSenders) {
      this.sendersByKind[kind] = fromSenders;
      return fromSenders;
    }
    return undefined;
  }

  private ensurePeerConnection(): RTCPeerConnection {
    if (this.pc) return this.pc;
    const pc = this.peerFactory({ iceServers: this.iceServers });
    this.pc = pc;
    this.sendersByKind = {};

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
      void this.sendSignalResilient(
        'ice',
        { candidate: serialized },
        { retries: 1, notifyOnFailure: false },
      );
    };

    pc.ontrack = (event) => {
      if (this.destroyed) return;
      const incoming = event.streams[0];
      const tracks: MediaStreamTrack[] = [];
      const seen = new Set<MediaStreamTrack>();
      const pushTrack = (track: MediaStreamTrack | undefined) => {
        if (!track || seen.has(track)) return;
        seen.add(track);
        tracks.push(track);
      };
      if (incoming) {
        if (typeof incoming.getTracks === 'function') {
          incoming.getTracks().forEach(pushTrack);
        }
        pushTrack(event.track);
        this.remoteStream =
          typeof MediaStream !== 'undefined' && tracks.length > 0
            ? new MediaStream(tracks)
            : incoming;
      } else if (event.track) {
        if (this.remoteStream && typeof this.remoteStream.getTracks === 'function') {
          this.remoteStream.getTracks().forEach(pushTrack);
        }
        pushTrack(event.track);
        if (typeof MediaStream !== 'undefined') {
          this.remoteStream = new MediaStream(tracks);
        }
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

    pc.ondatachannel = (event) => {
      if (this.destroyed || !event.channel) return;
      if (event.channel.label === CLASSROOM_COLLAB_CHANNEL || !this.collabChannel) {
        this.bindDataChannel(event.channel);
      }
    };

    if (shouldInitiateOffer(this.role) && typeof pc.createDataChannel === 'function') {
      const channel = pc.createDataChannel(CLASSROOM_COLLAB_CHANNEL, { ordered: true });
      this.bindDataChannel(channel);
    }

    if (this.localStream) {
      for (const track of this.localStream.getTracks()) {
        const sender = pc.addTrack(track, this.localStream);
        if (track.kind === 'audio' || track.kind === 'video') {
          this.sendersByKind[track.kind] = sender;
        }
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

    if (!this.pc) return;
    let addedNewSender = false;
    const desiredTracks: Record<'audio' | 'video', MediaStreamTrack | null> = {
      audio: audioTracks.find((t) => t.readyState === 'live') ?? null,
      video: videoTracks.find((t) => t.readyState === 'live') ?? null,
    };

    for (const kind of ['audio', 'video'] as const) {
      if (kind === 'video' && this.screenStream) {
        continue;
      }
      const track = desiredTracks[kind];
      const existing = this.findSender(kind);
      if (track) {
        if (existing) {
          if (existing.track !== track) {
            void existing.replaceTrack(track).catch(() => undefined);
          }
        } else if (stream) {
          const sender = this.pc.addTrack(track, stream);
          this.sendersByKind[kind] = sender;
          addedNewSender = true;
        }
      } else if (existing && existing.track !== null) {
        void existing.replaceTrack(null).catch(() => undefined);
      }
    }

    if (this.peerConnected && addedNewSender) {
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
    await this.sendSignalResilient(
      'media_state',
      { ...this.localMedia },
      { retries: 1, notifyOnFailure: false },
    );
  }

  private async flushPendingOffer(): Promise<void> {
    if (this.destroyed || !this.pendingOffer || this.makingOffer) return;
    if (!this.pc || this.pc.signalingState !== 'stable') return;
    const next = this.pendingOffer;
    this.pendingOffer = null;
    await this.initiateOffer(next.iceRestart);
  }

  private async initiateOffer(iceRestart: boolean): Promise<void> {
    if (this.destroyed) return;
    const pc = this.ensurePeerConnection();
    if (this.makingOffer || pc.signalingState !== 'stable') {
      this.pendingOffer = {
        iceRestart: Boolean(this.pendingOffer?.iceRestart || iceRestart),
      };
      return;
    }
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
      await this.sendSignalResilient(
        'offer',
        {
          sdp: { type: offer.type, sdp: offer.sdp ?? '' },
        },
        { retries: 2, notifyOnFailure: true },
      );
    } catch {
      if (!this.destroyed) {
        this.callbacks.onError?.('Đường truyền đang tạm gián đoạn. Hãy thử kết nối lại.');
      }
    } finally {
      this.makingOffer = false;
      if (this.pendingOffer && !this.destroyed && this.pc?.signalingState === 'stable') {
        void this.flushPendingOffer().catch(() => undefined);
      }
    }
  }

  private async requestRenegotiation(): Promise<void> {
    if (this.destroyed) return;
    if (shouldInitiateOffer(this.role)) {
      await this.initiateOffer(false);
    } else {
      await this.sendSignalResilient(
        'renegotiate',
        { reason: 'track_updated' },
        { retries: 2, notifyOnFailure: false },
      );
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
      await this.sendSignalResilient(
        'renegotiate',
        { reason: 'ice_restart' },
        { retries: 2, notifyOnFailure: true },
      );
    }
  }

  private enqueueSignaling(task: () => Promise<void>): Promise<void> {
    const next = this.signalingChain.then(async () => {
      if (this.destroyed) return;
      await task();
    });
    this.signalingChain = next.catch(() => undefined);
    return next;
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
        await this.enqueueSignaling(() => this.initiateOffer(false));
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

    await this.enqueueSignaling(async () => {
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
        try {
          await pc.setRemoteDescription(sdp);
          await this.flushPendingIce();
          const answer = await pc.createAnswer();
          if (this.destroyed) return;
          await pc.setLocalDescription(answer);
          await this.sendSignalResilient(
            'answer',
            {
              sdp: { type: answer.type, sdp: answer.sdp ?? '' },
            },
            { retries: 2, notifyOnFailure: true },
          );
          if (!this.destroyed && this.isTransportConnected(pc)) {
            this.emitStatus('connected');
          }
          await this.flushPendingOffer();
        } catch {
          if (!this.destroyed) {
            this.callbacks.onError?.('Đường truyền đang tạm gián đoạn. Hãy thử kết nối lại.');
          }
        }
        return;
      }

      if (kind === 'answer') {
        const sdp = body.sdp as RTCSessionDescriptionInit | undefined;
        if (!sdp || typeof sdp.sdp !== 'string') return;
        if (pc.signalingState !== 'have-local-offer') return;
        try {
          await pc.setRemoteDescription(sdp);
          await this.flushPendingIce();
          if (!this.destroyed && this.isTransportConnected(pc)) {
            this.emitStatus('connected');
          }
          await this.flushPendingOffer();
        } catch (err) {
          const latestState: RTCSignalingState | undefined = this.pc?.signalingState;
          const isStaleState =
            latestState === 'stable' ||
            (typeof err === 'object' &&
              err !== null &&
              'name' in err &&
              (err as { name?: unknown }).name === 'InvalidStateError');
          if (!isStaleState && !this.destroyed) {
            this.callbacks.onError?.('Đường truyền đang tạm gián đoạn. Hãy thử kết nối lại.');
          }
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
            this.callbacks.onError?.('Đường truyền đang bị gián đoạn. Đang thử kết nối lại.');
          }
        });
      }
    });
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
    const videoSender = this.findSender('video');
    if (videoSender) {
      this.previousCameraTrack = videoSender.track ?? null;
      await videoSender.replaceTrack(screenTrack);
    } else {
      this.previousCameraTrack = null;
      this.sendersByKind.video = pc.addTrack(screenTrack, displayStream);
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
      const videoSender = this.findSender('video');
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
      this.clearDataChannel(true);
      this.callbacks.onDataChannelStateChange?.(false);
      if (this.pc) {
        this.pc.onicecandidate = null;
        this.pc.ontrack = null;
        this.pc.ondatachannel = null;
        this.pc.onconnectionstatechange = null;
        this.pc.oniceconnectionstatechange = null;
        this.pc.close();
        this.pc = null;
      }
      this.sendersByKind = {};
      this.pendingOffer = null;
      this.remoteStream = null;
      this.pendingIce = [];
      this.emitStatus('disconnected');
    })();
    this.disconnectPromise = run;
    await run;
  }
}
