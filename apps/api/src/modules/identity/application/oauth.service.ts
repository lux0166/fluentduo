import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { Clock } from '../../../shared/clock/clock';
import { AppConfig } from '../../../shared/config/app-config';
import { Database } from '../../../shared/database/database';
import { AppError } from '../../../shared/errors/app-error';
import { appendAudit } from '../../audit/audit.public';
import { inviteFirstConversation } from '../../first-conversation/first-conversation.service';
import { PasswordHasher } from './password-hasher';
import { SessionService } from './session.service';

export const OAUTH_STATE_COOKIE = 'fd_oauth_state';
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export interface GoogleUserProfile {
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
}

interface SignedOAuthState {
  nonce: string;
  iat: number;
  redirect_to: string;
  intent?: 'login' | 'signup';
}

export function deriveGoogleDisplayName(name: string | undefined, email: string): string {
  const cleanedName = name?.trim().replace(/\s+/g, ' ');
  if (cleanedName) {
    return cleanedName.slice(0, 120);
  }
  const localPart = email.split('@')[0]?.trim() ?? '';
  const fromEmail = localPart
    .replace(/[._+-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (fromEmail) {
    return fromEmail.slice(0, 120);
  }
  return 'Học viên FluentDuo';
}

function sanitizeRedirectTo(raw: string | undefined): string {
  if (!raw) return '/dang-nhap';
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/dang-nhap';
  }
  return trimmed;
}

@Injectable()
export class OAuthService {
  constructor(
    @Inject(Database) private readonly db: Database,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AppConfig) private readonly config: AppConfig,
    @Inject(SessionService) private readonly sessionService: SessionService,
    @Inject(PasswordHasher) private readonly passwords: PasswordHasher,
  ) {}

  private signStatePayload(encodedPayload: string): string {
    return createHmac('sha256', this.config.env.CSRF_SECRET)
      .update(`google-oauth-state:${encodedPayload}`)
      .digest('base64url');
  }

  private callbackUrl(): string {
    return (
      this.config.env.GOOGLE_OAUTH_REDIRECT_URI ??
      `${this.config.env.APP_ORIGIN}/api/v1/auth/oauth/google/callback`
    );
  }

  startGoogle(
    rawRedirectTo?: string,
    intent: 'login' | 'signup' = 'login',
  ): { authUrl: string; stateCookieValue: string } {
    if (this.config.env.GOOGLE_OAUTH_MODE === 'disabled') {
      throw new AppError(503, 'OAUTH_DISABLED');
    }

    const nonce = randomBytes(24).toString('base64url');
    const payload: SignedOAuthState = {
      nonce,
      iat: this.clock.now().getTime(),
      redirect_to: sanitizeRedirectTo(rawRedirectTo),
      intent,
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = this.signStatePayload(encoded);
    const state = `${encoded}.${sig}`;

    if (this.config.env.GOOGLE_OAUTH_MODE === 'fixture') {
      if (this.config.env.NODE_ENV === 'production') {
        throw new AppError(503, 'OAUTH_DISABLED');
      }
      const params = new URLSearchParams({
        code: 'fixture_default',
        state,
      });
      return {
        authUrl: `${this.callbackUrl()}?${params.toString()}`,
        stateCookieValue: nonce,
      };
    }

    const clientId = this.config.env.GOOGLE_OAUTH_CLIENT_ID;
    if (!clientId) {
      throw new AppError(503, 'OAUTH_DISABLED');
    }
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: this.callbackUrl(),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      prompt: 'select_account',
    });
    return {
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      stateCookieValue: nonce,
    };
  }

  private verifyState(state: string, stateCookie: string | undefined): SignedOAuthState {
    if (!stateCookie || !state) {
      throw new AppError(401, 'OAUTH_STATE_INVALID');
    }
    const dot = state.indexOf('.');
    if (dot <= 0) {
      throw new AppError(401, 'OAUTH_STATE_INVALID');
    }
    const encoded = state.slice(0, dot);
    const providedSig = state.slice(dot + 1);
    const expectedSig = this.signStatePayload(encoded);
    const a = Buffer.from(providedSig, 'utf8');
    const b = Buffer.from(expectedSig, 'utf8');
    if (a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new AppError(401, 'OAUTH_STATE_INVALID');
    }

    let parsed: SignedOAuthState;
    try {
      parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SignedOAuthState;
    } catch {
      throw new AppError(401, 'OAUTH_STATE_INVALID');
    }
    if (
      !parsed ||
      typeof parsed.nonce !== 'string' ||
      typeof parsed.iat !== 'number' ||
      typeof parsed.redirect_to !== 'string'
    ) {
      throw new AppError(401, 'OAUTH_STATE_INVALID');
    }
    const nonceA = Buffer.from(parsed.nonce, 'utf8');
    const nonceB = Buffer.from(stateCookie, 'utf8');
    if (nonceA.length !== nonceB.length || !timingSafeEqual(nonceA, nonceB)) {
      throw new AppError(401, 'OAUTH_STATE_INVALID');
    }
    const ageMs = this.clock.now().getTime() - parsed.iat;
    if (ageMs < -60_000 || ageMs > OAUTH_STATE_TTL_MS) {
      throw new AppError(401, 'OAUTH_STATE_INVALID');
    }
    return parsed;
  }

  private async exchangeCodeForProfile(code: string): Promise<GoogleUserProfile> {
    if (this.config.env.GOOGLE_OAUTH_MODE === 'disabled') {
      throw new AppError(503, 'OAUTH_DISABLED');
    }

    if (this.config.env.GOOGLE_OAUTH_MODE === 'fixture') {
      if (this.config.env.NODE_ENV === 'production') {
        throw new AppError(503, 'OAUTH_DISABLED');
      }
      if (code.startsWith('fixture_unverified:')) {
        const email = code.slice('fixture_unverified:'.length).trim().toLowerCase();
        return {
          sub: `google-unverified-${createHash('sha256').update(email).digest('hex').slice(0, 12)}`,
          email,
          email_verified: false,
        };
      }
      if (code.startsWith('fixture_email:')) {
        const email = code.slice('fixture_email:'.length).trim().toLowerCase();
        return {
          sub: `google-sub-${createHash('sha256').update(email).digest('hex').slice(0, 16)}`,
          email,
          email_verified: true,
        };
      }
      if (code.startsWith('fixture_json:')) {
        const raw = Buffer.from(code.slice('fixture_json:'.length), 'base64url').toString('utf8');
        const parsed = JSON.parse(raw) as GoogleUserProfile;
        return {
          sub: String(parsed.sub),
          email: String(parsed.email).trim().toLowerCase(),
          email_verified: Boolean(parsed.email_verified),
          ...(typeof parsed.name === 'string' && parsed.name.trim()
            ? { name: parsed.name.trim() }
            : {}),
        };
      }
      throw new AppError(401, 'OAUTH_STATE_INVALID');
    }

    const clientId = this.config.env.GOOGLE_OAUTH_CLIENT_ID;
    const clientSecret = this.config.env.GOOGLE_OAUTH_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      throw new AppError(503, 'OAUTH_DISABLED');
    }

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: this.callbackUrl(),
        grant_type: 'authorization_code',
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!tokenRes.ok) {
      throw new AppError(401, 'OAUTH_STATE_INVALID');
    }
    const tokenBody = (await tokenRes.json()) as { access_token?: string };
    if (!tokenBody.access_token) {
      throw new AppError(401, 'OAUTH_STATE_INVALID');
    }

    const userInfoRes = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: `Bearer ${tokenBody.access_token}` },
      signal: AbortSignal.timeout(8000),
    });
    if (!userInfoRes.ok) {
      throw new AppError(401, 'OAUTH_STATE_INVALID');
    }
    const profile = (await userInfoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
    };
    if (!profile.sub || !profile.email) {
      throw new AppError(403, 'OAUTH_EMAIL_NOT_VERIFIED');
    }
    return {
      sub: profile.sub,
      email: profile.email.trim().toLowerCase(),
      email_verified: Boolean(profile.email_verified),
      ...(typeof profile.name === 'string' && profile.name.trim()
        ? { name: profile.name.trim() }
        : {}),
    };
  }

  async completeGoogleCallback(input: {
    code: string;
    state: string;
    stateCookie: string | undefined;
    ip: string;
    previousTokenHash?: string | undefined;
    userAgent?: string | undefined;
  }) {
    const verifiedState = this.verifyState(input.state, input.stateCookie);
    const profile = await this.exchangeCodeForProfile(input.code);
    if (!profile.email_verified || !profile.email || !profile.sub) {
      throw new AppError(403, 'OAUTH_EMAIL_NOT_VERIFIED');
    }

    const now = this.clock.now();
    const userId = await this.db.transaction(async (tx) => {
      const existingIdentity = (
        await tx.query<{ user_id: string; email: string }>(
          `SELECT user_id, email
           FROM user_oauth_identities
           WHERE provider = 'google' AND provider_subject = $1
           FOR UPDATE`,
          [profile.sub],
        )
      ).rows[0];

      if (existingIdentity) {
        const userRow = (
          await tx.query<{ id: string; status: string }>(
            'SELECT id, status FROM users WHERE id = $1 FOR SHARE',
            [existingIdentity.user_id],
          )
        ).rows[0];
        if (!userRow || userRow.status !== 'active') {
          throw new AppError(401, 'INVALID_CREDENTIALS');
        }
        if (existingIdentity.email !== profile.email) {
          await tx.query(
            `UPDATE user_oauth_identities
             SET email = $2, updated_at = $3
             WHERE provider = 'google' AND provider_subject = $1`,
            [profile.sub, profile.email, now],
          );
        }
        return userRow.id;
      }

      const userByEmail = (
        await tx.query<{ id: string; status: string }>(
          'SELECT id, status FROM users WHERE email = $1 FOR SHARE',
          [profile.email],
        )
      ).rows[0];
      if (!userByEmail) {
        if (verifiedState.intent !== 'signup') {
          throw new AppError(404, 'OAUTH_ACCOUNT_NOT_FOUND');
        }
        const newUserId = randomUUID();
        const displayName = deriveGoogleDisplayName(profile.name, profile.email);
        const passwordHash = await this.passwords.hash(randomBytes(32).toString('base64url'));
        await tx.query(
          `INSERT INTO users(id, email, display_name, password_hash, must_change_password)
           VALUES($1, $2, $3, $4, FALSE)`,
          [newUserId, profile.email, displayName, passwordHash],
        );
        await tx.query(
          "INSERT INTO user_roles(user_id, role) VALUES($1, 'student') ON CONFLICT DO NOTHING",
          [newUserId],
        );
        await tx.query(
          'INSERT INTO student_profiles(user_id) VALUES($1) ON CONFLICT (user_id) DO NOTHING',
          [newUserId],
        );
        await tx.query(
          `INSERT INTO user_oauth_identities (id, user_id, provider, provider_subject, email, created_at, updated_at)
           VALUES ($1, $2, 'google', $3, $4, $5, $5)
           ON CONFLICT (provider, provider_subject) DO NOTHING`,
          [randomUUID(), newUserId, profile.sub, profile.email, now],
        );
        if (this.config.env.FIRST_CONVERSATION_ENABLED) {
          const admissionId = randomUUID();
          const requestHash = createHash('sha256')
            .update(`google-signup:${admissionId}`)
            .digest('hex');
          await tx.query(
            `INSERT INTO admission_requests
             (id,kind,display_name,email,motivation,availability,status,review_note,reviewed_at,user_id,request_key,request_hash)
             VALUES($1,'student',$2,$3,$4,$5,'accepted',$6,$7,$8,$9,$10)`,
            [
              admissionId,
              displayName,
              profile.email,
              'Đăng ký học tiếng Anh qua Google',
              'Linh hoạt',
              'Tạo tự động khi đăng ký Google.',
              now,
              newUserId,
              admissionId,
              requestHash,
            ],
          );
          await inviteFirstConversation(tx, newUserId, admissionId);
        }
        await appendAudit(
          tx,
          { id: newUserId },
          'auth.oauth_google_registered',
          'user',
          newUserId,
          { provider: 'google' },
        );
        return newUserId;
      }
      if (userByEmail.status !== 'active') {
        throw new AppError(401, 'INVALID_CREDENTIALS');
      }

      await tx.query(
        `INSERT INTO user_oauth_identities (id, user_id, provider, provider_subject, email, created_at, updated_at)
         VALUES ($1, $2, 'google', $3, $4, $5, $5)
         ON CONFLICT (provider, provider_subject) DO NOTHING`,
        [randomUUID(), userByEmail.id, profile.sub, profile.email, now],
      );
      await appendAudit(
        tx,
        { id: userByEmail.id },
        'auth.oauth_google_linked',
        'user',
        userByEmail.id,
        { provider: 'google' },
      );
      return userByEmail.id;
    });

    const session = await this.sessionService.issueSessionForVerifiedUser(
      userId,
      input.ip,
      input.previousTokenHash,
      input.userAgent,
    );

    return {
      ...session,
      redirect_to: sanitizeRedirectTo(verifiedState.redirect_to),
    };
  }
}
