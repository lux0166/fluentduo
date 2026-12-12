import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Actor } from '../../shared/authorization/actor';
import { requireRole } from '../../shared/authorization/actor';
import { Clock } from '../../shared/clock/clock';
import { AppConfig } from '../../shared/config/app-config';
import { Database } from '../../shared/database/database';
import { AppError } from '../../shared/errors/app-error';
import { appendAudit } from '../audit/audit.public';
import { decryptSecret, deriveAiSettingsKey, encryptSecret } from '../ai/domain/secret-box';
import { isValidIanaTimezone, localDateTimeToUtc } from './scheduling.policy';

const GOOGLE_OAUTH_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_CALENDAR_API_BASE = 'https://www.googleapis.com/calendar/v3/calendars';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const SYNC_PAST_DAYS = 1;
const SYNC_FUTURE_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

interface OAuthStatePayload {
  teacher_id: string;
  nonce: string;
  exp: number;
}

export interface ExternalBusyBlockInput {
  external_event_id: string;
  starts_at: string;
  ends_at: string;
}

export interface TeacherCalendarStatus {
  connected: boolean;
  provider: 'google';
  calendar_email: string | null;
  calendar_id: string;
  sync_two_way: boolean;
  last_synced_at: string | null;
  sync_error_code: string | null;
  busy_blocks_count: number;
}

export interface GoogleEventItem {
  id?: string;
  status?: string;
  transparency?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: {
    private?: Record<string, string | undefined>;
    shared?: Record<string, string | undefined>;
  };
}

const MAX_GOOGLE_SYNC_PAGES = 20;

export function parseGoogleEventBounds(
  event: GoogleEventItem,
  teacherTz = 'Asia/Ho_Chi_Minh',
  trackedEventIds?: ReadonlySet<string>,
): { externalEventId: string; startsAt: Date; endsAt: Date } | null {
  if (!event.id || typeof event.id !== 'string' || !event.id.trim()) return null;
  if (event.status === 'cancelled' || event.transparency === 'transparent') return null;

  const trimmedId = event.id.trim();
  if (
    event.extendedProperties?.private?.fluentduoSource === 'fluentduo' ||
    Boolean(event.extendedProperties?.private?.fluentduoLessonId) ||
    event.extendedProperties?.shared?.fluentduoSource === 'fluentduo' ||
    trackedEventIds?.has(trimmedId)
  ) {
    return null;
  }

  const tz = isValidIanaTimezone(teacherTz) ? teacherTz : 'Asia/Ho_Chi_Minh';
  let startsAt: Date;
  let endsAt: Date;
  try {
    if (event.start?.dateTime && event.end?.dateTime) {
      startsAt = new Date(event.start.dateTime);
      endsAt = new Date(event.end.dateTime);
    } else if (event.start?.date && event.end?.date) {
      startsAt = localDateTimeToUtc(event.start.date, '00:00:00', tz);
      endsAt = localDateTimeToUtc(event.end.date, '00:00:00', tz);
    } else {
      return null;
    }
  } catch {
    return null;
  }

  if (!Number.isFinite(startsAt.getTime()) || !Number.isFinite(endsAt.getTime())) return null;
  if (endsAt.getTime() <= startsAt.getTime()) return null;

  return {
    externalEventId: trimmedId.slice(0, 255),
    startsAt,
    endsAt,
  };
}

