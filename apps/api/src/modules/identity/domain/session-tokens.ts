import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { AuthRequest } from '../../../shared/authorization/actor';

export const SESSION_COOKIE = 'session';
export const PRELOGIN_COOKIE = 'prelogin_csrf';
export const PRELOGIN_LIFETIME_MS = 10 * 60 * 1000;
export const secureCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: 'lax' as const,
  path: '/',
};

export function newToken(): string {
  return randomBytes(32).toString('hex');
}
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
export function sameToken(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function signature(secret: string, value: string): string {
  return createHmac('sha256', secret).update(`prelogin:${value}`).digest('hex');
}
export function sessionCsrfToken(secret: string, sessionId: string, nonce: string): string {
  return createHmac('sha256', secret).update(`session:${sessionId}:${nonce}`).digest('hex');
}
export function cookieValue(request: AuthRequest, name: string): string | undefined {
  const cookies: unknown = request.cookies;
  if (!cookies || typeof cookies !== 'object') return undefined;
  const value: unknown = Reflect.get(cookies, name);
  return typeof value === 'string' && value.length <= 1024 ? value : undefined;
}
