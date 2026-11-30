import { randomInt } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppConfig } from '../../shared/config/app-config';
import { validateMeetingUrl } from '../../shared/validation/meeting-url';

const GOOGLE_OAUTH_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_CALENDAR_EVENTS_BASE_URL = 'https://www.googleapis.com/calendar/v3/calendars';
const GOOGLE_MEET_ALPHABET = 'abcdefghijkmnopqrstuvwxyz';

export type MeetingLinkProviderMode = 'manual' | 'google_calendar' | 'google_meet_sandbox';

export interface LessonMeetingContext {
  lessonId: string;
  startsAt: Date;
  endsAt: Date;
  teacherName: string;
  teacherEmail: string;
  studentName: string;
  studentEmail: string;
  courseTitle: string | null;
}

export interface ProvisionedMeetingLink {
  meetingUrl: string;
  providerEventId: string | null;
}

interface GoogleCalendarEntryPoint {
  entryPointType?: string;
  uri?: string;
}

interface GoogleCalendarEventResponse {
  id?: string;
  hangoutLink?: string;
  conferenceData?: {
    entryPoints?: GoogleCalendarEntryPoint[];
  };
}

function randomMeetSegment(length: number): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += GOOGLE_MEET_ALPHABET[randomInt(GOOGLE_MEET_ALPHABET.length)] ?? 'a';
  }
  return out;
}

export function generateSandboxGoogleMeetUrl(): string {
  return `https://meet.google.com/${randomMeetSegment(3)}-${randomMeetSegment(4)}-${randomMeetSegment(3)}`;
}

function isInvitableEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || !trimmed.includes('@')) return false;
  return !trimmed.toLowerCase().endsWith('.invalid');
}

export function buildGoogleCalendarEventPayload(context: LessonMeetingContext) {
  const attendees: Array<{ email: string; displayName: string }> = [];
  if (isInvitableEmail(context.teacherEmail)) {
    attendees.push({ email: context.teacherEmail.trim(), displayName: context.teacherName });
  }
  if (isInvitableEmail(context.studentEmail)) {
    attendees.push({ email: context.studentEmail.trim(), displayName: context.studentName });
  }

  const courseLabel = context.courseTitle?.trim() || 'Tiếng Anh 1–1';
  return {
    summary: `${courseLabel} — ${context.studentName} & ${context.teacherName}`,
    description: `Buổi học trực tuyến 1–1 trên FluentDuo (ID: ${context.lessonId}).`,
    start: {
      dateTime: context.startsAt.toISOString(),
      timeZone: 'Asia/Ho_Chi_Minh',
    },
    end: {
      dateTime: context.endsAt.toISOString(),
      timeZone: 'Asia/Ho_Chi_Minh',
    },
    ...(attendees.length > 0 && { attendees }),
    conferenceData: {
      createRequest: {
        requestId: `lesson-${context.lessonId}`,
        conferenceSolutionKey: { type: 'hangoutsMeet' },
      },
    },
  };
}

export function extractGoogleMeetLink(
  event: GoogleCalendarEventResponse,
  allowedHostsCsv: string,
): string | null {
  const videoEntry = event.conferenceData?.entryPoints?.find(
    (entry) => entry.entryPointType === 'video' && typeof entry.uri === 'string' && entry.uri,
  )?.uri;
  const candidate =
    typeof event.hangoutLink === 'string' && event.hangoutLink.trim()
      ? event.hangoutLink.trim()
      : typeof videoEntry === 'string' && videoEntry.trim()
        ? videoEntry.trim()
        : null;
  if (!candidate) return null;
  return validateMeetingUrl(candidate, allowedHostsCsv);
}

