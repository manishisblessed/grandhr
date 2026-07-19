import crypto from 'crypto';
import { kv } from '../lib/redis';

/**
 * Single-use, expiring password-reset tokens.
 *
 * The raw token is emailed to the user; we persist only its SHA-256 hash keyed
 * in Redis (with the in-memory fallback for single-instance dev). Consuming a
 * token deletes it, so it can never be replayed. Tokens also carry the user's
 * current password-hash fingerprint, so a token is void the moment the password
 * changes by any other path.
 */

const TTL_SECONDS = 60 * 60; // 1 hour
const PREFIX = 'pwreset:';

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export interface ResetTokenRecord {
  userId: string;
  pwFingerprint: string;
}

/** Create a reset token for a user. Returns the raw token to email. */
export async function issueResetToken(userId: string, currentPasswordHash: string): Promise<string> {
  const raw = crypto.randomBytes(32).toString('hex');
  const record: ResetTokenRecord = {
    userId,
    pwFingerprint: hashToken(currentPasswordHash).slice(0, 16),
  };
  await kv.set(PREFIX + hashToken(raw), JSON.stringify(record), TTL_SECONDS);
  return raw;
}

/**
 * Consume a reset token. Returns the record if valid, else null. The token is
 * deleted on the first successful lookup (single-use), regardless of whether
 * the caller ultimately succeeds — a presented token is always burned.
 */
export async function consumeResetToken(rawToken: string): Promise<ResetTokenRecord | null> {
  const key = PREFIX + hashToken(rawToken);
  const stored = await kv.get(key);
  if (!stored) return null;
  await kv.del(key);
  try {
    return JSON.parse(stored) as ResetTokenRecord;
  } catch {
    return null;
  }
}

/** Fingerprint helper so callers can validate a token against a password hash. */
export function passwordFingerprint(passwordHash: string): string {
  return hashToken(passwordHash).slice(0, 16);
}
