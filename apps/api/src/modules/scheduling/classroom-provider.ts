import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { AppConfig, SANDBOX_CLASSROOM_WEBHOOK_SECRET } from '../../shared/config/app-config';

export const CLASSROOM_PROVIDERS = ['webrtc_p2p', 'livekit', 'daily'] as const;
export type ClassroomProviderName = (typeof CLASSROOM_PROVIDERS)[number];
export type ClassroomWebhookProviderName = 'livekit' | 'daily';
export type ClassroomParticipantRole = 'student' | 'teacher';
export type ClassroomRecordingStatus = 'none' | 'recording' | 'processing' | 'ready' | 'failed';
export type ClassroomParticipantEventType = 'joined' | 'left' | 'heartbeat';

export interface ClassroomIceServer {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export const DEFAULT_WEBRTC_ICE_SERVERS: ClassroomIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

function splitIceUrlList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/**
 * Resolves STUN + optional TURN ICE servers for native WebRTC P2P classrooms.
 * Supports both static TURN credentials and RFC-5766 / coturn time-limited HMAC-SHA1 secrets.
 */
export function resolveWebRtcIceServers(
  env: Pick<
    AppConfig['env'],
    | 'CLASSROOM_STUN_URLS'
    | 'CLASSROOM_TURN_URLS'
    | 'CLASSROOM_TURN_USERNAME'
    | 'CLASSROOM_TURN_CREDENTIAL'
    | 'CLASSROOM_TURN_SECRET'
  >,
  context: { userId: string; expSec: number },
): ClassroomIceServer[] {
  const customStunUrls = splitIceUrlList(env.CLASSROOM_STUN_URLS);
  const servers: ClassroomIceServer[] =
    customStunUrls.length > 0
      ? [{ urls: customStunUrls }]
      : DEFAULT_WEBRTC_ICE_SERVERS.map((server) => ({
          ...server,
          urls: Array.isArray(server.urls) ? [...server.urls] : server.urls,
        }));

  const turnUrls = splitIceUrlList(env.CLASSROOM_TURN_URLS);
  if (turnUrls.length > 0) {
    if (env.CLASSROOM_TURN_SECRET) {
      const username = `${context.expSec}:${context.userId}`;
      const credential = createHmac('sha1', env.CLASSROOM_TURN_SECRET)
        .update(username, 'utf8')
        .digest('base64');
      servers.push({ urls: turnUrls, username, credential });
    } else if (env.CLASSROOM_TURN_USERNAME && env.CLASSROOM_TURN_CREDENTIAL) {
      servers.push({
        urls: turnUrls,
        username: env.CLASSROOM_TURN_USERNAME,
        credential: env.CLASSROOM_TURN_CREDENTIAL,
      });
    }
  }

  return servers;
}

export const CLASSROOM_OPEN_BEFORE_MS = 15 * 60 * 1000;
export const CLASSROOM_CLOSE_AFTER_MS = 30 * 60 * 1000;

export interface IssueClassroomTokenInput {
  lessonId: string;
  sessionId?: string;
  roomName: string;
  userId: string;
  displayName: string;
  role: ClassroomParticipantRole;
  now: Date;
  windowCloseAt: Date;
  peerConnected?: boolean;
  providerOverride?: ClassroomProviderName;
}

export interface IssuedClassroomToken {
  mode: ClassroomProviderName;
  provider: ClassroomProviderName;
  session_id: string;
  room_id: string;
  participant_role: ClassroomParticipantRole;
  ice_servers: ClassroomIceServer[];
  peer_connected: boolean;
  room_url: string | null;
  token: string | null;
  expires_at: string;
}

export type NormalizedClassroomWebhookEvent =
  | {
      kind: 'participant';
      roomName: string;
      userId: string;
      eventType: 'joined' | 'left';
      occurredAt: Date;
      externalEventId: string | null;
    }
  | {
      kind: 'recording';
      roomName: string;
      status: Exclude<ClassroomRecordingStatus, 'none'>;
      recordingR2Key: string | null;
      durationSeconds: number | null;
      externalEventId: string | null;
    }
  | {
      kind: 'ignored';
      externalEventId: string | null;
    };

export interface RoleAttendanceSummary {
  first_joined_at: string | null;
  last_left_at: string | null;
  total_present_seconds: number;
}

export function isClassroomProvider(value: string): value is ClassroomWebhookProviderName {
  return value === 'livekit' || value === 'daily';
}

export function classroomRoomNameForLesson(lessonId: string): string {
  return `fd-lesson-${lessonId}`;
}

export function isWithinAttendanceWindow(startsAt: Date, endsAt: Date, now: Date): boolean {
  const nowMs = now.getTime();
  const openAtMs = startsAt.getTime() - CLASSROOM_OPEN_BEFORE_MS;
  const closeAtMs = endsAt.getTime() + CLASSROOM_CLOSE_AFTER_MS;
  return nowMs >= openAtMs && nowMs <= closeAtMs;
}

export function isWithinClassroomWindow(
  startsAt: Date,
  endsAt: Date,
  now: Date,
  role: ClassroomParticipantRole = 'teacher',
): boolean {
  const nowMs = now.getTime();
  const closeAtMs = endsAt.getTime() + CLASSROOM_CLOSE_AFTER_MS;
  if (role === 'student') {
    return nowMs <= closeAtMs;
  }
  return isWithinAttendanceWindow(startsAt, endsAt, now);
}

function safeEqualText(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

export function signHs256Jwt(payload: Record<string, unknown>, secret: string): string {
  const headerSegment = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }), 'utf8').toString(
    'base64url',
  );
  const payloadSegment = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const signature = createHmac('sha256', secret).update(signingInput, 'utf8').digest('base64url');
  return `${signingInput}.${signature}`;
}

