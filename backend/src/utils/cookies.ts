import { Response } from 'express';
import crypto from 'crypto';
import { env } from '../config/env';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../middleware/auth.middleware';

export const CSRF_COOKIE = 'gh_csrf';

const REFRESH_MAX_AGE_MS = () => env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000;

// Cross-site cookies (app.grandhr.in <-> api.grandhr.in) require SameSite=None
// + Secure in production. In local dev we use Lax over http.
function baseOptions() {
  return {
    httpOnly: true as const,
    secure: env.isProduction,
    sameSite: (env.isProduction ? 'none' : 'lax') as 'none' | 'lax',
    domain: env.COOKIE_DOMAIN || undefined,
    path: '/',
  };
}

/**
 * Set the auth cookie pair. The refresh cookie is scoped to the auth path so it
 * is only ever sent to the refresh/logout endpoints, shrinking its exposure.
 */
export function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...baseOptions(),
    maxAge: REFRESH_MAX_AGE_MS(),
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...baseOptions(),
    path: '/api/auth',
    maxAge: REFRESH_MAX_AGE_MS(),
  });
  // CSRF token: readable by JS (not HttpOnly) so the SPA can echo it back in a
  // header. Double-submit pattern — attacker sites cannot read this value.
  res.cookie(CSRF_COOKIE, crypto.randomBytes(24).toString('base64url'), {
    httpOnly: false,
    secure: env.isProduction,
    sameSite: (env.isProduction ? 'none' : 'lax') as 'none' | 'lax',
    domain: env.COOKIE_DOMAIN || undefined,
    path: '/',
    maxAge: REFRESH_MAX_AGE_MS(),
  });
}

export function clearAuthCookies(res: Response) {
  const opts = { domain: env.COOKIE_DOMAIN || undefined, path: '/' };
  res.clearCookie(ACCESS_COOKIE, opts);
  res.clearCookie(REFRESH_COOKIE, { ...opts, path: '/api/auth' });
  res.clearCookie(CSRF_COOKIE, opts);
}
