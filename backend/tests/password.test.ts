import { describe, it, expect } from 'vitest';
import { validatePasswordStrength } from '../src/utils/password';

describe('validatePasswordStrength', () => {
  it('rejects passwords shorter than 8 chars', () => {
    expect(validatePasswordStrength('Ab1!').ok).toBe(false);
  });

  it('rejects passwords over 128 chars', () => {
    expect(validatePasswordStrength('Aa1!'.repeat(40)).ok).toBe(false);
  });

  it('rejects when fewer than 3 character classes are present', () => {
    // lowercase + digits only = 2 classes
    expect(validatePasswordStrength('abcdefg1').ok).toBe(false);
  });

  it('accepts a strong password with 3+ classes', () => {
    expect(validatePasswordStrength('Abcdef1!').ok).toBe(true);
    expect(validatePasswordStrength('Abcdefg1').ok).toBe(true); // upper+lower+digit
  });

  it('rejects non-string input defensively', () => {
    // @ts-expect-error deliberately wrong type
    expect(validatePasswordStrength(undefined).ok).toBe(false);
  });
});