export function verifyHs256Jwt(
  token: string,
  secret: string,
  now: Date = new Date(),
): Record<string, unknown> | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerSeg, payloadSeg, sigSeg] = parts;
  if (!headerSeg || !payloadSeg || !sigSeg) return null;

  const signingInput = `${headerSeg}.${payloadSeg}`;
  const expectedSig = createHmac('sha256', secret).update(signingInput, 'utf8').digest('base64url');
  if (!safeEqualText(sigSeg, expectedSig)) return null;

  try {
    const header = JSON.parse(Buffer.from(headerSeg, 'base64url').toString('utf8')) as {
      alg?: unknown;
    };
    if (header.alg !== 'HS256') return null;
    const payload = JSON.parse(Buffer.from(payloadSeg, 'base64url').toString('utf8')) as Record<
      string,
      unknown
    >;
    const nowSec = Math.floor(now.getTime() / 1000);
    if (typeof payload.exp === 'number' && nowSec > payload.exp) return null;
    if (typeof payload.nbf === 'number' && nowSec < payload.nbf) return null;
    return payload;
  } catch {
    return null;
  }
}

export function signHmacSha256Hex(rawBody: Buffer | string, secret: string): string {
  return createHmac('sha256', secret).update(rawBody).digest('hex');
}

function readHeader(
  headers: Record<string, string | string[] | undefined>,
  name: string,
): string | null {
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== name.toLowerCase()) continue;
    const first = Array.isArray(value) ? value[0] : value;
    if (typeof first === 'string' && first.trim()) return first.trim();
  }
  return null;
}

