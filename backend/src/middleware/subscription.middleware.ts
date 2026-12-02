import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken } from '../utils/jwt.util';
import prisma from '../lib/prisma';
import { ACCESS_COOKIE } from './auth.middleware';

/**
 * Subscription gate.
 *
 * Enforces that a company has an active (or valid trial) subscription before it
 * can perform mutating actions. Design goals:
 *   - Never lock a tenant out of *reading* or *exporting* their own data — GET,
 *     HEAD and OPTIONS always pass. A lapsed customer can still log in, review
 *     records and download documents.
 *   - Only block state-changing verbs (POST/PUT/PATCH/DELETE) when the
 *     subscription is expired/suspended, returning 402 so the frontend can show
 *     a "renew your plan" prompt.
 *   - Fail open when there is no subscription record at all (legacy tenants,
 *     manual onboarding) so we don't accidentally brick existing customers.
 *   - Exempt auth/billing/admin surfaces so a lapsed admin can still pay.
 *
 * The gate is self-contained (it decodes the token itself) so it can mount once
 * on the /api router without depending on per-route `authenticate` ordering.
 */

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Path prefixes (relative to /api) that must always work even when billing has
// lapsed — otherwise an admin could never renew or log in.
const EXEMPT_PREFIXES = [
  '/auth',
  '/company',
  '/pricing',
  '/payments',
  '/super-admin',
  '/notifications',
  '/push',
  '/support',
  '/chatbot',
  // GDPR data-subject rights (export/erasure) are legal obligations and must
  // work regardless of billing status.
  '/gdpr',
];

// Small in-process cache so we don't hit the DB on every mutating request.
type CacheEntry = { lapsed: boolean; expires: number };
const CACHE_TTL_MS = 30_000;
const cache = new Map<string, CacheEntry>();

function extractToken(req: Request): string | undefined {
  const cookieToken = (req as any).cookies?.[ACCESS_COOKIE];
  if (cookieToken) return cookieToken;
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) return header.slice(7);
  return undefined;
}

/** Returns true when the subscription is lapsed (should block mutations). */
async function isCompanyLapsed(companyId: string): Promise<boolean> {
  const cached = cache.get(companyId);
  if (cached && cached.expires > Date.now()) return cached.lapsed;

  const sub = await prisma.subscription.findUnique({
    where: { companyId },
    select: { status: true, trialEndDate: true, endDate: true },
  });

  const lapsed = evaluateLapsed(sub);
  cache.set(companyId, { lapsed, expires: Date.now() + CACHE_TTL_MS });
  return lapsed;
}

// Grace period after the paid period / trial ends before mutations are
// blocked — payment hiccups shouldn't lock a tenant out the same morning.
export const GRACE_PERIOD_MS = 7 * 24 * 60 * 60 * 1000;

export function evaluateLapsed(sub: {
  status: string;
  trialEndDate: Date | null;
  endDate: Date | null;
} | null): boolean {
  // No subscription on record → treat as lapsed (fail CLOSED). Every company
  // gets a trial subscription at registration, and `backfill-subscriptions.ts`
  // must be run on existing tenants BEFORE this gate ships.
  if (!sub) return true;

  const now = Date.now();

  switch (sub.status) {
    case 'ACTIVE':
      // Active but past the paid period end (+grace) → lapsed.
      return !!sub.endDate && sub.endDate.getTime() + GRACE_PERIOD_MS < now;
    case 'TRIAL':
      // Trial is valid until trialEndDate (+grace); missing date = valid.
      return !!sub.trialEndDate && sub.trialEndDate.getTime() + GRACE_PERIOD_MS < now;
    case 'SUSPENDED':
    case 'CANCELLED':
    case 'INACTIVE':
      return true;
    default:
      return false;
  }
}

export function invalidateSubscriptionCache(companyId: string): void {
  cache.delete(companyId);
}

export async function enforceSubscription(req: Request, res: Response, next: NextFunction) {
  try {
    // Reads are always allowed so lapsed tenants keep access to their data.
    if (READ_METHODS.has(req.method)) return next();

    // req.path here is relative to the mount point (/api).
    const path = req.path;
    if (EXEMPT_PREFIXES.some((p) => path === p || path.startsWith(p + '/'))) {
      return next();
    }

    const token = extractToken(req);
    if (!token) return next(); // downstream authenticate will 401

    let decoded: any;
    try {
      decoded = verifyAccessToken(token);
    } catch {
      return next(); // let authenticate produce the proper 401
    }

    // SUPER_ADMIN (platform operator) is never gated.
    if (decoded.role === 'SUPER_ADMIN') return next();

    const companyId: string | undefined = decoded.companyId;
    if (!companyId) return next();

    if (await isCompanyLapsed(companyId)) {
      return res.status(402).json({
        message:
          'Your subscription is inactive. Please renew your plan to continue making changes.',
        code: 'SUBSCRIPTION_INACTIVE',
      });
    }

    return next();
  } catch {
    // Never block traffic on an unexpected error in the gate.
    return next();
  }
}
