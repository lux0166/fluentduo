import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Client } from 'pg';
import { AppConfig } from '../config/app-config';
import { Database } from '../database/database';

export const REALTIME_NOTIFY_CHANNEL = 'fluentduo_events';
export const SSE_HEARTBEAT_MS = 25_000;
export const MAX_SSE_STREAMS_PER_USER = 5;
const MAX_NOTIFY_BYTES = 7500;

export type RealtimeEventName =
  | 'chat.message'
  | 'chat.read'
  | 'notification.created'
  | 'payment_order.updated'
  | 'ticket.updated'
  | 'classroom.signal'
  | 'classroom.peer'
  | 'classroom.scratchpad'
  | 'classroom.whiteboard'
  | 'classroom.agenda'
  | 'classroom.notes'
  | 'classroom.assignment';

export interface RealtimeEnvelope {
  id: string;
  user_id: string;
  event: RealtimeEventName;
  data: Record<string, unknown>;
  emitted_at: string;
}

function userChannel(userId: string): string {
  return `user:${userId}`;
}

function isDummyContractDatabaseUrl(databaseUrl: string): boolean {
  try {
    const parsed = new URL(databaseUrl);
    return (
      parsed.hostname === '127.0.0.1' && parsed.port === '1' && parsed.pathname === '/contract'
    );
  } catch {
    return false;
  }
}

export function buildCompactPayload(envelope: RealtimeEnvelope): string {
  const full = JSON.stringify(envelope);
  if (Buffer.byteLength(full, 'utf8') <= MAX_NOTIFY_BYTES) {
    return full;
  }
  const compactData: Record<string, unknown> = { truncated: true };
  for (const key of [
    'thread_id',
    'message_id',
    'notification_id',
    'lesson_id',
    'order_id',
    'order_code',
    'ticket_id',
    'ticket_code',
    'status',
    'action',
    'kind',
    'from_user_id',
    'from_role',
    'action_url',
    'entity_type',
    'entity_id',
    'version',
    'updated_by',
    'updated_at',
    'has_notes',
    'enrollment_id',
    'assignment_id',
    'title',
  ]) {
    if (envelope.data[key] !== undefined) {
      compactData[key] = envelope.data[key];
    }
  }
  return JSON.stringify({ ...envelope, data: compactData });
}