@Injectable()
export class TeacherCalendarService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TeacherCalendarService.name);
  private fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis);
  private customFetchActive = false;
  private timer: ReturnType<typeof setInterval> | undefined;
  private destroyed = false;
  private running = false;

  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Optional() private readonly _unused?: unknown,
  ) {}

  onModuleInit(): void {
    const intervalMs = this.config.env.GOOGLE_CALENDAR_SYNC_INTERVAL_MS;
    if (this.destroyed || this.config.env.NODE_ENV === 'test' || intervalMs <= 0) return;
    this.timer = setInterval(() => {
      void this.tick();
    }, intervalMs);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  setFetchForTesting(customFetch: typeof fetch | null): void {
    this.fetchImpl = customFetch ?? globalThis.fetch.bind(globalThis);
    this.customFetchActive = customFetch !== null;
  }

  private oauthClientCredentials(): {
    clientId: string | null;
    clientSecret: string | null;
    redirectUri: string;
  } {
    const clientId =
      this.config.env.GOOGLE_OAUTH_CLIENT_ID ?? this.config.env.GOOGLE_CALENDAR_CLIENT_ID ?? null;
    const clientSecret =
      this.config.env.GOOGLE_OAUTH_CLIENT_SECRET ??
      this.config.env.GOOGLE_CALENDAR_CLIENT_SECRET ??
      null;
    const redirectUri =
      this.config.env.GOOGLE_OAUTH_REDIRECT_URI ??
      `${this.config.env.APP_ORIGIN}/api/v1/integrations/google-calendar/callback`;
    return { clientId, clientSecret, redirectUri };
  }

  private signState(payload: OAuthStatePayload): string {
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = createHmac('sha256', this.config.env.CSRF_SECRET)
      .update(`gcal-oauth-state:${encoded}`)
      .digest('base64url');
    return `${encoded}.${sig}`;
  }

  private verifyState(state: string): OAuthStatePayload {
    const dot = state.indexOf('.');
    if (dot <= 0 || dot === state.length - 1) {
      throw new AppError(422, 'INVALID_OAUTH_STATE');
    }
    const encoded = state.slice(0, dot);
    const sig = state.slice(dot + 1);
    const expected = createHmac('sha256', this.config.env.CSRF_SECRET)
      .update(`gcal-oauth-state:${encoded}`)
      .digest('base64url');

    const sigBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
      throw new AppError(422, 'INVALID_OAUTH_STATE');
    }

    let parsed: OAuthStatePayload;
    try {
      parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as OAuthStatePayload;
    } catch {
      throw new AppError(422, 'INVALID_OAUTH_STATE');
    }
    if (
      !parsed ||
      typeof parsed.teacher_id !== 'string' ||
      typeof parsed.nonce !== 'string' ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp)
    ) {
      throw new AppError(422, 'INVALID_OAUTH_STATE');
    }
    if (this.clock.now().getTime() > parsed.exp) {
      throw new AppError(422, 'INVALID_OAUTH_STATE');
    }
    return parsed;
  }

  private encryptionKey(): Buffer {
    return deriveAiSettingsKey(this.config.env);
  }

  private async assertActiveTeacher(teacherId: string): Promise<{ email: string }> {
    const row = (
      await this.db.query<{ email: string }>(
        `SELECT u.email
         FROM users u
         JOIN teacher_profiles tp ON tp.user_id = u.id
         JOIN user_roles ur ON ur.user_id = u.id AND ur.role = 'teacher'
         WHERE u.id = $1 AND u.status = 'active'`,
        [teacherId],
      )
    ).rows[0];
    if (!row) {
      throw new AppError(404, 'NOT_FOUND');
    }
    return row;
  }

  async getStatus(actor: Actor): Promise<TeacherCalendarStatus> {
    requireRole(actor, 'teacher');
    const now = this.clock.now();
    const row = (
      await this.db.query<{
        calendar_email: string | null;
        calendar_id: string;
        sync_two_way: boolean;
        last_synced_at: Date | null;
        sync_error_code: string | null;
      }>(
        `SELECT calendar_email, calendar_id, sync_two_way, last_synced_at, sync_error_code
         FROM teacher_calendar_connections
         WHERE teacher_id = $1`,
        [actor.id],
      )
    ).rows[0];

    const countRow = (
      await this.db.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM teacher_external_busy_blocks
         WHERE teacher_id = $1 AND ends_at > $2`,
        [actor.id, now],
      )
    ).rows[0];

    if (!row) {
      return {
        connected: false,
        provider: 'google',
        calendar_email: null,
        calendar_id: 'primary',
        sync_two_way: true,
        last_synced_at: null,
        sync_error_code: null,
        busy_blocks_count: 0,
      };
    }

    return {
      connected: true,
      provider: 'google',
      calendar_email: row.calendar_email,
      calendar_id: row.calendar_id,
      sync_two_way: row.sync_two_way,
      last_synced_at: row.last_synced_at ? new Date(row.last_synced_at).toISOString() : null,
      sync_error_code: row.sync_error_code,
      busy_blocks_count: countRow?.count ?? 0,
    };
  }

  async connectUrl(actor: Actor): Promise<{
    auth_url: string;
    state: string;
    mode: 'live' | 'sandbox';
  }> {
    requireRole(actor, 'teacher');
    await this.assertActiveTeacher(actor.id);

    const state = this.signState({
      teacher_id: actor.id,
      nonce: randomBytes(16).toString('hex'),
      exp: this.clock.now().getTime() + OAUTH_STATE_TTL_MS,
    });

    const { clientId, clientSecret, redirectUri } = this.oauthClientCredentials();
    if (clientId && clientSecret) {
      const params = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: 'code',
        access_type: 'offline',
        prompt: 'consent',
        scope:
          'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly',
        state,
      });
      return {
        auth_url: `${GOOGLE_OAUTH_AUTHORIZE_URL}?${params.toString()}`,
        state,
        mode: 'live',
      };
    }

    if (this.config.env.NODE_ENV === 'production') {
      throw new AppError(503, 'GOOGLE_OAUTH_NOT_CONFIGURED');
    }

    const sandboxUrl = `${redirectUri}?code=${encodeURIComponent(`sandbox_code_${actor.id.slice(0, 8)}`)}&state=${encodeURIComponent(state)}`;
    return {
      auth_url: sandboxUrl,
      state,
      mode: 'sandbox',
    };
  }

  async handleCallback(query: {
    code?: string | undefined;
    state: string;
    error?: string | undefined;
    calendar_email?: string | undefined;
  }): Promise<TeacherCalendarStatus> {
    if (query.error) {
      throw new AppError(422, 'GOOGLE_OAUTH_DENIED');
    }
    const statePayload = this.verifyState(query.state);
    const teacher = await this.assertActiveTeacher(statePayload.teacher_id);
    if (!query.code || !query.code.trim()) {
      throw new AppError(422, 'VALIDATION_FAILED');
    }

    const { clientId, clientSecret, redirectUri } = this.oauthClientCredentials();
    const useRemoteOAuth =
      Boolean(clientId && clientSecret) &&
      (!query.code.startsWith('sandbox_code_') || this.customFetchActive);

    let refreshToken: string | null = null;
    let calendarEmail: string | null = null;
    const calendarId = 'primary';

    if (useRemoteOAuth && clientId && clientSecret) {
      const tokenBody = new URLSearchParams({
        code: query.code.trim(),
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      });
      const tokenRes = await this.fetchImpl(GOOGLE_OAUTH_TOKEN_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
        signal: AbortSignal.timeout(this.config.env.GOOGLE_CALENDAR_TIMEOUT_MS),
      });
      if (!tokenRes.ok) {
        this.logger.warn(`Google OAuth callback token exchange failed with ${tokenRes.status}`);
        throw new AppError(502, 'GOOGLE_OAUTH_EXCHANGE_FAILED');
      }
      const tokenJson = (await tokenRes.json()) as {
        access_token?: unknown;
        refresh_token?: unknown;
      };
      if (typeof tokenJson.refresh_token === 'string' && tokenJson.refresh_token.trim()) {
        refreshToken = tokenJson.refresh_token.trim();
      } else {
        const existing = (
          await this.db.query<{ encrypted_refresh_token: string }>(
            'SELECT encrypted_refresh_token FROM teacher_calendar_connections WHERE teacher_id = $1',
            [statePayload.teacher_id],
          )
        ).rows[0];
        if (existing) {
          refreshToken = decryptSecret(existing.encrypted_refresh_token, this.encryptionKey());
        }
      }
      if (!refreshToken) {
        throw new AppError(422, 'GOOGLE_REFRESH_TOKEN_MISSING');
      }

      if (typeof tokenJson.access_token === 'string' && tokenJson.access_token) {
        try {
          const metaRes = await this.fetchImpl(
            `${GOOGLE_CALENDAR_API_BASE}/${encodeURIComponent(calendarId)}`,
            {
              headers: { Authorization: `Bearer ${tokenJson.access_token}` },
              signal: AbortSignal.timeout(this.config.env.GOOGLE_CALENDAR_TIMEOUT_MS),
            },
          );
          if (metaRes.ok) {
            const metaJson = (await metaRes.json()) as { id?: unknown };
            if (typeof metaJson.id === 'string' && metaJson.id.includes('@')) {
              calendarEmail = metaJson.id.trim().slice(0, 254);
            }
          }
        } catch {
          // Optional metadata lookup failure must not abort OAuth connection
        }
      }
      calendarEmail ??= teacher.email;
    } else {
      if (this.config.env.NODE_ENV === 'production') {
        throw new AppError(503, 'GOOGLE_OAUTH_NOT_CONFIGURED');
      }
      refreshToken = `sandbox-refresh-${statePayload.teacher_id}`;
      calendarEmail =
        query.calendar_email && query.calendar_email.includes('@')
          ? query.calendar_email.trim().slice(0, 254)
          : teacher.email;
    }

    const encrypted = encryptSecret(refreshToken, this.encryptionKey());
    const now = this.clock.now();

    await this.db.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO teacher_calendar_connections (
           teacher_id, provider, calendar_email, calendar_id, encrypted_refresh_token,
           sync_two_way, sync_error_code, created_at, updated_at
         ) VALUES ($1, 'google', $2, $3, $4, TRUE, NULL, $5, $5)
         ON CONFLICT (teacher_id) DO UPDATE SET
           calendar_email = EXCLUDED.calendar_email,
           calendar_id = EXCLUDED.calendar_id,
           encrypted_refresh_token = EXCLUDED.encrypted_refresh_token,
           sync_two_way = TRUE,
           sync_error_code = NULL,
           updated_at = EXCLUDED.updated_at`,
        [statePayload.teacher_id, calendarEmail, calendarId, encrypted, now],
      );
      await appendAudit(
        tx,
        { id: statePayload.teacher_id },
        'teacher_calendar.connected',
        'teacher_calendar_connection',
        statePayload.teacher_id,
        {
          provider: 'google',
          mode: useRemoteOAuth ? 'live' : 'sandbox',
        },
      );
    });

    return {
      connected: true,
      provider: 'google',
      calendar_email: calendarEmail,
      calendar_id: calendarId,
      sync_two_way: true,
      last_synced_at: null,
      sync_error_code: null,
      busy_blocks_count: 0,
    };
  }

  async syncForTeacher(
    actor: Actor,
    input: { busy_blocks?: ExternalBusyBlockInput[] | undefined } = {},
  ): Promise<TeacherCalendarStatus> {
    requireRole(actor, 'teacher');
    return this.syncTeacherById(actor.id, input.busy_blocks, true);
  }

  async syncTeacherById(
    teacherId: string,
    overrideBlocks?: ExternalBusyBlockInput[],
    throwOnError = false,
  ): Promise<TeacherCalendarStatus> {
    const conn = (
      await this.db.query<{
        teacher_id: string;
        calendar_email: string | null;
        calendar_id: string;
        encrypted_refresh_token: string;
        sync_two_way: boolean;
      }>(
        `SELECT teacher_id, calendar_email, calendar_id, encrypted_refresh_token, sync_two_way
         FROM teacher_calendar_connections
         WHERE teacher_id = $1`,
        [teacherId],
      )
    ).rows[0];

    if (!conn) {
      throw new AppError(409, 'CALENDAR_NOT_CONNECTED');
    }

    const now = this.clock.now();
    const windowStart = new Date(now.getTime() - SYNC_PAST_DAYS * DAY_MS);
    const windowEnd = new Date(now.getTime() + SYNC_FUTURE_DAYS * DAY_MS);
    const refreshToken = decryptSecret(conn.encrypted_refresh_token, this.encryptionKey());
    const { clientId, clientSecret } = this.oauthClientCredentials();

    let blocks: Array<{ externalEventId: string; startsAt: Date; endsAt: Date }> | null = null;
    const isSandboxToken = refreshToken.startsWith('sandbox-refresh-');

    if (overrideBlocks !== undefined && this.config.env.NODE_ENV !== 'production') {
      blocks = overrideBlocks
        .map((item) => ({
          externalEventId: item.external_event_id.trim().slice(0, 255),
          startsAt: new Date(item.starts_at),
          endsAt: new Date(item.ends_at),
        }))
        .filter((item) => item.endsAt.getTime() > item.startsAt.getTime());
    } else if ((!isSandboxToken || this.customFetchActive) && clientId && clientSecret) {
      try {
        const tokenBody = new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: refreshToken,
          grant_type: 'refresh_token',
        });
        const tokenRes = await this.fetchImpl(GOOGLE_OAUTH_TOKEN_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: tokenBody.toString(),
          signal: AbortSignal.timeout(this.config.env.GOOGLE_CALENDAR_TIMEOUT_MS),
        });
        if (!tokenRes.ok) {
          throw new Error(`GOOGLE_TOKEN_HTTP_${tokenRes.status}`);
        }
        const tokenJson = (await tokenRes.json()) as { access_token?: unknown };
        if (typeof tokenJson.access_token !== 'string' || !tokenJson.access_token) {
          throw new Error('GOOGLE_TOKEN_MISSING');
        }

        const teacherProfileRow = (
          await this.db.query<{ timezone: string }>(
            'SELECT timezone FROM teacher_profiles WHERE user_id = $1',
            [teacherId],
          )
        ).rows[0];
        const teacherTz =
          teacherProfileRow?.timezone && isValidIanaTimezone(teacherProfileRow.timezone)
            ? teacherProfileRow.timezone
            : 'Asia/Ho_Chi_Minh';

        const trackedRows = await this.db.query<{ meeting_provider_event_id: string }>(
          `SELECT l.meeting_provider_event_id
           FROM lessons l
           JOIN teacher_availabilities a ON a.id = l.availability_id
           WHERE l.meeting_provider_event_id IS NOT NULL
             AND l.status <> 'cancelled'
             AND COALESCE(l.substitute_teacher_id, a.teacher_id) = $1`,
          [teacherId],
        );
        const trackedEventIds = new Set(
          trackedRows.rows.map((r) => r.meeting_provider_event_id.trim()).filter(Boolean),
        );

        const allItems: GoogleEventItem[] = [];
        let pageToken: string | undefined;
        let pagesFetched = 0;
        do {
          const searchParams = new URLSearchParams({
            singleEvents: 'true',
            orderBy: 'startTime',
            timeMin: windowStart.toISOString(),
            timeMax: windowEnd.toISOString(),
            maxResults: '250',
          });
          if (pageToken) {
            searchParams.set('pageToken', pageToken);
          }
          const eventsUrl = `${GOOGLE_CALENDAR_API_BASE}/${encodeURIComponent(conn.calendar_id)}/events?${searchParams.toString()}`;

          const eventsRes = await this.fetchImpl(eventsUrl, {
            headers: { Authorization: `Bearer ${tokenJson.access_token}` },
            signal: AbortSignal.timeout(this.config.env.GOOGLE_CALENDAR_TIMEOUT_MS),
          });
          if (!eventsRes.ok) {
            throw new Error(`GOOGLE_EVENTS_HTTP_${eventsRes.status}`);
          }
          const eventsJson = (await eventsRes.json()) as {
            items?: GoogleEventItem[];
            nextPageToken?: string;
          };
          if (Array.isArray(eventsJson.items)) {
            allItems.push(...eventsJson.items);
          }
          pageToken =
            typeof eventsJson.nextPageToken === 'string' && eventsJson.nextPageToken.trim()
              ? eventsJson.nextPageToken.trim()
              : undefined;
          pagesFetched += 1;
        } while (pageToken && pagesFetched < MAX_GOOGLE_SYNC_PAGES);

        blocks = allItems
          .map((item) => parseGoogleEventBounds(item, teacherTz, trackedEventIds))
          .filter((item): item is NonNullable<typeof item> => item !== null);
      } catch (error) {
        const errorCode =
          error instanceof Error && error.message.startsWith('GOOGLE_')
            ? error.message.slice(0, 120)
            : 'GOOGLE_SYNC_FAILED';
        await this.db.query(
          `UPDATE teacher_calendar_connections
           SET sync_error_code = $2, updated_at = $3
           WHERE teacher_id = $1`,
          [teacherId, errorCode, now],
        );
        if (throwOnError) {
          throw new AppError(502, 'CALENDAR_SYNC_FAILED');
        }
        return this.getStatus({
          id: teacherId,
          email: conn.calendar_email ?? '',
          display_name: '',
          roles: ['teacher'],
          permissions: [],
          session_id: '',
          csrf_token_hash: '',
          must_change_password: false,
        });
      }
    }

    await this.db.transaction(async (tx) => {
      if (blocks !== null) {
        const keepIds = blocks.map((b) => b.externalEventId);
        if (keepIds.length > 0) {
          await tx.query(
            `DELETE FROM teacher_external_busy_blocks
             WHERE teacher_id = $1
               AND ends_at >= $2
               AND starts_at <= $3
               AND NOT (external_event_id = ANY($4::text[]))`,
            [teacherId, windowStart, windowEnd, keepIds],
          );
          for (const block of blocks) {
            await tx.query(
              `INSERT INTO teacher_external_busy_blocks (teacher_id, external_event_id, starts_at, ends_at)
               VALUES ($1, $2, $3, $4)
               ON CONFLICT (teacher_id, external_event_id) DO UPDATE SET
                 starts_at = EXCLUDED.starts_at,
                 ends_at = EXCLUDED.ends_at`,
              [teacherId, block.externalEventId, block.startsAt, block.endsAt],
            );
          }
        } else {
          await tx.query(
            `DELETE FROM teacher_external_busy_blocks
             WHERE teacher_id = $1 AND ends_at >= $2 AND starts_at <= $3`,
            [teacherId, windowStart, windowEnd],
          );
        }
      }
      await tx.query(
        `UPDATE teacher_calendar_connections
         SET last_synced_at = $2, sync_error_code = NULL, updated_at = $2
         WHERE teacher_id = $1`,
        [teacherId, now],
      );
      await appendAudit(
        tx,
        { id: teacherId },
        'teacher_calendar.synced',
        'teacher_calendar_connection',
        teacherId,
        { busy_blocks: blocks?.length ?? 0 },
      );
    });

    return this.getStatus({
      id: teacherId,
      email: conn.calendar_email ?? '',
      display_name: '',
      roles: ['teacher'],
      permissions: [],
      session_id: '',
      csrf_token_hash: '',
      must_change_password: false,
    });
  }

  async disconnect(actor: Actor): Promise<void> {
    requireRole(actor, 'teacher');
    await this.db.transaction(async (tx) => {
      await tx.query('DELETE FROM teacher_external_busy_blocks WHERE teacher_id = $1', [actor.id]);
      await tx.query('DELETE FROM teacher_calendar_connections WHERE teacher_id = $1', [actor.id]);
      await appendAudit(
        tx,
        actor,
        'teacher_calendar.disconnected',
        'teacher_calendar_connection',
        actor.id,
      );
    });
  }

  private async tick(): Promise<void> {
    if (this.destroyed || this.running) return;
    this.running = true;
    try {
      const cutoff = new Date(
        this.clock.now().getTime() - this.config.env.GOOGLE_CALENDAR_SYNC_INTERVAL_MS,
      );
      const due = (
        await this.db.query<{ teacher_id: string }>(
          `SELECT teacher_id
           FROM teacher_calendar_connections
           WHERE sync_two_way = TRUE
             AND (last_synced_at IS NULL OR last_synced_at < $1)
           ORDER BY last_synced_at ASC NULLS FIRST
           LIMIT 20`,
          [cutoff],
        )
      ).rows;
      for (const row of due) {
        if (this.destroyed) break;
        await this.syncTeacherById(row.teacher_id, undefined, false);
      }
    } catch {
      this.logger.warn('Periodic Google Calendar sync tick deferred');
    } finally {
      this.running = false;
    }
  }
}