export function verifyClassroomWebhookSignature(input: {
  provider: ClassroomProviderName;
  rawBody: Buffer;
  headers: Record<string, string | string[] | undefined>;
  secret: string;
  now?: Date;
}): boolean {
  if (!input.secret) return false;

  const hmacHeader =
    readHeader(input.headers, 'x-classroom-signature') ??
    readHeader(input.headers, 'x-webhook-signature') ??
    readHeader(input.headers, 'x-daily-signature');

  if (hmacHeader) {
    const expectedHex = createHmac('sha256', input.secret).update(input.rawBody).digest('hex');
    const expectedBase64 = createHmac('sha256', input.secret)
      .update(input.rawBody)
      .digest('base64');
    const normalized = hmacHeader.startsWith('sha256=')
      ? hmacHeader.slice('sha256='.length).trim()
      : hmacHeader;
    if (safeEqualText(normalized.toLowerCase(), expectedHex)) return true;
    if (safeEqualText(normalized, expectedBase64)) return true;
    return false;
  }

  if (input.provider === 'livekit') {
    const authHeader = readHeader(input.headers, 'authorization');
    if (authHeader) {
      const token = authHeader.toLowerCase().startsWith('bearer ')
        ? authHeader.slice(7).trim()
        : authHeader;
      const claims = verifyHs256Jwt(token, input.secret, input.now);
      if (!claims || typeof claims.sha256 !== 'string') return false;
      const bodyHashBase64 = createHash('sha256').update(input.rawBody).digest('base64');
      return safeEqualText(claims.sha256, bodyHashBase64);
    }
  }

  return false;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(record: Record<string, unknown> | null, ...keys: string[]): string | null {
  if (!record) return null;
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return null;
}

function parseTimestamp(value: unknown): Date {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const ms = value > 10_000_000_000 ? value : value * 1000;
    return new Date(ms);
  }
  if (typeof value === 'string' && value.trim()) {
    const parsed = new Date(value.trim());
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  return new Date();
}

function readOptionalInt(record: Record<string, unknown> | null, ...keys: string[]): number | null {
  if (!record) return null;
  for (const key of keys) {
    const val = record[key];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      return Math.round(val);
    }
  }
  return null;
}

function sanitizeR2Key(candidate: string | null): string | null {
  if (!candidate) return null;
  const trimmed = candidate.replace(/^\/+/, '').trim();
  if (!trimmed || trimmed.includes('..') || trimmed.includes('\0') || trimmed.length > 512) {
    return null;
  }
  return trimmed;
}

export function normalizeClassroomWebhookEvent(
  provider: ClassroomProviderName,
  rawPayload: unknown,
): NormalizedClassroomWebhookEvent {
  const root = asRecord(rawPayload);
  if (!root) return { kind: 'ignored', externalEventId: null };

  const rawEventId = readString(root, 'id', 'event_id', 'external_event_id');
  const externalEventId = rawEventId ? `${provider}:${rawEventId}` : null;

  const eventName = (readString(root, 'event', 'type') ?? '').toLowerCase();
  const nestedPayload = asRecord(root.payload);
  const roomObj = asRecord(root.room);
  const participantObj = asRecord(root.participant);
  const egressObj = asRecord(root.egressInfo) ?? asRecord(root.recording) ?? nestedPayload;

  const roomName =
    readString(root, 'room_name', 'roomName') ??
    readString(roomObj, 'name') ??
    readString(nestedPayload, 'room_name', 'room');

  if (
    eventName === 'participant_joined' ||
    eventName === 'participant.joined' ||
    eventName === 'joined' ||
    eventName === 'participant_left' ||
    eventName === 'participant.left' ||
    eventName === 'left'
  ) {
    const userId =
      readString(participantObj, 'identity', 'user_id', 'id') ??
      readString(nestedPayload, 'user_id', 'identity', 'participant_id') ??
      readString(root, 'user_id', 'identity');
    if (!roomName || !userId) return { kind: 'ignored', externalEventId };
    const eventType: 'joined' | 'left' =
      eventName === 'participant_left' || eventName === 'participant.left' || eventName === 'left'
        ? 'left'
        : 'joined';
    const occurredAt = parseTimestamp(
      root.occurred_at ??
        root.createdAt ??
        root.event_ts ??
        nestedPayload?.joined_at ??
        nestedPayload?.left_at ??
        root.timestamp,
    );
    return {
      kind: 'participant',
      roomName,
      userId,
      eventType,
      occurredAt,
      externalEventId,
    };
  }

  if (
    eventName === 'egress_started' ||
    eventName === 'recording.started' ||
    eventName === 'recording_started' ||
    eventName === 'egress_ended' ||
    eventName === 'recording.ready-to-download' ||
    eventName === 'recording_ready' ||
    eventName === 'recording.error' ||
    eventName === 'recording_failed'
  ) {
    if (!roomName) return { kind: 'ignored', externalEventId };
    const egressStatus = (readString(egressObj, 'status') ?? '').toUpperCase();
    let status: Exclude<ClassroomRecordingStatus, 'none'> = 'processing';
    if (
      eventName === 'egress_started' ||
      eventName === 'recording.started' ||
      eventName === 'recording_started'
    ) {
      status = 'recording';
    } else if (
      eventName === 'recording.error' ||
      eventName === 'recording_failed' ||
      egressStatus === 'EGRESS_FAILED' ||
      egressStatus === 'EGRESS_ABORTED' ||
      egressStatus === 'FAILED'
    ) {
      status = 'failed';
    } else if (
      eventName === 'recording.ready-to-download' ||
      eventName === 'recording_ready' ||
      egressStatus === 'EGRESS_COMPLETE' ||
      egressStatus === 'READY' ||
      eventName === 'egress_ended'
    ) {
      status = 'ready';
    }
    const fileResults = Array.isArray(egressObj?.fileResults) ? egressObj.fileResults : [];
    const firstFile = asRecord(fileResults[0]);
    const recordingR2Key = sanitizeR2Key(
      readString(egressObj, 'recording_r2_key', 'r2_key', 's3_key') ??
        readString(firstFile, 'filename', 'location') ??
        readString(root, 'recording_r2_key', 'r2_key'),
    );
    const durationSeconds =
      readOptionalInt(egressObj, 'duration_seconds', 'duration') ??
      readOptionalInt(root, 'duration_seconds', 'duration');
    return {
      kind: 'recording',
      roomName,
      status,
      recordingR2Key,
      durationSeconds,
      externalEventId,
    };
  }

  return { kind: 'ignored', externalEventId };
}