@Injectable()
export class RealtimeBusService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeBusService.name);
  private readonly emitter = new EventEmitter();
  private readonly activeStreams = new Set<() => void>();
  private readonly activeStreamsByUser = new Map<
    string,
    Map<(reason?: string) => void, string | undefined>
  >();
  private readonly activeStreamsBySession = new Map<string, Set<(reason?: string) => void>>();
  private listenClient: Client | undefined;
  private listenQueryQueue: Promise<unknown> = Promise.resolve();
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private connectingPromise: Promise<void> | undefined;
  private reconnectAttempt = 0;
  private destroyed = false;

  constructor(
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(Database) private readonly db: Database,
  ) {
    this.emitter.setMaxListeners(0);
  }

  async onModuleInit(): Promise<void> {
    if (isDummyContractDatabaseUrl(this.config.env.DATABASE_URL)) {
      return;
    }
    await this.connectListener();
  }

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
    for (const cleanup of [...this.activeStreams]) {
      cleanup();
    }
    this.activeStreams.clear();
    this.activeStreamsByUser.clear();
    this.activeStreamsBySession.clear();
    this.emitter.removeAllListeners();

    if (this.connectingPromise) {
      await this.connectingPromise.catch(() => undefined);
    }
    const client = this.listenClient;
    this.listenClient = undefined;
    if (client) {
      await this.safeCloseClient(client);
    }
  }

  private async safeCloseClient(client: Client): Promise<void> {
    client.removeAllListeners();
    client.on('error', () => undefined);
    await client.end().catch(() => undefined);
  }

  private runListenQuery(client: Client, sql: string): Promise<unknown> {
    const next = this.listenQueryQueue.catch(() => undefined).then(() => client.query(sql));
    this.listenQueryQueue = next.catch(() => undefined);
    return next;
  }

  private async connectListener(): Promise<void> {
    if (this.destroyed || this.listenClient) return;
    if (this.connectingPromise) return this.connectingPromise;

    const run = (async () => {
      const client = new Client({ connectionString: this.config.env.DATABASE_URL });
      let disconnected = false;
      const handleDisconnect = () => {
        if (disconnected) return;
        disconnected = true;
        if (this.listenClient === client) {
          this.listenClient = undefined;
        }
        void this.safeCloseClient(client);
        if (!this.destroyed) {
          this.scheduleReconnect();
        }
      };

      client.on('error', (error: Error & { code?: string }) => {
        if (!this.destroyed) {
          this.logger.warn(`Realtime PG listener error code=${error?.code ?? 'unknown'}`);
        }
        handleDisconnect();
      });
      client.on('end', () => {
        handleDisconnect();
      });
      client.on('notification', (msg) => {
        if (msg.channel !== REALTIME_NOTIFY_CHANNEL || !msg.payload) return;
        try {
          const parsed = JSON.parse(msg.payload) as Partial<RealtimeEnvelope>;
          if (
            !parsed ||
            typeof parsed.user_id !== 'string' ||
            typeof parsed.event !== 'string' ||
            typeof parsed.id !== 'string'
          ) {
            return;
          }
          this.emitter.emit(userChannel(parsed.user_id), {
            id: parsed.id,
            user_id: parsed.user_id,
            event: parsed.event as RealtimeEventName,
            data:
              parsed.data && typeof parsed.data === 'object' && !Array.isArray(parsed.data)
                ? parsed.data
                : {},
            emitted_at:
              typeof parsed.emitted_at === 'string' ? parsed.emitted_at : new Date().toISOString(),
          } satisfies RealtimeEnvelope);
        } catch {
          // Ignore malformed notification payloads
        }
      });

      try {
        await client.connect();
        if (this.destroyed) {
          await this.safeCloseClient(client);
          return;
        }
        await this.runListenQuery(client, `LISTEN ${REALTIME_NOTIFY_CHANNEL}`);
        if (this.destroyed) {
          await this.safeCloseClient(client);
          return;
        }
        this.listenClient = client;
        this.reconnectAttempt = 0;
      } catch (error) {
        await this.safeCloseClient(client);
        if (!this.destroyed) {
          const code =
            error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
          this.logger.warn(`Realtime PG listener connect deferred code=${code}`);
          this.scheduleReconnect();
        }
      }
    })().finally(() => {
      if (this.connectingPromise === run) {
        this.connectingPromise = undefined;
      }
    });

    this.connectingPromise = run;
    return run;
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer) return;
    const delayMs = Math.min(1000 * 2 ** Math.min(this.reconnectAttempt, 5), 30_000);
    this.reconnectAttempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.connectListener();
    }, delayMs);
    this.reconnectTimer.unref();
  }

  async publishAfterCommit(
    userId: string,
    eventName: RealtimeEventName,
    payload: Record<string, unknown> = {},
  ): Promise<void> {
    if (this.destroyed || !userId) return;
    const envelope: RealtimeEnvelope = {
      id: randomUUID(),
      user_id: userId,
      event: eventName,
      data: payload,
      emitted_at: new Date().toISOString(),
    };
    const full = JSON.stringify(envelope);
    if (Buffer.byteLength(full, 'utf8') > MAX_NOTIFY_BYTES && eventName === 'classroom.signal') {
      // Deliver full WebRTC SDP intact locally without PG NOTIFY 8KB truncation
      this.emitter.emit(userChannel(userId), envelope);
      return;
    }
    const serialized = buildCompactPayload(envelope);
    try {
      await this.db.query('SELECT pg_notify($1, $2)', [REALTIME_NOTIFY_CHANNEL, serialized]);
    } catch (error) {
      const code =
        error && typeof error === 'object' && 'code' in error ? String(error.code) : 'unknown';
      this.logger.warn(`Realtime pg_notify failed event=${eventName} code=${code}`);
      if (eventName.startsWith('classroom.')) {
        this.emitter.emit(userChannel(userId), envelope);
      }
    }
  }

  openStream(userId: string, req: Request, res: Response, sessionId?: string): void {
    if (this.destroyed) {
      res.status(503).end();
      return;
    }

    const existingForUser = this.activeStreamsByUser.get(userId);
    if (existingForUser && existingForUser.size >= MAX_SSE_STREAMS_PER_USER) {
      res.setHeader('Retry-After', '5');
      res.setHeader('Content-Type', 'application/problem+json');
      res.status(429).json({
        type: 'about:blank',
        title: 'Too Many Requests',
        status: 429,
        code: 'TOO_MANY_SSE_CONNECTIONS',
        detail: `Maximum of ${MAX_SSE_STREAMS_PER_USER} concurrent realtime streams per user exceeded`,
      });
      return;
    }

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.setTimeout?.(0);
    res.write('retry: 3000\n: connected\n\n');

    const channel = userChannel(userId);
    let closed = false;
    let heartbeat: ReturnType<typeof setInterval> | undefined;

    const onEnvelope = (envelope: RealtimeEnvelope) => {
      if (closed || res.writableEnded || res.destroyed) return;
      try {
        res.write(
          `id: ${envelope.id}\nevent: ${envelope.event}\ndata: ${JSON.stringify(envelope.data)}\n\n`,
        );
      } catch {
        cleanup();
      }
    };

    const cleanup = (endEvent?: string) => {
      if (closed) return;
      closed = true;
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = undefined;
      }
      this.emitter.off(channel, onEnvelope);
      this.activeStreams.delete(closeDefault);
      const userMap = this.activeStreamsByUser.get(userId);
      if (userMap) {
        userMap.delete(cleanup);
        if (userMap.size === 0) {
          this.activeStreamsByUser.delete(userId);
        }
      }
      if (sessionId) {
        const sessionSet = this.activeStreamsBySession.get(sessionId);
        if (sessionSet) {
          sessionSet.delete(cleanup);
          if (sessionSet.size === 0) {
            this.activeStreamsBySession.delete(sessionId);
          }
        }
      }
      req.off('close', closeDefault);
      res.off('close', closeDefault);
      res.off('error', closeDefault);
      if (!res.writableEnded && !res.destroyed) {
        if (endEvent) {
          try {
            res.end(`event: ${endEvent}\ndata: {}\n\n`);
          } catch {
            // Ignore write errors on closing stream
          }
        } else {
          res.end();
        }
      }
    };
    const closeDefault = () => cleanup();

    this.emitter.on(channel, onEnvelope);
    this.activeStreams.add(closeDefault);
    let userMap = this.activeStreamsByUser.get(userId);
    if (!userMap) {
      userMap = new Map();
      this.activeStreamsByUser.set(userId, userMap);
    }
    userMap.set(cleanup, sessionId);
    if (sessionId) {
      let sessionSet = this.activeStreamsBySession.get(sessionId);
      if (!sessionSet) {
        sessionSet = new Set();
        this.activeStreamsBySession.set(sessionId, sessionSet);
      }
      sessionSet.add(cleanup);
    }

    heartbeat = setInterval(() => {
      if (closed || res.writableEnded || res.destroyed) {
        cleanup();
        return;
      }
      try {
        res.write(': heartbeat\n\n');
      } catch {
        cleanup();
      }
    }, SSE_HEARTBEAT_MS);
    heartbeat.unref();

    req.on('close', closeDefault);
    res.on('close', closeDefault);
    res.on('error', closeDefault);

    if (this.destroyed || req.destroyed || res.writableEnded || res.destroyed) {
      cleanup();
    }
  }

  closeSessionStreams(sessionId: string): void {
    const sessionSet = this.activeStreamsBySession.get(sessionId);
    if (!sessionSet) return;
    for (const closeStream of [...sessionSet]) {
      closeStream('session.ended');
    }
  }

  closeOtherUserSessionStreams(userId: string, exceptSessionId: string): void {
    const userMap = this.activeStreamsByUser.get(userId);
    if (!userMap) return;
    for (const [closeStream, sid] of [...userMap.entries()]) {
      if (sid !== exceptSessionId) {
        closeStream('session.ended');
      }
    }
  }

  listenerCount(userId?: string): number {
    if (userId) {
      return this.emitter.listenerCount(userChannel(userId));
    }
    return this.activeStreams.size;
  }

  activeStreamCount(): number {
    return this.activeStreams.size;
  }
}
