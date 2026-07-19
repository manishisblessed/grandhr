import crypto from 'crypto';
import { authenticator } from 'otplib';
import QRCode from 'qrcode';
import { kv } from '../lib/redis';

/**
 * TOTP-based multi-factor authentication.
 *
 * - Secrets are base32 (otplib default) and stored on the user row.
 * - Recovery codes are shown once at enrolment and stored only as SHA-256
 *   hashes; each can be used exactly once.
 * - A short-lived "MFA challenge" (issued after a correct password) is held in
 *   Redis/kv so the password step and the code step are decoupled.
 */

const ISSUER = 'GrandHR';
const CHALLENGE_TTL_SECONDS = 5 * 60;
const CHALLENGE_PREFIX = 'mfa_challenge:';

// Allow a +/- 1 step (30s) window to tolerate clock drift.
authenticator.options = { window: 1 };

export function generateSecret(): string {
  return authenticator.generateSecret();
}

export function buildOtpauthUrl(email: string, secret: string): string {
  return authenticator.keyuri(email, ISSUER, secret);
}

export async function buildQrDataUrl(otpauthUrl: string): Promise<string> {
  return QRCode.toDataURL(otpauthUrl);
}

export function verifyTotp(secret: string, token: string): boolean {
  if (!secret || !token) return false;
  try {
    return authenticator.verify({ token: token.replace(/\s+/g, ''), secret });
  } catch {
    return false;
  }
}

// ---- Recovery codes ----------------------------------------------------------

function hashCode(code: string): string {
  return crypto.createHash('sha256').update(code.toUpperCase()).digest('hex');
}

/** Returns { plain } for one-time display and { hashed } for storage. */
export function generateRecoveryCodes(count = 10): { plain: string[]; hashed: string[] } {
  const plain: string[] = [];
  for (let i = 0; i < count; i++) {
    // 10 hex chars grouped as XXXXX-XXXXX
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    plain.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return { plain, hashed: plain.map(hashCode) };
}

/**
 * Verify a recovery code against the stored hash list. Returns the remaining
 * hashes (with the used one removed) when valid, or null when invalid.
 */
export function consumeRecoveryCode(
  storedHashes: string[],
  code: string,
): string[] | null {
  const target = hashCode(code.replace(/\s+/g, ''));
  if (!storedHashes.includes(target)) return null;
  return storedHashes.filter((h) => h !== target);
}

// ---- Login challenge ---------------------------------------------------------

export async function issueMfaChallenge(userId: string): Promise<string> {
  const raw = crypto.randomBytes(32).toString('hex');
  await kv.set(
    CHALLENGE_PREFIX + crypto.createHash('sha256').update(raw).digest('hex'),
    userId,
    CHALLENGE_TTL_SECONDS,
  );
  return raw;
}

export async function consumeMfaChallenge(rawToken: string): Promise<string | null> {
  const key = CHALLENGE_PREFIX + crypto.createHash('sha256').update(rawToken).digest('hex');
  const userId = await kv.get(key);
  if (!userId) return null;
  await kv.del(key);
  return userId;
}