export function summarizeAttendanceEvents(
  events: ReadonlyArray<{
    user_id: string;
    role: ClassroomParticipantRole;
    event_type: ClassroomParticipantEventType;
    occurred_at: Date | string;
  }>,
  attendanceWindow?: { startsAt: Date | string; endsAt: Date | string },
): { student: RoleAttendanceSummary; teacher: RoleAttendanceSummary } {
  const byRole: Record<ClassroomParticipantRole, RoleAttendanceSummary> = {
    student: { first_joined_at: null, last_left_at: null, total_present_seconds: 0 },
    teacher: { first_joined_at: null, last_left_at: null, total_present_seconds: 0 },
  };
  const openJoinByRole: Record<ClassroomParticipantRole, number | null> = {
    student: null,
    teacher: null,
  };
  const lastHeartbeatByRole: Record<ClassroomParticipantRole, number | null> = {
    student: null,
    teacher: null,
  };

  const rawWinStart = attendanceWindow
    ? new Date(attendanceWindow.startsAt).getTime() - CLASSROOM_OPEN_BEFORE_MS
    : Number.NaN;
  const rawWinEnd = attendanceWindow
    ? new Date(attendanceWindow.endsAt).getTime() + CLASSROOM_CLOSE_AFTER_MS
    : Number.NaN;
  const hasWindow =
    Number.isFinite(rawWinStart) && Number.isFinite(rawWinEnd) && rawWinEnd >= rawWinStart;

  const sorted = [...events].sort(
    (a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime(),
  );

  for (const ev of sorted) {
    const ts = new Date(ev.occurred_at);
    const ms = ts.getTime();
    if (Number.isNaN(ms)) continue;
    const summary = byRole[ev.role];
    if (ev.event_type === 'joined') {
      if (hasWindow && ms > rawWinEnd) continue;
      if (!hasWindow || ms >= rawWinStart) {
        if (!summary.first_joined_at) summary.first_joined_at = ts.toISOString();
      }
      if (openJoinByRole[ev.role] === null) {
        openJoinByRole[ev.role] = ms;
        lastHeartbeatByRole[ev.role] = null;
      }
    } else if (ev.event_type === 'heartbeat') {
      if (hasWindow && ms > rawWinEnd) continue;
      const openJoin = openJoinByRole[ev.role];
      if (!hasWindow || ms >= rawWinStart) {
        if (!summary.first_joined_at) {
          const effectiveJoinMs =
            hasWindow && openJoin !== null && openJoin < rawWinStart ? rawWinStart : ms;
          summary.first_joined_at = new Date(effectiveJoinMs).toISOString();
        }
      }
      if (openJoin === null) {
        openJoinByRole[ev.role] = ms;
        lastHeartbeatByRole[ev.role] = ms;
      } else if (ms >= openJoin) {
        lastHeartbeatByRole[ev.role] = ms;
      }
    } else {
      const joinedMs = openJoinByRole[ev.role];
      if (hasWindow && ms < rawWinStart) {
        openJoinByRole[ev.role] = null;
        lastHeartbeatByRole[ev.role] = null;
        continue;
      }
      if (joinedMs !== null && ms >= joinedMs) {
        const clampedStart = hasWindow ? Math.max(joinedMs, rawWinStart) : joinedMs;
        const clampedEnd = hasWindow ? Math.min(ms, rawWinEnd) : ms;
        if (clampedEnd >= clampedStart) {
          if (!summary.first_joined_at) {
            summary.first_joined_at = new Date(clampedStart).toISOString();
          }
          summary.total_present_seconds += Math.floor((clampedEnd - clampedStart) / 1000);
          summary.last_left_at = new Date(clampedEnd).toISOString();
        }
        openJoinByRole[ev.role] = null;
        lastHeartbeatByRole[ev.role] = null;
      } else if (!hasWindow || ms <= rawWinEnd) {
        summary.last_left_at = ts.toISOString();
      }
    }
  }

  for (const role of ['student', 'teacher'] as const) {
    const joinedMs = openJoinByRole[role];
    const hbMs = lastHeartbeatByRole[role];
    if (joinedMs !== null && hbMs !== null && hbMs > joinedMs) {
      const clampedStart = hasWindow ? Math.max(joinedMs, rawWinStart) : joinedMs;
      const clampedEnd = hasWindow ? Math.min(hbMs, rawWinEnd) : hbMs;
      if (clampedEnd > clampedStart) {
        if (!byRole[role].first_joined_at) {
          byRole[role].first_joined_at = new Date(clampedStart).toISOString();
        }
        byRole[role].total_present_seconds += Math.floor((clampedEnd - clampedStart) / 1000);
      }
    }
  }

  return byRole;
}

@Injectable()
export class ClassroomProvider {
  constructor(@Inject(AppConfig) private readonly config: AppConfig) {}

  hasLiveKitCredentials(): boolean {
    return Boolean(
      this.config.env.LIVEKIT_URL &&
      this.config.env.LIVEKIT_API_KEY &&
      this.config.env.LIVEKIT_API_SECRET,
    );
  }

  hasDailyCredentials(): boolean {
    return Boolean(this.config.env.DAILY_DOMAIN && this.config.env.DAILY_API_KEY);
  }

  defaultProvider(): ClassroomProviderName {
    if (this.config.env.CLASSROOM_EXECUTION_MODE === 'webrtc_p2p') {
      return 'webrtc_p2p';
    }
    return this.resolveEffectiveProvider(this.config.env.CLASSROOM_PROVIDER);
  }

  resolveEffectiveProvider(requested?: ClassroomProviderName): ClassroomProviderName {
    const candidate = requested ?? this.config.env.CLASSROOM_PROVIDER;
    if (candidate === 'webrtc_p2p') return 'webrtc_p2p';
    if (this.config.env.CLASSROOM_EXECUTION_MODE === 'webrtc_p2p') {
      return 'webrtc_p2p';
    }
    if (this.config.env.NODE_ENV === 'production') {
      if (candidate === 'livekit' && !this.hasLiveKitCredentials()) {
        return 'webrtc_p2p';
      }
      if (candidate === 'daily' && !this.hasDailyCredentials()) {
        return 'webrtc_p2p';
      }
    }
    return candidate;
  }

  resolveWebhookSecret(provider: ClassroomWebhookProviderName): string | null {
    const explicit =
      this.config.env.CLASSROOM_WEBHOOK_SECRET ??
      (provider === 'livekit'
        ? this.config.env.LIVEKIT_API_SECRET
        : (this.config.env.DAILY_WEBHOOK_SECRET ?? this.config.env.DAILY_API_KEY));
    if (explicit) return explicit;
    if (
      this.config.env.NODE_ENV !== 'production' &&
      this.config.env.CLASSROOM_EXECUTION_MODE === 'fixture'
    ) {
      return SANDBOX_CLASSROOM_WEBHOOK_SECRET;
    }
    return null;
  }

  async issueRoomToken(input: IssueClassroomTokenInput): Promise<IssuedClassroomToken> {
    const provider = this.resolveEffectiveProvider(input.providerOverride);
    const nowSec = Math.floor(input.now.getTime() / 1000);
    const windowCloseSec = Math.floor(input.windowCloseAt.getTime() / 1000);
    const maxTtl = this.config.env.CLASSROOM_TOKEN_TTL_SECONDS;
    const effectiveTtl = Math.max(60, Math.min(maxTtl, windowCloseSec - nowSec + 60));
    const expSec = nowSec + effectiveTtl;
    const expiresAt = new Date(expSec * 1000).toISOString();
    const sessionId = input.sessionId ?? input.lessonId;
    const peerConnected = input.peerConnected ?? false;

    if (provider === 'webrtc_p2p') {
      const turnExpSec = Math.min(nowSec + 14_400, Math.max(expSec, windowCloseSec + 60));
      return {
        mode: 'webrtc_p2p',
        provider: 'webrtc_p2p',
        session_id: sessionId,
        room_id: input.roomName,
        participant_role: input.role,
        ice_servers: resolveWebRtcIceServers(this.config.env, {
          userId: input.userId,
          expSec: turnExpSec,
        }),
        peer_connected: peerConnected,
        room_url: null,
        token: null,
        expires_at: expiresAt,
      };
    }

    if (provider === 'daily') {
      const domain = this.config.env.DAILY_DOMAIN ?? 'fluentduo-sandbox.daily.co';
      const secret =
        this.config.env.DAILY_API_KEY ??
        this.config.env.CLASSROOM_WEBHOOK_SECRET ??
        SANDBOX_CLASSROOM_WEBHOOK_SECRET;
      const token = signHs256Jwt(
        {
          r: input.roomName,
          u: input.userId,
          user_name: input.displayName,
          o: input.role === 'teacher',
          iat: nowSec,
          exp: expSec,
          jti: randomUUID(),
        },
        secret,
      );
      return {
        mode: 'daily',
        provider: 'daily',
        session_id: sessionId,
        room_id: input.roomName,
        participant_role: input.role,
        ice_servers: [],
        peer_connected: peerConnected,
        room_url: `https://${domain}/${encodeURIComponent(input.roomName)}`,
        token,
        expires_at: expiresAt,
      };
    }

    const roomUrl = this.config.env.LIVEKIT_URL ?? 'wss://livekit.sandbox.fluentduo.invalid';
    const apiKey = this.config.env.LIVEKIT_API_KEY ?? 'fluentduo-sandbox-livekit-key';
    const apiSecret =
      this.config.env.LIVEKIT_API_SECRET ??
      this.config.env.CLASSROOM_WEBHOOK_SECRET ??
      SANDBOX_CLASSROOM_WEBHOOK_SECRET;

    const token = signHs256Jwt(
      {
        iss: apiKey,
        sub: input.userId,
        name: input.displayName,
        nbf: nowSec,
        exp: expSec,
        jti: randomUUID(),
        metadata: JSON.stringify({ role: input.role, lesson_id: input.lessonId }),
        video: {
          roomJoin: true,
          room: input.roomName,
          canPublish: true,
          canSubscribe: true,
          canPublishData: true,
        },
      },
      apiSecret,
    );

    return {
      mode: 'livekit',
      provider: 'livekit',
      session_id: sessionId,
      room_id: input.roomName,
      participant_role: input.role,
      ice_servers: [],
      peer_connected: peerConnected,
      room_url: roomUrl,
      token,
      expires_at: expiresAt,
    };
  }
}
