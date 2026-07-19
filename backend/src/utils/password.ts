import crypto from 'crypto';

/**
 * Unified password policy for all human-chosen passwords (registration, reset,
 * change-password). Server-generated temporary passwords are exempt.
 *
 * Rules: >= 8 chars and at least three of four character classes
 * (lowercase, uppercase, digit, symbol). This balances strength with usability
 * and matches modern NIST-style guidance (length over arbitrary complexity).
 */
export function validatePasswordStrength(password: string): { ok: boolean; message?: string } {
  if (typeof password !== 'string' || password.length < 8) {
    return { ok: false, message: 'Password must be at least 8 characters long.' };
  }
  if (password.length > 128) {
    return { ok: false, message: 'Password must be at most 128 characters long.' };
  }

  const classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (classes < 3) {
    return {
      ok: false,
      message:
        'Password must include at least three of: lowercase, uppercase, number, and symbol.',
    };
  }

  return { ok: true };
}

/**
 * Best-effort breach check via the HaveIBeenPwned range API using k-anonymity:
 * only the first 5 chars of the SHA-1 hash leave our server, never the password.
 * Enabled only when PASSWORD_BREACH_CHECK=true. Fails open (returns false) on
 * any network/error so it can never block a legitimate reset if the API is down.
 */
export async function isPasswordBreached(password: string): Promise<boolean> {
  if (process.env.PASSWORD_BREACH_CHECK !== 'true') return false;

  try {
    const sha1 = crypto.createHash('sha1').update(password).digest('hex').toUpperCase();
    const prefix = sha1.slice(0, 5);
    const suffix = sha1.slice(5);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`, {
      signal: controller.signal,
      headers: { 'Add-Padding': 'true' },
    });
    clearTimeout(timeout);
    if (!resp.ok) return false;

    const body = await resp.text();
    return body
      .split('\n')
      .some((line) => line.split(':')[0]?.trim().toUpperCase() === suffix);
  } catch {
    return false; // fail open
  }
}