@Injectable()
export class MeetingLinkService {
  private readonly logger = new Logger(MeetingLinkService.name);
  private cachedAccessToken: { token: string; expiresAtMs: number } | null = null;
  private fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis);

  constructor(@Inject(AppConfig) private readonly config: AppConfig) {}

  setFetchForTesting(customFetch: typeof fetch | null): void {
    this.fetchImpl = customFetch ?? globalThis.fetch.bind(globalThis);
    this.cachedAccessToken = null;
  }

  mode(): MeetingLinkProviderMode {
    return this.config.env.MEETING_LINK_PROVIDER;
  }

  isAutoProvisionEnabled(): boolean {
    return this.config.env.MEETING_LINK_PROVIDER !== 'manual';
  }

  resolveInTransactionUrl(teacherDefaultMeetingUrl: string | null): string | null {
    if (this.config.env.MEETING_LINK_PROVIDER === 'google_meet_sandbox') {
      return generateSandboxGoogleMeetUrl();
    }
    return teacherDefaultMeetingUrl;
  }

  private async fetchAccessToken(forceRefresh = false): Promise<string | null> {
    if (
      !forceRefresh &&
      this.cachedAccessToken &&
      this.cachedAccessToken.expiresAtMs - 60_000 > Date.now()
    ) {
      return this.cachedAccessToken.token;
    }

    const {
      GOOGLE_CALENDAR_CLIENT_ID,
      GOOGLE_CALENDAR_CLIENT_SECRET,
      GOOGLE_CALENDAR_REFRESH_TOKEN,
    } = this.config.env;
    if (
      !GOOGLE_CALENDAR_CLIENT_ID ||
      !GOOGLE_CALENDAR_CLIENT_SECRET ||
      !GOOGLE_CALENDAR_REFRESH_TOKEN
    ) {
      return null;
    }

    const body = new URLSearchParams({
      client_id: GOOGLE_CALENDAR_CLIENT_ID,
      client_secret: GOOGLE_CALENDAR_CLIENT_SECRET,
      refresh_token: GOOGLE_CALENDAR_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    });

    const response = await this.fetchImpl(GOOGLE_OAUTH_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(this.config.env.GOOGLE_CALENDAR_TIMEOUT_MS),
    });

    if (!response.ok) {
      this.logger.warn(`Google OAuth token refresh failed with status ${response.status}`);
      return null;
    }

    const data = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof data.access_token !== 'string' || !data.access_token) {
      this.logger.warn('Google OAuth response omitted access_token');
      return null;
    }
    const expiresInSeconds =
      typeof data.expires_in === 'number' && Number.isFinite(data.expires_in)
        ? Math.max(60, data.expires_in)
        : 3600;
    this.cachedAccessToken = {
      token: data.access_token,
      expiresAtMs: Date.now() + expiresInSeconds * 1000,
    };
    return this.cachedAccessToken.token;
  }

  async provisionForBookedLesson(
    context: LessonMeetingContext,
  ): Promise<ProvisionedMeetingLink | null> {
    if (this.config.env.MEETING_LINK_PROVIDER === 'google_meet_sandbox') {
      return { meetingUrl: generateSandboxGoogleMeetUrl(), providerEventId: null };
    }
    if (this.config.env.MEETING_LINK_PROVIDER !== 'google_calendar') {
      return null;
    }

    const calendarId = encodeURIComponent(this.config.env.GOOGLE_CALENDAR_ID);
    const endpoint = `${GOOGLE_CALENDAR_EVENTS_BASE_URL}/${calendarId}/events?conferenceDataVersion=1`;
    const payload = buildGoogleCalendarEventPayload(context);

    try {
      let token = await this.fetchAccessToken(false);
      if (!token) return null;

      let response = await this.fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(this.config.env.GOOGLE_CALENDAR_TIMEOUT_MS),
      });

      if (response.status === 401) {
        this.cachedAccessToken = null;
        token = await this.fetchAccessToken(true);
        if (!token) return null;
        response = await this.fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(this.config.env.GOOGLE_CALENDAR_TIMEOUT_MS),
        });
      }

      if (!response.ok) {
        this.logger.warn(
          `Google Calendar event create failed for lesson ${context.lessonId} with status ${response.status}`,
        );
        return null;
      }

      const event = (await response.json()) as GoogleCalendarEventResponse;
      const meetingUrl = extractGoogleMeetLink(event, this.config.env.MEETING_HOSTS);
      if (!meetingUrl) {
        this.logger.warn(
          `Google Calendar event ${event.id ?? 'unknown'} did not include a Meet link`,
        );
        return null;
      }

      const providerEventId =
        typeof event.id === 'string' && event.id.trim().length > 0 && event.id.trim().length <= 255
          ? event.id.trim()
          : null;

      return { meetingUrl, providerEventId };
    } catch (error) {
      const name = error instanceof Error ? error.name : 'UnknownError';
      this.logger.warn(
        `Google Calendar provisioning error for lesson ${context.lessonId} (${name})`,
      );
      return null;
    }
  }

  async deleteProviderEvent(providerEventId: string | null | undefined): Promise<void> {
    if (!providerEventId || this.config.env.MEETING_LINK_PROVIDER !== 'google_calendar') {
      return;
    }

    const calendarId = encodeURIComponent(this.config.env.GOOGLE_CALENDAR_ID);
    const endpoint = `${GOOGLE_CALENDAR_EVENTS_BASE_URL}/${calendarId}/events/${encodeURIComponent(providerEventId)}`;

    try {
      let token = await this.fetchAccessToken(false);
      if (!token) return;

      let response = await this.fetchImpl(endpoint, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(this.config.env.GOOGLE_CALENDAR_TIMEOUT_MS),
      });

      if (response.status === 401) {
        this.cachedAccessToken = null;
        token = await this.fetchAccessToken(true);
        if (!token) return;
        response = await this.fetchImpl(endpoint, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(this.config.env.GOOGLE_CALENDAR_TIMEOUT_MS),
        });
      }

      if (!response.ok && response.status !== 404 && response.status !== 410) {
        this.logger.warn(
          `Google Calendar event delete failed for ${providerEventId} with status ${response.status}`,
        );
      }
    } catch (error) {
      const name = error instanceof Error ? error.name : 'UnknownError';
      this.logger.warn(`Google Calendar event delete error for ${providerEventId} (${name})`);
    }
  }
}
