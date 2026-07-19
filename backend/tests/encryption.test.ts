import { describe, it, expect } from 'vitest';
import {
  encrypt,
  decrypt,
  isEncrypted,
  isEncryptionConfigured,
  encryptJson,
  decryptJson,
  maskSensitive,
} from '../src/utils/encryption';

describe('encryption (AES-256-GCM)', () => {
  it('is configured in the test env', () => {
    expect(isEncryptionConfigured()).toBe(true);
  });

  it('round-trips a string', () => {
    const secret = 'ABCDE1234F'; // e.g. a PAN
    const enc = encrypt(secret);
    expect(enc).not.toContain(secret);
    expect(isEncrypted(enc)).toBe(true);
    expect(decrypt(enc)).toBe(secret);
  });

  it('produces a different ciphertext each time (random IV)', () => {
    expect(encrypt('same')).not.toBe(encrypt('same'));
  });

  it('detects tampering via the auth tag', () => {
    const enc = encrypt('sensitive');
    const parts = enc.split(':');
    // Flip a byte in the ciphertext segment.
    const data = Buffer.from(parts[3], 'base64');
    data[0] = data[0] ^ 0xff;
    const tampered = [parts[0], parts[1], parts[2], data.toString('base64')].join(':');
    expect(() => decrypt(tampered)).toThrow();
  });

  it('returns legacy plaintext unchanged on decrypt', () => {
    expect(decrypt('not-encrypted')).toBe('not-encrypted');
    expect(isEncrypted('not-encrypted')).toBe(false);
  });

  it('round-trips JSON objects', () => {
    const kyc = { panNumber: 'ABCDE1234F', bankAccountNumber: '000123456789' };
    const enc = encryptJson(kyc);
    expect(typeof enc).toBe('string');
    expect(decryptJson(enc)).toEqual(kyc);
  });

  it('decryptJson passes through legacy plaintext objects', () => {
    const legacy = { panNumber: 'PLAINTEXT' };
    expect(decryptJson(legacy)).toEqual(legacy);
  });

  it('decryptJson returns null for null/undefined', () => {
    expect(decryptJson(null)).toBeNull();
    expect(decryptJson(undefined)).toBeNull();
  });
});

describe('maskSensitive', () => {
  it('keeps only the last N characters', () => {
    expect(maskSensitive('ABCDE1234F')).toBe('******234F');
    expect(maskSensitive('000123456789', 4)).toBe('********6789');
  });

  it('fully masks short values', () => {
    expect(maskSensitive('abc')).toBe('***');
  });

  it('handles empty input', () => {
    expect(maskSensitive('')).toBe('');
    expect(maskSensitive(null)).toBe('');
  });
});
