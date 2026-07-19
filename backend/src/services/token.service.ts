import crypto from 'crypto';
import { env } from '../config/env';
import { kv } from '../lib/redis';
import prisma from '../lib/prisma';
import {
  generateAccessToken,
  generateRefreshToken,
  hashRefreshToken,
} from '../utils/jwt.util';

/**
 * Refresh-token lifecycle with rotation + reuse detection.
 *
 * Storage (Redis / in-memory fallback):
 *   rt:<hash>        -> { userId, tv, family }   TTL = REFRESH_TOKEN_TTL_DAYS
 *   rtlatest:<family> -> <hash>                  TTL = REFRESH_TOKEN_TTL_DAYS
 *
 * A "family" is one login session. Each refresh rotates the token but keeps the
 * family. If an already-rotated (old) token from a family is replayed, that is a
 * theft signal: we revoke the whole family AND bump the user's tokenVersion,
 * which invalidates every outstanding access token for that user.
 */

const REFRESH_TTL_SECONDS = () => env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60;

interface RefreshRecord {
  userId: string;
  tv: number;
  family: string;
}

async function storeRefresh(hash: string, rec: RefreshRecord) {
  const ttl = REFRESH_TTL_SECONDS();
  await kv.set(`rt:${hash}`, JSON.stringify(rec), ttl);
  await kv.set(`rtlatest:${rec.family}`, hash, ttl);
}

export interface IssuedTokens {
  accessToken: string;
  refreshToken: string;
}

/** Issue a brand new access + refresh pair for a fresh login. */
export async function issueTokensForLogin(user: {
  id: string;
  role: string;
  tokenVersion: number;
  companyId?: string;
}): Promise<IssuedTokens> {
  const accessToken = generateAccessToken(user.id, user.role, user.tokenVersion, user.companyId);
  const { token: refreshToken, hash } = generateRefreshToken();
  const family = crypto.randomBytes(16).toString('hex');
  await storeRefresh(hash, { userId: user.id, tv: user.tokenVersion, family });
  return { accessToken, refreshToken };
}

/**
 * Rotate a presented refresh token. Returns a new access + refresh pair, or
 * throws when the token is invalid/expired/reused.
 */
export async function rotateRefreshToken(presented: string): Promise<IssuedTokens> {
  const hash = hashRefreshToken(presented);
  const raw = await kv.get(`rt:${hash}`);
  if (!raw) {
    throw new Error('INVALID_REFRESH');
  }
  const rec = JSON.parse(raw) as RefreshRecord;

  const latest = await kv.get(`rtlatest:${rec.family}`);
  if (latest !== hash) {
    // Replay of a rotated token => probable theft. Nuke the family + all sessions.
    await revokeFamily(rec.family);
    await bumpTokenVersion(rec.userId);
    throw new Error('REFRESH_REUSE_DETECTED');
  }

  const user = await prisma.user.findUnique({
    where: { id: rec.userId },
    include: { employee: true },
  });
  if (!user || user.isActive === false) {
    await revokeFamily(rec.family);
    throw new Error('USER_INACTIVE');
  }

  // Rotate: invalidate the old token, mint a new one in the same family.
  await kv.del(`rt:${hash}`);
  const { token: newRefresh, hash: newHash } = generateRefreshToken();
  await storeRefresh(newHash, { userId: user.id, tv: user.tokenVersion, family: rec.family });

  const accessToken = generateAccessToken(
    user.id,
    user.role,
    user.tokenVersion,
    user.employee?.companyId || undefined,
  );
  return { accessToken, refreshToken: newRefresh };
}

/** Revoke a single refresh token + its family (used on logout). */
export async function revokeRefreshToken(presented: string): Promise<void> {
  if (!presented) return;
  const hash = hashRefreshToken(presented);
  const raw = await kv.get(`rt:${hash}`);
  await kv.del(`rt:${hash}`);
  if (raw) {
    try {
      const rec = JSON.parse(raw) as RefreshRecord;
      await revokeFamily(rec.family);
    } catch {
      /* ignore malformed */
    }
  }
}

async function revokeFamily(family: string): Promise<void> {
  await kv.del(`rtlatest:${family}`);
}

/** Invalidate every access token for a user (logout-all / password change). */
export async function bumpTokenVersion(userId: string): Promise<number> {
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { tokenVersion: { increment: 1 } },
    select: { tokenVersion: true },
  });
  return updated.tokenVersion;
}

// ---- Per-account login lockout ----------------------------------------------

const lockoutKey = (email: string) => `lockout:${email.trim().toLowerCase()}`;

export interface LockoutState {
  locked: boolean;
  retryAfterSeconds: number;
}

export async function getLockoutState(email: string): Promise<LockoutState> {
  const key = lockoutKey(email);
  const raw = await kv.get(key);
  const count = raw ? Number(raw) : 0;
  if (count >= env.LOGIN_MAX_ATTEMPTS) {
    return { locked: true, retryAfterSeconds: await kv.ttl(key) };
  }
  return { locked: false, retryAfterSeconds: 0 };
}

export async function recordFailedLogin(email: string): Promise<void> {
  await kv.incrWithTtl(lockoutKey(email), env.LOGIN_LOCKOUT_MINUTES * 60);
}

export async function clearLoginAttempts(email: string): Promise<void> {
  await kv.del(lockoutKey(email));
}
