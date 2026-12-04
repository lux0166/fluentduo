import { Controller, Get, Inject, Query, Req, Res } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { ApiQueryInput, parse } from '../../../bootstrap/input';
import { oauthCallbackOutput } from '../../../bootstrap/output-schemas';
import type { AuthRequest } from '../../../shared/authorization/actor';
import { PublicRoute } from '../../../shared/authorization/route-metadata';
import { AppConfig } from '../../../shared/config/app-config';
import { AppError } from '../../../shared/errors/app-error';
import { OAUTH_STATE_COOKIE, OAuthService } from '../application/oauth.service';
import { SessionService } from '../application/session.service';
import {
  cookieValue,
  PRELOGIN_LIFETIME_MS,
  secureCookieOptions,
  SESSION_COOKIE,
} from '../domain/session-tokens';
import { oauthCallbackQuery, oauthStartQuery } from './identity.inputs';

@ApiTags('identity')
@Controller('auth/oauth/google')
export class OAuthController {
  constructor(
    @Inject(OAuthService) private readonly oauth: OAuthService,
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(AppConfig) private readonly config: AppConfig,
  ) {}

  @PublicRoute()
  @Get('start')
  @ApiOperation({
    security: [],
    description: 'Initiate Google OAuth 2.0 login with HMAC-signed CSRF state cookie.',
  })
  @ApiQueryInput(oauthStartQuery)
  @ApiResponse({ status: 302, description: 'Redirect to Google OAuth authorization endpoint' })
  start(@Query() query: unknown, @Res() res: Response): void {
    const parsed = parse(oauthStartQuery, query);
    const { authUrl, stateCookieValue } = this.oauth.startGoogle(parsed.redirect_to, parsed.intent);
    res.cookie(OAUTH_STATE_COOKIE, stateCookieValue, {
      ...secureCookieOptions,
      path: '/api/v1/auth/oauth/google',
      maxAge: PRELOGIN_LIFETIME_MS,
    });
    res.redirect(302, authUrl);
  }

  @PublicRoute()
  @Get('callback')
  @ApiOperation({
    security: [],
    description: 'Complete Google OAuth callback, link verified email account, and issue session.',
  })
  @ApiQueryInput(oauthCallbackQuery)
  @ApiResponse({ status: 302, description: 'Redirect to app after setting session cookie' })
  @ApiResponse({
    status: 200,
    description: 'JSON response when Accept: application/json is requested',
  })
  async callback(
    @Req() req: AuthRequest,
    @Query() query: unknown,
    @Res() res: Response,
  ): Promise<void> {
    const parsed = parse(oauthCallbackQuery, query);
    const acceptsJson = (req.get('accept') ?? '').toLowerCase().includes('application/json');
    if (parsed.error || !parsed.code) {
      res.clearCookie(OAUTH_STATE_COOKIE, {
        ...secureCookieOptions,
        path: '/api/v1/auth/oauth/google',
      });
      if (acceptsJson) {
        throw new AppError(401, 'OAUTH_STATE_INVALID');
      }
      res.redirect(302, `${this.config.env.APP_ORIGIN}/dang-nhap`);
      return;
    }
    const stateCookie = cookieValue(req, OAUTH_STATE_COOKIE);
    const result = await this.oauth.completeGoogleCallback({
      code: parsed.code,
      state: parsed.state,
      stateCookie,
      ip: req.ip ?? 'unknown',
      previousTokenHash: this.sessions.sessionTokenHash(req),
      userAgent: req.get('user-agent'),
    });
    res.clearCookie(OAUTH_STATE_COOKIE, {
      ...secureCookieOptions,
      path: '/api/v1/auth/oauth/google',
    });
    res.cookie(SESSION_COOKIE, result.token, {
      ...secureCookieOptions,
      expires: result.expires,
    });
    if (acceptsJson) {
      const payload = oauthCallbackOutput.parse({
        user: result.user,
        csrf_token: result.csrf_token,
        mfa_required: result.mfa_required,
        redirect_to: result.redirect_to,
      });
      res.status(200).json(payload);
      return;
    }
    res.redirect(302, `${this.config.env.APP_ORIGIN}${result.redirect_to}`);
  }
}
