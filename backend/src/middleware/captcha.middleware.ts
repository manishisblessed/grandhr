import { Request, Response, NextFunction } from 'express';

/**
 * Cloudflare Turnstile (CAPTCHA) verification for public, abuse-prone endpoints
 * (registration, company signup, forgot-password/username).
 *
 * Fails OPEN when TURNSTILE_SECRET is not configured, so local/dev and
 * deployments that haven't provisioned Turnstile keep working. Once the secret
 * is set (production), a valid token becomes mandatory — bots without a solved
 * challenge are rejected with 400.
 *
 * The client sends the token via the `x-captcha-token` header or a
 * `captchaToken` body field.
 *
 * Native mobile clients (which send `x-app-client: mobile`) are exempt: they
 * cannot render a browser CAPTCHA widget, are distributed through vetted app
 * stores, and remain protected by per-account lockout + Redis rate limiting.
 */
export async function verifyCaptcha(req: Request, res: Response, next: NextFunction) {
  const secret = process.env.TURNSTILE_SECRET;
  if (!secret) return next(); // not configured — skip

  // Native app: no browser challenge possible. Rate limiting + lockout still apply.
  if (String(req.headers['x-app-client'] || '').toLowerCase() === 'mobile') return next();

  const token =
    (req.headers['x-captcha-token'] as string) || (req.body && req.body.captchaToken);

  if (!token) {
    return res.status(400).json({ message: 'Captcha verification required.' });
  }

  try {
    const ip =
      ((req.headers['x-forwarded-for'] as string) || '').split(',')[0]?.trim() ||
      req.socket?.remoteAddress;

    const form = new URLSearchParams();
    form.append('secret', secret);
    form.append('response', token);
    if (ip) form.append('remoteip', ip);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const resp = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    clearTimeout(timeout);

    const data: any = await resp.json();
    if (!data.success) {
      return res.status(400).json({ message: 'Captcha verification failed. Please try again.' });
    }
    return next();
  } catch {
    // Network error to the verifier: fail closed here (a configured secret means
    // the operator expects CAPTCHA enforcement). Return 503 so the client retries.
    return res.status(503).json({ message: 'Could not verify captcha. Please try again.' });
  }
}
