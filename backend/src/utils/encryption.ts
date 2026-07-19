import crypto from 'crypto';
import { env } from '../config/env';

/**
 * Application-layer encryption for PII/KYC fields at rest (AES-256-GCM).
 *
 * Why app-layer (vs DB-level): it protects the data even if a DB backup, dump
 * or replica leaks, and keeps the plaintext out of query logs. The key comes
 * from DATA_ENCRYPTION_KEY and is hashed to 32 bytes so any sufficiently long
 * secret works.
 *
 * Envelope format: `v1:<iv b64>:<authTag b64>:<ciphertext b64>`. The `v1` prefix
 * lets us detect encrypted values (vs legacy plaintext) and rotate schemes later.
 */

const PREFIX = 'v1';
const ALGO = 'aes-256-gcm';

let cachedKey: Buffer | null = null;

function getKey(): Buffer | null {
  if (cachedKey) return cachedKey;
  const secret = env.DATA_ENCRYPTION_KEY;
  if (!secret) return null;
  // Normalise any secret to exactly 32 bytes.
  cachedKey = crypto.createHash('sha256').update(secret).digest();
  return cachedKey;
}

export function isEncryptionConfigured(): boolean {
  return getKey() !== null;
}

/** True when a stored value is in our encrypted envelope format. */
export function isEncrypted(value: unknown): value is string {
  return typeof value === 'string' && value.startsWith(PREFIX + ':');
}

/**
 * Encrypt a UTF-8 string. Throws if no key is configured — callers handling
 * PII must not silently store plaintext.
 */
export function encrypt(plaintext: string): string {
  const key = getKey();
  if (!key) throw new Error('DATA_ENCRYPTION_KEY is not configured');

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

/**
 * Decrypt an envelope produced by `encrypt`. If the value is NOT in our
 * envelope format it is returned unchanged (backward-compatible with rows that
 * were written before encryption was enabled).
 */
export function decrypt(value: string): string {
  if (!isEncrypted(value)) return value;
  const key = getKey();
  if (!key) throw new Error('DATA_ENCRYPTION_KEY is not configured');

  const [, ivB64, tagB64, dataB64] = value.split(':');
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const data = Buffer.from(dataB64, 'base64');

  const decipher = crypto.createDecipheriv(ALGO, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

/**
 * Encrypt an arbitrary JSON-serialisable object into a single envelope string.
 * When encryption is not configured, returns the raw object so the caller can
 * still persist it (a production warning is emitted at boot).
 */
export function encryptJson(obj: unknown): string | unknown {
  if (!isEncryptionConfigured()) return obj;
  return encrypt(JSON.stringify(obj));
}

/**
 * Inverse of `encryptJson`. Accepts either an encrypted envelope string or a
 * legacy plaintext object and returns the parsed object.
 */
export function decryptJson<T = any>(stored: unknown): T | null {
  if (stored == null) return null;
  if (isEncrypted(stored)) {
    try {
      return JSON.parse(decrypt(stored)) as T;
    } catch {
      return null;
    }
  }
  // Legacy plaintext (object stored directly in the JSON column).
  return stored as T;
}

/** Mask a sensitive identifier for display/logs, e.g. "XXXXXX1234". */
export function maskSensitive(value?: string | null, visible = 4): string {
  if (!value) return '';
  const s = String(value);
  if (s.length <= visible) return '*'.repeat(s.length);
  return '*'.repeat(s.length - visible) + s.slice(-visible);
}
