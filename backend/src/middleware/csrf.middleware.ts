import { Request, Response, NextFunction } from 'express';
import { ACCESS_COOKIE } from './auth.middleware';
import { CSRF_COOKIE } from '../utils/cookies';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Double-submit CSRF protection for cookie-authenticated (web) requests.
 *
 * Only enforced when the request carries our access cookie AND does not use a
 * Bearer header. Mobile / API clients authenticate with Authorization: Bearer
 * (not cookies) so they are inherently immune to CSRF and are skipped.
 */
export function csrfProtection(req: Request, res: Response, next: NextFunction) {
  if (SAFE_METHODS.has(req.method)) return next();

  const hasCookieAuth = !!(req as any).cookies?.[ACCESS_COOKIE];
  const usesBearer = (req.headers.authorization || '').startsWith('Bearer ');

  // No cookie session (pure API/mobile) => nothing to protect against here.
  if (!hasCookieAuth || usesBearer) return next();

  const cookieToken = (req as any).cookies?.[CSRF_COOKIE];
  const headerToken = req.headers['x-csrf-token'] as string | undefined;

  if (!cookieToken || !headerToken || cookieToken !== headerToken) {
    return res.status(403).json({ message: 'Invalid or missing CSRF token' });
  }

  next();
}
