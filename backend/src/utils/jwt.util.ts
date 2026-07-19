import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { env } from '../config/env';

export interface TokenPayload {
  userId: string;
  role: string;
  companyId?: string;
  // Session-revocation counter; must match User.tokenVersion at verify time.
  tv: number;
  // Token discriminator so a refresh/reset token can never be used as access.
  type: 'access';
}

// Single source of truth for the signing secret. No insecure fallback: env.ts
// hard-fails in production if JWT_SECRET is missing or a placeholder.
const SECRET: string = env.JWT_SECRET;

/**
 * Short-lived access token. Carries identity + tokenVersion so it can be
 * revoked centrally. Used by both web (via cookie) and mobile (via Bearer).
 */
export const generateAccessToken = (
  userId: string,
  role: string,
  tokenVersion: number,
  companyId?: string,
): string => {
  const payload: TokenPayload = { userId, role, tv: tokenVersion, type: 'access' };
  if (companyId) payload.companyId = companyId;
  return jwt.sign(payload, SECRET, {
    expiresIn: env.ACCESS_TOKEN_TTL as string,
  } as jwt.SignOptions);
};

export const verifyAccessToken = (token: string): TokenPayload => {
  const decoded = jwt.verify(token, SECRET) as TokenPayload;
  if (decoded.type !== 'access') {
    throw new Error('Invalid token type');
  }
  return decoded;
};

/**
 * Opaque, high-entropy refresh token. The raw value is returned to the client;
 * only a SHA-256 hash is ever stored server-side (Redis), so a Redis dump does
 * not leak usable tokens.
 */
export const generateRefreshToken = (): { token: string; hash: string } => {
  const token = crypto.randomBytes(48).toString('base64url');
  const hash = hashRefreshToken(token);
  return { token, hash };
};

export const hashRefreshToken = (token: string): string =>
  crypto.createHash('sha256').update(token).digest('hex');

// ---- Back-compat shims -------------------------------------------------------
// Older code imported these names. Kept so nothing breaks during the migration;
// callers should move to generateAccessToken/verifyAccessToken.
export const generateToken = (userId: string, role: string, companyId?: string): string =>
  generateAccessToken(userId, role, 0, companyId);

export const verifyToken = (token: string): TokenPayload =>
  verifyAccessToken(token);
